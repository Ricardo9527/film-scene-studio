import {Hn as boundsFor, tr as halfSize, er as windowFor, Un as localPoint} from './scene-node-Dbbxq1Ut.js';
import {VectorTile, Pbf, clipPolyline, clipPolygon} from './geo-vector-reader.mjs';

const openMap = 'https://tiles.openfreemap.org/planet';
const provenance = {
  sourceId: 'openfreemap-osm', label: 'OpenFreeMap · OpenStreetMap', nativeSpacingMetres: 0,
  attribution: 'OpenFreeMap (https://openfreemap.org/) · © OpenMapTiles (https://openmaptiles.org/) · © OpenStreetMap contributors (https://www.openstreetmap.org/copyright), ODbL 1.0 (https://opendatacommons.org/licenses/odbl/1-0/).',
};
const endpoints = new Map([
  ['elevation.nationalmap.gov', /^\/arcgis\/rest\/services\/3DEPElevation\/ImageServer\/exportImage$/],
  ['elevation-tiles-prod.s3.amazonaws.com', /^\/terrarium\/\d+\/\d+\/\d+\.png$/],
  ['services2.arcgis.com', /^\/FiaPA4ga0iQKduv3\/arcgis\/rest\/services\/USA_Structures_View\/FeatureServer\/0\/query$/],
  ['tigerweb.geo.census.gov', /^\/arcgis\/rest\/services\/TIGERweb\/tigerWMS_PhysicalFeatures\/MapServer\/(1|3|5)\/query$/],
  ['hydro.nationalmap.gov', /^\/arcgis\/rest\/services\/nhd\/MapServer\/(9|12)\/query$/],
  ['geo.dot.gov', /^\/server\/rest\/services\/Hosted\/National_Bridge_Inventory\/FeatureServer\/0\/query$/],
  ['asc-pds-services.s3.us-west-2.amazonaws.com', /^\/mosaic\/(Mars\/HRSC_MOLA_Blend\/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2|Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014)\.tif$/],
  ['tiles.openfreemap.org', /^\/planet(?:\/[\w-]+\/\d+\/\d+\/\d+\.pbf)?$/],
]);
export async function publicGeoFetch(input, options = {}) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !endpoints.get(url.hostname)?.test(url.pathname))
    throw Error('地理数据来源不在可用列表中。');
  const range = new Headers(options.headers).get('Range');
  const headers = range && /^bytes=\d+-\d+$/.test(range) ? {Range: range} : {};
  const response = await fetch(url, {method: 'GET', signal: options.signal, headers,
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'});
  if (range && response.status !== 206) {
    await response.body?.cancel();
    throw Error('高程服务未返回所请求的数据片段。');
  }
  return response;
}

let templatePromise;
async function template() {
  if (!templatePromise) templatePromise = (async () => {
    const result = await publicGeoFetch(openMap);
    if (!result.ok) throw Error('OpenFreeMap 未能提供图层目录。');
    const json = await result.json();
    const url = json.tiles?.[0];
    if (typeof url !== 'string' || !/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(url))
      throw Error('OpenFreeMap 图层目录格式已变更。');
    return url;
  })().catch(error => { templatePromise = undefined; throw error; });
  return templatePromise;
}

const tilesAcross = 2 ** 14;
function tileX(lon) { return Math.floor((lon + 180) / 360 * tilesAcross); }
function tileY(lat) {
  const phi = Math.min(85.05112878, Math.max(-85.05112878, lat)) * Math.PI / 180;
  return Math.min(tilesAcross - 1, Math.max(0, Math.floor((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2 * tilesAcross)));
}
const lonAt = x => x / tilesAcross * 360 - 180;
const latAt = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / tilesAcross))) * 180 / Math.PI;

function roadKind(cls) {
  if (['motorway', 'trunk', 'primary'].includes(cls)) return 'primary';
  if (['secondary', 'tertiary'].includes(cls)) return 'secondary';
  if (['minor','service','track','path','raceway','busway','living_street'].includes(cls)) return 'local';
}
function appendGeometry(out, place, bounds, geometry, layer, props, lonOffset) {
  const points = coords => coords.map(([lon, lat]) => localPoint(place, {latitude: lat, longitude: lon + lonOffset}));
  if (geometry.type.includes('Polygon')) {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      // Chisel stores one outside contour per footprint or water body.
      const ring = clipPolygon(polygon[0], bounds);
      if (ring.length < 3) continue;
      const first = ring[0], last = ring.at(-1);
      if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
      if (ring.length < 4) continue;
      if (layer === 'building') {
        // OpenMapTiles supplies render heights, including estimates; they are not surveyed heights.
        const h = Number(props.render_height);
        out.buildings.buildings.push({ring: points(ring), heightMetres: h > 0 ? h : 6, heightIsStated: false});
      } else {
        const kind = ({ocean:'sea', river:'river', lake:'lake', reservoir:'reservoir', pond:'lake'})[props.class] ?? 'lake';
        out.water.bodies.push({ring: points(ring), kind, ...(props.name ? {name:props.name} : {})});
      }
    }
  } else if (layer === 'transportation' && geometry.type.includes('LineString')) {
    const kind = roadKind(props.class);
    if (!kind) return;
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    for (const line of lines) for (const path of clipPolyline(line, bounds)) {
      if (path.length >= 2) out.roads.roads.push({kind, path: points(path)});
    }
  }
}
async function fetchMap(descriptor) {
  const bounds = boundsFor(descriptor.place, halfSize(windowFor(descriptor)));
  const urlTemplate = await template();
  const out = {buildings:{buildings:[], partial:false, provenance}, roads:{roads:[], provenance}, water:{bodies:[], provenance}};
  const jobs = [];
  for (let ix = tileX(bounds.west); ix <= tileX(bounds.east); ix++) {
    const x = (ix % tilesAcross + tilesAcross) % tilesAcross;
    const offset = (ix - x) * 360 / tilesAcross;
    for (let y = tileY(bounds.north); y <= tileY(bounds.south); y++) {
      const clip = [Math.max(bounds.west - offset, lonAt(x)), Math.max(bounds.south, latAt(y+1)),
        Math.min(bounds.east - offset, lonAt(x+1)), Math.min(bounds.north, latAt(y))];
      jobs.push((async () => {
        const url = urlTemplate.replace('{z}', '14').replace('{x}', x).replace('{y}', y);
        const response = await publicGeoFetch(url);
        if (response.status === 204) return;
        if (!response.ok) { templatePromise = undefined; throw Error('OpenFreeMap 图块载入失败。'); }
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!bytes.length) return;
        const tile = new VectorTile(new Pbf(bytes));
        for (const name of ['building','water','transportation']) {
          const layer = tile.layers[name];
          for (let i = 0; i < (layer?.length ?? 0); i++) {
            const feature = layer.feature(i);
            if (name === 'transportation' ? feature.type !== 2 : feature.type !== 3) continue;
            appendGeometry(out, descriptor.place, clip, feature.toGeoJSON(x,y,14).geometry, name, feature.properties, offset);
          }
        }
      })());
    }
  }
  await Promise.all(jobs);
  return out;
}
const mapLoads = new WeakMap();
export async function mapLayer(name, descriptor, preferred) {
  let localSurvey;
  if (preferred) {
    try {
      localSurvey = await preferred();
      const key = {buildings:'buildings', roads:'roads', water:'bodies'}[name];
      if (localSurvey?.[key]?.length) return localSurvey;
    } catch (error) { if (error?.name === 'AbortError') throw error; }
  }
  if ((descriptor.body ?? 'earth') !== 'earth' || Math.abs(descriptor.place.latitude) >= 85) return null;
  const key = JSON.stringify(descriptor.window);
  let current = mapLoads.get(descriptor.place);
  if (!current || current.key !== key) {
    current = {key,promise:fetchMap(descriptor)};
    mapLoads.set(descriptor.place, current);
  }
  try { return (await current.promise)[name]; }
  catch (error) { if (mapLoads.get(descriptor.place) === current) mapLoads.delete(descriptor.place); if (localSurvey) return localSurvey; throw error; }
}
