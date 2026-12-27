// Engine flames: a volumetric-looking shader applied to the ship's own flame
// meshes. Each vertex gets a coordinate along its thrust bone (0 at the nozzle,
// 1 at the tip) so the shader can grade colour, density and turbulence along
// the plume, the way real exhaust behaves.
import * as THREE from 'three';

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
attribute vec2 aFlame;
varying float vT;
varying float vAng;
varying vec3 vN;
varying vec3 vV;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  vN = normalize(normalMatrix * objectNormal);
  vV = normalize(-mvPosition.xyz);
  vT = aFlame.x;
  vAng = aFlame.y;
}`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uPower;      // 0..1 thrust
uniform float uTime;
uniform float uGain;
uniform float uDiamonds;   // shock-diamond strength (main engine)
uniform float uMinLen;     // plume length at idle, as a fraction of full
uniform float uSpeed;      // turbulence scroll speed
uniform float uTopFade;    // see-through near the nozzle end (0 = solid)
uniform vec3 uNozzle;      // hottest colour, right at the nozzle
uniform vec3 uCore;
uniform vec3 uMid;
uniform vec3 uTip;
varying float vT;
varying float vAng;
varying vec3 vN;
varying vec3 vV;

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }

void main() {
  #include <logdepthbuf_fragment>
  if (uPower < 0.002) discard;
  // the plume shortens when throttled back
  float len = mix(uMinLen, 1.0, uPower);
  float t = vT / len;
  if (t > 1.15) discard;

  // turbulence grows with distance from the nozzle, and streams outward
  vec3 q = vec3(cos(vAng) * 1.7, sin(vAng) * 1.7, vT * 5.0 - uTime * uSpeed);
  float n = fbm(q);
  float n2 = fbm(q * 2.7 + 11.0);
  float tt = t + (n - 0.5) * 0.45 * t;

  // density: dense at the nozzle, breaking up and fading toward the tip
  float body = 1.0 - smoothstep(0.25, 1.0, tt);
  body *= mix(1.0, 0.35 + 1.1 * n2, smoothstep(0.1, 0.7, t));
  float hot = 1.0 - smoothstep(0.0, 0.22, t);
  // the mesh's flat cap sits right at the nozzle exit: keep it dim so the
  // engine face doesn't read as a solid glowing disc
  float exitFade = mix(0.35, 1.0, smoothstep(0.0, 0.06, vT));
  // slightly transparent toward the top of the booster plume
  exitFade *= mix(1.0 - uTopFade, 1.0, smoothstep(0.0, 0.6, vT));

  // soft edges: thin sheets seen edge-on fade out instead of showing a hard rim
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float edge = smoothstep(0.0, 0.75, facing);

  // shock diamonds in the main engine core
  float diamonds = 1.0 + uDiamonds * 1.4 * pow(0.5 + 0.5 * cos(t * 30.0), 8.0) * (1.0 - smoothstep(0.2, 0.75, t)) * facing;

  vec3 col = mix(uNozzle, uCore, smoothstep(0.0, 0.14, t));
  col = mix(col, uMid, smoothstep(0.12, 0.5, tt));
  col = mix(col, uTip, smoothstep(0.45, 1.0, tt));

  float flicker = 0.88 + 0.24 * vnoise(vec3(uTime * 23.0, vAng, 0.0));
  // brightness follows power strongly: a faint glow at low power, a blazing
  // white-hot core at full power
  float bright = 0.12 + 0.55 * uPower + 1.6 * uPower * uPower;
  col = mix(col, uNozzle * 1.15, 0.45 * uPower * uPower * (1.0 - smoothstep(0.1, 0.6, t)));
  float intensity = exitFade * body * edge * (1.0 + 1.1 * hot) * diamonds * flicker * bright * uGain;
  gl_FragColor = vec4(col * intensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const FLAME_STYLES = {
  // VTOL lift jets: bright, short, rocket-like, with a warm turbulent tail
  lift: { nozzle: [1.0, 0.9, 0.75], core: [1.0, 0.7, 0.35], mid: [1.0, 0.4, 0.1], tip: [0.5, 0.11, 0.03], gain: 1.0, minLen: 0.45, speed: 9, diamonds: 0, topFade: 0.8 },
  // main engine: hotter, bluish-white core with shock diamonds, then orange
  main: { nozzle: [0.85, 0.9, 1.0], core: [0.55, 0.65, 1.0], mid: [1.0, 0.5, 0.2], tip: [0.45, 0.12, 0.05], gain: 1.2, minLen: 0.3, speed: 14, diamonds: 1, topFade: 0.35 },
  // reaction-control jets: cold-gas puffs, pale and translucent
  rcs: { nozzle: [0.9, 0.94, 1.0], core: [0.62, 0.74, 0.98], mid: [0.38, 0.46, 0.7], tip: [0.12, 0.14, 0.25], gain: 0.7, minLen: 1.0, speed: 16, diamonds: 0, topFade: 0.25 },
};

export function makeFlameMaterial(style) {
  const s = FLAME_STYLES[style];
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: {
      uPower: { value: 0 }, uTime: { value: 0 }, uGain: { value: s.gain }, uDiamonds: { value: s.diamonds },
      uMinLen: { value: s.minLen }, uSpeed: { value: s.speed }, uTopFade: { value: s.topFade || 0 },
      uNozzle: { value: new THREE.Color(...s.nozzle) }, uCore: { value: new THREE.Color(...s.core) },
      uMid: { value: new THREE.Color(...s.mid) }, uTip: { value: new THREE.Color(...s.tip) },
    },
  });
}

// Adds the aFlame attribute (t along the thrust bone, angle around it) and
// returns the dominant bone, which marks the nozzle.
export function prepareFlameMesh(mesh) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  let bone = null, M = new THREE.Matrix4();
  if (mesh.isSkinnedMesh) {
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const acc = new Map();
    for (let v = 0; v < si.count; v++) for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(v, c);
      if (w > 0) { const i = si.getComponent(v, c); acc.set(i, (acc.get(i) || 0) + w); }
    }
    const bi = [...acc.entries()].sort((a, b) => b[1] - a[1])[0][0];
    bone = mesh.skeleton.bones[bi];
    M.multiplyMatrices(mesh.skeleton.boneInverses[bi], mesh.bindMatrix);
  }
  const p = new THREE.Vector3();
  const ys = new Float32Array(pos.count);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(M);
    ys[i] = p.y; lo = Math.min(lo, p.y); hi = Math.max(hi, p.y);
  }
  const span = Math.max(hi - lo, 1e-6);
  const attr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(M);
    attr[i * 2] = (ys[i] - lo) / span;
    attr[i * 2 + 1] = Math.atan2(p.z, p.x);
  }
  geo.setAttribute('aFlame', new THREE.BufferAttribute(attr, 2));
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.renderOrder = 5;
  return bone;
}

// soft radial glow used for nozzle bloom and dust
export function radialTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A plume built from nested open cones (hot core, body, faint outer sheath),
// which reads as a soft volume from any side. Nozzle at the origin, plume
// along +Y (or -Y with dir = -1). Units are the parent bone's.
export function makePlume(style, { r0, r1, len, dir = 1, offset = 0 }) {
  const group = new THREE.Group();
  const mats = [];
  const layers = [
    { r: 0.45, l: 0.55, gain: 0.9 },   // hot core
    { r: 1.0, l: 1.0, gain: 0.42 },    // body
    { r: 1.45, l: 1.25, gain: 0.14 },  // outer sheath / glow
  ];
  for (const L of layers) {
    const h = len * L.l;
    const geo = new THREE.CylinderGeometry(1, 1, h, 40, 28, true);
    const pos = geo.attributes.position;
    const fl = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const y = Math.max(0, pos.getY(i) + h / 2);    // 0 at nozzle .. h at tip
      const t = Math.min(1, y / h);
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      // exhaust leaves at nozzle size, expands, and pinches slightly near the tip
      const r = (r0 + (r1 - r0) * Math.pow(t, 0.75)) * L.r * (1 - 0.35 * Math.pow(t, 3));
      pos.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
      fl[i * 2] = t; fl[i * 2 + 1] = a;
    }
    geo.setAttribute('aFlame', new THREE.BufferAttribute(fl, 2));
    geo.computeVertexNormals();
    const mat = makeFlameMaterial(style);
    mat.uniforms.uGain.value *= L.gain;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    group.add(mesh);
    mats.push(mat);
  }
  if (dir < 0) group.rotation.x = Math.PI;
  group.position.y = offset;
  return { group, mats };
}

// Splits a skinned flame mesh into its separate jets and returns, for each,
// the nozzle position, plume direction, nozzle radius and length in the space
// of the mesh's dominant bone. A jet's nozzle is its wider end.
export function findJets(mesh) {
  const geo = mesh.geometry, pos = geo.attributes.position;
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const acc = new Map();
  for (let v = 0; v < si.count; v++) for (let c = 0; c < 4; c++) {
    const w = sw.getComponent(v, c);
    if (w > 0) { const i = si.getComponent(v, c); acc.set(i, (acc.get(i) || 0) + w); }
  }
  const bi = [...acc.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const bone = mesh.skeleton.bones[bi];
  const M = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[bi], mesh.bindMatrix);

  // connected pieces (by triangles and by shared positions)
  const par = new Int32Array(pos.count).map((_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[b] = a; };
  const idx = geo.index ? geo.index.array : null;
  if (idx) for (let i = 0; i < idx.length; i += 3) { join(idx[i], idx[i + 1]); join(idx[i], idx[i + 2]); }
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    if (seen.has(k)) join(seen.get(k), i); else seen.set(k, i);
  }
  const groups = new Map();
  for (let i = 0; i < pos.count; i++) { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }

  const jets = [];
  const p = new THREE.Vector3();
  for (const vs of groups.values()) {
    if (vs.length < 20) continue;
    const pts = vs.map((v) => p.fromBufferAttribute(pos, v).applyMatrix4(M).clone());
    const c = pts.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(pts.length);
    // principal axis by power iteration on the covariance
    const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const q of pts) {
      const d = [q.x - c.x, q.y - c.y, q.z - c.z];
      for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) C[r * 3 + s] += d[r] * d[s];
    }
    let ax = new THREE.Vector3(1, 0.7, 0.3).normalize();
    for (let it = 0; it < 40; it++) {
      ax.set(C[0] * ax.x + C[1] * ax.y + C[2] * ax.z, C[3] * ax.x + C[4] * ax.y + C[5] * ax.z, C[6] * ax.x + C[7] * ax.y + C[8] * ax.z).normalize();
    }
    const proj = pts.map((q) => q.clone().sub(c).dot(ax));
    const lo = Math.min(...proj), hi = Math.max(...proj), span = hi - lo;
    const radiusNear = (end) => {
      let s = 0, n = 0;
      pts.forEach((q, i) => {
        const tt = (proj[i] - lo) / span;
        if ((end === 0 && tt < 0.2) || (end === 1 && tt > 0.8)) { s += q.clone().sub(c).addScaledVector(ax, -proj[i]).length(); n++; }
      });
      return n ? s / n : 0;
    };
    const rLo = radiusNear(0), rHi = radiusNear(1);
    const nozzleAtLo = rLo >= rHi;
    const dir = nozzleAtLo ? ax.clone() : ax.clone().negate();
    const nozzle = c.clone().addScaledVector(ax, nozzleAtLo ? lo : hi);
    jets.push({ bone, nozzle, dir, radius: Math.max(rLo, rHi), length: span });
  }
  return jets;
}
