"""CivicSense multilingual complaint classifier training script (EN / Hindi / Hinglish).

Supports two encoders:
  - sentence_transformer (default when installed): paraphrase-multilingual-MiniLM-L12-v2
  - tfidf: character + word n-gram TF-IDF (runs on CPU without PyTorch)

Usage:
  python ml/civicsense/train.py --csv data/raw/civicsense_complaints.csv \
      --encoder sentence_transformer \
      --out-model models/civicsense/classifier.joblib \
      --out-metrics models/civicsense/metrics.json

Expected CSV columns:
  text,label
where label is one of: PTH, GAR, WTR, LGT, INF.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report
from sklearn.model_selection import train_test_split
from sklearn.pipeline import FeatureUnion

VALID_LABELS: frozenset[str] = frozenset({"PTH", "GAR", "WTR", "LGT", "INF"})
_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_LATIN_RE = re.compile(r"[A-Za-z]")
_HINGLISH_MARKERS = {
    "paani",
    "pani",
    "gaddha",
    "gadda",
    "kachra",
    "sadak",
    "batti",
    "nala",
    "nullah",
    "toota",
    "band",
    "nahi",
    "bahut",
    "hai",
    "hain",
    "gaya",
    "andhera",
}


def detect_script(text: str) -> str:
    has_dev = bool(_DEVANAGARI_RE.search(text))
    has_lat = bool(_LATIN_RE.search(text))
    if has_dev and has_lat:
        return "mixed"
    if has_dev:
        return "hi_devanagari"
    tokens = set(re.findall(r"[a-z]+", text.lower()))
    if tokens & _HINGLISH_MARKERS:
        return "hinglish"
    return "en"


def load_csv_dataset(csv_path: Path) -> tuple[list[str], list[str]]:
    texts: list[str] = []
    labels: list[str] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        if (
            not reader.fieldnames
            or "text" not in reader.fieldnames
            or "label" not in reader.fieldnames
        ):
            raise ValueError("CSV must contain 'text' and 'label' header columns.")
        for row in reader:
            txt = (row.get("text") or "").strip()
            lbl = (row.get("label") or "").strip().upper()
            if txt and lbl in VALID_LABELS:
                texts.append(txt)
                labels.append(lbl)
    return texts, labels


def train_and_evaluate(
    csv_path: Path,
    out_model: Path,
    out_metrics: Path,
    *,
    encoder: str = "sentence_transformer",
    st_model_name: str = "paraphrase-multilingual-MiniLM-L12-v2",
    test_size: float = 0.25,
    seed: int = 42,
    version: str = "civicsense_v1",
    dataset_name: str | None = None,
) -> dict[str, Any]:
    texts, labels = load_csv_dataset(csv_path)
    counts = Counter(labels)
    if len(counts) < 2 or min(counts.values()) < 2:
        raise ValueError(
            "Need at least 2 classes with >= 2 rows each for a stratified held-out split; "
            f"got {dict(counts)}."
        )

    x_train, x_test, y_train, y_test = train_test_split(
        texts,
        labels,
        test_size=test_size,
        random_state=seed,
        stratify=labels,
    )

    vectorizer: Any = None
    actual_encoder = encoder
    if encoder == "sentence_transformer":
        from sentence_transformers import SentenceTransformer

        st = SentenceTransformer(st_model_name)
        x_train_feat = st.encode(x_train, normalize_embeddings=True)
        x_test_feat = st.encode(x_test, normalize_embeddings=True)
    else:
        vectorizer = FeatureUnion(
            [
                ("word", TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True)),
                (
                    "char",
                    TfidfVectorizer(
                        analyzer="char_wb", ngram_range=(3, 5), min_df=1, sublinear_tf=True
                    ),
                ),
            ]
        )
        x_train_feat = vectorizer.fit_transform(x_train)
        x_test_feat = vectorizer.transform(x_test)

    clf = LogisticRegression(max_iter=1000, class_weight="balanced", random_state=seed)
    clf.fit(x_train_feat, y_train)
    y_pred = list(clf.predict(x_test_feat))

    classes = sorted(counts.keys())
    report = classification_report(
        y_test,
        y_pred,
        labels=classes,
        output_dict=True,
        zero_division=0,
    )

    # Breakdown by script on held-out split
    by_script: dict[str, dict[str, Any]] = {}
    scripts = [detect_script(t) for t in x_test]
    for sc in sorted(set(scripts)):
        idxs = [i for i, s in enumerate(scripts) if s == sc]
        sc_true = [y_test[i] for i in idxs]
        sc_pred = [y_pred[i] for i in idxs]
        sc_correct = sum(1 for a, b in zip(sc_true, sc_pred, strict=True) if a == b)
        by_script[sc] = {
            "samples": len(idxs),
            "accuracy": round(sc_correct / max(1, len(idxs)), 4),
        }

    bundle: dict[str, Any] = {
        "version": version,
        "encoder_type": actual_encoder,
        "model_name": st_model_name
        if actual_encoder == "sentence_transformer"
        else "tfidf_word_char",
        "vectorizer": vectorizer,
        "classifier": clf,
        "classes": list(clf.classes_),
        "trained_at": datetime.now(UTC).isoformat(),
    }

    out_model.parent.mkdir(parents=True, exist_ok=True)
    out_metrics.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, out_model)

    metrics_doc = {
        "module": "civicsense",
        "version": version,
        "encoder": actual_encoder,
        "trained_at": bundle["trained_at"],
        "is_baseline": False,
        "dataset_name": dataset_name or csv_path.name,
        "splits": {"train": len(x_train), "test_held_out": len(x_test)},
        "metrics": {
            "accuracy": round(float(report["accuracy"]), 4),
            "macro_f1": round(float(report["macro avg"]["f1-score"]), 4),
            "eval_samples": len(x_test),
            "per_class": {
                cls: {
                    "precision": round(float(report[cls]["precision"]), 4),
                    "recall": round(float(report[cls]["recall"]), 4),
                    "f1": round(float(report[cls]["f1-score"]), 4),
                    "support": int(report[cls]["support"]),
                }
                for cls in classes
            },
            "by_script": by_script,
        },
    }
    out_metrics.write_text(json.dumps(metrics_doc, indent=2), encoding="utf-8")
    return metrics_doc


def main() -> int:
    parser = argparse.ArgumentParser(description="Train CivicSense multilingual text classifier.")
    parser.add_argument("--csv", type=Path, default=Path("data/raw/civicsense_complaints.csv"))
    parser.add_argument(
        "--encoder", choices=["sentence_transformer", "tfidf"], default="sentence_transformer"
    )
    parser.add_argument("--st-model", type=str, default="paraphrase-multilingual-MiniLM-L12-v2")
    parser.add_argument("--test-size", type=float, default=0.25)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--version", type=str, default="civicsense_v1")
    parser.add_argument(
        "--out-model", type=Path, default=Path("models/civicsense/classifier.joblib")
    )
    parser.add_argument("--out-metrics", type=Path, default=Path("models/civicsense/metrics.json"))
    args = parser.parse_args()

    if not args.csv.is_file():
        print(
            f"Labelled complaint CSV not found at: {args.csv}\n"
            "Prepare a UTF-8 CSV with columns `text,label` (labels: PTH, GAR, WTR, LGT, INF) "
            "containing real labelled English, Hindi (Devanagari) and Hinglish civic complaints, "
            "then re-run this command.",
            file=sys.stderr,
        )
        return 2

    try:
        doc = train_and_evaluate(
            args.csv,
            args.out_model,
            args.out_metrics,
            encoder=args.encoder,
            st_model_name=args.st_model,
            test_size=args.test_size,
            seed=args.seed,
            version=args.version,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"Training failed: {exc}", file=sys.stderr)
        return 1

    print(json.dumps(doc, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
