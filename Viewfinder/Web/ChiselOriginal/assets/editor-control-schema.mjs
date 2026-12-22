// This list is shared between stdio and WebKit. Never pass arbitrary shell commands,
// callbacks, DOM selectors or store setters through MCP.
import {checkChiselValue} from './chisel-mcp-schema.mjs';
export const controlSections=['summary','properties','modeling','viewport','picture','look','video','scene'];
const boolean={type:'boolean'}, number={type:'number'}, id={type:'string',minLength:1};
const item=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const list=(items,minItems=0)=>({type:'array',items,minItems});
const pick=(...values)=>({type:'string',enum:values});
const integer={type:'integer',minimum:0};
const scalar={anyOf:[boolean,number,{type:'string'}]};
const value={anyOf:[...scalar.anyOf,list(number),list(id),list(item({x:number,y:number}))]};
const ids=list(id);
const op=(action,fields={},required=Object.keys(fields))=>item({action:pick(action),...fields},['action',...required]);
const byID=action=>op(action,{id});
const choice=(action,...options)=>op(action,{value:pick(...options)});
export const editorControl={oneOf:[
  op('mode',{value:pick('layout','picture','video')}), op('select',{ids}), op('selectAll'),op('frameSelection'),op('resetView'),
  op('property',{ids:list(id,1),key:id,axis:integer,value,operation:pick('value','clip','enabled','alt','toggle','clear')},['ids','key']),
  op('customField',{ids:list(id,1),key:id,operation:pick('radius','position','projection','inset','depth','curve','offset','step'),index:integer,value},['ids','key','operation','value']),
  op('viewport',{key:id,value:scalar}), op('viewSetting',{key:id,on:boolean},['key']),
  choice('projection','none','panini','fisheye','isometric'), choice('source','blueprint','mesh','splat'),
  choice('geometryPreset','solid','solidLight','xray','xrayDark'),op('resetGeometry'),
  op('axisView',{value:pick('Numpad1','Numpad3','Numpad7','Numpad5','Numpad0'),opposite:boolean},['value']),
  byID('recallCamera'),byID('previewCamera'),op('togglePip'),op('leaveCamera'),op('captureCamera'),
  op('newIteration'),byID('selectIteration'),byID('forkIteration'),
  op('picture',{iterationID:id,key:pick('prompt','seed','adherence','model'),value:scalar}),
  op('inspectResult',{iterationID:id,cameraID:id}),op('closeResult'),byID('restoreCameraPose'),
  op('snapshot',{key:pick('opacity','gridOpacity','blockerOpacity','blur'),value:number}),
  op('prepareImageRender',{iterationID:id,target:pick('all','empty','camera'),cameraID:id},['iterationID','target']),
  op('cancelPreparation'),op('look',{key:id,value,index:integer},['key']),
  byID('openPath'),op('timeline',{pathID:id,key:pick('mode','loop','autoKey','frame','step','endpoint','keyJump','composition','lens','recordChanges','recordAll','keyFromView','frameCamera','selectTarget','graph','clearSelection','selectAll','copyKeys','reverseKeys','pasteKeys','moveKeys','ease','trackEnabled','keyAt','selectKeys','selectRange'),value:scalar,rowID:id,frames:list(integer,1)},['pathID','key']),
  op('scope',{value:pick('enter','innermost','exit','top')}),
  op('moveView',{position:{...list(number,3),maxItems:3},target:{...list(number,3),maxItems:3},fov:number,roll:number},['position','target']),
  op('addEmptyGroup',{name:{...id,maxLength:160},parentID:id},['name']), op('cameraPlacement',{value:pick('auto','hero','panosphere'),count:integer},['value']),
  op('updateCameraFromView',{cameraID:id}),op('snapshotLayer',{key:pick('thirds','focalTicker','reticle','dataStrip'),value:boolean}),
  op('resultOptions',{key:pick('newestFirst','filter','thumbnail','splatVersion','depthToggle','thumbnailSource'),iterationID:id,cameraID:id,value:scalar},['key','iterationID','value']),
  op('styleImage',{iterationID:id,path:id}),op('clearStyleImage',{iterationID:id}),op('importLUT',{path:id}),
  op('pathPoint',{pathID:id,id,operation:pick('select','before','after')}),
  op('exportView',{iterationID:id,cameraID:id,kind:pick('result','depth','clown','upscale','exr')}),
  op('export',{kind:pick('scene','glb','images','video','allImages','splat')}),

]};
export const controlActions=editorControl.oneOf.map(s=>s.properties.action.enum[0]);
export const validateControl=op=>checkChiselValue(editorControl,op,'operation');
