// Reuse Viewfinder's complete face/corner hit tests, resize, center drag
// and commit callbacks. Only viewport projection and shared handle drawing
// differ from the native single-camera host.
import {web} from '../work/paths.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const original=resolve(web,'splat-region-gizmo.js')
let code=readFileSync(original,'utf8')
function patch(start,end){
 assert.equal(code.split(start).length,2,start)
 code=code.replace(start,end)
}
patch("import {FrameGizmo} from './frame-gizmo.js';","import {ProjectedFrameGizmo as FrameGizmo} from './frustum-native.js';")
code=code.replaceAll("from './vendor/","from '@film/vendor/").replaceAll("from './splat-region.js'","from '@film/splat-region.js'").replaceAll("from './studio-theme.js'","from '@film/studio-theme.js'")
patch('const ndc = p.clone().applyMatrix4(camera.projectionMatrix);','const screen = this.projectWorld(p.clone().applyMatrix4(camera.matrixWorld));')
patch('return new Vector2((1+ndc.x)*w/2,(1-ndc.y)*h/2);','return new Vector2(screen.x,screen.y);')
patch('const span = size * -location.z * 2/', 'const span = size * (camera.isOrthographicCamera ? 1 : -location.z) * 2/')
// The original local array shadows studio-theme's palette.
patch('const handles = [','const pointsToGrab = [')
patch('for (const handle of handles.sort','for (const handle of pointsToGrab.sort')
code='// Derived from Viewfinder/Web/splat-region-gizmo.js using tests/region-native.mjs.\n'+code
const file=resolve(root,'work/region-native.js')
if(process.argv.includes('--check'))assert.equal(readFileSync(file,'utf8'),code)
else writeFileSync(file,code)
console.log('Splat region controller and projected bounds · '+Buffer.byteLength(code)+' bytes')
