// Agent keys are a fixed subset of the native Look inspector. The native
// shell still owns profile persistence, row assignment and LUT state.
import {c as lutPresets,U as flarePresets} from './palette-presets-BE6KnwYX.js';

const number=(min,max)=>({type:'number',min,max});
const integer=(min,max)=>({type:'integer',min,max});
const options=(values)=>({type:'enum',values});
const curve={type:'curve',min:0,max:1,minimumPoints:2,fixedEndpoints:true};
const color={type:'color',format:'#rrggbb'};
const flag={type:'boolean'};
const fraction=number(0,1);
const signed=number(-1,1);
const hue=number(-180,180);
const band=(range)=>({...range,band:true});
const grade={
  enabled:flag,temperature:signed,tint:signed,exposure:number(-5,5),contrast:number(0,2),
  highlights:signed,shadows:signed,whites:signed,blacks:signed,curveEnabled:flag,
  globalEnabled:flag,globalHue:hue,globalSaturation:signed,globalVibrance:signed,globalLightness:signed,
  selectiveEnabled:flag,selectiveHueShift:band(hue),selectiveSaturation:band(signed),
  selectiveLightness:band(signed),selectiveBandDividers:{type:'dividers',minimumGap:10},
};
const effects={
  colorLut:{enabled:flag,intensity:fraction,preset:options(['none',...lutPresets])},
  vignette:{enabled:flag,amount:fraction,radius:number(0,1.5),softness:number(0,1.5)},
  bloom:{enabled:flag,threshold:fraction,intensity:number(0,2),radius:number(.5,8)},
  lensFlare:{enabled:flag,preset:options(Object.keys(flarePresets)),intensity:fraction,threshold:fraction,blur:fraction,
    tint:color,streakStrength:number(0,3),streakStretch:number(1,4),ghostCount:integer(2,8),
    ghostDispersal:fraction,ghostChromatic:fraction,haloRadius:fraction,haloThickness:fraction,
    starburstEnabled:flag,starburstIntensity:fraction,dirtMaskEnabled:flag,
    dirtMaskTexture:options(['default','dust','grime','scratches']),dirtMaskIntensity:number(0,100),dirtMaskBlur:fraction},
  chromaticAberration:{enabled:flag,amount:fraction,edgeCurve:curve},
  depthOfField:{enabled:flag,autofocusCursor:flag,autofocusSmoothing:fraction,focusDistance:number(0,100),
    focusRange:number(.1,50),maxBlur:number(.01,12),bokehShape:options(['blades','disc','gaussian']),
    bokehBlades:integer(3,9),highlightGain:fraction,catEye:fraction,swirl:fraction,focusCurve:curve},
  depthFog:{enabled:flag,color,distanceEnabled:flag,near:number(0,100),far:number(0,200),density:fraction,
    densityCurve:curve,heightEnabled:flag,heightGroundLevel:number(-50,50),heightThickness:number(.5,100),
    heightDensity:fraction,heightFalloffCurve:curve},
  motionBlur:{enabled:flag,shutter:fraction},
  pixelArt:{enabled:flag,pixelSize:integer(1,32),colorDepth:options([2,4,8,16,32,64,128,256]),
    ditherStrength:fraction,palettePreset:options(['none','c64','gameboy','nes','pico8','cga']),paletteIntensity:fraction},
  crt:{enabled:flag,scanLineCount:number(50,800),scanLineIntensity:fraction,scanLineSpeed:number(-.1,.1),
    blurOffset:number(0,.005),bloomIntensity:number(.5,3)},
  grain:{enabled:flag,intensity:number(0,.5),size:number(1,8),speed:number(0,5)},
};
const publicSettings=()=>[
  ...Object.entries(grade).map(([key,rule])=>['grade.'+key,rule]),
  ...['master','r','g','b'].map(key=>['grade.curves.'+key,curve]),
  ['toneMap.enabled',flag],
  ['toneMap.mode',options(['LINEAR','ACES_FILMIC','AGX','NEUTRAL','REINHARD','CINEON'])],
  ...Object.entries(effects).flatMap(([effect,fields])=>
    Object.entries(fields).map(([key,rule])=>['effects.'+effect+'.'+key,
      effect==='motionBlur'?{...rule,staff:true}:rule])),
  ['visibility.color',flag],['visibility.effects',flag],
];
const settings=new Map(publicSettings());
const resetSections=['grade','curves','global','selective','toneMap',...Object.keys(effects)];
const lutSpaces=['rec709','logc','slog3'];

function nativeLook(snapshot) {
  const look=snapshot?.viewport?.look;
  return look && typeof look.id==='string' ? look : null;
}

function commandDirectory(look) {
  return {
    'profile.select':options(look.profiles.map(item=>item.id)),
    'profile.add':{type:'confirm'},
    'profile.duplicate':{type:'confirm'},
    'profile.rename':{type:'name'},
    'resetSection':options(resetSections.filter(key=>look.staff || key!=='motionBlur')),
    'divider.add':number(10,350),
    'divider.move':{...number(10,350),index:'divider'},
    'divider.remove':{type:'confirm',index:'divider'},
    'lut.selectImported':{type:'importedLutIndex'},
    'lut.inputSpace':{...options(lutSpaces),index:'importedLut'},
  };
}

export function describeLook(snapshot) {
  const look=nativeLook(snapshot);
  if (!look) return null;
  const {effects,visibility,grade,toneMap,id,name,profiles,rowLook,staff,dirty,lutPresets,lensFlarePreset}=look;
  // Imported LUTs can be addressed by index. Their session-local URLs are
  // internal to the renderer and never accepted from a caller.
  const {customUrl,importedLuts=[],...localLut}=effects?.colorLut ?? {};
  return {id,name,profiles,rowLook,staff,dirty,lutPresets,lensFlarePreset,visibility,grade,toneMap,
    effects:{...effects,colorLut:{...localLut,importedLuts:importedLuts.map(({name,inputSpace,url},index)=>
      ({name,inputSpace,index,selected:customUrl===url}))}},
    controls:Object.fromEntries([...settings].filter(([,rule])=>look.staff || !rule.staff)
      .map(([key,rule])=>[key,rule.band?{...rule,index:'band',arrayLength:look.grade.selectiveBandCount??8}:rule])),
    commands:commandDirectory(look)};
}

function invalid(key) { throw Error('Look 参数无效：'+key); }

function checkNumber(rule,value,key) {
  if (!Number.isFinite(value) || value<rule.min || value>rule.max ||
      (rule.type==='integer' && !Number.isSafeInteger(value))) invalid(key);
}

function checkCurve(value,key) {
  if (!Array.isArray(value) || value.length<2 || value[0]?.x!==0 || value.at(-1)?.x!==1) invalid(key);
  let last=-1;
  for (const p of value) {
    if (!p || typeof p!=='object' || Object.keys(p).length!==2 ||
        !Object.hasOwn(p,'x') || !Object.hasOwn(p,'y')) invalid(key);
    checkNumber(fraction,p.x,key);
    checkNumber(fraction,p.y,key);
    if (p.x<=last) invalid(key);
    last=p.x;
  }
}

function checkIndex(index,length,key) {
  if (!Number.isSafeInteger(index) || index<0 || index>=length) invalid(key);
}

function checkDividers(value,length,key) {
  if (!Array.isArray(value) || value.length!==length) invalid(key);
  let last=0;
  for (const next of [...value,360]) {
    checkNumber(integer(0,360),next,key);
    if (next-last<10) invalid(key);
    last=next;
  }
}

export async function setLook(operation,snapshot,run) {
  const look=nativeLook(snapshot);
  if (!look) throw Error('Look 尚未就绪。');
  const {key,value,index}=operation;
  const call=(command,...args)=>run('areaE','look.'+command,...args);
  const dividers=look.grade.selectiveBandDividers ?? [];
  const count=dividers.length+1;
  const imports=look.effects.colorLut.importedLuts ?? [];
  if (key==='profile.select') {
    if (index!==undefined || !look.profiles.some(p=>p.id===value)) invalid(key);
    return call('select',value);
  }
  if (key==='profile.add' || key==='profile.duplicate') {
    if (index!==undefined || value!==true) invalid(key);
    return call(key==='profile.add'?'add':'duplicate');
  }
  if (key==='profile.rename') {
    if (index!==undefined || typeof value!=='string' || !value.trim() || value.trim().length>160) invalid(key);
    return call('rename',value.trim());
  }
  if (key==='resetSection') {
    if (index!==undefined || !commandDirectory(look).resetSection.values.includes(value)) invalid(key);
    return call('reset',value);
  }
  if (key==='divider.add' || key==='divider.move') {
    checkNumber(integer(10,350),value,key);
    if (key==='divider.move') {
      checkIndex(index,dividers.length,key);
      const result=[...dividers];
      result[index]=value;
      checkDividers(result,dividers.length,key);
      return call('moveDivider',index,value);
    }
    if (index!==undefined || count>=8) invalid(key);
    checkDividers([...dividers,value].sort((a,b)=>a-b),dividers.length+1,key);
    return call('addDivider',value);
  }
  if (key==='divider.remove') {
    checkIndex(index,dividers.length,key);
    if (count<=2 || value!==true) invalid(key);
    return call('removeDivider',index);
  }
  if (key==='lut.selectImported') {
    if (index!==undefined) invalid(key);
    checkIndex(value,imports.length,key);
    return call('lutImported',imports[value].url);
  }
  if (key==='lut.inputSpace') {
    checkIndex(index,imports.length,key);
    if (!lutSpaces.includes(value)) invalid(key);
    return call('lutSpace',imports[index].url,value);
  }

  const spec=settings.get(key);
  if (!spec || (spec.staff && !look.staff)) invalid(key);
  const path=key.split('.');
  if (spec.band) {
    if (index!==undefined) {
      checkIndex(index,count,key);
      checkNumber(spec,value,key);
      return call('band',path[1],index,value);
    }
    if (!Array.isArray(value) || value.length!==count) invalid(key);
    value.forEach(v=>checkNumber(spec,v,key));
  } else {
    if (index!==undefined) invalid(key);
    switch (spec.type) {
      case 'number': case 'integer': checkNumber(spec,value,key); break;
      case 'enum': if (!spec.values.includes(value)) invalid(key); break;
      case 'boolean': if (typeof value!=='boolean') invalid(key); break;
      case 'color': if (typeof value!=='string' || !/^#[a-fA-F0-9]{6}$/.test(value)) invalid(key); break;
      case 'curve': checkCurve(value,key); break;
      case 'dividers': checkDividers(value,dividers.length,key); break;
      default: invalid(key);
    }
  }
  if (path[0]==='visibility') return call('visibility',path[1],value);
  if (key==='effects.lensFlare.preset') return call('lensFlarePreset',value);
  if (key==='effects.colorLut.preset' && value!=='none') {
    if (!look.lutPresets?.includes(value)) invalid(key);
    return call('lutPreset',value);
  }
  return call('set',path,value);
}
