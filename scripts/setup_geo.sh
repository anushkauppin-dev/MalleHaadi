#!/usr/bin/env bash
# Builds the whole geospatial stack from upstream open data. Safe to re-run: finished downloads are kept.
#   scripts/setup_geo.sh            first install
#   REFRESH=1 scripts/setup_geo.sh  fetch new OSM / tile data and rebuild the graph
set -euo pipefail
cd "$(dirname "$0")/.."
BBOX=77.3,12.7,77.9,13.3
GH=11.1; PMT=1.31.2
OSM_URL=https://download.openstreetmap.fr/extracts/asia/india/karnataka-latest.osm.pbf
DC="docker compose -f infra/docker-compose.yml"
mkdir -p geodata/{raw,tiles,graphhopper} tools
if [ "${REFRESH:-0}" = 1 ]; then rm -rf geodata/raw/*.pbf geodata/tiles/*.pmtiles; docker run --rm -v "$PWD/geodata/graphhopper:/gh:z" --entrypoint rm debian:stable-slim -rf /gh/graph-cache; fi

if [ ! -x tools/pmtiles ]; then
  t=$(mktemp -d); curl -fsSL "https://github.com/protomaps/go-pmtiles/releases/download/v$PMT/go-pmtiles_${PMT}_Linux_x86_64.tar.gz" | tar -xz -C "$t" pmtiles; mv "$t/pmtiles" tools/; rmdir "$t"
fi
jar=geodata/graphhopper/graphhopper-web-$GH.jar
if [ ! -f "$jar" ]; then
  u=https://repo1.maven.org/maven2/com/graphhopper/graphhopper-web/$GH/graphhopper-web-$GH.jar
  curl -fsSL -o "$jar.part" "$u"; echo "$(curl -fsSL "$u.sha256")  $jar.part" | sha256sum -c -; mv "$jar.part" "$jar"
fi
if [ ! -f geodata/raw/bengaluru.osm.pbf ]; then
  docker build -q -t rainroute/osmium infra/osmium
  [ -f geodata/raw/karnataka.osm.pbf ] || { curl -fL -o geodata/raw/k.part "$OSM_URL"; mv geodata/raw/k.part geodata/raw/karnataka.osm.pbf; }
  osmium() { docker run --rm -v "$PWD/geodata/raw:/d:z" rainroute/osmium "$@"; }
  osmium extract -b $BBOX --strategy=smart --set-bounds -O -o /d/bengaluru.osm.pbf /d/karnataka.osm.pbf
  osmium fileinfo -g header.option.osmosis_replication_timestamp /d/karnataka.osm.pbf > geodata/raw/SNAPSHOT
fi
if [ ! -f geodata/tiles/basemap.pmtiles ]; then
  for i in 1 2 3 4 5 6; do d=$(date -u -d "-$i day" +%Y%m%d); curl -fsI "https://build.protomaps.com/$d.pmtiles" >/dev/null && break; done
  tools/pmtiles extract "https://build.protomaps.com/$d.pmtiles" geodata/tiles/basemap.pmtiles --bbox=$BBOX
fi
[ -f geodata/tiles/terrain.pmtiles ] || tools/pmtiles extract https://download.mapterhorn.com/planet.pmtiles geodata/tiles/terrain.pmtiles --bbox=$BBOX

[ -d backend/.venv ] || python3 -m venv backend/.venv
backend/.venv/bin/python -m pip --version >/dev/null 2>&1 && backend/.venv/bin/python -m pip install -q -r backend/requirements-geo.txt || uv pip install -q --python backend/.venv/bin/python -r backend/requirements-geo.txt
$DC up -d
( cd backend
  .venv/bin/python -m geo.db
  .venv/bin/python -m geo.import_osm ../geodata/raw/bengaluru.osm.pbf
  .venv/bin/python -m geo.enrich
  until curl -fs http://127.0.0.1:8989/health >/dev/null; do echo "waiting for GraphHopper..."; sleep 5; done
  .venv/bin/python -m geo.gh_spike
  [ -f app/data/rain_climatology.json ] && [ "${REFRESH:-0}" != 1 ] || .venv/bin/python -m geo.fetch_climatology     # real rain history (Open-Meteo ERA5)
  .venv/bin/python -m geo.make_demo_seeds )
$DC restart martin            # drop cached tiles built from the previous import
echo "Geo stack ready."
