"""Evaluate a saved RiskCast joblib bundle on a held-out 311 CSV dataset."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

import joblib
import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from train import build_panel_dataset, load_311_csv_events, precision_at_top_k_pct


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate RiskCast bundle on held-out 311 CSV.")
    parser.add_argument("--model", type=Path, default=Path("models/riskcast/riskcast_v1.joblib"))
    parser.add_argument("--csv", type=Path, required=True)
    args = parser.parse_args()

    if not args.model.is_file():
        print(f"Model artifact not found: {args.model}", file=sys.stderr)
        return 2
    if not args.csv.is_file():
        print(f"Evaluation CSV not found: {args.csv}", file=sys.stderr)
        return 2

    bundle = joblib.load(args.model)
    events = load_311_csv_events(args.csv)
    if not events:
        print("No valid rows found in evaluation CSV.", file=sys.stderr)
        return 2

    results: dict[str, dict[str, float | int]] = {}
    for key, clf in bundle.get("models", {}).items():
        cat, horizon_str = key.split("_")
        x, y, _ = build_panel_dataset(events, category=cat, horizon_hours=int(horizon_str))
        if len(y) == 0 or len(np.unique(y)) < 2:
            continue
        probs = clf.predict_proba(x)[:, 1]
        results[key] = {
            "eval_samples": int(len(y)),
            "roc_auc": round(float(roc_auc_score(y, probs)), 4),
            "pr_auc": round(float(average_precision_score(y, probs)), 4),
            "brier_score": round(float(brier_score_loss(y, probs)), 4),
            "precision_at_top10pct": round(precision_at_top_k_pct(y, probs, 0.10), 4),
        }

    print(
        json.dumps(
            {
                "model": str(args.model),
                "is_baseline": bundle.get("is_baseline"),
                "targets": results,
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
