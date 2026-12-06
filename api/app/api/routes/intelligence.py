"""Additive Urban Intelligence & Municipal Workflow endpoints (zero breaking changes)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import api_error, get_current_user, require_officer
from app.core.config import get_settings
from app.core.db import get_db, utcnow
from app.models import Incident, IncidentCategory, IncidentStatus, User
from app.services import intelligence

router = APIRouter(prefix="/api", tags=["intelligence"])


class DraftDuplicateCheckIn(BaseModel):
    category: IncidentCategory
    lat: float
    lon: float
    description: str | None = Field(default=None, max_length=2000)
    address_hint: str | None = Field(default=None, max_length=240)


class WorkflowUpdateIn(BaseModel):
    department: str | None = Field(default=None, max_length=64)
    work_order_ref: str | None = Field(default=None, max_length=64)
    sla_due_at: datetime | None = None
    inspection_notes: str | None = Field(default=None, max_length=2000)
    verify_closure: bool | None = None


@router.get("/intelligence/duplicates")
def list_duplicate_candidates(
    min_score: float = Query(default=0.48, ge=0.1, le=0.99),
    max_distance_m: float = Query(default=250.0, ge=20.0, le=1000.0),
    _officer: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    city_slug = get_settings().city.slug
    return intelligence.find_duplicate_candidates_for_review(
        db, city_slug=city_slug, min_score=min_score, max_distance_m=max_distance_m
    )


@router.post("/intelligence/duplicates/check")
def check_draft_duplicates(
    body: DraftDuplicateCheckIn,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    city_slug = get_settings().city.slug
    return intelligence.check_draft_duplicates(
        db,
        city_slug=city_slug,
        category=body.category.value,
        lat=body.lat,
        lon=body.lon,
        description=body.description,
        address_hint=body.address_hint,
    )


@router.get("/intelligence/xai")
def explainable_ai_overview(
    horizon_hours: int = Query(default=48),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if horizon_hours not in (48, 168):
        raise api_error(422, "invalid_horizon", "horizon_hours must be 48 or 168.")
    city_slug = get_settings().city.slug
    return intelligence.build_xai_overview(db, city_slug=city_slug, horizon_hours=horizon_hours)


@router.get("/intelligence/cleanliness")
def cleanliness_intelligence(db: Session = Depends(get_db)) -> dict[str, Any]:
    city_slug = get_settings().city.slug
    return intelligence.build_cleanliness_intelligence(db, city_slug=city_slug)


@router.get("/intelligence/timeline")
def timeline_intelligence(
    period_a: str | None = Query(default=None),
    period_b: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    city_slug = get_settings().city.slug
    return intelligence.build_timeline_intelligence(
        db, city_slug=city_slug, period_a=period_a, period_b=period_b
    )


@router.get("/intelligence/report")
def municipal_report(
    report_type: str = Query(default="city_overview"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    city_slug = get_settings().city.slug
    return intelligence.build_municipal_report(db, city_slug=city_slug, report_type=report_type)


@router.get("/workflow/overdue")
def overdue_cases(
    _officer: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    city_slug = get_settings().city.slug
    now = utcnow()
    open_cases = list(
        db.scalars(
            select(Incident)
            .where(Incident.city_slug == city_slug, Incident.status != IncidentStatus.resolved)
            .order_by(Incident.created_at.asc())
        ).all()
    )
    overdue = [i for i in open_cases if i.sla_due_at and i.sla_due_at < now]
    pending_sla = [i for i in open_cases if i.sla_due_at and i.sla_due_at >= now]
    return {
        "departments": intelligence.DEPARTMENTS,
        "total_open": len(open_cases),
        "overdue_count": len(overdue),
        "on_track_sla_count": len(pending_sla),
        "overdue_items": [
            {
                "id": str(i.id),
                "short_code": i.short_code,
                "category": i.category.value,
                "status": i.status.value,
                "department": i.department,
                "work_order_ref": i.work_order_ref,
                "sla_due_at": i.sla_due_at.isoformat() if i.sla_due_at else None,
            }
            for i in overdue
        ],
    }


@router.patch("/workflow/incidents/{incident_id}")
def update_incident_workflow(
    incident_id: uuid.UUID,
    body: WorkflowUpdateIn,
    officer: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    inc = db.scalar(select(Incident).where(Incident.id == incident_id))
    if inc is None:
        raise api_error(404, "incident_not_found", "Incident not found.")

    if body.department is not None:
        inc.department = body.department.strip() or None
    if body.work_order_ref is not None:
        inc.work_order_ref = body.work_order_ref.strip() or None
    if body.sla_due_at is not None:
        inc.sla_due_at = body.sla_due_at
    if body.inspection_notes is not None:
        inc.inspection_notes = body.inspection_notes.strip() or None
    if body.verify_closure is True:
        inc.closure_verified_by_id = officer.id
        inc.closure_verified_at = utcnow()
    elif body.verify_closure is False:
        inc.closure_verified_by_id = None
        inc.closure_verified_at = None

    inc.updated_at = utcnow()
    db.commit()
    db.refresh(inc)
    return {
        "id": str(inc.id),
        "short_code": inc.short_code,
        "department": inc.department,
        "work_order_ref": inc.work_order_ref,
        "sla_due_at": inc.sla_due_at.isoformat() if inc.sla_due_at else None,
        "inspection_notes": inc.inspection_notes,
        "closure_verified_at": (
            inc.closure_verified_at.isoformat() if inc.closure_verified_at else None
        ),
        "is_overdue": bool(
            inc.sla_due_at and inc.status != IncidentStatus.resolved and inc.sla_due_at < utcnow()
        ),
    }
