# MalleHaadi API Contract v4 (delta on V3/V2/V1; everything not mentioned stays)

Backend `http://localhost:8010`. CHANGED items are breaking for the frontend and are called out.

## 0. Principles
- Historical vulnerability ≠ current flooding. Rainfall at a sampling point ≠ proof a road is flooded. A missing report ⇒ UNKNOWN, never NORMAL.
- Every datum keeps `source`, `timestamp` and `confidence`/`quality` through the whole pipeline.
- Simulation state is isolated from real observations; real state hash must be unchanged by simulation.
- Risk numbers produced by the simulator are a **relative model index in [0,1] from documented, configurable weights — not a probability of flooding**.

## 1. Weather provenance (CHANGED: adds fields; `is_live` kept but redefined)
`GET /weather/collection` and `GET /weather` gain:
```
provenance: {
  provider: "open-meteo",
  data_mode: "live" | "cached" | "partial" | "fallback",
  //  live     = fetched from the API in THIS request (cache miss) and all locations returned usable data
  //  cached   = served from the server cache of a previous successful fetch (also when the API is currently failing: then api_status.ok=false and note says so)
  //  partial  = fresh/cached fetch but some locations had no usable data (see locations_failed)
  //  fallback = no usable data at all (all null; UI must say 'No forecast available', never 'live')
  collected_at: string,              // when we fetched (server clock, UTC ISO)
  forecast_time: string|null,        // provider's forecast reference time (current.time, UTC ISO)
  last_successful_update: string|null,
  freshness_minutes: number|null,
  cache_ttl_s: number, cache_hit: boolean,
  api_status: ApiStatus,             // + `useful_data: boolean` (true only if hourly+current arrays had non-null numbers)
  locations_total: number, locations_ok: number, locations_failed: string[],   // ids
  note: string|null
}
is_live = (data_mode == "live")      // never true for cached/partial/fallback
```
Success of the HTTP call is NOT enough: a location is `ok` only if `current` and ≥1 hourly precipitation value are numeric.
Per `points[]` (and `/weather`) add `rainfall: { next_1h_mm, next_3h_mm, next_6h_mm, next_24h_mm, max_probability_pct_24h, peak_hour: {time, mm}|null, intensity_now: "none"|"light"|"moderate"|"heavy"|"extreme"|"unknown" }` (window sums are null if ANY hour in the window is missing; 0.0 only when all are numeric 0).
Collection `summary` extended: `{ rain_expected_locations: [{id,name,next_24h_mm}], highest_rainfall_location: {id,name,next_24h_mm}|null, all_dry: boolean, windows: {next_1h_mm:{max,mean}, next_3h_mm:{...}, next_6h_mm:{...}, next_24h_mm:{...}}, intensity_distribution: {none,light,moderate,heavy,extreme: number of locations by their max hourly intensity in next 24h, unknown}, hourly_series: [{time, mean_mm, max_mm, max_probability_pct}] (next 24 h, over ok points), avg_temperature_c, current_estimated: {temperature_c, precipitation_mm, summary} }` (`all_dry:true` is a legitimate forecast, NOT a failure).
Intensity classes (mm per hour, documented convention in config): none 0, light <2.5, moderate 2.5–7.5, heavy 7.6–35, extreme >35.
Server keeps the last successful collection; on API failure return it as `cached` with `api_status.ok=false` (age shown); if none exists ⇒ `fallback`. Debug fault injection (only when env `RAINROUTE_DEBUG=1`): `POST /api/v1/debug/weather-failure {enabled: boolean}` forces API failure (for tests).

## 2. Flood records (CHANGED: extended record, new filters, runtime add)
`HistoricalLocation` keeps all v2 fields and adds:
```
locality: string,                      // nearest named area
zone: string|null,                     // one of the target zones (list below) or null
hazard_category: "road_waterlogging"|"lake_overflow"|"stormwater_drain_overflow"|"canal_overflow"|"residential_inundation"|"underpass_flooding"|"drainage_vulnerability"   // `hazard_type` mirrors this value (legacy name kept)
source_organization: string, observation_date: string|null, publication_date: string|null,   // ISO date or 'YYYY-MM' or free period text
confidence_level: "high"|"medium"|"low",
risk_classification: "high"|"medium"|"low"|"unclassified",     // `risk_level` mirrors it; never invented: unclassified unless the source supports a class
verification_status: "source_opened"|"source_snippet_only"|"official_list_entry"|"curated_demo"|"user_added_unverified",
record_type: "documented_incident"|"official_vulnerability_list"|"curated_demo"|"user_added"
```
Target zones (coverage list, NOT a claim each has records): Bellandur, Marathahalli, Sarjapur Road, HSR Layout, Silk Board, Koramangala, BTM Layout, Electronic City, Bommanahalli, Whitefield, KR Puram, Mahadevapura, Hebbal, Yelahanka, Nagawara, Thanisandra, Nagasandra, Peenya, Rajajinagar, Vijayanagar, Jayanagar, Banashankari, JP Nagar, Indiranagar, CV Raman Nagar, Shivajinagar, Majestic, Yeshwanthpur. Zone centres in `backend/app/data/zones.json` (approximate, sourced from the geocoder).
- `GET /historical-locations?zone=&area=&hazard_type=&risk_level=&record_type=&verification_status=&confidence_level=&q=` → `{ locations, total, last_updated, disclaimer }` (`q` matches name/locality/zone).
- `GET /historical-locations/summary` adds `by_zone`, `by_record_type`, `by_verification_status`, `by_confidence_level`, `zones: [{ zone, latitude, longitude, records, highest_risk_classification, hazard_categories: {...}, underpasses, has_documented_incident: boolean, note: "No documented record in this dataset" | null }]` for ALL target zones (zero-record zones included, honestly flagged).
- `POST /historical-locations` (add a record at runtime, validated: name, latitude, longitude inside bbox, hazard_category, description; optional source fields) ⇒ 201 stored in memory + persisted to `backend/app/data/historical_user_added.json`, forced `record_type:"user_added"`, `verification_status:"user_added_unverified"`, `confidence_level:"low"`, `risk_classification:"unclassified"` unless provided; `DELETE /historical-locations/{id}` allowed only for user_added records. WS `/ws/reports` event `historical.created` `{ record }` so open maps update.
- `GET /api/v1/flood/zones` → area-wise hazard summaries: `{ generated_at, zones: [ { zone, centre, historical: { records, by_hazard_category, highest_risk_classification, newest_observation }, underpasses: { total, by_status }, current: { recent_reports (≤12 h), hazard_reports, unverified, corroborated }, weather: { sample_id, distance_km, next_6h_mm|null, data_mode, timestamp }, note: "Historical and current signals are shown separately; no combined flooded-now claim." } ] }`.

## 3. Underpass registry (CHANGED enum)
`Underpass` keeps v3 fields (except `current_status`) and adds:
```
road_or_junction: string,
operational_status: "UNKNOWN"|"NORMAL"|"POSSIBLE_WATERLOGGING"|"WATERLOGGED"|"BLOCKED"|"RECENTLY_CLEARED",
status_source: "community_report"|"seed_demo"|"official"|"none", status_updated_at: string|null, status_basis: string,   // plain-language why
last_community_observation: { report_id, category, observation, report_status, observed_at, source: "community"|"seed_demo" } | null,
recent_reports: ReportSummary[],           // non-stale reports within 60 m (id, category, observation, status, created_at, source)
historical_incidents: [ { period, description, source_name, source_url, source_year, confidence_note } ],   // documented only
historical_vulnerability: { documented: boolean, incident_count: number, note: "Historical vulnerability is not current flooding." }
```
Status rules (60 m, non-stale = ≤12 h; fresh = ≤3 h): `BLOCKED` credible (corroborated or ≥2 independent) fresh critical obstruction (underpass_obstruction/blocked_pedestrian_path/fallen_tree/open_manhole, or flooding high corroborated that makes it impassable); `WATERLOGGED` credible fresh waterlogging/flooding; `POSSIBLE_WATERLOGGING` any fresh unverified waterlogging/flooding report or unverified obstruction; `NORMAL` fresh non-disputed passable observation and no fresh hazard; `RECENTLY_CLEARED` a hazard report ≤12 h old AND a later fresh passable observation; else `UNKNOWN`. Weather/history never set a status. Route decision engine mapping: BLOCKED⇒segment BLOCKED; WATERLOGGED, POSSIBLE_WATERLOGGING⇒UNCERTAIN; others no effect. `route.underpasses[].current_status` is renamed `operational_status` (same enum) — keep `current_status` mirroring it for one version (deprecated).
Registry expanded from researched records (`research/underpasses_v4.json`), each with provenance. Demo seeds: a few `seed_demo` observations near registry underpasses (labelled) so statuses other than UNKNOWN appear; they must not break the BMSIT→Yeshwanthpur CLEAR demo.
`GET /underpasses` filters add `operational_status`, `q`; response adds `by_status` counts.

## 4. Unified hazard model (backend module `app/services/hazard.py`, owned by simulation backend agent)
Pipeline: weather forecast → rainfall intensity → geographic hazard assessment {historical vulnerability, underpass vulnerability, drainage vulnerability, recent community reports} → edge/road-level risk → route intelligence → simulation → explanation. Each component carries `{value ∈ [0,1], source, timestamp, confidence}`.
- `GET /api/v1/hazard/assess?lat=&lng=&rain_mm_per_h=` → `{ components: [ { kind: "historical"|"underpass"|"drainage"|"community"|"weather", value, refs: string[], source, timestamp, confidence, note } ], risk_index, rain_mm_per_h, assumptions }` (diagnostic/transparency endpoint).
- `GET /api/v1/simulation/model` → the documented weights/thresholds/assumptions used (read from config).

## 5. Simulation engine (replaces the v3 simulator in the UI; `/simulate*` v3 endpoints stay for compatibility)
A deterministic engine on a real walkable road graph.
**Graph:** nodes/edges from OpenStreetMap (Overpass API; mirrors fallback; query only walkable highways: primary…residential, living_street, pedestrian, footway, path, service, steps(optional)), built for a buffered corridor (≈1.5 km) around the OSRM base routes of the requested trip, cached on disk (`backend/cache/graphs/`, keyed by corridor hash, TTL 7 d) and pre-warmed in the background at startup for the demo trips. Edge attrs: `id, from, to, length_m, time_s (1.25 m/s), highway, name, coordinates, locality (nearest zone/area name), baseline_risk, scenario_risk, accessible, causes[]`. If Overpass is unavailable and no cache: build the graph from OSRM route alternatives (several via-point routes) and set `graph.source:"osrm_routes_fallback"` with a prominent note (fewer alternatives). Never fake roads.
**Risk model (documented constants in config; relative index, not probability):** `vulnerability(edge)` from documented sources only — historical records within 150 m (weight by record_type/confidence, NOT invented severities: classified risk uses its class; unclassified uses a conservative default), underpass proximity (60 m, historically vulnerable), drainage-type records (stormwater_drain_overflow, lake_overflow, canal_overflow, drainage_vulnerability) within 300 m, recent community reports (freshness-weighted, verification-weighted). `rain_factor(intensity, duration)` monotonic, saturating (accumulated mm over duration). `scenario_risk = 1 − Π(1 − component_i)` (compounding independent hazards), with scenario modifiers (drainage failure multiplies drainage-related vulnerability and adds a waterlogging component near selected drains/lakes/zones). `accessible=false` for edges within 40 m of an obstructed underpass or on a simulated obstructed segment. `cost = time_s + RISK_WEIGHT * risk * length_m` for routing (Dijkstra, stable tie-breaking by edge id ⇒ deterministic); inaccessible edges removed; "infeasible" route = baseline path that now contains an inaccessible edge or risk above `INFEASIBLE_RISK`.
**Endpoints:**
- `GET /api/v1/simulation/presets` → `{ presets: [ { id, label, description, scenarios: ScenarioSpec[], params_schema } ] }` for: `heavy_rainfall`, `extreme_rainfall`, `underpass_blocked`, `multiple_underpasses_obstructed`, `drainage_failure`, `verified_community_report`, `conflicting_reports`, `data_source_unavailable` (exact ids).
- `POST /api/v1/simulation/graph/prepare` `{start,end}` → `{ status: "ready"|"building", job_id, eta_s, graph: GraphInfo|null }`; `GET /api/v1/simulation/graph/jobs/{job_id}` → `{ status: "building"|"ready"|"failed", progress_note, graph, error }`.
- `POST /api/v1/simulation/run` request `{ start: LatLng, end: LatLng, start_name?, end_name?, departure_time?, scenarios: ScenarioSpec[] (1-8), options?: { alternatives: 0-3 (default 2) } }`; returns `200 SimulationResult` or `202 { status: "graph_building", job_id, eta_s }` when the corridor graph is not ready (client polls the job then re-runs).
`ScenarioSpec = { type, params }` with `type ∈ rainfall | underpass_blocked | multiple_underpasses_obstructed | road_waterlogging | drainage_failure | community_report | conflicting_reports | data_source_unavailable`:
 - `rainfall`: `{ intensity_mm_per_h: 0-200, duration_h: 1-24 }` (presets: heavy 15 mm/h 3 h; extreme 50 mm/h 6 h)
 - `underpass_blocked`: `{ underpass_ids: string[] | "auto" }` (auto = highest-impact underpass intersecting the baseline route; if none intersect, nearest to the route and the result says so); `multiple_underpasses_obstructed`: `{ underpass_ids: string[] | "auto", max: 1-6 }`
 - `road_waterlogging`: `{ latitude, longitude, radius_m: 30-500, severity: low|medium|high }` or `{ on_route: true, fraction: 0-1 }` (point at a fraction along the baseline route)
 - `drainage_failure`: `{ zones?: string[], latitude?, longitude?, radius_m?: 100-2000 }` or `"auto"` (drainage-type historical records/lakes within 1.5 km of the route)
 - `community_report`: `{ latitude?, longitude?, on_route?: true, fraction?, category, severity, count: 1-5, corroborated: boolean }` (hypothetical; never stored)
 - `conflicting_reports`: `{ latitude?, longitude?, on_route?: true, fraction? }` (hazard + passable)
 - `data_source_unavailable`: `{ sources: ("weather"|"community_reports"|"historical")[] }` (the engine recomputes using only the remaining sources and reports reduced confidence; unknowns stay unknown, never zero)
`SimulationResult` (all lat,lng arrays are `[lat,lng]`):
```
{ simulated: true, banner: "SIMULATION. Not real evidence. Nothing was stored or broadcast.",
  simulation_id: string,                 // sha256 of canonical inputs + snapshot hash + graph version (determinism)
  graph: GraphInfo { source: "osm_overpass"|"osrm_routes_fallback", version: string, nodes, edges, built_at, cache_hit, note },
  snapshot: { taken_at, hash, reports: n, underpasses: n, historical_records: n, weather_mode, weather_collected_at },     // original conditions, never mutated
  scenarios_applied: [ { index, type, label, params_resolved, effects: { edges_affected, underpasses_affected: string[], zones_affected: string[] } } ],
  before:  SimRoute,                      // baseline route under real conditions
  original_under_scenario: SimRoute,      // the SAME baseline path re-scored with scenario risks/accessibility
  after:   SimRoute,                      // chosen route under the scenario (may equal baseline path)
  alternatives: SimRoute[],               // ranked extra candidates under scenario (≤ options.alternatives), each with label
  route_changed: boolean, decision: "unchanged"|"rerouted"|"no_feasible_route"|"higher_risk_same_route",
  metrics: { before: Metrics, original_under_scenario: Metrics, after: Metrics, delta: { duration_s, distance_m, risk_score, max_edge_risk } },
  affected_edges: [ { edge_id, name, coordinates, length_m, baseline_risk, scenario_risk, accessible, causes: Cause[], locality, on_baseline_route: boolean, on_after_route: boolean } ],
  blocked_underpasses: [ { id, name, latitude, longitude, previous_status, simulated_status: "BLOCKED", reason, on_baseline_route: boolean } ],
  hazard_zones: [ { id, kind: "rainfall"|"waterlogging"|"drainage_failure"|"underpass"|"community_report"|"historical", latitude, longitude, radius_m, baseline_risk, scenario_risk, label, refs } ],
  affected_localities: [ { name, baseline_risk, scenario_risk, newly_affected: boolean, edges: n } ],
  timeline: [ { step: number, at: string, kind: "snapshot"|"scenario_applied"|"hazards_recalculated"|"edges_affected"|"underpass_blocked"|"route_infeasible"|"route_recomputed"|"alternative_found"|"explanation", title, detail, refs } ],
  hourly: [ { hour: number, cumulative_rain_mm, baseline_route_risk, chosen_route_risk, baseline_feasible: boolean } ],   // length = max duration_h (1-24), deterministic
  explanation: { summary: string, points: [ { type: "rain"|"underpass"|"waterlogging"|"drainage"|"community"|"conflict"|"data_source"|"route"|"no_change", text, refs: { underpass_ids, zones, edge_ids, scenario_indexes }, evidence: [ { source, timestamp, confidence } ] } ], no_change_reason: string|null },
  engine_before: EvaluationResponse|null, engine_after: EvaluationResponse|null,   // v3 segment-status view (decision engine) before/after, simulated reports flagged source "simulation"
  assumptions: string[], disclaimer: "Relative model index, not a probability of flooding." }
SimRoute { id, label, kind: "baseline"|"scenario_best"|"alternative", coordinates, distance_m, duration_s, risk_score, max_edge_risk, feasible: boolean, infeasible_reasons: string[], hazard_exposure: { historical_record_ids, underpass_ids, report_ids, drainage_record_ids, zones: string[] }, edges: [ { edge_id, start_distance_m, length_m, risk, accessible } ] }
Metrics { distance_m, duration_s, risk_score, max_edge_risk, hazard_exposure_count, feasible }
Cause { kind, ref_id, label, contribution: number, source, timestamp, confidence }
```
Explanations are generated ONLY from computed diffs (edge risk deltas, newly inaccessible edges, route changes); a "no change" outcome must give concrete reasons (e.g. "baseline route has no edge within 150 m of any flood record; nearest vulnerable cell 1.2 km; scenario rainfall raises risk only on edges with vulnerability > 0").
Determinism: identical input + identical real state ⇒ identical result except `snapshot.taken_at` and `timeline[].at` (documented). No randomness.
- `GET /api/v1/simulation/state-hash` → `{ hash, components: { reports, underpass_statuses, weather_cache, historical } }` — hash of REAL state; must be unchanged by any simulation (tests + UI "original state restored").
- No server-side simulation state; "reset" is client-side plus verifying `state-hash`.

## 6. Misc
- Health adds `weather_data_mode`, `graph_cache: { cached_corridors, prewarming }`.
- Seed data additions labelled `seed_demo`.
- Frontend: underpass status labels: UNKNOWN, NORMAL, POSSIBLE WATERLOGGING, WATERLOGGED, BLOCKED, RECENTLY CLEARED.
