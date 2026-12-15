# MalleHaadi

**Weather-aware, community-powered pedestrian navigation for Bengaluru.**
Built by **Team Orbito Core**.

Traditional maps tell you where to go, but not what you might meet on the way: a flooded road, a waterlogged underpass, a stretch that goes under water every monsoon. MalleHaadi combines walking routes with rain forecasts, flood history, underpass vulnerability and reports from people on the street, so a pedestrian can choose a route knowing what lies ahead.

![Explore in 3D: KR Circle underpass on a real OpenStreetMap 3D view](docs/images/explore-3d.jpg)

## Highlights

- **Pedestrian-first routing.** Walking routes from GraphHopper on OpenStreetMap, compared side by side with a recommended route and the reason for it.
- **Weather Intelligence.** Live and forecast rain from Open-Meteo, used to estimate each route's exposure.
- **Flood Intelligence.** Cited historical flood records and real ERA5 rain history mark the areas that have flooded before.
- **Underpass Intelligence.** Mapped underpasses and low points, flagged as places to check. History is not proof of flooding; the absence of a report is not proof of safety.
- **Community reports.** A five-step flow (what happened, where with a draggable pin, photo, details, review) for waterlogging, obstructions and similar hazards.
- **AI-assisted report assessment.** Each report is checked against its photo, the weather at that place and time, and similar nearby reports. It is clearly labelled assistance, never verification of a photo, time or location.
- **What-if simulator.** Simulate heavy rain or a closed underpass and watch the recommended route change.
- **Live navigation.** Turn-by-turn guidance with voice prompts and a simulated GPS for demos.
- **Explore in 3D.** Tilt, orbit and present a place with real OSM buildings and terrain.
- **Honest about evidence.** No reports means ground conditions are *unknown*, not clear. Missing weather stays missing and is listed as such.

![Route assessment with the recommended walking route and its evidence](docs/images/route-assessment.jpg)

## Architecture

```
React + TypeScript + Vite (MapLibre, Tailwind)
        |  REST + WebSocket
FastAPI backend ---- Open-Meteo (weather, ERA5 history)
        |
PostGIS  ---  Martin (vector tiles)  ---  GraphHopper (walking / driving routes)
```

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, MapLibre GL, GSAP, Framer Motion |
| Backend | Python, FastAPI, Pydantic, WebSockets |
| Data and routing | PostgreSQL + PostGIS, Martin, GraphHopper, Protomaps / OpenStreetMap, Mapterhorn terrain |
| Weather | Open-Meteo forecast and ERA5 climatology |

The folder, database and container names still say `rainroute`. They are internal identifiers kept so existing data and services keep working.

## Quick start

Requires Docker, Python 3.12+, Node 20+, about 4 GB of free memory, and an internet connection for the first build.

```bash
# 1. Backend environment
cd backend && python3 -m venv .venv \
  && .venv/bin/pip install -r requirements.txt -r requirements-geo.txt && cd ..

# 2. Map data, database and routing graph (safe to repeat; REFRESH=1 fetches new data)
scripts/setup_geo.sh

# 3. Frontend
cp frontend/.env.example frontend/.env && (cd frontend && npm install)

# 4. Run everything
docker compose -f infra/docker-compose.yml up -d
cd backend && .venv/bin/uvicorn app.main:app --port 8010
cd frontend && npm run dev -- --port 5173
```

| Port | Service |
|---|---|
| 5173 | Web app |
| 8010 | API (Swagger at `/docs`) |
| 3010 | Martin map tiles |
| 8989 | GraphHopper routing |
| 55432 | PostGIS |

Camera and GPS on a phone need HTTPS or `localhost`.

## Configuration

Copy `.env.example` and adjust. Never commit real keys.

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY`, `VISION_MODEL` | Real photo analysis for report assessment. Without a key, photo analysis is a labelled demo. |
| `ORS_API_KEY` | Optional routing key. |
| `CORS_ORIGINS`, `PORT` | API settings. |
| `VITE_API_URL` | API address used by the frontend. |
| `DEMO_MODE=1` | Enables demo reports and `POST /api/v1/demo/reset`. Off by default. |
| `PERSIST_REPORTS` | Keep reports in the database. |
| `VERIFY_*`, `RANK_PENALTY_*` | Report-assessment thresholds and ranking penalties (defaults in `backend/app/config.py`). |

**Real data only by default.** The API starts with no reports; every report must come from a person. Weather is live from Open-Meteo, flood records are cited news and civic sources, and rain history is real ERA5 data.

## How routing and verification work

**Routes without reports.** `POST /api/v1/routes/evaluate` treats "no recent community reports" as UNKNOWN, not blocked and not clear. A route is eligible unless it is BLOCKED (a credible critical obstruction) or UNCERTAIN (an unconfirmed hazard report). CLEAR routes outrank UNKNOWN ones; otherwise the lowest `duration + 0.1 x distance + risk_penalty_s` wins. Responses include `eligible`, `limited_evidence`, `missing_evidence`, `warnings` and `recommendation_basis`.

**Rain basis.** `POST /api/v1/nav/route` takes `rain_basis`: `auto` (forecast, plus a heavy-rain outlook from history when no rain is forecast), `historical`, or `forecast`. Refresh history with `cd backend && .venv/bin/python -m geo.fetch_climatology`.

**Report assessment.** After `POST /reports`, a background pipeline adds `visual_assessment`, `weather_assessment` and `community_assessment` (similar reports within 300 m and 2 h from distinct contributors). The result (`AI_SUPPORTED`, `COMMUNITY_CORROBORATED`, `INCONCLUSIVE`, `CONTRADICTED`, `NEEDS_REVIEW`) is separate from community votes. A corroborated critical report can make a segment BLOCKED; a contradicted one never can. Apply the migration with `cd backend && .venv/bin/python -m geo.db`.

## Explore in 3D

Choose a place, landmark or underpass and select **Explore in 3D**. The camera flies in, tilts and can orbit the place, with Play 360° Tour, Pause, Reset View and Presentation mode. Dragging the map pauses the tour. With reduced motion enabled there is no autoplay.

Buildings come from OpenStreetMap vector tiles; only buildings with a mapped height are drawn as volumes (roughly 2 in 100 across the city), so it is not a digital twin. Terrain uses Mapterhorn elevation tiles. The code is in `frontend/src/map3d/` and loads only when 3D is opened.

## Landing page

`/` is a marketing page built on one real MapLibre map of central Bengaluru, with sample route geometry from the routing engine. Rain, underpass and community markers are labelled "Sample". It makes no API calls. Code: `frontend/src/landing/` and `frontend/src/pages/LandingPage.tsx`.

## Tests

> **Never point the integration or browser tests at the API you use.** They call `/demo/reset`, which deletes stored reports and uploaded photos. Use a separate instance on port 8020, which is also their default.

```bash
cd backend && DEMO_MODE=1 PERSIST_REPORTS=0 UPLOAD_DIR=/tmp/rr-uploads \
  .venv/bin/uvicorn app.main:app --port 8020

backend/.venv/bin/python -m pytest backend/tests                                  # unit
RAINROUTE_API=http://localhost:8020 backend/.venv/bin/python -m pytest tests      # API, routing, simulation

cd frontend && VITE_E2E=1 VITE_API_URL=http://localhost:8020 \
  npx vite build --outDir /tmp/rr-dist --emptyOutDir
npx vite preview --outDir /tmp/rr-dist --port 5174
e2e/.venv/bin/python -m pytest e2e/test_workspace.py                              # browser
```

## Demo walkthrough

Start the API with `DEMO_MODE=1`.

1. **What-if:** open `/explore?from=13.0725,77.5800&to=13.0620,77.5930&fromName=Sahakar%20Nagar%20west&toName=Kodigehalli%20east`, choose Drive, then Simulator, "Underpass on my route closes", Run. The route moves off the closed underpass; Reset restores it.
2. **No incident, dry day:** the same link in Drive mode shows "If heavy rain comes", ranking the trip under the area's real heavy-rain hour.
3. **Walk:** BMSIT to Hebbal or Yeshwanthpur recommends a route and explains why. Demo reports expire after 3 hours.

## Project layout

```
backend/     FastAPI app, geo tooling, migrations, unit tests
frontend/    React app (workspace, 3D explorer, landing page)
infra/       Docker Compose, GraphHopper, Martin, osmium
scripts/     setup_geo.sh
tests/       API, routing and simulation tests
e2e/         Playwright browser journeys
docs/        Images and project documents
```

## Data and limits

- Weather is a model grid estimate, not a measurement at a specific street.
- Flood records mark places that have flooded before; they do not predict flooding today.
- Community reports are unverified unless corroborated. AI assessment is assistance, not proof.
- Building heights and 3D detail depend on what OpenStreetMap contributors have mapped.

## Team

**Team Orbito Core** built MalleHaadi as a hackathon prototype.
