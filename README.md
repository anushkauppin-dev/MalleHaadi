# MalleHaadi

Flood-aware routes for Bengaluru on a 3D map: live conditions, rain forecast, flood history and a what-if simulator. It still gives a route when no incident is recorded and no rain is forecast, by applying the area's real heavy-rain history to roads that are low, near drains, in underpasses or near past floods.

The folder, database and container names still say `rainroute`: they are internal identifiers, kept so existing data and services keep working.

Docs in `../docs`: [architecture](../docs/ARCHITECTURE.md), [data model](../docs/GEOSPATIAL_DATA_MODEL.md), [map](../docs/MAP_EXPERIENCE.md), [open-source inventory](../docs/OSS_INVENTORY.md), [status and limits](../docs/IMPLEMENTATION_STATUS.md). API: `API_CONTRACT.md`, then V2 to V5 as changes on top; Swagger at http://localhost:8010/docs.

## Set up
Needs Docker, Python 3.12+, Node 20+, about 4 GB of free memory, and an internet connection for the first build.

```
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-geo.txt && cd ..
scripts/setup_geo.sh            # downloads the map data, builds the database and routing graph. Safe to repeat; REFRESH=1 fetches new data
cp frontend/.env.example frontend/.env && (cd frontend && npm install)
```

## Run
```
docker compose -f infra/docker-compose.yml up -d
cd backend && .venv/bin/uvicorn app.main:app --port 8010
cd frontend && npm run dev -- --port 5173
```

| Port | Service |
|---|---|
| 5173 | App |
| 8010 | API |
| 3010 | Martin map tiles |
| 8989 | GraphHopper routing |
| 55432 | PostGIS |

Optional settings are listed in `.env.example`, such as `ANTHROPIC_API_KEY` for real photo analysis. Without it, photo analysis is a labelled demo.

**Real data only by default.** The API starts with no reports: every report must come from a person. Weather is live from Open-Meteo, flood records are cited news and civic sources, and rain history is real ERA5 data. Demo reports and `POST /api/v1/demo/reset` exist only with `DEMO_MODE=1`.

**Routing without an incident.** `POST /api/v1/nav/route` takes `rain_basis`: `auto` (default) uses the forecast and, if no rain is forecast, adds a heavy-rain `outlook` from history; `historical` ranks under the area's real heavy-rain hour; `forecast` uses the forecast only. Refresh the history with `cd backend && .venv/bin/python -m geo.fetch_climatology`.

## Test
**Never point the integration or browser tests at the API you use: they call `/demo/reset`, which deletes stored reports and uploaded photos.** Use a separate one on port 8020, which is also their default:

```
cd backend && DEMO_MODE=1 PERSIST_REPORTS=0 UPLOAD_DIR=/tmp/rr-uploads .venv/bin/uvicorn app.main:app --port 8020

backend/.venv/bin/python -m pytest backend/tests                                       # unit
RAINROUTE_API=http://localhost:8020 backend/.venv/bin/python -m pytest tests           # API, routing, simulation

cd frontend && VITE_E2E=1 VITE_API_URL=http://localhost:8020 npx vite build --outDir /tmp/rr-dist --emptyOutDir
npx vite preview --outDir /tmp/rr-dist --port 5174
e2e/.venv/bin/python -m pytest e2e/test_workspace.py                                   # browser
```

## Demo
Start the API with `DEMO_MODE=1` for this section.

1. **What-if:** open `/explore?from=13.0725,77.5800&to=13.0620,77.5930&fromName=Sahakar%20Nagar%20west&toName=Kodigehalli%20east`, choose Drive, then Simulator, "Underpass on my route closes", Run. The route moves off the closed underpass; Reset restores it.
2. **No incident, dry day:** open the same link in Drive mode. The "If heavy rain comes" panel ranks the trip under the area's real heavy-rain hour and names the roads to watch.
3. **Walk:** BMSIT to Yeshwanthpur is recommended because of labelled demo reports, which expire after 3 hours. `POST /api/v1/demo/reset` (only with `DEMO_MODE=1`) refreshes them, and **also deletes stored reports and uploaded photos**.

Camera and GPS on a phone need HTTPS or localhost.

## Route eligibility and AI-assisted report verification (v6)

**Routes without reports.** `POST /api/v1/routes/evaluate`: no recent community reports means ground conditions are UNKNOWN: not blocked, not clear. A route is eligible unless it is BLOCKED (credible critical obstruction) or UNCERTAIN (unconfirmed hazard report). CLEAR routes outrank UNKNOWN; otherwise the lowest `duration + 0.1 x distance + risk_penalty_s` wins. New additive fields: `eligible`, `limited_evidence`, `missing_evidence`, `warnings`, `risk_penalty_s` per route and `recommendation_basis`, `limited_evidence`, `missing_evidence` on the response. Missing weather stays `unknown` and is listed as missing evidence.

**Report assessment.** After `POST /reports` (response has `assessment_state: "pending"`), a background pipeline fills `assessment` on the report (`GET /reports/{id}`): `visual_assessment` (vision model, blind to the reported category), `weather_assessment` (Open-Meteo, past 6 h and next 2 h, nulls never become zero) and `community_assessment` (similar reports within 300 m and 2 h, distinct contributors, duplicate images excluded). `assessment_status` is one of AI_SUPPORTED, COMMUNITY_CORROBORATED, INCONCLUSIVE, CONTRADICTED, NEEDS_REVIEW. It never authenticates a photo, time or location, and is separate from community votes (`status`). A corroborated critical report makes a segment BLOCKED; a contradicted one can never block. Nearby journeys are re-evaluated and `report.assessed` goes only to WebSocket clients with a location filter that contains the report, and to rooms of nearby journeys.

Thresholds (env overrides, defaults in `backend/app/config.py`): `VERIFY_SIMILAR_RADIUS_M=300`, `VERIFY_SIMILAR_WINDOW_MIN=120`, `VERIFY_MIN_INDEPENDENT_OTHERS=1`, `VERIFY_COUNT_ANONYMOUS=0`, `VERIFY_VISION_MIN_CONFIDENCE=0.4`, `VERIFY_VISION_STRONG_CONFIDENCE=0.6`, `VERIFY_WEATHER_RECENT_HOURS=6`, `VERIFY_WEATHER_FORECAST_HOURS=2`, `VERIFY_RAIN_SUPPORT_MM=1.0`, `VERIFY_NO_RAIN_MM=0.1`, `VERIFY_REPORTS=1` (switch the pipeline off). Ranking penalties: `RANK_PENALTY_EXPOSED_S`, `RANK_PENALTY_VULNERABLE_S`. Apply the additive migration with `cd backend && .venv/bin/python -m geo.db` (003_report_assessments).

## Explore in 3D

Select a place, landmark, underpass or any located result and choose **Explore in 3D** (next to **View on Map**). The camera flies there, tilts, and can orbit the place at a constant distance. Controls: Play 360° Tour, Pause, rotate left/right, Reset View, Presentation mode, Exit 3D. Dragging, scrolling or touching the map pauses the tour; Play resumes it around the same place. Exit puts the previous view, layers and mode back and keeps the place selected.

- Code: `frontend/src/map3d/` (`Map3DExplorer`, `OrbitCameraController`, `LocationFocusController`, `TourControls`, `BuildingLayer3D`, `TerrainLayer3D`, `PresentationMode`). It is a lazy chunk and loads only when 3D is opened. No extra API key or 3D provider.
- Data is real and sparse. Buildings come from the OpenStreetMap vector tiles. Only buildings with a mapped height are drawn as volumes (about 2 in 100 across the city); the rest are flat outlines. A checkbox adds clearly labelled estimated blocks. Terrain is the Mapterhorn elevation tiles, with heights stretched 2x as in the Terrain view. The highlighted campus is the real landuse polygon if one contains the point, otherwise a dashed ring marked approximate. This is not a digital twin.
- Reduced motion: no autoplay; the tour turns in quarter steps. Low power mode is switched off while in 3D and restored on exit.
- "BMSIT" in map search resolves to the OSM record "BMS Institute of Technology and Management".

## Landing page (`/`)

A marketing page built with MapLibre, GSAP and Framer Motion. It lives in `frontend/src/landing/` and `frontend/src/pages/LandingPage.tsx`, and is separate from the app. It makes no API calls. The hero, problem and intelligence visuals are one real MapLibre map of central Bengaluru (the same Protomaps/OpenStreetMap tiles as the app, restyled in `map/landingStyle.ts`). The sample walking routes in `map/routeData.ts` are real geometry from the routing engine, stored as a static sample. Rain, underpass alert and community markers are labelled "Sample"; nothing on the page claims to be live data.

- `map/`: `LandingMap` (route draw-in, moving pulse, sequential markers, gentle camera), `MapPanels` (floating product cards), `routeData`, `landingStyle`, `geo`.
- `sections/`: Navbar, Hero, Problem (scroll-driven story that moves the map camera), Features, HowItWorks, Intelligence (layer toggles), Community, FinalCta, Footer.
- Without WebGL, or if tiles fail, a short notice replaces the map. With `prefers-reduced-motion` the route is fully drawn and the camera is still. The map chunk is loaded lazily. It needs the tile server (`VITE_TILES_URL`).
- Run: `cd frontend && npm run dev`, then open `http://localhost:5173/`.
