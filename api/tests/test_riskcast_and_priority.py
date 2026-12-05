"""Phase 5 tests: RiskCast XGBoost spatial CV, TreeSHAP explanations & PriorityAI scoring."""

from __future__ import annotations

import csv
import importlib.util
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import h3
from geoalchemy2.elements import WKTElement
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import REPO_ROOT, get_settings
from app.models import (
    H3Terrain,
    Incident,
    IncidentCategory,
    IncidentStatus,
    LocationSource,
    ModerationStatus,
    OsmFeature,
    Role,
    User,
)
from app.services import mailer, riskcast
from tests.conftest import CsrfClient, extract_token_from_mail


def _signup_and_login(
    client: CsrfClient,
    db: Session,
    *,
    email: str,
    name: str,
    role: Role = Role.citizen,
) -> None:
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


def test_riskcast_untrained_honest_empty_state_and_missing_data_cli(
    client: CsrfClient, db_session: Session, tmp_path: Path
) -> None:
    riskcast.reset_cache()
    r = client.get("/api/riskcast/hexes?category=WTR&horizon_hours=48")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "not_trained"
    assert body["total_hexes"] == 0
    assert body["geojson"]["features"] == []

    _signup_and_login(
        client, db_session, email="admin.rc@indore.example.com", name="Admin RC", role=Role.admin
    )
    r_run = client.post("/api/admin/riskcast/run")
    assert r_run.status_code == 200, r_run.text
    assert r_run.json()["status"] == "not_trained"
    assert r_run.json()["cells_scored"] == 0

    proc = subprocess.run(  # noqa: S603
        [
            sys.executable,
            str(REPO_ROOT / "ml" / "riskcast" / "train.py"),
            "--csv",
            str(tmp_path / "missing_311.csv"),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 2
    assert "311" in proc.stderr


def test_riskcast_spatial_cv_train_inference_treeshap_and_priority_integration(
    client: CsrfClient, db_session: Session, tmp_path: Path, monkeypatch
) -> None:
    spec = importlib.util.spec_from_file_location(
        "riskcast_train_mod", REPO_ROOT / "ml" / "riskcast" / "train.py"
    )
    assert spec is not None and spec.loader is not None
    rc_train = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rc_train)

    # Build a small realistic multi-spatial-group 311 CSV spanning 6 coarse H3 res-6 areas
    coords = [
        (22.640, 75.760, 1, 1, 2, 42.0),  # low-lying, waterway, heavy rain -> high WTR
        (22.719, 75.857, 1, 1, 3, 48.0),  # Rajwada/Khan low-lying -> high WTR
        (22.775, 75.910, 1, 1, 1, 35.0),
        (22.645, 75.940, 0, 0, 0, 2.0),  # upland, dry -> low WTR
        (22.815, 75.775, 0, 0, 0, 1.0),
        (22.820, 75.950, 0, 0, 0, 0.0),
    ]
    csv_path = tmp_path / "public_311.csv"
    base_dt = datetime(2026, 7, 1, 10, 0, tzinfo=UTC)
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(
            [
                "created_at",
                "lat",
                "lon",
                "category",
                "rain_24h_mm",
                "rain_72h_mm",
                "forecast_48h_mm",
                "is_monsoon",
                "elevation_m",
                "slope_deg",
                "relative_elevation_m",
                "is_low_lying",
                "road_count",
                "waterway_count",
                "drain_count",
            ]
        )
        for day in range(0, 22, 2):
            dt = base_dt + timedelta(days=day)
            for idx, (lat, lon, low, ww, dr, rain) in enumerate(coords):
                # High-risk low-lying cells get repeated WTR incidents; dry cells get rare PTH
                if low == 1:
                    w.writerow(
                        [
                            dt.isoformat(),
                            lat,
                            lon,
                            "WTR",
                            rain,
                            rain * 2.1,
                            rain * 1.2,
                            1,
                            535.0,
                            0.5,
                            -6.5,
                            1,
                            12,
                            ww,
                            dr,
                        ]
                    )
                elif day in {2, 14} and idx == 3:
                    w.writerow(
                        [
                            dt.isoformat(),
                            lat,
                            lon,
                            "PTH",
                            rain,
                            rain,
                            0.0,
                            1,
                            590.0,
                            3.2,
                            5.0,
                            0,
                            4,
                            0,
                            0,
                        ]
                    )
                elif day == 0:
                    # Seed cell into panel as non-WTR history
                    w.writerow(
                        [
                            dt.isoformat(),
                            lat,
                            lon,
                            "GAR",
                            0.0,
                            0.0,
                            0.0,
                            1,
                            585.0,
                            2.5,
                            4.0,
                            0,
                            3,
                            0,
                            0,
                        ]
                    )

    events = rc_train.load_311_csv_events(csv_path)
    out_model = tmp_path / "riskcast_v1.joblib"
    out_metrics = tmp_path / "metrics.json"
    doc = rc_train.train_riskcast_from_events(
        events,
        out_model,
        out_metrics,
        is_baseline=True,
        dataset_name="test_311_fixture",
        version="riskcast_test_v1",
    )
    assert out_model.is_file()
    assert out_metrics.is_file()
    assert doc["is_baseline"] is True
    assert "WTR_48" in doc["metrics"]["per_target"]
    assert doc["metrics"]["per_target"]["WTR_48"]["spatial_cv_folds"] >= 2

    # Populate two real H3Terrain cells in test PostGIS DB
    cell_low = h3.latlng_to_cell(22.7196, 75.8577, 8)
    cell_high = h3.latlng_to_cell(22.8200, 75.9500, 8)
    db_session.add_all(
        [
            H3Terrain(
                h3_index=cell_low,
                city_slug="indore",
                center_lat=22.7196,
                center_lon=75.8577,
                elevation_m=535.0,
                slope_deg=0.4,
                relative_elevation_m=-6.5,
                is_low_lying=True,
                road_count=18,
                waterway_count=2,
                drain_count=3,
                hospital_count=2,
                school_count=1,
                street_lamp_count=5,
            ),
            H3Terrain(
                h3_index=cell_high,
                city_slug="indore",
                center_lat=22.8200,
                center_lon=75.9500,
                elevation_m=595.0,
                slope_deg=3.0,
                relative_elevation_m=5.0,
                is_low_lying=False,
                road_count=2,
                waterway_count=0,
                drain_count=0,
                hospital_count=0,
                school_count=0,
                street_lamp_count=0,
            ),
        ]
    )
    db_session.commit()

    settings = get_settings()
    monkeypatch.setattr(settings, "riskcast_model_path", str(out_model))
    monkeypatch.setattr(settings, "riskcast_metrics_path", str(out_metrics))
    riskcast.reset_cache()

    try:
        _signup_and_login(
            client,
            db_session,
            email="admin.risk@indore.example.com",
            name="Admin Risk",
            role=Role.admin,
        )
        r_run = client.post("/api/admin/riskcast/run")
        assert r_run.status_code == 200, r_run.text
        run_body = r_run.json()
        assert run_body["status"] == "scored"
        assert run_body["cells_scored"] >= 2
        assert run_body["is_baseline"] is True

        r_hex = client.get("/api/riskcast/hexes?category=WTR&horizon_hours=48")
        assert r_hex.status_code == 200, r_hex.text
        hex_body = r_hex.json()
        assert hex_body["status"] == "trained"
        assert hex_body["is_baseline"] is True
        assert hex_body["total_hexes"] == 2
        feats = {
            f["properties"]["h3_index"]: f["properties"] for f in hex_body["geojson"]["features"]
        }
        assert cell_low in feats
        assert len(feats[cell_low]["top_factors"]) >= 1
        assert "label" in feats[cell_low]["top_factors"][0]
        assert feats[cell_low]["top_factors"][0]["direction"] in {"up", "down"}

        # Admin models endpoint reflects trained RiskCast metrics
        r_models = client.get("/api/admin/models")
        assert r_models.status_code == 200
        rc_info = next(m for m in r_models.json()["models"] if m["module"] == "riskcast")
        assert rc_info["status"] == "trained"
        assert rc_info["is_baseline"] is True
        assert rc_info["version"] == "riskcast_test_v1"

        # Now add an incident inside cell_low and confirm PriorityAI includes RiskCast 48h!
        inc = Incident(
            short_code="IND-90001",
            city_slug="indore",
            category=IncidentCategory.WTR,
            status=IncidentStatus.reported,
            moderation_status=ModerationStatus.approved,
            severity=5,
            description="Knee deep flooding near hospital",
            lat=22.7196,
            lon=75.8577,
            geom=WKTElement("POINT(75.8577 22.7196)", srid=4326),
            h3_index=cell_low,
            location_source=LocationSource.pin,
            reporter_count=4,
        )
        db_session.add(inc)
        db_session.commit()

        r_detail = client.get(f"/api/incidents/{inc.id}")
        assert r_detail.status_code == 200
        prio = r_detail.json()["priority"]
        assert prio["riskcast_available"] is True
        assert prio["total_score"] > 50.0
        risk_factor = next(f for f in prio["factors"] if f["key"] == "hex_risk")
        assert risk_factor["normalized"] is not None
    finally:
        riskcast.reset_cache()


def test_priority_ai_scoring_sorting_and_admin_weight_config(
    client: CsrfClient, db_session: Session
) -> None:
    cell_crit = h3.latlng_to_cell(22.7196, 75.8577, 8)
    cell_quiet = h3.latlng_to_cell(22.8100, 75.9400, 8)
    db_session.add(
        OsmFeature(
            city_slug="indore",
            osm_type="node",
            osm_id=999001,
            feature_type="hospital",
            name="MY Hospital Indore",
            is_priority_waterway=False,
            h3_index=cell_crit,
            geom=WKTElement("POINT(75.8577 22.7196)", srid=4326),
        )
    )

    now = datetime.now(UTC)
    inc_high = Incident(
        short_code="IND-80001",
        city_slug="indore",
        category=IncidentCategory.WTR,
        status=IncidentStatus.reported,
        moderation_status=ModerationStatus.approved,
        severity=5,
        description="Severe waterlogging at hospital entrance",
        lat=22.7196,
        lon=75.8577,
        geom=WKTElement("POINT(75.8577 22.7196)", srid=4326),
        h3_index=cell_crit,
        location_source=LocationSource.pin,
        reporter_count=6,
        created_at=now - timedelta(days=3),
    )
    inc_low = Incident(
        short_code="IND-80002",
        city_slug="indore",
        category=IncidentCategory.GAR,
        status=IncidentStatus.reported,
        moderation_status=ModerationStatus.approved,
        severity=1,
        description="Minor litter",
        lat=22.8100,
        lon=75.9400,
        geom=WKTElement("POINT(75.9400 22.8100)", srid=4326),
        h3_index=cell_quiet,
        location_source=LocationSource.pin,
        reporter_count=1,
        created_at=now - timedelta(minutes=10),
    )
    db_session.add_all([inc_high, inc_low])
    db_session.commit()

    # Sort by priority puts inc_high first even though inc_low is newer
    r = client.get("/api/incidents?sort=priority")
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert items[0]["short_code"] == "IND-80001"
    assert items[1]["short_code"] == "IND-80002"
    assert items[0]["priority"]["total_score"] > items[1]["priority"]["total_score"]
    # RiskCast untrained -> honest riskcast_available=False and renormalized weights sum to ~1.0
    assert items[0]["priority"]["riskcast_available"] is False
    assert abs(sum(items[0]["priority"]["weights_used"].values()) - 1.0) < 0.01

    # RBAC: citizen cannot read or update priority weights
    _signup_and_login(client, db_session, email="cit.p5@indore.example.com", name="Citizen P5")
    assert client.get("/api/priority/weights").status_code == 403
    assert (
        client.put(
            "/api/admin/priority/weights",
            json={"severity": 50, "reporters": 20, "criticality": 15, "age": 10, "hex_risk": 5},
        ).status_code
        == 403
    )

    # Admin updates weights and verifies normalized persistence
    _signup_and_login(
        client,
        db_session,
        email="adm.p5@indore.example.com",
        name="Admin P5",
        role=Role.admin,
    )
    r_upd = client.put(
        "/api/admin/priority/weights",
        json={"severity": 50, "reporters": 20, "criticality": 15, "age": 10, "hex_risk": 5},
    )
    assert r_upd.status_code == 200, r_upd.text
    w = r_upd.json()
    assert w["severity"] == 0.5
    assert w["reporters"] == 0.2
    assert w["criticality"] == 0.15
    assert w["age"] == 0.1
    assert w["hex_risk"] == 0.05
