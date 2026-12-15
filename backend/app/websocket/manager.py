import asyncio
import logging
import uuid
from typing import Optional

from fastapi import WebSocket

from ..services.geo import haversine_m

log = logging.getLogger("rainroute.ws")


class Client:
    def __init__(self, ws: WebSocket, lat=None, lng=None, radius_km=None):
        self.ws, self.lat, self.lng, self.radius_km = ws, lat, lng, radius_km
        self.id = "c_" + uuid.uuid4().hex[:8]

    def wants(self, data: dict) -> bool:
        if self.lat is None or self.lng is None or self.radius_km is None:
            return True
        la, lo = data.get("latitude"), data.get("longitude")
        if la is None or lo is None:
            return True
        return haversine_m(self.lat, self.lng, la, lo) <= self.radius_km * 1000


class ConnectionManager:
    def __init__(self):
        self.clients: list[Client] = []
        self.rooms: dict[str, list[WebSocket]] = {}     # journey_id -> sockets (/ws/routes/{journey_id})

    async def connect(self, ws: WebSocket, lat=None, lng=None, radius_km=None) -> Client:
        await ws.accept()
        c = Client(ws, lat, lng, radius_km)
        self.clients.append(c)
        return c

    def disconnect(self, c: Client):
        if c in self.clients:
            self.clients.remove(c)

    async def _send(self, c: Client, payload: dict):
        try:
            await asyncio.wait_for(c.ws.send_json(payload), timeout=5)
        except Exception:  # noqa
            self.disconnect(c)

    async def broadcast(self, event: str, data: dict, only_located: bool = False):
        """only_located: deliver only to clients that registered a location and radius AND are inside it (no firehose)."""
        payload = {"event": event, "data": data}
        targets = [c for c in list(self.clients) if c.wants(data)
                   and not (only_located and (c.lat is None or c.lng is None or c.radius_km is None))]
        if targets:
            await asyncio.gather(*(self._send(c, payload) for c in targets))


    # ----- per-journey rooms -----
    async def join_room(self, journey_id: str, ws: WebSocket):
        await ws.accept()
        self.rooms.setdefault(journey_id, []).append(ws)

    def leave_room(self, journey_id: str, ws: WebSocket):
        socks = self.rooms.get(journey_id, [])
        if ws in socks:
            socks.remove(ws)
        if not socks:
            self.rooms.pop(journey_id, None)

    async def send_room(self, journey_id: str, event: str, data: dict):
        payload = {"event": event, "data": data}
        for ws in list(self.rooms.get(journey_id, [])):
            try:
                await asyncio.wait_for(ws.send_json(payload), timeout=5)
            except Exception:  # noqa
                self.leave_room(journey_id, ws)

    def room_count(self) -> int:
        return sum(len(v) for v in self.rooms.values())


manager = ConnectionManager()
