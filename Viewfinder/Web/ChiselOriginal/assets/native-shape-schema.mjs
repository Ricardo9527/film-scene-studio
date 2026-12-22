const text = {type:'string',minLength:1,maxLength:160};
const scalar = {type:'number'};
const triple = {type:'array',items:scalar,minItems:3,maxItems:3};
const parameterValues = {
  type:'object', properties:{}, required:[],
  additionalProperties:{anyOf:[scalar,{type:'boolean'},text]},
  description:'Pass native field names from shapeParameters. Distances are metres, degrees stay in degrees, and percentages are fractions. Enumerations accept their native numeric value or listed label.'
};
const descriptor = (properties,required) => ({type:'object',properties,required,additionalProperties:false});
const id = {...text,description:'A scene node ID or @ref from this batch.'};
const preset = {...text,description:'An exact name from the node’s shapePresets list.'};
const kinds=['box','blob','capsule','cylinder','dome','spheroid','terrain','torus','tree'];

const pair={type:'array',items:scalar,minItems:2,maxItems:2};
const points={type:'array',items:pair,minItems:1};
const landformKinds=['arch','blockcliff','cave','cliff','hoodoo','mesa','overhang','stack'];
// Each nested settings dictionary contains only scalar values, pairs or paths.
// The terrain renderer owns the per-kind ranges and cross-field validation.
const landformSettings={type:'object',properties:{},required:[],
  additionalProperties:{anyOf:[scalar,text,{type:'boolean'},pair,points]}};
const landform={type:'object',
  properties:{kind:{type:'string',enum:landformKinds},id:text,at:pair,
    to:points,rubble:landformSettings,erosion:landformSettings,
    layerTaper:landformSettings,blockTaper:landformSettings,outline:landformSettings},
  required:['kind','at'],additionalProperties:{anyOf:[scalar,text,{type:'boolean'},pair]}};
const stamp={anyOf:[
  descriptor({kind:{type:'string',enum:['raise','lower','flatten']},at:pair,radius:scalar,height:scalar,falloff:scalar},
    ['kind','at','radius','height']),
  descriptor({kind:{type:'string',enum:['terrace']},at:pair,radius:scalar,height:scalar,falloff:scalar,steps:{type:'integer',minimum:1},rounding:scalar},
    ['kind','at','radius','height','steps']),
  descriptor({kind:{type:'string',enum:['carve']},path:{...points,minItems:2,maxItems:64},width:scalar,depth:scalar,falloff:scalar},
    ['kind','path','width','depth']),
]};


export const shapeSpecs = {
  addShape:descriptor({
    shape:{type:'string',enum:kinds},
    name:text,ref:text,parentID:id,position:{...triple,description:'World XYZ position in metres.'},
    parameters:parameterValues,preset,
  },['shape','position','parentID']),
  setShapeParameters:descriptor({id,parameters:parameterValues},['id','parameters']),
  resetShapeParameters:descriptor({id},['id']),
  setShapePreset:descriptor({id,preset},['id','preset']),
  setTerrainFeatures:descriptor({id,features:{type:'array',items:landform,maxItems:8,
    description:'Replace this procedural terrain’s complete landform list. Pass existing IDs to keep their identities.'}},['id','features']),
  setTerrainStamps:descriptor({id,stamps:{type:'array',items:stamp,maxItems:32,
    description:'Replace this procedural terrain’s complete sculpting stamp list in local XZ metres.'}},['id','stamps']),
};
