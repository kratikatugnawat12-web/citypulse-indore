"""CivicSense multilingual (English, Hindi Devanagari, Hinglish) complaint NLP service.

- Always handles empty text cleanly (status='empty_text').
- Detects script honestly: 'empty' | 'en' | 'hi_devanagari' | 'hinglish' | 'mixed'.
- Extracts transparent, deterministic multilingual severity cues (tagged cue_source='rule_lexicon').
- Performs category classification ONLY when a real trained artifact exists at
  CIVICSENSE_MODEL_PATH; otherwise returns status='not_trained' with category=None.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import joblib

from app.core.config import REPO_ROOT, get_settings

logger = logging.getLogger(__name__)

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_LATIN_RE = re.compile(r"[A-Za-z]")

_HINGLISH_MARKERS: frozenset[str] = frozenset(
    {
        "paani",
        "pani",
        "jal",
        "bharav",
        "bhara",
        "gaddha",
        "gadda",
        "gaddhe",
        "kachra",
        "kuda",
        "gandagi",
        "sadak",
        "batti",
        "bijli",
        "khamba",
        "nala",
        "nullah",
        "naali",
        "toota",
        "tuta",
        "tooti",
        "band",
        "nahi",
        "bahut",
        "bohot",
        "yahan",
        "wahan",
        "hai",
        "hain",
        "gaya",
        "gayi",
        "raha",
        "rahi",
        "andhera",
        "badboo",
        "badbu",
        "pareshani",
        "ghutne",
        "kamar",
        "turant",
        "jaldi",
        "chauraha",
        "mohalla",
        "gali",
        "taar",
        "tar",
    }
)

# Deterministic multilingual severity cue lexicon: (severity_level_1_to_5, label, phrases)
_SEVERITY_CUES: tuple[tuple[int, str, tuple[str, ...]], ...] = (
    (
        5,
        "electrical_hazard",
        (
            "live wire",
            "electric shock",
            "current",
            "short circuit",
            "खुला तार",
            "करंट",
            "khula taar",
            "sparking",
        ),
    ),
    (
        5,
        "deep_waterlogging",
        (
            "waist deep",
            "knee deep",
            "chest deep",
            "submerged",
            "कमर तक",
            "घुटने तक",
            "डूबा",
            "ghutne tak",
            "kamar tak",
            "doob",
        ),
    ),
    (
        5,
        "critical_facility_access",
        ("hospital", "ambulance", "school", "clinic", "अस्पताल", "एम्बुलेंस", "स्कूल", "aspatal"),
    ),
    (
        4,
        "accident_or_injury_risk",
        (
            "accident",
            "injured",
            "fall",
            "fell",
            "dangerous",
            "दुर्घटना",
            "खतरनाक",
            "चोट",
            "khatarnak",
            "gir",
        ),
    ),
    (
        4,
        "road_blocked_or_overflow",
        (
            "road blocked",
            "traffic jam",
            "overflow",
            "flooded",
            "जलभराव",
            "जाम",
            "बंद",
            "paani bhara",
            "pani bhara",
            "road band",
            "nullah overflow",
        ),
    ),
    (
        4,
        "urgent_request",
        ("urgent", "emergency", "immediately", "तुरंत", "आपात", "turant", "jaldi"),
    ),
    (
        3,
        "sanitation_or_odor",
        (
            "stinking",
            "foul smell",
            "rotting",
            "mosquito",
            "mosquitoes",
            "बदबू",
            "सड़",
            "मच्छर",
            "badboo",
            "badbu",
            "gandagi",
        ),
    ),
    (
        3,
        "darkness_or_visibility",
        (
            "pitch dark",
            "no light",
            "completely dark",
            "अंधेरा",
            "बत्ती बंद",
            "andhera",
            "batti band",
            "light nahi",
        ),
    ),
    (
        3,
        "structural_damage",
        (
            "deep pothole",
            "collapsed",
            "broken cover",
            "open manhole",
            "गहरा गड्ढा",
            "मैनहोल",
            "टूटा",
            "gehra gaddha",
            "khula manhole",
            "toota",
        ),
    ),
    (
        2,
        "persistent_issue",
        ("since days", "many days", "weeks", "कई दिनों", "हफ्ते", "kai din", "hafte se", "roz"),
    ),
)

_CACHED_BUNDLE: dict[str, Any] | None = None
_CACHED_PATH: str | None = None
_CACHED_MTIME: float | None = None
_CACHED_ST_MODEL: Any | None = None
_CACHED_ST_NAME: str | None = None


@dataclass(frozen=True)
class CivicSenseAnalysis:
    status: str  # "predicted" | "not_trained" | "empty_text" | "runtime_missing" | "error"
    script: str  # "empty" | "en" | "hi_devanagari" | "hinglish" | "mixed"
    category: str | None
    confidence: float | None
    probabilities: dict[str, float] = field(default_factory=dict)
    matched_cues: list[str] = field(default_factory=list)
    severity_hint: int | None = None
    cue_source: str = "rule_lexicon"
    model_version: str | None = None
    message: str = ""


def _resolve_repo_path(rel_or_abs: str) -> Path:
    p = Path(rel_or_abs)
    return p if p.is_absolute() else (REPO_ROOT / p)


def reset_cache() -> None:
    global _CACHED_BUNDLE, _CACHED_PATH, _CACHED_MTIME
    _CACHED_BUNDLE = None
    _CACHED_PATH = None
    _CACHED_MTIME = None


def detect_script(text: str | None) -> str:
    if not text or not text.strip():
        return "empty"
    has_dev = bool(_DEVANAGARI_RE.search(text))
    has_lat = bool(_LATIN_RE.search(text))
    if has_dev and has_lat:
        return "mixed"
    if has_dev:
        return "hi_devanagari"
    if has_lat:
        tokens = set(re.findall(r"[a-z]+", text.lower()))
        if tokens & _HINGLISH_MARKERS:
            return "hinglish"
        return "en"
    return "en"


def extract_severity_cues(text: str | None) -> tuple[list[str], int | None]:
    if not text or not text.strip():
        return [], None
    lowered = text.lower()
    matched: list[str] = []
    max_sev = 0
    for level, cue_name, phrases in _SEVERITY_CUES:
        if any(phrase in lowered for phrase in phrases):
            matched.append(cue_name)
            if level > max_sev:
                max_sev = level
    return matched, (max_sev if max_sev > 0 else None)


def _load_bundle(path: Path) -> dict[str, Any]:
    global _CACHED_BUNDLE, _CACHED_PATH, _CACHED_MTIME
    mtime = path.stat().st_mtime
    if _CACHED_BUNDLE is not None and str(path) == _CACHED_PATH and mtime == _CACHED_MTIME:
        return _CACHED_BUNDLE
    bundle = joblib.load(path)
    _CACHED_BUNDLE = bundle
    _CACHED_PATH = str(path)
    _CACHED_MTIME = mtime
    return bundle


def _encode_sentence_transformer(model_name: str, texts: list[str]) -> Any:
    global _CACHED_ST_MODEL, _CACHED_ST_NAME
    if _CACHED_ST_MODEL is None or model_name != _CACHED_ST_NAME:
        from sentence_transformers import SentenceTransformer

        _CACHED_ST_MODEL = SentenceTransformer(model_name)
        _CACHED_ST_NAME = model_name
    return _CACHED_ST_MODEL.encode(texts, normalize_embeddings=True)


def analyze_text(text: str | None) -> CivicSenseAnalysis:
    clean = (text or "").strip()
    if not clean:
        return CivicSenseAnalysis(
            status="empty_text",
            script="empty",
            category=None,
            confidence=None,
            matched_cues=[],
            severity_hint=None,
            message="No text note provided.",
        )

    script = detect_script(clean)
    matched_cues, severity_hint = extract_severity_cues(clean)

    settings = get_settings()
    model_path = _resolve_repo_path(settings.civicsense_model_path)
    if not model_path.is_file():
        return CivicSenseAnalysis(
            status="not_trained",
            script=script,
            category=None,
            confidence=None,
            matched_cues=matched_cues,
            severity_hint=severity_hint,
            message=(
                "CivicSense text classifier not trained yet; script and severity cues "
                "extracted transparently from multilingual lexicon."
            ),
        )

    try:
        bundle = _load_bundle(model_path)
        encoder_type = bundle.get("encoder_type", "tfidf")
        clf = bundle["classifier"]
        classes: list[str] = list(bundle.get("classes", clf.classes_))
        version = str(bundle.get("version", "civicsense_v1"))

        if encoder_type == "sentence_transformer":
            try:
                features = _encode_sentence_transformer(bundle["model_name"], [clean])
            except ImportError:
                return CivicSenseAnalysis(
                    status="runtime_missing",
                    script=script,
                    category=None,
                    confidence=None,
                    matched_cues=matched_cues,
                    severity_hint=severity_hint,
                    model_version=version,
                    message=(
                        "CivicSense sentence-transformer model requires sentence-transformers "
                        "installed in the API environment."
                    ),
                )
        else:
            vectorizer = bundle["vectorizer"]
            features = vectorizer.transform([clean])

        probs_arr = clf.predict_proba(features)[0]
        probs = {str(cls): round(float(probs_arr[i]), 4) for i, cls in enumerate(classes)}
        top_cat = max(probs, key=lambda c: probs[c])
        top_conf = probs[top_cat]

        return CivicSenseAnalysis(
            status="predicted",
            script=script,
            category=top_cat,
            confidence=top_conf,
            probabilities=probs,
            matched_cues=matched_cues,
            severity_hint=severity_hint,
            model_version=version,
            message=f"CivicSense classified note as {top_cat} ({top_conf:.0%}).",
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("CivicSense inference failed: %s", exc)
        return CivicSenseAnalysis(
            status="error",
            script=script,
            category=None,
            confidence=None,
            matched_cues=matched_cues,
            severity_hint=severity_hint,
            message="CivicSense classifier failed to run on this note.",
        )


def get_model_status() -> dict[str, Any]:
    """Return honest CivicSense model artifact & held-out evaluation status."""
    settings = get_settings()
    model_path = _resolve_repo_path(settings.civicsense_model_path)
    metrics_path = _resolve_repo_path(settings.civicsense_metrics_path)

    metrics_payload: dict[str, Any] | None = None
    if metrics_path.is_file():
        try:
            metrics_payload = json.loads(metrics_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            metrics_payload = None

    artifact_present = model_path.is_file()
    status = "trained" if artifact_present else "not_trained"

    return {
        "module": "civicsense",
        "name": "CivicSense (Multilingual Complaint NLP)",
        "status": status,
        "version": metrics_payload.get("version") if metrics_payload else None,
        "trained_at": metrics_payload.get("trained_at") if metrics_payload else None,
        "dataset_name": metrics_payload.get("dataset_name") if metrics_payload else None,
        "is_baseline": bool(metrics_payload.get("is_baseline", False))
        if metrics_payload
        else False,
        "artifact_path": str(settings.civicsense_model_path),
        "artifact_present": artifact_present,
        "confidence_threshold": None,
        "metrics": metrics_payload.get("metrics") if metrics_payload else None,
        "model_card_path": "models/civicsense/MODEL_CARD.md",
        "message": (
            "Trained multilingual classifier loaded."
            if artifact_present
            else (
                "Not trained yet. Prepare labelled EN/HI/Hinglish CSV and run "
                "ml/civicsense/train.py."
            )
        ),
    }
