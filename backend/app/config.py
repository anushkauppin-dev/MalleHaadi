import os
from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
except Exception:  # dotenv optional
    pass

BACKEND_DIR = Path(__file__).resolve().parents[1]
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR") or BACKEND_DIR / "uploads")
UPLOAD_DIR.mkdir(exist_ok=True)
DATA_DIR = BACKEND_DIR / "app" / "data"
HISTORICAL_FILE = DATA_DIR / "historical_locations.json"
CLIMATOLOGY_FILE = DATA_DIR / "rain_climatology.json"

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "").strip()
ORS_API_KEY = os.getenv("ORS_API_KEY", "").strip()
ROUTING_PROVIDER = os.getenv("ROUTING_PROVIDER", "graphhopper").strip()      # graphhopper | public
DEMO_MODE = os.getenv("DEMO_MODE", "0") == "1"                              # seeds labelled demo reports and enables POST /demo/reset. Off: only real reports exist
PERSIST_REPORTS = os.getenv("PERSIST_REPORTS", "1") == "1"                  # community reports survive restarts (PostGIS)
VISION_MODEL = os.getenv("VISION_MODEL", "claude-sonnet-5-5").strip() or "claude-sonnet-5-5"
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()]
PORT = int(os.getenv("PORT", "8010"))

MAX_UPLOAD_BYTES = 8 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}

BBOX = dict(lat_min=12.7, lat_max=13.3, lng_min=77.3, lng_max=77.9)
HTTP_TIMEOUT_S = 8.0
USER_AGENT = "mallehaadi-hackathon"

# ---- External endpoints ----
OSRM_BASE = "https://routing.openstreetmap.de/routed-foot/route/v1/foot"
ORS_URL = "https://api.openrouteservice.org/v2/directions/foot-walking/geojson"
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"

# ---- Weather ----
WEATHER_TZ = "Asia/Kolkata"
WEATHER_CACHE_TTL_S = 600
WEATHER_DEDUPE_DECIMALS = 2          # ~1.1 km
SAMPLE_SPACING_M = 500
HIST_WEATHER_MAX_DAYS = 31
# precipitation mm/h exposure thresholds
RAIN_MODERATE_MM = 2.5
RAIN_HEAVY_MM = 7.5

# ---- Segment decision rules (single place) ----
SEGMENT_LENGTH_M = 500.0
MIN_TAIL_SEGMENT_M = 50.0
REPORT_MATCH_M = 40.0                # hazard reports must be this close to the segment
COVERAGE_RADIUS_M = 100.0            # passable observation covers a segment within this radius
HISTORICAL_MATCH_M = 150.0
FRESH_MAX_MIN = 3 * 60
AGING_MAX_MIN = 12 * 60
CRITICAL_CATEGORIES = {"flooding", "blocked_pedestrian_path", "fallen_tree", "open_manhole", "underpass_obstruction"}
UNDERPASS_MATCH_M = 60.0
UNDERPASSES_FILE = DATA_DIR / "underpasses.json"
MAX_SIM_SCENARIOS = 6
CRITICAL_WATERLOGGING_SEVERITY = "high"   # waterlogging is critical only at this severity
INDEPENDENT_REPORTS_FOR_CREDIBLE = 2
COVERAGE_CLEAR_FRACTION = 0.6
NET_VERIFY_THRESHOLD = 2
SCORE_DISTANCE_WEIGHT = 0.1
MAX_REMEMBERED_JOURNEYS = 50
MAX_REASSESS_JOURNEYS = 12          # most recent journeys re-assessed per event / reset
JOURNEY_DEPARTURE_BUCKET_MIN = 30
AREA_MATCH_M = 3000.0
SEVERITY_RANK = {"low": 0, "medium": 1, "high": 2}

COVERAGE_POLICY = (f"CLEAR requires fresh (<= {FRESH_MAX_MIN // 60} h) passable ground observations within "
                   f"{int(COVERAGE_RADIUS_M)} m covering at least {int(COVERAGE_CLEAR_FRACTION * 100)}% of the route length, "
                   "and no UNCERTAIN or BLOCKED segment. Weather and historical risk never change a status to or from CLEAR.")

REASSESS_RADIUS_M = 300.0
REASSESS_CONCURRENCY = 4

# ---- Route eligibility / ranking (Task 1). Ranking heuristics, NOT probabilities of flooding. ----
# A route is eligible unless it is BLOCKED (credible critical obstruction) or UNCERTAIN (unconfirmed hazard report on it).
# UNKNOWN ground conditions (no recent reports) stay eligible and are disclosed as limited evidence.
# Seconds added to a route's ranking score per 500 m segment, by forecast rain exposure at the ETA.
# Missing (unknown) weather adds nothing: it is disclosed as missing evidence rather than guessed.
RANK_PENALTY_EXPOSED_S = {"moderate": 15.0, "heavy": 45.0, "extreme": 45.0}
# Extra seconds when that segment also has a historical flood record or a documented vulnerable underpass within HISTORICAL_MATCH_M.
RANK_PENALTY_VULNERABLE_S = {"moderate": 240.0, "heavy": 600.0, "extreme": 600.0}

# ---- AI-assisted report verification (Tasks 2-3). All values are initial engineering parameters; override via env. ----
def _f(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return float(default)


VERIFY_REPORTS = os.getenv("VERIFY_REPORTS", "1") == "1"                       # run the verification pipeline after a report is created
VERIFY_SIMILAR_RADIUS_M = _f("VERIFY_SIMILAR_RADIUS_M", 300.0)                 # nearby-report search radius
VERIFY_SIMILAR_WINDOW_MIN = _f("VERIFY_SIMILAR_WINDOW_MIN", 120.0)             # two-hour recency window between two reports
VERIFY_MIN_INDEPENDENT_OTHERS = int(_f("VERIFY_MIN_INDEPENDENT_OTHERS", 1))    # independent OTHER contributors needed (the submitter is the first source)
VERIFY_COUNT_ANONYMOUS = os.getenv("VERIFY_COUNT_ANONYMOUS", "0") == "1"       # reports with no client id: identity unknown, so not counted as independent by default
VERIFY_VISION_MIN_CONFIDENCE = _f("VERIFY_VISION_MIN_CONFIDENCE", 0.4)         # below this the image result is INCONCLUSIVE
VERIFY_VISION_STRONG_CONFIDENCE = _f("VERIFY_VISION_STRONG_CONFIDENCE", 0.6)   # needed to treat the image as supporting / contradicting
VERIFY_WEATHER_RECENT_HOURS = int(_f("VERIFY_WEATHER_RECENT_HOURS", 6))        # hours of precipitation before the report time
VERIFY_WEATHER_FORECAST_HOURS = int(_f("VERIFY_WEATHER_FORECAST_HOURS", 2))    # hours after the report time
VERIFY_RAIN_SUPPORT_MM = _f("VERIFY_RAIN_SUPPORT_MM", 1.0)                     # precipitation (mm) in either window that counts as supporting rain context
VERIFY_NO_RAIN_MM = _f("VERIFY_NO_RAIN_MM", 0.1)                               # below this in BOTH windows (with complete data) the weather does not support a water report
VERIFY_CAPTURED_AT_MAX_AGE_MIN = _f("VERIFY_CAPTURED_AT_MAX_AGE_MIN", 180.0)   # a client-supplied capture time older than this is not used as the report time
VERIFY_WEATHER_TIMEOUT_S = _f("VERIFY_WEATHER_TIMEOUT_S", 8.0)
