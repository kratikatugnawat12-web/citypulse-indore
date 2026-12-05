"""Pydantic v2 schemas for RiskCast H3 predictions and PriorityAI scoring & weights."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, model_validator


class PriorityFactorOut(BaseModel):
    key: str
    label: str
    raw_value: str
    normalized: float | None
    weight: float
    contribution: float
    detail: str


class PriorityScoreOut(BaseModel):
    total_score: float
    band: str
    riskcast_available: bool
    weights_used: dict[str, float]
    factors: list[PriorityFactorOut]


class PriorityWeightsIn(BaseModel):
    severity: float = Field(ge=0.0, le=100.0)
    reporters: float = Field(ge=0.0, le=100.0)
    criticality: float = Field(ge=0.0, le=100.0)
    age: float = Field(ge=0.0, le=100.0)
    hex_risk: float = Field(ge=0.0, le=100.0)

    @model_validator(mode="after")
    def _ensure_positive_sum(self) -> PriorityWeightsIn:
        if (self.severity + self.reporters + self.criticality + self.age + self.hex_risk) <= 0.0:
            raise ValueError("At least one PriorityAI weight must be greater than zero.")
        return self


class PriorityWeightsOut(BaseModel):
    city_slug: str
    severity: float
    reporters: float
    criticality: float
    age: float
    hex_risk: float
    updated_at: datetime


class RiskCastLayerOut(BaseModel):
    status: str
    is_baseline: bool
    model_version: str | None
    category: str
    horizon_hours: int
    computed_at: str | None
    total_hexes: int
    high_risk_hex_count: int
    message: str
    geojson: dict[str, Any]


class RiskCastRunOut(BaseModel):
    status: str
    cells_scored: int
    models_scored: list[str] = Field(default_factory=list)
    model_version: str | None = None
    is_baseline: bool = True
    computed_at: str | None = None
    message: str
