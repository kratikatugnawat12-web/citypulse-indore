# Model Card: RiskCast (Indore 48h & 7d H3 Spatial Risk Forecaster)

## Status
**Not yet trained.** No RiskCast artifact (`models/riskcast/riskcast_v1.joblib`) is shipped with the repository. Until trained on real public 311 open data (`baseline`) or accumulated local Indore incident history (`local`), CityTwin displays an honest "Not trained yet" state for H3 risk predictions and PriorityAI renormalizes cleanly across the remaining 4 operational factors.

## Intended Use
- Forecast the probability that an Indore H3 resolution-8 hex cell will experience an incident in each category (`PTH`, `GAR`, `WTR`, `LGT`, `INF`) over the next **48 hours** and **7 days (168 hours)**.
- Provide plain-language operational explanations derived from exact XGBoost TreeSHAP (`pred_contribs=True`) feature contributions so Indore Municipal Corporation (IMC) teams can inspect why a hex is elevated (e.g., low-lying DEM terrain, Khan/Saraswati nullah proximity, 48h forecast rain, or recent neighbour reports).

## Features (17 real operational signals)
- **Weather & Monsoon (Open-Meteo):** `rain_24h_mm`, `rain_72h_mm`, `forecast_48h_mm`, `is_monsoon` (Jun–Sep in `Asia/Kolkata`).
- **Terrain (Copernicus DEM 90m / SRTM):** `elevation_m`, `slope_deg`, `relative_elevation_m`, `is_low_lying`.
- **Infrastructure (OpenStreetMap Overpass):** `road_count`, `waterway_count`, `drain_count`, `hospital_count`, `school_count`, `street_lamp_count`.
- **Historical Incident Density (PostGIS):** `hist_incidents_30d`, `hist_cat_incidents_30d`, `neighbor_incidents_30d`.

## Spatial Cross-Validation Protocol
- Random train/test splits leak spatial autocorrelation between neighbouring H3 cells.
- `ml/riskcast/train.py` enforces `GroupKFold` spatial cross-validation grouped by coarse **H3 resolution-6 parent cells**, reporting held-out `roc_auc`, `pr_auc`, `brier_score`, and `precision_at_top10pct` into `models/riskcast/metrics.json`.

## Public 311 Baseline vs Local Indore Retraining
- Because Indore does not publish historical multi-year 311 coordinates openly, RiskCast supports bootstrapping on public municipal 311 open data (e.g., NYC 311 or Chicago 311).
- Any model trained on external 311 data is **permanently flagged `is_baseline: true`** across the API, Admin console, and CityTwin map popup until retrained with `--from-db` once local Indore reports reach `RISKCAST_MIN_LOCAL_INCIDENTS` (default `50`).
- **Known limitation:** External 311 baselines capture general spatial-temporal clustering and rainfall correlation, but do not reflect Indore-specific monsoon drainage geometry or Khan/Saraswati nullah overflow thresholds until retrained on local Indore data.
