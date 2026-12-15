import os
import sys
from pathlib import Path

os.environ["PERSIST_REPORTS"] = "0"      # unit tests must never write test reports into the real database
sys.path.insert(0, str(Path(__file__).resolve().parent))

import pytest


@pytest.fixture(autouse=True)
def _no_external_services(monkeypatch):
    """Unit tests never call Open-Meteo or the vision API and need no credentials. Tests that exercise those stages
    replace these attributes themselves."""
    from app.services import vision, weather as wx

    async def _wx_down(lat, lng):
        raise wx.WeatherUnavailable("disabled in tests")

    async def _vision_down(data, media_type):
        return vision.demo_fallback("disabled in tests")

    monkeypatch.setattr(wx, "fetch_report_weather", _wx_down)
    monkeypatch.setattr(vision, "analyze_image", _vision_down)
