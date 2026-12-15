"""History-driven rain: with no incident reports and a dry forecast, real rain history still drives the hazard. No services needed."""
from datetime import datetime, timezone

from app.geo import climatology, nav, rainfall

NOW = datetime(2026, 7, 1, 10, 0, tzinfo=timezone.utc)
EDGE = {"segment_id": "w1-1-2", "mid_lon": 77.58, "mid_lat": 13.07, "susceptibility": 0.6, "coordinates": [[77.58, 13.07], [77.581, 13.071]],
        "components": [{"kind": "documented_underpass", "value": 0.6, "ref": "u", "distance_m": 0, "note": "n"}]}


def grid(mm):
    hours = [NOW.replace(hour=10 + i) for i in range(3)]
    return {"data_mode": "live", "fetched_at": NOW, "hours": hours, "cells": {(x, y): {"mm": [mm] * 3, "prob": [None] * 3} for x in range(6) for y in range(6)}}


def cond(mm, history):
    return nav.Conditions(grid=grid(mm), at=NOW, reports=[], use_history_rain=history)


def test_climatology_is_real_data_for_every_cell():
    assert climatology.available()
    m = climatology.meta()
    assert "ERA5" in m["source"] and m["period"] == ["2020-01-01", "2025-12-31"]
    for x in range(6):
        for y in range(6):
            mm = climatology.design_mm(rainfall.W + (x + .5) * rainfall.STEP, rainfall.S + (y + .5) * rainfall.STEP)
            assert mm is not None and 1.0 < mm < 30, (x, y, mm)
    assert climatology.design_mm(10.0, 10.0) is None            # outside the service area: unknown, not a guess


def test_dry_forecast_without_history_gives_zero_hazard():
    a = nav.assess_edge(EDGE, cond(0.0, False))
    assert a["hazard"] == 0.0 and "HISTORICAL_HEAVY_RAIN" not in a["reason_codes"]


def test_dry_forecast_with_history_scores_documented_underpass_without_any_report():
    a = nav.assess_edge(EDGE, cond(0.0, True))
    assert a["hazard"] > 0.15 and "HISTORICAL_HEAVY_RAIN" in a["reason_codes"] and a["reports"] == []


def test_history_never_lowers_a_real_forecast():
    heavy = nav.assess_edge(EDGE, cond(60.0, True))
    plain = nav.assess_edge(EDGE, cond(60.0, False))
    assert heavy["hazard"] == plain["hazard"] and "HISTORICAL_HEAVY_RAIN" not in heavy["reason_codes"]


def test_missing_forecast_falls_back_to_history_instead_of_unknown():
    c = nav.Conditions(grid={"data_mode": "unavailable", "fetched_at": None, "hours": [], "cells": {}}, at=NOW, reports=[], use_history_rain=True)
    assert nav.assess_edge(EDGE, c)["hazard"] > 0
    c.use_history_rain = False
    assert nav.assess_edge(EDGE, c)["hazard"] is None            # without history it stays unknown


def test_forecast_is_dry():
    assert nav.forecast_is_dry(cond(0.0, False)) and not nav.forecast_is_dry(cond(3.0, False))
    assert nav.forecast_is_dry(nav.Conditions(grid={"data_mode": "unavailable", "hours": [], "cells": {}, "fetched_at": None}, at=NOW, reports=[]))
