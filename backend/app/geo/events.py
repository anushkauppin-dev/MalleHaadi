"""Server-Sent Events broker: tells open maps WHICH features changed; clients refetch just those."""
import asyncio
import json

_subs: set[asyncio.Queue] = set()


def publish(event: str, data: dict):
    for q in list(_subs):
        try:
            q.put_nowait((event, data))
        except asyncio.QueueFull:
            _subs.discard(q)


async def stream(request):
    q: asyncio.Queue = asyncio.Queue(maxsize=200)
    _subs.add(q)
    try:
        yield 'retry: 3000\nevent: hello\ndata: {}\n\n'
        while not await request.is_disconnected():
            try:
                ev, data = await asyncio.wait_for(q.get(), 15)
                yield f"event: {ev}\ndata: {json.dumps(data)}\n\n"
            except asyncio.TimeoutError:
                yield ": keep-alive\n\n"
    finally:
        _subs.discard(q)
