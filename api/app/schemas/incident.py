"""Pydantic v2 schemas for incidents, photos, workflow status history, moderation and stats."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from app.models import (
    IncidentCategory,
    IncidentStatus,
    LocationSource,
    ModerationStatus,
    PhotoKind,
)
from app.schemas.risk_priority import PriorityScoreOut


class PhotoInspectOut(BaseModel):
    width: int
    height: int
    content_type: str
    exif_lat: float | None
    exif_lon: float | None
    exif_taken_at: datetime | None
    within_city_bbox: bool
    faces_blurred: int = 0
    plates_blurred: int = 0


class IncidentPhotoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: PhotoKind
    url: str
    content_type: str
    width: int | None
    height: int | None
    exif_lat: float | None
    exif_lon: float | None
    faces_blurred: int = 0
    plates_blurred: int = 0
    created_at: datetime


class StatusEventOut(BaseModel):
    id: int
    from_status: IncidentStatus | None
    to_status: IncidentStatus
    changed_by_name: str | None
    changed_by_role: str | None
    note: str | None
    created_at: datetime


class IncidentSummaryOut(BaseModel):
    id: uuid.UUID
    short_code: str
    city_slug: str
    category: IncidentCategory
    status: IncidentStatus
    moderation_status: ModerationStatus
    moderated_at: datetime | None = None
    moderation_note: str | None = None
    ai_suggested_category: str | None = None
    ai_confidence: float | None = None
    ai_model_status: str = "not_trained"
    ai_severity_cues: dict[str, Any] | None = None
    ai_boxes: list[dict[str, Any]] | None = None
    severity: int | None
    description: str | None
    address_hint: str | None
    lat: float
    lon: float
    h3_index: str | None
    location_source: LocationSource
    reporter_count: int
    assigned_to_id: uuid.UUID | None
    assigned_to_name: str | None
    thumbnail_url: str | None
    photo_count: int
    priority: PriorityScoreOut | None = None
    department: str | None = None
    work_order_ref: str | None = None
    sla_due_at: datetime | None = None
    inspection_notes: str | None = None
    closure_verified_at: datetime | None = None
    is_overdue: bool = False
    resolved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class IncidentDetailOut(IncidentSummaryOut):
    photos: list[IncidentPhotoOut]
    status_history: list[StatusEventOut]


class IncidentStatsOut(BaseModel):
    total: int
    open_count: int
    resolved_count: int
    pending_review_count: int = 0
    by_category: dict[str, int]
    by_status: dict[str, int]
    median_resolve_minutes: float | None


class IncidentListOut(BaseModel):
    items: list[IncidentSummaryOut]
    stats: IncidentStatsOut


class CreateIncidentOut(BaseModel):
    incident: IncidentDetailOut
    merged_into_existing: bool = False
    merge_distance_m: float | None = None
    merge_similarity: float | None = None
