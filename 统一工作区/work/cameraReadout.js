import {forward} from './core.js'

// These readouts change the live framing, never the calibration of the
// reference that supplied the original view. Project poses are always metres.
export const lengthField=key=>key==='height'||key==='distance'
export const unitScale=unit=>unit==='imperial' ? .3048 : 1
export const lengthValue=(pose,key,unit)=>(key==='height'?pose.y:pose.depth)/unitScale(unit)
export function setLength(pose,key,amount,unit){
 const metres=amount*unitScale(unit)
 if(key==='height')return {...pose,y:metres}
 // Move the eye along the optical axis while holding the centre in place.
 const depth=Math.max(.01,metres)
 const d=forward(pose).multiplyScalar(pose.depth-depth)
 return {...pose,x:pose.x+d.x,y:pose.y+d.y,z:pose.z+d.z,depth}
}
