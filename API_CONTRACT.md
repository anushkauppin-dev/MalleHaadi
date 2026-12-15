# MalleHaadi API Contract (v1) — original contract

> **Historical.** Current base URL is `http://localhost:8010`, not 8000, and reports are stored in PostGIS. Read V2 to V5 on top of this file; V5 §3 (`/nav/route`) is the current routing API. Seed reports exist only when the API runs with `DEMO_MODE=1`.

Backend: http://localhost:8000 (FastAPI, in-memory). Frontend: http://localhost:5173 (reads `VITE_API_URL`, default `http://localhost:8000`; WS = same host, `ws://`). CORS: allow all origins. All timestamps ISO-8601 UTC (`2026-12-14T13:00:00Z`). Uploaded images served at `GET /uploads/{filename}`.

## Shared types
```
LatLng        { lat: number, lng: number }
Severity      "low" | "medium" | "high"
Category      "waterlogging" | "flooded_path" | "blocked_road" | "fallen_tree" | "debris" | "other"
Verification  "unverified" | "verified" | "disputed"
RouteStatus   "CLEAR" | "BLOCKED" | "UNKNOWN"

ImageAnalysis {
  hazard_detected: boolean,
  category: Category,
  severity: Severity,
  confidence: number,            // 0-1, model self-reported; NOT a calibrated safety probability
  description: string,
  recommended_action: string,
  provider: string,              // e.g. "anthropic:claude-..." or "demo-fallback"
  is_fallback: boolean,          // true => NOT real AI analysis; UI must label it "Demo fallback analysis"
  disclaimer: string             // always: photo analysis cannot determine water depth or confirm safety
}

Report {
  id: string,                    // "rep_001"
  category: Category, severity: Severity,
  latitude: number, longitude: number,
  description: string,
  image_url: string | null,      // "/uploads/xxx.jpg"
  analysis: ImageAnalysis | null,
  created_at: string,
  source: "community" | "seed_demo",   // seed_demo = illustrative seeded report, UI labels it "Demo report"
  verification: Verification,
  verify_count: number, dispute_count: number,
  kind: "current_report",
  observation: "hazard" | "passable"   // "passable" = user confirms path is walkable now (category "other", severity "low")
}

HistoricalLocation {
  id: string, name: string, latitude: number, longitude: number,
  risk_category: "chronic_flooding" | "recurrent_waterlogging" | "underpass_flooding" | "lake_overflow",
  evidence: string,              // what is known + source wording
  source: string,                // publisher/name or "Illustrative demo data"
  source_year: number | null,
  is_illustrative: boolean,      // true => label "Illustrative demo data"
  kind: "historical"
}

Weather {
  source: "open-meteo" | "demo-fallback",
  is_live: boolean,              // false when fallback; UI must show "Demo/fallback weather — not live"
  fetched_at: string,
  latitude: number, longitude: number,
  current: { precipitation_mm: number, rain_mm: number, temperature_c: number|null, humidity_pct: number|null, wind_kmh: number|null, weather_code: number|null, summary: string },
  forecast_hourly: [ { time: string, precipitation_mm: number, precipitation_probability_pct: number|null } ],  // next 12h
  rain_level: "none" | "light" | "moderate" | "heavy",
  note: string | null
}

RouteGeometry {                  // from GET /routes
  id: string,                    // stable: "route_" + short hash of geometry
  label: string,                 // "Route A", ...
  distance_m: number, duration_s: number,   // walking
  coordinates: [ [lat, lng], ... ],         // NOTE lat,lng order (Leaflet-ready)
  source: "osrm" | "demo-fallback"          // fallback = synthetic alternatives, UI labels it
}

RouteEvidence {
  kind: "current_report" | "historical",
  ref_id: string, title: string,
  distance_to_route_m: number,
  effect: "blocks" | "raises_concern" | "informational" | "ignored_stale",
  severity: Severity | null,
  age_minutes: number | null,    // for reports
  freshness: "fresh" | "aging" | "stale" | "historical",
  latitude: number, longitude: number,
  detail: string                 // human explanation
}

EvaluatedRoute extends RouteGeometry {
  status: RouteStatus,
  recommended: boolean,
  rank: number | null,           // 1.. among eligible; null if not eligible
  score: number | null,          // lower = better (distance/time based)
  reasons: string[],             // plain-language why (always >=1)
  evidence: RouteEvidence[],
  evidence_summary: { fresh_reports: number, stale_reports: number, historical_hotspots: number, newest_evidence_at: string | null },
  evidence_freshness: string     // e.g. "Newest evidence: 12 min ago" or "No recent evidence"
}
```

## REST

### GET /api/v1/health
`{ "status":"ok", "time":string, "vision_provider":"anthropic"|"demo-fallback", "weather_provider":"open-meteo", "ws_clients":number, "reports":number }`

### GET /api/v1/weather?lat=12.9352&lng=77.6245
→ `Weather`. Calls Open-Meteo (`current`, `hourly=precipitation,precipitation_probability`, `forecast_hours=12`, timezone UTC); on failure returns the fallback Weather with `is_live:false`, `source:"demo-fallback"`, `note` explaining.

### GET /api/v1/historical-locations
→ `{ "locations": HistoricalLocation[], "disclaimer": "Historical risk does not mean the location is currently flooded." }`

### GET /api/v1/routes?start_lat&start_lng&end_lat&end_lng
→ `{ "routes": RouteGeometry[], "provider": "osrm"|"demo-fallback", "note": string|null }`. OSRM foot profile with `alternatives=true` (public server `https://routing.openstreetmap.de/routed-foot/route/v1/foot/{lng},{lat};{lng},{lat}?alternatives=true&overview=full&geometries=geojson`); if <2 routes or OSRM fails, add clearly flagged synthetic alternatives (`source:"demo-fallback"`) by offsetting via-points. 400 if coords invalid/outside Bengaluru-ish bbox (lat 12.7-13.3, lng 77.3-77.9).

### POST /api/v1/routes/evaluate
Request: `{ "start": LatLng, "end": LatLng }` → fetches routes (same as GET /routes) and evaluates them.
Response: `{ "evaluated_at": string, "routes": EvaluatedRoute[], "recommended_route_id": string|null, "recommendation_summary": string, "weather": Weather, "provider": "osrm"|"demo-fallback", "no_safe_recommendation": boolean }`
- `recommended_route_id` is null when no CLEAR route exists (then `no_safe_recommendation:true` and `recommendation_summary` says why — e.g. all blocked/unknown).
Backend also remembers the last evaluated start/end (up to 20) so it can emit `route.alert` events when new reports affect them.

### GET /api/v1/reports?lat&lng&radius_km&limit
All filters optional. → `{ "reports": Report[] }` newest first.

### POST /api/v1/reports/analyze  (multipart/form-data)
Field `image` (jpeg/png/webp, ≤8 MB; else 415/413). Stores file. → `{ "image_url": string, "analysis": ImageAnalysis }`. Does NOT create a report (UI shows analysis, lets user adjust, then submits). Emits `hazard.detected` WS event if `hazard_detected`.

### POST /api/v1/reports  (JSON)
```
{ "category": Category, "severity": Severity|null, "latitude": number, "longitude": number,
  "description": string, "image_url": string|null, "analysis": ImageAnalysis|null, "observation": "hazard"|"passable" (default "hazard") }
```
`severity` null → taken from analysis, else "medium". → `201 Report`. Broadcasts `report.created`, then evaluates remembered routes and broadcasts `route.alert` for each affected one.
Convenience: `POST /api/v1/reports` also accepts multipart with `image` + the above fields as form fields (analysis runs inline). Frontend uses the two-step JSON flow.

### POST /api/v1/reports/{id}/verify
Body `{ "action": "verify" | "dispute" }` → `Report` (updated counts; verification becomes "verified" at ≥2 net verifies, "disputed" at ≥2 net disputes). Broadcasts `report.verified` or `report.disputed` (+ `report.updated`). 404 if unknown.

## WebSocket /ws/reports
Optional query: `?lat=..&lng=..&radius_km=..` → server only sends events whose `data` lat/lng fall in radius (events without coordinates always sent). Server sends on connect `{ "event":"connection.ready", "data":{ "client_id":string, "server_time":string } }` and answers text `"ping"` with `"pong"`. Client reconnects with exponential backoff (1s→10s) and re-fetches `GET /reports` after reconnect.

Envelope: `{ "event": EventName, "data": object }`
- `report.created` → `{ report_id, category, latitude, longitude, severity, timestamp, report: Report }`
- `report.updated` → `{ report_id, ..., report: Report }`
- `report.verified` / `report.disputed` → `{ report_id, latitude, longitude, verification, verify_count, dispute_count, timestamp, report: Report }`
- `hazard.detected` → `{ image_url, category, severity, confidence, is_fallback, latitude: null, longitude: null, timestamp }` (no coords; always delivered)
- `route.alert` → `{ route_id, label, previous_status, status, report_id, message, start: LatLng, end: LatLng, timestamp }`. Frontend re-calls `/routes/evaluate` for its current start/end on any `report.*` or `route.alert` event.

## Route intelligence rules (backend)
- Hazard "near route" = report within 40 m of route polyline (historical: within 150 m).
- Report freshness: fresh ≤ 3 h, aging 3-12 h, stale > 12 h (stale = `ignored_stale`, never blocks, never supports CLEAR). Weight: fresh 1.0, aging 0.5.
- BLOCKED: a non-stale report within 40 m with category in {blocked_road, flooded_path, fallen_tree, waterlogging} and severity high, OR ≥2 non-stale reports of medium+ severity; "disputed" reports (net dispute) don't block (count as conflicting); "verified" reports block at medium+.
- UNKNOWN: default when no fresh evidence supports availability, i.e. no recent reports at all (absence of reports ≠ safe), or evidence conflicts (disputed / low-severity only), or `rain_level` heavy/moderate with ≥1 historical hotspot near the route and no fresh reports. Historical risk alone never makes BLOCKED.
- CLEAR: requires positive recent evidence: ≥1 non-stale, non-disputed report with `observation:"passable"` within 40 m of the route, AND no blocking hazard evidence, AND no conflicting fresh hazard of medium+ severity. Reasons must cite it ("Community confirmed passable 12 min ago"). Heavy rain does not forbid CLEAR but adds a caution reason. Seed data includes passable observations (labelled `seed_demo`) so the demo can reach CLEAR on one route.
- Recommendation: among CLEAR routes pick min score = duration_s + 0.1·distance_m (rank asc). UNKNOWN never recommended; BLOCKED excluded. If none CLEAR → `recommended_route_id:null`, `no_safe_recommendation:true`.
- Every route gets ≥1 reason; evidence list sorted by severity then distance.

## Seeds / honesty
- Historical dataset: Bellandur, HSR Layout, Koramangala, Silk Board, Sarjapur Road, Varthur. Coordinates approximate; unverified citations MUST NOT be invented: use `source:"Widely reported recurring waterlogging area (general knowledge; specific citation not verified in this MVP)"`, `source_year:null`, or `is_illustrative:true` for anything unsure. Never fabricate URLs/years.
- Seed community reports (3-5) near Koramangala/HSR with `source:"seed_demo"`, created relative to server start (fresh), so the demo works out of the box.
- Vision: Anthropic API if `ANTHROPIC_API_KEY` set (model env `VISION_MODEL`, default `claude-sonnet-5-5`), else demo fallback (`is_fallback:true`, provider `demo-fallback`, plausible-but-generic analysis labelled as not real).
- Default demo coordinates: start Koramangala 5th Block `12.9352, 77.6245`; end HSR Layout `12.9116, 77.6474`... (frontend provides presets: Koramangala, HSR Layout, Silk Board `12.9177,77.6238`, Bellandur `12.9304,77.6784`, Sarjapur Rd `12.9100,77.6870`, Varthur `12.9380,77.7420`, MG Road `12.9756,77.6068`, Indiranagar `12.9784,77.6408`).

## Extras
- `POST /api/v1/demo/reset` → `{ "ok": true }`: clears reports/uploads index, reseeds demo reports (fresh timestamps), broadcasts `report.updated`-style `{event:"state.reset",data:{}}`; frontend refetches on `state.reset`.
- Seed ids deterministic (`rep_seed_1`...). Seed reports must make this demo story work: Koramangala 5th Block -> HSR Layout gives >=2 routes; before any live report one route is CLEAR (via passable seed) and others UNKNOWN; after a live waterlogging/high report placed on the recommended route (<=40 m), that route flips to BLOCKED and another becomes recommended or `no_safe_recommendation`. Backend agent must verify this with real OSRM geometry and report the exact coordinates to use for the demo.
- Frontend: show toast diff when evaluate result changes after a WS event ("Route A: CLEAR → BLOCKED. Recommendation switched to Route B."), verify/dispute buttons on hazard popup, "Path is passable" report option, Demo-data badges, fallback badges, reset button in a small footer/menu.
