from typing import Annotated, Any, Literal, Optional
from pydantic import BaseModel, BeforeValidator, Field

Severity = Literal["low", "medium", "high"]
Category = Literal["waterlogging", "flooding", "fallen_tree", "damaged_footpath", "blocked_pedestrian_path",
                   "open_manhole", "underpass_obstruction", "other"]


def _alias_category(v):
    """v3: road_obstruction is still accepted on input and stored as blocked_pedestrian_path."""
    return "blocked_pedestrian_path" if v == "road_obstruction" else v


CategoryIn = Annotated[Category, BeforeValidator(_alias_category)]
ReportStatus = Literal["UNVERIFIED", "AI_ANALYZED", "COMMUNITY_CORROBORATED", "DISPUTED", "EXPIRED"]
RouteStatus = Literal["CLEAR", "BLOCKED", "UNCERTAIN", "UNKNOWN"]
LocationSource = Literal["gps", "map", "search", "seed"]
Provider = Literal["graphhopper", "ors", "osrm", "demo-fallback"]
Exposure = Literal["none", "light", "moderate", "heavy", "extreme", "unknown"]
DataMode = Literal["live", "cached", "partial", "fallback"]

LIMITATIONS = [
    "Photo analysis is not proof of authenticity or location.",
    "No water depth estimate is possible from a photo.",
    "Photo analysis cannot declare a path safe.",
]
DISCLAIMER = ("Photo analysis cannot determine water depth or confirm that a path is safe. "
              "Use your own judgement and local guidance.")


class LatLng(BaseModel):
    lat: float
    lng: float


class ImageAnalysis(BaseModel):
    hazard_detected: bool
    category: CategoryIn
    severity: Severity
    confidence: float = Field(ge=0, le=1)
    description: str
    recommended_action: str
    provider: str
    is_fallback: bool
    disclaimer: str = DISCLAIMER
    visible_evidence: list[str] = []
    limitations: list[str] = LIMITATIONS
    # v6: optional structured observations (None = the model did not say; never defaulted to False)
    water_accumulation_visible: Optional[bool] = None
    path_obstructed: Optional[bool] = None
    inconclusive: bool = False


VisualStatus = Literal["SUPPORTS_REPORT", "DOES_NOT_SUPPORT_REPORT", "INCONCLUSIVE", "UNAVAILABLE"]
EvidenceStatus = Literal["SUPPORTS_REPORT", "DOES_NOT_SUPPORT_REPORT", "INSUFFICIENT_DATA"]
CommunityStatus = Literal["CORROBORATED", "CONFLICTING", "NOT_CORROBORATED"]
AssessmentStatus = Literal["AI_SUPPORTED", "COMMUNITY_CORROBORATED", "INCONCLUSIVE", "CONTRADICTED", "NEEDS_REVIEW"]
AssessmentState = Literal["not_requested", "pending", "complete", "failed"]
ASSESSMENT_DISCLAIMER = ("AI-assisted assessment. It does not authenticate the photograph, its capture time or its location, "
                         "does not establish that a path is safe, and is not human verification. Community votes (the report "
                         "status) are tracked separately.")


class VisualAssessment(BaseModel):
    status: VisualStatus
    reported_category: str
    detected_hazard: Optional[str] = None
    category_match: Optional[bool] = None
    water_accumulation_visible: Optional[bool] = None
    path_obstructed: Optional[bool] = None
    confidence: Optional[float] = Field(default=None, ge=0, le=1)       # model-reported visual confidence; not authenticity
    severity_estimate: Optional[Severity] = None
    explanation: str
    limitations: list[str] = []
    provider: Optional[str] = None
    is_fallback: bool = False
    image_sha256: Optional[str] = None
    analyzed_at: Optional[str] = None


class WeatherAssessment(BaseModel):
    status: EvidenceStatus
    relevance: Literal["relevant", "not_determining"] = "relevant"
    observed_at: Optional[str] = None
    observed_at_basis: Optional[str] = None
    recent_window_hours: Optional[int] = None
    recent_precipitation_mm: Optional[float] = None            # None = no data (never 0 by default)
    recent_hours_with_data: Optional[int] = None
    recent_hours_missing: Optional[int] = None
    forecast_window_hours: Optional[int] = None
    forecast_max_precipitation_mm: Optional[float] = None
    forecast_max_probability_pct: Optional[float] = None
    data_from: Optional[str] = None                            # first / last hourly timestamp used (UTC)
    data_to: Optional[str] = None
    grid_latitude: Optional[float] = None
    grid_longitude: Optional[float] = None
    grid_elevation_m: Optional[float] = None
    distance_to_grid_m: Optional[float] = None
    source: str = "open-meteo"
    fetched_at: Optional[str] = None
    error: Optional[str] = None
    explanation: str
    limitations: list[str] = []


class SimilarReport(BaseModel):
    report_id: str
    relation: Literal["corroborating", "duplicate_image", "same_contributor", "unattributed", "older", "expired", "conflicting"]
    distance_m: float
    minutes_apart: float
    category: str
    observation: str
    status: str
    via_underpass_id: Optional[str] = None
    note: str = ""


class CommunityAssessment(BaseModel):
    status: CommunityStatus
    similar_reports: int = 0                    # recent, nearby, same-kind reports (any contributor), excluding this one
    independent_contributors: int = 0           # distinct OTHER contributors among them (no duplicate images, no repeats by the submitter)
    duplicate_images: int = 0
    same_contributor_repeats: int = 0
    unattributed_reports: int = 0
    conflicting_reports: int = 0
    older_reports: int = 0
    expired_reports: int = 0
    human_verified_similar: int = 0             # similar reports that the community has itself voted CORROBORATED
    radius_m: float
    window_minutes: float
    required_independent_contributors: int
    underpass_id: Optional[str] = None
    reports: list[SimilarReport] = []
    explanation: str


class ReportAssessment(BaseModel):
    assessment_status: AssessmentStatus
    assessed_at: str
    visual_assessment: VisualAssessment
    weather_assessment: WeatherAssessment
    community_assessment: CommunityAssessment
    explanation: str
    reasons: list[str] = []
    disclaimer: str = ASSESSMENT_DISCLAIMER
    pipeline_version: str = "1"


class Report(BaseModel):
    id: str
    category: CategoryIn
    severity: Severity
    latitude: float
    longitude: float
    description: str
    image_url: Optional[str] = None
    image_sha256: Optional[str] = None
    duplicate_of: Optional[str] = None
    analysis: Optional[ImageAnalysis] = None
    created_at: str
    captured_at: Optional[str] = None
    location_source: LocationSource = "map"
    source: Literal["community", "seed_demo", "simulation"]
    status: ReportStatus = "UNVERIFIED"
    verify_count: int = 0
    dispute_count: int = 0
    observation: Literal["hazard", "passable"] = "hazard"
    area: Optional[str] = None
    kind: Literal["current_report"] = "current_report"
    assessment: Optional["ReportAssessment"] = None            # AI-assisted evidence assessment; separate from community votes (status)
    assessment_state: AssessmentState = "not_requested"
    client_id: Optional[str] = Field(default=None, exclude=True)   # session identity; NEVER serialised
    voters: dict[str, str] = Field(default_factory=dict, exclude=True)   # client_id -> "verify"|"dispute"; one voice per person, never serialised


class ReportCreate(BaseModel):
    category: CategoryIn
    severity: Optional[Severity] = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    description: str = Field(default="", max_length=2000)
    image_url: Optional[str] = None
    analysis: Optional[ImageAnalysis] = None
    observation: Literal["hazard", "passable"] = "hazard"
    location_source: Literal["gps", "map", "search"] = "map"
    captured_at: Optional[str] = None
    client_id: Optional[str] = Field(default=None, min_length=16, max_length=128)


class VerifyBody(BaseModel):
    action: Optional[Literal["verify", "dispute"]] = None


class HistoricalLocation(BaseModel):
    id: str
    name: str
    latitude: float
    longitude: float
    area: Optional[str] = None
    hazard_type: Literal["lake_overflow", "road_waterlogging", "underpass_flooding",
                         "stormwater_drain_overflow", "residential_inundation", "other"]
    historical_period: str
    risk_level: Literal["high", "medium", "low", "unclassified"]
    description: str
    source_name: str
    source_url: Optional[str] = None
    source_year: Optional[int] = None
    coordinate_quality: Literal["approximate_area_centre", "approximate_landmark", "precise"]
    confidence_note: str
    is_illustrative: bool
    kind: Literal["historical"] = "historical"
    last_updated: str


# ---------- weather ----------
class Coord(BaseModel):
    lat: float
    lng: float


class ReturnedCoord(BaseModel):
    lat: float
    lng: float
    elevation_m: Optional[float] = None


class ApiStatus(BaseModel):
    useful_data: Optional[bool] = None
    ok: bool
    http_status: Optional[int] = None
    latency_ms: Optional[float] = None
    requested_points: int = 0
    deduplicated_points: int = 0
    error: Optional[str] = None


class CollectionApiStatus(ApiStatus):
    url: str = ""


class WeatherCurrent(BaseModel):
    precipitation_mm: Optional[float] = None
    rain_mm: Optional[float] = None
    temperature_c: Optional[float] = None
    humidity_pct: Optional[float] = None
    wind_kmh: Optional[float] = None
    weather_code: Optional[int] = None
    summary: str


class HourlyPoint(BaseModel):
    time: str
    precipitation_mm: Optional[float] = None
    precipitation_probability_pct: Optional[float] = None


class Grid(BaseModel):
    requested: Coord
    returned: Optional[ReturnedCoord] = None
    grid_cell_key: Optional[str] = None


class PeakHour(BaseModel):
    time: str
    mm: float


class Rainfall(BaseModel):
    next_1h_mm: Optional[float] = None
    next_3h_mm: Optional[float] = None
    next_6h_mm: Optional[float] = None
    next_24h_mm: Optional[float] = None
    max_probability_pct_24h: Optional[float] = None
    peak_hour: Optional[PeakHour] = None
    intensity_now: Exposure = "unknown"


class Provenance(BaseModel):
    provider: Literal["open-meteo"] = "open-meteo"
    data_mode: DataMode
    collected_at: str
    forecast_time: Optional[str] = None
    last_successful_update: Optional[str] = None
    freshness_minutes: Optional[float] = None
    cache_ttl_s: int
    cache_hit: bool
    api_status: "CollectionApiStatus"
    locations_total: int
    locations_ok: int
    locations_failed: list[str] = []
    note: Optional[str] = None


class Weather(BaseModel):
    source: Literal["open-meteo", "demo-fallback"]
    is_live: bool
    fetched_at: str
    latitude: float
    longitude: float
    current: WeatherCurrent
    forecast_hourly: list[HourlyPoint]
    rain_level: Exposure
    note: Optional[str] = None
    grid: Optional[Grid] = None
    units: dict[str, Any] = {}
    timezone: Optional[str] = None
    utc_offset_seconds: Optional[int] = None
    rainfall: Optional[Rainfall] = None
    provenance: Optional[Provenance] = None


class SegmentWeather(BaseModel):
    sample_id: str
    expected_time: Optional[str] = None
    precipitation_mm: Optional[float] = None
    rain_mm: Optional[float] = None
    precipitation_probability_pct: Optional[float] = None
    temperature_c: Optional[float] = None
    weather_code: Optional[int] = None
    wind_kmh: Optional[float] = None
    humidity_pct: Optional[float] = None
    exposure: Exposure = "unknown"


class WeatherSample(BaseModel):
    id: str
    index: int
    distance_along_m: float
    eta: str
    point: Coord                      # extension: the actual route point sampled
    requested: Coord                  # coordinate sent to Open-Meteo for this sample's dedupe group
    returned: Optional[ReturnedCoord] = None
    grid_cell_key: Optional[str] = None
    current: dict[str, Any] = {}
    expected: SegmentWeather


class GridGroup(BaseModel):
    grid_cell_key: str
    returned: Coord
    sample_ids: list[str]


class ExposureSummary(BaseModel):
    level: Exposure
    max_precipitation_mm: Optional[float] = None
    max_probability_pct: Optional[float] = None
    wettest_sample_id: Optional[str] = None


class RouteWeather(BaseModel):
    source: Literal["open-meteo"] = "open-meteo"
    data_mode: DataMode = "fallback"
    is_live: bool
    fetched_at: str
    sample_spacing_m: int = 500
    note: str = ("Weather model grid cells are ~km scale; sampling every ~500 m does not give 500 m rain "
                 "resolution.")
    samples: list[WeatherSample]
    grid_groups: list[GridGroup]
    exposure: ExposureSummary
    api_status: ApiStatus


# ---------- routes ----------
class Step(BaseModel):
    index: int
    instruction: str
    maneuver: str
    modifier: Optional[Literal["left", "right", "slight left", "slight right", "sharp left", "sharp right",
                               "straight", "uturn"]] = None
    road_name: str = ""
    distance_m: float
    duration_s: float
    start_distance_m: float
    location: list[float]
    segment_index: int = 0


class RouteGeometry(BaseModel):
    id: str
    label: str
    distance_m: float
    duration_s: float
    coordinates: list[list[float]]
    source: Provider
    steps: list[Step] = []
    steps_source: Literal["graphhopper", "osrm", "ors", "none"] = "none"
    steps_note: Optional[str] = None


class Evidence(BaseModel):
    type: Literal["ground_report", "vision", "historical", "weather"]
    ref_id: str
    title: str
    kind: Literal["current_report", "historical", "weather"]
    effect: Literal["blocks", "raises_concern", "supports_clear", "informational", "ignored_stale",
                    "ignored_duplicate"]
    severity: Optional[Severity] = None
    status: Optional[ReportStatus] = None
    distance_to_segment_m: Optional[float] = None
    age_minutes: Optional[float] = None
    freshness: Literal["fresh", "aging", "stale", "historical", "forecast"]
    source: str
    location_quality: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    detail: str


class Segment(BaseModel):
    id: str
    index: int
    start_distance_m: float
    end_distance_m: float
    length_m: float
    coordinates: list[list[float]]
    eta: str
    status: RouteStatus
    explanation: str
    weather: Optional[SegmentWeather] = None
    evidence: list[Evidence]


class Coverage(BaseModel):
    covered_fraction: float
    policy: str


class EvidenceSummary(BaseModel):
    fresh_reports: int
    stale_reports: int
    historical_hotspots: int
    unverified_reports: int
    corroborated_reports: int
    newest_evidence_at: Optional[str] = None


class RouteUnderpass(BaseModel):
    underpass_id: str
    name: str
    current_status: str
    distance_to_route_m: float
    distance_along_m: float
    segment_index: int
    affects_eligibility: bool
    effect_explanation: str
    historical_summary: str
    alternative_route_id: Optional[str] = None


class WeatherCov(BaseModel):
    fraction: Optional[float] = None
    samples_with_data: int
    samples_total: int
    freshness_minutes: Optional[float] = None
    definition: str


class HistoricalCov(BaseModel):
    fraction: Optional[float] = None
    records_nearby: int
    underpasses_nearby: int
    definition: str


class GroundCov(BaseModel):
    fraction: float
    fresh_observation_count: int
    definition: str


class FreshnessCov(BaseModel):
    newest_evidence_at: Optional[str] = None
    newest_age_minutes: Optional[float] = None
    fresh_count: int
    aging_count: int
    stale_count: int


class VerificationCov(BaseModel):
    corroborated: int
    unverified: int
    disputed: int
    ai_analysed: int
    fallback_analysed: int


class ConflictsCov(BaseModel):
    count: int
    segment_indices: list[int]


class UnobservedCov(BaseModel):
    length_m: float
    fraction: float
    segment_indices: list[int]


class EvidenceCoverage(BaseModel):
    weather: WeatherCov
    historical: HistoricalCov
    ground_observation: GroundCov
    freshness: FreshnessCov
    verification: VerificationCov
    conflicts: ConflictsCov
    unobserved: UnobservedCov


class EvaluatedRoute(RouteGeometry):
    status: RouteStatus
    recommended: bool
    rank: Optional[int] = None
    score: Optional[float] = None
    reasons: list[str]
    evidence_freshness: str
    segments: list[Segment]
    route_weather: RouteWeather
    coverage: Coverage
    evidence_summary: EvidenceSummary
    underpasses: list[RouteUnderpass] = []
    evidence_coverage: Optional[EvidenceCoverage] = None
    # v6: eligibility and evidence disclosure (additive; status semantics are unchanged)
    eligible: bool = False
    ineligible_reason: Optional[str] = None
    limited_evidence: bool = False
    missing_evidence: list[str] = []
    warnings: list[str] = []
    risk_penalty_s: Optional[float] = None


class EvaluateRequest(BaseModel):
    start: LatLng
    end: LatLng
    start_name: Optional[str] = None
    end_name: Optional[str] = None
    departure_time: Optional[str] = None


class EvaluationResponse(BaseModel):
    journey_id: str
    evaluated_at: str
    departure_time: str
    start: LatLng
    end: LatLng
    start_name: Optional[str] = None
    end_name: Optional[str] = None
    provider: Provider
    provider_note: Optional[str] = None
    routes: list[EvaluatedRoute]
    recommended_route_id: Optional[str] = None
    no_safe_recommendation: bool
    recommendation_summary: str
    weather: Weather
    simulated: bool = False
    recommendation_basis: Optional[Literal["ground_evidence", "limited_evidence"]] = None
    limited_evidence: bool = False
    missing_evidence: list[str] = []


class RoutesResponse(BaseModel):
    routes: list[RouteGeometry]
    provider: Provider
    provider_note: Optional[str] = None


# ---------- weather collection / history ----------
class CollectionCurrent(BaseModel):
    time: Optional[str] = None
    temperature_2m: Optional[float] = None
    precipitation: Optional[float] = None
    rain: Optional[float] = None
    weather_code: Optional[int] = None
    wind_speed_10m: Optional[float] = None
    relative_humidity_2m: Optional[float] = None
    summary: str = "No data"


class CollectionHourly(BaseModel):
    time: str
    temperature_2m: Optional[float] = None
    precipitation: Optional[float] = None
    rain: Optional[float] = None
    precipitation_probability: Optional[float] = None
    weather_code: Optional[int] = None
    wind_speed_10m: Optional[float] = None
    relative_humidity_2m: Optional[float] = None


class CollectionPoint(BaseModel):
    id: str
    name: str
    area: Optional[str] = None
    requested: Coord
    returned: Optional[ReturnedCoord] = None
    grid_cell_key: Optional[str] = None
    current: CollectionCurrent
    hourly: list[CollectionHourly]
    rain_level: Exposure
    ok: bool = False
    rainfall: Rainfall = Rainfall()


class CollectionGridGroup(BaseModel):
    grid_cell_key: str
    returned: Coord
    point_ids: list[str]
    point_names: list[str]


class CollectionSummary(BaseModel):
    avg_temperature_c: Optional[float] = None
    max_precipitation_mm: Optional[float] = None
    max_probability_pct: Optional[float] = None
    wettest_point_id: Optional[str] = None
    points_with_rain: int = 0
    rain_expected_locations: list[dict] = []
    highest_rainfall_location: Optional[dict] = None
    all_dry: bool = False
    windows: dict = {}
    intensity_distribution: dict = {}
    hourly_series: list[dict] = []
    current_estimated: dict = {}


class WeatherCollection(BaseModel):
    collected_at: str
    is_live: bool
    source: Literal["open-meteo"] = "open-meteo"
    kind: Literal["forecast_model"] = "forecast_model"
    timezone: Optional[str] = None
    units: dict[str, Any] = {}
    api_status: CollectionApiStatus
    provenance: Optional[Provenance] = None
    freshness_minutes: Optional[float] = None
    cache_hit: bool
    points: list[CollectionPoint]
    grid_groups: list[CollectionGridGroup]
    summary: CollectionSummary


class WeatherLocation(BaseModel):
    id: str
    name: str
    area: Optional[str] = None
    latitude: float
    longitude: float
    is_default_origin: bool


class DailyTotal(BaseModel):
    date: str
    precipitation_sum_mm: Optional[float] = None


class WeatherHistory(BaseModel):
    source: Literal["open-meteo-archive"] = "open-meteo-archive"
    kind: Literal["historical_reanalysis"] = "historical_reanalysis"
    note: str = "Historical reanalysis data. NOT a live observation and NOT evidence of flooding."
    requested: Coord
    returned: Optional[ReturnedCoord] = None
    timezone: Optional[str] = None
    start_date: str
    end_date: str
    units: dict[str, Any] = {}
    hourly: list[dict[str, Any]]
    daily_totals: list[DailyTotal]
    api_status: ApiStatus


# ---------- underpasses ----------
class UnderpassHistorical(BaseModel):
    period: str
    hazard_type: str
    description: str
    source_name: str
    source_url: Optional[str] = None
    source_year: Optional[int] = None
    confidence_note: str


class UnderpassRecord(BaseModel):
    id: str
    name: str
    type: Literal["road_underpass", "railway_underpass", "pedestrian_subway", "flyover_underside", "other"]
    latitude: float
    longitude: float
    area: Optional[str] = None
    coordinate_quality: Literal["approximate_area_centre", "approximate_landmark", "precise"]
    historical: UnderpassHistorical
    historical_status: Literal["historically_vulnerable"] = "historically_vulnerable"
    alternative_crossing: Optional[str] = None
    pedestrian_use_documented: bool = False
    source_historical_id: Optional[str] = None
    kind: Literal["underpass"] = "underpass"
    last_updated: str


class LastObservation(BaseModel):
    report_id: str
    category: str
    status: ReportStatus
    observed_at: str
    observation: Literal["hazard", "passable"]


class Underpass(UnderpassRecord):
    current_status: Literal["unknown", "possible_waterlogging", "reported_obstructed", "verified_blocked",
                            "recent_clear_observation"] = "unknown"
    current_assessment: str = ""
    last_known_observation: Optional[LastObservation] = None
    nearby_report_ids: list[str] = []
    pedestrian_accessibility: Literal["unverified", "recent_passable_report", "obstruction_reported"] = "unverified"
    weather_note: Optional[str] = None


class UnderpassDetail(Underpass):
    nearby_reports: list[Report] = []


Provenance.model_rebuild()
