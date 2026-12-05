#!/bin/sh
set -eu

echo "Running Alembic migrations..."
alembic upgrade head

# Optional one-time admin bootstrap via environment variables (safe if user already exists)
if [ -n "${BOOTSTRAP_ADMIN_EMAIL:-}" ] && [ -n "${BOOTSTRAP_ADMIN_PASSWORD:-}" ]; then
  echo "Ensuring bootstrap admin account exists..."
  python -m app.cli create-user \
    --email "${BOOTSTRAP_ADMIN_EMAIL}" \
    --name "${BOOTSTRAP_ADMIN_NAME:-IMC Admin}" \
    --role admin \
    --password "${BOOTSTRAP_ADMIN_PASSWORD}" || true
fi

# Optional initial external data ingestion on first boot if requested
if [ "${AUTO_INGEST_ON_START:-false}" = "true" ]; then
  echo "Running initial Indore external data ingestion..."
  python -m app.cli ingest --source open_meteo || true
fi

echo "Starting CityPulse API on port ${PORT:-7860}..."
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-7860}" --proxy-headers --forwarded-allow-ips="*"
