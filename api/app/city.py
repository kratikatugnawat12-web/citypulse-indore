"""City configuration.

Every city-specific value used by the backend lives here. To add a city, add a new
CityConfig instance and register it in CITIES. The active city is chosen with the
CITY_SLUG environment variable. The frontend mirror lives in web/src/config/city.config.ts;
tests/test_city_config.py checks that the two files agree.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class BBox:
    south: float
    west: float
    north: float
    east: float

    def as_overpass(self) -> str:
        """Overpass QL bbox order: south,west,north,east."""
        return f"{self.south},{self.west},{self.north},{self.east}"

    def contains(self, lat: float, lon: float) -> bool:
        return self.south <= lat <= self.north and self.west <= lon <= self.east


@dataclass(frozen=True)
class CityConfig:
    slug: str
    name: str
    name_hi: str
    state: str
    country_code: str
    center_lat: float
    center_lon: float
    default_zoom: float
    bbox: BBox
    timezone: str
    phone_country_code: str
    # Months (1-12) treated as monsoon season by RiskCast.
    monsoon_months: tuple[int, ...]
    # H3 resolution used for the risk grid (res 8 is roughly 0.74 km2 per cell).
    h3_resolution: int
    municipal_body: str
    # OSM waterway names of special interest (nullah corridors).
    priority_waterways: tuple[str, ...] = field(default_factory=tuple)


INDORE = CityConfig(
    slug="indore",
    name="Indore",
    name_hi="इंदौर",
    state="Madhya Pradesh",
    country_code="IN",
    center_lat=22.7196,
    center_lon=75.8577,
    default_zoom=12.0,
    bbox=BBox(south=22.60, west=75.70, north=22.85, east=76.00),
    timezone="Asia/Kolkata",
    phone_country_code="+91",
    monsoon_months=(6, 7, 8, 9),
    h3_resolution=8,
    municipal_body="Indore Municipal Corporation (IMC)",
    priority_waterways=("Khan", "Kanh", "Saraswati"),
)

CITIES: dict[str, CityConfig] = {INDORE.slug: INDORE}


def get_city(slug: str) -> CityConfig:
    try:
        return CITIES[slug]
    except KeyError as exc:
        raise ValueError(f"Unknown city '{slug}'. Known: {', '.join(CITIES)}") from exc
