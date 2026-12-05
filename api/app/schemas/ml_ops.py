"""Pydantic v2 schemas for UrbanEye, CivicSense, moderation and local Indore training data."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.models import IncidentCategory, TrainingImageSource
from app.schemas.incident import IncidentDetailOut


class UrbanEyeOut(BaseModel):
    status: str
    category: str | None
    confidence: float | None
    probabilities: dict[str, float] = Field(default_factory=dict)
    boxes: list[dict[str, Any]] = Field(default_factory=list)
    route_to_moderator: bool
    threshold: float
    model_version: str | None = None
    message: str


class CivicSenseOut(BaseModel):
    status: str
    script: str
    category: str | None
    confidence: float | None
    probabilities: dict[str, float] = Field(default_factory=dict)
    matched_cues: list[str] = Field(default_factory=list)
    severity_hint: int | None = None
    cue_source: str = "rule_lexicon"
    model_version: str | None = None
    message: str


class AnalyzeDraftOut(BaseModel):
    urbaneye: UrbanEyeOut
    civicsense: CivicSenseOut
    faces_blurred: int = 0
    plates_blurred: int = 0


class ModerationDecisionIn(BaseModel):
    decision: Literal["approved", "rejected"]
    corrected_category: IncidentCategory | None = None
    note: str | None = Field(default=None, max_length=500)


class CorrectLabelIn(BaseModel):
    category: IncidentCategory
    note: str | None = Field(default=None, max_length=500)


class CorrectLabelOut(BaseModel):
    incident: IncidentDetailOut
    training_images_recorded: int


class TrainingImageOut(BaseModel):
    id: uuid.UUID
    source: TrainingImageSource
    incident_id: uuid.UUID | None
    url: str
    label: IncidentCategory
    previous_ai_label: str | None
    notes: str | None
    width: int | None
    height: int | None
    faces_blurred: int
    plates_blurred: int
    labelled_by_name: str | None
    created_at: datetime


class TrainingDatasetStatsOut(BaseModel):
    total: int
    by_class: dict[str, int]
    by_source: dict[str, int]
    recent: list[TrainingImageOut]


class ModelStatusOut(BaseModel):
    module: str
    name: str
    status: str
    version: str | None
    trained_at: str | None
    dataset_name: str | None
    is_baseline: bool
    artifact_path: str | None
    artifact_present: bool
    confidence_threshold: float | None
    metrics: dict[str, Any] | None
    model_card_path: str | None
    message: str


class AdminModelsOut(BaseModel):
    models: list[ModelStatusOut]
    local_training: TrainingDatasetStatsOut
    pending_moderation_count: int
