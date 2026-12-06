"""Urban Intelligence analytics services built strictly on real CityPulse PostGIS & ML data.

Modules:
- AI Duplicate Detection for human review (text + image + geo + category + time)
- Explainable AI overview (global TreeSHAP feature importance, model metrics, freshness, limits)
- Cleanliness Intelligence (explicit transparent calculation methodology, GAR trends & hotspots)
- Time-Travel historical explorer (real recorded buckets & Period A vs Period B comparison)
- Smart Municipal Reports (7 structured report types backed exclusively by real DB records)
"""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Any

import h3
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, selectinload

from app.core.db import utcnow
from app.models import (
    DataSource,
    H3RiskPrediction,
    Incident,
    IncidentCategory,
    IncidentStatus,
    ModerationStatus,
    Ward,
    WeatherHourly,
)
from app.services import civicsense, clip_embed, priority, riskcast, urbaneye

CATEGORY_LABELS: dict[str, str] = {
    "WTR": "Waterlogging",
    "PTH": "Pothole",
    "GAR": "Garbage accumulation",
    "LGT": "Broken streetlight",
    "INF": "Damaged infrastructure",
}

DEFAULT_DEPARTMENT_BY_CATEGORY: dict[str, str] = {
    "GAR": "Solid Waste & Sanitation",
    "WTR": "Stormwater & Drainage",
    "PTH": "Roads & Bridges",
    "LGT": "Street Lighting & Electrical",
    "INF": "Civil Infrastructure",
}

DEPARTMENTS: list[str] = [
    "Solid Waste & Sanitation",
    "Stormwater & Drainage",
    "Roads & Bridges",
    "Street Lighting & Electrical",
    "Civil Infrastructure",
    "General Municipal Works",
]


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _tokenize(text_val: str | None) -> set[str]:
    if not text_val:
        return set()
    tokens = re.findall(r"[a-zA-Z0-9\u0900-\u097F]{2,}", text_val.lower())
    stop = {"the", "and", "near", "road", "issue", "indore", "with", "for", "from", "this", "that"}
    return {t for t in tokens if t not in stop}


def _text_similarity(a: str | None, b: str | None) -> float:
    ta, tb = _tokenize(a), _tokenize(b)
    if not ta or not tb:
        return 0.0
    inter = len(ta & tb)
    union = len(ta | tb)
    return round(inter / union, 4) if union > 0 else 0.0


def _ward_map_for_incidents(db: Session, city_slug: str) -> tuple[dict[str, str], int]:
    """Return {incident_id_str: ward_name} using PostGIS ST_Contains when wards are imported."""
    ward_count = int(
        db.scalar(select(func.count()).select_from(Ward).where(Ward.city_slug == city_slug)) or 0
    )
    if ward_count == 0:
        return {}, 0
    rows = db.execute(
        text(
            "SELECT i.id::text AS inc_id, w.name AS ward_name "
            "FROM incidents i "
            "JOIN wards w ON w.city_slug = i.city_slug "
            "AND ST_Contains(w.geom, i.geom) "
            "WHERE i.city_slug = :city"
        ),
        {"city": city_slug},
    ).all()
    return {str(r[0]): str(r[1]) for r in rows}, ward_count


def _area_label(inc: Incident, ward_by_id: dict[str, str]) -> str:
    ward = ward_by_id.get(str(inc.id))
    if ward:
        return ward
    if inc.address_hint and inc.address_hint.strip():
        hint = inc.address_hint.strip()
        return hint if len(hint) <= 44 else f"{hint[:41]}..."
    if inc.h3_index:
        return f"H3 …{inc.h3_index[-6:]} ({inc.lat:.3f}N, {inc.lon:.3f}E)"
    return f"{inc.lat:.4f}N, {inc.lon:.4f}E"


def _h3_polygon_coords(cell: str) -> list[list[float]]:
    boundary = h3.cell_to_boundary(cell)
    ring = [[round(lon, 6), round(lat, 6)] for lat, lon in boundary]
    if ring and ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


# ---------------------------------------------------------------------------
# C. AI DUPLICATE DETECTION (HUMAN REVIEW ONLY — NEVER AUTO-DELETES)
# ---------------------------------------------------------------------------
def _pair_score(
    *,
    cat_a: str,
    cat_b: str,
    text_a: str | None,
    text_b: str | None,
    lat_a: float,
    lon_a: float,
    lat_b: float,
    lon_b: float,
    time_a: datetime,
    time_b: datetime,
    emb_a: list[float] | None = None,
    emb_b: list[float] | None = None,
) -> dict[str, Any]:
    dist_m = _haversine_m(lat_a, lon_a, lat_b, lon_b)
    geo_sim = max(0.0, 1.0 - dist_m / 250.0)
    cat_sim = 1.0 if cat_a == cat_b else 0.15
    txt_sim = _text_similarity(text_a, text_b)
    hours_apart = abs((time_a - time_b).total_seconds()) / 3600.0
    time_sim = math.exp(-hours_apart / 168.0)  # 7-day decay
    img_sim: float | None = None
    if emb_a and emb_b and len(emb_a) == len(emb_b):
        img_sim = max(0.0, clip_embed.cosine_similarity(emb_a, emb_b))

    if img_sim is not None:
        overall = (
            0.32 * geo_sim
            + 0.22 * cat_sim
            + 0.18 * txt_sim
            + 0.18 * img_sim
            + 0.10 * time_sim
        )
    else:
        overall = 0.40 * geo_sim + 0.25 * cat_sim + 0.22 * txt_sim + 0.13 * time_sim

    return {
        "overall_score": round(overall, 3),
        "distance_m": round(dist_m, 1),
        "hours_apart": round(hours_apart, 1),
        "signals": {
            "geographic_proximity": round(geo_sim, 3),
            "category_match": round(cat_sim, 3),
            "text_similarity": round(txt_sim, 3),
            "image_similarity": round(img_sim, 3) if img_sim is not None else None,
            "time_proximity": round(time_sim, 3),
        },
    }


def find_duplicate_candidates_for_review(
    db: Session,
    city_slug: str,
    min_score: float = 0.48,
    max_distance_m: float = 250.0,
) -> dict[str, Any]:
    incidents = list(
        db.scalars(
            select(Incident)
            .options(selectinload(Incident.photos))
            .where(Incident.city_slug == city_slug)
            .order_by(Incident.created_at.desc())
            .limit(200)
        ).all()
    )
    ward_by_id, ward_count = _ward_map_for_incidents(db, city_slug)

    pairs: list[dict[str, Any]] = []
    for i in range(len(incidents)):
        a = incidents[i]
        emb_a = next((p.clip_embedding for p in a.photos if p.clip_embedding), None)
        text_a = " ".join(filter(None, [a.address_hint, a.description]))
        for j in range(i + 1, len(incidents)):
            b = incidents[j]
            dist = _haversine_m(a.lat, a.lon, b.lat, b.lon)
            if dist > max_distance_m:
                continue
            emb_b = next((p.clip_embedding for p in b.photos if p.clip_embedding), None)
            text_b = " ".join(filter(None, [b.address_hint, b.description]))
            scored = _pair_score(
                cat_a=a.category.value,
                cat_b=b.category.value,
                text_a=text_a,
                text_b=text_b,
                lat_a=a.lat,
                lon_a=a.lon,
                lat_b=b.lat,
                lon_b=b.lon,
                time_a=a.created_at,
                time_b=b.created_at,
                emb_a=emb_a,
                emb_b=emb_b,
            )
            if scored["overall_score"] >= min_score:
                pairs.append(
                    {
                        "pair_id": f"{a.short_code}__{b.short_code}",
                        "incident_a": {
                            "id": str(a.id),
                            "short_code": a.short_code,
                            "category": a.category.value,
                            "status": a.status.value,
                            "area": _area_label(a, ward_by_id),
                            "description": a.description,
                            "created_at": a.created_at.isoformat(),
                        },
                        "incident_b": {
                            "id": str(b.id),
                            "short_code": b.short_code,
                            "category": b.category.value,
                            "status": b.status.value,
                            "area": _area_label(b, ward_by_id),
                            "description": b.description,
                            "created_at": b.created_at.isoformat(),
                        },
                        **scored,
                    }
                )

    pairs.sort(key=lambda p: p["overall_score"], reverse=True)
    return {
        "city": city_slug,
        "evaluated_incidents": len(incidents),
        "wards_loaded": ward_count > 0,
        "policy": (
            "Human-review advisory only. CityPulse never automatically deletes citizen complaints."
        ),
        "candidates": pairs[:30],
    }


def check_draft_duplicates(
    db: Session,
    *,
    city_slug: str,
    category: str,
    lat: float,
    lon: float,
    description: str | None = None,
    address_hint: str | None = None,
) -> dict[str, Any]:
    """Non-blocking pre-submit duplicate check for Smart Civic Reporting (/report)."""
    now = utcnow()
    cutoff = now - timedelta(days=21)
    open_incidents = list(
        db.scalars(
            select(Incident)
            .where(
                Incident.city_slug == city_slug,
                Incident.status != IncidentStatus.resolved,
                Incident.created_at >= cutoff,
            )
            .order_by(Incident.created_at.desc())
            .limit(150)
        ).all()
    )
    ward_by_id, _ = _ward_map_for_incidents(db, city_slug)
    draft_text = " ".join(filter(None, [address_hint, description]))

    matches: list[dict[str, Any]] = []
    for inc in open_incidents:
        dist = _haversine_m(lat, lon, inc.lat, inc.lon)
        if dist > 200.0:
            continue
        inc_text = " ".join(filter(None, [inc.address_hint, inc.description]))
        scored = _pair_score(
            cat_a=category,
            cat_b=inc.category.value,
            text_a=draft_text,
            text_b=inc_text,
            lat_a=lat,
            lon_a=lon,
            lat_b=inc.lat,
            lon_b=inc.lon,
            time_a=now,
            time_b=inc.created_at,
        )
        if scored["overall_score"] >= 0.45:
            matches.append(
                {
                    "id": str(inc.id),
                    "short_code": inc.short_code,
                    "category": inc.category.value,
                    "status": inc.status.value,
                    "area": _area_label(inc, ward_by_id),
                    "description": inc.description,
                    "reporter_count": inc.reporter_count,
                    "created_at": inc.created_at.isoformat(),
                    **scored,
                }
            )
    matches.sort(key=lambda m: m["overall_score"], reverse=True)
    return {
        "has_possible_duplicates": len(matches) > 0,
        "matches": matches[:3],
        "note": (
            "If this matches your issue, submitting will safely corroborate the existing case "
            "or remain tracked for human review — nothing is deleted."
        ),
    }


# ---------------------------------------------------------------------------
# D. EXPLAINABLE AI OVERVIEW (REAL TREESHAP + REAL METRICS + FRESHNESS)
# ---------------------------------------------------------------------------
def build_xai_overview(db: Session, city_slug: str, horizon_hours: int = 48) -> dict[str, Any]:
    preds = list(
        db.scalars(
            select(H3RiskPrediction).where(
                H3RiskPrediction.city_slug == city_slug,
                H3RiskPrediction.horizon_hours == horizon_hours,
            )
        ).all()
    )
    incidents = list(
        db.scalars(select(Incident).where(Incident.city_slug == city_slug)).all()
    )
    sources = list(
        db.scalars(select(DataSource).where(DataSource.city_slug == city_slug)).all()
    )

    # Aggregate global TreeSHAP feature importance across real scored hexes
    feat_abs_sum: defaultdict[str, float] = defaultdict(float)
    feat_signed_sum: defaultdict[str, float] = defaultdict(float)
    feat_count: Counter[str] = Counter()
    feat_label: dict[str, str] = {}

    cat_pred_stats: dict[str, dict[str, Any]] = {}
    for code in CATEGORY_LABELS:
        cat_preds = [p for p in preds if p.category.value == code]
        probs = [p.probability for p in cat_preds]
        elevated = sum(1 for p in cat_preds if p.risk_band in {"high", "critical"})
        hist_count = sum(1 for i in incidents if i.category.value == code)
        cat_pred_stats[code] = {
            "category": code,
            "label": CATEGORY_LABELS[code],
            "historical_incidents": hist_count,
            "scored_hexes": len(cat_preds),
            "elevated_hexes": elevated,
            "mean_probability": round(sum(probs) / len(probs), 4) if probs else None,
            "max_probability": round(max(probs), 4) if probs else None,
        }

    for p in preds:
        for factor in p.top_factors or []:
            key = str(factor.get("feature") or factor.get("label") or "unknown")
            val = float(factor.get("shap_value", 0.0))
            feat_abs_sum[key] += abs(val)
            feat_signed_sum[key] += val
            feat_count[key] += 1
            if factor.get("label"):
                feat_label[key] = str(factor["label"])

    global_importance = []
    for key, cnt in feat_count.items():
        mean_abs = feat_abs_sum[key] / cnt
        mean_signed = feat_signed_sum[key] / cnt
        global_importance.append(
            {
                "feature": key,
                "label": feat_label.get(key, key),
                "mean_abs_shap": round(mean_abs, 4),
                "mean_signed_shap": round(mean_signed, 4),
                "direction": "increases_risk" if mean_signed >= 0 else "reduces_risk",
                "occurrences": cnt,
            }
        )
    global_importance.sort(key=lambda x: x["mean_abs_shap"], reverse=True)

    ue = urbaneye.model_info()
    cs = civicsense.model_info()
    rc = riskcast.model_info()

    latest_pred_at = max((p.computed_at for p in preds), default=None)
    return {
        "city": city_slug,
        "horizon_hours": horizon_hours,
        "predictions_available": len(preds) > 0,
        "scored_prediction_rows": len(preds),
        "last_scored_at": latest_pred_at.isoformat() if latest_pred_at else None,
        "global_feature_importance": global_importance[:10],
        "historical_vs_predicted": list(cat_pred_stats.values()),
        "models": [ue, cs, rc],
        "data_freshness": [
            {
                "source_key": s.source_key,
                "source_name": s.source_name,
                "status": s.status,
                "record_count": s.record_count,
                "last_updated_at": s.last_updated_at.isoformat() if s.last_updated_at else None,
            }
            for s in sources
        ],
        "limitations": [
            (
                "RiskCast baseline models are trained on public 311 spatial-temporal records "
                "until sufficient verified local Indore incident history accumulates."
            ),
            (
                "TreeSHAP attributions explain why the trained model assigned a relative risk "
                "score to a hexagon; they do not prove physical causation on the ground."
            ),
            (
                "UrbanEye omits PyTorch on 512 MB free-tier hosts and routes image reports "
                "cleanly to human moderator review instead of fabricating classifications."
            ),
            (
                "Data freshness depends on external Open-Meteo, OpenStreetMap, and Copernicus "
                "DEM ingestion timestamps shown above."
            ),
        ],
    }


# ---------------------------------------------------------------------------
# E. CLEANLINESS INTELLIGENCE (TRANSPARENT METHODOLOGY + GAR ANALYTICS)
# ---------------------------------------------------------------------------
def build_cleanliness_intelligence(db: Session, city_slug: str) -> dict[str, Any]:
    gar_incidents = list(
        db.scalars(
            select(Incident)
            .where(Incident.city_slug == city_slug, Incident.category == IncidentCategory.GAR)
            .order_by(Incident.created_at.desc())
        ).all()
    )
    ward_by_id, ward_count = _ward_map_for_incidents(db, city_slug)

    # Reported vs Verified / Resolved
    total_gar = len(gar_incidents)
    verified_gar = sum(
        1 for i in gar_incidents if i.moderation_status == ModerationStatus.approved
    )
    pending_gar = sum(
        1 for i in gar_incidents if i.moderation_status == ModerationStatus.pending_review
    )
    resolved_gar = sum(1 for i in gar_incidents if i.status == IncidentStatus.resolved)
    open_gar = total_gar - resolved_gar

    # Group by ward (if imported) or area/H3 cell
    area_groups: dict[str, list[Incident]] = defaultdict(list)
    h3_groups: dict[str, list[Incident]] = defaultdict(list)
    date_counts: Counter[str] = Counter()
    for inc in gar_incidents:
        area_groups[_area_label(inc, ward_by_id)].append(inc)
        if inc.h3_index:
            h3_groups[inc.h3_index].append(inc)
        date_counts[inc.created_at.strftime("%Y-%m-%d")] += 1

    zone_indicators: list[dict[str, Any]] = []
    for area, items in area_groups.items():
        open_c = sum(1 for i in items if i.status != IncidentStatus.resolved)
        res_c = len(items) - open_c
        ver_c = sum(1 for i in items if i.moderation_status == ModerationStatus.approved)
        extra_rep = sum(max(0, i.reporter_count - 1) for i in items)
        # Transparent, deterministic complaint-derived proxy index (0..100)
        score = max(0, min(100, 100 - 14 * open_c - 5 * res_c - 8 * extra_rep))
        band = (
            "Good (low reported burden)"
            if score >= 80
            else "Watch"
            if score >= 55
            else "Needs Attention"
        )
        zone_indicators.append(
            {
                "zone": area,
                "indicator_score": score,
                "band": band,
                "total_gar": len(items),
                "open_gar": open_c,
                "verified_gar": ver_c,
                "resolved_gar": res_c,
                "total_reporters": sum(i.reporter_count for i in items),
                "sample_lat": items[0].lat,
                "sample_lon": items[0].lon,
            }
        )
    zone_indicators.sort(key=lambda z: (z["indicator_score"], -z["open_gar"]))

    # Recurring waste hotspots (H3 cells with >= 2 reports or >= 2 reporters)
    waste_hotspots: list[dict[str, Any]] = []
    heatmap_features: list[dict[str, Any]] = []
    for cell, items in h3_groups.items():
        total_rep = sum(i.reporter_count for i in items)
        open_c = sum(1 for i in items if i.status != IncidentStatus.resolved)
        ring = _h3_polygon_coords(cell)
        heatmap_features.append(
            {
                "type": "Feature",
                "properties": {
                    "h3_index": cell,
                    "gar_count": len(items),
                    "open_gar": open_c,
                    "reporters": total_rep,
                    "probability": min(1.0, (len(items) + 0.5 * open_c) / 5.0),
                },
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )
        if len(items) >= 2 or total_rep >= 2:
            waste_hotspots.append(
                {
                    "h3_index": cell,
                    "area": _area_label(items[0], ward_by_id),
                    "incident_count": len(items),
                    "open_count": open_c,
                    "reporter_signals": total_rep,
                    "lat": items[0].lat,
                    "lon": items[0].lon,
                }
            )
    waste_hotspots.sort(key=lambda h: (-h["incident_count"], -h["reporter_signals"]))

    # Historical 7-day vs prior 7-day comparison
    now = utcnow()
    last_7d = sum(1 for i in gar_incidents if i.created_at >= now - timedelta(days=7))
    prev_7d = sum(
        1
        for i in gar_incidents
        if (now - timedelta(days=14)) <= i.created_at < (now - timedelta(days=7))
    )

    trend = [{"date": d, "count": date_counts[d]} for d in sorted(date_counts.keys())]

    return {
        "city": city_slug,
        "wards_loaded": ward_count > 0,
        "grouping_basis": (
            f"Official Indore ward polygons ({ward_count} loaded)"
            if ward_count > 0
            else (
                "Reported area hints & H3 resolution-8 spatial cells "
                "(ward GeoJSON not yet uploaded)"
            )
        ),
        "methodology": {
            "formula": (
                "Cleanliness Indicator = clamp(0, 100, 100 - 14*(open GAR) "
                "- 5*(resolved GAR) - 8*(corroborating extra reporters))"
            ),
            "disclaimer": (
                "This indicator is computed strictly from reported CityPulse garbage (GAR) "
                "complaints. It is a complaint-pressure proxy, NOT a physical Swachh Survekshan "
                "or field sanitation audit. Zones with 0 complaints are not marked verified clean."
            ),
        },
        "summary": {
            "total_gar": total_gar,
            "open_gar": open_gar,
            "verified_gar": verified_gar,
            "pending_review_gar": pending_gar,
            "resolved_gar": resolved_gar,
            "last_7d_gar": last_7d,
            "prev_7d_gar": prev_7d,
            "delta_7d": last_7d - prev_7d,
        },
        "zone_indicators": zone_indicators,
        "recurring_hotspots": waste_hotspots,
        "trend": trend,
        "heatmap_geojson": {"type": "FeatureCollection", "features": heatmap_features},
    }


# ---------------------------------------------------------------------------
# G. TIME-TRAVEL HISTORICAL CITY MAP (REAL TIMESTAMPS ONLY)
# ---------------------------------------------------------------------------
def build_timeline_intelligence(
    db: Session,
    city_slug: str,
    period_a: str | None = None,
    period_b: str | None = None,
) -> dict[str, Any]:
    incidents = list(
        db.scalars(
            select(Incident)
            .where(Incident.city_slug == city_slug)
            .order_by(Incident.created_at.asc())
        ).all()
    )
    ward_by_id, ward_count = _ward_map_for_incidents(db, city_slug)

    # Determine granularity: monthly if >= 2 distinct months, else daily so users can still scrub
    months = sorted({i.created_at.strftime("%Y-%m") for i in incidents})
    granularity = "month" if len(months) >= 2 else "day"

    def bucket_key(dt: datetime) -> str:
        return dt.strftime("%Y-%m") if granularity == "month" else dt.strftime("%Y-%m-%d")

    buckets_map: dict[str, list[Incident]] = defaultdict(list)
    for inc in incidents:
        buckets_map[bucket_key(inc.created_at)].append(inc)

    ordered_keys = sorted(buckets_map.keys())
    buckets: list[dict[str, Any]] = []
    for key in ordered_keys:
        items = buckets_map[key]
        by_cat = Counter(i.category.value for i in items)
        by_area = Counter(_area_label(i, ward_by_id) for i in items)
        buckets.append(
            {
                "period": key,
                "total": len(items),
                "open": sum(1 for i in items if i.status != IncidentStatus.resolved),
                "resolved": sum(1 for i in items if i.status == IncidentStatus.resolved),
                "by_category": dict(by_cat),
                "top_areas": [{"area": a, "count": c} for a, c in by_area.most_common(5)],
                "incidents": [
                    {
                        "id": str(i.id),
                        "short_code": i.short_code,
                        "category": i.category.value,
                        "status": i.status.value,
                        "area": _area_label(i, ward_by_id),
                        "lat": i.lat,
                        "lon": i.lon,
                        "h3_index": i.h3_index,
                        "reporter_count": i.reporter_count,
                        "created_at": i.created_at.isoformat(),
                    }
                    for i in items
                ],
            }
        )

    # Period-vs-period comparison
    comparison = None
    if len(ordered_keys) >= 2:
        pa = period_a if period_a in buckets_map else ordered_keys[0]
        pb = period_b if period_b in buckets_map else ordered_keys[-1]
        ia, ib = buckets_map[pa], buckets_map[pb]
        ca = Counter(i.category.value for i in ia)
        cb = Counter(i.category.value for i in ib)
        comparison = {
            "period_a": pa,
            "period_b": pb,
            "total_a": len(ia),
            "total_b": len(ib),
            "delta_total": len(ib) - len(ia),
            "category_deltas": [
                {
                    "category": code,
                    "label": CATEGORY_LABELS[code],
                    "count_a": ca.get(code, 0),
                    "count_b": cb.get(code, 0),
                    "delta": cb.get(code, 0) - ca.get(code, 0),
                }
                for code in CATEGORY_LABELS
            ],
        }

    return {
        "city": city_slug,
        "granularity": granularity,
        "wards_loaded": ward_count > 0,
        "total_incidents": len(incidents),
        "periods": ordered_keys,
        "buckets": buckets,
        "comparison": comparison,
        "honesty_note": (
            "Timeline shows exclusively real recorded CityPulse timestamps. "
            "No historical records are synthesized for empty dates."
        ),
    }


# ---------------------------------------------------------------------------
# I. SMART MUNICIPAL REPORTS (7 STRUCTURED REPORT TYPES — REAL DATA ONLY)
# ---------------------------------------------------------------------------
REPORT_TYPES = {
    "city_overview": "Indore City Overview Report",
    "ward_analysis": "Ward & Area Intelligence Report",
    "complaint_statistics": "Civic Complaint Statistics Report",
    "cleanliness_assessment": "Cleanliness & Sanitation Assessment",
    "risk_assessment": "Spatial Risk Assessment Report",
    "prediction_summary": "ML Prediction & Explainability Summary",
    "department_performance": "Municipal Department & SLA Performance",
}


def build_municipal_report(db: Session, city_slug: str, report_type: str) -> dict[str, Any]:
    rtype = report_type if report_type in REPORT_TYPES else "city_overview"
    incidents = list(
        db.scalars(
            select(Incident)
            .where(Incident.city_slug == city_slug)
            .order_by(Incident.created_at.desc())
        ).all()
    )
    ward_by_id, ward_count = _ward_map_for_incidents(db, city_slug)
    sources = list(
        db.scalars(select(DataSource).where(DataSource.city_slug == city_slug)).all()
    )
    latest_weather = db.scalar(
        select(WeatherHourly)
        .where(WeatherHourly.city_slug == city_slug, WeatherHourly.is_forecast.is_(False))
        .order_by(WeatherHourly.observed_at.desc())
        .limit(1)
    )

    now = utcnow()
    total = len(incidents)
    open_c = sum(1 for i in incidents if i.status != IncidentStatus.resolved)
    resolved_c = total - open_c
    overdue_c = sum(
        1
        for i in incidents
        if i.sla_due_at and i.status != IncidentStatus.resolved and i.sla_due_at < now
    )
    scores = priority.score_incidents_batch(db, incidents, city_slug) if incidents else {}

    kpis: list[dict[str, str]] = []
    tables: list[dict[str, Any]] = []
    narrative: list[str] = []

    if rtype == "cleanliness_assessment":
        cln = build_cleanliness_intelligence(db, city_slug)
        s = cln["summary"]
        kpis = [
            {"label": "Total GAR Complaints", "value": str(s["total_gar"])},
            {"label": "Open GAR Cases", "value": str(s["open_gar"])},
            {"label": "Verified GAR", "value": str(s["verified_gar"])},
            {"label": "7d Trend Delta", "value": f"{s['delta_7d']:+d}"},
        ]
        narrative = [
            (
                f"Recorded {s['total_gar']} garbage/sanitation (GAR) complaints across Indore "
                f"({s['open_gar']} open, {s['resolved_gar']} resolved)."
            ),
            cln["methodology"]["formula"],
            cln["methodology"]["disclaimer"],
        ]
        tables.append(
            {
                "title": "Zone Cleanliness Indicator Table",
                "columns": ["Zone / Area", "Indicator (0-100)", "Band", "Open GAR", "Resolved GAR"],
                "rows": [
                    [
                        z["zone"],
                        str(z["indicator_score"]),
                        z["band"],
                        str(z["open_gar"]),
                        str(z["resolved_gar"]),
                    ]
                    for z in cln["zone_indicators"][:15]
                ],
            }
        )
    elif rtype in {"risk_assessment", "prediction_summary"}:
        xai = build_xai_overview(db, city_slug, 48)
        kpis = [
            {"label": "Scored H3 Predictions (48h)", "value": str(xai["scored_prediction_rows"])},
            {"label": "Tracked ML Modules", "value": str(len(xai["models"]))},
            {
                "label": "Latest RiskCast Run",
                "value": xai["last_scored_at"][:16].replace("T", " ") + " UTC"
                if xai["last_scored_at"]
                else "Not scored",
            },
            {"label": "Total Local Incidents", "value": str(total)},
        ]
        narrative = [
            (
                "Summarises live RiskCast 48-hour H3 predictions, global TreeSHAP feature "
                "attributions, and held-out model evaluation metrics."
            ),
            *xai["limitations"][:2],
        ]
        tables.append(
            {
                "title": "Category Historical Incidents vs RiskCast 48h Predictions",
                "columns": [
                    "Category",
                    "Recorded Incidents",
                    "Scored Hexes",
                    "Elevated Hexes",
                    "Max Probability",
                ],
                "rows": [
                    [
                        f"{row['category']} · {row['label']}",
                        str(row["historical_incidents"]),
                        str(row["scored_hexes"]),
                        str(row["elevated_hexes"]),
                        f"{row['max_probability'] * 100:.1f}%"
                        if row["max_probability"] is not None
                        else "--",
                    ]
                    for row in xai["historical_vs_predicted"]
                ],
            }
        )
        if xai["global_feature_importance"]:
            tables.append(
                {
                    "title": "Global TreeSHAP Feature Importance (Top Drivers)",
                    "columns": ["Driver", "Mean |SHAP|", "Direction", "Hex Occurrences"],
                    "rows": [
                        [
                            f["label"],
                            f"{f['mean_abs_shap']:.4f}",
                            f["direction"].replace("_", " "),
                            str(f["occurrences"]),
                        ]
                        for f in xai["global_feature_importance"][:8]
                    ],
                }
            )
    elif rtype == "ward_analysis":
        area_groups: dict[str, list[Incident]] = defaultdict(list)
        for inc in incidents:
            area_groups[_area_label(inc, ward_by_id)].append(inc)
        ranked = sorted(area_groups.items(), key=lambda kv: -len(kv[1]))
        kpis = [
            {"label": "Ward Polygons Loaded", "value": str(ward_count)},
            {"label": "Active Areas / Zones", "value": str(len(ranked))},
            {"label": "Total Complaints", "value": str(total)},
            {"label": "Open Complaints", "value": str(open_c)},
        ]
        narrative = [
            (
                f"Complaints spatially joined against {ward_count} imported Indore ward polygons."
                if ward_count > 0
                else (
                    "Official Indore ward polygons are not yet imported in /admin; areas are "
                    "grouped transparently using verified address hints and H3 Res-8 cells."
                )
            ),
        ]
        tables.append(
            {
                "title": "Ward / Area Complaint Concentration",
                "columns": ["Area / Ward", "Total", "Open", "Resolved", "Top Category"],
                "rows": [
                    [
                        area,
                        str(len(items)),
                        str(sum(1 for i in items if i.status != IncidentStatus.resolved)),
                        str(sum(1 for i in items if i.status == IncidentStatus.resolved)),
                        Counter(i.category.value for i in items).most_common(1)[0][0],
                    ]
                    for area, items in ranked[:15]
                ],
            }
        )
    elif rtype == "department_performance":
        dept_groups: dict[str, list[Incident]] = defaultdict(list)
        for inc in incidents:
            dept = inc.department or DEFAULT_DEPARTMENT_BY_CATEGORY.get(
                inc.category.value, "General Municipal Works"
            )
            dept_groups[dept].append(inc)
        kpis = [
            {"label": "Active Departments", "value": str(len(dept_groups))},
            {"label": "Open Cases", "value": str(open_c)},
            {"label": "Overdue SLA Cases", "value": str(overdue_c)},
            {
                "label": "Verified Closures",
                "value": str(sum(1 for i in incidents if i.closure_verified_at is not None)),
            },
        ]
        narrative = [
            (
                "Tracks department-level complaint load, resolution progress, SLA overdue "
                "counts, and human-verified closures."
            ),
            (
                "Cases without an explicit manual department assignment are mapped transparently "
                "by default civic category."
            ),
        ]
        tables.append(
            {
                "title": "Department Workload & Resolution Ledger",
                "columns": ["Department", "Total", "Open", "Resolved", "Overdue SLA"],
                "rows": [
                    [
                        dept,
                        str(len(items)),
                        str(sum(1 for i in items if i.status != IncidentStatus.resolved)),
                        str(sum(1 for i in items if i.status == IncidentStatus.resolved)),
                        str(
                            sum(
                                1
                                for i in items
                                if i.sla_due_at
                                and i.status != IncidentStatus.resolved
                                and i.sla_due_at < now
                            )
                        ),
                    ]
                    for dept, items in sorted(dept_groups.items(), key=lambda kv: -len(kv[1]))
                ],
            }
        )
    else:
        # city_overview or complaint_statistics
        by_cat = Counter(i.category.value for i in incidents)
        by_status = Counter(i.status.value for i in incidents)
        kpis = [
            {"label": "Total Complaints", "value": str(total)},
            {"label": "Open Cases", "value": str(open_c)},
            {"label": "Resolved Cases", "value": str(resolved_c)},
            {"label": "Overdue SLA", "value": str(overdue_c)},
        ]
        narrative = [
            (
                f"Live Indore operational dossier generated from verified PostGIS records "
                f"({total} total complaints, {open_c} open, {resolved_c} resolved)."
            ),
            (
                f"Latest observed weather reading: {latest_weather.rain_mm:.1f} mm rain at "
                f"{latest_weather.observed_at.isoformat()}."
                if latest_weather
                else "Open-Meteo weather telemetry has not yet been refreshed in this database."
            ),
        ]
        tables.append(
            {
                "title": "Complaints by Civic Category",
                "columns": ["Code", "Category", "Total", "Open", "Resolved"],
                "rows": [
                    [
                        code,
                        label,
                        str(by_cat.get(code, 0)),
                        str(
                            sum(
                                1
                                for i in incidents
                                if i.category.value == code and i.status != IncidentStatus.resolved
                            )
                        ),
                        str(
                            sum(
                                1
                                for i in incidents
                                if i.category.value == code and i.status == IncidentStatus.resolved
                            )
                        ),
                    ]
                    for code, label in CATEGORY_LABELS.items()
                ],
            }
        )
        tables.append(
            {
                "title": "Lifecycle Status & Top PriorityAI Cases",
                "columns": ["Code", "Category", "Status", "PriorityAI", "Area"],
                "rows": [
                    [
                        i.short_code,
                        i.category.value,
                        i.status.value.replace("_", " "),
                        f"{scores[i.id].total_score:.1f} ({scores[i.id].band})"
                        if i.id in scores
                        else "--",
                        _area_label(i, ward_by_id),
                    ]
                    for i in sorted(
                        incidents,
                        key=lambda x: scores[x.id].total_score if x.id in scores else -1.0,
                        reverse=True,
                    )[:10]
                ],
            }
        )
        if by_status:
            tables.append(
                {
                    "title": "Status Distribution",
                    "columns": ["Workflow Stage", "Count"],
                    "rows": [[st.replace("_", " "), str(cnt)] for st, cnt in by_status.items()],
                }
            )

    return {
        "report_type": rtype,
        "title": REPORT_TYPES[rtype],
        "city": city_slug,
        "generated_at": now.isoformat(),
        "kpis": kpis,
        "narrative": narrative,
        "tables": tables,
        "data_freshness": [
            {
                "source": s.source_name,
                "status": s.status,
                "records": s.record_count,
                "updated_at": s.last_updated_at.isoformat() if s.last_updated_at else None,
            }
            for s in sources
        ],
        "integrity_notice": (
            "All figures in this report are computed live from CityPulse Indore database records "
            "and trained model outputs. No estimates or placeholder metrics are inserted."
        ),
    }
