# MalleHaadi API Contract v3 (delta on V2; V2 + V1 remain valid for everything not changed here)

Backend `http://localhost:8010`. All additions below are backward-compatible unless marked CHANGED.

## 1. Categories (CHANGED)
`Category = "waterlogging" | "flooding" | "fallen_tree" | "damaged_footpath" | "blocked_pedestrian_path" | "open_manhole" | "underpass_obstruction" | "other"`.
`road_obstruction` is still ACCEPTED on input and stored as `blocked_pedestrian_path`; `flooded_path`/`blocked_road`/`debris` stay removed. Critical categories for decision rules: flooding, blocked_pedestrian_path, fallen_tree, open_manhole, underpass_obstruction, and waterlogging with severity high (unchanged semantics).

## 2. Turn-by-turn steps (provider-supplied, never guessed from geometry)
`RouteGeometry`/`EvaluatedRoute` gain:
```
steps: Step[], steps_source: "osrm"|"ors"|"none", steps_note: string|null
Step { index: number, instruction: string,            // composed from provider maneuver fields (OSRM) or provider text (ORS), e.g. "Turn left onto Doddaballapur Road"
       maneuver: string,                              // provider type: depart|turn|new name|continue|merge|on ramp|off ramp|fork|end of road|roundabout|rotary|roundabout turn|exit roundabout|arrive|notification
       modifier: "left"|"right"|"slight left"|"slight right"|"sharp left"|"sharp right"|"straight"|"uturn"|null,
       road_name: string, distance_m: number, duration_s: number,
       start_distance_m: number,                      // cumulative distance along route at the maneuver
       location: [lat, lng], segment_index: number }  // nearest 500 m Segment index at the maneuver point
```
OSRM: request `steps=true`; ORS: `instructions=true` (+ `language=en`). A straight-line fallback with no provider steps ⇒ `steps: []`, `steps_source:"none"`, `steps_note` explains. The frontend must show "Turn-by-turn not available for this route" in that case.

## 3. Underpasses
Dataset `backend/app/data/underpasses.json`; every record sourced (source_url may be null, coordinate_quality always stated), derived from documented reports only.
```
Underpass { id, name, type: "road_underpass"|"railway_underpass"|"pedestrian_subway"|"flyover_underside"|"other",
  latitude, longitude, area, coordinate_quality: "approximate_area_centre"|"approximate_landmark"|"precise",
  historical: { period, hazard_type, description, source_name, source_url: string|null, source_year: number|null, confidence_note },
  historical_status: "historically_vulnerable",
  current_status: "unknown"|"possible_waterlogging"|"reported_obstructed"|"verified_blocked"|"recent_clear_observation",
  current_assessment: string,                     // plain-language, e.g. "No recent observations. Historically vulnerable does not mean flooded now."
  last_known_observation: { report_id, category, status: ReportStatus, observed_at, observation: "hazard"|"passable" } | null,
  nearby_report_ids: string[],                    // reports within 60 m, non-stale
  pedestrian_accessibility: "unverified"|"recent_passable_report"|"obstruction_reported",
  weather_note: string|null,                      // e.g. "Moderate rain expected 16:00-18:00 (model grid, not underpass-level)"; never changes current_status
  alternative_crossing: string|null,              // only if documented; else null
  kind: "underpass", last_updated }
```
Status derivation (60 m, non-stale reports): `verified_blocked` = credible (corroborated / ≥2 independent) fresh critical report; `reported_obstructed` = fresh critical report not yet credible; `possible_waterlogging` = fresh unverified waterlogging/flooding non-critical report; `recent_clear_observation` = fresh passable observation and no hazard; else `unknown`. Weather and history never change it.
- `GET /api/v1/underpasses?area=&type=&status=` → `{ underpasses, total, last_updated, disclaimer: "Historically vulnerable does not mean flooded now." }`
- `GET /api/v1/underpasses/{id}` → Underpass + `nearby_reports: Report[]` (404)
- `EvaluatedRoute.underpasses: RouteUnderpass[]` where
`RouteUnderpass { underpass_id, name, current_status, distance_to_route_m, distance_along_m, segment_index, affects_eligibility: boolean, effect_explanation: string, historical_summary: string, alternative_route_id: string|null }` (underpass within 60 m of the route polyline; `affects_eligibility` true only for reported_obstructed (⇒ UNCERTAIN) / verified_blocked (⇒ BLOCKED); `alternative_route_id` = best other CLEAR/UNKNOWN route that avoids it, if any).
Segment `evidence` gets entries `type:"historical"` for underpasses too (title prefix "Underpass:").

## 4. Evidence coverage per route (all computed by backend; UI never invents numbers)
`EvaluatedRoute.evidence_coverage`:
```
{ weather:   { fraction: number|null, samples_with_data, samples_total, freshness_minutes: number|null, definition },     // share of route weather samples with non-null forecast at ETA
  historical:{ fraction: number|null, records_nearby: number, underpasses_nearby: number, definition },                   // share of route LENGTH within 150 m of a historical/underpass record = historical EXPOSURE, not completeness
  ground_observation: { fraction: number, fresh_observation_count, definition },                                          // == coverage.covered_fraction (fresh passable cover)
  freshness: { newest_evidence_at: string|null, newest_age_minutes: number|null, fresh_count, aging_count, stale_count },
  verification: { corroborated, unverified, disputed, ai_analysed, fallback_analysed },
  conflicts: { count, segment_indices: number[] },
  unobserved: { length_m, fraction, segment_indices: number[] } }                                                          // segments with no fresh ground observation or hazard
```
`fraction` ∈ [0,1]; `definition` is a short sentence shown in a tooltip.

## 5. Contributions (session identity, no auth)
Client generates `client_id` (random, ≥16 chars, stored in localStorage `rainroute.clientId`). `POST /reports` accepts multipart/JSON field `client_id` (or header `X-Client-Id`). Stored; NEVER returned in public lists. `GET /api/v1/reports?client_id=<id>` returns only that client's reports (`total`, newest first). Verify/dispute is unaffected.

## 6. Hazard update payloads (reassessment)
`assessment.updated` (`/ws/routes/{journey_id}`) data gains:
```
previous_recommended_route_id: string|null,
changes: [ { route_id, label, previous_status, status, previous_recommended: boolean, recommended: boolean, reason: string, report_id: string|null, affected_segment_indices: number[] } ],
reroute_suggestion: { from_route_id, to_route_id, extra_distance_m, extra_duration_s, reason } | null    // when the previously recommended route is no longer CLEAR and another CLEAR route exists; never auto-applied by the UI
```
(`assessment`, `changed_route_ids`, `reason` unchanged.)

## 7. Simulation (never touches the evidence store, never broadcasts)
- `GET /api/v1/simulate/scenarios` → `{ scenarios: [ { type, label, description, params: [ { name, type: "number"|"string"|"enum"|"underpass_id"|"route_id"|"segment_index"|"latlng", required, enum?: string[], default? } ] } ] }`
- `POST /api/v1/simulate` request:
```
{ start: LatLng, end: LatLng, start_name?, end_name?,
  scenarios: [ { type: "rain_increase", params: { precipitation_mm_per_h: number, probability_pct?: number } }
             | { type: "underpass_obstructed", params: { underpass_id: string, credible?: boolean } }
             | { type: "unverified_report", params: { route_id: string, segment_index: number, category?: Category, severity?: Severity } }
             | { type: "multiple_independent_reports", params: { route_id: string, segment_index: number, count: number (2-5) } }
             | { type: "conflicting_reports", params: { route_id: string, segment_index: number } }
             | { type: "segment_unavailable", params: { route_id: string, segment_index: number } } ] }
```
Response: `{ simulated: true, banner: "SIMULATION. Not real evidence. Nothing was stored or broadcast.", applied_scenarios, before: EvaluationResponse, after: EvaluationResponse, changes: [ { route_id, label, segment_index: number|null, before_status, after_status, before_recommended, after_recommended, reason } ], rules_note: string }`.
`before` = the real current assessment (real routes, real reports); `after` = same routes with hypothetical evidence (flagged `source:"simulation"` in Evidence, `simulated:true` on the response and `simulated:true` on every EvaluationResponse inside). Decision rules are the SAME real engine (rain_increase changes weather exposure only and must NOT make any segment BLOCKED; explain that in `rules_note`). `segment_unavailable` simulates a credible critical obstruction on that segment. 422 on bad params; scenarios capped at 6.

## 8. Misc
- `Report` unchanged except categories; seeds migrate `road_obstruction`→`blocked_pedestrian_path`.
- `GET /api/v1/health` adds `underpasses: number`.
- Route ordering in FastAPI: `/underpasses`, `/simulate/scenarios` must not be shadowed by parametrized routes.

## Frontend route map (client-side)
`/` landing (intro once per session) · `/explore` · `/navigate?journey=<id>&route=<route_id>` · `/weather` · `/flood` · `/underpasses` · `/reports` · `/contributions` · `/simulator`.
Shared localStorage keys: `rainroute.lastJourney` (latest EvaluationResponse JSON), `rainroute.clientId`, `rainroute.introSeen` (sessionStorage), `rainroute.activeRoute` ({journey_id, route_id}).
