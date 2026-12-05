"""On-upload privacy redaction: OpenCV face and vehicle number-plate Gaussian blurring.

Runs BEFORE any image bytes are persisted to MinIO object storage.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RedactionResult:
    image: Image.Image
    faces_blurred: int
    plates_blurred: int


@lru_cache(maxsize=4)
def _load_cascade(filename: str) -> cv2.CascadeClassifier | None:
    cascade_dir = Path(cv2.data.haarcascades)
    path = cascade_dir / filename
    if not path.is_file():
        logger.warning("OpenCV Haar cascade missing: %s", path)
        return None
    clf = cv2.CascadeClassifier(str(path))
    if clf.empty():
        logger.warning("OpenCV Haar cascade failed to load: %s", path)
        return None
    return clf


def _blur_region(bgr: np.ndarray, x: int, y: int, w: int, h: int, pad_ratio: float = 0.08) -> None:
    img_h, img_w = bgr.shape[:2]
    pad_x = int(w * pad_ratio)
    pad_y = int(h * pad_ratio)
    x1 = max(0, x - pad_x)
    y1 = max(0, y - pad_y)
    x2 = min(img_w, x + w + pad_x)
    y2 = min(img_h, y + h + pad_y)
    if x2 <= x1 or y2 <= y1:
        return
    roi = bgr[y1:y2, x1:x2]
    k = max(31, int(min(roi.shape[0], roi.shape[1]) * 0.45) | 1)
    if k % 2 == 0:
        k += 1
    bgr[y1:y2, x1:x2] = cv2.GaussianBlur(roi, (k, k), sigmaX=0)


def _detect_plate_contours(
    gray: np.ndarray, existing: list[tuple[int, int, int, int]]
) -> list[tuple[int, int, int, int]]:
    """Conservative high-contrast rectangular plate heuristic for Indian number plates."""
    img_h, img_w = gray.shape[:2]
    img_area = float(img_h * img_w)
    if img_area <= 0:
        return []

    filtered = cv2.bilateralFilter(gray, 7, 50, 50)
    edges = cv2.Canny(filtered, 60, 180)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 3))
    closed = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel)

    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    hits: list[tuple[int, int, int, int]] = []
    for cnt in contours:
        x, y, w, h = cv2.boundingRect(cnt)
        if h < 14 or w < 42:
            continue
        aspect = w / float(h)
        area_ratio = (w * h) / img_area
        if not (2.4 <= aspect <= 5.2 and 0.002 <= area_ratio <= 0.08):
            continue
        # Require rectangular fill and high internal character edge density.
        peri = cv2.arcLength(cnt, True)
        approx = cv2.approxPolyDP(cnt, 0.04 * peri, True)
        if not (4 <= len(approx) <= 6):
            continue
        roi_edges = edges[y : y + h, x : x + w]
        edge_density = float(np.count_nonzero(roi_edges)) / float(w * h)
        if edge_density < 0.14:
            continue
        # Skip boxes heavily overlapping an already-detected plate.
        duplicate = False
        for ex, ey, ew, eh in existing + hits:
            ix1, iy1 = max(x, ex), max(y, ey)
            ix2, iy2 = min(x + w, ex + ew), min(y + h, ey + eh)
            if ix2 > ix1 and iy2 > iy1:
                inter = (ix2 - ix1) * (iy2 - iy1)
                if inter / float(min(w * h, ew * eh)) > 0.4:
                    duplicate = True
                    break
        if not duplicate:
            hits.append((x, y, w, h))
    return hits


def redact_pil_image(img: Image.Image) -> RedactionResult:
    """Detect and Gaussian-blur faces and vehicle licence plates on a PIL image."""
    has_alpha = img.mode == "RGBA"
    alpha_channel = img.getchannel("A") if has_alpha else None
    rgb = img.convert("RGB")
    arr_rgb = np.array(rgb)
    bgr = cv2.cvtColor(arr_rgb, cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    gray_eq = cv2.equalizeHist(gray)

    faces_blurred = 0
    face_cascade = _load_cascade("haarcascade_frontalface_default.xml")
    if face_cascade is not None:
        faces = face_cascade.detectMultiScale(
            gray_eq,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(24, 24),
        )
        for x, y, w, h in faces:
            _blur_region(bgr, int(x), int(y), int(w), int(h), pad_ratio=0.12)
            faces_blurred += 1

    plate_boxes: list[tuple[int, int, int, int]] = []
    plate_cascade = _load_cascade("haarcascade_russian_plate_number.xml")
    if plate_cascade is not None:
        plates = plate_cascade.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=4,
            minSize=(40, 14),
        )
        for x, y, w, h in plates:
            plate_boxes.append((int(x), int(y), int(w), int(h)))

    plate_boxes.extend(_detect_plate_contours(gray, plate_boxes))
    for x, y, w, h in plate_boxes:
        _blur_region(bgr, x, y, w, h, pad_ratio=0.10)

    out_rgb = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), mode="RGB")
    if has_alpha and alpha_channel is not None:
        out_img = out_rgb.convert("RGBA")
        out_img.putalpha(alpha_channel)
    else:
        out_img = out_rgb

    return RedactionResult(
        image=out_img,
        faces_blurred=faces_blurred,
        plates_blurred=len(plate_boxes),
    )
