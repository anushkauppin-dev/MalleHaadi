<div align="center">

# MalleHaadi

**Weather-aware, community-powered pedestrian navigation for Bengaluru**

*Helping pedestrians understand what lies ahead.*

Built by **Team Orbito Core**

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-blue?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostGIS](https://img.shields.io/badge/PostGIS-336791?logo=postgresql&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre-GL-396CB2)
![GraphHopper](https://img.shields.io/badge/GraphHopper-routing-2d7d46)

![Explore in 3D: KR Circle underpass on a real OpenStreetMap 3D view](docs/images/explore-3d.jpg)

</div>

Traditional maps tell you where to go, but not what you might meet on the way: a flooded road, a waterlogged underpass, a stretch that goes under every monsoon. MalleHaadi combines walking routes with rain forecasts, flood history, underpass vulnerability and reports from people on the street, so a pedestrian can choose a route knowing what lies ahead.

## Table of contents

1. [Features](#features)
2. [Screenshots](#screenshots)
3. [System architecture](#system-architecture)
4. [Tech stack](#tech-stack)
5. [Quick start](#quick-start)
6. [Configuration](#configuration)
7. [How it works](#how-it-works)
8. [API overview](#api-overview)
9. [Explore in 3D](#explore-in-3d)
10. [Testing](#testing)
11. [Demo walkthrough](#demo-walkthrough)
12. [Project structure](#project-structure)
13. [Data sources and limits](#data-sources-and-limits)
14. [Contributing](#contributing)
15. [Team](#team)

## Features

| | |
|---|---|
| **Pedestrian-first routing** | Walking routes from GraphHopper on OpenStreetMap, compared side by side with a recommended route and the reason for it. |
| **Weather Intelligence** | Live and forecast rain from Open-Meteo, used to estimate each route's exposure. |
| **Flood Intelligence** | Cited historical flood records and real ERA5 rain history mark areas that have flooded before. |
| **Underpass Intelligence** | Mapped underpasses and low points, flagged as places to check. History is not proof of flooding; no report is not proof of safety. |
| **Community reports** | Five steps: what happened, where (draggable pin), photo, details, review. Waterlogging, obstructions, damaged pavement, unsafe crossings and more. |
| **AI-assisted assessment** | Each report is compared with its photo, the weather at that place and time, and similar nearby reports. Clearly labelled assistance, never verification. |
| **What-if simulator** | Simulate heavy rain or a closed underpass and watch the recommended route change. |
| **Live navigation** | Turn-by-turn guidance with voice prompts and a simulated GPS for demos. |
| **Explore in 3D** | Tilt, orbit and present a place with real OSM buildings and terrain. |
| **Honest about evidence** | No reports means conditions are *unknown*, not clear. Missing data is listed as missing. |

## Screenshots

All screenshots are captures of the running app.

| Weather Intelligence | Flood Intelligence |
|---|---|
| ![Weather forecast panel](docs/images/weather-intelligence.jpg) | ![Flood history records](docs/images/flood-intelligence.jpg) |
| **Underpass Intelligence** | **Route assessment** |
| ![Underpass detail with flood history](docs/images/underpass-intelligence.jpg) | ![Recommended route with evidence](docs/images/route-assessment.jpg) |
| **Community reports** | **Report a hazard** |
| ![Community reports list](docs/images/community-reports.jpg) | ![Report flow, step 1: what happened](docs/images/report-flow.jpg) |
| **Live navigation** | **What-if simulator** |
| ![Navigation with simulated GPS](docs/images/live-navigation.jpg) | ![Heavy-rain simulation changes the route](docs/images/what-if-simulator.jpg) |
| **3D campus view** | **Landing page** |
| ![BMSIT in 3D](docs/images/campus-3d.jpg) | ![Landing page with a real map](docs/images/landing-page.jpg) |

## System architecture

### Overview

```mermaid
flowchart LR
    U([Pedestrian / Reviewer]) --> FE

    subgraph Client["Frontend: React + TypeScript + Vite"]
        FE[Workspace<br/>Explore, Weather, Flood,<br/>Underpasses, Reports, Navigation,<br/>What-if Simulator]
        M3D[Explore in 3D]
        LP[Landing page]
        FE --- M3D
    end

    FE -- "REST /api/v1" --> API
    FE -- WebSocket --> WS
    FE -- "vector tiles" --> MT

    subgraph Backend["Backend: FastAPI"]
        API[API routes]
        WS[WebSocket<br/>live updates]
        SV[Services<br/>routing, simulation, weather,<br/>historical, underpasses,<br/>reports, verification, vision]
        API --> SV
        WS --> SV
    end

    SV --> GH[(GraphHopper<br/>walk / drive routing)]
    SV --> DB[(PostgreSQL + PostGIS<br/>roads, underpasses,<br/>flood history, reports)]
    SV --> OM[Open-Meteo<br/>forecast + ERA5 history]
    SV -. "optional" .-> AI[Vision model<br/>photo analysis]
    MT[Martin<br/>tile server] --> DB
```

### Report lifecycle

```mermaid
sequenceDiagram
    actor C as Citizen
    participant F as Frontend
    participant A as API
    participant V as Assessment pipeline
    participant W as Open-Meteo
    participant R as Routing

    C->>F: Pick hazard, pin, photo, details
    F->>A: POST /reports
    A-->>F: Report (assessment_state: pending)
    A->>V: Assess in background
    V->>V: Visual check (photo)
    V->>W: Rain 6 h before and 2 h after
    V->>V: Similar reports within 300 m / 2 h, distinct contributors
    V-->>A: AI_SUPPORTED / COMMUNITY_CORROBORATED / INCONCLUSIVE / CONTRADICTED / NEEDS_REVIEW
    A->>R: Re-evaluate nearby journeys
    A-->>F: report.assessed over WebSocket
```

### Route decision

```mermaid
flowchart TD
    A[Candidate walking routes<br/>from GraphHopper] --> B[Annotate segments<br/>weather, flood history,<br/>underpasses, community reports]
    B --> C{Credible critical<br/>obstruction?}
    C -- yes --> X[BLOCKED: not eligible]
    C -- no --> D{Unconfirmed<br/>hazard report?}
    D -- yes --> Y[UNCERTAIN: not eligible]
    D -- no --> E[Eligible]
    E --> F[CLEAR ranks above UNKNOWN]
    F --> G["Lowest duration + 0.1 x distance + risk penalty wins"]
    G --> H[Recommended route<br/>with reasons, limits and missing evidence]
```

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, MapLibre GL, GSAP, Framer Motion |
| Backend | Python, FastAPI, Pydantic, WebSockets |
| Data and routing | PostgreSQL + PostGIS, Martin (vector tiles), GraphHopper, Protomaps / OpenStreetMap, Mapterhorn terrain |
| Weather | Open-Meteo forecast and ERA5 climatology |
| Infra and testing | Docker Compose, pytest, Playwright |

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

# 4. Run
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

On Windows, see [Windows setup](CONTRIBUTING.md#windows-setup).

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
| `VERIFY_*`, `RANK_PENALTY_*` | Assessment thresholds and ranking penalties (defaults in `backend/app/config.py`). |

**Real data only by default.** The API starts with no reports; every report must come from a person. Weather is live from Open-Meteo, flood records are cited news and civic sources, and rain history is real ERA5 data.

## How it works

**Routes without reports.** `POST /api/v1/routes/evaluate` treats "no recent community reports" as UNKNOWN, not blocked and not clear. A route is eligible unless it is BLOCKED (a credible critical obstruction) or UNCERTAIN (an unconfirmed hazard report). Responses include `eligible`, `limited_evidence`, `missing_evidence`, `warnings` and `recommendation_basis`.

**Rain basis.** `POST /api/v1/nav/route` takes `rain_basis`: `auto` (forecast, plus a heavy-rain outlook from history when no rain is forecast), `historical`, or `forecast`. Refresh history with `cd backend && .venv/bin/python -m geo.fetch_climatology`.

**Report assessment.** After `POST /reports`, a background pipeline adds `visual_assessment` (vision model, blind to the reported category), `weather_assessment` and `community_assessment`. The result is separate from community votes. A corroborated critical report can make a segment BLOCKED; a contradicted one never can. It never authenticates a photo, time or location. Apply the migration with `cd backend && .venv/bin/python -m geo.db`.

Thresholds are environment variables with defaults in `backend/app/config.py`, for example `VERIFY_SIMILAR_RADIUS_M=300`, `VERIFY_SIMILAR_WINDOW_MIN=120`, `VERIFY_MIN_INDEPENDENT_OTHERS=1` and `VERIFY_REPORTS=1` (set 0 to switch the pipeline off).

## API overview

Interactive docs: `http://localhost:8010/docs`. Main groups under `/api/v1`:

| Group | Purpose |
|---|---|
| `/nav/route`, `/routes/evaluate` | Route search and evidence-based evaluation |
| `/reports` | Create, list and read community reports and their assessment; `/reports/{id}/verify` and `/dispute` for community votes |
| `/geo/*` | Map search, snapping, segments, rainfall |
| `/underpasses`, `/historical-locations`, `/weather` | Underpass, flood-history and weather layers |
| `/simulate`, `/sim/run` | What-if scenarios |
| WebSocket | Live report and journey updates |
| `/demo/reset` | Demo data reset (only with `DEMO_MODE=1`) |

## Explore in 3D

Choose a place, landmark or underpass and select **Explore in 3D**. The camera flies in, tilts and can orbit the place, with Play 360° Tour, Pause, Reset View and Presentation mode. Dragging the map pauses the tour. With reduced motion enabled there is no autoplay.

Buildings come from OpenStreetMap vector tiles; only buildings with a mapped height are drawn as volumes (roughly 2 in 100 across the city), so it is not a digital twin. Terrain uses Mapterhorn elevation tiles. The code is in `frontend/src/map3d/` and loads only when 3D is opened.

## Testing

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

## Project structure

```
backend/     FastAPI app (api, services, schemas, websocket), geo tooling, migrations, unit tests
frontend/    React app: workspace, Explore in 3D (src/map3d), landing page (src/landing)
infra/       Docker Compose, GraphHopper, Martin, osmium
scripts/     setup_geo.sh
tests/       API, routing and simulation tests
e2e/         Playwright browser journeys
docs/        Images and project documents
```

## Data sources and limits

- **Data:** OpenStreetMap, Protomaps basemap, Mapterhorn terrain, Open-Meteo (forecast and ERA5), cited news and civic flood sources.
- Weather is a model grid estimate, not a measurement at a specific street.
- Flood records mark places that have flooded before; they do not predict flooding today.
- Community reports are unverified unless corroborated. AI assessment is assistance, not proof.
- Building heights and 3D detail depend on what OpenStreetMap contributors have mapped.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, commit style, checks to run and Windows setup.

## Team

**Team Orbito Core** built MalleHaadi as a hackathon prototype.
