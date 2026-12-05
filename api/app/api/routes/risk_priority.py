"""Phase 5 API routes for RiskCast H3 risk layers and PriorityAI weight configuration."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import api_error, require_admin, require_officer
from app.core.config import get_settings
from app.core.db import get_db
from app.models import IncidentCategory, User
from app.schemas.risk_priority import (
    PriorityWeightsIn,
    PriorityWeightsOut,
    RiskCastLayerOut,
    RiskCastRunOut,
)
from app.services import priority, riskcast

router = APIRouter(prefix="/api", tags=["risk-priority"])


@router.get("/riskcast/hexes", response_model=RiskCastLayerOut)
def get_riskcast_hexes(
    category: IncidentCategory = Query(default=IncidentCategory.WTR),
    horizon_hours: int = Query(default=48),
    db: Session = Depends(get_db),
) -> RiskCastLayerOut:
    """Return Indore H3 RiskCast polygons + plain-language SHAP factors (or honest not_trained)."""
    if horizon_hours not in (48, 168):
        raise api_error(422, "invalid_horizon", "horizon_hours must be 48 or 168.")
    payload = riskcast.get_riskcast_geojson(db, category=category, horizon_hours=horizon_hours)
    return RiskCastLayerOut(**payload)


@router.post("/admin/riskcast/run", response_model=RiskCastRunOut)
def trigger_riskcast_scoring(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> RiskCastRunOut:
    """Trigger RiskCast H3 scoring across Indore terrain cells using trained XGBoost weights."""
    result = riskcast.run_riskcast_inference(db)
    return RiskCastRunOut(**result)


@router.get("/priority/weights", response_model=PriorityWeightsOut)
def get_priority_weights(
    _: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> PriorityWeightsOut:
    city = get_settings().city
    cfg = priority.get_priority_config(db, city.slug)
    w = priority.config_to_weight_dict(cfg)
    return PriorityWeightsOut(
        city_slug=city.slug,
        severity=w["severity"],
        reporters=w["reporters"],
        criticality=w["criticality"],
        age=w["age"],
        hex_risk=w["hex_risk"],
        updated_at=cfg.updated_at,
    )


@router.put("/admin/priority/weights", response_model=PriorityWeightsOut)
def update_priority_weights(
    payload: PriorityWeightsIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> PriorityWeightsOut:
    city = get_settings().city
    cfg = priority.update_priority_config(
        db,
        city.slug,
        {
            "severity": payload.severity,
            "reporters": payload.reporters,
            "criticality": payload.criticality,
            "age": payload.age,
            "hex_risk": payload.hex_risk,
        },
        admin,
    )
    w = priority.config_to_weight_dict(cfg)
    return PriorityWeightsOut(
        city_slug=city.slug,
        severity=w["severity"],
        reporters=w["reporters"],
        criticality=w["criticality"],
        age=w["age"],
        hex_risk=w["hex_risk"],
        updated_at=cfg.updated_at,
    )
