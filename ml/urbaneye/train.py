"""UrbanEye transfer-learning training script (PyTorch MobileNetV3 / ResNet18).

Usage:
  python ml/urbaneye/train.py --data-root data/raw --local-dir data/local_indore \
      --out-weights models/urbaneye/urbaneye_v1.pt \
      --out-metrics models/urbaneye/metrics.json

Expected folder layout (at least two classes with >= 10 images each):
  Option A (class folders):
    data/raw/urbaneye/PTH/*.jpg
    data/raw/urbaneye/GAR/*.jpg
    data/raw/urbaneye/WTR/*.jpg
    data/raw/urbaneye/LGT/*.jpg
    data/raw/urbaneye/INF/*.jpg

  Option B (per-dataset folders mapped automatically):
    data/raw/rdd2022/      -> mapped to PTH (road damage / potholes)
    data/raw/taco/         -> mapped to GAR (garbage / litter)
    data/raw/waterlogging/ -> mapped to WTR (flooded / waterlogged roads)
    data/raw/streetlights/ -> mapped to LGT (broken / dark streetlights)
    data/raw/infra/        -> mapped to INF (damaged civic infrastructure)

  Optional local Indore fine-tuning folder (exported via `python -m app.cli export-local-dataset`):
    data/local_indore/{PTH,GAR,WTR,LGT,INF}/*.jpg
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

CLASSES: tuple[str, ...] = ("PTH", "GAR", "WTR", "LGT", "INF")
IMAGE_EXTS: frozenset[str] = frozenset({".jpg", ".jpeg", ".png", ".webp"})
DATASET_DIR_MAP: dict[str, str] = {
    "rdd2022": "PTH",
    "taco": "GAR",
    "waterlogging": "WTR",
    "streetlights": "LGT",
    "infra": "INF",
}

MISSING_DATA_HELP = """
No training images found under the requested directories.

CityPulse does NOT ship or fabricate synthetic training datasets. Download real public
datasets into d:\\project\\data\\raw\\ (or upload them in Google Colab with
notebooks/urbaneye_colab_training.ipynb):

  1. Potholes / Road Damage (PTH) - RDD2022 (India split included, MIT/CC-BY):
     https://github.com/sekilab/RoadDamageDetector
     Place images under: data/raw/rdd2022/  (or data/raw/urbaneye/PTH/)

  2. Garbage / Litter (GAR) - TACO (Trash Annotations in Context, MIT):
     http://tacodataset.org/  |  https://github.com/pedropro/TACO
     Place images under: data/raw/taco/  (or data/raw/urbaneye/GAR/)

  3. Waterlogging / Urban Flooding (WTR) - Public urban flood / road waterlogging images
     (e.g., Kaggle Flood Area Segmentation / Road Waterlogging datasets, verify licence):
     Place images under: data/raw/waterlogging/  (or data/raw/urbaneye/WTR/)

  4. Broken Streetlights (LGT) & Infrastructure Damage (INF):
     Place public images under data/raw/streetlights/ and data/raw/infra/
     (or collect labelled local Indore photos via the Officer -> Local Data Collection tab
     and export with: python -m app.cli export-local-dataset --out data/local_indore).
""".strip()


def discover_samples(
    data_root: Path, local_dir: Path | None
) -> tuple[list[tuple[Path, str]], list[str]]:
    samples: list[tuple[Path, str]] = []
    sources_used: list[str] = []

    def _scan_class_folders(base: Path, tag: str) -> int:
        found = 0
        for cls in CLASSES:
            cls_dir = base / cls
            if not cls_dir.is_dir():
                continue
            for p in cls_dir.rglob("*"):
                if p.is_file() and p.suffix.lower() in IMAGE_EXTS:
                    samples.append((p, cls))
                    found += 1
        if found:
            sources_used.append(f"{tag}:{found}")
        return found

    if data_root.is_dir():
        _scan_class_folders(data_root / "urbaneye", "urbaneye_dir")
        _scan_class_folders(data_root, "data_root_classes")
        for subdir, cls in DATASET_DIR_MAP.items():
            target = data_root / subdir
            if not target.is_dir():
                continue
            count = 0
            for p in target.rglob("*"):
                if p.is_file() and p.suffix.lower() in IMAGE_EXTS:
                    samples.append((p, cls))
                    count += 1
            if count:
                sources_used.append(f"{subdir}:{count}")

    if local_dir and local_dir.is_dir():
        _scan_class_folders(local_dir, "local_indore")

    # Deduplicate by resolved path
    seen: set[Path] = set()
    unique: list[tuple[Path, str]] = []
    for path, cls in samples:
        rp = path.resolve()
        if rp not in seen:
            seen.add(rp)
            unique.append((rp, cls))
    return unique, sources_used


def stratified_split(
    samples: list[tuple[Path, str]],
    val_ratio: float,
    test_ratio: float,
    seed: int,
) -> tuple[list[tuple[Path, str]], list[tuple[Path, str]], list[tuple[Path, str]]]:
    rng = random.Random(seed)  # noqa: S311
    by_class: dict[str, list[tuple[Path, str]]] = {}
    for item in samples:
        by_class.setdefault(item[1], []).append(item)

    train, val, test = [], [], []
    for _cls, items in sorted(by_class.items()):
        rng.shuffle(items)
        n = len(items)
        n_test = max(1, int(round(n * test_ratio))) if n >= 3 else 0
        n_val = max(1, int(round(n * val_ratio))) if n >= 4 else 0
        test.extend(items[:n_test])
        val.extend(items[n_test : n_test + n_val])
        train.extend(items[n_test + n_val :])
    return train, val, test


def main() -> int:
    parser = argparse.ArgumentParser(description="Train UrbanEye civic issue photo classifier.")
    parser.add_argument("--data-root", type=Path, default=Path("data/raw"))
    parser.add_argument("--local-dir", type=Path, default=Path("data/local_indore"))
    parser.add_argument(
        "--arch", choices=["mobilenet_v3_small", "resnet18"], default="mobilenet_v3_small"
    )
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--img-size", type=int, default=224)
    parser.add_argument(
        "--max-per-class",
        type=int,
        default=0,
        help="Optional cap on images per class for faster balanced runs (0 = unlimited).",
    )
    parser.add_argument(
        "--num-workers",
        type=int,
        default=2 if os.name != "nt" else 0,
        help="PyTorch DataLoader worker count.",
    )
    parser.add_argument(
        "--freeze-backbone",
        action="store_true",
        help="Train only the classifier head for much faster runs on CPU or small GPUs.",
    )
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--test-ratio", type=float, default=0.15)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--version", type=str, default="urbaneye_v1")
    parser.add_argument("--out-weights", type=Path, default=Path("models/urbaneye/urbaneye_v1.pt"))
    parser.add_argument("--out-metrics", type=Path, default=Path("models/urbaneye/metrics.json"))
    parser.add_argument(
        "--no-pretrained", action="store_true", help="Disable ImageNet pretraining."
    )
    args = parser.parse_args()

    samples, sources_used = discover_samples(args.data_root, args.local_dir)
    if not samples:
        print(MISSING_DATA_HELP, file=sys.stderr)
        return 2

    if args.max_per_class > 0:
        rng_cap = random.Random(args.seed)  # noqa: S311
        grouped: dict[str, list[tuple[Path, str]]] = {}
        for item in samples:
            grouped.setdefault(item[1], []).append(item)
        capped: list[tuple[Path, str]] = []
        for _c, items in sorted(grouped.items()):
            rng_cap.shuffle(items)
            capped.extend(items[: args.max_per_class])
        samples = capped

    counts = Counter(cls for _, cls in samples)
    present_classes = [c for c in CLASSES if counts[c] > 0]
    if len(present_classes) < 2:
        print(
            f"Found only {len(present_classes)} class(es): {dict(counts)}. "
            "At least 2 distinct classes are required for training.",
            file=sys.stderr,
        )
        return 2

    try:
        import torch
        from PIL import Image
        from sklearn.metrics import classification_report, confusion_matrix
        from torch import nn
        from torch.utils.data import DataLoader, Dataset
        from torchvision import models, transforms
    except ImportError as exc:
        print(
            f"Missing training dependency: {exc}. Install ml/requirements-train.txt "
            "(or run notebooks/urbaneye_colab_training.ipynb on Google Colab GPU).",
            file=sys.stderr,
        )
        return 1

    torch.manual_seed(args.seed)
    random.seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Device: {device} | Samples: {len(samples)} | Counts: {dict(counts)}")

    train_items, val_items, test_items = stratified_split(
        samples, args.val_ratio, args.test_ratio, args.seed
    )
    if not test_items:
        print(
            "Dataset too small to form a held-out test split (need >= 3 images per class).",
            file=sys.stderr,
        )
        return 2

    class_to_idx = {c: i for i, c in enumerate(present_classes)}

    train_tf = transforms.Compose(
        [
            transforms.RandomResizedCrop(args.img_size, scale=(0.75, 1.0)),
            transforms.RandomHorizontalFlip(),
            transforms.ColorJitter(brightness=0.15, contrast=0.15, saturation=0.15),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )
    eval_tf = transforms.Compose(
        [
            transforms.Resize((args.img_size, args.img_size)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )

    class CivicImageDataset(Dataset):
        def __init__(self, items: list[tuple[Path, str]], tf) -> None:  # noqa: ANN001
            self.items = items
            self.tf = tf

        def __len__(self) -> int:
            return len(self.items)

        def __getitem__(self, idx: int):  # noqa: ANN204
            path, cls = self.items[idx]
            with Image.open(path) as img:
                rgb = img.convert("RGB")
                tensor = self.tf(rgb)
            return tensor, class_to_idx[cls]

    pin_mem = device.type == "cuda"
    train_loader = DataLoader(
        CivicImageDataset(train_items, train_tf),
        batch_size=args.batch_size,
        shuffle=True,
        num_workers=args.num_workers,
        pin_memory=pin_mem,
    )
    val_loader = (
        DataLoader(
            CivicImageDataset(val_items, eval_tf),
            batch_size=args.batch_size,
            shuffle=False,
            num_workers=args.num_workers,
            pin_memory=pin_mem,
        )
        if val_items
        else None
    )
    test_loader = DataLoader(
        CivicImageDataset(test_items, eval_tf),
        batch_size=args.batch_size,
        shuffle=False,
        num_workers=args.num_workers,
        pin_memory=pin_mem,
    )

    if args.arch == "resnet18":
        weights = None if args.no_pretrained else models.ResNet18_Weights.DEFAULT
        net = models.resnet18(weights=weights)
        if args.freeze_backbone:
            for p in net.parameters():
                p.requires_grad = False
        net.fc = nn.Linear(net.fc.in_features, len(present_classes))
    else:
        weights = None if args.no_pretrained else models.MobileNet_V3_Small_Weights.DEFAULT
        net = models.mobilenet_v3_small(weights=weights)
        if args.freeze_backbone:
            for p in net.parameters():
                p.requires_grad = False
        net.classifier[-1] = nn.Linear(net.classifier[-1].in_features, len(present_classes))

    net.to(device)
    criterion = nn.CrossEntropyLoss()
    trainable_params = [p for p in net.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(trainable_params, lr=args.lr, weight_decay=1e-4)
    use_amp = device.type == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    best_state = None
    best_val_acc = -1.0

    for epoch in range(1, args.epochs + 1):
        net.train()
        running_loss = 0.0
        for x, y in train_loader:
            x, y = x.to(device, non_blocking=pin_mem), y.to(device, non_blocking=pin_mem)
            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", enabled=use_amp):
                logits = net(x)
                loss = criterion(logits, y)
            scaler.scale(loss).backward()
            scaler.step(optimizer)
            scaler.update()
            running_loss += float(loss.item()) * x.size(0)
        train_loss = running_loss / max(1, len(train_items))

        if val_loader is not None:
            net.eval()
            correct = 0
            total = 0
            with torch.no_grad():
                for x, y in val_loader:
                    preds = net(x.to(device)).argmax(dim=1).cpu()
                    correct += int((preds == y).sum().item())
                    total += int(y.size(0))
            val_acc = correct / max(1, total)
            print(
                f"Epoch {epoch}/{args.epochs} - train_loss={train_loss:.4f} val_acc={val_acc:.4f}"
            )
            if val_acc >= best_val_acc:
                best_val_acc = val_acc
                best_state = {k: v.detach().cpu() for k, v in net.state_dict().items()}
        else:
            print(f"Epoch {epoch}/{args.epochs} - train_loss={train_loss:.4f}")
            best_state = {k: v.detach().cpu() for k, v in net.state_dict().items()}

    assert best_state is not None
    net.load_state_dict(best_state)
    net.eval()

    y_true: list[int] = []
    y_pred: list[int] = []
    with torch.no_grad():
        for x, y in test_loader:
            preds = net(x.to(device)).argmax(dim=1).cpu().tolist()
            y_pred.extend(preds)
            y_true.extend(y.tolist())

    report = classification_report(
        y_true,
        y_pred,
        labels=list(range(len(present_classes))),
        target_names=present_classes,
        output_dict=True,
        zero_division=0,
    )
    cm = confusion_matrix(y_true, y_pred, labels=list(range(len(present_classes)))).tolist()

    per_class = {
        cls: {
            "precision": round(float(report[cls]["precision"]), 4),
            "recall": round(float(report[cls]["recall"]), 4),
            "f1": round(float(report[cls]["f1-score"]), 4),
            "support": int(report[cls]["support"]),
        }
        for cls in present_classes
    }
    macro_f1 = round(float(report["macro avg"]["f1-score"]), 4)
    accuracy = round(float(report["accuracy"]), 4)

    args.out_weights.parent.mkdir(parents=True, exist_ok=True)
    args.out_metrics.parent.mkdir(parents=True, exist_ok=True)

    torch.save(
        {
            "version": args.version,
            "arch": args.arch,
            "img_size": args.img_size,
            "classes": present_classes,
            "state_dict": best_state,
            "trained_at": datetime.now(UTC).isoformat(),
        },
        args.out_weights,
    )

    has_local = any(s.startswith("local_indore:") for s in sources_used)
    metrics_doc = {
        "module": "urbaneye",
        "version": args.version,
        "arch": args.arch,
        "trained_at": datetime.now(UTC).isoformat(),
        "is_baseline": not has_local,
        "dataset_name": ", ".join(sources_used),
        "splits": {
            "train": len(train_items),
            "val": len(val_items),
            "test_held_out": len(test_items),
        },
        "metrics": {
            "accuracy": accuracy,
            "macro_f1": macro_f1,
            "eval_samples": len(test_items),
            "per_class": per_class,
            "confusion_matrix": {"labels": present_classes, "matrix": cm},
        },
    }
    args.out_metrics.write_text(json.dumps(metrics_doc, indent=2), encoding="utf-8")

    print(f"Saved weights -> {args.out_weights}")
    print(f"Saved held-out metrics -> {args.out_metrics}")
    print(f"Held-out accuracy={accuracy:.4f} macro_f1={macro_f1:.4f} (n={len(test_items)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
