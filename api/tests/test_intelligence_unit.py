"""Unit tests for Urban Intelligence duplicate scoring and helpers."""

from __future__ import annotations

from datetime import timedelta

from app.core.db import utcnow
from app.services import intelligence


def test_text_similarity_overlap() -> None:
    high = intelligence._text_similarity(
        "Overflowing garbage pile near Rajwada market gate",
        "Garbage pile overflowing outside Rajwada market",
    )
    low = intelligence._text_similarity(
        "Broken streetlight at Vijay Nagar square",
        "Waterlogging flooding inside Palasia underpass",
    )
    assert high > 0.45
    assert low == 0.0


def test_pair_score_prioritizes_nearby_same_category() -> None:
    now = utcnow()
    close = intelligence._pair_score(
        cat_a="GAR",
        cat_b="GAR",
        text_a="Garbage dump near Sarafa Bazaar",
        text_b="Garbage pile near Sarafa Bazaar",
        lat_a=22.7180,
        lon_a=75.8550,
        lat_b=22.7182,
        lon_b=75.8551,
        time_a=now,
        time_b=now - timedelta(hours=4),
    )
    far = intelligence._pair_score(
        cat_a="GAR",
        cat_b="LGT",
        text_a="Garbage dump near Sarafa Bazaar",
        text_b="Broken lamp at Super Corridor",
        lat_a=22.7180,
        lon_a=75.8550,
        lat_b=22.7200,
        lon_b=75.8570,
        time_a=now,
        time_b=now - timedelta(days=10),
    )
    assert close["overall_score"] > 0.75
    assert close["overall_score"] > far["overall_score"]
    assert close["distance_m"] < 40.0
