// Population order in the packaged index breaks ties among cities with the same name.
let indexPromise;
const normalize = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
export function indexCities(rows) {
  return rows.map(([name, country, division, latitude, longitude, aliases]) => {
    const label = name + ', ' + [division, country].filter(Boolean).join(' · ');
    const names = [...new Set([label, name, ...aliases.split('|')].filter(Boolean).map(normalize))];
    return {names, place: {label, latitude, longitude, resolvedBy: 'GeoNames'}};
  });
}
export function findCities(cities, query) {
  const term = normalize(query);
  if (!term) return [];
  const matches = [], prefixes = [];
  for (const city of cities) {
    if (city.names.includes(term)) matches.push(city.place);
    else if (prefixes.length < 5 && city.names.some(name => name.startsWith(term))) prefixes.push(city.place);
    if (matches.length === 5) break;
  }
  return [...matches, ...prefixes].slice(0, 5);
}
export async function placeSuggestions({data: {query}}) {
  if (!indexPromise) indexPromise = (async () => {
    const response = await fetch(new URL('./geonames-cities.json.gz', import.meta.url));
    if (!response.ok) throw Error('无法读取内置 GeoNames 城市索引。');
    const rows = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
    return indexCities(rows);
  })().catch(error => { indexPromise = undefined; throw error; });
  return findCities(await indexPromise, query);
}

export function surveySummary(geo) {
  const sources = [geo.provenance, geo.footprints?.provenance, geo.roadways?.provenance,
    geo.waterbodies?.provenance, geo.bridges?.provenance];
  return [...new Set(sources.map(s => s?.attribution).filter(Boolean))].join('\n') ||
    '载入后可查看数据来源。';
}
export function layerStatus(geo, hydroFailed) {
  if (!geo.samples.bytes) return '高程尚未载入';
  if ((geo.descriptor.body ?? 'earth') !== 'earth') return '行星高程';
  const count = (field, items) => geo[field] ? String(geo[field][items].length) : '待载入';
  const bridges = geo.bridges ? String(geo.bridges.bridges.length) : '无调查数据';
  return '建筑 ' + count('footprints','buildings') + ' · 道路 ' + count('roadways','roads') +
    ' · 水面 ' + (hydroFailed ? '读取失败' : count('waterbodies','bodies')) + ' · 周边桥梁 ' + bridges;
}

let noticesPromise;
export function geoNotices() {
  noticesPromise ??= fetch(new URL('./geo-notices.txt', import.meta.url))
    .then(response => { if (!response.ok) throw Error('无法读取本地数据来源。'); return response.text(); })
    .catch(error => { noticesPromise = undefined; throw error; });
  return noticesPromise;
}
