"""Backend tests for Phase 3: GeoPulse 3-signal duplicate merging, clustering, and ward import."""

from __future__ import annotations

import io
import json
from pathlib import Path

import shapefile
from PIL import Image

from app.core.db import utcnow
from app.core.security import hash_password
from app.models import Role, User
from app.services import clip_embed, ingestion, mailer
from tests.conftest import CsrfClient, extract_token_from_mail


def _tiny_jpeg(color: tuple[int, int, int]) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=color).save(buf, format="JPEG")
    return buf.getvalue()


def _login_citizen(client: CsrfClient, email: str) -> None:
    client.post(
        "/api/auth/signup",
        json={"email": email, "password": "SafePassword123", "full_name": "Indore Citizen"},
    )
    token = extract_token_from_mail(mailer.TEST_OUTBOX[-1].text)
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 200


def test_geopulse_three_signal_duplicate_detection(client: CsrfClient, monkeypatch) -> None:
    # Deterministic CLIP embeddings mapped by image size / call sequence:
    # first two photos share nearly identical vectors; third photo is orthogonal.
    vec_a = [1.0, 0.0, 0.0, 0.0]
    vec_a_near = [0.98, 0.199, 0.0, 0.0]  # cosine ~ 0.98 >= 0.78
    vec_b = [0.0, 1.0, 0.0, 0.0]  # cosine = 0.0 < 0.78
    seq = iter([vec_a, vec_a_near, vec_b, vec_a, vec_a])
    monkeypatch.setattr(clip_embed, "embed_image_bytes", lambda _b: next(seq))

    _login_citizen(client, "dup1@indore.example.com")
    img1 = _tiny_jpeg((20, 40, 80))

    # 1. Original WTR report at Rajwada
    r1 = client.post(
        "/api/incidents",
        data={"category": "WTR", "lat": "22.71960", "lon": "75.85770", "location_source": "pin"},
        files=[("photos", ("a.jpg", img1, "image/jpeg"))],
    )
    assert r1.status_code == 201
    assert r1.json()["merged_into_existing"] is False
    orig_id = r1.json()["incident"]["id"]

    # 2. Second citizen reports same category ~12m away with high CLIP similarity -> MERGES
    client.post("/api/auth/logout")
    _login_citizen(client, "dup2@indore.example.com")
    r2 = client.post(
        "/api/incidents",
        data={"category": "WTR", "lat": "22.71970", "lon": "75.85772", "location_source": "pin"},
        files=[("photos", ("b.jpg", _tiny_jpeg((22, 42, 82)), "image/jpeg"))],
    )
    assert r2.status_code == 201
    b2 = r2.json()
    assert b2["merged_into_existing"] is True
    assert b2["incident"]["id"] == orig_id
    assert b2["incident"]["reporter_count"] == 2
    assert len(b2["incident"]["photos"]) == 2
    assert b2["merge_distance_m"] is not None and b2["merge_distance_m"] < 30.0
    assert b2["merge_similarity"] is not None and b2["merge_similarity"] >= 0.95

    # 3. Same category within 30m, but LOW CLIP similarity -> DOES NOT MERGE
    r3 = client.post(
        "/api/incidents",
        data={"category": "WTR", "lat": "22.71965", "lon": "75.85771", "location_source": "pin"},
        files=[("photos", ("c.jpg", _tiny_jpeg((200, 10, 10)), "image/jpeg"))],
    )
    assert r3.status_code == 201
    assert r3.json()["merged_into_existing"] is False
    assert r3.json()["incident"]["id"] != orig_id

    # 4. Different category (PTH) at exact same spot -> DOES NOT MERGE
    r4 = client.post(
        "/api/incidents",
        data={"category": "PTH", "lat": "22.71960", "lon": "75.85770", "location_source": "pin"},
        files=[("photos", ("d.jpg", img1, "image/jpeg"))],
    )
    assert r4.status_code == 201
    assert r4.json()["merged_into_existing"] is False

    # 5. Same category & identical CLIP, but ~110m away (>30m) -> DOES NOT MERGE
    r5 = client.post(
        "/api/incidents",
        data={"category": "WTR", "lat": "22.72060", "lon": "75.85770", "location_source": "pin"},
        files=[("photos", ("e.jpg", img1, "image/jpeg"))],
    )
    assert r5.status_code == 201
    assert r5.json()["merged_into_existing"] is False


def test_geopulse_dbscan_and_h3_hotspots(client: CsrfClient) -> None:
    empty = client.get("/api/geopulse/hotspots")
    assert empty.status_code == 200
    assert empty.json()["open_incident_count"] == 0
    assert empty.json()["dbscan_clusters"] == []
    assert empty.json()["h3_geojson"]["features"] == []

    _login_citizen(client, "cluster@indore.example.com")
    # 3 distinct incidents ~50m apart (outside 30m dedupe, inside 150m DBSCAN eps) + 1 far away
    coords = [
        ("22.71960", "75.85770", "WTR"),
        ("22.72005", "75.85770", "WTR"),
        ("22.71960", "75.85820", "PTH"),
        ("22.75330", "75.89370", "GAR"),
    ]
    for lat, lon, cat in coords:
        res = client.post(
            "/api/incidents",
            data={
                "category": cat,
                "lat": lat,
                "lon": lon,
                "location_source": "pin",
                "description": f"Issue at {lat},{lon}",
            },
        )
        assert res.status_code == 201

    hot = client.get("/api/geopulse/hotspots?eps_meters=150&min_samples=2")
    assert hot.status_code == 200
    body = hot.json()
    assert body["open_incident_count"] == 4
    assert len(body["dbscan_clusters"]) == 1
    assert body["dbscan_clusters"][0]["incident_count"] == 3
    assert body["dbscan_clusters"][0]["dominant_category"] == "WTR"
    assert len(body["h3_geojson"]["features"]) >= 2


def test_wards_import_geojson_and_shapefile_and_data_sources(
    client: CsrfClient, db_session, tmp_path: Path
) -> None:
    # Initially 4 sources exist as never_run and wards layer is empty.
    sources = client.get("/api/layers/sources")
    assert sources.status_code == 200
    assert len(sources.json()) == 4
    assert all(s["status"] == "never_run" for s in sources.json())

    wards_before = client.get("/api/layers/wards")
    assert wards_before.status_code == 200
    assert wards_before.json()["imported"] is False
    assert wards_before.json()["features"] == []

    sample_geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"WARD_NO": "42", "WARD_NAME": "Palasia Test Ward"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [75.875, 22.720],
                            [75.885, 22.720],
                            [75.885, 22.730],
                            [75.875, 22.730],
                            [75.875, 22.720],
                        ]
                    ],
                },
            }
        ],
    }

    # Citizen cannot import wards
    _login_citizen(client, "citward@indore.example.com")
    denied = client.post(
        "/api/admin/wards/import",
        files={"file": ("wards.geojson", json.dumps(sample_geojson).encode(), "application/json")},
    )
    assert denied.status_code == 403

    # Admin can import GeoJSON wards
    admin = User(
        email="wardadmin@indore.example.com",
        full_name="Ward Admin",
        role=Role.admin,
        password_hash=hash_password("AdminPass1234"),
        email_verified_at=utcnow(),
    )
    db_session.add(admin)
    db_session.commit()
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "wardadmin@indore.example.com", "password": "AdminPass1234"},
        ).status_code
        == 200
    )

    uploaded = client.post(
        "/api/admin/wards/import",
        files={"file": ("wards.geojson", json.dumps(sample_geojson).encode(), "application/json")},
    )
    assert uploaded.status_code == 200
    assert uploaded.json()["record_count"] == 1
    assert uploaded.json()["status"] == "ok"

    wards_after = client.get("/api/layers/wards")
    assert wards_after.status_code == 200
    assert wards_after.json()["imported"] is True
    assert wards_after.json()["features"][0]["properties"]["name"] == "Palasia Test Ward"
    assert wards_after.json()["features"][0]["properties"]["ward_code"] == "42"

    # Also test Shapefile (.shp) import helper via pyshp
    shp_base = tmp_path / "indore_test_wards"
    with shapefile.Writer(str(shp_base)) as writer:
        writer.field("WARD_NO", "C", 10)
        writer.field("NAME", "C", 40)
        writer.poly(
            [[[75.85, 22.71], [75.86, 22.71], [75.86, 22.72], [75.85, 22.72], [75.85, 22.71]]]
        )
        writer.record("11", "Rajwada Ward")

    ds = ingestion.import_wards_file(db_session, tmp_path / "indore_test_wards.shp")
    assert ds.record_count == 1
    assert ds.status == "ok"
