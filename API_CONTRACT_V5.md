# MalleHaadi API Contract v5: geospatial platform

Additive to v1-v3 (all existing endpoints keep working). **Supersedes the never-implemented v4 §5 simulator/Overpass graph**; v4 §1-3 remain a backlog.
API base `VITE_API_URL` (dev 8010), prefix `/api/v1`. Tiles base `VITE_TILES_URL` (dev `http://localhost:3010`, Martin).
In this contract **every geometry is GeoJSON, `[lon, lat]`**. Legacy endpoints keep `[lat, lng]`. Request points are `{lat,lng}`.

## 0. Truth rules (binding for UI copy too)
- `data_kind` is always one of `observed | historical | forecast | simulated | mapped` and must be visible wherever the value is shown.
- `null` = unknown. Never render it as 0, "dry", "normal" or "safe".
- Susceptibility / hazard are relative indices 0..1 from a documented heuristic, **not probabilities** and not travel delay.
- `unknown` flood history (`historically_vulnerable: null`) is not "no flood history".

## 1. Tiles (Martin)
| Source | URL | Content |
|---|---|---|
| basemap | `/basemap/{z}/{x}/{y}` mvt z0-15 | Protomaps v4 schema (layers earth, landcover, landuse, water, roads, buildings, places, pois, boundaries). Use `@protomaps/basemaps` `layers()` with a custom MalleHaadi flavor |
| terrain | `/terrain/{z}/{x}/{y}` raster-dem z0-12, **tileSize 512, encoding terrarium**, webp | Mapterhorn / Copernicus GLO-30, 30 m surface model |
| roads | `/mvt_roads/{z}/{x}/{y}` mvt z11-15, layer `roads` | props: `segment_id` (use `promoteId`), osm_way_id, name, ref, road_class, is_tunnel, is_bridge, oneway, length_m, susceptibility (absent = no susceptibility evidence) |
| water | `/mvt_water/{z}/{x}/{y}` mvt z9-15, layers `drains` (drain_id,name,kind,is_tunnel), `water` (water_id,name,kind) | OSM-mapped, incomplete |

Buildings: basemap `buildings` layer. `height` exists **only** for ~2% of buildings (tagged height, or storeys x 3 m + 2 m). When absent, draw one uniform 4 m block in a visibly different (paler) colour, with legend text "Height not mapped (uniform block)". Never vary or randomise it.
Glyphs/sprites: self-host under `frontend/public/basemap/` (from protomaps/basemaps-assets, Noto Sans: OFL).

## 2. Geo
- `GET /geo/status` → `{ ok, postgis: {ok, segments, underpasses, incidents}, graphhopper: {ok, version, profiles}, sources: [{source_id,name,organisation,license,source_url,snapshot_at,ingested_at,meta}], baseline_version, susceptibility_model }` (200 even when a part is down, with `ok:false` there)
- `GET /geo/features?bbox=w,s,e,n&layers=underpasses,incidents,reports` → `{ underpasses: FC, incidents: FC, reports: FC, truncated: {layer:boolean} }` (only requested layers; max bbox = service area)
  - underpass props: `{ id, name, record_kind: "documented"|"osm_mapped", historically_vulnerable: true|null, link_status: "exact"|"inferred"|"unresolved", current_status: "unknown"|"possible_waterlogging"|"reported_obstructed"|"verified_blocked"|"recent_clear_observation", data_kind }`
  - incident props: `{ id, name, area, category, event_period, source_org, source_year, coordinate_quality, verification_status, data_kind:"historical" }`
  - report props: `{ id, category, severity, status, observation, source, observed_at, freshness, data_kind:"observed" }`
- `GET /geo/incidents/{id}`, `GET /geo/underpasses/{id}` → full record. Underpass adds `historical {...}|null, link_note, coordinate_quality, edges: [{segment_id, osm_way_id, name, road_class, length_m, link_method, distance_m, geometry}], status_basis: string, nearby_reports: [...]`
- `GET /geo/segments/{segment_id}?at=ISO&rain_mm=&` → `SegmentDetail`:
```
{ segment_id, osm_way_id, osm_url, name, ref, road_class, surface, length_m, is_tunnel, is_bridge, layer, elevation_m|null, relative_elevation_m|null,
  access: {foot_forward,foot_backward,car_forward,car_backward}, geometry, nodes: {from,to}, underpasses: [{id,name,record_kind}],
  assessment: RoadAssessment, provenance: {source_id, snapshot_at, license} }
RoadAssessment { data_kind, susceptibility: {score|null, components:[{kind,value,ref,distance_m,note}], model_version},
  exposure: {level: "none"|"light"|"moderate"|"heavy"|"extreme"|"unknown", rain_mm_per_h|null, factor|null, valid_at|null, fetched_at|null, data_kind:"forecast"|"simulated"},
  reports: [{id, category, severity, status, observation, observed_at, distance_m, weight}],
  hazard: number|null, confidence: "low"|"medium"|"high", reason_codes: string[], explanation: string, assessed_at, model_version }
```
  `hazard` is null when exposure is unknown and there is no report evidence.
- `GET /geo/search?q=&limit=8&lat=&lng=` → `{ results: [{ id, name, kind, category: "locality"|"landmark"|"station"|"road"|"water"|"underpass"|"incident", lon, lat, bbox|null, source_id }] }`
- `GET /geo/snap?lat=&lng=&profile=foot|car` → `{ requested, snapped, distance_m, segment_id, name }`
- `GET /geo/rainfall` → forecast grid: `{ data_kind:"forecast", provider:"open-meteo", data_mode:"live"|"cached"|"partial"|"unavailable", fetched_at|null, age_minutes|null, resolution_note, hours: [ISO,...] (up to 24, first = current hour), cells: FC<Polygon, {cell_id, mm:[number|null,...] , prob:[number|null,...]}> , attribution }`

## 3. Navigation
`POST /nav/route` `{ start, end, profile:"foot"|"car"="foot", objective:"fastest"|"balanced"|"lower_risk"="balanced", departure_time?, alternatives?: 1-3 = 3, rain_basis?: "auto"|"forecast"|"historical" = "auto" }` →
```
{ profile, objective, data_kind:"forecast"|"mapped", baseline_version, engine:{name:"graphhopper",version}, requested:{start,end}, snapped:{start:{lat,lng,distance_m}, end:{...}},
  recommended_id|null, routes: NavRoute[], explanation: {summary, points:[{code,text,refs:string[]}]}, data_quality_notes: string[], weather:{data_mode,fetched_at,valid_at} }
NavRoute { id, label, geometry: LineString, distance_m, duration_s, risk_penalty_s, generalized_cost, risk_exposure: {max_hazard|null, mean_hazard|null, hazardous_m, unknown_m}, blocked: boolean, blocked_edge_ids: [],
  edges: NavEdge[], underpass_ids: [], steps: [{text,distance_m,duration_s,street,sign,location:[lon,lat]}], match_quality:{matched_fraction,edges,path_m} }
NavEdge { segment_id, edge_id, name, road_class, offset_m, used_m, hazard|null, susceptibility|null, reason_codes, geometry }
```
`rain_basis`: `forecast` uses only the live forecast. `historical` ranks routes under the real heavy-rain hour of each place (`data_kind:"historical"`, edge reason code `HISTORICAL_HEAVY_RAIN`). `auto` (default) uses the forecast and, when no rain is forecast in the next 12 h or no forecast exists, adds `outlook`:
```
outlook: null | { basis:"historical_heavy_rain", data_kind:"historical", mm_per_h, hours:3, summary, history:{source,license,period,built_at,note},
                  recommended_id, differs_from_forecast_route, routes: NavRoute[], explanation }
```
The response also carries `rain_basis` (`"forecast"|"historical"`). The heavy-rain hour is the 99th percentile of wet hours (>= 0.1 mm) for the 0.1 degree cell, 2020-2025, Open-Meteo ERA5 (`app/data/rain_climatology.json`, built by `python -m geo.fetch_climatology`). It never lowers a real forecast and needs no incident or report. It is a precaution, not a prediction. Where the forecast is unavailable and history is requested, history replaces "unknown".
`duration_s` is travel time only. `generalized_cost = duration_s + risk_penalty_s` and must never be shown as a duration.
Errors: 422 `{detail}` outside area; 404 `{detail, code:"NO_ROUTE"}`; 503 `{detail, code:"GEO_UNAVAILABLE"}`.
`POST /routes/evaluate` keeps its shape; its `provider` can now be `"graphhopper"`.

## 4. Simulation
- `GET /sim/presets` → `{ presets: [{ id, label, description, events: ScenarioEvent[] }], event_types: [{type,label,description}], engine_version }`
- `POST /sim/run` `{ start, end, profile="car", objective="balanced", events: ScenarioEvent[] (1-8) }` → `SimResult` (200; also persisted)
- `GET /sim/runs/{run_id}` → the stored result. `GET /sim/runs?limit=20` → `{runs:[{run_id,created_at,route_changed,decision,events}]}`
- `GET /sim/state-hash` → `{ hash, components:{reports,underpasses,incidents,road_graph} }` of REAL state: unchanged by any run.
```
ScenarioEvent =
 | { type:"heavy_rainfall", mm_per_h: 0-200, duration_h: 1-24, area?: {lat,lng,radius_m: 200-30000} }      // no area = whole service area
 | { type:"underpass_blocked", underpass_id: string | "auto" }                                              // auto = first closable underpass on the baseline route
 | { type:"road_waterlogging", segment_ids?: string[], fraction_on_route?: 0-1, closes: boolean, hazard?: 0-1 }
 | { type:"drainage_failure", lat, lng, radius_m: 100-3000 }  or { on_route: true, radius_m }
 | { type:"community_report", lat?, lng?, fraction_on_route?, category, severity, corroborated: boolean }
 | { type:"conflicting_reports", lat?, lng?, fraction_on_route? }
 | { type:"data_source_unavailable", sources: ("weather"|"reports"|"historical")[] }
SimResult { simulated_flag:true, data_kind:"simulated", run_id:"SIM-<hash>", baseline_version, engine_version, model_version, routing_engine, created_at, scenario_inputs:{start,end,profile,objective,events},
  decision:"unchanged"|"rerouted"|"no_feasible_route"|"unchanged_higher_risk", route_changed, affected_edge_ids[], blocked_edge_ids[],
  baseline: SimRoute, baseline_under_scenario: {duration_s|null, risk_exposure, blocked, blocked_edge_ids}, simulated: SimRoute|null, alternatives: SimRoute[],
  delta: {duration_s|null, distance_m|null, risk_penalty_s|null},
  affected_edges: FC<LineString,{segment_id,name,road_class,baseline_hazard|null,scenario_hazard|null,blocked,causes:[{event_index,code,text}],on_baseline,on_simulated}>  (max 3000, route edges first; counts in `affected_summary`),
  affected_summary: {total, blocked, returned, on_baseline}, event_areas: FC<Polygon,{event_index,type,label}>,
  resolved_events: [{index,type,label,status:"applied"|"no_effect"|"rejected",detail,edges_affected,segment_ids?}],
  reason_codes[], explanation: {summary, points:[{code,text,refs}]}, explanation_events:[{step,kind,title,detail,refs}], assumptions[], data_quality_notes[], state_hash_before, state_hash_after }
SimRoute = NavRoute
```
Note: `simulated` is the scenario ROUTE (SimRoute|null); the boolean marker is `simulated_flag`. `conditions_at` is the forecast hour used.
Determinism: same baseline_version + inputs + engine/model versions + same real evidence ⇒ same `run_id` and same result except `created_at`.
Reset = discard the result client-side. The server holds no scenario state.

## 5. Live updates (SSE)
`GET /events` (`text/event-stream`): `event: hello`, `feature.changed` `{layer:"reports"|"underpasses", ids:[...], op:"upsert"|"reset"}`, `rainfall.updated {fetched_at}`; comment heartbeat every 15 s. Client refetches only the named features. Existing WebSockets stay.

## 6. Votes (one voice per person)
`POST /reports/{id}/verify` and `/dispute` accept an optional header `X-Client-Id` (16-128 chars, the same id the client sends as `client_id` when reporting; shorter gives 422). With it:
- the report's own author gets `409` ("You reported this...");
- repeating the same vote gets `409` ("You have already confirmed/disputed this report.");
- switching verify to dispute (or back) withdraws the old vote and counts the new one.
Without the header the call is anonymous and always counts, so a plain API caller can still vote, but that is not independent evidence. The voter list is kept in memory and is never serialised; it is lost on restart (counts persist).
