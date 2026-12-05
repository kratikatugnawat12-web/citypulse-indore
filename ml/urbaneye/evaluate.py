"""Evaluate a trained UrbanEye PyTorch checkpoint on a held-out image directory.

Usage:
  python ml/urbaneye/evaluate.py --weights models/urbaneye/urbaneye_v1.pt \
      --eval-dir data/eval_urbaneye
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

IMAGE_EXTS: frozenset[str] = frozenset({".jpg", ".jpeg", ".png", ".webp"})


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate UrbanEye weights on held-out folder.")
    parser.add_argument("--weights", type=Path, default=Path("models/urbaneye/urbaneye_v1.pt"))
    parser.add_argument("--eval-dir", type=Path, required=True)
    parser.add_argument("--out-json", type=Path, default=None)
    args = parser.parse_args()

    if not args.weights.is_file():
        print(f"Weights file not found: {args.weights}", file=sys.stderr)
        return 2
    if not args.eval_dir.is_dir():
        print(f"Evaluation directory not found: {args.eval_dir}", file=sys.stderr)
        return 2

    try:
        import torch
        from PIL import Image
        from sklearn.metrics import classification_report, confusion_matrix
        from torchvision import models, transforms
    except ImportError as exc:
        print(
            f"Missing evaluation dependency: {exc}. Install ml/requirements-train.txt.",
            file=sys.stderr,
        )
        return 1

    ckpt = torch.load(args.weights, map_location="cpu", weights_only=False)
    classes: list[str] = list(ckpt["classes"])
    arch = str(ckpt.get("arch", "mobilenet_v3_small"))
    img_size = int(ckpt.get("img_size", 224))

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

    samples: list[tuple[Path, int]] = []
    for idx, cls in enumerate(classes):
        cls_dir = args.eval_dir / cls
        if not cls_dir.is_dir():
            continue
        for p in cls_dir.rglob("*"):
            if p.is_file() and p.suffix.lower() in IMAGE_EXTS:
                samples.append((p, idx))

    if not samples:
        print(
            f"No evaluation images found under {args.eval_dir} matching classes {classes}.",
            file=sys.stderr,
        )
        return 2

    y_true: list[int] = []
    y_pred: list[int] = []
    with torch.no_grad():
        for path, label_idx in samples:
            with Image.open(path) as img:
                tensor = preprocess(img.convert("RGB")).unsqueeze(0)
            pred_idx = int(net(tensor).argmax(dim=1).item())
            y_true.append(label_idx)
            y_pred.append(pred_idx)

    report = classification_report(
        y_true,
        y_pred,
        labels=list(range(len(classes))),
        target_names=classes,
        output_dict=True,
        zero_division=0,
    )
    cm = confusion_matrix(y_true, y_pred, labels=list(range(len(classes)))).tolist()
    result = {
        "weights": str(args.weights),
        "eval_dir": str(args.eval_dir),
        "eval_samples": len(samples),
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
        "confusion_matrix": {"labels": classes, "matrix": cm},
    }
    print(json.dumps(result, indent=2))
    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps(result, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
