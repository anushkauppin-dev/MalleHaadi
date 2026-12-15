"""GraphHopper validation gate from the architecture PDF (section 5). Prints a pass/fail report; exits 1 on any failure."""
import asyncio
import json
import sys
import time

from app.geo import db, edges, graphhopper as gh

A, B = (12.9767, 77.5713), (12.9719, 77.6412)      # Majestic -> Indiranagar
TRIPS = [("car", A, B), ("foot", A, B), ("foot", (13.1337, 77.5682), (13.0285, 77.5540)), ("car", (13.0358, 77.5970), (12.9176, 77.6233))]
res = []


def check(name, ok, detail):
    res.append(bool(ok))
    print(("PASS" if ok else "FAIL"), name, "|", detail)


async def main():
    inf = await gh.info()
    check("import graph", inf["profiles"], f"v{inf['version']} data {inf.get('data_date')} profiles {[p['name'] for p in inf['profiles']]}")
    for prof, a, b in TRIPS:
        t = time.perf_counter()
        ps = await gh.route(a, b, prof, 3)
        ms = (time.perf_counter() - t) * 1000
        check(f"{prof} route+alternatives", ps, f"{len(ps)} paths, {ps[0]['distance']:.0f} m, {ps[0]['time'] / 1000:.0f} s, {ms:.0f} ms")
        sn = ps[0]["snapped_waypoints"]["coordinates"]
        check("snapping", len(sn) == 2, f"requested {a} snapped {sn[0][::-1]}")
        es, q = await edges.match(ps[0])
        ids = [e["segment_id"] for e in es]
        check("path maps to PostGIS edges", q["matched_fraction"] > 0.99, json.dumps(q))
        # close 5 edges spread along the route, one at a time; verify each by exact id
        step = max(1, len(es) // 6)
        inner = es[step:-step:step][:5]
        for e in inner:
            row = (await edges.by_ids([e["segment_id"]]))[0]
            try:
                p2 = (await gh.route(a, b, prof, 1, gh.custom_model([row])))[0]
            except gh.NoRoute as x:
                check(f"close {e['segment_id']}", True, f"no route without it: {x}")
                continue
            e2, _ = await edges.match(p2)
            ids2 = {x["segment_id"] for x in e2}
            same_way = [x for x in ids if x.startswith(f"w{e['osm_way_id']}-") and x != e["segment_id"]]
            check(f"close {e['segment_id']} ({e['name']})", e["segment_id"] not in ids2,
                  f"+{p2['time'] / 1000 - ps[0]['time'] / 1000:.0f} s, {p2['distance'] - ps[0]['distance']:+.0f} m; "
                  f"same-way edges still used {sum(s in ids2 for s in same_way)}/{len(same_way)}")
        p3 = (await gh.route(a, b, prof, 1, gh.custom_model([])))[0]
        check("no-op model = baseline", p3["points"] == ps[0]["points"], "identical geometry")
    # scale: how many edge conditions can one request carry?
    es, _ = await edges.match((await gh.route(A, B, "car"))[0])
    near = await db.rows(f"SELECT {edges.SEG_COLS} FROM road_segments WHERE geometry && ST_MakeEnvelope(77.57,12.96,77.645,12.985,4326) ORDER BY segment_id LIMIT 800")
    for n in (50, 200, 400, 800):
        t = time.perf_counter()
        try:
            await gh.route(A, B, "car", 1, gh.custom_model([], [r | {"factor": 0.5} for r in near[:n]]))
            print(f"INFO {n} penalised edges: {(time.perf_counter() - t) * 1000:.0f} ms")
        except Exception as x:  # noqa
            print(f"INFO {n} penalised edges failed: {str(x)[:200]}")
    await db.close_pool()
    print(f"{sum(res)}/{len(res)} checks passed")
    sys.exit(not all(res))

asyncio.run(main())
