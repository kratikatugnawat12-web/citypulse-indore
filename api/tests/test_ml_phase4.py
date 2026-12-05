"""Phase 4 tests: privacy blur, UrbanEye, CivicSense EN/HI/Hinglish, moderation & local data."""

from __future__ import annotations

import csv
import io
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import REPO_ROOT, get_settings
from app.models import Role, User
from app.services import civicsense, exif, privacy, urbaneye
from tests.conftest import CsrfClient, extract_token_from_mail


def _make_jpeg_bytes(
    color: tuple[int, int, int] = (40, 90, 120), size: tuple[int, int] = (320, 240)
) -> bytes:
    img = Image.new("RGB", size, color=color)
    draw = ImageDraw.Draw(img)
    draw.rectangle((40, 40, 260, 190), outline=(220, 180, 90), width=4)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def _make_plate_like_image() -> Image.Image:
    """Create a synthetic image containing a high-contrast rectangular plate-like strip."""
    img = Image.new("RGB", (400, 260), color=(90, 95, 100))
    draw = ImageDraw.Draw(img)
    # White rectangular plate (aspect ~3.6) with crisp dark strokes inside
    draw.rectangle((110, 120, 290, 170), fill=(245, 245, 245), outline=(15, 15, 15), width=3)
    for x in range(122, 278, 14):
        draw.rectangle((x, 130, x + 7, 160), fill=(10, 10, 10))
    return img


def _signup_and_login(
    client: CsrfClient,
    db: Session,
    *,
    email: str,
    name: str,
    role: Role = Role.citizen,
) -> None:
    from app.services import mailer

    r = client.post(
        "/api/auth/signup",
        json={"email": email, "password": "StrongPassword!23", "full_name": name},
    )
    assert r.status_code == 202, r.text
    token = extract_token_from_mail(mailer.TEST_OUTBOX[-1].text)
    r = client.post("/api/auth/verify-email", json={"token": token})
    assert r.status_code == 200, r.text
    if role != Role.citizen:
        user = db.scalar(select(User).where(User.email == email))
        assert user is not None
        user.role = role
        db.commit()
    r = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword!23"})
    assert r.status_code == 200, r.text


def test_privacy_blur_redacts_plate_like_rectangle_and_preserves_valid_image() -> None:
    img = _make_plate_like_image()
    res = privacy.redact_pil_image(img)
    assert res.image.size == img.size
    assert res.faces_blurred >= 0
    assert res.plates_blurred >= 1

    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    proc = exif.process_upload(buf.getvalue())
    assert proc.width == 400
    assert proc.height == 260
    assert proc.plates_blurred >= 1
    # Verify output bytes decode cleanly as JPEG
    with Image.open(io.BytesIO(proc.clean_bytes)) as decoded:
        assert decoded.format == "JPEG"


def test_civicsense_multilingual_english_hindi_hinglish_mixed_and_empty() -> None:
    civicsense.reset_cache()

    en = civicsense.analyze_text("Deep pothole near hospital blocking ambulance traffic")
    assert en.status == "not_trained"
    assert en.script == "en"
    assert en.category is None
    assert "critical_facility_access" in en.matched_cues
    assert "structural_damage" in en.matched_cues
    assert en.severity_hint == 5

    hi = civicsense.analyze_text("अस्पताल के पास घुटने तक जलभराव है तुरंत मदद करें")
    assert hi.status == "not_trained"
    assert hi.script == "hi_devanagari"
    assert "deep_waterlogging" in hi.matched_cues
    assert "critical_facility_access" in hi.matched_cues
    assert hi.severity_hint == 5

    hinglish = civicsense.analyze_text(
        "Yahan sadak pe ghutne tak paani bhara hai aur bahut badboo aa rahi hai"
    )
    assert hinglish.status == "not_trained"
    assert hinglish.script == "hinglish"
    assert "deep_waterlogging" in hinglish.matched_cues
    assert "road_blocked_or_overflow" in hinglish.matched_cues
    assert "sanitation_or_odor" in hinglish.matched_cues
    assert hinglish.severity_hint == 5

    mixed = civicsense.analyze_text("MG Road पर खुला तार और करंट का खतरा है")
    assert mixed.script == "mixed"
    assert "electrical_hazard" in mixed.matched_cues
    assert mixed.severity_hint == 5

    empty = civicsense.analyze_text("   ")
    assert empty.status == "empty_text"
    assert empty.script == "empty"
    assert empty.matched_cues == []
    assert empty.severity_hint is None


def test_civicsense_train_eval_and_live_inference_roundtrip(tmp_path: Path, monkeypatch) -> None:
    sys.path.insert(0, str(REPO_ROOT / "ml" / "civicsense"))
    import train as cs_train  # type: ignore[import-not-found]

    csv_path = tmp_path / "complaints.csv"
    rows = [
        ("Deep pothole on AB Road causing accidents", "PTH"),
        ("सड़क पर बड़ा गड्ढा है", "PTH"),
        ("Sadak par bahut bada gaddha ho gaya hai", "PTH"),
        ("Broken asphalt crater near Vijay Nagar square", "PTH"),
        ("Garbage pile rotting near market gate", "GAR"),
        ("बाजार के बाहर कचरा का ढेर और बदबू", "GAR"),
        ("Yahan roz kachra jama hota hai aur badboo aati hai", "GAR"),
        ("Overflowing trash bin and litter on footpath", "GAR"),
        ("Knee deep waterlogging near Rajwada after rain", "WTR"),
        ("बारिश के बाद सड़क पर घुटने तक जलभराव", "WTR"),
        ("Nullah overflow ho gaya sadak par paani bhara hai", "WTR"),
        ("Flooded underpass blocking buses and cars", "WTR"),
        ("Streetlight pole dark for five nights", "LGT"),
        ("गली की स्ट्रीट लाइट बंद है अंधेरा रहता है", "LGT"),
        ("Mohalle me batti band hai raat me andhera hai", "LGT"),
        ("Unlit lamp post on main ring road", "LGT"),
    ]
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["text", "label"])
        writer.writerows(rows)

    out_model = tmp_path / "classifier.joblib"
    out_metrics = tmp_path / "metrics.json"
    doc = cs_train.train_and_evaluate(
        csv_path,
        out_model,
        out_metrics,
        encoder="tfidf",
        test_size=0.25,
        seed=42,
        version="civicsense_test_v1",
    )
    assert out_model.is_file()
    assert out_metrics.is_file()
    assert doc["metrics"]["eval_samples"] == 4
    assert "per_class" in doc["metrics"]
    assert "by_script" in doc["metrics"]

    settings = get_settings()
    monkeypatch.setattr(settings, "civicsense_model_path", str(out_model))
    monkeypatch.setattr(settings, "civicsense_metrics_path", str(out_metrics))
    civicsense.reset_cache()
    try:
        pred_en = civicsense.analyze_text("Knee deep waterlogging flooded the road")
        assert pred_en.status == "predicted"
        assert pred_en.category == "WTR"
        assert pred_en.confidence is not None and 0.0 < pred_en.confidence <= 1.0

        pred_hi = civicsense.analyze_text("गली में कचरा और बदबू फैली है")
        assert pred_hi.status == "predicted"
        assert pred_hi.script == "hi_devanagari"

        pred_hl = civicsense.analyze_text("Sadak par bada gaddha ho gaya hai")
        assert pred_hl.status == "predicted"
        assert pred_hl.script == "hinglish"

        info = civicsense.get_model_status()
        assert info["status"] == "trained"
        assert info["version"] == "civicsense_test_v1"
    finally:
        civicsense.reset_cache()


def test_urbaneye_untrained_and_threshold_moderation_routing(
    client: CsrfClient, db_session: Session, monkeypatch
) -> None:
    _signup_and_login(
        client, db_session, email="citizen.ml@indore.example.com", name="Asha Citizen"
    )

    # 1. Draft preview returns honest not_trained status
    jpeg = _make_jpeg_bytes()
    r = client.post(
        "/api/ml/analyze",
        data={"text": "Yahan paani bhara hai near hospital"},
        files={"photo": ("street.jpg", jpeg, "image/jpeg")},
    )
    assert r.status_code == 200, r.text
    preview = r.json()
    assert preview["urbaneye"]["status"] == "not_trained"
    assert preview["urbaneye"]["category"] is None
    assert preview["urbaneye"]["route_to_moderator"] is True
    assert preview["civicsense"]["script"] == "hinglish"
    assert "critical_facility_access" in preview["civicsense"]["matched_cues"]

    # 2. Submitting report while untrained routes to pending_review
    r = client.post(
        "/api/incidents",
        data={
            "category": "WTR",
            "lat": "22.7196",
            "lon": "75.8577",
            "location_source": "pin",
            "description": "Paani bhara hai",
        },
        files={"photos": ("wtr.jpg", jpeg, "image/jpeg")},
    )
    assert r.status_code == 201, r.text
    inc_untrained = r.json()["incident"]
    assert inc_untrained["moderation_status"] == "pending_review"
    assert inc_untrained["ai_model_status"] == "not_trained"
    assert inc_untrained["ai_suggested_category"] is None

    # 3. High-confidence UrbanEye prediction auto-approves
    monkeypatch.setattr(
        urbaneye,
        "predict_image_bytes",
        lambda _b: urbaneye.UrbanEyePrediction(
            status="predicted",
            category="PTH",
            confidence=0.91,
            probabilities={"PTH": 0.91, "WTR": 0.09},
            route_to_moderator=False,
            threshold=0.70,
            model_version="urbaneye_mock_v1",
            message="UrbanEye detected PTH (91%).",
        ),
    )
    r = client.post(
        "/api/incidents",
        data={
            "category": "PTH",
            "lat": "22.7310",
            "lon": "75.8710",
            "location_source": "pin",
            "description": "Deep crater on road",
        },
        files={"photos": ("pth.jpg", jpeg, "image/jpeg")},
    )
    assert r.status_code == 201, r.text
    inc_high = r.json()["incident"]
    assert inc_high["moderation_status"] == "approved"
    assert inc_high["ai_suggested_category"] == "PTH"
    assert inc_high["ai_confidence"] == 0.91

    # 4. Low-confidence UrbanEye prediction routes to moderator queue
    monkeypatch.setattr(
        urbaneye,
        "predict_image_bytes",
        lambda _b: urbaneye.UrbanEyePrediction(
            status="predicted",
            category="GAR",
            confidence=0.52,
            probabilities={"GAR": 0.52, "INF": 0.48},
            route_to_moderator=True,
            threshold=0.70,
            model_version="urbaneye_mock_v1",
            message="Below threshold.",
        ),
    )
    r = client.post(
        "/api/incidents",
        data={
            "category": "GAR",
            "lat": "22.7420",
            "lon": "75.8820",
            "location_source": "pin",
            "description": "Unclear street debris",
        },
        files={"photos": ("gar.jpg", jpeg, "image/jpeg")},
    )
    assert r.status_code == 201, r.text
    inc_low = r.json()["incident"]
    assert inc_low["moderation_status"] == "pending_review"
    assert inc_low["ai_suggested_category"] == "GAR"
    assert inc_low["ai_confidence"] == 0.52


def test_moderation_officer_correction_bulk_local_upload_and_rbac(
    client: CsrfClient, db_session: Session
) -> None:
    jpeg = _make_jpeg_bytes()

    # Citizen creates two pending incidents
    _signup_and_login(client, db_session, email="cit.mod@indore.example.com", name="Citizen One")
    r1 = client.post(
        "/api/incidents",
        data={
            "category": "PTH",
            "lat": "22.7196",
            "lon": "75.8577",
            "location_source": "pin",
            "description": "Pending approve report",
        },
        files={"photos": ("p1.jpg", jpeg, "image/jpeg")},
    )
    assert r1.status_code == 201
    inc1_id = r1.json()["incident"]["id"]

    r2 = client.post(
        "/api/incidents",
        data={
            "category": "GAR",
            "lat": "22.7250",
            "lon": "75.8620",
            "location_source": "pin",
            "description": "Pending reject report",
        },
        files={"photos": ("p2.jpg", jpeg, "image/jpeg")},
    )
    assert r2.status_code == 201
    inc2_id = r2.json()["incident"]["id"]

    # RBAC: citizen cannot access officer or admin ML endpoints
    assert client.get("/api/admin/moderation").status_code == 403
    assert client.get("/api/admin/models").status_code == 403
    assert client.get("/api/officer/training-images/stats").status_code == 403
    assert (
        client.post(
            f"/api/officer/incidents/{inc1_id}/correct-label",
            json={"category": "WTR"},
        ).status_code
        == 403
    )

    # Officer corrects AI/category label and bulk uploads local Indore photos
    _signup_and_login(
        client,
        db_session,
        email="officer.ml@indore.example.com",
        name="Officer Indore",
        role=Role.field_officer,
    )
    assert client.get("/api/admin/moderation").status_code == 403  # admin only

    r_corr = client.post(
        f"/api/officer/incidents/{inc1_id}/correct-label",
        json={"category": "WTR", "note": "Actually waterlogged pothole"},
    )
    assert r_corr.status_code == 200, r_corr.text
    assert r_corr.json()["incident"]["category"] == "WTR"
    assert r_corr.json()["training_images_recorded"] == 1

    r_bulk = client.post(
        "/api/officer/training-images",
        data={"label": "LGT", "notes": "Night streetlight near Palasia"},
        files=[
            ("photos", ("lgt1.jpg", jpeg, "image/jpeg")),
            ("photos", ("lgt2.jpg", jpeg, "image/jpeg")),
        ],
    )
    assert r_bulk.status_code == 201, r_bulk.text
    uploaded = r_bulk.json()
    assert len(uploaded) == 2
    assert uploaded[0]["label"] == "LGT"
    assert uploaded[0]["source"] == "bulk_upload"

    # Officer can stream training photo bytes
    r_media = client.get(uploaded[0]["url"])
    assert r_media.status_code == 200
    assert r_media.headers["content-type"].startswith("image/")

    r_stats = client.get("/api/officer/training-images/stats")
    assert r_stats.status_code == 200
    stats = r_stats.json()
    assert stats["total"] == 3
    assert stats["by_class"]["WTR"] == 1
    assert stats["by_class"]["LGT"] == 2
    assert stats["by_source"]["officer_correction"] == 1
    assert stats["by_source"]["bulk_upload"] == 2

    # Admin reviews moderation queue and checks /api/admin/models
    _signup_and_login(
        client,
        db_session,
        email="admin.ml@indore.example.com",
        name="Admin Indore",
        role=Role.admin,
    )
    r_queue = client.get("/api/admin/moderation")
    assert r_queue.status_code == 200
    assert len(r_queue.json()) == 2

    # Approve inc1 (adds moderator_verified training image)
    r_app = client.post(
        f"/api/admin/moderation/{inc1_id}",
        json={"decision": "approved", "corrected_category": "WTR", "note": "Verified Indore photo"},
    )
    assert r_app.status_code == 200, r_app.text
    assert r_app.json()["moderation_status"] == "approved"

    # Reject inc2 -> hidden from default /api/incidents
    r_rej = client.post(
        f"/api/admin/moderation/{inc2_id}",
        json={"decision": "rejected", "note": "Blurry duplicate"},
    )
    assert r_rej.status_code == 200, r_rej.text
    assert r_rej.json()["moderation_status"] == "rejected"

    r_list = client.get("/api/incidents")
    assert r_list.status_code == 200
    ids_visible = [item["id"] for item in r_list.json()["items"]]
    assert inc1_id in ids_visible
    assert inc2_id not in ids_visible

    r_models = client.get("/api/admin/models")
    assert r_models.status_code == 200, r_models.text
    models_body = r_models.json()
    assert models_body["pending_moderation_count"] == 0
    assert models_body["local_training"]["total"] == 4
    assert models_body["local_training"]["by_class"]["WTR"] == 2
    assert models_body["local_training"]["by_class"]["LGT"] == 2
    modules = {m["module"]: m for m in models_body["models"]}
    assert modules["urbaneye"]["status"] == "not_trained"
    assert modules["civicsense"]["status"] == "not_trained"
    assert modules["riskcast"]["status"] == "not_trained"


def test_urbaneye_train_script_exits_with_instructions_when_datasets_missing(
    tmp_path: Path,
) -> None:
    proc = subprocess.run(  # noqa: S603
        [
            sys.executable,
            str(REPO_ROOT / "ml" / "urbaneye" / "train.py"),
            "--data-root",
            str(tmp_path / "empty_raw"),
            "--local-dir",
            str(tmp_path / "empty_local"),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 2
    assert "RDD2022" in proc.stderr
    assert "TACO" in proc.stderr
