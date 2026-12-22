const bool = {type:'boolean'};
const number = (minimum, maximum) => ({type:'number', minimum, maximum});
const integer = (minimum, maximum) => ({type:'integer', minimum, maximum});
const text = {type:'string', minLength:1, maxLength:160};
const choice = (...values) => ({type:'string', enum:values});
const object = (properties, required=[]) => ({type:'object', properties, required, additionalProperties:false});
const list = (items, minItems=0, maxItems=Number.MAX_SAFE_INTEGER) => ({type:'array', items, minItems, maxItems});
const xyz = list(number(-100000,100000),3,3);
const normalized = number(0,1);
const points = {
  ...list(xyz,2),
  description:'Ordered XYZ offsets in the object’s own coordinates in metres. Wall, room and roof points use the local XZ plane.',
};
const origin = {parentID:text, name:text, position:xyz, ref:text};
const point = {position:xyz, corner:choice('smooth','both','in','out'), radius:number(0,1000), tension:normalized, chamfer:bool};
const pointID = {id:text, ...point};
const enabled = {enabled:bool};
const heightStop = object({t:normalized, height:number(-100,100)},['t','height']);
const archField = object({key:text, numberValue:number(-100000,100000), choiceValue:text},['key']);
const topology = {closed:bool, grounded:bool};
const wall = {
  ...topology, aligned:bool, seeInside:bool, height:number(-100,100),
  heightMode:choice('relative','world','custom'), thickness:number(.005,50),
  topWidth:number(.01,1), align:choice('inside','outside','centre'), taperSide:choice('inside','outside','both'),
  bulge:number(-1,1), bulgeHeight:normalized, bulgeCurve:choice('arc','belly','sharp','ease-in','ease-out'),
  heightStops:list(heightStop),
};
const roof = {
  ...enabled, preset:text, form:choice('ridge','shed','butterfly','vault','groin'),
  pitch:number(0,3), ridgeAngle:number(0,360), thickness:number(.01,5), wing:choice('hipped','gabled','half','oversail'),
  hip:normalized, hipEnd:number(-1,1), gableCap:normalized, gableCapOverhang:number(0,3),
  overhangEave:number(0,3), overhangRake:number(0,3), ridgeSag:number(0,2), eaveLift:number(0,3),
  eaveLiftReach:normalized, eaveLiftBend:number(-1,1), profile:choice('curve','knee','custom'),
  profileBend:number(-1,1), kneeAt:number(.1,.9),
  slopeCurve:list(list(normalized,2,2),2), gridCell:number(0,12), valleyAt:number(.1,.9), valleyFall:normalized,
  vaultArch:text, vaultPoint:normalized,
  edge:choice('auto','fillet','chamfer','crisp'), edgeSize:number(0,5), edgeInside:bool,
};
const roofTiles = object({enabled:bool, kind:choice('barrel','slate','shingle','seam'),
  detail:choice('draft','final','pieces'), corner:choice('fan','stop'), course:number(.05,2),
  trim:choice('plain','japanese','chinese','european'),
  ridgeEnd:choice('none','bead','block','oni','shachi','chiwen','finial'),
  verge:choice('none','tile','board','roll'),apex:choice('none','ball','jewel','spike'),
  width:number(.05,1), jitter:normalized, style:normalized, seed:integer(-2147483648,2147483647)});
const section = object({kind:choice('arch','ellipse','hull','roundedRect'),
  beam:number(.001,1000),deadrise:number(0,60),depth:number(.001,1000),flare:number(-30,30),
  height:number(.001,1000),lean:number(-.45,.45),radius:number(0,1000),thickness:number(.001,1000),width:number(.001,1000)},['kind']);
const tube = object({...enabled, radius:number(.001,1000), section:text, sectionEnd:text, clearSection:bool, clearSectionEnd:bool,
  width:list(list(normalized,2,2)),
  radialSegments:integer(3,64), ringsPerSegment:integer(2,48), roundedCaps:bool, capChamfer:bool,
  capRoundStart:number(0,1000), capRoundEnd:number(0,1000), thickness:number(0,1000),
  capStart:choice('open','filled','ring'), capEnd:choice('open','filled','ring'),
  ribs:integer(0,64), ribDepth:number(0,.6), flatten:number(0,.95),
  crease:object({keel:number(-1,1),ridge:number(-1,2)},['keel','ridge']),
  leaves:number(0,40), leafSize:number(.001,1000), leafSpread:normalized, leafSide:number(0,360),
  twist:list(object({t:normalized,degrees:number(-720,720)},['t','degrees'])),
  stations:list(object({t:normalized,section},['t','section'])),
  aspect:list(object({t:normalized,across:number(.01,100),up:number(.01,100)},['t','across','up'])),
});
const curve = {
  ...topology,
  tube,
  revolve:object({...enabled,sides:integer(3,17)}),
  road:object({...enabled,kind:choice('path','road'),width:number(.1,40),conform:choice('follow','level','grade')}),
  loft:object({...enabled,through:list(text,1),ruled:bool,rings:integer(1,7)}),
};
const depthRange = number(.005,50);
const opening = {
  station:number(0,100000), width:number(.05,10), height:number(.05,10), sill:number(0,10), head:number(0,10),
  absolute:bool, door:bool, hole:bool, walkThrough:bool, depth:depthRange,
  profile:text, archFields:list(archField),
  archMulti:object({...enabled,column:choice('rounded','square'),count:integer(2,12)}),
  rect:object({corner:choice('none','fillet','chamfer'),edges:choice('all','top','bottom'),
    sizeMode:choice('percent','absolute'),size:number(0,10)}),
  frame:object({...enabled,width:number(.01,.5),depth:depthRange,side:choice('both','inner','outer')}),
  lattice:object({...enabled,style:text,grillWidth:depthRange,grillDepth:depthRange,
    moulding:text, fields:list(archField),
    clearing:object({...enabled,shape:choice('circle','octagon','rect','arch'),width:number(.05,.92),height:number(.05,.92)}),
  }),
  repeat:object({...enabled,mode:choice('count','spacing'),count:integer(2,10000),spacing:number(.01,10000),
    range:list(normalized,2,2)}),
};
const parapet = {...enabled,
  style:choice('square','swallowtail','stepped','pointed','kangura','chinese','dobei','machicolated','plain'),
  detail:choice('draft','final'),loopholes:bool,steps:integer(1,32),
  height:number(.05,10),thickness:number(.05,10),overhang:number(0,10),gap:number(0,10),
  merlonHeight:number(.05,10),merlonWidth:number(.1,10)};
const target = {id:text};
export const constructionSpecs = {
  addRoom: object({...origin, points:{...points,minItems:3}, height:number(.05,100), thickness:number(.005,50),
    floor:bool, ceiling:bool, roof:bool},['points','parentID']),
  addCurve: object({...origin, points,...curve},['points','parentID']),
  addCurvePoint: object({curveID:text,...point,afterID:text,ref:text},['curveID','position']),
  setCurvePoint: object(pointID,['id']),
  removeCurvePoint: object(target,['id']),
  setCurveParameters: object({...target, ...curve},['id']),
  setWallParameters: object({...target, ...wall},['id']),
  setOpeningParameters: object({...target,...opening},['id']),
  setRoofParameters: object({...target,...roof,tiles:roofTiles},['id']),
  setSlab: object({...target,slab:choice('floor','ceiling'),...enabled,thickness:number(.01,5)},['id','slab']),
  setWallTrim: object({...target,slab:choice('floor','ceiling'),kind:choice('none','molding','fillet','chamfer'),
    height:number(.01,.6),projection:number(.005,.3),rounded:bool},['id','slab']),
  setWallParapet: object({...target,...parapet},['id']),
};
