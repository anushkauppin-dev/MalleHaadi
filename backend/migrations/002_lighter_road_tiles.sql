-- z11-12 only need the skeleton; z13 drops private service roads. Keeps low-zoom tiles small.
CREATE OR REPLACE FUNCTION mvt_roads(z integer, x integer, y integer) RETURNS bytea AS $$
  SELECT ST_AsMVT(t, 'roads', 4096, 'geom') FROM (
    SELECT r.segment_id, r.osm_way_id, r.name, r.ref, r.road_class, r.is_tunnel, r.is_bridge, r.oneway,
           round(r.length_m::numeric, 0)::int AS length_m, round(s.score::numeric, 3)::float4 AS susceptibility,
           ST_AsMVTGeom(ST_Transform(r.geometry, 3857), ST_TileEnvelope(z, x, y), 4096, 64) AS geom
    FROM road_segments r LEFT JOIN road_susceptibility s USING (segment_id)
    WHERE r.geometry && ST_Transform(ST_TileEnvelope(z, x, y), 4326)
      AND (z >= 14
        OR (z = 13 AND r.road_class = ANY ('{motorway,trunk,primary,secondary,tertiary,unclassified,residential,motorway_link,trunk_link,primary_link,secondary_link,tertiary_link}'))
        OR (z = 12 AND r.road_class = ANY ('{motorway,trunk,primary,secondary,tertiary,motorway_link,trunk_link}'))
        OR r.road_class = ANY ('{motorway,trunk,primary}'))
  ) t WHERE geom IS NOT NULL;
$$ LANGUAGE sql STABLE STRICT PARALLEL SAFE;
