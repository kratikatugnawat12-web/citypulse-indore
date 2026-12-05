"""GeoPulse: 3-signal duplicate detection (PostGIS ST_DWithin + category + CLIP) & clustering."""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass

import h3
import numpy as np
from sklearn.cluster import DBSCAN
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models import Incident, IncidentCategory, IncidentStatus
from app.services.clip_embed import cosine_similarity

EARTH_RADIUS_METERS = 6_371_000.0


@dataclass
class DuplicateMatch:
    incident: Incident
    distance_m: float
    clip_similarity: float | None


def find_duplicate_candidate(
    db: Session,
    city_slug: str,
    category: IncidentCategory,
    lat: float,
    lon: float,
    incoming_embeddings: list[list[float]],
) -> DuplicateMatch | None:
    """Combine PostGIS ST_DWithin (default 30m), same category, and CLIP cosine similarity."""
    s = get_settings()
    radius_m = s.duplicate_radius_meters
    clip_threshold = s.duplicate_clip_threshold

    point_wkt = f"SRID=4326;POINT({lon:.6f} {lat:.6f})"
    dist_expr = func.ST_Distance(
        func.Geography(Incident.geom),
        func.Geography(func.ST_GeomFromEWKT(point_wkt)),
    )

    stmt = (
        select(Incident, dist_expr.label("distance_m"))
        .options(selectinload(Incident.photos))
        .where(
            Incident.city_slug == city_slug,
            Incident.category == category,
            Incident.status != IncidentStatus.resolved,
            func.ST_DWithin(
                func.Geography(Incident.geom),
                func.Geography(func.ST_GeomFromEWKT(point_wkt)),
                radius_m,
            ),
        )
        .order_by(dist_expr.asc())
        .limit(10)
    )
    candidates = db.execute(stmt).all()
    if not candidates:
        return None

    best_match: DuplicateMatch | None = None
    best_score = -1.0

    for inc, raw_dist in candidates:
        dist_m = round(float(raw_dist or 0.0), 2)
        existing_embs = [p.clip_embedding for p in inc.photos if p.clip_embedding]

        if incoming_embeddings and existing_embs:
            max_sim = max(
                cosine_similarity(new_e, old_e)
                for new_e in incoming_embeddings
                for old_e in existing_embs
            )
            if max_sim >= clip_threshold and max_sim > best_score:
                best_score = max_sim
                best_match = DuplicateMatch(
                    incident=inc, distance_m=dist_m, clip_similarity=max_sim
                )
        else:
            # When CLIP embeddings are absent (text-only report or CLIP not loaded),
            # only merge strictly co-located reports (<= 15m) of the same category.
            fallback_radius = min(15.0, radius_m)
            if dist_m <= fallback_radius and best_match is None:
                best_match = DuplicateMatch(
                    incident=inc, distance_m=dist_m, clip_similarity=None
                )

    return best_match


def compute_hotspots(
    db: Session,
    city_slug: str,
    eps_meters: float = 150.0,
    min_samples: int = 2,
) -> dict[str, object]:
    """Run DBSCAN (haversine) and H3 cell aggregation over open incidents in the database."""
    open_incidents = list(
        db.scalars(
            select(Incident).where(
                Incident.city_slug == city_slug,
                Incident.status != IncidentStatus.resolved,
            )
        ).all()
    )

    # 1. H3 resolution-8 aggregation
    by_hex: dict[str, list[Incident]] = {}
    res = get_settings().city.h3_resolution
    for inc in open_incidents:
        cell = inc.h3_index or h3.latlng_to_cell(inc.lat, inc.lon, res)
        by_hex.setdefault(cell, []).append(inc)

    h3_features = []
    for cell, group in sorted(by_hex.items(), key=lambda kv: len(kv[1]), reverse=True):
        boundary = h3.cell_to_boundary(cell)
        ring = [[lon, lat] for lat, lon in boundary]
        ring.append(ring[0])
        cat_counts = Counter(i.category.value for i in group)
        dominant = cat_counts.most_common(1)[0][0]
        reporters = sum(i.reporter_count for i in group)
        h3_features.append(
            {
                "type": "Feature",
                "properties": {
                    "h3_index": cell,
                    "incident_count": len(group),
                    "reporter_count": reporters,
                    "dominant_category": dominant,
                    "categories": dict(cat_counts),
                },
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )

    # 2. DBSCAN spatial hotspot clusters
    clusters = []
    if len(open_incidents) >= min_samples:
        coords_rad = np.radians([[i.lat, i.lon] for i in open_incidents])
        eps_rad = eps_meters / EARTH_RADIUS_METERS
        labels = DBSCAN(eps=eps_rad, min_samples=min_samples, metric="haversine").fit_predict(
            coords_rad
        )
        grouped: dict[int, list[Incident]] = {}
        for inc, label in zip(open_incidents, labels, strict=True):
            if label == -1:
                continue
            grouped.setdefault(int(label), []).append(inc)

        for cid, members in sorted(grouped.items(), key=lambda kv: len(kv[1]), reverse=True):
            c_lat = sum(i.lat for i in members) / len(members)
            c_lon = sum(i.lon for i in members) / len(members)
            # Compute approximate cluster radius in metres
            max_r = 0.0
            for m in members:
                dlat = math.radians(m.lat - c_lat)
                dlon = math.radians(m.lon - c_lon)
                a = (
                    math.sin(dlat / 2) ** 2
                    + math.cos(math.radians(c_lat))
                    * math.cos(math.radians(m.lat))
                    * math.sin(dlon / 2) ** 2
                )
                dist = 2 * EARTH_RADIUS_METERS * math.asin(min(1.0, math.sqrt(a)))
                max_r = max(max_r, dist)
            cat_counts = Counter(i.category.value for i in members)
            clusters.append(
                {
                    "cluster_id": cid,
                    "center_lat": round(c_lat, 6),
                    "center_lon": round(c_lon, 6),
                    "radius_m": round(max(max_r, 30.0), 1),
                    "incident_count": len(members),
                    "reporter_count": sum(i.reporter_count for i in members),
                    "dominant_category": cat_counts.most_common(1)[0][0],
                    "incident_ids": [str(i.id) for i in members],
                }
            )

    return {
        "city": city_slug,
        "open_incident_count": len(open_incidents),
        "eps_meters": eps_meters,
        "min_samples": min_samples,
        "dbscan_clusters": clusters,
        "h3_geojson": {"type": "FeatureCollection", "features": h3_features},
    }
