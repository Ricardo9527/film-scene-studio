import * as T from './vendor/three.module.js';
import {studio} from './studio-theme.js';

export function makeStartScene() {
  const scene = new T.Scene();
  scene.background = new T.Color(studio.startFloor);
  // Shade grid lines in world coordinates so the floor follows the camera without sliding.
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { ink: { value: new T.Color(studio.startGrid) } },
    vertexShader: `
      varying vec3 world;
      void main() {
        world = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: `
      varying vec3 world;
      uniform vec3 ink;
      float lines(vec2 coord) {
        vec2 width = max(fwidth(coord), vec2(0.0001));
        vec2 edge = abs(fract(coord + 0.5) - 0.5) / width;
        vec2 line = (1. - smoothstep(vec2(0.), vec2(1.), edge)) *
                    (1. - smoothstep(vec2(0.25), vec2(0.8), width));
        return max(line.x, line.y);
      }
      void main() {
        float fade = 1. - smoothstep(5., 48., distance(world, cameraPosition));
        float alpha = max(0.42 * lines(world.xz * 2.), 0.68 * lines(world.xz / 2.));
        gl_FragColor = vec4(ink, alpha * fade);
        #include <colorspace_fragment>
      }`,
  });
  const floor = new T.Mesh(new T.PlaneGeometry(120, 120), material);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    floor.position.set(camera.position.x, 0, camera.position.z);
    floor.updateMatrixWorld();
  };
  return scene;
}
