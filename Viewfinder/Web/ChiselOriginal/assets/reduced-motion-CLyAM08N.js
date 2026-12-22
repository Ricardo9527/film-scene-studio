import{a as e}from"./rolldown-runtime-B0Z9INg1.js";import{t}from"./react-tJoFEaIy.js";var n=e(t(),1),r=`marble-reduce-motion`,i=`(prefers-reduced-motion: reduce)`,a=`
try {
  const reduceMotion = localStorage.getItem("marble-reduce-motion");
  if (reduceMotion === "on" || reduceMotion === "off") {
    document.documentElement.dataset.reduceMotion = reduceMotion;
  } else {
    localStorage.removeItem("marble-reduce-motion");
  }
} catch {}
`;function o(){let e=document.documentElement.dataset.reduceMotion;return e===`on`||e===`off`?e:`system`}function s(){if(typeof document>`u`)return!1;let e=o();return e===`system`?typeof matchMedia==`function`&&matchMedia(i).matches:e===`on`}function c(){return s()?`auto`:`smooth`}function l(e){let t=typeof matchMedia==`function`?matchMedia(i):void 0,n=new MutationObserver(e);return t?.addEventListener(`change`,e),n.observe(document.documentElement,{attributes:!0,attributeFilter:[`data-reduce-motion`]}),()=>{t?.removeEventListener(`change`,e),n.disconnect()}}function u(){return(0,n.useSyncExternalStore)(l,s,()=>!1)}function d(){return(0,n.useSyncExternalStore)(l,o,()=>`system`)}function f(e){e===`system`?delete document.documentElement.dataset.reduceMotion:document.documentElement.dataset.reduceMotion=e;try{e===`system`?localStorage.removeItem(r):localStorage.setItem(r,e)}catch{}}function p(e){e===(typeof matchMedia==`function`&&matchMedia(i).matches)?f(`system`):f(e?`on`:`off`)}export{p as a,f as i,a as n,d as o,c as r,u as s,s as t};