import * as T from './vendor/three.module.js';
import { makeGallery } from './gallery.js';

export function makeGalleryPreview(renderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = makeGallery();

  // Snapshot original materials and lights so mode switches are completely reversible.
  const originalMaterials = new Map();
  scene.traverse(obj => {
    if (obj.isMesh) {
      originalMaterials.set(obj, obj.material);
    }
  });

  let sunLight = null;
  let hemiLight = null;
  scene.traverse(obj => {
    if (obj.isDirectionalLight) sunLight = obj;
    if (obj.isHemisphereLight) hemiLight = obj;
  });

  const originalSkyColor = scene.background ? scene.background.clone() : new T.Color(0xbdd8dc);
  const originalFogColor = scene.fog ? scene.fog.color.clone() : new T.Color(0xd4d7cb);
  const originalFogDensity = scene.fog ? scene.fog.density : 0.018;
  const originalSunPos = sunLight ? sunLight.position.clone() : new T.Vector3(-8, 11, 6);
  const originalSunColor = sunLight ? sunLight.color.clone() : new T.Color(0xffebca);
  const originalSunIntensity = sunLight ? sunLight.intensity : 3.0;
  const originalHemiSky = hemiLight ? hemiLight.color.clone() : new T.Color(0xe4eff9);
  const originalHemiGround = hemiLight ? hemiLight.groundColor.clone() : new T.Color(0xe4c5a3);
  const originalHemiIntensity = hemiLight ? hemiLight.intensity : 1.65;

  const clayMaterial = new T.MeshStandardMaterial({
    color: 0xd4d8e0,
    roughness: 0.92,
    metalness: 0.04,
  });

  const relightMaterial = new T.MeshStandardMaterial({
    color: 0x3b404d,
    roughness: 0.58,
    metalness: 0.22,
  });

  const meshStudioMaterial = new T.MeshStandardMaterial({
    color: 0x262934,
    roughness: 0.52,
    metalness: 0.28,
    wireframe: true,
  });

  function setMode(mode) {
    if (mode === 'chisel') {
      scene.traverse(obj => {
        if (obj.isMesh) obj.material = clayMaterial;
      });
      scene.background = new T.Color(0x121318);
      scene.fog = new T.FogExp2(0x121318, 0.024);
      if (hemiLight) {
        hemiLight.color.setHex(0xdde4f2);
        hemiLight.groundColor.setHex(0x282b36);
        hemiLight.intensity = 1.05;
      }
      if (sunLight) {
        sunLight.position.set(-6, 12, 7);
        sunLight.color.setHex(0xf4f6fa);
        sunLight.intensity = 1.9;
      }
      renderer.toneMappingExposure = 0.96;
    } else if (mode === 'relight') {
      scene.traverse(obj => {
        if (obj.isMesh) obj.material = originalMaterials.get(obj) ?? relightMaterial;
      });
      scene.background = new T.Color(0x0a0a0d);
      scene.fog = new T.FogExp2(0x0a0a0d, 0.032);
      if (hemiLight) {
        hemiLight.color.setHex(0x2d3f66);
        hemiLight.groundColor.setHex(0x151214);
        hemiLight.intensity = 0.65;
      }
      if (sunLight) {
        sunLight.position.set(10, 7.5, 4);
        sunLight.color.setHex(0xffb469);
        sunLight.intensity = 3.4;
      }
      renderer.toneMappingExposure = 0.92;
    } else if (mode === 'splatToMesh') {
      scene.traverse(obj => {
        if (obj.isMesh) obj.material = meshStudioMaterial;
      });
      scene.background = new T.Color(0x0a0a0d);
      scene.fog = new T.FogExp2(0x0a0a0d, 0.03);
      if (hemiLight) {
        hemiLight.color.setHex(0xe88ba7);
        hemiLight.groundColor.setHex(0x1a1c26);
        hemiLight.intensity = 1.4;
      }
      if (sunLight) {
        sunLight.position.set(-8, 10, 8);
        sunLight.color.setHex(0xffd2e0);
        sunLight.intensity = 2.0;
      }
      renderer.toneMappingExposure = 1.05;
    } else {
      scene.traverse(obj => {
        if (obj.isMesh) {
          const original = originalMaterials.get(obj);
          if (original) obj.material = original;
        }
      });
      scene.background = originalSkyColor.clone();
      scene.fog = new T.FogExp2(originalFogColor.getHex(), originalFogDensity);
      if (hemiLight) {
        hemiLight.color.copy(originalHemiSky);
        hemiLight.groundColor.copy(originalHemiGround);
        hemiLight.intensity = originalHemiIntensity;
      }
      if (sunLight) {
        sunLight.position.copy(originalSunPos);
        sunLight.color.copy(originalSunColor);
        sunLight.intensity = originalSunIntensity;
      }
      renderer.toneMappingExposure = 1.05;
    }

    renderer.shadowMap.needsUpdate = true;
  }

  return {scene, setMode};
}
