-- MalleHaadi geospatial foundation. Geometry is EPSG:4326; metre maths uses ::geography or EPSG:32643 (UTM 43N).
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE data_sources (
  source_id    text PRIMARY KEY,
  name         text NOT NULL,
  organisation text,
  source_url   text,
  license      text NOT NULL,
  snapshot_at  timestamptz,          -- what moment the upstream data describes
  ingested_at  timestamptz NOT NULL DEFAULT now(),
  checksum     text,
  meta         jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE road_nodes (
  node_id  bigint PRIMARY KEY,       -- OSM node id
  degree   int NOT NULL,
  geometry geometry(Point,4326) NOT NULL
);

-- One row per undirected piece of road between two graph nodes. Direction is in the four access flags;
-- directed ids are segment_id || ':f' (from_node->to_node, OSM way order) and segment_id || ':b'.
CREATE TABLE road_segments (
  segment_id  text PRIMARY KEY,      -- w<osm_way_id>-<from_node>-<to_node>[-<n>]: stable while OSM topology is unchanged
  osm_way_id  bigint NOT NULL,
  from_node   bigint NOT NULL REFERENCES road_nodes,
  to_node     bigint NOT NULL REFERENCES road_nodes,
  name        text,
  ref         text,
  road_class  text NOT NULL,         -- OSM highway=*
  surface     text,
  layer       int NOT NULL DEFAULT 0,
  is_tunnel   boolean NOT NULL DEFAULT false,
  is_bridge   boolean NOT NULL DEFAULT false,
  oneway      boolean NOT NULL DEFAULT false,
  foot_forward boolean NOT NULL, foot_backward boolean NOT NULL,
  car_forward  boolean NOT NULL, car_backward  boolean NOT NULL,
  length_m    double precision NOT NULL,
  elevation_m real,                  -- mean DEM elevation; NULL = not sampled
  relative_elevation_m real,         -- segment minimum minus mean of surroundings (~300 m); negative = local low point
  tags        jsonb NOT NULL DEFAULT '{}',
  source_id   text NOT NULL REFERENCES data_sources,
  geometry    geometry(LineString,4326) NOT NULL
);
CREATE INDEX idx_roads_geom ON road_segments USING GIST (geometry);
CREATE INDEX idx_roads_geog ON road_segments USING GIST ((geometry::geography));
CREATE INDEX idx_roads_way  ON road_segments (osm_way_id);
CREATE INDEX idx_roads_from ON road_segments (from_node);
CREATE INDEX idx_roads_to   ON road_segments (to_node);
CREATE INDEX idx_roads_class ON road_segments (road_class);

CREATE VIEW directed_edges AS
  SELECT segment_id || ':f' AS edge_id, segment_id, from_node AS source, to_node AS target, length_m,
         foot_forward AS foot, car_forward AS car, geometry FROM road_segments WHERE foot_forward OR car_forward
  UNION ALL
  SELECT segment_id || ':b', segment_id, to_node, from_node, length_m,
         foot_backward, car_backward, ST_Reverse(geometry) FROM road_segments WHERE foot_backward OR car_backward;

CREATE TABLE water_bodies (
  water_id  text PRIMARY KEY,        -- osm way/relation id
  name      text, kind text NOT NULL,
  source_id text NOT NULL REFERENCES data_sources,
  geometry  geometry(MultiPolygon,4326) NOT NULL
);
CREATE INDEX idx_water_geom ON water_bodies USING GIST (geometry);

CREATE TABLE drainage_network (
  drain_id  text PRIMARY KEY,
  name      text, kind text NOT NULL,  -- OSM waterway=*
  is_tunnel boolean NOT NULL DEFAULT false,
  data_quality text NOT NULL DEFAULT 'osm_mapped_incomplete',
  source_id text NOT NULL REFERENCES data_sources,
  geometry  geometry(LineString,4326) NOT NULL
);
CREATE INDEX idx_drain_geom ON drainage_network USING GIST (geometry);

CREATE TABLE places (                -- local search index
  place_id  text PRIMARY KEY,
  name      text NOT NULL, kind text NOT NULL, category text NOT NULL,  -- locality|landmark|station|road|water
  rank      int NOT NULL DEFAULT 50,
  source_id text NOT NULL REFERENCES data_sources,
  bbox      double precision[],
  geometry  geometry(Point,4326) NOT NULL
);
CREATE INDEX idx_places_trgm ON places USING GIN (lower(name) gin_trgm_ops);
CREATE INDEX idx_places_geom ON places USING GIST (geometry);

CREATE TABLE underpasses (
  underpass_id text PRIMARY KEY,
  name         text NOT NULL,
  type         text,
  record_kind  text NOT NULL CHECK (record_kind IN ('documented','osm_mapped')),
  coordinate_quality text NOT NULL,
  -- documented = a cited source describes past flooding here. NULL for osm_mapped: unknown, NOT "not vulnerable".
  historically_vulnerable boolean,
  historical   jsonb,
  source_id    text NOT NULL REFERENCES data_sources,
  link_status  text NOT NULL DEFAULT 'unresolved' CHECK (link_status IN ('exact','inferred','unresolved')),
  link_note    text,
  geometry     geometry(Point,4326) NOT NULL
);
CREATE INDEX idx_underpass_geom ON underpasses USING GIST (geometry);

CREATE TABLE underpass_edges (
  underpass_id text NOT NULL REFERENCES underpasses ON DELETE CASCADE,
  segment_id   text NOT NULL REFERENCES road_segments ON DELETE CASCADE,
  link_method  text NOT NULL,
  distance_m   double precision NOT NULL,
  PRIMARY KEY (underpass_id, segment_id)
);
CREATE INDEX idx_up_edges_seg ON underpass_edges (segment_id);

CREATE TABLE flood_incidents (
  incident_id  text PRIMARY KEY,
  name         text NOT NULL, area text, category text NOT NULL,
  event_period text, description text,
  coordinate_quality text NOT NULL,
  source_org   text, source_url text, source_year int,
  confidence_note text,
  verification_status text NOT NULL,
  is_illustrative boolean NOT NULL DEFAULT false,
  observed_at  timestamptz, published_at timestamptz, ingested_at timestamptz NOT NULL DEFAULT now(),
  source_id    text NOT NULL REFERENCES data_sources,
  raw          jsonb NOT NULL,
  geometry     geometry(Point,4326) NOT NULL
);
CREATE INDEX idx_flood_geom ON flood_incidents USING GIST (geometry);
CREATE INDEX idx_flood_cat  ON flood_incidents (category);

CREATE TABLE community_reports (
  report_id    text PRIMARY KEY,
  category     text NOT NULL, severity text NOT NULL, observation text NOT NULL, status text NOT NULL,
  source       text NOT NULL,
  observed_at  timestamptz NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  payload      jsonb NOT NULL,
  geometry     geometry(Point,4326) NOT NULL
);
CREATE INDEX idx_reports_geom ON community_reports USING GIST (geometry);
CREATE INDEX idx_reports_time ON community_reports (observed_at);
CREATE INDEX idx_reports_status ON community_reports (status);

CREATE TABLE weather_cells (
  provider text NOT NULL, cell_id text NOT NULL,
  forecast_valid_at timestamptz NOT NULL,
  fetched_at timestamptz NOT NULL,
  precipitation_mm real, probability_pct real,   -- NULL = provider returned nothing; never 0
  resolution_note text,
  geometry geometry(Polygon,4326) NOT NULL,
  PRIMARY KEY (provider, cell_id, forecast_valid_at)
);
CREATE INDEX idx_wx_geom ON weather_cells USING GIST (geometry);
CREATE INDEX idx_wx_time ON weather_cells (forecast_valid_at);

-- Static susceptibility per segment. Versioned heuristic, not a flood probability.
CREATE TABLE road_susceptibility (
  segment_id    text PRIMARY KEY REFERENCES road_segments ON DELETE CASCADE,
  score         real NOT NULL,       -- 0..1 relative index
  components    jsonb NOT NULL,      -- [{kind, value, ref, distance_m, note}]
  reason_codes  text[] NOT NULL,
  model_version text NOT NULL,
  assessed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_susc_score ON road_susceptibility (score);

CREATE TABLE simulation_runs (
  run_id           text PRIMARY KEY,
  baseline_version text NOT NULL,
  scenario_inputs  jsonb NOT NULL,
  result           jsonb NOT NULL,
  engine_version   text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ---- Vector tiles (served by Martin) ----
CREATE FUNCTION mvt_roads(z integer, x integer, y integer) RETURNS bytea AS $$
  SELECT ST_AsMVT(t, 'roads', 4096, 'geom') FROM (
    SELECT r.segment_id, r.osm_way_id, r.name, r.ref, r.road_class, r.is_tunnel, r.is_bridge, r.oneway,
           round(r.length_m::numeric, 0)::int AS length_m,
           round(s.score::numeric, 3)::float4 AS susceptibility,
           ST_AsMVTGeom(ST_Transform(r.geometry, 3857), ST_TileEnvelope(z, x, y), 4096, 64) AS geom
    FROM road_segments r LEFT JOIN road_susceptibility s USING (segment_id)
    WHERE r.geometry && ST_Transform(ST_TileEnvelope(z, x, y), 4326)
      AND (z >= 14
        OR (z = 13 AND r.road_class = ANY ('{motorway,trunk,primary,secondary,tertiary,unclassified,residential,motorway_link,trunk_link,primary_link,secondary_link,tertiary_link}'))
        OR r.road_class = ANY ('{motorway,trunk,primary,secondary,tertiary,motorway_link,trunk_link,primary_link}'))
  ) t WHERE geom IS NOT NULL;
$$ LANGUAGE sql STABLE STRICT PARALLEL SAFE;

CREATE FUNCTION mvt_water(z integer, x integer, y integer) RETURNS bytea AS $$
  SELECT (SELECT coalesce(ST_AsMVT(t, 'drains', 4096, 'geom'), '') FROM (
            SELECT drain_id, name, kind, is_tunnel,
                   ST_AsMVTGeom(ST_Transform(geometry, 3857), ST_TileEnvelope(z, x, y), 4096, 64) AS geom
            FROM drainage_network WHERE geometry && ST_Transform(ST_TileEnvelope(z, x, y), 4326)) t WHERE geom IS NOT NULL)
      || (SELECT coalesce(ST_AsMVT(t, 'water', 4096, 'geom'), '') FROM (
            SELECT water_id, name, kind,
                   ST_AsMVTGeom(ST_Transform(geometry, 3857), ST_TileEnvelope(z, x, y), 4096, 64) AS geom
            FROM water_bodies WHERE geometry && ST_Transform(ST_TileEnvelope(z, x, y), 4326)) t WHERE geom IS NOT NULL);
$$ LANGUAGE sql STABLE STRICT PARALLEL SAFE;
