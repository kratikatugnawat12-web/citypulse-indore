"""Image validation, EXIF GPS extraction, and privacy-safe re-encoding."""

from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import UTC, datetime

from PIL import ExifTags, Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.services import privacy

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_DIMENSION = 2048
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
GPS_IFD_TAG = 0x8825
DATETIME_ORIGINAL_TAG = 36867


@dataclass
class ProcessedImage:
    clean_bytes: bytes
    content_type: str
    extension: str
    width: int
    height: int
    exif_lat: float | None
    exif_lon: float | None
    exif_taken_at: datetime | None
    faces_blurred: int = 0
    plates_blurred: int = 0


class InvalidImageError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _to_float(val: object) -> float:
    if isinstance(val, tuple) and len(val) == 2:
        num, den = val
        return float(num) / float(den) if den else 0.0
    return float(val)  # type: ignore[arg-type]


def _dms_to_deg(dms: object, ref: str | None) -> float | None:
    if not isinstance(dms, tuple | list) or len(dms) != 3:
        return None
    try:
        deg = _to_float(dms[0])
        minutes = _to_float(dms[1])
        seconds = _to_float(dms[2])
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    decimal = deg + minutes / 60.0 + seconds / 3600.0
    if ref and ref.upper() in {"S", "W"}:
        decimal = -decimal
    return round(decimal, 6)


def _extract_exif(img: Image.Image) -> tuple[float | None, float | None, datetime | None]:
    lat: float | None = None
    lon: float | None = None
    taken_at: datetime | None = None

    try:
        exif = img.getexif()
    except Exception:  # noqa: BLE001
        return None, None, None

    if not exif:
        return None, None, None

    # Parse DateTimeOriginal (in Exif IFD or root IFD)
    raw_dt = exif.get(DATETIME_ORIGINAL_TAG)
    if raw_dt is None:
        try:
            exif_ifd = exif.get_ifd(0x8769)
            raw_dt = exif_ifd.get(DATETIME_ORIGINAL_TAG) if exif_ifd else None
        except Exception:  # noqa: BLE001
            raw_dt = None
    if isinstance(raw_dt, str):
        try:
            taken_at = datetime.strptime(raw_dt.strip(), "%Y:%m:%d %H:%M:%S").replace(tzinfo=UTC)
        except ValueError:
            taken_at = None

    # Parse GPS IFD
    try:
        gps_raw = exif.get_ifd(GPS_IFD_TAG)
    except Exception:  # noqa: BLE001
        gps_raw = None

    if gps_raw:
        gps = {ExifTags.GPSTAGS.get(k, k): v for k, v in gps_raw.items()}
        lat_val = _dms_to_deg(gps.get("GPSLatitude"), gps.get("GPSLatitudeRef"))
        lon_val = _dms_to_deg(gps.get("GPSLongitude"), gps.get("GPSLongitudeRef"))
        if (
            lat_val is not None
            and lon_val is not None
            and -90 <= lat_val <= 90
            and -180 <= lon_val <= 180
        ):
            lat, lon = lat_val, lon_val

    return lat, lon, taken_at


def process_upload(raw_bytes: bytes, *, apply_privacy_blur: bool | None = None) -> ProcessedImage:
    if not raw_bytes:
        raise InvalidImageError("image_empty", "Uploaded file is empty.")
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise InvalidImageError("image_too_large", "Image exceeds the 10 MB size limit.")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            fmt = (opened.format or "").upper()
            if fmt not in ALLOWED_FORMATS:
                raise InvalidImageError(
                    "image_unsupported",
                    "Only JPEG, PNG and WebP images are supported.",
                )
            exif_lat, exif_lon, exif_taken_at = _extract_exif(opened)
            img = ImageOps.exif_transpose(opened)
            img.load()
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, OSError) as exc:
        raise InvalidImageError("image_invalid", "Could not decode image file.") from exc

    # Resize large phone photos while keeping aspect ratio.
    if max(img.width, img.height) > MAX_DIMENSION:
        img.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)

    should_blur = (
        get_settings().privacy_blur_enabled if apply_privacy_blur is None else apply_privacy_blur
    )
    faces_blurred = 0
    plates_blurred = 0
    if should_blur:
        redacted = privacy.redact_pil_image(img)
        img = redacted.image
        faces_blurred = redacted.faces_blurred
        plates_blurred = redacted.plates_blurred

    out = io.BytesIO()
    if fmt == "PNG":
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA")
        img.save(out, format="PNG", optimize=True)
        content_type, ext = "image/png", "png"
    elif fmt == "WEBP":
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGB")
        img.save(out, format="WEBP", quality=84)
        content_type, ext = "image/webp", "webp"
    else:
        if img.mode != "RGB":
            img = img.convert("RGB")
        # Re-encoding strips raw EXIF metadata (camera serial, owner, etc.) for privacy.
        img.save(out, format="JPEG", quality=85, optimize=True)
        content_type, ext = "image/jpeg", "jpg"

    return ProcessedImage(
        clean_bytes=out.getvalue(),
        content_type=content_type,
        extension=ext,
        width=img.width,
        height=img.height,
        exif_lat=exif_lat,
        exif_lon=exif_lon,
        exif_taken_at=exif_taken_at,
        faces_blurred=faces_blurred,
        plates_blurred=plates_blurred,
    )
