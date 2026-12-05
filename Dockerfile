# Production Dockerfile for CityPulse Indore API (Hugging Face Spaces, Railway, Render, VPS)
# Runs FastAPI + PostGIS/Alembic + OpenCV privacy blur + XGBoost CPU + PyTorch CPU.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OPENBLAS_NUM_THREADS=1 \
    OMP_NUM_THREADS=1 \
    PORT=7860

# System libraries needed for OpenCV headless and PostgreSQL/XGBoost runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgl1 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Hugging Face Spaces requires non-root UID 1000
RUN useradd -m -u 1000 appuser
WORKDIR /app

# Install Python API dependencies + CPU-only PyTorch/TorchVision for live UrbanEye inference
COPY api/requirements.txt /app/api/requirements.txt
RUN pip install --no-cache-dir -r /app/api/requirements.txt \
    && pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision

# Copy backend code, ML scripts, and model cards/artifacts
COPY api /app/api
COPY ml /app/ml
COPY models /app/models

RUN sed -i 's/\r$//' /app/api/start.sh \
    && chmod +x /app/api/start.sh \
    && chown -R appuser:appuser /app

USER appuser
WORKDIR /app/api

EXPOSE 7860

CMD ["/app/api/start.sh"]
