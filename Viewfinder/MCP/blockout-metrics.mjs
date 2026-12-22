// Measurements on registered camera-Z rasters. Unitless ratios use the valid
// reference footprint; an unknown denominator stays null, never a pass.
const valid = z => z > 0 && Number.isFinite(z);
const fraction = (n, total) => total ? n / total : null;
const degrees = 180 / Math.PI;
const surfaceNames = [null, 'vertical', 'horizontal', 'slope'];
const palette = [[24,24,32], [255,0,180], [255,72,48], [48,148,255], [88,98,110]];
const invalid = 0, missing = 1, near = 2, far = 3, close = 4;
const text = s => typeof s === 'string' && s.trim().length > 0;

function checkInputs({width,height,intrinsics,reference,model,ids,regions,up}) {
  const size = width * height;
  if (![width,height,size].every(n => Number.isSafeInteger(n) && n > 0))
    throw Error('width / height 必须是正整数像素。');
  const {fx,fy,cx,cy} = intrinsics ?? {};
  if (![fx,fy,cx,cy].every(Number.isFinite) || fx <= 0 || fy <= 0 ||
      (intrinsics.width !== undefined && intrinsics.width !== width) ||
      (intrinsics.height !== undefined && intrinsics.height !== height))
    throw Error('intrinsics 需要同尺寸的像素标定和正焦距。');
  if (!Array.isArray(up) || up.length !== 3 || ![...up].every(Number.isFinite) ||
      Math.abs(Math.hypot(...up) - 1) > .001)
    throw Error('up 必须是相机 RUB 空间的单位向量。');
  for (const [name,data,Type] of [['reference',reference,Float32Array],['model',model,Float32Array],['ids',ids,Uint32Array]])
    if (!(data instanceof Type) || data.length !== size)
      throw Error(name + ' 必须是与标定尺寸一致的 ' + Type.name + '。');
  if (!Array.isArray(regions)) throw Error('regions 必须是数组。');
  for (const region of regions) {
    const {label,group,box,surface='any',expectedIDs=[]} = region ?? {};
    if (!text(label) || (group !== undefined && !text(group))) throw Error('区域 label 和可选 group 需要非空名称。');
    if (!Array.isArray(box) || box.length !== 4 || ![...box].every(Number.isSafeInteger) ||
        box[0] < 0 || box[1] < 0 || box[2] <= 0 || box[3] <= 0 ||
        box[0]+box[2] > width || box[1]+box[3] > height)
      throw Error(label + ' 的 box 需要图内整数像素 [x,y,w,h]。');
    if (!Array.isArray(expectedIDs) || new Set(expectedIDs).size !== expectedIDs.length ||
        ![...expectedIDs].every(id => Number.isInteger(id) && id > 0 && id <= 0xffffffff))
      throw Error(label + ' 的 expectedIDs 必须为不重复的非零 uint32 数组。');
    if (!['any','vertical','horizontal','slope'].includes(surface))
      throw Error(label + ' 的 surface 无效。');
  }
}

// Fit inverse Z (affine for a perspective plane) over a local patch, discarding
// holes, depth steps and changes of model ID. The intercept is fitted too, so
// asymmetrical support at silhouettes does not tilt a flat wall. As in
// alignment.mjs, P = Z * ((x+.5-cx)/fx, (cy-y-.5)/fy, -1).
function fitNormal(depth, ids, camera, x, y, i, rgb, result) {
  const center = depth[i];
  if (!valid(center)) return 0;
  const {width,height,fx,fy,cx,cy,radius,step,up} = camera;
  let n=0, sx=0, sy=0, sq=0, xx=0, xy=0, yy=0, xq=0, yq=0;
  const left = Math.max(-radius,-x), right = Math.min(radius,width-x-1);
  for (let v=Math.max(-radius,-y); v<=Math.min(radius,height-y-1); v++) {
    for (let u=left; u<=right; u++) {
      const j = i + v*width + u, z = depth[j];
      if (!valid(z) || (ids && ids[i] !== ids[j]) || Math.abs(z-center) > step*Math.min(center,z)) continue;
      const q = center/z - 1;
      n++; sx+=u; sy+=v; sq+=q;
      xx+=u*u; xy+=u*v; yy+=v*v; xq+=u*q; yq+=v*q;
    }
  }
  if (n < 3) return 0;
  xx-=sx*sx/n; xy-=sx*sy/n; yy-=sy*sy/n; xq-=sx*sq/n; yq-=sy*sq/n;
  const det = xx*yy-xy*xy;
  if (det < 1e-8) return 0;
  const a = (xq*yy-yq*xy)/det, b = (yq*xx-xq*xy)/det;
  const nx = -fx*a, ny = fy*b, nz = 1+(sq-a*sx-b*sy)/n-a*(x+.5-cx)-b*(y+.5-cy);
  const length = Math.sqrt(nx*nx+ny*ny+nz*nz);
  if (!valid(length)) return 0;
  result[0]=nx/length; result[1]=ny/length; result[2]=nz/length;
  for (let k=0; k<3; k++) rgb[i*3+k] = Math.round((1+result[k])*127.5);
  const cosine = Math.abs(result[0]*up[0] + result[1]*up[1] + result[2]*up[2]);
  return cosine <= Math.sin(Math.PI/12) ? 1 : cosine >= Math.cos(Math.PI/12) ? 2 : 3;
}

function inspectPixels({width,height,intrinsics,reference,model,ids,up}) {
  const size = width*height, focal = Math.min(intrinsics.fx,intrinsics.fy);
  const camera = {...intrinsics,width,height,up:up.map(v => v/Math.hypot(...up)),
    radius: focal >= 600 ? 4 : 2, step: Math.min(.25, Math.max(.04, 2/focal))};
  const depthRGB = new Uint8Array(size*3), normalRGB = new Uint8Array(size*3), referenceNormalRGB = new Uint8Array(size*3);
  const refSurface = new Uint8Array(size), modelSurface = new Uint8Array(size);
  const flags = new Uint8Array(size), angles = new Float32Array(size).fill(NaN);
  const r = [0,0,0], m = [0,0,0];
  for (let y=0, i=0; y<height; y++) {
    for (let x=0; x<width; x++,i++) {
      const a = reference[i], b = model[i];
      // Compare thresholds at input precision: Float32(1.1) is slightly above 1.1.
      flags[i] = !valid(a) ? invalid : !valid(b) ? missing
        : b < Math.fround(a*.9) ? near : b > Math.fround(a*1.1) ? far : close;
      depthRGB.set(palette[flags[i]], i*3);
      refSurface[i] = fitNormal(reference,null,camera,x,y,i,referenceNormalRGB,r);
      modelSurface[i] = fitNormal(model,ids,camera,x,y,i,normalRGB,m);
      if (refSurface[i] && modelSurface[i]) {
        const dot = r[0]*m[0] + r[1]*m[1] + r[2]*m[2];
        angles[i] = Math.acos(Math.max(-1, Math.min(1, dot))) * degrees;
      }
    }
  }
  return {flags,angles,refSurface,modelSurface,depthRGB,normalRGB,referenceNormalRGB};
}

// Linear interpolation on sorted observations, matching alignment.mjs.
function percentile(sorted, p=.5) {
  if (!sorted.length) return null;
  const k = (sorted.length-1)*p, i = Math.floor(k);
  return sorted[i] + (k-i)*(sorted[Math.ceil(k)]-sorted[i]);
}

function dominant(counts) {
  const peak = Math.max(counts[1],counts[2],counts[3]);
  if (!peak) return null;
  return peak*2 > counts[1]+counts[2]+counts[3] ? surfaceNames[counts.indexOf(peak,1)] : 'mixed';
}

function rates(counts, normalPixels, mismatches) {
  const referencePixels = counts[missing]+counts[near]+counts[far]+counts[close];
  const matchedPixels = referencePixels-counts[missing];
  const reasons = [];
  if (!referencePixels) reasons.push('no_reference');
  else {
    if (counts[missing] >= .1*referencePixels) reasons.push('missing');
    if (counts[near] >= .1*referencePixels) reasons.push('too_near');
    if (counts[far] >= .1*referencePixels) reasons.push('too_far');
    if (!normalPixels && matchedPixels) reasons.push('no_normals');
    if (normalPixels && mismatches >= .1*normalPixels) reasons.push('normal_mismatch');
  }
  return {referencePixels,matchedPixels,coverage:fraction(matchedPixels,referencePixels),
    missingFraction:fraction(counts[missing],referencePixels),nearFraction:fraction(counts[near],referencePixels),
    farFraction:fraction(counts[far],referencePixels),normalPixels,normalMismatchFraction:fraction(mismatches,normalPixels),reasons};
}

function measureArea(data, maps, scratch, {box,expectedIDs=[],surface='any'}) {
  const {width,reference,model,ids} = data, {flags,angles,refSurface,modelSurface} = maps;
  const [x,y,w,h] = box, objects = new Map();
  const counts = [0,0,0,0,0], refCounts = [0,0,0,0], modelCounts = [0,0,0,0];
  let r=0, m=0, n=0, mismatches=0;
  for (let row=y; row<y+h; row++) {
    const start = row*width+x;
    for (let i=start; i<start+w; i++) {
      const id = ids[i];
      if (id && valid(model[i])) objects.set(id, (objects.get(id) ?? 0)+1);
      counts[flags[i]]++;
      if (flags[i] === invalid) continue;
      scratch.reference[r++] = reference[i];
      refCounts[refSurface[i]]++;
      if (flags[i] === missing) continue;
      scratch.model[m] = model[i];
      scratch.relative[m++] = (model[i]-reference[i])/reference[i];
      modelCounts[modelSurface[i]]++;
      if (Number.isFinite(angles[i])) {
        scratch.angles[n++] = angles[i];
        if (angles[i] > 25) mismatches++;
      }
    }
  }
  const stats = rates(counts,n,mismatches);
  const referenceSurface = dominant(refCounts), measuredSurface = dominant(modelCounts);
  const visibleObjects = Array.from(objects, ([id,pixels]) => ({id,pixels})).sort((a,b) => b.pixels-a.pixels || a.id-b.id);
  const missingExpectedIDs = expectedIDs.filter(id => !objects.has(id));
  if (missingExpectedIDs.length) stats.reasons.push('missing_expected_ids');
  if (surface !== 'any') {
    if (!measuredSurface) stats.reasons.push('surface_unknown');
    else if (surface !== measuredSurface) stats.reasons.push('surface_mismatch');
    if (referenceSurface && surface !== referenceSurface) stats.reasons.push('reference_surface_mismatch');
  }
  const relative = scratch.relative.subarray(0,m).sort(), normal = scratch.angles.subarray(0,n).sort();
  const medianRelativeError = percentile(relative);
  for (let i=0; i<m; i++) relative[i] = Math.abs(relative[i]);
  relative.sort();
  return {...stats,pixels:w*h,referenceFraction:r/(w*h),
    referenceMedianZ:percentile(scratch.reference.subarray(0,r).sort()),modelMedianZ:percentile(scratch.model.subarray(0,m).sort()),
    medianRelativeError,medianAbsRelativeError:percentile(relative),p90AbsRelativeError:percentile(relative,.9),
    medianNormalDegrees:percentile(normal),p90NormalDegrees:percentile(normal,.9),
    referenceSurface,modelSurface:measuredSurface,visibleObjects,visibleIDs:visibleObjects.map(o => o.id),missingExpectedIDs};
}

// Exclude the union of annotated rectangles, including overlaps. A tile box
// gives the search area, not a predicted semantic object boundary.
function suspectTiles({width,height,regions}, {flags,angles}) {
  const marked = new Uint8Array(width*height);
  for (const {box:[x,y,w,h]} of regions)
    for (let i=y*width+x; i<(y+h)*width+x; i+=width) marked.fill(1,i,i+w);
  const result = [], dx = Math.ceil(width/12), dy = Math.ceil(height/8);
  for (let y=0; y<height; y+=dy) {
    for (let x=0; x<width; x+=dx) {
      const w = Math.min(width-x,dx), h = Math.min(height-y,dy), counts = [0,0,0,0,0];
      let n=0, mismatches=0;
      for (let v=y; v<y+h; v++) {
        for (let i=v*width+x; i<v*width+x+w; i++) {
          if (marked[i]) continue;
          counts[flags[i]]++;
          if (Number.isFinite(angles[i])) {
            n++;
            if (angles[i] > 25) mismatches++;
          }
        }
      }
      const stats = rates(counts,n,mismatches);
      if (stats.referencePixels && stats.reasons.length) result.push({box:[x,y,w,h],...stats});
    }
  }
  return result;
}

export function measureBlockout({width,height,intrinsics,reference,model,ids,regions=[],up=[0,1,0]}) {
  const data = {width,height,intrinsics,reference,model,ids,regions,up};
  checkInputs(data);
  const maps = inspectPixels(data);
  const size = width*height;
  const scratch = {reference:new Float32Array(size),model:new Float32Array(size),
    relative:new Float64Array(size),angles:new Float32Array(size)};
  const summary = measureArea(data,maps,scratch,{box:[0,0,width,height]});
  summary.suspectTiles = suspectTiles(data,maps);
  return {summary,regions:regions.map(({label,group,box,expectedIDs=[],surface='any'}) => ({
    label,group,box:[...box],expectedIDs:[...expectedIDs],surface,
    ...measureArea(data,maps,scratch,{box,expectedIDs,surface})
  })),depthRGB:maps.depthRGB,normalRGB:maps.normalRGB,referenceNormalRGB:maps.referenceNormalRGB};
}

const key=id=>'#'+id.toString(16).padStart(6,'0');
export function resolveGroups({nodes,idMap,regions},measured){
  const byID=new Map(nodes.map(n=>[n.id,n]));
  for(let i=0;i<measured.length;i++){
    const item=measured[i],plan=regions[i];
    const owners=new Set(item.visibleIDs.map(code=>idMap[key(code)]));
    const matches=nodes.filter(n=>n.kind==='group' && (n.id===plan.group||n.name===plan.group));
    if(matches.length!==1) item.reasons.push(matches.length?'group_ambiguous':'group_missing');
    else {
      const id=matches[0].id;
      item.groupID=id;
      const underGroup=code=>{
        const seen=new Set();
        let owner=idMap[key(code)];
        while(owner && !seen.has(owner)){
          if(owner===id)return true;
          seen.add(owner);owner=byID.get(owner)?.parentID;
        }
        return false;
      };
      item.groupPixels=item.visibleObjects.reduce((n,o)=>n+(underGroup(o.id)?o.pixels:0),0);
      if(!item.groupPixels) item.reasons.push('group_occluded');
    }
    item.missingNodeIDs=(plan.nodeIDs??[]).filter(id=>!owners.has(id));
    if(item.missingNodeIDs.length && !item.reasons.includes('missing_expected_ids'))
      item.reasons.push('missing_expected_ids');
  }
}
