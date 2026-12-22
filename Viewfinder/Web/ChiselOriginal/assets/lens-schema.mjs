const object = (properties, required=[]) => ({type:'object', properties, required, additionalProperties:false});
const text = {type:'string',minLength:1,maxLength:160};
const bool = {type:'boolean'};
const number = (minimum,maximum) => ({type:'number',minimum,maximum});
const integer = (minimum,maximum) => ({type:'integer',minimum,maximum});
const choice = (...values) => ({type:'string',enum:values});
const vec3 = {type:'array',items:number(-100000,100000),minItems:3,maxItems:3};
const at = {id:text,frame:integer(0,1680)};
const param = choice('path.progress','lookAt.progress','lookAt.x','lookAt.y','lookAt.z','camera.direction',
  'camera.fov','camera.roll','camera.smoothing');

export const lensSpecs = {
  duplicateCamera:object({id:text,ref:text,name:text,position:{...vec3,
    description:'Optional new camera position in world metres. Preserve the same viewing direction by translating the independent target.'}},['id']),
  setCameraLens:object({id:text,dollyZoom:{...number(0,10),description:'Distance back along the camera optical axis in metres.'},
    nearClip:{...number(0,1),description:'Native near-clip guide fraction. 1 is 100 percent.'},
    projection:choice('none','panini','fisheye'),strength:number(.01,1),warpCaptures:bool},['id']),
  setCameraIsometric:object({id:text,enabled:bool,azimuth:number(0,360),pitch:number(0,89),
    frameHeight:number(.01,1000)},['id','enabled']),
  setCameraAiming:object({id:text,aiming:bool},['id','aiming']),
  setPathChannelEnabled:object({id:text,param,enabled:bool},['id','param','enabled']),
  setPathDirectionKey:object({...at,mode:choice('free','point','object'),direction:vec3,
    point:{...vec3,description:'Target point in world metres for point or object lock.'},
    objectID:text,composition:choice('center','left','right'),aspect:number(.01,100)},['id','frame','mode']),
  removePathDirectionKey:object(at,['id','frame']),
};
