"""Tests for the Indore city configuration and parity with the frontend config."""

from __future__ import annotations

import re
from pathlib import Path

from app.city import INDORE, get_city


def test_indore_config_values() -> None:
    city = get_city("indore")
    assert city is INDORE
    assert city.center_lat == 22.7196
    assert city.center_lon == 75.8577
    assert city.bbox.as_overpass() == "22.6,75.7,22.85,76.0"
    assert city.bbox.contains(city.center_lat, city.center_lon)
    assert not city.bbox.contains(19.076, 72.8777)
    assert city.timezone == "Asia/Kolkata"
    assert city.phone_country_code == "+91"
    assert city.monsoon_months == (6, 7, 8, 9)


def test_frontend_city_config_parity() -> None:
    ts_path = Path(__file__).resolve().parents[2] / "web" / "src" / "config" / "city.config.ts"
    if not ts_path.exists():
        return
    src = ts_path.read_text(encoding="utf-8")
    for label, val in [
        ("centerLat", str(INDORE.center_lat)),
        ("centerLon", str(INDORE.center_lon)),
        ("south", str(INDORE.bbox.south)),
        ("west", str(INDORE.bbox.west)),
        ("north", str(INDORE.bbox.north)),
        ("east", str(INDORE.bbox.east)),
    ]:
        assert re.search(rf"{label}\s*:\s*{re.escape(val)}", src), (
            f"web city.config.ts does not match api/app/city.py for {label}={val}"
        )
