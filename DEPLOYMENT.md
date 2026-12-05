# Deploying CityPulse (Indore) on the 100% Free Cloud Stack

This guide deploys **CityPulse** publicly with **$0/month** infrastructure and **16 GB RAM** for live ML inference (`UrbanEye`, `CivicSense`, `RiskCast`):

| Component | Free Provider | What it hosts |
|---|---|---|
| **Frontend (`web/`)** | **Vercel** (Hobby) | Next.js 15 App Router + `/api/*` same-origin proxy |
| **Backend (`api/` + ML)** | **Hugging Face Spaces** (Docker, 2 vCPU / 16 GB RAM) | FastAPI + OpenCV + XGBoost CPU + PyTorch CPU |
| **Database (PostGIS)** | **Supabase** (Free) | PostgreSQL 16 + PostGIS extension |
| **Object Storage (S3)** | **Supabase Storage** (S3 Protocol, Free 1 GB) or **Cloudflare R2** (10 GB) | Privacy-blurred incident & training photos |
| **Cache / Rate Limit** | **Upstash** (Free) | Serverless Redis (`rediss://`) |
| **Email (SMTP)** | **Brevo** (Free 300/day) | Verification & password-reset emails |

---

## Step 1 — Push this repository to GitHub

1. Create a new empty repository on [github.com/new](https://github.com/new) named `citypulse-indore` (do NOT add a README or `.gitignore`).
2. Run in PowerShell from `d:\project`:
   ```powershell
   git remote add origin https://github.com/<YOUR_USERNAME>/citypulse-indore.git
   git push -u origin main
   ```
   *(Your local `.env`, `.venv`, `node_modules`, raw datasets, and `.pt`/`.joblib` weights are automatically excluded by `.gitignore`.)*

---

## Step 2 — Create Free Database & Photo Storage (Supabase)

1. Sign up at [supabase.com](https://supabase.com) -> **New project** (`citypulse-indore`, choose **Mumbai `ap-south-1`** region, save your database password).
2. Enable **PostGIS**: go to **Database -> Extensions** -> search `postgis` -> toggle **ON**.
3. Copy your **Session pooler** or **Direct** PostgreSQL URI (**Project Settings -> Database -> Connection string -> URI**), and convert the prefix to `postgresql+psycopg://` with `?sslmode=require`:
   ```text
   postgresql+psycopg://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require
   ```
4. Create photo storage bucket: go to **Storage -> New bucket** -> name it `citypulse` (keep private — FastAPI streams photos via `/api/media/{id}`).
5. Get S3 credentials: go to **Project Settings -> Storage -> S3 Access Keys** -> **New access key**. Copy:
   - `S3_ENDPOINT`: `https://<PROJECT_REF>.supabase.co/storage/v1/s3`
   - `S3_REGION`: `ap-south-1`
   - `S3_BUCKET`: `citypulse`
   - `S3_ACCESS_KEY` & `S3_SECRET_KEY`

---

## Step 3 — Create Free Redis (Upstash)

1. Sign up at [upstash.com](https://upstash.com) -> **Create Database** (name `citypulse-redis`, region **Mumbai / ap-south-1**).
2. Copy the **TLS Redis URL** (`rediss://default:<PASSWORD>@<HOST>:6379`) -> this is your `REDIS_URL`.

---

## Step 4 — Create Free SMTP Relay (Brevo)

1. Sign up at [brevo.com](https://www.brevo.com) -> **SMTP & API -> SMTP**.
2. Copy:
   - `SMTP_HOST`: `smtp-relay.brevo.com`
   - `SMTP_PORT`: `587`
   - `SMTP_STARTTLS`: `true`
   - `SMTP_USER`: your Brevo SMTP login email
   - `SMTP_PASSWORD`: generated Brevo SMTP key
   - `MAIL_FROM`: `CityPulse <your-verified-sender@yourdomain.com>`

---

## Step 5 — Deploy Backend API on Hugging Face Spaces (Free 16 GB RAM)

1. Go to [huggingface.co/new-space](https://huggingface.co/new-space):
   - **Space name:** `citypulse-api`
   - **SDK:** **Docker** -> choose **Blank**
   - **Hardware:** **CPU basic (2 vCPU, 16 GB RAM) — Free**
   - **Visibility:** Public (required for free tier)
2. Upload your code to the Space (either push this repo to the Space's git remote OR link your GitHub repo via GitHub Actions). Using Git push to HF Spaces is 2 commands:
   ```powershell
   git remote add hf https://huggingface.co/spaces/<HF_USERNAME>/citypulse-api
   git push hf main
   ```
3. *(Optional — activate your 3 trained ML models in production)* In the HF Space **Files** tab, upload your 3 trained files from your laptop:
   - `d:\project\models\urbaneye\urbaneye_v1.pt` -> `models/urbaneye/urbaneye_v1.pt`
   - `d:\project\models\civicsense\classifier.joblib` -> `models/civicsense/classifier.joblib`
   - `d:\project\models\riskcast\riskcast_v1.joblib` -> `models/riskcast/riskcast_v1.joblib`
4. Generate a fresh production `JWT_SECRET` (48+ chars):
   ```powershell
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
5. In the HF Space **Settings -> Variables and secrets**, add these **Secrets**:
   - `APP_ENV` = `production`
   - `CITY_SLUG` = `indore`
   - `DATABASE_URL` = *(Supabase `postgresql+psycopg://...` URI from Step 2)*
   - `REDIS_URL` = *(Upstash `rediss://...` URI from Step 3)*
   - `JWT_SECRET` = *(generated secret — save this exact value for Vercel too!)*
   - `COOKIE_SECURE` = `true`
   - `WEB_ORIGIN` = `https://<YOUR-VERCEL-APP>.vercel.app` *(update after Step 6)*
   - `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` *(from Step 2)*
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_STARTTLS`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` *(from Step 4)*
   - `BOOTSTRAP_ADMIN_EMAIL` = your admin email
   - `BOOTSTRAP_ADMIN_PASSWORD` = a strong 12+ character password
   - `AUTO_INGEST_ON_START` = `true`
6. Wait for the Docker Space to build (~3–5 min) and show **Running**. Verify health at:
   `https://<HF_USERNAME>-citypulse-api.hf.space/api/health`

---

## Step 6 — Deploy Frontend on Vercel (Free)

1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repo `citypulse-indore`.
2. **CRITICAL:** Set **Root Directory** to `web`.
3. Add these **Environment Variables** in Vercel:
   - `API_INTERNAL_URL` = `https://<HF_USERNAME>-citypulse-api.hf.space`
   - `JWT_SECRET` = *(the EXACT same secret you set in Hugging Face Spaces!)*
   - `CITY_SLUG` = `indore`
   - `NEXT_PUBLIC_MAPBOX_TOKEN` = *(your `pk.*` Mapbox token)*
4. Click **Deploy**.
5. Once Vercel gives you your live URL (`https://citypulse-indore.vercel.app`), update `WEB_ORIGIN` in Hugging Face Spaces Settings to that exact URL!

---

## Step 7 — First-Time Production Data Population

Log into `https://<YOUR-VERCEL-APP>.vercel.app/login` with your `BOOTSTRAP_ADMIN_EMAIL` and password, open **`/admin`**, and click:
1. **Refresh all feeds** (ingests live Indore Open-Meteo weather, OpenStreetMap features, and Copernicus DEM elevation into your Supabase PostGIS DB).
2. **Run RiskCast scoring** (scores all 1,242 Indore H3 hexes with TreeSHAP explanations).

Your live public CityPulse Indore platform is now online.
