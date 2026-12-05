"""Evaluate a saved CivicSense joblib classifier on a held-out labelled CSV."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

import joblib
from sklearn.metrics import classification_report
from train import detect_script, load_csv_dataset


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate CivicSense classifier on held-out CSV.")
    parser.add_argument("--model", type=Path, default=Path("models/civicsense/classifier.joblib"))
    parser.add_argument("--csv", type=Path, required=True)
    args = parser.parse_args()

    if not args.model.is_file():
        print(f"Model artifact not found: {args.model}", file=sys.stderr)
        return 2
    if not args.csv.is_file():
        print(f"Evaluation CSV not found: {args.csv}", file=sys.stderr)
        return 2

    bundle = joblib.load(args.model)
    texts, labels = load_csv_dataset(args.csv)
    if not texts:
        print("No valid rows found in evaluation CSV.", file=sys.stderr)
        return 2

    if bundle.get("encoder_type") == "sentence_transformer":
        from sentence_transformers import SentenceTransformer

        st = SentenceTransformer(bundle["model_name"])
        features = st.encode(texts, normalize_embeddings=True)
    else:
        features = bundle["vectorizer"].transform(texts)

    clf = bundle["classifier"]
    preds = list(clf.predict(features))
    classes = sorted(set(labels) | set(preds))
    report = classification_report(labels, preds, labels=classes, output_dict=True, zero_division=0)

    scripts = [detect_script(t) for t in texts]
    by_script = {}
    for sc in sorted(set(scripts)):
        idxs = [i for i, s in enumerate(scripts) if s == sc]
        correct = sum(1 for i in idxs if labels[i] == preds[i])
        by_script[sc] = {"samples": len(idxs), "accuracy": round(correct / max(1, len(idxs)), 4)}

    out = {
        "model": str(args.model),
        "eval_samples": len(texts),
        "accuracy": round(float(report["accuracy"]), 4),
        "macro_f1": round(float(report["macro avg"]["f1-score"]), 4),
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
    }
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
