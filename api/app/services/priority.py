"""PriorityAI transparent, configurable-weight operational scoring for incidents.

Combines 5 real signals into a 0-100 score with full per-factor breakdown:
  1. severity     - verified incident severity (or CivicSense lexicon hint if unverified)
  2. reporters    - log-scaled independent citizen confirmations (reporter_count)
  3. criticality  - real OSM hospital, school, road & priority-waterway proximity
  4. age          - hours open (caps at 168h / 7d; 0 for resolved incidents)
  5. hex_risk     - real 48h RiskCast H3 probability (omitted & weights renormalized when untrained)
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.models import (
    H3RiskPrediction,
    H3Terrain,
    Incident,
    IncidentStatus,
    OsmFeature,
    PriorityConfig,
    User,
)

DEFAULT_WEIGHTS: dict[str, float] = {
    "severity": 0.30,
    "reporters": 0.20,
    "criticality": 0.20,
    "age": 0.15,
    "hex_risk": 0.15,
}


@dataclass(frozen=True)
class PriorityFactor:
    key: str
    label: str
    raw_value: str
    normalized: float | None
    weight: float
    contribution: float
    detail: str


@dataclass(frozen=True)
class PriorityScore:
    total_score: float
    band: str
    riskcast_available: bool
    weights_used: dict[str, float]
    factors: list[PriorityFactor]


def _normalize_weights(raw: dict[str, float]) -> dict[str, float]:
    cleaned = {k: max(0.0, float(v)) for k, v in raw.items()}
    total = sum(cleaned.values())
    if total <= 0:
        return dict(DEFAULT_WEIGHTS)
    return {k: round(v / total, 4) for k, v in cleaned.items()}


def get_priority_config(db: Session, city_slug: str) -> PriorityConfig:
    cfg = db.get(PriorityConfig, city_slug)
    if cfg is not None:
        return cfg
    return PriorityConfig(
        city_slug=city_slug,
        w_severity=DEFAULT_WEIGHTS["severity"],
        w_reporters=DEFAULT_WEIGHTS["reporters"],
        w_criticality=DEFAULT_WEIGHTS["criticality"],
        w_age=DEFAULT_WEIGHTS["age"],
        w_hex_risk=DEFAULT_WEIGHTS["hex_risk"],
        updated_at=utcnow(),
    )


def update_priority_config(
    db: Session,
    city_slug: str,
    weights: dict[str, float],
    updated_by: User,
) -> PriorityConfig:
    norm = _normalize_weights(weights)
    cfg = db.get(PriorityConfig, city_slug)
    if cfg is None:
        cfg = PriorityConfig(city_slug=city_slug)
        db.add(cfg)
    cfg.w_severity = norm["severity"]
    cfg.w_reporters = norm["reporters"]
    cfg.w_criticality = norm["criticality"]
    cfg.w_age = norm["age"]
    cfg.w_hex_risk = norm["hex_risk"]
    cfg.updated_by_id = updated_by.id
    cfg.updated_at = utcnow()
    db.commit()
    db.refresh(cfg)
    return cfg


def config_to_weight_dict(cfg: PriorityConfig) -> dict[str, float]:
    return _normalize_weights(
        {
            "severity": cfg.w_severity,
            "reporters": cfg.w_reporters,
            "criticality": cfg.w_criticality,
            "age": cfg.w_age,
            "hex_risk": cfg.w_hex_risk,
        }
    )


def _priority_band(score: float) -> str:
    if score >= 75.0:
        return "critical"
    if score >= 55.0:
        return "high"
    if score >= 35.0:
        return "medium"
    return "low"


def score_incidents_batch(
    db: Session,
    incidents: list[Incident],
    city_slug: str,
) -> dict[Any, PriorityScore]:
    """Compute PriorityAI scores + transparent breakdowns in batched queries (zero N+1)."""
    if not incidents:
        return {}

    cfg = get_priority_config(db, city_slug)
    base_weights = config_to_weight_dict(cfg)

    h3_cells = {inc.h3_index for inc in incidents if inc.h3_index}

    terrain_map: dict[str, H3Terrain] = {}
    if h3_cells:
        for t in db.scalars(
            select(H3Terrain).where(
                H3Terrain.city_slug == city_slug,
                H3Terrain.h3_index.in_(h3_cells),
            )
        ).all():
            terrain_map[t.h3_index] = t

    # Fallback OSM counts per H3 cell in case DEM terrain wasn't ingested for a cell
    osm_by_cell: dict[str, dict[str, int]] = {}
    if h3_cells:
        for feat in db.scalars(
            select(OsmFeature).where(
                OsmFeature.city_slug == city_slug,
                OsmFeature.h3_index.in_(h3_cells),
            )
        ).all():
            if not feat.h3_index:
                continue
            bucket = osm_by_cell.setdefault(
                feat.h3_index, {"hospital": 0, "school": 0, "road": 0, "priority_waterway": 0}
            )
            if feat.feature_type in bucket:
                bucket[feat.feature_type] += 1
            if feat.is_priority_waterway:
                bucket["priority_waterway"] += 1

    # Load 48h RiskCast predictions for matching (h3_index, category)
    risk_map: dict[tuple[str, str], H3RiskPrediction] = {}
    if h3_cells:
        for pred in db.scalars(
            select(H3RiskPrediction).where(
                H3RiskPrediction.city_slug == city_slug,
                H3RiskPrediction.horizon_hours == 48,
                H3RiskPrediction.h3_index.in_(h3_cells),
            )
        ).all():
            risk_map[(pred.h3_index, pred.category.value)] = pred

    now = utcnow()
    out: dict[Any, PriorityScore] = {}

    for inc in incidents:
        # 1. Severity factor
        if inc.severity is not None:
            sev_val = max(1, min(5, int(inc.severity)))
            sev_norm = sev_val / 5.0
            sev_raw = f"{sev_val}/5"
            sev_detail = "Verified severity rating"
        elif (
            isinstance(inc.ai_severity_cues, dict)
            and inc.ai_severity_cues.get("severity_hint") is not None
        ):
            hint = max(1, min(5, int(inc.ai_severity_cues["severity_hint"])))
            sev_norm = hint / 5.0
            sev_raw = f"{hint}/5 (lexicon)"
            cues = inc.ai_severity_cues.get("matched_cues") or []
            sev_detail = (
                f"CivicSense cues: {', '.join(cues[:3])}" if cues else "Multilingual cue hint"
            )
        else:
            sev_norm = 0.40
            sev_raw = "unrated"
            sev_detail = "Default neutral severity until officer rates"

        # 2. Reporters factor
        rep_cnt = max(1, int(inc.reporter_count))
        rep_norm = min(1.0, math.log1p(rep_cnt) / math.log1p(10))
        rep_raw = f"{rep_cnt}"
        rep_detail = f"{rep_cnt} independent citizen report(s)"

        # 3. OSM criticality factor (hospitals, schools, roads, priority nullah waterways)
        ter = terrain_map.get(inc.h3_index) if inc.h3_index else None
        osm = osm_by_cell.get(inc.h3_index, {}) if inc.h3_index else {}
        hospitals = max(ter.hospital_count if ter else 0, osm.get("hospital", 0))
        schools = max(ter.school_count if ter else 0, osm.get("school", 0))
        roads = max(ter.road_count if ter else 0, osm.get("road", 0))
        prio_water = osm.get("priority_waterway", 0)

        crit_points = (
            min(0.45, hospitals * 0.25)
            + min(0.30, schools * 0.15)
            + min(0.15, (roads / 25.0) * 0.15)
            + (0.20 if prio_water > 0 else 0.0)
        )
        crit_norm = min(1.0, round(crit_points, 4))
        crit_raw = f"H:{hospitals} S:{schools} R:{roads}"
        crit_parts = []
        if hospitals:
            crit_parts.append(f"{hospitals} hospital(s)")
        if schools:
            crit_parts.append(f"{schools} school(s)")
        if prio_water:
            crit_parts.append("priority nullah corridor")
        if roads:
            crit_parts.append(f"{roads} road(s)")
        crit_detail = (
            f"OSM in hex: {', '.join(crit_parts)}" if crit_parts else "No critical OSM POIs in hex"
        )

        # 4. Age factor
        if inc.status == IncidentStatus.resolved:
            age_hours = 0.0
            age_norm = 0.0
            age_raw = "resolved"
            age_detail = "Incident resolved"
        else:
            age_hours = max(0.0, (now - inc.created_at).total_seconds() / 3600.0)
            age_norm = min(1.0, age_hours / 168.0)
            age_raw = f"{age_hours:.1f}h" if age_hours < 48 else f"{age_hours / 24.0:.1f}d"
            age_detail = f"Open for {age_raw} (caps at 7d)"

        # 5. RiskCast 48h H3 risk factor (honest omission when untrained)
        pred = risk_map.get((inc.h3_index, inc.category.value)) if inc.h3_index else None
        riskcast_available = pred is not None
        if pred is not None:
            active_weights = dict(base_weights)
            risk_norm: float | None = float(pred.probability)
            risk_raw = f"{pred.probability * 100:.0f}%"
            risk_detail = (
                f"RiskCast 48h ({'baseline' if pred.is_baseline else 'local'}): {pred.risk_band}"
            )
        else:
            active_weights = _normalize_weights(
                {k: (0.0 if k == "hex_risk" else v) for k, v in base_weights.items()}
            )
            active_weights["hex_risk"] = 0.0
            risk_norm = None
            risk_raw = "not_trained"
            risk_detail = "RiskCast not trained; remaining weights renormalized"

        factors = [
            PriorityFactor(
                key="severity",
                label="Severity",
                raw_value=sev_raw,
                normalized=round(sev_norm, 4),
                weight=active_weights["severity"],
                contribution=round(sev_norm * active_weights["severity"] * 100.0, 1),
                detail=sev_detail,
            ),
            PriorityFactor(
                key="reporters",
                label="Citizen Reports",
                raw_value=rep_raw,
                normalized=round(rep_norm, 4),
                weight=active_weights["reporters"],
                contribution=round(rep_norm * active_weights["reporters"] * 100.0, 1),
                detail=rep_detail,
            ),
            PriorityFactor(
                key="criticality",
                label="OSM Proximity",
                raw_value=crit_raw,
                normalized=round(crit_norm, 4),
                weight=active_weights["criticality"],
                contribution=round(crit_norm * active_weights["criticality"] * 100.0, 1),
                detail=crit_detail,
            ),
            PriorityFactor(
                key="age",
                label="Open Duration",
                raw_value=age_raw,
                normalized=round(age_norm, 4),
                weight=active_weights["age"],
                contribution=round(age_norm * active_weights["age"] * 100.0, 1),
                detail=age_detail,
            ),
            PriorityFactor(
                key="hex_risk",
                label="RiskCast 48h",
                raw_value=risk_raw,
                normalized=round(risk_norm, 4) if risk_norm is not None else None,
                weight=active_weights["hex_risk"],
                contribution=round((risk_norm or 0.0) * active_weights["hex_risk"] * 100.0, 1),
                detail=risk_detail,
            ),
        ]

        total = round(sum(f.contribution for f in factors), 1)
        total = min(100.0, max(0.0, total))
        out[inc.id] = PriorityScore(
            total_score=total,
            band=_priority_band(total),
            riskcast_available=riskcast_available,
            weights_used=active_weights,
            factors=factors,
        )

    return out
