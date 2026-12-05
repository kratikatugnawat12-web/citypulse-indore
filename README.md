---
title: CityPulse Indore API
sdk: docker
app_port: 7860
pinned: false
---

# CityPulse — Indore

Urban infrastructure intelligence, citizen incident reporting, prioritisation, and spatial risk forecasting platform for **Indore, Madhya Pradesh, India** (`22.60N–22.85N, 75.70E–76.00E`). Positioned as the prediction and prioritisation layer alongside Indore Municipal Corporation (IMC) workflows.

## Architecture & Completed Phases

- **Phase 1 — Platform Foundation & Auth:** Docker Compose infrastructure (`postgis/postgis:16-3.4`, `redis:7-alpine`, `pgsty/minio`, `mailhog/mailhog`), Alembic migrations, city configuration ([api/app/city.py](api/app/city.py) & [web/src/config/city.config.ts](web/src/config/city.config.ts)), OWASP Argon2id password hashing, `httpOnly`/`Secure`/`SameSite` JWT cookies with refresh-token rotation and reuse detection, CSRF double-submit protection, Redis rate limiting and lockout, MailHog email verification/password reset, RBAC (`citizen`, `field_officer`, `admin`), Next.js App Router shell, English/Hindi (Devanagari) UI (`next-intl`), and PWA manifest.
- **Phase 2 — Incident Intake & Operations Workflow:** PostGIS + H3 resolution-8 incidents schema (`0002_incidents`), S3/MinIO photo storage and streaming (`/api/media/{id}`), Pillow EXIF GPS extraction & metadata stripping, interactive Indore map pin picker (`/report`), My Reports status timeline (`/my-reports`), 5-stage Field Officer workflow (`reported -> verified -> assigned -> in_progress -> resolved`) with before/after photos (`/officer`), and CityTwin clustered live map with category/status/time filters (`/`).
- **Phase 3 — GeoPulse & Real External Data Ingestion:** 3-signal duplicate merging (`ST_DWithin` 30 m + same category + optional CLIP cosine similarity), DBSCAN & H3 hotspot clustering, ARQ Redis background worker ([api/app/worker.py](api/app/worker.py)), live ingestion bounded to Indore for OpenStreetMap Overpass (roads, street lamps, waterways/Khan & Saraswati nullahs, drains, hospitals, schools), Open-Meteo historical + 48h forecast rainfall, Copernicus DEM 90 m elevation/slope/low-lying H3 cells, and Indore ward GeoJSON/Shapefile importer.
- **Phase 4 — UrbanEye, CivicSense, Privacy Blur & Moderation:** On-upload OpenCV face and number-plate Gaussian blurring ([api/app/services/privacy.py](api/app/services/privacy.py)) before MinIO persistence, UrbanEye vision inference & training/evaluation pipeline ([ml/urbaneye/train.py](ml/urbaneye/train.py), [notebooks/urbaneye_colab_training.ipynb](notebooks/urbaneye_colab_training.ipynb)), CivicSense English/Hindi/Hinglish script detection, rule-lexicon severity cues & classifier training ([ml/civicsense/train.py](ml/civicsense/train.py)), honest `not_trained` & low-confidence routing to the Admin Moderator Queue, Officer AI-label correction, and Officer Local Indore Data Collection bulk uploader.
- **Phase 5 — RiskCast & PriorityAI:** RiskCast 48h & 7d H3 XGBoost spatial risk forecasting with H3 resolution-6 `GroupKFold` spatial cross-validation ([ml/riskcast/train.py](ml/riskcast/train.py)), exact native XGBoost TreeSHAP (`pred_contribs=True`) plain-language explanations, CityTwin RiskCast H3 heatmap layer & click-to-inspect SHAP card, and PriorityAI transparent 0–100 scoring (`severity`, `reporters`, `criticality` from live OSM POIs, `age`, `hex_risk`) with admin-configurable weights and automatic weight renormalization when RiskCast is untrained.
- **Phase 6 — Full Admin Console & Documentation:** Admin Users & Role Management table (with self-demotion/self-disable lockout guard and automatic session revocation on disable), unified Admin console across Users, Moderator Queue, ML Model Registry, PriorityAI Weights, and Data Sources, complete `.env.example`, model cards, and full backend + Playwright E2E verification.

## Prerequisites

- Docker Desktop (WSL 2 engine on Windows)
- Python 3.11+ (3.12 recommended)
- Node.js 20+ (LTS)

## Local Setup

1. Copy `.env.example` to `.env` and fill in `JWT_SECRET` (generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"`).
2. Start local infrastructure containers:
   ```powershell
   docker compose up -d
   ```
   Local service ports:
   - PostgreSQL + PostGIS: `127.0.0.1:5432`
   - Redis: `127.0.0.1:6379`
   - MinIO S3 API / Console: `http://127.0.0.1:9000` / `http://localhost:9001`
   - MailHog SMTP / Web UI: `127.0.0.1:1025` / `http://localhost:8025`
3. Backend virtualenv, migrations, and API server:
   ```powershell
   cd api
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\alembic.exe upgrade head
   .\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000
   ```
4. Frontend install, build, and server:
   ```powershell
   cd web
   npm install
   npm run dev
   ```
   Open `http://localhost:3000`. Verification and password-reset emails in dev mode arrive in MailHog at `http://localhost:8025`.

## Operator CLI & Background Worker

Roles are never self-assigned at signup. Use the Operator CLI inside `api/`:

```powershell
cd api
.\.venv\Scripts\python.exe -m app.cli create-user --email admin@indore.example.com --name "IMC Admin" --role admin
.\.venv\Scripts\python.exe -m app.cli set-role --email officer@indore.example.com --role field_officer
.\.venv\Scripts\python.exe -m app.cli ingest --source all
.\.venv\Scripts\python.exe -m app.cli import-wards --file ..\data\indore_wards.geojson
.\.venv\Scripts\python.exe -m app.cli export-local-dataset --out ..\data\local_indore
.\.venv\Scripts\python.exe -m app.cli riskcast-score
```

Run the optional scheduled background worker (Open-Meteo hourly, RiskCast 6-hourly, OSM weekly):
```powershell
cd api
.\.venv\Scripts\arq.exe app.worker.WorkerSettings
```

## Manual Steps (Optional External Tokens, Boundaries & ML Datasets)

CityPulse never invents ward polygons, synthetic training data, or fabricated ML metrics. Complete these optional steps whenever you want to activate each external capability:

1. **Manual Step 1 — Mapbox Basemap Token:** Create a free token (`pk.*`) at [account.mapbox.com](https://account.mapbox.com) and set `NEXT_PUBLIC_MAPBOX_TOKEN=` in `.env`. Without it, CityPulse falls back to MapLibre GL JS with CARTO Dark Matter OpenStreetMap tiles.
2. **Manual Step 2 — Public Vision & NLP Datasets:** Download real public datasets into `data/raw/` (verify licences before commercial use):
   - `data/raw/rdd2022/` (`PTH`): [RDD2022 Road Damage Detector](https://github.com/sekilab/RoadDamageDetector) (includes India roads)
   - `data/raw/taco/` (`GAR`): [TACO Trash Annotations in Context](http://tacodataset.org/)
   - `data/raw/waterlogging/` (`WTR`), `data/raw/streetlights/` (`LGT`), `data/raw/infra/` (`INF`): public urban flooding / civic imagery + local Indore captures collected via `/officer` -> **Local Data Collection** and exported via `python -m app.cli export-local-dataset --out ../data/local_indore`.
   - `data/raw/civicsense_complaints.csv`: UTF-8 CSV (`text,label`) of real labelled English, Devanagari Hindi, and Hinglish civic complaints for `ml/civicsense/train.py`.
3. **Manual Step 3 — GPU Training on Google Colab / Kaggle:** Upload [notebooks/urbaneye_colab_training.ipynb](notebooks/urbaneye_colab_training.ipynb) to Google Colab (`Runtime -> Change runtime type -> T4 GPU`), train UrbanEye, and place the downloaded `urbaneye_v1.pt` and `metrics.json` into `models/urbaneye/`.
4. **Manual Step 4 — Indore Ward Boundaries:** Obtain official IMC ward GeoJSON or Shapefile from OpenStreetMap Overpass (`admin_level=9/10`), `data.gov.in` / `smartcities.data.gov.in`, or an IMC/RTI request, then import via `/admin` (GeoJSON) or `python -m app.cli import-wards --file <path>`. Until imported, H3 resolution-8 hexes serve as the spatial fallback.
5. **Manual Step 5 — Public 311 Open Data for RiskCast Baseline:** Download a municipal 311 CSV export from [NYC Open Data 311](https://data.cityofnewyork.us/Social-Services/311-Service-Requests-from-2010-to-Present/erm2-nwe9) or [Chicago 311 Data Portal](https://data.cityofchicago.org/Service-Requests/311-Service-Requests/v6vf-nfxy), save it as `data/raw/public_311.csv`, and run:
   ```powershell
   cd api
   .\.venv\Scripts\python.exe ..\ml\riskcast\train.py --csv ..\data\raw\public_311.csv
   .\.venv\Scripts\python.exe -m app.cli riskcast-score
   ```
   Baseline models are explicitly tagged `BASELINE 311` until retrained locally with `--from-db` once at least `RISKCAST_MIN_LOCAL_INCIDENTS` (default `50`) real Indore reports exist.

## Model Cards

- UrbanEye (Vision Classifier): [models/urbaneye/MODEL_CARD.md](models/urbaneye/MODEL_CARD.md)
- CivicSense (Multilingual Complaint NLP): [models/civicsense/MODEL_CARD.md](models/civicsense/MODEL_CARD.md)
- RiskCast (48h & 7d H3 Spatial Forecaster): [models/riskcast/MODEL_CARD.md](models/riskcast/MODEL_CARD.md)

## Environment Variables

All runtime settings are documented in [.env.example](.env.example):
- **Core & Database:** `APP_ENV`, `CITY_SLUG`, `POSTGRES_*`, `DATABASE_URL`, `TEST_DATABASE_URL`, `REDIS_URL`.
- **Auth & Cookies:** `JWT_SECRET` (min 32 chars, shared between API and Next.js middleware), `ACCESS_TOKEN_TTL_MINUTES`, `REFRESH_TOKEN_TTL_DAYS`, `VERIFY_TOKEN_TTL_HOURS`, `RESET_TOKEN_TTL_MINUTES`, `LOGIN_MAX_FAILED`, `LOGIN_LOCKOUT_MINUTES`, `LOGIN_RATE_PER_MINUTE_IP`, `COOKIE_SECURE`, `COOKIE_DOMAIN`, `WEB_ORIGIN`, `EXTRA_ALLOWED_ORIGINS`, `API_INTERNAL_URL`.
- **Mail & Storage:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_STARTTLS`, `MAIL_FROM`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_REGION`.
- **Maps & OAuth:** `NEXT_PUBLIC_MAPBOX_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
- **GeoPulse & ML:** `DUPLICATE_RADIUS_METERS`, `DUPLICATE_CLIP_THRESHOLD`, `CLIP_MODEL_NAME`, `OVERPASS_URL`, `URBANEYE_CONFIDENCE_THRESHOLD`, `URBANEYE_WEIGHTS_PATH`, `URBANEYE_METRICS_PATH`, `CIVICSENSE_MODEL_PATH`, `CIVICSENSE_METRICS_PATH`, `PRIVACY_BLUR_ENABLED`, `RISKCAST_MODEL_PATH`, `RISKCAST_METRICS_PATH`, `RISKCAST_MIN_LOCAL_INCIDENTS`.

## Running Tests & Quality Checks

```powershell
# Backend lint + full integration test suite (requires running PostGIS, Redis & MinIO)
cd api
.\.venv\Scripts\ruff.exe check app tests ..\ml
.\.venv\Scripts\pytest.exe -v

# Frontend strict TypeScript, ESLint, production build & Playwright E2E (requires API + web + MailHog)
cd web
npm run typecheck
npm run lint
$env:NODE_OPTIONS="--max-old-space-size=2048"; npx next build --no-lint
npm run test:e2e
```

## Known Limitations (Honest Scope)

1. **Untrained ML models out of the box:** UrbanEye, CivicSense, and RiskCast ship without pre-baked weights so no accuracy numbers or predictions are ever fabricated. Until trained via the scripts/notebook above, UrbanEye routes reports to human moderation, CivicSense reports only script detection and deterministic rule-lexicon severity cues, and RiskCast displays `NOT TRAINED` while PriorityAI renormalizes across the 4 live operational factors.
2. **CLIP duplicate similarity optional:** `sentence-transformers` (`clip-ViT-B-32`) lives in `api/requirements-ml.txt` to keep the base API lightweight on constrained RAM hosts. Without it installed, GeoPulse still deduplicates by PostGIS 30 m radius + category and explicitly reports CLIP similarity as unavailable.
3. **OpenCV privacy blurring bounds:** Classical Haar cascades and high-contrast rectangular plate heuristics run fast on CPU without heavy GPU weights, but can miss profile/occluded faces, angled plates, or dark night captures. Human moderators remain the final gate for sensitive photos.
4. **Indore ward polygons not bundled:** Official IMC 85-ward boundaries are not shipped; H3 resolution-8 hexes provide uniform spatial aggregation until an official GeoJSON/Shapefile is imported.
5. **External 311 baseline domain shift:** A RiskCast model bootstrapped on NYC or Chicago 311 data captures general clustering/rainfall patterns, not Indore-specific monsoon drainage geometry or Khan/Saraswati nullah overflow thresholds, until retrained locally (`--from-db`).
6. **Development mail & storage defaults:** Local Docker Compose uses MailHog and MinIO with `127.0.0.1` endpoints; production deployments must configure TLS SMTP, managed S3 with IAM credentials, HTTPS (`COOKIE_SECURE=true`), and a persistent ARQ worker.
