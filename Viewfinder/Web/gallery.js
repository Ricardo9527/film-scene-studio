import * as T from './vendor/three.module.js';

// An open-air sculpture court. The bench, sculpture and colonnade occupy separate depth planes.
export function makeGallery() {
  const scene = new T.Scene();
  scene.background = new T.Color(0xbdd8dc);
  scene.fog = new T.FogExp2(0xd4d7cb, 0.018);
  let seed = 1627;
  const random = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };
  function finish(color, tile = false) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 256);
    const pixels = ctx.getImageData(0, 0, 256, 256);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const grain = (random() - 0.5) * (tile ? 13 : 16);
      for (let j = 0; j < 3; j++) pixels.data[i + j] += grain;
    }
    ctx.putImageData(pixels, 0, 0);
    if (tile) {
      ctx.strokeStyle = 'rgba(68,59,49,.24)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0, 0, 256, 256);
    }
    const map = new T.CanvasTexture(c);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.colorSpace = T.SRGBColorSpace;
    if (tile) map.repeat.set(32, 32);
    return new T.MeshStandardMaterial({map, roughness: 0.91});
  }
  const plaster = finish('#e5cda7'), stone = finish('#e4dec7');
  const red = new T.MeshStandardMaterial({color: 0xad4e32, roughness: 0.69, metalness: 0.16});
  const bronze = new T.MeshStandardMaterial({color: 0x445c54, roughness: 0.58, metalness: 0.32});
  const wood = new T.MeshStandardMaterial({color: 0x735137, roughness: 0.78});
  const unitBox = new T.BoxGeometry(1, 1, 1);
  function mesh(geometry, material, x, y, z) {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  function box(x, y, z, w, h, d, material) {
    const m = mesh(unitBox, material, x, y, z);
    m.scale.set(w, h, d);
    return m;
  }

  const floor = mesh(new T.PlaneGeometry(64, 64), finish('#d5c5a9', true), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  floor.userData.ground = true;

  function archBay(x, z, width, height, radius, spring, material) {
    const outline = new T.Shape();
    outline.moveTo(-width / 2, 0);
    outline.lineTo(-radius, 0);
    outline.lineTo(-radius, spring);
    outline.absarc(0, spring, radius, Math.PI, 0, true);
    outline.lineTo(radius, 0);
    outline.lineTo(width / 2, 0);
    outline.lineTo(width / 2, height);
    outline.lineTo(-width / 2, height);
    outline.closePath();
    const geometry = new T.ExtrudeGeometry(outline, {depth: 0.62, bevelEnabled: false, curveSegments: 32});
    return mesh(geometry, material, x, 0, z);
  }
  for (let i = -2; i <= 2; i++) archBay(i * 4.6, -5.8, 4.6, 5.65, 1.68, 2.12, plaster);
  box(0, 5.78, -5.48, 23.25, 0.26, 0.88, stone);
  box(0, 0.14, -8.3, 24, 0.28, 3.5, stone);
  const rear = finish('#b59175');
  for (let i = -2; i <= 2; i++) archBay(i * 5.8 + 0.8, -12.6, 5.8, 5.1, 1.84, 1.95, rear);
  box(-10.7, 1.24, 0, 0.65, 2.48, 11.5, plaster);
  box(11.25, 0.6, -1, 0.55, 1.2, 10, plaster);

  // Offset apertures cut through two separate slabs of patinated steel.
  function piercedDisc(x, y, z, radius, inner, depth, offsetX, angle, material) {
    const outer = new T.Shape();
    outer.absellipse(0, 0, radius, radius * 1.12, 0, Math.PI * 2, false);
    const hole = new T.Path();
    hole.absellipse(offsetX, radius * 0.08, inner, inner * 1.1, 0, Math.PI * 2, true);
    outer.holes.push(hole);
    const geometry = new T.ExtrudeGeometry(outer, {depth, bevelThickness: 0.032, bevelSize: 0.032, bevelSegments: 3, curveSegments: 64});
    const disc = mesh(geometry, material, x, y, z);
    disc.rotation.y = angle;
    return disc;
  }
  box(-0.65, 0.33, -1.2, 2.95, 0.66, 2.35, stone);
  piercedDisc(-0.72, 2.06, -1.1, 1.34, 0.72, 0.32, 0.19, 0.1, red);
  piercedDisc(-0.67, 1.75, -1.71, 1.05, 0.45, 0.22, -0.22, -0.55, bronze);
  // Cantilevered slatted bench and a smaller work behind the main sculpture.
  for (let i = 0; i < 7; i++) box(3.15, 0.55, 2.05 + i * 0.082, 3.05, 0.095, 0.069, wood);
  for (const x of [1.98, 4.32]) box(x, 0.246, 2.31, 0.22, 0.49, 0.54, bronze);
  box(-4.95, 0.47, -2.7, 1.2, 0.94, 1.15, stone);
  mesh(new T.SphereGeometry(0.62, 40, 32), bronze, -4.95, 1.56, -2.7);

  function tree(x, z, size) {
    const bark = new T.MeshStandardMaterial({color: 0x75624d, roughness: 1});
    const leaves = new T.MeshStandardMaterial({color: 0xffffff, roughness: 0.95});
    const trunk = new T.Vector3(x, 0, z);
    const fork = new T.Vector3(x + 0.18 * size, 1.95 * size, z);
    function branch(a, b, r1, r2) {
      const span = b.clone().sub(a), mid = a.clone().lerp(b, 0.5);
      const m = mesh(new T.CylinderGeometry(r2, r1, span.length(), 8), bark, mid.x, mid.y, mid.z);
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), span.normalize());
    }
    branch(trunk, fork, 0.14 * size, 0.09 * size);
    const crown = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), leaves, 900);
    const dummy = new T.Object3D(), color = new T.Color();
    const tip = new T.Vector3();
    for (let limb = 0; limb < 9; limb++) {
      const a = limb * 2.4;
      tip.set(fork.x + Math.cos(a) * size * (0.6 + random() * 0.65),
        fork.y + (0.75 + random()) * size, z + Math.sin(a) * size);
      branch(fork, tip, 0.075 * size, 0.02 * size);
      for (let k = 0; k < 100; k++) {
        const u = random() * 2 - 1, phi = random() * Math.PI * 2;
        const radius = Math.cbrt(random()) * size, side = Math.sqrt(1 - u * u) * radius;
        dummy.position.set(tip.x + Math.cos(phi) * side, tip.y + u * radius * 0.8, tip.z + Math.sin(phi) * side);
        dummy.rotation.set(random(), phi, random() * 2);
        dummy.scale.set(0.17 * size, 0.075 * size, 0.10 * size);
        dummy.updateMatrix();
        const index = limb * 100 + k;
        crown.setMatrixAt(index, dummy.matrix);
        crown.setColorAt(index, color.setHSL(0.203 + random() * 0.035, 0.17 + random() * 0.16, 0.19 + random() * 0.18));
      }
    }
    crown.castShadow = crown.receiveShadow = true;
    scene.add(crown);
  }
  tree(-5.2, 1.4, 1.26);
  tree(5.5, -8.1, 1.23);
  tree(-7.2, -14, 1.8);

  scene.add(new T.HemisphereLight(0xe4eff9, 0xe4c5a3, 1.65));
  const sun = new T.DirectionalLight(0xffebca, 3.0);
  sun.position.set(-8, 11, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -14, right: 14, top: 14, bottom: -14, near: 0.3, far: 55});
  sun.shadow.normalBias = 0.014;
  sun.shadow.bias = -0.0002;
  scene.add(sun);
  scene.updateMatrixWorld(true);
  return scene;
}
