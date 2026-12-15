import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .api.geo_routes import install_errors, router as geo_router
from .api.routes import router
from .geo import db as geo_db
from .models import store
from .services import geocoding, journeys, reports as rs
from .services.geo import iso, utcnow
from .websocket.manager import manager

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    rs.seed()
    await geo_db.open_pool()          # non-blocking: the app still starts when PostGIS is down
    await rs.restore()
    task = asyncio.create_task(geocoding.confirm_default_origin())   # non-blocking BMSIT confirmation
    yield
    task.cancel()
    await geo_db.close_pool()


app = FastAPI(title="MalleHaadi API", version="2.0", lifespan=lifespan,
              description="Rain-aware walking route safety for Bengaluru (contract v2). In-memory demo backend.")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"],
                   allow_credentials=False)
app.add_middleware(GZipMiddleware, minimum_size=2000)
app.include_router(router)
app.include_router(geo_router)
install_errors(app)
app.mount("/uploads", StaticFiles(directory=str(config.UPLOAD_DIR)), name="uploads")


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    errs = [{k: e.get(k) for k in ('loc', 'msg', 'type')} for e in exc.errors()]
    msg = "; ".join(f"{'.'.join(str(p) for p in e['loc'] if p != 'body')}: {e['msg']}" for e in errs)
    return JSONResponse(status_code=422, content={"detail": msg, "errors": errs})


@app.websocket("/ws/reports")
async def ws_reports(ws: WebSocket, lat: Optional[float] = None, lng: Optional[float] = None,
                     radius_km: Optional[float] = None):
    client = await manager.connect(ws, lat, lng, radius_km)
    try:
        await ws.send_json({"event": "connection.ready",
                            "data": {"client_id": client.id, "server_time": iso(utcnow())}})
        while True:
            msg = await ws.receive_text()
            if msg.strip().lower() == "ping":
                await ws.send_text("pong")
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception:  # noqa
        pass
    finally:
        manager.disconnect(client)


@app.websocket("/ws/routes/{journey_id}")
async def ws_routes(ws: WebSocket, journey_id: str):
    if journey_id not in store.journeys:
        await ws.accept()
        await ws.close(code=4404)
        return
    await manager.join_room(journey_id, ws)
    try:
        await ws.send_json({"event": "connection.ready", "data": {"journey_id": journey_id, "server_time": iso(utcnow())}})
        while True:
            msg = await ws.receive_text()
            if msg.strip().lower() == "ping":
                await ws.send_text("pong")
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception:  # noqa
        pass
    finally:
        manager.leave_room(journey_id, ws)
