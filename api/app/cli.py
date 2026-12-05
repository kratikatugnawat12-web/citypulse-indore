"""Operator commands.

python -m app.cli create-user --email a@b.in --name "Name" --role admin
python -m app.cli set-role --email a@b.in --role field_officer
python -m app.cli ingest --source all
python -m app.cli import-wards --file data/indore_wards.geojson
python -m app.cli export-local-dataset --out data/local_indore
"""

from __future__ import annotations

import argparse
import getpass
import json
import sys
from pathlib import Path

from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import SessionLocal, utcnow
from app.core.security import hash_password
from app.models import LocalTrainingImage, Role, User
from app.services import ingestion, riskcast, storage


def create_user(email: str, name: str, role: str, password: str | None) -> int:
    pw = password or getpass.getpass("Password (min 10 chars): ")
    if len(pw) < 10:
        print("Password must be at least 10 characters.", file=sys.stderr)
        return 1
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == email)):
            print(f"User {email} already exists. Use set-role.", file=sys.stderr)
            return 1
        db.add(
            User(
                email=email,
                full_name=name,
                role=Role(role),
                password_hash=hash_password(pw),
                email_verified_at=utcnow(),
            )
        )
        db.commit()
    print(f"Created {role} {email}")
    return 0


def set_role(email: str, role: str) -> int:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        if not user:
            print(f"No user {email}", file=sys.stderr)
            return 1
        user.role = Role(role)
        db.commit()
    print(f"{email} is now {role}")
    return 0


def run_ingest(source: str) -> int:
    runners = {
        "open_meteo": ingestion.ingest_open_meteo,
        "osm_overpass": ingestion.ingest_osm_overpass,
        "elevation_dem": ingestion.ingest_elevation_dem,
    }
    targets = list(runners.keys()) if source == "all" else [source]
    with SessionLocal() as db:
        for key in targets:
            print(f"Ingesting {key}...")
            ds = runners[key](db)
            print(
                f"  -> {ds.source_key}: status={ds.status} records={ds.record_count} "
                f"detail={ds.detail} error={ds.error_message}"
            )
            if ds.status == "error":
                return 1
    return 0


def run_import_wards(file_path: str, name_field: str | None, code_field: str | None) -> int:
    with SessionLocal() as db:
        try:
            ds = ingestion.import_wards_file(
                db, Path(file_path), name_field=name_field, code_field=code_field
            )
        except Exception as exc:  # noqa: BLE001
            print(f"Ward import failed: {exc}", file=sys.stderr)
            return 1
    print(f"Imported {ds.record_count} wards into PostGIS ({ds.source_name}).")
    return 0


def run_export_local_dataset(out_dir: str) -> int:
    """Export privacy-blurred local Indore training images from MinIO into class folders."""
    city = get_settings().city
    target = Path(out_dir)
    target.mkdir(parents=True, exist_ok=True)
    exported = 0
    by_class: dict[str, int] = {}

    with SessionLocal() as db:
        rows = list(
            db.scalars(
                select(LocalTrainingImage)
                .where(LocalTrainingImage.city_slug == city.slug)
                .order_by(LocalTrainingImage.created_at.asc())
            ).all()
        )
        for row in rows:
            blob = storage.get_object(row.storage_key)
            if blob is None:
                continue
            data, _ = blob
            ext = Path(row.storage_key).suffix or ".jpg"
            cls_dir = target / row.label.value
            cls_dir.mkdir(parents=True, exist_ok=True)
            (cls_dir / f"{row.id}{ext}").write_bytes(data)
            exported += 1
            by_class[row.label.value] = by_class.get(row.label.value, 0) + 1

    manifest = {
        "city_slug": city.slug,
        "exported_count": exported,
        "by_class": by_class,
        "exported_at": utcnow().isoformat(),
    }
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Exported {exported} local training images to {target} ({by_class}).")
    return 0


def run_riskcast_score() -> int:
    with SessionLocal() as db:
        res = riskcast.run_riskcast_inference(db)
    print(json.dumps(res, indent=2))
    return 0 if res.get("status") in {"scored", "not_trained"} else 1


def main() -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    roles = [r.value for r in Role]

    c = sub.add_parser("create-user")
    c.add_argument("--email", required=True)
    c.add_argument("--name", required=True)
    c.add_argument("--role", choices=roles, default="citizen")
    c.add_argument("--password", help="Omit to be prompted (recommended).")

    r = sub.add_parser("set-role")
    r.add_argument("--email", required=True)
    r.add_argument("--role", choices=roles, required=True)

    ing = sub.add_parser("ingest")
    ing.add_argument(
        "--source",
        choices=["open_meteo", "osm_overpass", "elevation_dem", "all"],
        default="all",
    )

    w = sub.add_parser("import-wards")
    w.add_argument("--file", required=True, help="Path to .geojson, .json or .shp file")
    w.add_argument("--name-field", default=None)
    w.add_argument("--code-field", default=None)

    exp = sub.add_parser("export-local-dataset")
    exp.add_argument(
        "--out", default="data/local_indore", help="Target directory for class folders"
    )

    sub.add_parser("riskcast-score", help="Score Indore H3 cells using trained RiskCast weights")

    a = p.parse_args()
    if a.cmd == "create-user":
        return create_user(a.email, a.name, a.role, a.password)
    if a.cmd == "set-role":
        return set_role(a.email, a.role)
    if a.cmd == "ingest":
        return run_ingest(a.source)
    if a.cmd == "export-local-dataset":
        return run_export_local_dataset(a.out)
    if a.cmd == "riskcast-score":
        return run_riskcast_score()
    return run_import_wards(a.file, a.name_field, a.code_field)


if __name__ == "__main__":
    raise SystemExit(main())
