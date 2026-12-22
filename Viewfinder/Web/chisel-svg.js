import {SVGLoader} from './vendor/loaders/SVGLoader.js';

// Place independent SVG subpaths together on the XZ plane. One SVG user unit
// is one centimetre. The source origin is translated to the drawing centre.
export function svgCurvePaths(text) {
  const loader = new SVGLoader();
  loader.defaultDPI = 96;
  const {paths, xml} = loader.parse(text);
  if (xml.localName !== 'svg') throw new Error('文件不是有效的 SVG。');
  const runs = paths.flatMap(path => path.subPaths.map(sub => sub.getPoints()));
  const valid = runs.filter(points => points.length >= 2 && points.some(p => !p.equals(points[0])));
  if (!valid.length) throw new Error('SVG 中没有可用的矢量路径。');
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const run of valid) for (const point of run) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error('SVG 路径坐标无效。');
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const x = (minX + maxX) / 2, y = (minY + maxY) / 2;
  return valid.map(run => run.map(p => ({x:(p.x-x)/100, y:0, z:(p.y-y)/100})));
}
