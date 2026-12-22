const object = (properties, required = []) => ({type:'object',properties,required,additionalProperties:false});
const string = {type:'string',minLength:1,maxLength:160};
const bool = {type:'boolean'};
const number = (minimum,maximum) => ({type:'number',minimum,maximum});
const integer = (minimum,maximum) => ({type:'integer',minimum,maximum});
const choice = (...values) => ({type:'string',enum:values});
const array = (items,minItems,maxItems) => ({type:'array',items,minItems,maxItems});
const axis = choice('x','y','z');
const fraction = number(0,1);
const position = array(number(-100000,100000),3,3);
const interval = object({min:number(-100000,100000),max:number(-100000,100000)},['min','max']);
const filter = object({...interval.properties,falloff:number(0,100000)},interval.required);
const spread = object({bounds:interval,by:choice('random','distribution'),space:choice('local','global'),perAxis:bool,
  x:interval,y:interval,z:interval},['bounds']);
const curveMap = array(object({x:number(0,360),y:number(-100000,100000)},['x','y']),2);
export const placementFields = object({
  mode:choice('count','spacing'),count:integer(2,1024),spacing:number(.01,1000000),
  circuit:choice('both','inside'),follow:choice('full','upright','none'),range:array(fraction,2,2),
  clump:fraction,seed:integer(-2147483648,2147483647), rotate:spread,scale:spread,offset:spread,
  ground:object({align:fraction,sink:number(0,100000),gather:number(-1,1),shelter:number(-1,1),
    densityBySlope:curveMap,scaleBySlope:curveMap,
    height:filter,slope:filter,facing:object({strength:fraction,toward:number(0,359)},['toward'])}),
  skin:object({wrap:bool,rows:integer(1,64),around:array(fraction,2,2)}),hang:bool,reach:choice('ground'),
});
export const modelingSpecs = {
  setBooleanRole:object({id:string,role:choice('none','union','cut','intersect')},['id','role']),
  createBooleanGroup:object({ids:array(string,2),ref:string,name:string,parentID:string},['ids','name']),
  setRepetition:object({id:string,clear:bool,mirror:array(axis,0,3),mirrorClip:bool,
    radialAxis:choice('none','x','y','z'),radialCount:integer(2,36),radialSweep:number(1,360),
    radialClip:bool,origin:choice('parent','world','node'),originNodeId:string,originOffset:position,
    resetOriginOffset:bool,path:placementFields,clearPath:bool},['id']),
  flipNode:object({id:string,axis},['id','axis']),
  scatterOnCurve:object({id:string,curveID:string,path:placementFields,inside:bool},['id','curveID']),
  createScatterCurve:object({id:string,ref:string,name:string,parentID:string,points:array(position,2),inside:bool,path:placementFields},['id','points']),
  createInstance:object({id:string,name:string,position,ref:string,parentID:string},['id']),
  linkInstance:object({id:string,sourceID:string,replaceGeometry:bool},['id','sourceID']),
  detachInstance:object({id:string},['id']),
  ungroupNodes:object({id:string},['id']),
  setSemanticLabel:object({id:string,label:string,clearLabel:bool,enabled:bool,semanticClass:string,clearClass:bool},['id']),
  setCollider:object({id:string,enabled:bool},['id','enabled']),
  setCutaway:object({id:string,enabled:bool},['id','enabled']),
  setMeshUnitScale:object({id:string,unitScale:number(.000001,1000000)},['id','unitScale']),
  setObjectStyle:object({id:string,strength:number(0,1),edge:choice('fillet','chamfer','chiseled','crisp'),
    shading:choice('soft','hard')},['id']),
};
