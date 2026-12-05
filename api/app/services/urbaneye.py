"""UrbanEye computer-vision inference service.

Never fabricates predictions:
- If no trained weights exist at URBANEYE_WEIGHTS_PATH, returns status='not_trained'
  and route_to_moderator=True.
- If trained weights exist and confidence < URBANEYE_CONFIDENCE_THRESHOLD, returns
  the real prediction and sets route_to_moderator=True.
"""

from __future__ import annotations

import io
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from PIL import Image

from app.core.config import REPO_ROOT, get_settings

logger = logging.getLogger(__name__)

URBANEYE_CLASSES: tuple[str, ...] = ("PTH", "GAR", "WTR", "LGT", "INF")

_CACHED_MODEL: dict[str, Any] | None = None
_CACHED_PATH: str | None = None
_CACHED_MTIME: float | None = None


@dataclass(frozen=True)
class UrbanEyePrediction:
    status: str  # "predicted" | "not_trained" | "runtime_missing" | "no_image" | "error"
    category: str | None
    confidence: float | None
    probabilities: dict[str, float] = field(default_factory=dict)
    boxes: list[dict[str, Any]] = field(default_factory=list)
    route_to_moderator: bool = True
    threshold: float = 0.70
    model_version: str | None = None
    message: str = ""


def _resolve_repo_path(rel_or_abs: str) -> Path:
    p = Path(rel_or_abs)
    return p if p.is_absolute() else (REPO_ROOT / p)


def reset_cache() -> None:
    global _CACHED_MODEL, _CACHED_PATH, _CACHED_MTIME
    _CACHED_MODEL = None
    _CACHED_PATH = None
    _CACHED_MTIME = None


def _load_torch_checkpoint(weights_path: Path) -> dict[str, Any] | None:
    global _CACHED_MODEL, _CACHED_PATH, _CACHED_MTIME
    mtime = weights_path.stat().st_mtime
    if _CACHED_MODEL is not None and str(weights_path) == _CACHED_PATH and mtime == _CACHED_MTIME:
        return _CACHED_MODEL

    try:
        import torch
        from torchvision import models, transforms
    except ImportError:
        return None

    ckpt = torch.load(weights_path, map_location="cpu", weights_only=False)
    classes = list(ckpt.get("classes", URBANEYE_CLASSES))
    arch = str(ckpt.get("arch", "mobilenet_v3_small"))
    img_size = int(ckpt.get("img_size", 224))
    version = str(ckpt.get("version", "urbaneye_v1"))

    if arch == "resnet18":
        net = models.resnet18(weights=None)
        net.fc = torch.nn.Linear(net.fc.in_features, len(classes))
    else:
        net = models.mobilenet_v3_small(weights=None)
        net.classifier[-1] = torch.nn.Linear(net.classifier[-1].in_features, len(classes))

    net.load_state_dict(ckpt["state_dict"])
    net.eval()

    preprocess = transforms.Compose(
        [
            transforms.Resize((img_size, img_size)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )

    bundle = {
        "torch": torch,
        "net": net,
        "preprocess": preprocess,
        "classes": classes,
        "version": version,
        "arch": arch,
    }
    _CACHED_MODEL = bundle
    _CACHED_PATH = str(weights_path)
    _CACHED_MTIME = mtime
    return bundle


def predict_image_bytes(image_bytes: bytes | None) -> UrbanEyePrediction:
    settings = get_settings()
    threshold = float(settings.urbaneye_confidence_threshold)

    if not image_bytes:
        return UrbanEyePrediction(
            status="no_image",
            category=None,
            confidence=None,
            route_to_moderator=True,
            threshold=threshold,
            message="No photo supplied; report will route to the moderator queue.",
        )

    weights_path = _resolve_repo_path(settings.urbaneye_weights_path)
    if not weights_path.is_file():
        return UrbanEyePrediction(
            status="not_trained",
            category=None,
            confidence=None,
            route_to_moderator=True,
            threshold=threshold,
            message="UrbanEye model not trained yet; routing to moderator queue.",
        )

    bundle = _load_torch_checkpoint(weights_path)
    if bundle is None:
        return UrbanEyePrediction(
            status="runtime_missing",
            category=None,
            confidence=None,
            route_to_moderator=True,
            threshold=threshold,
            message=(
                "UrbanEye weights found, but PyTorch is not installed in this API environment; "
                "routing to moderator queue."
            ),
        )

    try:
        torch = bundle["torch"]
        net = bundle["net"]
        preprocess = bundle["preprocess"]
        classes: list[str] = bundle["classes"]

        with Image.open(io.BytesIO(image_bytes)) as opened:
            img = opened.convert("RGB")
            tensor = preprocess(img).unsqueeze(0)

        with torch.no_grad():
            logits = net(tensor)
            probs_t = torch.softmax(logits, dim=1)[0]
            probs = {cls: round(float(probs_t[i].item()), 4) for i, cls in enumerate(classes)}

        top_cat = max(probs, key=lambda c: probs[c])
        top_conf = probs[top_cat]
        needs_mod = top_conf < threshold
        msg = (
            f"UrbanEye suggested {top_cat} ({top_conf:.0%}), below {threshold:.0%} threshold; "
            "routing to moderator queue."
            if needs_mod
            else f"UrbanEye detected {top_cat} ({top_conf:.0%})."
        )
        return UrbanEyePrediction(
            status="predicted",
            category=top_cat,
            confidence=top_conf,
            probabilities=probs,
            boxes=[],
            route_to_moderator=needs_mod,
            threshold=threshold,
            model_version=bundle["version"],
            message=msg,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("UrbanEye inference failed: %s", exc)
        return UrbanEyePrediction(
            status="error",
            category=None,
            confidence=None,
            route_to_moderator=True,
            threshold=threshold,
            message="UrbanEye inference failed; routing to moderator queue.",
        )


def get_model_status() -> dict[str, Any]:
    """Return honest UrbanEye model artifact & held-out evaluation status."""
    settings = get_settings()
    weights_path = _resolve_repo_path(settings.urbaneye_weights_path)
    metrics_path = _resolve_repo_path(settings.urbaneye_metrics_path)

    metrics_payload: dict[str, Any] | None = None
    if metrics_path.is_file():
        try:
            metrics_payload = json.loads(metrics_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            metrics_payload = None

    weights_present = weights_path.is_file()
    status = "trained" if weights_present else "not_trained"

    return {
        "module": "urbaneye",
        "name": "UrbanEye (Photo Classifier)",
        "status": status,
        "version": metrics_payload.get("version") if metrics_payload else None,
        "trained_at": metrics_payload.get("trained_at") if metrics_payload else None,
        "dataset_name": metrics_payload.get("dataset_name") if metrics_payload else None,
        "is_baseline": bool(metrics_payload.get("is_baseline", False))
        if metrics_payload
        else False,
        "artifact_path": str(settings.urbaneye_weights_path),
        "artifact_present": weights_present,
        "confidence_threshold": float(settings.urbaneye_confidence_threshold),
        "metrics": metrics_payload.get("metrics") if metrics_payload else None,
        "model_card_path": "models/urbaneye/MODEL_CARD.md",
        "message": (
            "Trained weights loaded."
            if weights_present
            else (
                "Not trained yet. Download datasets and run ml/urbaneye/train.py or "
                "notebooks/urbaneye_colab_training.ipynb."
            )
        ),
    }
