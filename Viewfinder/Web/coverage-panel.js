import {Vector3} from './vendor/three.module.js';
import {sampleDepth,referenceView,coverageScene,cameraLens,evaluateCoverage} from './coverage.js';

import {depthSummary,frameCoverage} from './frame-inspection.js';

const hints = {
  good:'适合补拍。与已有照片有重叠，也能拍到新内容。',
  unseen:'大部分画面缺少参考。请转向已有机位拍到的区域。',
  close:'已有画面的特写。可增加局部细节。',
  redundant:'与已有画面大多重复。移动或转动相机试试。',
  unknown:'深度数据不足，暂时无法判断取景效果。',
};
const right = new Vector3(1,0,-1).normalize();
const up = new Vector3(-1,2,-1).normalize();
const edges = [[0,1],[0,2],[1,3],[2,3],[4,5],[4,6],[5,7],[6,7],[0,4],[1,5],[2,6],[3,7]];

function path(parent, d) {
  const item = document.createElementNS('http://www.w3.org/2000/svg','path');
  item.setAttribute('vector-effect','non-scaling-stroke');
  item.setAttribute('d',d);
  parent.append(item);
  return item;
}

function drawScene(svg, scene) {
  const {min,max} = scene.bounds;
  const point = new Vector3();
  function project(p) {
    point.subVectors(p,scene.center).multiplyScalar(.78/scene.radius);
    return point.dot(right).toFixed(3)+' '+(-point.dot(up)).toFixed(3);
  }
  function frustum({position,rotation,intrinsics:k}, size) {
    const origin = project(position);
    const corners = [[0,0],[k.width,0],[k.width,k.height],[0,k.height]].map(([x,y]) =>
      project(new Vector3((x-k.cx)/k.fx,(k.cy-y)/k.fy,-1)
        .multiplyScalar(scene.radius*size).applyQuaternion(rotation).add(position)));
    const face = 'M'+corners.join('L')+'Z';
    return {origin, face, outline:face+corners.map(p => 'M'+origin+'L'+p).join('')};
  }

  const box = svg.querySelector('.bounds'), references = svg.querySelector('.references');
  const links = svg.querySelector('.links');
  box.replaceChildren();
  references.replaceChildren();
  links.replaceChildren();
  const corners = Array.from({length:8},(_,i) =>
    project(new Vector3(i&1 ? max.x:min.x, i&2 ? max.y:min.y, i&4 ? max.z:min.z)));
  for (const [a,b] of edges) path(box,'M'+corners[a]+'L'+corners[b]);
  const cameras = scene.views.map(view => {
    const {origin,outline} = frustum(view,.06);
    const item = path(references,outline);
    item.dataset.cameraId = view.id;
    return {id:view.id,origin,item};
  });
  const lines = cameras.slice(0,3).map(() => path(links,''));
  return (camera,result) => {
    const {origin,face,outline} = frustum(camera,.12);
    const [x,y] = origin.split(' ').map(Number);
    svg.setAttribute('viewBox',[x-.6,y-.6,1.2,1.2].join(' '));
    svg.querySelector('.face').setAttribute('d',face);
    svg.querySelector('.live').setAttribute('d',outline);
    for (const {id,item} of cameras) {
      const link = result.connections.find(link => link.id === id);
      item.setAttribute('opacity',link ? .55+.45*link.overlap : .32);
    }
    lines.forEach((line,i) => {
      const link = result.connections[i];
      line.setAttribute('visibility',link ? 'visible' : 'hidden');
      if (!link) return;
      const target = cameras.find(camera => camera.id === link.id);
      line.setAttribute('d','M'+origin+'L'+target.origin);
      line.setAttribute('opacity',.2+.65*link.overlap);
    });
  };
}

export function coveragePanel(assets, camera) {
  const panel = document.querySelector('#coverage');
  const button = panel.querySelector('button'), figure = panel.querySelector('figure');
  const svg = figure.querySelector('svg'), value = button.querySelector('.value');
  const bar = button.querySelector('.fill');
  const cache = assets.map(({data,k}) => ({samples:sampleDepth(data,k)}));
  let scene, renderMap, previous, open = false;
  panel.hidden = false;

  function update() {
    // The rendered world matrices also reflect uncommitted gizmo drags.
    let changed = !scene;
    const views = [];
    for (const {group,index,k} of assets) {
      const entry = cache[index];
      if (entry.visible !== group.visible) changed = true;
      entry.visible = group.visible;
      if (!group.visible) continue;
      if (!entry.matrix?.equals(group.matrixWorld)) {
        entry.matrix = group.matrixWorld.clone();
        entry.view = referenceView(index,entry.matrix,k,entry.samples);
        changed = true;
      }
      views.push(entry.view);
    }
    if (changed) {
      scene = coverageScene(views);
      renderMap = null;
    }
    if (!changed && previous?.fov === camera.fov && previous.position.equals(camera.position)
        && previous.rotation.equals(camera.quaternion)) return;
    const live = {position:camera.position.clone(),rotation:camera.quaternion.clone(),
      intrinsics:cameraLens(camera.fov,assets[0].k),fov:camera.fov};
    previous = live;
    const result = evaluateCoverage(scene,live);
    update.result = result;
    const percent = result.overlap === null ? null : Math.round(100*result.overlap);
    panel.dataset.status = result.status;
    value.textContent = percent === null ? '—' : percent+'%';
    bar.style.width = (percent ?? 0)+'%';
    button.title = open ? hints[result.status] : '展开取景覆盖率';
    button.setAttribute('aria-label',open ? '收起取景覆盖率，'+value.textContent+'。'+button.title : button.title);
    figure.hidden = !open || !scene.views.length;
    if (!figure.hidden) {
      renderMap ??= drawScene(svg,scene);
      renderMap(live,result);
    }
  }
  button.addEventListener('click',() => {
    open = !open;
    button.setAttribute('aria-expanded',String(open));
    previous = null;
    update();
  });
  button.addEventListener('keydown',event => {
    if (event.code === 'Space') event.stopPropagation();
  });
  update.invalidateFrame = index => {
    const a=assets[index];
    cache[index]={samples:sampleDepth(a.data,a.k)};
    scene=null;previous=null;
  };
  update.inspect = (index, hidden) => {
    const asset=assets[index];
    if (!asset) throw new Error('照片已移除');
    const excluded=Array.isArray(hidden) ? new Set(hidden) : null;
    const visible=[];
    let target;
    for (const a of assets) {
      const included=excluded ? !excluded.has(a.index) : a.group.visible;
      if (!included && a.index!==index) continue;
      a.group.updateWorldMatrix(true,false);
      const entry=cache[a.index];
      // Never mutate the live coverage cache here: its redraw tracks matrix changes.
      const v=referenceView(a.index,a.group.matrixWorld,a.k,entry.samples);
      if (included) visible.push(v);
      if (a.index===index) target=v;
    }
    return {...depthSummary(asset.data,asset.k), ...frameCoverage(visible,target)};
  };
  return update;
}
