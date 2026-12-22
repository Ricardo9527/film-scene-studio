import {Box3, OrthographicCamera, Vector3} from './vendor/three.module.js';

// Atlas session V9e / G9e / K9e. Viewport dimensions are CSS pixels;
// zoom is pixels per metre, with -Z at the top of a plan.
export function createPlanCamera() {
  const camera = new OrthographicCamera(-1,1,1,-1,.1,20000);
  camera.up.set(0,0,-1);
  const clampZoom = z => Math.min(2000, Math.max(.05,z));
  const center = new Vector3(), bounds = new Box3(), minimum = new Box3();
  function resize(width,height) {
    camera.left=-width/2; camera.right=width/2;
    camera.top=height/2; camera.bottom=-height/2;
    camera.updateProjectionMatrix();
  }
  function fit(objects,width,height) {
    bounds.makeEmpty();
    for (const mesh of objects) bounds.expandByObject(mesh);
    bounds.getCenter(center);
    if (!bounds.isEmpty()) bounds.union(minimum.setFromCenterAndSize(center,new Vector3(10,0,10)));
    camera.position.set(center.x,10000,center.z);
    camera.lookAt(center.x,0,center.z);
    camera.zoom = bounds.isEmpty()?20:clampZoom(Math.min(
      width/Math.max(1.2*(bounds.max.x-bounds.min.x),.001),
      height/Math.max(1.2*(bounds.max.z-bounds.min.z),.001)));
    resize(width,height);
    camera.updateMatrixWorld();
  }
  function pan(dx,dy) {camera.position.x-=dx/camera.zoom;camera.position.z-=dy/camera.zoom;}
  function zoomAt(factor,x,y) {
    const before=camera.zoom,after=clampZoom(before*factor);
    camera.position.x+=x/before-x/after;camera.position.z+=y/before-y/after;
    camera.zoom=after;camera.updateProjectionMatrix();
  }
  return {camera,fit,resize,pan,zoomAt};
}
