"""Backend tests for Phase 2: EXIF extraction, MinIO storage, incidents CRUD & workflow."""

from __future__ import annotations

import io

from PIL import Image
from PIL.TiffImagePlugin import IFDRational

from app.core.db import utcnow
from app.core.security import hash_password
from app.models import Role, User
from app.services import mailer
from tests.conftest import CsrfClient, extract_token_from_mail


def _make_jpeg(lat: float | None = None, lon: float | None = None) -> bytes:
    img = Image.new("RGB", (320, 240), color=(40, 60, 50))
    exif = img.getexif()
    if lat is not None and lon is not None:
        def _deg_to_dms(val: float) -> tuple[IFDRational, IFDRational, IFDRational]:
            av = abs(val)
            d = int(av)
            m_f = (av - d) * 60.0
            m = int(m_f)
            s = round((m_f - m) * 60.0 * 100)
            return (IFDRational(d, 1), IFDRational(m, 1), IFDRational(s, 100))

        exif[0x8825] = {
            1: "N" if lat >= 0 else "S",
            2: _deg_to_dms(lat),
            3: "E" if lon >= 0 else "W",
            4: _deg_to_dms(lon),
        }
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def _login_citizen(client: CsrfClient, email: str = "reporter@indore.example.com") -> None:
    client.post(
        "/api/auth/signup",
        json={
            "email": email,
            "password": "SafePassword123",
            "full_name": "Kiran Malviya",
            "phone": "+919826012345",
        },
    )
    token = extract_token_from_mail(mailer.TEST_OUTBOX[-1].text)
    res = client.post("/api/auth/verify-email", json={"token": token})
    assert res.status_code == 200


def test_inspect_photo_extracts_indore_exif(client: CsrfClient) -> None:
    _login_citizen(client)
    jpeg = _make_jpeg(lat=22.7196, lon=75.8577)
    res = client.post(
        "/api/incidents/inspect-photo",
        files={"photo": ("pothole.jpg", jpeg, "image/jpeg")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["within_city_bbox"] is True
    assert abs(body["exif_lat"] - 22.7196) < 0.001
    assert abs(body["exif_lon"] - 75.8577) < 0.001

    bad = client.post(
        "/api/incidents/inspect-photo",
        files={"photo": ("not-an-image.txt", b"hello world", "text/plain")},
    )
    assert bad.status_code == 400
    assert bad.json()["detail"]["code"] == "image_invalid"


def test_create_incident_image_only_and_media_serving(client: CsrfClient) -> None:
    _login_citizen(client)
    jpeg = _make_jpeg(lat=22.7245, lon=75.8812)

    # Coordinates outside Indore bounding box are rejected.
    outside = client.post(
        "/api/incidents",
        data={"category": "WTR", "lat": "19.076", "lon": "72.8777", "location_source": "pin"},
        files=[("photos", ("water.jpg", jpeg, "image/jpeg"))],
    )
    assert outside.status_code == 422
    assert outside.json()["detail"]["code"] == "outside_city_bbox"

    # Valid image-only report inside Indore succeeds.
    created = client.post(
        "/api/incidents",
        data={
            "category": "WTR",
            "lat": "22.7245",
            "lon": "75.8812",
            "location_source": "exif",
            "address_hint": "Palasia Square drain",
        },
        files=[("photos", ("water.jpg", jpeg, "image/jpeg"))],
    )
    assert created.status_code == 201
    payload = created.json()
    assert payload["merged_into_existing"] is False
    inc = payload["incident"]
    assert inc["short_code"] == "IND-00001"
    assert inc["category"] == "WTR"
    assert inc["status"] == "reported"
    assert inc["h3_index"] is not None
    assert inc["reporter_count"] == 1
    assert len(inc["photos"]) == 1
    assert len(inc["status_history"]) == 1
    assert inc["status_history"][0]["to_status"] == "reported"

    # Stored image streams from MinIO and has raw EXIF stripped.
    media = client.get(inc["photos"][0]["url"])
    assert media.status_code == 200
    assert media.headers["content-type"] == "image/jpeg"
    stored = Image.open(io.BytesIO(media.content))
    assert not stored.getexif().get_ifd(0x8825)


def test_listing_filters_my_reports_and_officer_workflow(
    client: CsrfClient, db_session
) -> None:
    _login_citizen(client, email="cit1@indore.example.com")
    r1 = client.post(
        "/api/incidents",
        data={
            "category": "PTH",
            "lat": "22.7196",
            "lon": "75.8577",
            "location_source": "pin",
            "description": "Deep pothole near Rajwada",
        },
    )
    assert r1.status_code == 201
    inc1_id = r1.json()["incident"]["id"]

    r2 = client.post(
        "/api/incidents",
        data={
            "category": "LGT",
            "lat": "22.7533",
            "lon": "75.8937",
            "location_source": "gps",
            "description": "Streetlight out at Vijay Nagar",
        },
    )
    assert r2.status_code == 201

    # List & filter
    all_resp = client.get("/api/incidents")
    assert all_resp.status_code == 200
    assert all_resp.json()["stats"]["total"] == 2
    assert all_resp.json()["stats"]["open_count"] == 2
    assert all_resp.json()["stats"]["median_resolve_minutes"] is None

    pth_only = client.get("/api/incidents?category=PTH")
    assert pth_only.status_code == 200
    assert len(pth_only.json()["items"]) == 1
    assert pth_only.json()["items"][0]["category"] == "PTH"

    # Citizen cannot transition incident status.
    denied = client.post(
        f"/api/incidents/{inc1_id}/status",
        data={"to_status": "verified"},
    )
    assert denied.status_code == 403

    # My reports returns both incidents with timelines.
    mine = client.get("/api/incidents/mine")
    assert mine.status_code == 200
    assert len(mine.json()) == 2

    # Log in as field officer and run full workflow with resolution photo.
    officer = User(
        email="officer1@indore.example.com",
        full_name="Officer Tiwari",
        role=Role.field_officer,
        password_hash=hash_password("OfficerPass123"),
        email_verified_at=utcnow(),
    )
    db_session.add(officer)
    db_session.commit()

    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "officer1@indore.example.com", "password": "OfficerPass123"},
        ).status_code
        == 200
    )

    for next_status, note in [
        ("verified", "Confirmed on site"),
        ("assigned", "Assigned to ward crew"),
        ("in_progress", "Patching work started"),
    ]:
        step = client.post(
            f"/api/incidents/{inc1_id}/status",
            data={"to_status": next_status, "note": note, "assign_to_me": "true"},
        )
        assert step.status_code == 200
        assert step.json()["status"] == next_status

    after_jpeg = _make_jpeg()
    resolved = client.post(
        f"/api/incidents/{inc1_id}/status",
        data={
            "to_status": "resolved",
            "note": "Road patched and levelled",
            "photo_kind": "after",
        },
        files={"photo": ("after.jpg", after_jpeg, "image/jpeg")},
    )
    assert resolved.status_code == 200
    body = resolved.json()
    assert body["status"] == "resolved"
    assert body["resolved_at"] is not None
    assert body["assigned_to_name"] == "Officer Tiwari"
    assert len(body["status_history"]) == 5
    assert [e["to_status"] for e in body["status_history"]] == [
        "reported",
        "verified",
        "assigned",
        "in_progress",
        "resolved",
    ]
    assert any(p["kind"] == "after" for p in body["photos"])

    # Stats now report real open/resolved counts and real median resolve minutes.
    after_stats = client.get("/api/incidents").json()["stats"]
    assert after_stats["open_count"] == 1
    assert after_stats["resolved_count"] == 1
    assert after_stats["median_resolve_minutes"] is not None
