import {bottomExtensionFor,observeViewportHeight,subscribeBottomExtension} from "./viewport-bottom-extension.mjs";
import{a as e}from"./rolldown-runtime-B0Z9INg1.js";import{t}from"./react-tJoFEaIy.js";var n=e(t(),1),r={bottom:0,end:0,start:0,top:0};function i(e,t){let n={...r};for(let{rect:r,side:i}of t){if(r.right<=r.left||r.bottom<=r.top)continue;let t=i===`start`?r.right-e.left:i===`end`?e.right-r.left:i===`top`?r.bottom-e.top:e.bottom-r.top;n[i]=Math.max(n[i],t)}return n}var a={height:0,width:0},o=r,s=a,c=new Set;let fsInsets, fsRawInsets, fsExtra;
subscribeBottomExtension(()=>{for (const listen of c) listen()});
function l(e){if(e.bottom!==o.bottom||e.end!==o.end||e.start!==o.start||e.top!==o.top){o=e;for(let e of c)e()}}function u(e){if(e.height!==s.height||e.width!==s.width){s=e;observeViewportHeight(e.height);for(let e of c)e()}}function d(){l(r),u(a)}function f(e){return c.add(e),()=>c.delete(e)}function p(){
  const extra=bottomExtensionFor(s.height);
  if (!extra) return o;
  if (fsRawInsets!==o || fsExtra!==extra) {
    fsRawInsets=o;
    fsExtra=extra;
    fsInsets={...o,bottom:o.bottom+extra};
  }
  return fsInsets;
}function m(){return s}function h(e,t){let n=Math.max(0,e.width-t.start-t.end);return{height:Math.max(0,e.height-t.top-t.bottom),left:t.start,top:t.top,width:n}}function g(){return(0,n.useSyncExternalStore)(f,p,()=>r)}function _(){return(0,n.useSyncExternalStore)(f,()=>s,()=>a)}function v(e){return{x:(e.start-e.end)/2,y:(e.top-e.bottom)/2}}function y(e,t,n){return{cx:e.width*(.5+(t.width>0?n.x/t.width:0)),cy:e.height*(.5+(t.height>0?n.y/t.height:0))}}export{p as a,l as c,g as d,m as i,d as l,h as n,y as o,i as r,u as s,v as t,_ as u};