"""Phase 4 ML preview, moderation queue, officer label correction & local dataset routes."""

from __future__ import annotations

import contextlib
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import api_error, get_current_user, require_admin, require_officer
from app.api.routes.incidents import _detail_out, _user_map
from app.core.config import get_settings
from app.core.db import get_db, utcnow
from app.models import (
    Incident,
    IncidentCategory,
    LocalTrainingImage,
    ModerationStatus,
    PhotoKind,
    TrainingImageSource,
    User,
)
from app.schemas.incident import IncidentDetailOut
from app.schemas.ml_ops import (
    AdminModelsOut,
    AnalyzeDraftOut,
    CivicSenseOut,
    CorrectLabelIn,
    CorrectLabelOut,
    ModelStatusOut,
    ModerationDecisionIn,
    TrainingDatasetStatsOut,
    TrainingImageOut,
    UrbanEyeOut,
)
from app.services import civicsense, riskcast, storage, urbaneye
from app.services import exif as exif_service

router = APIRouter(prefix="/api", tags=["ml-ops"])

MAX_BULK_TRAINING_UPLOAD = 10


def _extension_for_content_type(content_type: str) -> str:
    if "png" in content_type:
        return "png"
    if "webp" in content_type:
        return "webp"
    return "jpg"


def _training_image_out(row: LocalTrainingImage, users: dict[uuid.UUID, User]) -> TrainingImageOut:
    labeller = users.get(row.labelled_by_id) if row.labelled_by_id else None
    return TrainingImageOut(
        id=row.id,
        source=row.source,
        incident_id=row.incident_id,
        url=f"/api/media/training/{row.id}",
        label=row.label,
        previous_ai_label=row.previous_ai_label,
        notes=row.notes,
        width=row.width,
        height=row.height,
        faces_blurred=row.faces_blurred,
        plates_blurred=row.plates_blurred,
        labelled_by_name=labeller.full_name if labeller else None,
        created_at=row.created_at,
    )


def _compute_training_stats(db: Session, city_slug: str) -> TrainingDatasetStatsOut:
    by_class = {c.value: 0 for c in IncidentCategory}
    by_source = {s.value: 0 for s in TrainingImageSource}

    rows = list(
        db.scalars(
            select(LocalTrainingImage)
            .where(LocalTrainingImage.city_slug == city_slug)
            .order_by(LocalTrainingImage.created_at.desc())
        ).all()
    )
    for r in rows:
        by_class[r.label.value] += 1
        by_source[r.source.value] += 1

    recent_rows = rows[:12]
    user_ids = {r.labelled_by_id for r in recent_rows if r.labelled_by_id is not None}
    users = _user_map(db, user_ids)
    return TrainingDatasetStatsOut(
        total=len(rows),
        by_class=by_class,
        by_source=by_source,
        recent=[_training_image_out(r, users) for r in recent_rows],
    )


def _record_incident_photos_for_training(
    db: Session,
    incident: Incident,
    *,
    label: IncidentCategory,
    source: TrainingImageSource,
    labelled_by: User,
    previous_ai_label: str | None,
    notes: str | None,
) -> int:
    recorded = 0
    for photo in incident.photos:
        if photo.kind == PhotoKind.after:
            continue
        blob = storage.get_object(photo.storage_key)
        if blob is None:
            continue
        data, ctype = blob
        content_type = ctype or photo.content_type
        ext = _extension_for_content_type(content_type)
        img_id = uuid.uuid4()
        key = f"{incident.city_slug}/training/{label.value}/{img_id}.{ext}"
        storage.put_object(key, data, content_type)
        db.add(
            LocalTrainingImage(
                id=img_id,
                city_slug=incident.city_slug,
                source=source,
                incident_id=incident.id,
                storage_key=key,
                content_type=content_type,
                size_bytes=len(data),
                width=photo.width,
                height=photo.height,
                faces_blurred=photo.faces_blurred,
                plates_blurred=photo.plates_blurred,
                label=label,
                previous_ai_label=previous_ai_label,
                notes=notes,
                labelled_by_id=labelled_by.id,
            )
        )
        recorded += 1
    return recorded


@router.post("/ml/analyze", response_model=AnalyzeDraftOut)
async def analyze_draft(
    text: str | None = Form(default=None),
    photo: UploadFile | None = File(default=None),
    _: User = Depends(get_current_user),
) -> AnalyzeDraftOut:
    """Preview UrbanEye + CivicSense analysis on a draft report before submission."""
    clean_bytes: bytes | None = None
    faces_blurred = 0
    plates_blurred = 0

    if photo is not None and photo.filename:
        raw = await photo.read()
        try:
            proc = exif_service.process_upload(raw)
        except exif_service.InvalidImageError as exc:
            raise api_error(400, exc.code, exc.message) from exc
        clean_bytes = proc.clean_bytes
        faces_blurred = proc.faces_blurred
        plates_blurred = proc.plates_blurred

    ue = urbaneye.predict_image_bytes(clean_bytes)
    cs = civicsense.analyze_text(text)

    return AnalyzeDraftOut(
        urbaneye=UrbanEyeOut(
            status=ue.status,
            category=ue.category,
            confidence=ue.confidence,
            probabilities=ue.probabilities,
            boxes=ue.boxes,
            route_to_moderator=ue.route_to_moderator,
            threshold=ue.threshold,
            model_version=ue.model_version,
            message=ue.message,
        ),
        civicsense=CivicSenseOut(
            status=cs.status,
            script=cs.script,
            category=cs.category,
            confidence=cs.confidence,
            probabilities=cs.probabilities,
            matched_cues=cs.matched_cues,
            severity_hint=cs.severity_hint,
            cue_source=cs.cue_source,
            model_version=cs.model_version,
            message=cs.message,
        ),
        faces_blurred=faces_blurred,
        plates_blurred=plates_blurred,
    )


@router.get("/admin/moderation", response_model=list[IncidentDetailOut])
def list_moderation_queue(
    status_filter: str = Query(default="pending_review", alias="status"),
    limit: int = Query(default=100, ge=1, le=200),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[IncidentDetailOut]:
    city = get_settings().city
    stmt = (
        select(Incident)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.city_slug == city.slug)
    )
    if status_filter != "all":
        try:
            mod_st = ModerationStatus(status_filter)
        except ValueError as exc:
            raise api_error(
                422, "invalid_moderation_status", f"Unknown moderation status '{status_filter}'."
            ) from exc
        stmt = stmt.where(Incident.moderation_status == mod_st)

    rows = list(db.scalars(stmt.order_by(Incident.created_at.desc()).limit(limit)).all())
    user_ids: set[uuid.UUID] = set()
    for inc in rows:
        if inc.assigned_to_id:
            user_ids.add(inc.assigned_to_id)
        for ev in inc.status_events:
            if ev.changed_by_id:
                user_ids.add(ev.changed_by_id)
    users = _user_map(db, user_ids)
    return [_detail_out(inc, users) for inc in rows]


@router.post("/admin/moderation/{incident_id}", response_model=IncidentDetailOut)
def moderate_incident(
    incident_id: uuid.UUID,
    payload: ModerationDecisionIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> IncidentDetailOut:
    inc = db.scalar(
        select(Incident)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == incident_id)
    )
    if inc is None:
        raise api_error(404, "incident_not_found", "Incident not found.")

    prev_cat = inc.category.value
    if payload.corrected_category is not None:
        inc.category = payload.corrected_category

    inc.moderation_status = ModerationStatus(payload.decision)
    inc.moderated_by_id = admin.id
    inc.moderated_at = utcnow()
    inc.moderation_note = payload.note.strip() if payload.note and payload.note.strip() else None

    if inc.moderation_status == ModerationStatus.approved and inc.photos:
        _record_incident_photos_for_training(
            db,
            inc,
            label=inc.category,
            source=TrainingImageSource.moderator_verified,
            labelled_by=admin,
            previous_ai_label=inc.ai_suggested_category or prev_cat,
            notes=inc.moderation_note,
        )

    db.commit()

    reloaded = db.scalar(
        select(Incident)
        .execution_options(populate_existing=True)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == inc.id)
    )
    assert reloaded is not None
    user_ids: set[uuid.UUID] = set()
    if reloaded.assigned_to_id:
        user_ids.add(reloaded.assigned_to_id)
    for ev in reloaded.status_events:
        if ev.changed_by_id:
            user_ids.add(ev.changed_by_id)
    return _detail_out(reloaded, _user_map(db, user_ids))


@router.post(
    "/officer/incidents/{incident_id}/correct-label",
    response_model=CorrectLabelOut,
)
def officer_correct_label(
    incident_id: uuid.UUID,
    payload: CorrectLabelIn,
    officer: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> CorrectLabelOut:
    """Allow an officer/admin to correct an incident's category and record local training data."""
    inc = db.scalar(
        select(Incident)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == incident_id)
    )
    if inc is None:
        raise api_error(404, "incident_not_found", "Incident not found.")

    previous_label = inc.ai_suggested_category or inc.category.value
    inc.category = payload.category
    inc.updated_at = utcnow()
    clean_note = payload.note.strip() if payload.note and payload.note.strip() else None

    recorded = _record_incident_photos_for_training(
        db,
        inc,
        label=payload.category,
        source=TrainingImageSource.officer_correction,
        labelled_by=officer,
        previous_ai_label=previous_label,
        notes=clean_note or f"Officer relabelled from {previous_label} to {payload.category.value}",
    )
    db.commit()

    reloaded = db.scalar(
        select(Incident)
        .execution_options(populate_existing=True)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == inc.id)
    )
    assert reloaded is not None
    user_ids: set[uuid.UUID] = set()
    if reloaded.assigned_to_id:
        user_ids.add(reloaded.assigned_to_id)
    for ev in reloaded.status_events:
        if ev.changed_by_id:
            user_ids.add(ev.changed_by_id)

    return CorrectLabelOut(
        incident=_detail_out(reloaded, _user_map(db, user_ids)),
        training_images_recorded=recorded,
    )


@router.post(
    "/officer/training-images",
    response_model=list[TrainingImageOut],
    status_code=status.HTTP_201_CREATED,
)
async def bulk_upload_training_images(
    label: IncidentCategory = Form(...),
    notes: str | None = Form(default=None),
    photos: list[UploadFile] = File(...),
    officer: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> list[TrainingImageOut]:
    """Bulk upload and label local Indore photos for UrbanEye fine-tuning (privacy-blurred)."""
    if not photos:
        raise api_error(422, "photos_required", "Select at least one photo to upload.")
    if len(photos) > MAX_BULK_TRAINING_UPLOAD:
        raise api_error(
            422,
            "too_many_photos",
            f"Upload at most {MAX_BULK_TRAINING_UPLOAD} training photos per batch.",
        )

    city = get_settings().city
    clean_notes = notes.strip()[:500] if notes and notes.strip() else None

    processed: list[exif_service.ProcessedImage] = []
    for up in photos:
        raw = await up.read()
        try:
            proc = exif_service.process_upload(raw)
        except exif_service.InvalidImageError as exc:
            raise api_error(400, exc.code, exc.message) from exc
        processed.append(proc)

    uploaded_keys: list[str] = []
    created_rows: list[LocalTrainingImage] = []
    try:
        for proc in processed:
            img_id = uuid.uuid4()
            key = f"{city.slug}/training/{label.value}/{img_id}.{proc.extension}"
            storage.put_object(key, proc.clean_bytes, proc.content_type)
            uploaded_keys.append(key)
            row = LocalTrainingImage(
                id=img_id,
                city_slug=city.slug,
                source=TrainingImageSource.bulk_upload,
                incident_id=None,
                storage_key=key,
                content_type=proc.content_type,
                size_bytes=len(proc.clean_bytes),
                width=proc.width,
                height=proc.height,
                faces_blurred=proc.faces_blurred,
                plates_blurred=proc.plates_blurred,
                label=label,
                previous_ai_label=None,
                notes=clean_notes,
                labelled_by_id=officer.id,
            )
            db.add(row)
            created_rows.append(row)
        db.commit()
    except Exception:
        db.rollback()
        for key in uploaded_keys:
            with contextlib.suppress(Exception):
                storage.delete_object(key)
        raise

    users = {officer.id: officer}
    return [_training_image_out(r, users) for r in created_rows]


@router.get("/officer/training-images/stats", response_model=TrainingDatasetStatsOut)
def training_image_stats(
    _: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> TrainingDatasetStatsOut:
    city = get_settings().city
    return _compute_training_stats(db, city.slug)


@router.get("/media/training/{image_id}")
def serve_training_media(
    image_id: uuid.UUID,
    _: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> Response:
    row = db.get(LocalTrainingImage, image_id)
    if row is None:
        raise api_error(404, "training_image_not_found", "Training image not found.")
    result = storage.get_object(row.storage_key)
    if result is None:
        raise api_error(404, "training_image_missing", "Training image missing from storage.")
    data, content_type = result
    return Response(
        content=data,
        media_type=content_type or row.content_type,
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.get("/admin/models", response_model=AdminModelsOut)
def admin_models_status(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminModelsOut:
    """Return honest status, version, held-out metrics and local Indore training counts."""
    city = get_settings().city
    ue_status = ModelStatusOut(**urbaneye.get_model_status())
    cs_status = ModelStatusOut(**civicsense.get_model_status())
    rc_status = ModelStatusOut(**riskcast.get_model_status())
    local_training = _compute_training_stats(db, city.slug)
    pending_count = int(
        db.scalar(
            select(func.count(Incident.id)).where(
                Incident.city_slug == city.slug,
                Incident.moderation_status == ModerationStatus.pending_review,
            )
        )
        or 0
    )
    return AdminModelsOut(
        models=[ue_status, cs_status, rc_status],
        local_training=local_training,
        pending_moderation_count=pending_count,
    )
