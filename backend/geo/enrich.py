"""Load curated evidence, link underpasses to road edges, sample the DEM and compute static susceptibility.

    cd backend && .venv/bin/python -m geo.enrich        # run after geo.import_osm; re-runnable
"""
import io
import json
import math
import time

import numpy as np
from PIL import Image
from pmtiles.reader import MmapSource, Reader
from shapely import wkb

from . import db

DATA = db.ROOT / "backend/app/data"
TERRAIN = db.ROOT / "geodata/tiles/terrain.pmtiles"
MODEL_VERSION = "susceptibility-heuristic-1.0"
Z, PX = 12, 512
BBOX = (77.3, 12.7, 77.9, 13.3)


def load_evidence(conn):
    hist = json.loads((DATA / "historical_locations.json").read_text())
    ups = json.loads((DATA / "underpasses.json").read_text())
    links = json.loads((DATA / "underpass_links.json").read_text())["links"]
    conn.execute("""INSERT INTO data_sources(source_id,name,organisation,license,snapshot_at,meta) VALUES
        ('rainroute_curated','Curated flood records (news and official publications, cited per record)','MalleHaadi','facts cited; see source_url per record',%s,
         '{"note":"Coordinates are approximate. Historical vulnerability is not current flooding."}')
        ON CONFLICT (source_id) DO UPDATE SET snapshot_at=EXCLUDED.snapshot_at, ingested_at=now()""", (hist["last_updated"],))
    conn.execute("DELETE FROM flood_incidents WHERE source_id='rainroute_curated'")
    for h in hist["locations"]:
        conn.execute("""INSERT INTO flood_incidents(incident_id,name,area,category,event_period,description,coordinate_quality,source_org,source_url,source_year,
                confidence_note,verification_status,is_illustrative,source_id,raw,geometry)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'rainroute_curated',%s,ST_SetSRID(ST_MakePoint(%s,%s),4326))""",
                     (h["id"], h["name"], h.get("area"), h["hazard_type"], h.get("historical_period"), h.get("description"), h["coordinate_quality"],
                      h.get("source_name"), h.get("source_url"), h.get("source_year"), h.get("confidence_note"),
                      "source_cited" if h.get("source_url") else "unverified", bool(h.get("is_illustrative")), json.dumps(h), h["longitude"], h["latitude"]))
    conn.execute("DELETE FROM underpasses")
    for u in ups["underpasses"]:
        ln = links.get(u["id"], {"status": "unresolved", "way_ids": [], "note": "Not reviewed."})
        conn.execute("""INSERT INTO underpasses VALUES (%s,%s,%s,'documented',%s,true,%s,'rainroute_curated',%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326))""",
                     (u["id"], u["name"], u.get("type"), u["coordinate_quality"], json.dumps(u["historical"] | {"source_historical_id": u.get("source_historical_id")}),
                      ln["status"], ln["note"], u["longitude"], u["latitude"]))
        if ln["way_ids"]:
            n = conn.execute("""INSERT INTO underpass_edges SELECT %s, segment_id, %s, ST_Distance(r.geometry::geography, u.geometry::geography)
                FROM road_segments r, underpasses u WHERE u.underpass_id=%s AND r.osm_way_id = ANY(%s)""", (u["id"], "osm_way:" + ln["status"], u["id"], ln["way_ids"])).rowcount
            if n == 0:
                conn.execute("UPDATE underpasses SET link_status='unresolved', link_note='Linked OSM way is missing from this extract.' WHERE underpass_id=%s", (u["id"],))
    # every other below-grade through road in OSM: a mapped underpass with UNKNOWN flood history
    n = conn.execute("""
        WITH low AS (
          SELECT segment_id, osm_way_id, coalesce(name, ref) nm, geometry FROM road_segments
          WHERE (car_forward OR car_backward) AND (is_tunnel OR layer < 0) AND road_class NOT IN ('service','track','road','living_street')
            AND segment_id NOT IN (SELECT segment_id FROM underpass_edges)),
        cl AS (SELECT *, ST_ClusterDBSCAN(ST_Transform(geometry,32643), 25, 1) OVER (PARTITION BY nm) c FROM low),
        g AS (SELECT nm, c, min(osm_way_id) wid, array_agg(segment_id) segs, ST_Collect(geometry) geom FROM cl GROUP BY nm, c),
        ins AS (INSERT INTO underpasses SELECT 'osm-w'||wid, coalesce(nm, 'Unnamed below-grade road'), 'road_underpass','osm_mapped','osm_geometry',NULL,NULL,'osm','exact',
                'Identified from OSM tunnel / layer tags. No flood record is known for it here: history is unknown, not clear.',
                ST_ClosestPoint(geom, ST_Centroid(geom)) FROM g ON CONFLICT DO NOTHING RETURNING underpass_id)
        INSERT INTO underpass_edges SELECT 'osm-w'||g.wid, unnest(g.segs), 'osm_tags', 0 FROM g JOIN ins ON ins.underpass_id='osm-w'||g.wid""").rowcount
    print("incidents", len(hist["locations"]), "| documented underpasses", len(ups["underpasses"]), "| osm-mapped underpass edges", n)


def dem_mosaic():
    def tx(lon): return (lon + 180) / 360 * 2 ** Z
    def ty(lat): return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** Z
    x0, x1, y0, y1 = int(tx(BBOX[0])), int(tx(BBOX[2])), int(ty(BBOX[3])), int(ty(BBOX[1]))
    arr = np.full(((y1 - y0 + 1) * PX, (x1 - x0 + 1) * PX), np.nan, np.float64)
    with open(TERRAIN, "rb") as f:
        rd = Reader(MmapSource(f))
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                b = rd.get(Z, x, y)
                if b is None:
                    continue
                im = np.asarray(Image.open(io.BytesIO(b)).convert("RGB"), np.float64)
                assert im.shape[0] == PX, im.shape
                arr[(y - y0) * PX:(y - y0 + 1) * PX, (x - x0) * PX:(x - x0 + 1) * PX] = im[..., 0] * 256 + im[..., 1] + im[..., 2] / 256 - 32768
    return arr, lambda lon, lat: (np.clip(((ty_v(lat) - y0) * PX).astype(int), 0, arr.shape[0] - 1), np.clip(((tx(lon) - x0) * PX).astype(int), 0, arr.shape[1] - 1))


def ty_v(lat):
    return (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * 2 ** Z


def sample_dem(conn):
    arr, idx = dem_mosaic()
    r = 16                              # ~300 m at z12/512px, 13 N (18.6 m per pixel)
    c = np.pad(np.where(np.isnan(arr), np.nanmean(arr), arr), ((r + 1, r), (r + 1, r)), mode="edge").cumsum(0).cumsum(1)
    w = 2 * r + 1
    mean = (c[w:, w:] - c[:-w, w:] - c[w:, :-w] + c[:-w, :-w]) / w ** 2
    conn.execute("""INSERT INTO data_sources(source_id,name,organisation,source_url,license,snapshot_at,meta) VALUES
        ('mapterhorn','Mapterhorn terrain, zoom 12 clip (Copernicus GLO-30 in this area)','Mapterhorn / ESA Copernicus','https://mapterhorn.com/attribution',
         'See mapterhorn.com/attribution (Copernicus DEM: free use with attribution)','2026-09-11',
         '{"note":"30 m surface model: includes buildings and trees and cannot see underpasses. Not a flood-depth model."}')
        ON CONFLICT (source_id) DO NOTHING""")
    out = []
    for sid, g in conn.execute("SELECT segment_id, ST_AsBinary(geometry) FROM road_segments").fetchall():
        xy = np.array(wkb.loads(bytes(g)).coords)
        i, j = idx(xy[:, 0], xy[:, 1])
        e = arr[i, j]
        if np.isnan(e).any():
            continue
        out.append((sid, round(float(e.mean()), 1), round(float((e - mean[i, j]).min()), 2)))
    conn.execute("CREATE TEMP TABLE d(segment_id text primary key, e real, r real) ON COMMIT DROP")
    with conn.cursor().copy("COPY d FROM STDIN") as cp:
        for o in out:
            cp.write_row(o)
    conn.execute("UPDATE road_segments s SET elevation_m=d.e, relative_elevation_m=d.r FROM d WHERE d.segment_id=s.segment_id")
    print("dem sampled", len(out), "range", round(float(np.nanmin(arr))), round(float(np.nanmax(arr))))


# Transparent heuristic. Component values are relative weights chosen by judgement, NOT calibrated probabilities.
# Correlated evidence uses MAX inside a kind (several articles about one place count once); kinds combine as 1 - prod(1 - v).
SUSCEPTIBILITY = """
TRUNCATE road_susceptibility;
CREATE TEMP TABLE comp ON COMMIT DROP AS
  SELECT DISTINCT ON (e.segment_id) e.segment_id, 'documented_underpass' kind, CASE u.link_status WHEN 'exact' THEN 0.60 ELSE 0.45 END::real v, u.underpass_id ref, 0::real dist,
         'Documented past flooding at '||u.name||' ('||u.link_status||' road link)' note
  FROM underpass_edges e JOIN underpasses u USING (underpass_id) WHERE u.record_kind='documented'
  UNION ALL
  SELECT DISTINCT ON (e.segment_id) e.segment_id, 'below_grade_road', 0.25, u.underpass_id, 0, 'Below-grade road in OSM; flood history unknown'
  FROM underpass_edges e JOIN underpasses u USING (underpass_id) WHERE u.record_kind='osm_mapped'
  UNION ALL
  (SELECT DISTINCT ON (r.segment_id) r.segment_id, 'flood_record_nearby',
         (q.v * (1 - ST_Distance(r.geometry::geography, f.geometry::geography) / q.rad))::real, f.incident_id, round(ST_Distance(r.geometry::geography, f.geometry::geography)::numeric)::real,
         f.name||' ('||coalesce(f.event_period,'date unknown')||'), '||replace(f.coordinate_quality,'_',' ')
  FROM flood_incidents f CROSS JOIN LATERAL (SELECT CASE WHEN f.coordinate_quality='approximate_area_centre' THEN 400 ELSE 200 END rad,
                                                    CASE WHEN f.coordinate_quality='approximate_area_centre' THEN 0.25 ELSE 0.40 END v) q
  JOIN road_segments r ON ST_DWithin(r.geometry::geography, f.geometry::geography, q.rad)
  WHERE NOT f.is_illustrative
    AND NOT EXISTS (SELECT 1 FROM underpass_edges e JOIN underpasses u USING (underpass_id) WHERE e.segment_id=r.segment_id AND u.historical->>'source_historical_id'=f.incident_id)
    AND r.layer <= 0 AND NOT r.is_bridge
  ORDER BY r.segment_id, 3 DESC)
  UNION ALL
  SELECT segment_id, 'local_low_point', least(0.25, (-2 - relative_elevation_m) * 0.04)::real, NULL, NULL, 'DEM: '||round((-relative_elevation_m)::numeric,1)||' m below the ~300 m surroundings (30 m surface model)'
  FROM road_segments WHERE relative_elevation_m < -2.5 AND layer <= 0 AND NOT is_bridge
  UNION ALL
  (SELECT DISTINCT ON (segment_id) * FROM (
    SELECT r.segment_id, 'near_drainage', 0.15::real v, d.drain_id, round(ST_Distance(r.geometry::geography,d.geometry::geography)::numeric)::real dist, 'Within 40 m of a mapped '||d.kind||coalesce(' ('||d.name||')','') note
    FROM drainage_network d JOIN road_segments r ON ST_DWithin(r.geometry, d.geometry, 0.0004) AND ST_DWithin(r.geometry::geography, d.geometry::geography, 40) WHERE r.layer<=0 AND NOT r.is_bridge
    UNION ALL
    SELECT r.segment_id, 'near_drainage', 0.12::real, w.water_id, round(ST_Distance(r.geometry::geography,w.geometry::geography)::numeric)::real, 'Within 60 m of '||coalesce(w.name,'a mapped '||w.kind)
    FROM water_bodies w JOIN road_segments r ON ST_DWithin(r.geometry, w.geometry, 0.0006) AND ST_DWithin(r.geometry::geography, w.geometry::geography, 60)
    WHERE r.layer<=0 AND NOT r.is_bridge AND ST_Area(w.geometry::geography) > 5000) q
  ORDER BY segment_id, v DESC, dist);
INSERT INTO road_susceptibility(segment_id, score, components, reason_codes, model_version)
  SELECT segment_id, (1 - exp(sum(ln(1 - least(v,0.95)))))::real,
         jsonb_agg(jsonb_build_object('kind',kind,'value',round(v::numeric,3),'ref',ref,'distance_m',dist,'note',note) ORDER BY v DESC, kind),
         array_agg(DISTINCT upper(kind)), '{ver}'
  FROM comp WHERE v > 0.005 GROUP BY segment_id;
"""


def main():
    t = time.time()
    with db.connect(autocommit=True) as conn:
        db.migrate(conn)
        with conn.transaction():
            load_evidence(conn)
        with conn.transaction():
            sample_dem(conn)
        with conn.transaction():
            for st in [s for s in SUSCEPTIBILITY.replace("{ver}", MODEL_VERSION).split(";\n") if s.strip()]:
                conn.execute(st)
        conn.execute("VACUUM ANALYZE road_segments")
        conn.execute("ANALYZE road_susceptibility")
        print("susceptibility", conn.execute("SELECT count(*), round(avg(score)::numeric,3), round(max(score)::numeric,3) FROM road_susceptibility").fetchone())
        for r in conn.execute("SELECT c->>'kind', count(*), round(max((c->>'value')::numeric),2) FROM road_susceptibility, jsonb_array_elements(components) c GROUP BY 1 ORDER BY 2 DESC"):
            print("  ", r)
        for r in conn.execute("SELECT record_kind, link_status, count(*), (SELECT count(*) FROM underpass_edges e JOIN underpasses x USING(underpass_id) WHERE x.record_kind=u.record_kind AND x.link_status=u.link_status) FROM underpasses u GROUP BY 1,2"):
            print("  underpasses", r)
    print(f"done in {time.time() - t:.0f}s")


if __name__ == "__main__":
    main()
