"""CLIP image embedding helper for GeoPulse duplicate detection.

Uses sentence-transformers (clip-ViT-B-32) when installed. If ML dependencies or
cached weights are unavailable, returns None instead of fabricating embeddings.
"""

from __future__ import annotations

import io
import logging
import math
from typing import Any

from PIL import Image

from app.core.config import get_settings

log = logging.getLogger(__name__)

_model: Any = None
_load_attempted = False
_load_error: str | None = None


def _get_model() -> Any:
    global _model, _load_attempted, _load_error
    if _load_attempted:
        return _model
    _load_attempted = True
    settings = get_settings()
    if settings.is_test:
        # Tests inject or mock embeddings directly to stay fast and deterministic.
        _load_error = "disabled_in_test"
        return None
    try:
        from sentence_transformers import SentenceTransformer

        log.info("Loading CLIP model %s for image embeddings...", settings.clip_model_name)
        _model = SentenceTransformer(settings.clip_model_name)
    except Exception as exc:  # noqa: BLE001
        _load_error = f"{type(exc).__name__}: {exc}"
        log.warning(
            "CLIP model unavailable (%s); duplicate check will use spatial+category only.",
            _load_error,
        )
        _model = None
    return _model


def clip_status() -> dict[str, object]:
    return {
        "model": get_settings().clip_model_name,
        "loaded": _model is not None,
        "error": _load_error,
    }


def embed_image_bytes(image_bytes: bytes) -> list[float] | None:
    model = _get_model()
    if model is None:
        return None
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb = img.convert("RGB")
            vec = model.encode(rgb, normalize_embeddings=True)
        return [float(x) for x in vec.tolist()]
    except Exception as exc:  # noqa: BLE001
        log.warning("Failed to compute CLIP embedding: %s", exc)
        return None


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return round(float(dot / (na * nb)), 4)
