# MalleHaadi API Contract v2 (supersedes conflicting parts of API_CONTRACT.md; everything not mentioned stays as in v1)

Backend `http://localhost:8010` (8000 is another project on this machine), frontend `http://localhost:5173`. All times ISO-8601 UTC unless noted (weather times from Open-Meteo are requested with `timezone=Asia/Kolkata` and returned as local naive strings + `utc_offset_seconds`; keep both). Missing values are `null`, never 0. Swagger at `/docs`.

## Changed shared enums
```
RouteStatus   "CLEAR" | "BLOCKED" | "UNCERTAIN" | "UNKNOWN"
Category      "waterlogging" | "flooding" | "fallen_tree" | "damaged_footpath" | "road_obstruction" | "open_manhole" | "other"
ReportStatus  "UNVERIFIED" | "AI_ANALYZED" | "COMMUNITY_CORROBORATED" | "DISPUTED" | "EXPIRED"
LocationSource "gps" | "map" | "search" | "seed"
Provider      "ors" | "osrm" | "demo-fallback"       // routing provider actually used
```
Old categories (flooded_path, blocked_road, debris) are removed everywhere (seed data too).

## Report (v2)
```
Report {
  id, category: Category, severity: Severity, latitude, longitude, description: string,
  image_url: string|null, image_sha256: string|null, duplicate_of: string|null,   // duplicate image hash => flagged, still stored, never double counted as independent evidence
  analysis: ImageAnalysis|null,
  created_at, captured_at: string|null,                 // client-reported capture time (untrusted)
  location_source: LocationSource,                     // how the user chose the coordinates; photo EXIF/GPS is NOT verified
  source: "community"|"seed_demo",
  status: ReportStatus,                                // derived: EXPIRED if >12h; DISPUTED if net disputes>=2; COMMUNITY_CORROBORATED if net verifies>=2; AI_ANALYZED if analysis present; else UNVERIFIED
  verify_count, dispute_count,
  observation: "hazard"|"passable",
  area: string|null,                                   // nearest known Bengaluru area name (backend nearest-gazetteer, <=3km) else null
  kind: "current_report"
}
```
ImageAnalysis (v1 fields kept) gains `visible_evidence: string[]`, `limitations: string[]` (always states: not proof of authenticity or location, no depth estimate, cannot declare a path safe). `is_fallback:true` => labelled demo mode.

## Geocoding / places
- `GET /api/v1/geocode?q=Yeshwanthpur&limit=6` → `{ query, results: [ { id, name, display_name, latitude, longitude, area: string|null, source: "open-meteo"|"nominatim"|"gazetteer", is_approximate: boolean } ], provider_status: { provider, ok, error: string|null } }`. Restrict to Bengaluru bbox (lat 12.7-13.3, lng 77.3-77.9). Order: Open-Meteo geocoding (https://geocoding-api.open-meteo.com/v1/search), then Nominatim (viewbox Bengaluru, `User-Agent: rainroute-hackathon`, 1 req/s) if empty, then the built-in gazetteer (below) with `is_approximate:true`. Cache results.
- `GET /api/v1/places/popular` → `{ origin_default: Place, places: Place[] }` where `Place = { id, name, latitude, longitude, area, is_approximate }`. Gazetteer includes: BMSIT (default origin; BMS Institute of Technology, Yelahanka — verify via geocoder at startup, fallback constant 13.1337, 77.5683 marked approximate), Yelahanka, Yeshwanthpur, Hebbal, Jakkur, Mathikere, Rajajinagar, Malleshwaram, Majestic, MG Road, Indiranagar, Koramangala, HSR Layout, BTM Layout, Electronic City, Whitefield, Marathahalli, Bellandur, Sarjapur Road, Banashankari, Jayanagar, Vijayanagar, Peenya, Kengeri, KR Puram, Silk Board, Varthur. Coordinates = well-known area centres, `is_approximate:true`.

## Routing + journey
- `GET /api/v1/routes?start_lat&start_lng&end_lat&end_lng` → `{ routes: RouteGeometry[], provider: Provider, provider_note: string|null }`. Provider order: OpenRouteService `foot-walking` with `alternative_routes` if `ORS_API_KEY` set (POST https://api.openrouteservice.org/v2/directions/foot-walking/geojson) → public OSRM foot (alternatives=true) → flagged synthetic (`demo-fallback`). Synthetic/derived alternatives carry `source:"demo-fallback"` per route; the UI must label them. Bbox for coordinates now lat 12.7–13.3, lng 77.3–77.9.
- `POST /api/v1/routes/evaluate` request `{ start: LatLng, end: LatLng, start_name?: string, end_name?: string, departure_time?: ISO string (default now) }` → `EvaluationResponse`:
```
EvaluationResponse {
  journey_id: string, evaluated_at: string, departure_time: string,
  start: LatLng, end: LatLng, start_name: string|null, end_name: string|null,
  provider: Provider, provider_note: string|null,
  routes: EvaluatedRoute[], recommended_route_id: string|null, no_safe_recommendation: boolean,
  recommendation_summary: string,                      // plain-language why selected / why none
  weather: Weather                                     // Weather at the start point (v1 shape, + grid)
}
EvaluatedRoute {
  id, label, distance_m, duration_s, coordinates: [[lat,lng],...], source: "ors"|"osrm"|"demo-fallback",
  status: RouteStatus, recommended: boolean, rank: number|null, score: number|null,
  reasons: string[], evidence_freshness: string,
  segments: Segment[],
  route_weather: RouteWeather,                         // weather EXPOSURE, separate from ground condition
  coverage: { covered_fraction: number, policy: string },  // fraction of route length with fresh ground observation
  evidence_summary: { fresh_reports, stale_reports, historical_hotspots, unverified_reports, corroborated_reports, newest_evidence_at: string|null }
}
Segment {
  id: string, index: number, start_distance_m: number, end_distance_m: number, length_m: number,
  coordinates: [[lat,lng],...],                        // sub-polyline for this section (~500 m target; shorter last)
  eta: string,                                         // expected arrival at segment start (departure + cumulative duration)
  status: RouteStatus, explanation: string,            // human readable decision (always present)
  weather: SegmentWeather|null,
  evidence: Evidence[]
}
Evidence {                                              // common normalized structure
  type: "ground_report"|"vision"|"historical"|"weather",
  ref_id: string, title: string, kind: "current_report"|"historical"|"weather",
  effect: "blocks"|"raises_concern"|"supports_clear"|"informational"|"ignored_stale"|"ignored_duplicate",
  severity: Severity|null, status: ReportStatus|null,
  distance_to_segment_m: number|null, age_minutes: number|null,
  freshness: "fresh"|"aging"|"stale"|"historical"|"forecast",
  source: string, location_quality: string,            // e.g. "user-selected via gps (unverified)"
  latitude: number|null, longitude: number|null, detail: string
}
SegmentWeather { sample_id, expected_time: string, precipitation_mm: number|null, rain_mm: number|null, precipitation_probability_pct: number|null, temperature_c: number|null, weather_code: number|null, wind_kmh: number|null, humidity_pct: number|null, exposure: "none"|"light"|"moderate"|"heavy"|"unknown" }
RouteWeather {
  source: "open-meteo", is_live: boolean, fetched_at: string, sample_spacing_m: 500,
  note: "Weather model grid cells are ~km scale; sampling every ~500 m does not give 500 m rain resolution.",
  samples: [ { id, index, distance_along_m, eta, requested: {lat,lng}, returned: {lat,lng,elevation_m: number|null}, grid_cell_key: string, current: {...}, expected: SegmentWeather } ],
  grid_groups: [ { grid_cell_key, returned: {lat,lng}, sample_ids: string[] } ],
  exposure: { level: "none"|"light"|"moderate"|"heavy"|"unknown", max_precipitation_mm, max_probability_pct, wettest_sample_id: string|null },
  api_status: ApiStatus
}
ApiStatus { ok: boolean, http_status: number|null, latency_ms: number|null, requested_points: number, deduplicated_points: number, error: string|null }
```
- `GET /api/v1/assessment/{journey_id}` → latest `EvaluationResponse` for that journey (404 if unknown; keep last 50 journeys in memory).
- Journey ids are returned by evaluate; re-evaluating the same start/end/ departure bucket reuses the id.

## Decision rules (deterministic, constants in app/config.py, explained in every `explanation`)
Evidence-to-segment matching: report within 40 m of segment polyline (`REPORT_MATCH_M`), historical within 150 m. Freshness: fresh ≤3 h, aging ≤12 h, stale >12 h (ignored, `ignored_stale`). Duplicate image hash ⇒ `ignored_duplicate` (not independent). Critical categories: flooding, road_obstruction, fallen_tree, open_manhole, and waterlogging with severity high. "Credible" = status COMMUNITY_CORROBORATED, OR ≥2 independent (distinct image hash/ distinct report) fresh critical reports on the segment.
Per segment:
1. BLOCKED: credible fresh critical hazard report on segment (not DISPUTED/EXPIRED).
2. UNCERTAIN: any fresh/aging hazard report (incl. an unverified photo, AI-analysed or not) of any severity, OR conflicting evidence (hazard + passable, or DISPUTED report), OR a single fresh critical report that is not yet credible.
3. CLEAR: a fresh non-disputed `observation:"passable"` report within the coverage radius (100 m of the segment) and no hazard evidence. (Weather exposure and historical vulnerability never change CLEAR to BLOCKED; historical hotspot + no fresh ground evidence ⇒ UNKNOWN with explanation.)
4. UNKNOWN: everything else (no/insufficient/stale evidence). Heavy rain alone ⇒ stays UNKNOWN, never BLOCKED. Historical alone ⇒ UNKNOWN.
Route aggregation: any BLOCKED ⇒ BLOCKED; else any UNCERTAIN ⇒ UNCERTAIN; else CLEAR only if segments with CLEAR evidence cover ≥ `COVERAGE_CLEAR_FRACTION` (0.6) of route length and no segment is UNCERTAIN/BLOCKED (documented in `coverage.policy`); else UNKNOWN.
Recommendation: only CLEAR routes eligible, rank by `duration_s + 0.1*distance_m`; BLOCKED excluded; UNCERTAIN/UNKNOWN never recommended. None ⇒ `recommended_route_id:null`, `no_safe_recommendation:true`, summary explains per-route why (e.g. "Route A UNKNOWN: only 12% of the route has recent ground observations").

## Weather collection (Open-Meteo; all real calls, cached 10 min server-side)
Variables: current `temperature_2m,precipitation,rain,weather_code,wind_speed_10m,relative_humidity_2m`; hourly `temperature_2m,precipitation,rain,precipitation_probability,weather_code,wind_speed_10m,relative_humidity_2m`; `forecast_days=2`, `timezone=Asia/Kolkata`. Multi-coordinate batch requests (comma-separated lat/lng); dedupe near-identical requested points (round to 0.01°) before calling; preserve requested vs returned coordinates and units from the response.
- `GET /api/v1/weather?lat&lng` → Weather v1 shape plus `grid: { requested:{lat,lng}, returned:{lat,lng,elevation_m}, grid_cell_key }`, `units: object`, `timezone`, `utc_offset_seconds`. Fallback keeps `is_live:false`.
- `GET /api/v1/weather/locations` → `{ locations: [ { id, name, area, latitude, longitude, is_default_origin: boolean } ] }` (~14 sampling locations across Bengaluru incl. BMSIT/Yelahanka, Hebbal, Yeshwanthpur, Rajajinagar, Majestic, MG Road, Indiranagar, Koramangala, HSR, Silk Board, Bellandur, Whitefield, Electronic City, Kengeri).
- `GET /api/v1/weather/collection?refresh=false` → real collected data:
```
{ collected_at, is_live, source:"open-meteo", kind:"forecast_model", timezone, units: {...as returned},
  api_status: ApiStatus + { url: string },            // request URL WITHOUT secrets
  freshness_minutes: number, cache_hit: boolean,
  points: [ { id, name, area, requested:{lat,lng}, returned:{lat,lng,elevation_m}, grid_cell_key,
              current: { time, temperature_2m, precipitation, rain, weather_code, wind_speed_10m, relative_humidity_2m, summary: string },   // any field null if missing
              hourly: [ { time, temperature_2m, precipitation, rain, precipitation_probability, weather_code, wind_speed_10m, relative_humidity_2m } ],  // next 24 h
              rain_level: "none"|"light"|"moderate"|"heavy"|"unknown" } ],
  grid_groups: [ { grid_cell_key, returned:{lat,lng}, point_ids: string[], point_names: string[] } ],   // locations resolving to the same grid cell
  summary: { avg_temperature_c, max_precipitation_mm, max_probability_pct, wettest_point_id, points_with_rain } }
```
- `GET /api/v1/weather/history?lat&lng&start_date&end_date` (default: last 7 days ending 6 days ago… i.e. archive lag-safe) → Open-Meteo archive API (https://archive-api.open-meteo.com/v1/archive) `{ source:"open-meteo-archive", kind:"historical_reanalysis", requested, returned, timezone, units, hourly: [...], daily_totals: [ {date, precipitation_sum_mm|null} ], api_status }`. Clearly NOT live observation and NOT flood evidence.

## Historical flood intelligence (independent of live weather)
Dataset file `backend/app/data/historical_locations.json` (list of records) + `last_updated`. Record:
```
HistoricalLocation { id, name, latitude, longitude, area, hazard_type: "lake_overflow"|"road_waterlogging"|"underpass_flooding"|"stormwater_drain_overflow"|"residential_inundation"|"other",
  historical_period: string, risk_level: "high"|"medium"|"low"|"unclassified", description,
  source_name, source_url: string|null, source_year: number|null,
  coordinate_quality: "approximate_area_centre"|"approximate_landmark"|"precise",
  confidence_note: string, is_illustrative: boolean, kind: "historical", last_updated: string }
```
No invented URLs/years/counts: unverified = `source_url:null`, `risk_level:"unclassified"` or `is_illustrative:true`.
- `GET /api/v1/historical-locations?area=&hazard_type=&risk_level=` → `{ locations, total, last_updated, disclaimer }`
- `GET /api/v1/historical-locations/summary` → `{ total, last_updated, by_area: {name:count}, by_hazard_type: {...}, by_risk_level: {...}, by_coordinate_quality: {...}, with_source_url: number, areas: string[], hazard_types: string[], risk_levels: string[], disclaimer }` (route registered BEFORE `/{id}`)
- `GET /api/v1/historical-locations/{id}` → record (404).

## Reports
- `GET /api/v1/reports?lat&lng&radius_km&limit&category&status&area` → `{ reports, total }`; `GET /api/v1/reports/{id}` → Report (404).
- `GET /api/v1/reports/stats` → `{ total, by_category, by_status, by_area, last_24h, with_images, generated_at }` (registered before `/{id}`).
- `POST /api/v1/reports` **multipart/form-data**: fields `category`, `latitude`, `longitude`, `description` (optional), `location_source` (gps|map|search), `severity` (optional), `observation` (optional, default hazard), `captured_at` (optional), `image` (file, optional; jpeg/png/webp ≤8 MB). JSON body (v1 shape) still accepted. Pipeline: validate → sha256 → duplicate flag → store file → vision analysis (Anthropic only if `ANTHROPIC_API_KEY`, else labelled demo fallback) → status derivation → store → broadcast `report.created` (+ `hazard.detected`) → match to remembered journeys → re-evaluate affected → broadcast `route.alert` on /ws/reports and `assessment.updated` on /ws/routes/{journey_id}. Returns 201 Report. 422 for out-of-bbox coordinates.
- `POST /api/v1/reports/analyze` kept (multipart `image` → `{image_url, analysis}`).
- `POST /api/v1/reports/{id}/verify` and `POST /api/v1/reports/{id}/dispute` (no body needed; old body `{action}` on /verify still accepted) → Report. Broadcast `report.verified` / `report.disputed` + `report.updated`; re-evaluate affected journeys.

## WebSockets
- `/ws/reports` as v1 (events: connection.ready, report.created, report.updated, report.verified, report.disputed, hazard.detected, route.alert, state.reset). Event data always includes the full `report` where relevant.
- `/ws/routes/{journey_id}`: sends `connection.ready` then `assessment.updated` `{ journey_id, reason: "report.created"|"report.verified"|"report.disputed"|"report.updated"|"state.reset", changed_route_ids: string[], assessment: EvaluationResponse }` whenever reassessment of that journey changes anything. Unknown journey id ⇒ close 4404.
- Frontend: on `/ws/reports` report events refresh reports; the Explore page subscribes to `/ws/routes/{journey_id}` for the active journey (and falls back to re-calling evaluate on `route.alert`/`report.*`).

## Demo seed (labelled `seed_demo`)
Default journey BMSIT → Yeshwanthpur (and a few passable seeds on the OSRM geometry like v1) so Route A can reach CLEAR (≥60% coverage) with passable seed observations; a stale high waterlogging seed; a medium seed near Bellandur. With the new rules: one fresh waterlogging photo on a CLEAR route ⇒ UNCERTAIN (not BLOCKED); after 2 verifies ⇒ COMMUNITY_CORROBORATED ⇒ BLOCKED. Seed positions are fixed coordinates; backend agent verifies against the real route geometry and documents the coordinates for the demo. `POST /api/v1/demo/reset` kept.

## Config / env
`ORS_API_KEY` (optional), `ANTHROPIC_API_KEY` (optional), `VISION_MODEL`, `CORS_ORIGINS`, `PORT`. Health: `/api/v1/health` returns `{status, time, routing_provider: "ors"|"osrm", vision_provider: "anthropic"|"demo-fallback", weather_provider:"open-meteo", geocoder: "open-meteo+nominatim", ws_clients, reports, journeys}`.
