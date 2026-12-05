"""RiskCast 48h & 7d H3 risk forecasting service with exact XGBoost TreeSHAP explanations.

Never fabricates predictions:
- If no trained artifact exists at RISKCAST_MODEL_PATH, returns status='not_trained'
  and writes zero rows to h3_risk_predictions.
- When trained, scores all Indore H3 terrain cells using live Open-Meteo rainfall/monsoon,
  Copernicus DEM elevation/slope, OSM infrastructure counts, and real Postgres 30-day
  incident history, computing exact TreeSHAP feature contributions via XGBoost
  `pred_contribs=True`.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import h3
import joblib
import numpy as np
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import REPO_ROOT, get_settings
from app.core.db import utcnow
from app.models import (
    H3RiskPrediction,
    H3Terrain,
    Incident,
    IncidentCategory,
    ModerationStatus,
)
from app.services import ingestion

logger = logging.getLogger(__name__)

RISKCAST_FEATURES: tuple[str, ...] = (
    "rain_24h_mm",
    "rain_72h_mm",
    "forecast_48h_mm",
    "is_monsoon",
    "elevation_m",
    "slope_deg",
    "relative_elevation_m",
    "is_low_lying",
    "road_count",
    "waterway_count",
    "drain_count",
    "hospital_count",
    "school_count",
    "street_lamp_count",
    "hist_incidents_30d",
    "hist_cat_incidents_30d",
    "neighbor_incidents_30d",
)

SUPPORTED_HORIZONS: tuple[int, ...] = (48, 168)

_CACHED_BUNDLE: dict[str, Any] | None = None
_CACHED_PATH: str | None = None
_CACHED_MTIME: float | None = None


def _resolve_repo_path(rel_or_abs: str) -> Path:
    p = Path(rel_or_abs)
    return p if p.is_absolute() else (REPO_ROOT / p)


def reset_cache() -> None:
    global _CACHED_BUNDLE, _CACHED_PATH, _CACHED_MTIME
    _CACHED_BUNDLE = None
    _CACHED_PATH = None
    _CACHED_MTIME = None


def risk_band_for_prob(prob: float) -> str:
    if prob >= 0.75:
        return "critical"
    if prob >= 0.50:
        return "high"
    if prob >= 0.25:
        return "elevated"
    return "low"


def _describe_factor(feature: str, val: float, shap_val: float) -> str:
    verb = "increases risk" if shap_val >= 0 else "reduces risk"
    if feature == "rain_24h_mm":
        return f"24h rainfall ({val:.1f} mm) {verb}"
    if feature == "rain_72h_mm":
        return f"72h cumulative rainfall ({val:.1f} mm) {verb}"
    if feature == "forecast_48h_mm":
        return f"48h forecast rain ({val:.1f} mm) {verb}"
    if feature == "is_monsoon":
        return f"{'Monsoon season (Jun-Sep)' if val >= 0.5 else 'Non-monsoon period'} {verb}"
    if feature == "elevation_m":
        return f"Hex elevation ({val:.0f} m) {verb}"
    if feature == "slope_deg":
        return f"Terrain slope ({val:.1f} deg) {verb}"
    if feature == "relative_elevation_m":
        return f"Relative elevation vs neighbours ({val:+.1f} m) {verb}"
    if feature == "is_low_lying":
        return f"{'Low-lying DEM depression' if val >= 0.5 else 'Non-depression terrain'} {verb}"
    if feature == "road_count":
        return f"{int(round(val))} OSM road segment(s) in hex {verb}"
    if feature == "waterway_count":
        return f"{int(round(val))} waterway/nullah segment(s) in hex {verb}"
    if feature == "drain_count":
        return f"{int(round(val))} mapped drain(s) in hex {verb}"
    if feature == "hospital_count":
        return f"{int(round(val))} hospital/clinic facility(s) nearby {verb}"
    if feature == "school_count":
        return f"{int(round(val))} school(s) nearby {verb}"
    if feature == "street_lamp_count":
        return f"{int(round(val))} mapped street lamp(s) {verb}"
    if feature == "hist_incidents_30d":
        return f"{int(round(val))} total incident(s) in hex over 30d {verb}"
    if feature == "hist_cat_incidents_30d":
        return f"{int(round(val))} same-category incident(s) in hex over 30d {verb}"
    if feature == "neighbor_incidents_30d":
        return f"{int(round(val))} incident(s) in neighbouring hexes over 30d {verb}"
    return f"{feature} ({val:.2f}) {verb}"


def format_shap_explanations(
    feature_names: list[str],
    shap_row: np.ndarray,
    feature_row: np.ndarray,
    top_k: int = 4,
) -> list[dict[str, Any]]:
    """Convert raw XGBoost TreeSHAP contributions into plain-language operational factors."""
    # Last column of pred_contribs=True is the bias term; exclude it.
    n = len(feature_names)
    contribs = shap_row[:n]
    order = sorted(range(n), key=lambda i: abs(float(contribs[i])), reverse=True)
    factors: list[dict[str, Any]] = []
    for idx in order[:top_k]:
        sv = float(contribs[idx])
        if abs(sv) < 1e-4:
            continue
        feat = feature_names[idx]
        val = float(feature_row[idx])
        factors.append(
            {
                "feature": feat,
                "label": _describe_factor(feat, val, sv),
                "shap_value": round(sv, 4),
                "direction": "up" if sv >= 0 else "down",
                "value": round(val, 3),
            }
        )
    return factors


def _load_bundle(path: Path) -> dict[str, Any]:
    global _CACHED_BUNDLE, _CACHED_PATH, _CACHED_MTIME
    mtime = path.stat().st_mtime
    if _CACHED_BUNDLE is not None and str(path) == _CACHED_PATH and mtime == _CACHED_MTIME:
        return _CACHED_BUNDLE
    bundle = joblib.load(path)
    _CACHED_BUNDLE = bundle
    _CACHED_PATH = str(path)
    _CACHED_MTIME = mtime
    return bundle


def _build_city_feature_rows(
    db: Session,
    city_slug: str,
    category: IncidentCategory,
    feature_names: list[str],
) -> tuple[list[str], np.ndarray]:
    settings = get_settings()
    terrains = list(db.scalars(select(H3Terrain).where(H3Terrain.city_slug == city_slug)).all())
    if not terrains:
        return [], np.empty((0, len(feature_names)), dtype=np.float32)

    weather = ingestion.get_weather_summary(db)
    rain_24h = float(weather.get("rain_24h_mm") or 0.0)
    rain_72h = float(weather.get("rain_72h_mm") or 0.0)
    forecast_48h = float(weather.get("forecast_48h_mm") or 0.0)
    local_month = datetime.now(ZoneInfo(settings.city.timezone)).month
    is_monsoon = 1.0 if local_month in settings.city.monsoon_months else 0.0

    cutoff = utcnow() - timedelta(days=30)
    recent_incidents = list(
        db.scalars(
            select(Incident).where(
                Incident.city_slug == city_slug,
                Incident.created_at >= cutoff,
                Incident.moderation_status != ModerationStatus.rejected,
            )
        ).all()
    )

    total_by_cell: dict[str, int] = {}
    cat_by_cell: dict[str, int] = {}
    for inc in recent_incidents:
        if not inc.h3_index:
            continue
        total_by_cell[inc.h3_index] = total_by_cell.get(inc.h3_index, 0) + 1
        if inc.category == category:
            cat_by_cell[inc.h3_index] = cat_by_cell.get(inc.h3_index, 0) + 1

    cell_ids: list[str] = []
    matrix_rows: list[list[float]] = []

    for cell in terrains:
        neighbors = set(h3.grid_disk(cell.h3_index, 1)) - {cell.h3_index}
        neighbor_count = sum(total_by_cell.get(nb, 0) for nb in neighbors)

        row_map = {
            "rain_24h_mm": rain_24h,
            "rain_72h_mm": rain_72h,
            "forecast_48h_mm": forecast_48h,
            "is_monsoon": is_monsoon,
            "elevation_m": float(cell.elevation_m),
            "slope_deg": float(cell.slope_deg),
            "relative_elevation_m": float(cell.relative_elevation_m),
            "is_low_lying": 1.0 if cell.is_low_lying else 0.0,
            "road_count": float(cell.road_count),
            "waterway_count": float(cell.waterway_count),
            "drain_count": float(cell.drain_count),
            "hospital_count": float(cell.hospital_count),
            "school_count": float(cell.school_count),
            "street_lamp_count": float(cell.street_lamp_count),
            "hist_incidents_30d": float(total_by_cell.get(cell.h3_index, 0)),
            "hist_cat_incidents_30d": float(cat_by_cell.get(cell.h3_index, 0)),
            "neighbor_incidents_30d": float(neighbor_count),
        }
        cell_ids.append(cell.h3_index)
        matrix_rows.append([float(row_map.get(f, 0.0)) for f in feature_names])

    return cell_ids, np.asarray(matrix_rows, dtype=np.float32)


def run_riskcast_inference(db: Session) -> dict[str, Any]:
    """Score all Indore H3 cells for 48h & 7d horizons using the trained RiskCast bundle."""
    settings = get_settings()
    city_slug = settings.city.slug
    model_path = _resolve_repo_path(settings.riskcast_model_path)

    if not model_path.is_file():
        return {
            "status": "not_trained",
            "cells_scored": 0,
            "model_version": None,
            "is_baseline": True,
            "message": (
                "RiskCast model artifact not trained yet. Train on public 311 open data "
                "or local Indore incidents with ml/riskcast/train.py."
            ),
        }

    import xgboost as xgb

    bundle = _load_bundle(model_path)
    feature_names: list[str] = list(bundle.get("features", RISKCAST_FEATURES))
    models_map: dict[str, Any] = bundle.get("models", {})
    version = str(bundle.get("version", "riskcast_v1"))
    is_baseline = bool(bundle.get("is_baseline", True))
    now = utcnow()

    total_written = 0
    scored_keys: list[str] = []

    for key, clf in models_map.items():
        # Key format: "{CAT}_{HORIZON}", e.g. "WTR_48", "PTH_168"
        parts = key.split("_")
        if len(parts) != 2:
            continue
        cat_str, horizon_str = parts[0], parts[1]
        try:
            category = IncidentCategory(cat_str)
            horizon_hours = int(horizon_str)
        except ValueError:
            continue

        cell_ids, x_mat = _build_city_feature_rows(db, city_slug, category, feature_names)
        if not cell_ids:
            continue

        probs = clf.predict_proba(x_mat)[:, 1]
        booster = clf.get_booster()
        dmat = xgb.DMatrix(x_mat, feature_names=feature_names)
        shap_matrix = booster.predict(dmat, pred_contribs=True)

        rows_to_upsert: list[dict[str, Any]] = []
        for idx, cell_id in enumerate(cell_ids):
            p = round(float(np.clip(probs[idx], 0.0, 1.0)), 4)
            factors = format_shap_explanations(feature_names, shap_matrix[idx], x_mat[idx], top_k=4)
            rows_to_upsert.append(
                {
                    "city_slug": city_slug,
                    "h3_index": cell_id,
                    "category": category,
                    "horizon_hours": horizon_hours,
                    "probability": p,
                    "risk_band": risk_band_for_prob(p),
                    "model_version": version,
                    "is_baseline": is_baseline,
                    "top_factors": factors,
                    "computed_at": now,
                }
            )

        stmt = pg_insert(H3RiskPrediction).values(rows_to_upsert)
        stmt = stmt.on_conflict_do_update(
            constraint="uq_h3_risk_city_cell_cat_horizon",
            set_={
                "probability": stmt.excluded.probability,
                "risk_band": stmt.excluded.risk_band,
                "model_version": stmt.excluded.model_version,
                "is_baseline": stmt.excluded.is_baseline,
                "top_factors": stmt.excluded.top_factors,
                "computed_at": stmt.excluded.computed_at,
            },
        )
        db.execute(stmt)
        total_written += len(rows_to_upsert)
        scored_keys.append(key)

    db.commit()
    return {
        "status": "scored",
        "cells_scored": total_written,
        "models_scored": scored_keys,
        "model_version": version,
        "is_baseline": is_baseline,
        "computed_at": now.isoformat(),
        "message": (
            f"Scored {total_written} H3 cell predictions across {len(scored_keys)} model(s)."
        ),
    }


def get_riskcast_geojson(
    db: Session,
    *,
    category: IncidentCategory,
    horizon_hours: int,
) -> dict[str, Any]:
    """Return H3 risk GeoJSON polygons + plain-language SHAP explanations or honest empty state."""
    settings = get_settings()
    city_slug = settings.city.slug
    model_info = get_model_status()

    rows = list(
        db.scalars(
            select(H3RiskPrediction)
            .where(
                H3RiskPrediction.city_slug == city_slug,
                H3RiskPrediction.category == category,
                H3RiskPrediction.horizon_hours == horizon_hours,
            )
            .order_by(H3RiskPrediction.probability.desc())
        ).all()
    )

    if not rows:
        return {
            "status": model_info["status"],
            "is_baseline": model_info["is_baseline"],
            "model_version": model_info["version"],
            "category": category.value,
            "horizon_hours": horizon_hours,
            "computed_at": None,
            "total_hexes": 0,
            "high_risk_hex_count": 0,
            "message": (
                "RiskCast model is trained; run RiskCast scoring from Admin to populate H3 hexes."
                if model_info["artifact_present"]
                else model_info["message"]
            ),
            "geojson": {"type": "FeatureCollection", "features": []},
        }

    features: list[dict[str, Any]] = []
    high_risk_count = 0
    latest_computed: datetime | None = None

    for row in rows:
        if row.probability >= 0.50:
            high_risk_count += 1
        if latest_computed is None or row.computed_at > latest_computed:
            latest_computed = row.computed_at
        boundary = h3.cell_to_boundary(row.h3_index)
        ring = [[round(lon, 6), round(lat, 6)] for lat, lon in boundary]
        if ring:
            ring.append(ring[0])
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {
                    "h3_index": row.h3_index,
                    "category": row.category.value,
                    "horizon_hours": row.horizon_hours,
                    "probability": round(float(row.probability), 4),
                    "risk_band": row.risk_band,
                    "is_baseline": row.is_baseline,
                    "model_version": row.model_version,
                    "top_factors": row.top_factors or [],
                },
            }
        )

    return {
        "status": "trained",
        "is_baseline": bool(rows[0].is_baseline),
        "model_version": rows[0].model_version,
        "category": category.value,
        "horizon_hours": horizon_hours,
        "computed_at": latest_computed.isoformat() if latest_computed else None,
        "total_hexes": len(features),
        "high_risk_hex_count": high_risk_count,
        "message": (
            "Baseline public-311 RiskCast forecast active (retrain on Indore data when ready)."
            if rows[0].is_baseline
            else "Local Indore RiskCast forecast active."
        ),
        "geojson": {"type": "FeatureCollection", "features": features},
    }


def get_model_status() -> dict[str, Any]:
    """Return honest RiskCast model artifact & spatial-CV evaluation status."""
    settings = get_settings()
    model_path = _resolve_repo_path(settings.riskcast_model_path)
    metrics_path = _resolve_repo_path(settings.riskcast_metrics_path)

    metrics_payload: dict[str, Any] | None = None
    if metrics_path.is_file():
        try:
            metrics_payload = json.loads(metrics_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            metrics_payload = None

    artifact_present = model_path.is_file()
    status = "trained" if artifact_present else "not_trained"

    return {
        "module": "riskcast",
        "name": "RiskCast (48h & 7d H3 Risk Forecast)",
        "status": status,
        "version": metrics_payload.get("version") if metrics_payload else None,
        "trained_at": metrics_payload.get("trained_at") if metrics_payload else None,
        "dataset_name": metrics_payload.get("dataset_name") if metrics_payload else None,
        "is_baseline": bool(metrics_payload.get("is_baseline", True)) if metrics_payload else False,
        "artifact_path": str(settings.riskcast_model_path),
        "artifact_present": artifact_present,
        "confidence_threshold": None,
        "metrics": metrics_payload.get("metrics") if metrics_payload else None,
        "model_card_path": "models/riskcast/MODEL_CARD.md",
        "message": (
            "Trained RiskCast XGBoost spatial-CV model loaded."
            if artifact_present
            else (
                "Not trained yet. Download public 311 open data (baseline) or accumulate "
                "local Indore incidents and run ml/riskcast/train.py."
            )
        ),
    }
