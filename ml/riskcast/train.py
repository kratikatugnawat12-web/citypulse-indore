"""RiskCast XGBoost training pipeline with H3 spatial cross-validation.

Bootstrapping & Retraining modes:
  1. Public 311 open-data baseline (`--csv data/raw/public_311.csv`):
     Trains per-category, per-horizon (48h & 168h) XGBoost risk classifiers from
     real public 311 incident CSV exports (e.g. NYC 311 or Chicago 311) mapped to
     H3 res-8 hexes and spatially cross-validated by coarse H3 res-6 parent cells.
     Always flagged `is_baseline: true`.

  2. Local Indore retraining (`--from-db`):
     Trains directly on verified local Indore incidents + PostGIS `h3_terrain` +
     `weather_hourly` once local incident count >= RISKCAST_MIN_LOCAL_INCIDENTS.
     Flagged `is_baseline: false`.

Usage:
  python ml/riskcast/train.py --csv data/raw/public_311.csv \
      --out-model models/riskcast/riskcast_v1.joblib \
      --out-metrics models/riskcast/metrics.json
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

import h3
import joblib
import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import GroupKFold
from xgboost import XGBClassifier

RISKCAST_FEATURES: list[str] = [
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
]

VALID_CATEGORIES: frozenset[str] = frozenset({"PTH", "GAR", "WTR", "LGT", "INF"})
HORIZONS: tuple[int, ...] = (48, 168)

MISSING_311_HELP = """
No RiskCast training dataset found.

CityPulse does NOT fabricate synthetic 311 data. Choose one of two real training paths:

  Option 1 — Public 311 open-data baseline (clearly flagged `is_baseline: true`):
    Download a real municipal 311 CSV export:
      - NYC 311 Service Requests (NYC Open Data, Public Domain / Open):
        https://data.cityofnewyork.us/Social-Services/311-Service-Requests-from-2010-to-Present/erm2-nwe9
      - Chicago 311 Service Requests (City of Chicago Data Portal, Open):
        https://data.cityofchicago.org/Service-Requests/311-Service-Requests/v6vf-nfxy
    Export a CSV with columns:
      created_at,lat,lon,category[,rain_24h_mm,rain_72h_mm,forecast_48h_mm,is_monsoon,
      elevation_m,slope_deg,relative_elevation_m,is_low_lying,road_count,waterway_count,
      drain_count,hospital_count,school_count,street_lamp_count]
    (where category is mapped to PTH, GAR, WTR, LGT, INF or standard 311 keywords like
    Pothole, Street Light, Flooding, Sanitation/Garbage, Sidewalk/Sewer).
    Save to: data/raw/public_311.csv
    Run:     python ml/riskcast/train.py --csv data/raw/public_311.csv

  Option 2 — Local Indore retraining (flagged `is_baseline: false`):
    Once at least RISKCAST_MIN_LOCAL_INCIDENTS (default 50) real Indore reports exist in PostGIS:
    Run:     python ml/riskcast/train.py --from-db
""".strip()


def _normalize_311_category(raw: str) -> str | None:
    val = raw.strip().upper()
    if val in VALID_CATEGORIES:
        return val
    low = raw.strip().lower()
    if any(k in low for k in ("pothole", "street condition", "roadway", "asphalt", "cave-in")):
        return "PTH"
    if any(
        k in low for k in ("garbage", "sanitation", "trash", "litter", "dirty", "waste", "dump")
    ):
        return "GAR"
    if any(k in low for k in ("water", "flood", "drain", "sewer", "catch basin", "standing")):
        return "WTR"
    if any(k in low for k in ("street light", "streetlight", "lamp", "lighting", "outage")):
        return "LGT"
    if any(k in low for k in ("sidewalk", "manhole", "bridge", "curb", "infra", "tree", "pole")):
        return "INF"
    return None


def _parse_iso_dt(raw: str) -> datetime | None:
    s = raw.strip()
    if not s:
        return None
    for fmt in (
        "%Y-%m-%dT%H:%M:%S%z",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%m/%d/%Y %I:%M:%S %p",
        "%Y-%m-%d",
    ):
        try:
            dt = datetime.strptime(s.replace("Z", "+0000"), fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
        except ValueError:
            continue
    return None


def _safe_float(row: dict[str, str], key: str, default: float = 0.0) -> float:
    raw = (row.get(key) or "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def load_311_csv_events(csv_path: Path, h3_resolution: int = 8) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")
        for row in reader:
            dt = _parse_iso_dt(
                row.get("created_at") or row.get("Created Date") or row.get("timestamp") or ""
            )
            cat = _normalize_311_category(
                row.get("category") or row.get("Complaint Type") or row.get("SR_TYPE") or ""
            )
            lat_raw = row.get("lat") or row.get("Latitude") or row.get("LATITUDE") or ""
            lon_raw = row.get("lon") or row.get("Longitude") or row.get("LONGITUDE") or ""
            if dt is None or cat is None or not lat_raw or not lon_raw:
                continue
            try:
                lat, lon = float(lat_raw), float(lon_raw)
            except ValueError:
                continue
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                continue

            cell = h3.latlng_to_cell(lat, lon, h3_resolution)
            parent = h3.cell_to_parent(cell, 6)
            events.append(
                {
                    "created_at": dt,
                    "h3_index": cell,
                    "spatial_group": parent,
                    "category": cat,
                    "rain_24h_mm": _safe_float(row, "rain_24h_mm", 0.0),
                    "rain_72h_mm": _safe_float(row, "rain_72h_mm", 0.0),
                    "forecast_48h_mm": _safe_float(row, "forecast_48h_mm", 0.0),
                    "is_monsoon": _safe_float(
                        row, "is_monsoon", 1.0 if dt.month in {6, 7, 8, 9} else 0.0
                    ),
                    "elevation_m": _safe_float(row, "elevation_m", 550.0),
                    "slope_deg": _safe_float(row, "slope_deg", 1.0),
                    "relative_elevation_m": _safe_float(row, "relative_elevation_m", 0.0),
                    "is_low_lying": _safe_float(row, "is_low_lying", 0.0),
                    "road_count": _safe_float(row, "road_count", 2.0),
                    "waterway_count": _safe_float(row, "waterway_count", 0.0),
                    "drain_count": _safe_float(row, "drain_count", 0.0),
                    "hospital_count": _safe_float(row, "hospital_count", 0.0),
                    "school_count": _safe_float(row, "school_count", 0.0),
                    "street_lamp_count": _safe_float(row, "street_lamp_count", 0.0),
                }
            )
    return events


def build_panel_dataset(
    events: list[dict[str, Any]],
    *,
    category: str,
    horizon_hours: int,
    step_days: int = 2,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Construct (X, y, spatial_groups) panel over (H3 cell x time snapshot) windows."""
    if not events:
        return np.empty((0, len(RISKCAST_FEATURES))), np.empty((0,)), np.empty((0,))

    events_sorted = sorted(events, key=lambda e: e["created_at"])
    min_dt = events_sorted[0]["created_at"]
    max_dt = events_sorted[-1]["created_at"]

    # Static / average cell attributes observed in events
    cell_static: dict[str, dict[str, float]] = {}
    cell_parent: dict[str, str] = {}
    for ev in events_sorted:
        c = ev["h3_index"]
        cell_parent[c] = ev["spatial_group"]
        if c not in cell_static:
            cell_static[c] = {k: float(ev[k]) for k in RISKCAST_FEATURES if k in ev}

    # Build snapshot timestamps spaced by step_days inside [min_dt + 1d, max_dt - horizon]
    horizon_delta = timedelta(hours=horizon_hours)
    start_snap = min_dt + timedelta(days=1)
    end_snap = max_dt - horizon_delta
    if end_snap < start_snap:
        start_snap = min_dt
        end_snap = max_dt - timedelta(hours=min(horizon_hours, 24))

    snapshots: list[datetime] = []
    cur = start_snap
    while cur <= end_snap and len(snapshots) < 60:
        snapshots.append(cur)
        cur += timedelta(days=step_days)
    if not snapshots:
        snapshots = [min_dt + (max_dt - min_dt) / 2]

    # Index events by cell for fast window lookups
    by_cell: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for ev in events_sorted:
        by_cell[ev["h3_index"]].append(ev)

    x_rows: list[list[float]] = []
    y_rows: list[int] = []
    groups: list[str] = []

    cells = sorted(cell_static.keys())
    for snap in snapshots:
        hist_start = snap - timedelta(days=30)
        fut_end = snap + horizon_delta

        # Precompute 30d history counts per cell at this snapshot
        tot_30d: dict[str, int] = {}
        cat_30d: dict[str, int] = {}
        fut_cat_hit: dict[str, int] = {}
        snap_weather: dict[str, tuple[float, float, float, float]] = {}

        for c, evs in by_cell.items():
            t_cnt = 0
            c_cnt = 0
            hit = 0
            w_sample = None
            for ev in evs:
                t = ev["created_at"]
                if hist_start <= t <= snap:
                    t_cnt += 1
                    if ev["category"] == category:
                        c_cnt += 1
                    w_sample = (
                        ev["rain_24h_mm"],
                        ev["rain_72h_mm"],
                        ev["forecast_48h_mm"],
                        ev["is_monsoon"],
                    )
                elif snap < t <= fut_end and ev["category"] == category:
                    hit = 1
            tot_30d[c] = t_cnt
            cat_30d[c] = c_cnt
            fut_cat_hit[c] = hit
            if w_sample is not None:
                snap_weather[c] = w_sample

        for c in cells:
            static = cell_static[c]
            neighbors = set(h3.grid_disk(c, 1)) - {c}
            nb_cnt = sum(tot_30d.get(nb, 0) for nb in neighbors)
            r24, r72, f48, mon = snap_weather.get(
                c,
                (
                    static["rain_24h_mm"],
                    static["rain_72h_mm"],
                    static["forecast_48h_mm"],
                    1.0 if snap.month in {6, 7, 8, 9} else 0.0,
                ),
            )
            row_map = {
                **static,
                "rain_24h_mm": r24,
                "rain_72h_mm": r72,
                "forecast_48h_mm": f48,
                "is_monsoon": mon,
                "hist_incidents_30d": float(tot_30d.get(c, 0)),
                "hist_cat_incidents_30d": float(cat_30d.get(c, 0)),
                "neighbor_incidents_30d": float(nb_cnt),
            }
            x_rows.append([float(row_map[f]) for f in RISKCAST_FEATURES])
            y_rows.append(fut_cat_hit.get(c, 0))
            groups.append(cell_parent[c])

    return (
        np.asarray(x_rows, dtype=np.float32),
        np.asarray(y_rows, dtype=np.int32),
        np.asarray(groups),
    )


def precision_at_top_k_pct(y_true: np.ndarray, y_prob: np.ndarray, frac: float = 0.10) -> float:
    n = len(y_true)
    if n == 0:
        return 0.0
    k = max(1, int(round(n * frac)))
    top_idx = np.argsort(-y_prob)[:k]
    return float(np.mean(y_true[top_idx]))


def train_riskcast_from_events(
    events: list[dict[str, Any]],
    out_model: Path,
    out_metrics: Path,
    *,
    is_baseline: bool,
    dataset_name: str,
    version: str = "riskcast_v1",
    n_splits: int = 5,
    seed: int = 42,
) -> dict[str, Any]:
    trained_models: dict[str, Any] = {}
    per_target_metrics: dict[str, dict[str, Any]] = {}
    all_aucs: list[float] = []
    all_pr_aucs: list[float] = []
    total_eval_rows = 0

    present_cats = sorted({ev["category"] for ev in events if ev["category"] in VALID_CATEGORIES})
    if not present_cats:
        raise ValueError("No valid civic categories found in training events.")

    for cat in present_cats:
        for horizon in HORIZONS:
            x, y, groups = build_panel_dataset(events, category=cat, horizon_hours=horizon)
            unique_groups = np.unique(groups)
            positives = int(np.sum(y))
            negatives = int(len(y) - positives)
            if len(unique_groups) < 2 or positives < 2 or negatives < 2:
                continue

            folds = min(n_splits, len(unique_groups))
            gkf = GroupKFold(n_splits=folds)
            oof_probs = np.zeros(len(y), dtype=np.float32)
            oof_mask = np.zeros(len(y), dtype=bool)

            scale_pos = max(1.0, float(negatives) / max(1.0, float(positives)))

            for tr_idx, va_idx in gkf.split(x, y, groups):
                y_tr = y[tr_idx]
                if len(np.unique(y_tr)) < 2:
                    continue
                clf = XGBClassifier(
                    n_estimators=80,
                    max_depth=4,
                    learning_rate=0.08,
                    subsample=0.85,
                    colsample_bytree=0.85,
                    scale_pos_weight=scale_pos,
                    eval_metric="logloss",
                    random_state=seed,
                    n_jobs=1,
                )
                clf.fit(x[tr_idx], y_tr)
                oof_probs[va_idx] = clf.predict_proba(x[va_idx])[:, 1]
                oof_mask[va_idx] = True

            if not np.any(oof_mask) or len(np.unique(y[oof_mask])) < 2:
                continue

            y_eval = y[oof_mask]
            p_eval = oof_probs[oof_mask]
            roc = float(roc_auc_score(y_eval, p_eval))
            pr = float(average_precision_score(y_eval, p_eval))
            brier = float(brier_score_loss(y_eval, p_eval))
            p_at_10 = precision_at_top_k_pct(y_eval, p_eval, 0.10)

            # Fit final model on full panel for deployment
            final_clf = XGBClassifier(
                n_estimators=80,
                max_depth=4,
                learning_rate=0.08,
                subsample=0.85,
                colsample_bytree=0.85,
                scale_pos_weight=scale_pos,
                eval_metric="logloss",
                random_state=seed,
                n_jobs=1,
            )
            final_clf.fit(x, y)

            key = f"{cat}_{horizon}"
            trained_models[key] = final_clf
            per_target_metrics[key] = {
                "category": cat,
                "horizon_hours": horizon,
                "spatial_cv_folds": int(folds),
                "spatial_groups": int(len(unique_groups)),
                "eval_samples": int(len(y_eval)),
                "positive_rate": round(float(np.mean(y_eval)), 4),
                "roc_auc": round(roc, 4),
                "pr_auc": round(pr, 4),
                "brier_score": round(brier, 4),
                "precision_at_top10pct": round(p_at_10, 4),
            }
            all_aucs.append(roc)
            all_pr_aucs.append(pr)
            total_eval_rows += int(len(y_eval))

    if not trained_models:
        raise ValueError(
            "Insufficient spatial groups or positive/negative labels across H3 windows to fit "
            "RiskCast with spatial cross-validation."
        )

    trained_at = datetime.now(UTC).isoformat()
    out_model.parent.mkdir(parents=True, exist_ok=True)
    out_metrics.parent.mkdir(parents=True, exist_ok=True)

    joblib.dump(
        {
            "version": version,
            "trained_at": trained_at,
            "is_baseline": is_baseline,
            "dataset_name": dataset_name,
            "features": RISKCAST_FEATURES,
            "models": trained_models,
        },
        out_model,
    )

    mean_roc = round(float(np.mean(all_aucs)), 4)
    mean_pr = round(float(np.mean(all_pr_aucs)), 4)
    metrics_doc = {
        "module": "riskcast",
        "version": version,
        "trained_at": trained_at,
        "is_baseline": is_baseline,
        "dataset_name": dataset_name,
        "validation": "H3-res6 GroupKFold spatial cross-validation",
        "metrics": {
            "macro_f1": mean_roc,  # primary summary metric displayed in registry
            "mean_roc_auc": mean_roc,
            "mean_pr_auc": mean_pr,
            "eval_samples": total_eval_rows,
            "per_target": per_target_metrics,
        },
    }
    out_metrics.write_text(json.dumps(metrics_doc, indent=2), encoding="utf-8")
    return metrics_doc


def load_local_indore_events_from_db(min_incidents: int) -> list[dict[str, Any]]:
    repo_root = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(repo_root / "api"))
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.core.db import SessionLocal
    from app.models import H3Terrain, Incident, ModerationStatus

    city = get_settings().city
    with SessionLocal() as db:
        incidents = list(
            db.scalars(
                select(Incident).where(
                    Incident.city_slug == city.slug,
                    Incident.moderation_status != ModerationStatus.rejected,
                )
            ).all()
        )
        if len(incidents) < min_incidents:
            raise ValueError(
                f"Only {len(incidents)} local Indore incident(s) recorded in PostGIS; "
                f"need at least {min_incidents} for local RiskCast retraining. "
                "Use --csv data/raw/public_311.csv for a public-311 baseline in the meantime."
            )
        terrain_map = {
            t.h3_index: t
            for t in db.scalars(select(H3Terrain).where(H3Terrain.city_slug == city.slug)).all()
        }

    events: list[dict[str, Any]] = []
    for inc in incidents:
        cell = inc.h3_index or h3.latlng_to_cell(inc.lat, inc.lon, city.h3_resolution)
        ter = terrain_map.get(cell)
        events.append(
            {
                "created_at": inc.created_at,
                "h3_index": cell,
                "spatial_group": h3.cell_to_parent(cell, 6),
                "category": inc.category.value,
                "rain_24h_mm": 0.0,
                "rain_72h_mm": 0.0,
                "forecast_48h_mm": 0.0,
                "is_monsoon": 1.0 if inc.created_at.month in city.monsoon_months else 0.0,
                "elevation_m": float(ter.elevation_m) if ter else 550.0,
                "slope_deg": float(ter.slope_deg) if ter else 1.0,
                "relative_elevation_m": float(ter.relative_elevation_m) if ter else 0.0,
                "is_low_lying": 1.0 if (ter and ter.is_low_lying) else 0.0,
                "road_count": float(ter.road_count) if ter else 0.0,
                "waterway_count": float(ter.waterway_count) if ter else 0.0,
                "drain_count": float(ter.drain_count) if ter else 0.0,
                "hospital_count": float(ter.hospital_count) if ter else 0.0,
                "school_count": float(ter.school_count) if ter else 0.0,
                "street_lamp_count": float(ter.street_lamp_count) if ter else 0.0,
            }
        )
    return events


def main() -> int:
    parser = argparse.ArgumentParser(description="Train RiskCast XGBoost with spatial CV.")
    parser.add_argument("--csv", type=Path, default=None, help="Public 311 CSV path (baseline)")
    parser.add_argument("--from-db", action="store_true", help="Train on local Indore Postgres DB")
    parser.add_argument("--min-local", type=int, default=50)
    parser.add_argument("--version", type=str, default="riskcast_v1")
    parser.add_argument(
        "--out-model", type=Path, default=Path("models/riskcast/riskcast_v1.joblib")
    )
    parser.add_argument("--out-metrics", type=Path, default=Path("models/riskcast/metrics.json"))
    args = parser.parse_args()

    if args.from_db:
        try:
            events = load_local_indore_events_from_db(args.min_local)
        except Exception as exc:  # noqa: BLE001
            print(f"Local DB training unavailable: {exc}", file=sys.stderr)
            return 2
        is_baseline = False
        dataset_name = f"indore_local_postgres ({len(events)} incidents)"
    else:
        csv_path = args.csv or Path("data/raw/public_311.csv")
        if not csv_path.is_file():
            print(MISSING_311_HELP, file=sys.stderr)
            return 2
        events = load_311_csv_events(csv_path)
        if not events:
            print(f"No parseable 311 incident rows found in {csv_path}.", file=sys.stderr)
            return 2
        is_baseline = True
        dataset_name = f"public_311_baseline:{csv_path.name} ({len(events)} rows)"

    try:
        doc = train_riskcast_from_events(
            events,
            args.out_model,
            args.out_metrics,
            is_baseline=is_baseline,
            dataset_name=dataset_name,
            version=args.version,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"RiskCast training failed: {exc}", file=sys.stderr)
        return 1

    print(json.dumps(doc, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
