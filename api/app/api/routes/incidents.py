"""Incident reporting, photo inspection, media streaming and status workflow endpoints."""

from __future__ import annotations

import contextlib
import statistics
import uuid
from datetime import datetime
from typing import Literal

import h3
from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from geoalchemy2.elements import WKTElement
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import api_error, get_current_user, require_officer
from app.core.config import get_settings
from app.core.db import get_db, utcnow
from app.models import (
    Incident,
    IncidentCategory,
    IncidentPhoto,
    IncidentReport,
    IncidentStatus,
    IncidentStatusEvent,
    LocationSource,
    ModerationStatus,
    PhotoKind,
    User,
    incident_code_seq,
)
from app.schemas.incident import (
    CreateIncidentOut,
    IncidentDetailOut,
    IncidentListOut,
    IncidentPhotoOut,
    IncidentStatsOut,
    IncidentSummaryOut,
    PhotoInspectOut,
    StatusEventOut,
)
from app.schemas.risk_priority import PriorityFactorOut, PriorityScoreOut
from app.services import civicsense, clip_embed, geopulse, priority, storage, urbaneye
from app.services import exif as exif_service

router = APIRouter(prefix="/api", tags=["incidents"])

MAX_PHOTOS_PER_REPORT = 3

ALLOWED_TRANSITIONS: dict[IncidentStatus, set[IncidentStatus]] = {
    IncidentStatus.reported: {
        IncidentStatus.verified,
        IncidentStatus.assigned,
        IncidentStatus.in_progress,
        IncidentStatus.resolved,
    },
    IncidentStatus.verified: {
        IncidentStatus.assigned,
        IncidentStatus.in_progress,
        IncidentStatus.resolved,
    },
    IncidentStatus.assigned: {
        IncidentStatus.verified,
        IncidentStatus.in_progress,
        IncidentStatus.resolved,
    },
    IncidentStatus.in_progress: {
        IncidentStatus.assigned,
        IncidentStatus.resolved,
    },
    IncidentStatus.resolved: {
        IncidentStatus.in_progress,
    },
}


def _photo_out(photo: IncidentPhoto) -> IncidentPhotoOut:
    return IncidentPhotoOut(
        id=photo.id,
        kind=photo.kind,
        url=f"/api/media/{photo.id}",
        content_type=photo.content_type,
        width=photo.width,
        height=photo.height,
        exif_lat=photo.exif_lat,
        exif_lon=photo.exif_lon,
        faces_blurred=photo.faces_blurred,
        plates_blurred=photo.plates_blurred,
        created_at=photo.created_at,
    )


def _user_map(db: Session, user_ids: set[uuid.UUID]) -> dict[uuid.UUID, User]:
    if not user_ids:
        return {}
    rows = db.scalars(select(User).where(User.id.in_(user_ids))).all()
    return {u.id: u for u in rows}


def _priority_out(score: priority.PriorityScore | None) -> PriorityScoreOut | None:
    if score is None:
        return None
    return PriorityScoreOut(
        total_score=score.total_score,
        band=score.band,
        riskcast_available=score.riskcast_available,
        weights_used=score.weights_used,
        factors=[
            PriorityFactorOut(
                key=f.key,
                label=f.label,
                raw_value=f.raw_value,
                normalized=f.normalized,
                weight=f.weight,
                contribution=f.contribution,
                detail=f.detail,
            )
            for f in score.factors
        ],
    )


def _summary_out(
    inc: Incident,
    users: dict[uuid.UUID, User],
    priority_score: priority.PriorityScore | None = None,
) -> IncidentSummaryOut:
    assignee = users.get(inc.assigned_to_id) if inc.assigned_to_id else None
    thumb = f"/api/media/{inc.photos[0].id}" if inc.photos else None
    return IncidentSummaryOut(
        id=inc.id,
        short_code=inc.short_code,
        city_slug=inc.city_slug,
        category=inc.category,
        status=inc.status,
        moderation_status=inc.moderation_status,
        moderated_at=inc.moderated_at,
        moderation_note=inc.moderation_note,
        ai_suggested_category=inc.ai_suggested_category,
        ai_confidence=inc.ai_confidence,
        ai_model_status=inc.ai_model_status,
        ai_severity_cues=inc.ai_severity_cues,
        ai_boxes=inc.ai_boxes,
        severity=inc.severity,
        description=inc.description,
        address_hint=inc.address_hint,
        lat=inc.lat,
        lon=inc.lon,
        h3_index=inc.h3_index,
        location_source=inc.location_source,
        reporter_count=inc.reporter_count,
        assigned_to_id=inc.assigned_to_id,
        assigned_to_name=assignee.full_name if assignee else None,
        thumbnail_url=thumb,
        photo_count=len(inc.photos),
        priority=_priority_out(priority_score),
        department=inc.department,
        work_order_ref=inc.work_order_ref,
        sla_due_at=inc.sla_due_at,
        inspection_notes=inc.inspection_notes,
        closure_verified_at=inc.closure_verified_at,
        is_overdue=bool(
            inc.sla_due_at
            and inc.status != IncidentStatus.resolved
            and inc.sla_due_at < utcnow()
        ),
        resolved_at=inc.resolved_at,
        created_at=inc.created_at,
        updated_at=inc.updated_at,
    )


def _detail_out(
    inc: Incident,
    users: dict[uuid.UUID, User],
    priority_score: priority.PriorityScore | None = None,
) -> IncidentDetailOut:
    base = _summary_out(inc, users, priority_score=priority_score)
    history = []
    for ev in inc.status_events:
        actor = users.get(ev.changed_by_id) if ev.changed_by_id else None
        history.append(
            StatusEventOut(
                id=ev.id,
                from_status=ev.from_status,
                to_status=ev.to_status,
                changed_by_name=actor.full_name if actor else None,
                changed_by_role=actor.role.value if actor else None,
                note=ev.note,
                created_at=ev.created_at,
            )
        )
    return IncidentDetailOut(
        **base.model_dump(),
        photos=[_photo_out(p) for p in inc.photos],
        status_history=history,
    )


def _compute_stats(all_incidents: list[Incident]) -> IncidentStatsOut:
    by_category = {c.value: 0 for c in IncidentCategory}
    by_status = {st.value: 0 for st in IncidentStatus}
    resolve_minutes: list[float] = []
    pending_review_count = 0

    active_incidents = [
        inc for inc in all_incidents if inc.moderation_status != ModerationStatus.rejected
    ]

    for inc in active_incidents:
        by_category[inc.category.value] += 1
        by_status[inc.status.value] += 1
        if inc.moderation_status == ModerationStatus.pending_review:
            pending_review_count += 1
        if inc.status == IncidentStatus.resolved and inc.resolved_at is not None:
            delta_min = (inc.resolved_at - inc.created_at).total_seconds() / 60.0
            if delta_min >= 0:
                resolve_minutes.append(delta_min)

    resolved_count = by_status[IncidentStatus.resolved.value]
    total = len(active_incidents)
    median_min = round(statistics.median(resolve_minutes), 1) if resolve_minutes else None

    return IncidentStatsOut(
        total=total,
        open_count=total - resolved_count,
        resolved_count=resolved_count,
        pending_review_count=pending_review_count,
        by_category=by_category,
        by_status=by_status,
        median_resolve_minutes=median_min,
    )


@router.post("/incidents/inspect-photo", response_model=PhotoInspectOut)
async def inspect_photo(
    photo: UploadFile = File(...),
    _: User = Depends(get_current_user),
) -> PhotoInspectOut:
    raw = await photo.read()
    try:
        proc = exif_service.process_upload(raw)
    except exif_service.InvalidImageError as exc:
        raise api_error(400, exc.code, exc.message) from exc

    city = get_settings().city
    within = (
        city.bbox.contains(proc.exif_lat, proc.exif_lon)
        if proc.exif_lat is not None and proc.exif_lon is not None
        else False
    )
    return PhotoInspectOut(
        width=proc.width,
        height=proc.height,
        content_type=proc.content_type,
        exif_lat=proc.exif_lat,
        exif_lon=proc.exif_lon,
        exif_taken_at=proc.exif_taken_at,
        within_city_bbox=within,
        faces_blurred=proc.faces_blurred,
        plates_blurred=proc.plates_blurred,
    )


@router.post(
    "/incidents",
    response_model=CreateIncidentOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_incident(
    category: IncidentCategory = Form(...),
    lat: float = Form(...),
    lon: float = Form(...),
    location_source: LocationSource = Form(LocationSource.pin),
    description: str | None = Form(None),
    address_hint: str | None = Form(None),
    photos: list[UploadFile] = File(default=[]),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CreateIncidentOut:
    city = get_settings().city
    if not city.bbox.contains(lat, lon):
        raise api_error(
            422,
            "outside_city_bbox",
            f"Location must be inside {city.name} operational bounds "
            f"({city.bbox.south}..{city.bbox.north}N, {city.bbox.west}..{city.bbox.east}E).",
        )

    clean_desc = description.strip() if description and description.strip() else None
    clean_hint = address_hint.strip()[:240] if address_hint and address_hint.strip() else None

    if len(photos) > MAX_PHOTOS_PER_REPORT:
        raise api_error(
            422,
            "too_many_photos",
            f"At most {MAX_PHOTOS_PER_REPORT} photos can be attached per report.",
        )
    if not photos and not clean_desc:
        raise api_error(
            422,
            "photo_or_description_required",
            "Attach at least one photo or enter a short note describing the issue.",
        )

    processed_photos: list[tuple[exif_service.ProcessedImage, list[float] | None]] = []
    for up in photos:
        raw = await up.read()
        try:
            proc = exif_service.process_upload(raw)
        except exif_service.InvalidImageError as exc:
            raise api_error(400, exc.code, exc.message) from exc
        emb = clip_embed.embed_image_bytes(proc.clean_bytes)
        processed_photos.append((proc, emb))

    incoming_embeddings = [emb for _, emb in processed_photos if emb is not None]
    duplicate = geopulse.find_duplicate_candidate(
        db=db,
        city_slug=city.slug,
        category=category,
        lat=lat,
        lon=lon,
        incoming_embeddings=incoming_embeddings,
    )

    merged_into_existing = duplicate is not None
    merge_distance_m = duplicate.distance_m if duplicate else None
    merge_similarity = duplicate.clip_similarity if duplicate else None

    if duplicate is not None:
        incident = duplicate.incident
        incident.reporter_count += 1
        incident.updated_at = utcnow()
        if not incident.description and clean_desc:
            incident.description = clean_desc
        if not incident.address_hint and clean_hint:
            incident.address_hint = clean_hint
    else:
        first_img_bytes = processed_photos[0][0].clean_bytes if processed_photos else None
        ue = urbaneye.predict_image_bytes(first_img_bytes)
        cs = civicsense.analyze_text(clean_desc)

        moderation_status = (
            ModerationStatus.pending_review
            if ue.route_to_moderator
            else ModerationStatus.approved
        )
        ai_cues_payload = {
            "script": cs.script,
            "matched_cues": cs.matched_cues,
            "severity_hint": cs.severity_hint,
            "cue_source": cs.cue_source,
            "civicsense_status": cs.status,
            "civicsense_category": cs.category,
            "civicsense_confidence": cs.confidence,
        }

        seq_num = int(db.execute(incident_code_seq))
        prefix = city.slug[:3].upper()
        short_code = f"{prefix}-{seq_num:05d}"
        h3_cell = h3.latlng_to_cell(lat, lon, city.h3_resolution)

        incident = Incident(
            short_code=short_code,
            city_slug=city.slug,
            category=category,
            status=IncidentStatus.reported,
            moderation_status=moderation_status,
            ai_suggested_category=ue.category or cs.category,
            ai_confidence=ue.confidence if ue.category is not None else cs.confidence,
            ai_model_status=ue.status,
            ai_severity_cues=ai_cues_payload,
            ai_boxes=ue.boxes or None,
            description=clean_desc,
            address_hint=clean_hint,
            lat=round(lat, 6),
            lon=round(lon, 6),
            geom=WKTElement(f"POINT({lon:.6f} {lat:.6f})", srid=4326),
            h3_index=h3_cell,
            location_source=location_source,
            reporter_count=1,
            created_by_id=user.id,
        )
        db.add(incident)
        db.flush()

    report = IncidentReport(
        incident_id=incident.id,
        reporter_id=user.id,
        note=clean_desc,
        location_source=location_source,
        merge_distance_m=merge_distance_m,
        clip_similarity=merge_similarity,
    )
    db.add(report)
    db.flush()

    uploaded_keys: list[str] = []
    try:
        for proc, emb in processed_photos:
            photo_id = uuid.uuid4()
            key = f"{city.slug}/incidents/{incident.id}/{photo_id}.{proc.extension}"
            storage.put_object(key, proc.clean_bytes, proc.content_type)
            uploaded_keys.append(key)
            db.add(
                IncidentPhoto(
                    id=photo_id,
                    incident_id=incident.id,
                    report_id=report.id,
                    uploaded_by_id=user.id,
                    kind=PhotoKind.evidence,
                    storage_key=key,
                    content_type=proc.content_type,
                    size_bytes=len(proc.clean_bytes),
                    width=proc.width,
                    height=proc.height,
                    exif_lat=proc.exif_lat,
                    exif_lon=proc.exif_lon,
                    exif_taken_at=proc.exif_taken_at,
                    faces_blurred=proc.faces_blurred,
                    plates_blurred=proc.plates_blurred,
                    clip_embedding=emb,
                )
            )

        if not merged_into_existing:
            db.add(
                IncidentStatusEvent(
                    incident_id=incident.id,
                    from_status=None,
                    to_status=IncidentStatus.reported,
                    changed_by_id=user.id,
                    note=clean_desc,
                )
            )
        db.commit()
    except Exception:
        db.rollback()
        for key in uploaded_keys:
            with contextlib.suppress(Exception):
                storage.delete_object(key)
        raise

    loaded = db.scalar(
        select(Incident)
        .execution_options(populate_existing=True)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == incident.id)
    )
    assert loaded is not None
    user_ids = {user.id}
    if loaded.assigned_to_id:
        user_ids.add(loaded.assigned_to_id)
    for ev in loaded.status_events:
        if ev.changed_by_id:
            user_ids.add(ev.changed_by_id)
    scores = priority.score_incidents_batch(db, [loaded], loaded.city_slug)
    return CreateIncidentOut(
        incident=_detail_out(loaded, _user_map(db, user_ids), scores.get(loaded.id)),
        merged_into_existing=merged_into_existing,
        merge_distance_m=merge_distance_m,
        merge_similarity=merge_similarity,
    )


@router.get("/incidents", response_model=IncidentListOut)
def list_incidents(
    category: str | None = Query(default=None, description="Comma-separated category codes"),
    status_filter: str | None = Query(
        default=None, alias="status", description="Comma-separated status values"
    ),
    moderation: str | None = Query(
        default=None,
        description="Comma-separated moderation states (approved,pending_review,rejected)",
    ),
    sort: Literal["newest", "priority"] = Query(default="newest"),
    since: datetime | None = Query(default=None),
    until: datetime | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
) -> IncidentListOut:
    city = get_settings().city

    all_city_incidents = list(
        db.scalars(select(Incident).where(Incident.city_slug == city.slug)).all()
    )
    stats = _compute_stats(all_city_incidents)

    stmt = (
        select(Incident)
        .options(selectinload(Incident.photos))
        .where(Incident.city_slug == city.slug)
    )

    if moderation:
        raw_mod = [m.strip().lower() for m in moderation.split(",") if m.strip()]
        valid_mod = []
        for m in raw_mod:
            try:
                valid_mod.append(ModerationStatus(m))
            except ValueError as exc:
                raise api_error(
                    422, "invalid_moderation_status", f"Unknown moderation status '{m}'."
                ) from exc
        if valid_mod:
            stmt = stmt.where(Incident.moderation_status.in_(valid_mod))
    else:
        stmt = stmt.where(Incident.moderation_status != ModerationStatus.rejected)

    if category:
        raw_cats = [c.strip().upper() for c in category.split(",") if c.strip()]
        valid_cats = []
        for c in raw_cats:
            try:
                valid_cats.append(IncidentCategory(c))
            except ValueError as exc:
                raise api_error(422, "invalid_category", f"Unknown category '{c}'.") from exc
        if valid_cats:
            stmt = stmt.where(Incident.category.in_(valid_cats))

    if status_filter:
        raw_st = [st.strip().lower() for st in status_filter.split(",") if st.strip()]
        valid_st = []
        for st in raw_st:
            try:
                valid_st.append(IncidentStatus(st))
            except ValueError as exc:
                raise api_error(422, "invalid_status", f"Unknown status '{st}'.") from exc
        if valid_st:
            stmt = stmt.where(Incident.status.in_(valid_st))

    if since is not None:
        stmt = stmt.where(Incident.created_at >= since)
    if until is not None:
        stmt = stmt.where(Incident.created_at <= until)

    stmt = stmt.order_by(Incident.created_at.desc()).limit(limit)
    rows = list(db.scalars(stmt).all())

    user_ids = {inc.assigned_to_id for inc in rows if inc.assigned_to_id is not None}
    users = _user_map(db, user_ids)
    scores = priority.score_incidents_batch(db, rows, city.slug)
    summaries = [_summary_out(inc, users, scores.get(inc.id)) for inc in rows]
    if sort == "priority":
        summaries.sort(
            key=lambda s: (s.priority.total_score if s.priority else 0.0, s.created_at),
            reverse=True,
        )

    return IncidentListOut(
        items=summaries,
        stats=stats,
    )


@router.get("/incidents/mine", response_model=list[IncidentDetailOut])
def my_incidents(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[IncidentDetailOut]:
    incident_ids = list(
        db.scalars(
            select(IncidentReport.incident_id)
            .where(IncidentReport.reporter_id == user.id)
            .distinct()
        ).all()
    )
    if not incident_ids:
        return []

    rows = list(
        db.scalars(
            select(Incident)
            .options(selectinload(Incident.photos), selectinload(Incident.status_events))
            .where(Incident.id.in_(incident_ids))
            .order_by(Incident.created_at.desc())
        ).all()
    )
    user_ids: set[uuid.UUID] = set()
    for inc in rows:
        if inc.assigned_to_id:
            user_ids.add(inc.assigned_to_id)
        for ev in inc.status_events:
            if ev.changed_by_id:
                user_ids.add(ev.changed_by_id)
    users = _user_map(db, user_ids)
    city = get_settings().city
    scores = priority.score_incidents_batch(db, rows, city.slug)
    return [_detail_out(inc, users, scores.get(inc.id)) for inc in rows]


@router.get("/incidents/{incident_id}", response_model=IncidentDetailOut)
def get_incident(
    incident_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> IncidentDetailOut:
    inc = db.scalar(
        select(Incident)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == incident_id)
    )
    if inc is None:
        raise api_error(404, "incident_not_found", "Incident not found.")

    user_ids: set[uuid.UUID] = set()
    if inc.assigned_to_id:
        user_ids.add(inc.assigned_to_id)
    for ev in inc.status_events:
        if ev.changed_by_id:
            user_ids.add(ev.changed_by_id)
    users = _user_map(db, user_ids)
    scores = priority.score_incidents_batch(db, [inc], inc.city_slug)
    return _detail_out(inc, users, scores.get(inc.id))


@router.post("/incidents/{incident_id}/status", response_model=IncidentDetailOut)
async def transition_incident_status(
    incident_id: uuid.UUID,
    to_status: IncidentStatus = Form(...),
    note: str | None = Form(None),
    assign_to_me: bool = Form(False),
    photo_kind: PhotoKind = Form(PhotoKind.after),
    photo: UploadFile | None = File(default=None),
    officer: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> IncidentDetailOut:
    inc = db.scalar(
        select(Incident)
        .options(selectinload(Incident.photos), selectinload(Incident.status_events))
        .where(Incident.id == incident_id)
    )
    if inc is None:
        raise api_error(404, "incident_not_found", "Incident not found.")

    if to_status == inc.status:
        raise api_error(400, "status_unchanged", "Incident is already in this status.")

    if to_status not in ALLOWED_TRANSITIONS.get(inc.status, set()):
        raise api_error(
            400,
            "invalid_transition",
            f"Cannot transition incident from {inc.status.value} to {to_status.value}.",
        )

    clean_note = note.strip() if note and note.strip() else None
    uploaded_key: str | None = None
    proc: exif_service.ProcessedImage | None = None
    if photo is not None and photo.filename:
        raw = await photo.read()
        try:
            proc = exif_service.process_upload(raw)
        except exif_service.InvalidImageError as exc:
            raise api_error(400, exc.code, exc.message) from exc

    prev_status = inc.status
    inc.status = to_status
    if assign_to_me or (to_status == IncidentStatus.assigned and inc.assigned_to_id is None):
        inc.assigned_to_id = officer.id

    if to_status == IncidentStatus.resolved:
        inc.resolved_at = utcnow()
    elif prev_status == IncidentStatus.resolved:
        inc.resolved_at = None

    try:
        if proc is not None:
            photo_id = uuid.uuid4()
            uploaded_key = f"{inc.city_slug}/incidents/{inc.id}/{photo_id}.{proc.extension}"
            storage.put_object(uploaded_key, proc.clean_bytes, proc.content_type)
            db.add(
                IncidentPhoto(
                    id=photo_id,
                    incident_id=inc.id,
                    uploaded_by_id=officer.id,
                    kind=photo_kind,
                    storage_key=uploaded_key,
                    content_type=proc.content_type,
                    size_bytes=len(proc.clean_bytes),
                    width=proc.width,
                    height=proc.height,
                    exif_lat=proc.exif_lat,
                    exif_lon=proc.exif_lon,
                    exif_taken_at=proc.exif_taken_at,
                    faces_blurred=proc.faces_blurred,
                    plates_blurred=proc.plates_blurred,
                )
            )

        db.add(
            IncidentStatusEvent(
                incident_id=inc.id,
                from_status=prev_status,
                to_status=to_status,
                changed_by_id=officer.id,
                note=clean_note,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        if uploaded_key:
            with contextlib.suppress(Exception):
                storage.delete_object(uploaded_key)
        raise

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
    scores = priority.score_incidents_batch(db, [reloaded], reloaded.city_slug)
    return _detail_out(reloaded, _user_map(db, user_ids), scores.get(reloaded.id))


@router.get("/media/{photo_id}")
def serve_media(photo_id: uuid.UUID, db: Session = Depends(get_db)) -> Response:
    photo = db.get(IncidentPhoto, photo_id)
    if photo is None:
        raise api_error(404, "photo_not_found", "Photo not found.")
    result = storage.get_object(photo.storage_key)
    if result is None:
        raise api_error(404, "photo_missing", "Photo object is missing from storage.")
    data, content_type = result
    return Response(
        content=data,
        media_type=content_type or photo.content_type,
        headers={"Cache-Control": "public, max-age=86400"},
    )
