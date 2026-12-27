// Orbit layer: the carrier ASTRAEA parked above the planet, with an open hangar
// bay the GS1000 flies into to hand over its sample. The carrier is axis-aligned
// (long axis X, bay opening facing -Z, toward the base), so collisions are
// simple boxes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SPACE_ALT0 = 2500;   // atmosphere starts thinning
export const SPACE_ALT1 = 5000;   // vacuum, zero-g station-keeping zone
export const CARRIER_POS = new THREE.Vector3(6000, 7000, 24000);

export function spaceFactor(y) {
  const t = THREE.MathUtils.clamp((y - SPACE_ALT0) / (SPACE_ALT1 - SPACE_ALT0), 0, 1);
  return t * t * (3 - 2 * t);
}

function panelTexture(base, line, seed) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(rnd() * 8) * 32, y = Math.floor(rnd() * 8) * 32, w = 32 * (1 + Math.floor(rnd() * 3)), h = 32 * (1 + Math.floor(rnd() * 2));
    g.fillStyle = `rgba(255,255,255,${0.02 + rnd() * 0.05})`; g.fillRect(x, y, w, h);
  }
  g.strokeStyle = line; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// box geometry with world-scale UVs so panel lines keep a constant size
function boxGeo(min, max, tile = 12) {
  const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const [w, h] = ax > 0.5 ? [sz, sy] : ay > 0.5 ? [sx, sz] : [sx, sy];
    uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * h / tile);
  }
  g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  return g;
}

export function buildSpace(scene) {
  const carrier = new THREE.Group();
  carrier.name = 'Carrier_ASTRAEA';
  carrier.position.copy(CARRIER_POS);
  scene.add(carrier);

  const hullTex = panelTexture('#5b6472', 'rgba(20,24,30,.55)', 7);
  const darkTex = panelTexture('#262b33', 'rgba(0,0,0,.6)', 3);
  const M = {
    hull: new THREE.MeshStandardMaterial({ map: hullTex, metalness: 0.55, roughness: 0.55, fog: false }),
    dark: new THREE.MeshStandardMaterial({ map: darkTex, metalness: 0.6, roughness: 0.5, fog: false }),
    trim: new THREE.MeshStandardMaterial({ color: 0xb8c0cc, metalness: 0.5, roughness: 0.4, fog: false, flatShading: true }),
    orange: new THREE.MeshStandardMaterial({ color: 0xff8a2a, metalness: 0.3, roughness: 0.5, fog: false }),
    cyan: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x38e6ff, emissiveIntensity: 3, fog: false }),
    amber: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb547, emissiveIntensity: 3, fog: false }),
    white: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xe8f4ff, emissiveIntensity: 2.2, fog: false }),
    engine: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x6fa8ff, emissiveIntensity: 5, fog: false }),
  };

  // collision boxes (carrier-local) and the visual geometry built from them
  const boxes = [];
  const parts = { hull: [], dark: [], trim: [], orange: [], cyan: [], amber: [], white: [], engine: [] };
  const solid = (min, max, mat = 'hull', collide = true, tile) => {
    parts[mat].push(boxGeo(min, max, tile));
    if (collide) boxes.push({ min: new THREE.Vector3(...min), max: new THREE.Vector3(...max) });
  };
  const deco = (min, max, mat) => solid(min, max, mat, false, 4);

  // hangar bay: x -30..30, y -15..15, z -45..25 is open space
  const BAY = { min: new THREE.Vector3(-30, -15, -45), max: new THREE.Vector3(30, 15, 25) };
  solid([-200, -35, -45], [-30, 30, 45]);           // port hull
  solid([30, -35, -45], [190, 30, 45]);             // starboard hull
  solid([-30, 15, -45], [30, 30, 45]);              // bay roof
  solid([-30, -35, -45], [30, -15, 45], 'dark');    // bay floor
  solid([-30, -15, 25], [30, 15, 45], 'dark');      // bay back wall
  // upper deck, spine and keel give the silhouette some layers
  solid([-170, 30, -32], [150, 40, 32]);
  solid([-120, -45, -30], [120, -35, 30], 'dark');
  // bow: stepped wedge
  solid([-235, -28, -36], [-200, 24, 36]);
  solid([-265, -20, -26], [-235, 16, 26]);
  solid([-290, -12, -14], [-265, 8, 14], 'dark');
  // command tower
  solid([60, 40, -14], [120, 62, 22]);
  solid([70, 62, -8], [112, 78, 16], 'dark');
  deco([72, 70, -8.6], [110, 74, -8], 'cyan');      // bridge windows
  solid([88, 78, 0], [92, 110, 4], 'trim');        // mast
  // engine block + nozzles
  solid([190, -32, -40], [230, 28, 40], 'dark');
  // radiator fins on the far side
  for (const x of [-150, -90, -30, 30, 90]) solid([x, -2, 45], [x + 45, 2, 115], 'trim');
  // side armour belts and orange hazard bands
  deco([-200, -6, -46.2], [-30, -2, -45], 'orange');
  deco([30, -6, -46.2], [190, -2, -45], 'orange');
  deco([-292, -1, -14.6], [-200, 1, -14], 'orange');

  // bay mouth frame (amber) and interior lighting strips
  deco([-31, 14, -46.5], [31, 16, -45], 'amber');
  deco([-31, -16, -46.5], [31, -14, -45], 'amber');
  deco([-32, -16, -46.5], [-30, 16, -45], 'amber');
  deco([30, -16, -46.5], [32, 16, -45], 'amber');
  for (let z = -40; z <= 20; z += 10) deco([-24, 14.6, z], [24, 15, z + 3], 'white');       // ceiling light bars
  for (const x of [-29.6, 29.2]) for (let z = -40; z <= 20; z += 12) deco([x, -4, z], [x + 0.4, 4, z + 6], 'cyan');  // wall panels

  // floor guide chevrons leading to the dock marker
  for (let i = 0; i < 6; i++) {
    const z = -42 + i * 6;
    const s = new THREE.Shape();
    s.moveTo(-3, 0); s.lineTo(0, 2.2); s.lineTo(3, 0); s.lineTo(3, -1); s.lineTo(0, 1.2); s.lineTo(-3, -1); s.closePath();
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); g.translate(0, -14.95, z);
    parts.amber.push(g);
  }

  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const g = mergeGeometries(list.map((x) => x.index ? x.toNonIndexed() : x));
    const mesh = new THREE.Mesh(g, M[k]);
    mesh.castShadow = k === 'hull' || k === 'dark'; mesh.receiveShadow = true;
    carrier.add(mesh);
  }

  // engine nozzles (glowing discs) on the stern
  const nozGeo = new THREE.CylinderGeometry(9, 11, 8, 16, 1, true); nozGeo.rotateZ(Math.PI / 2);
  const nozDisc = new THREE.CircleGeometry(8.6, 24); nozDisc.rotateY(Math.PI / 2);
  for (const y of [-14, 10]) for (const z of [-22, 0, 22]) {
    const n = new THREE.Mesh(nozGeo, M.trim); n.position.set(234, y, z); carrier.add(n);
    const d = new THREE.Mesh(nozDisc, M.engine); d.position.set(237.5, y, z); carrier.add(d);
  }

  // hull windows: rows of small lit squares along the long sides
  const winGeo = new THREE.PlaneGeometry(1.6, 1.0);
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0, fog: false });
  const wins = new THREE.InstancedMesh(winGeo, winMat, 900);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let wi = 0;
  for (const side of [-1, 1]) {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), side < 0 ? Math.PI : 0);
    for (let row = 0; row < 5; row++) for (let x = -195; x < 186; x += 4) {
      if (Math.abs(x) < 33 && side < 0) continue;     // bay mouth
      if (rnd() < 0.45 || wi >= wins.count) continue;
      v.set(x, -26 + row * 11, side * 45.15);
      m4.compose(v, q, one); wins.setMatrixAt(wi++, m4);
    }
  }
  wins.count = wi;
  carrier.add(wins);

  // running lights (blink) at the extremities
  const lightGeo = new THREE.SphereGeometry(1.4, 8, 6);
  const running = [
    [-290, 9, 0, 0xffffff], [-200, 31, -45, 0xff3b30], [-200, 31, 45, 0x2bd47b], [190, 31, -45, 0xff3b30], [190, 31, 45, 0x2bd47b], [90, 111, 2, 0xff3b30],
  ].map(([x, y, z, c]) => { const m = new THREE.Mesh(lightGeo, new THREE.MeshBasicMaterial({ color: c, fog: false })); m.position.set(x, y, z); carrier.add(m); return m; });

  // constant-size glows on the running lights and bay mouth so ASTRAEA is easy to spot from afar
  const gc = document.createElement('canvas'); gc.width = gc.height = 128;
  const gg = gc.getContext('2d'); const ggr = gg.createRadialGradient(64, 64, 0, 64, 64, 64);
  ggr.addColorStop(0, 'rgba(255,255,255,1)'); ggr.addColorStop(0.18, 'rgba(255,255,255,0.7)'); ggr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); ggr.addColorStop(1, 'rgba(255,255,255,0)');
  gg.fillStyle = ggr; gg.fillRect(0, 0, 128, 128);
  const gTex = new THREE.CanvasTexture(gc);
  const glowSprite = (pos, color, size) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
    sp.position.copy(pos); sp.scale.setScalar(size); carrier.add(sp); return sp;
  };
  const runGlows = running.map((m, i) => glowSprite(m.position, m.material.color, i === 0 ? 0.05 : 0.045));
  const mouthGlows = [[-31, 15], [31, 15], [-31, -15], [31, -15]].map(([x, y]) => glowSprite(new THREE.Vector3(x, y, -46.5), 0xffb547, 0.03));
  // floodlights washing the hull so its shape reads from a distance
  const flood = new THREE.Group(); carrier.add(flood);
  for (const [x, y, z] of [[-60, 160, -260], [120, 150, -240], [0, -150, -220]]) {
    const f = new THREE.SpotLight(0xe6f0ff, 1.6, 0, 0.55, 0.5, 0);
    f.position.set(x, y, z); f.target.position.set(x * 0.2, 0, 0); flood.add(f, f.target);
  }

  // bay lights so the ship is lit inside
  const bl1 = new THREE.PointLight(0xd8ecff, 900, 90, 2); bl1.position.set(0, 12, -20);
  const bl2 = new THREE.PointLight(0xd8ecff, 700, 90, 2); bl2.position.set(0, 12, 12);
  const bl3 = new THREE.PointLight(0xffb547, 300, 70, 2); bl3.position.set(0, -12, -44);
  carrier.add(bl1, bl2, bl3);

  // dock marker: glowing rings on the floor where the ship parks
  const DOCK = new THREE.Vector3(0, -12.05, -5);   // ship origin when clamped (gear down)
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38e6ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, fog: false });
  const dockRing = new THREE.Group(); dockRing.position.set(DOCK.x, -14.93, DOCK.z); carrier.add(dockRing);
  for (const [r0, r1] of [[5.2, 5.7], [3.2, 3.45]]) { const r = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48), ringMat); r.rotation.x = -Math.PI / 2; dockRing.add(r); }
  // holographic guide column above the marker
  const holo = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 10, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0x38e6ff, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  holo.position.set(DOCK.x, -10, DOCK.z); carrier.add(holo);

  // sample receptacle: a waist-high pedestal on the bay floor ahead of the dock,
  // where K-7 sets the canister down
  const RECEPT = new THREE.Vector3(0, -14.0, 9);
  const rec = new THREE.Group(); rec.position.copy(RECEPT); carrier.add(rec);
  const recBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.6, 1.0, 8), M.trim); recBase.position.y = -0.5; rec.add(recBase);
  const recRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 24), M.cyan); recRing.rotation.x = Math.PI / 2; recRing.position.y = 0.02; rec.add(recRing);
  const recHolo = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.6, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x38e6ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  recHolo.position.y = 0.8; rec.add(recHolo);
  const recPad = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 40), ringMat); recPad.rotation.x = -Math.PI / 2; recPad.position.y = -0.98; rec.add(recPad);

  // atmosphere-retention field across the bay mouth
  const field = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uTime;
      void main(){ float l = 0.5+0.5*sin(vUv.y*80.0 - uTime*3.0); float e = smoothstep(0.0,0.08,vUv.x)*smoothstep(1.0,0.92,vUv.x);
        gl_FragColor = vec4(vec3(0.2,0.7,1.0) * (0.035 + 0.04*l) * e, 1.0); }`,
  }));
  field.position.set(0, 0, -45.5); carrier.add(field);

  // far-away beacon: a glow that stays visible from tens of kilometres
  const bc = document.createElement('canvas'); bc.width = bc.height = 128;
  const bg = bc.getContext('2d'); const gr = bg.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(160,230,255,.8)'); gr.addColorStop(1, 'rgba(56,230,255,0)');
  bg.fillStyle = gr; bg.fillRect(0, 0, 128, 128);
  const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(bc), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  beacon.position.set(0, 0, 0); carrier.add(beacon);

  const local = new THREE.Vector3();
  const api = {
    carrier, boxes, BAY, DOCK, RECEPT,
    dockWorld: () => DOCK.clone().add(carrier.position),
    receptWorld: () => RECEPT.clone().add(carrier.position).add(new THREE.Vector3(0, 0.25, 0)),
    receptLocal: () => RECEPT.clone().add(new THREE.Vector3(0, 0.25, 0)),
    mouthWorld: (out = 0) => new THREE.Vector3(0, -12, -45 - out).add(carrier.position),
    toLocal: (p) => local.copy(p).sub(carrier.position),
    inBay(p) { const l = api.toLocal(p); return l.x > BAY.min.x && l.x < BAY.max.x && l.y > BAY.min.y && l.y < BAY.max.y && l.z > BAY.min.z - 2 && l.z < BAY.max.z; },
    // distance from a point to the nearest carrier surface (0 inside a box)
    surfaceDist(p) {
      const l = api.toLocal(p);
      let best = Infinity;
      for (const b of boxes) {
        const dx = Math.max(b.min.x - l.x, 0, l.x - b.max.x), dy = Math.max(b.min.y - l.y, 0, l.y - b.max.y), dz = Math.max(b.min.z - l.z, 0, l.z - b.max.z);
        best = Math.min(best, Math.hypot(dx, dy, dz));
      }
      return best;
    },
    // sphere vs boxes; pushes the ship out and bounces it. Returns impact speed.
    collide(pos, vel, r) {
      let impact = 0;
      const l = api.toLocal(pos).clone();
      for (const b of boxes) {
        const cx = THREE.MathUtils.clamp(l.x, b.min.x, b.max.x), cy = THREE.MathUtils.clamp(l.y, b.min.y, b.max.y), cz = THREE.MathUtils.clamp(l.z, b.min.z, b.max.z);
        const d = new THREE.Vector3(l.x - cx, l.y - cy, l.z - cz);
        const dist = d.length();
        if (dist >= r) continue;
        let n;
        if (dist > 1e-4) n = d.divideScalar(dist);
        else {   // centre inside the box: leave by the nearest face
          const pen = [l.x - b.min.x, b.max.x - l.x, l.y - b.min.y, b.max.y - l.y, l.z - b.min.z, b.max.z - l.z];
          const i = pen.indexOf(Math.min(...pen));
          n = new THREE.Vector3(i === 0 ? -1 : i === 1 ? 1 : 0, i === 2 ? -1 : i === 3 ? 1 : 0, i === 4 ? -1 : i === 5 ? 1 : 0);
        }
        const push = dist > 1e-4 ? r - dist : r;
        l.addScaledVector(n, push);
        const vn = vel.dot(n);
        if (vn < 0) { impact = Math.max(impact, -vn); vel.addScaledVector(n, -1.35 * vn); vel.multiplyScalar(0.8); }
      }
      pos.copy(l).add(carrier.position);
      return impact;
    },
    update(t, camPos) {
      const blink = Math.sin(t * 2.4) > 0.75;
      running.forEach((m, i) => { m.visible = i === 0 ? true : blink; });
      const dC = camPos.distanceTo(carrier.position);
      const far = THREE.MathUtils.smoothstep(dC, 250, 900);
      runGlows.forEach((g, i) => { g.visible = far > 0.01 && (i === 0 || blink); g.material.opacity = far; });
      mouthGlows.forEach((g) => { g.visible = far > 0.01; g.material.opacity = far * (0.6 + 0.4 * Math.sin(t * 3)); });
      ringMat.opacity = 0.55 + 0.35 * Math.sin(t * 3);
      dockRing.rotation.y = t * 0.2;
      holo.material.opacity = 0.05 + 0.03 * Math.sin(t * 2);
      field.material.uniforms.uTime.value = t;
      recRing.rotation.z = t;
      const d = camPos.distanceTo(carrier.position);
      beacon.visible = d > 1500;
      beacon.scale.setScalar(Math.max(60, d * 0.02));
      beacon.material.opacity = THREE.MathUtils.clamp((d - 1500) / 3000, 0, 1);
    },
  };
  return api;
}
