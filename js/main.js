// GS1000 flight simulator — ship systems, flight model, autopilot, cameras and HUD.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildWorld } from './world.js';
import { SimAudio } from './audio.js';
import { makePlume, radialTexture, findJets } from './flames.js';
import { buildSpace, spaceFactor, CARRIER_POS } from './space.js';
import { buildRobot } from './robot.js';
import { buildCamp } from './camp.js';
import { setupShipScreens } from './consoles.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const norm = (s) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();

// ---------------------------------------------------------------- constants
const G = 9.81;
const SOUND = 343;
const HOVER_LIFT = 18;        // m/s² with wings + rear engines at full
const MAIN_THRUST = 55;       // m/s² at full throttle, exhaust open
const RCS = 5;                // m/s² hover translation
const WING_OPEN_LIMIT = 260;  // m/s
const MODEL_OFFSET = new THREE.Vector3(0, -1.4, 1.1);
const SEAT = new THREE.Vector3(0, -0.74, 0.3);          // robot hips, ship-local
const COCKPIT_EYE = SEAT.clone().add(new THREE.Vector3(0, 0.6, 0.14));   // the robot's visor
const CABIN_EYE = SEAT.clone().add(new THREE.Vector3(0.0, 0.98, -0.22)); // just above and behind K-7
const RCS_SPACE = 7;          // m/s² translation in vacuum
const SHIP_R = 2.6;           // collision radius against the carrier
const SPACE_VMAX = 600;       // m/s: top speed in vacuum
const RETRO_ACC = 24;         // m/s²: forward-facing retro thrusters (brake without flipping)
const SPACE_REV = 20;         // reverse on the retro thrusters (m/s)
const SPEED_STEP = 60;        // m/s per second of Shift/Ctrl in speed-hold
const OPS_RADIUS = 60000;     // m from base: the operations area
const FUEL_RATE = { main: 0.32, lift: 0.16, rcs: 0.06 };   // % per second at full output

// ---------------------------------------------------------------- renderer / scene
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 80000);
const world = buildWorld(scene, renderer);
const camp = buildCamp(scene, world);       // K8's summit camp on the highest mountain
const audio = new SimAudio();
const space = buildSpace(scene);
let robot = null, displays = null;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- ship state
const ship = new THREE.Group();
scene.add(ship);

const SYSTEMS = [
  { key: 'wings', name: 'Ring wings', kb: 'F', rate: 0.45 },
  { key: 'rearEngines', name: 'Rear lift engines', kb: 'R', rate: 0.5 },
  { key: 'exhaust', name: 'Main exhaust', kb: 'T', rate: 0.6 },
  { key: 'gear', name: 'Landing gear', kb: 'G', rate: 0.35 },
  { key: 'shields', name: 'Side shields', kb: 'K', rate: 0.5 },
  { key: 'door', name: 'Front door', kb: 'O', rate: 0.4 },
  { key: 'glass', name: 'Canopy glass', kb: 'P', rate: 0.4 },
  { key: 'ramp', name: 'Boarding ramp', kb: 'B', rate: 0.22 },
  { key: 'screens', name: 'Console screens', kb: 'M', rate: 0.7 },
];

const S = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(),
  rates: new THREE.Vector3(),     // pitch(+nose down), yaw(+left), roll(+right) rad/s
  sys: {}, tgt: {},
  throttle: 0, lift: 0,           // commanded outputs 0..1
  mode: 'LANDED', sas: true,
  vsTarget: 0, wasSupersonic: false, rating: '', crashed: false,
  stab: new Float32Array(8), ctrl: { pitch: 0, roll: 0, yaw: 0, fwd: 0, lat: 0, turn: 0 },
  // game state: consumables and thruster power settings
  fuel: 100, hull: 100, space: 0, docked: false, dockYaw: 0, undockHold: false,
  liftPower: 1, rcsPower: 1, liftManual: false, liftCmd: 0, stationKeep: false,
  speedHold: true, speedSet: 0, retro: 0, wasSpace: false, speedCap: SPACE_VMAX,
  navLights: true, frontLights: true,
  rcsLocal: new THREE.Vector3(),
};
for (const s of SYSTEMS) { S.sys[s.key] = 0; S.tgt[s.key] = 0; }

const keys = new Set();
let model, mixer, meta, actions = {}, pinned = [], stabBones = [], stabMeshes = [], flames = { glows: [] };
let machCone, dust, ap = null, demo = null;

// ---------------------------------------------------------------- loading
const loader = new GLTFLoader();
Promise.all([
  fetch('assets/gs1000_meta.json').then((r) => r.json()),
  loader.loadAsync('assets/gs1000.glb', (e) => {
    if (e.total) $('loadbar').style.width = `${(e.loaded / e.total) * 100}%`;
    $('loadtext').textContent = `Loading ship… ${(e.loaded / 1048576).toFixed(1)} MB`;
  }),
]).then(([m, gltf]) => {
  meta = m;
  setupModel(gltf);
  setupFx();
  setupLooks();
  buildSystemsPanel();
  displays = setupShipScreens(model);
  console.info(`GS1000: ${displays.found} console screens`);
  robot = buildRobot();
  robot.group.position.copy(SEAT);
  ship.add(robot.group);
  scenario('pad');
  setupMission();
  $('loading').classList.add('hidden');
  $('menu').classList.remove('hidden');
  requestAnimationFrame(loop);
}).catch((err) => {
  console.error(err);
  $('loadtext').textContent = `Failed to load: ${err.message}. Serve this folder over http (see README).`;
});

function setupModel(gltf) {
  model = gltf.scene;
  model.position.copy(MODEL_OFFSET);
  ship.add(model);

  const byName = new Map();
  model.traverse((o) => {
    byName.set(norm(o.name), o);
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      if (o.isSkinnedMesh) o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mt of mats) if (mt && mt.envMapIntensity !== undefined) mt.envMapIntensity = 1;
    }
  });

  // flames → procedural plumes on the thrust bones. The ship's own flame
  // meshes (a wide disc tapering to a point, and flat vortex discs) don't read
  // as exhaust, so they are hidden.
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (/^(Flames_|Main_Thruster)/.test(o.name) || mats.some((mt) => mt && /^Stablizers/.test(mt.name))) o.visible = false;
  });
  const boneNamed = (n) => { let b = null; model.traverse((o) => { if (!b && o.isBone && o.name === n) b = o; }); return b; };
  const glowTex = radialTexture([[0, 'rgba(255,250,240,1)'], [0.18, 'rgba(255,190,110,0.75)'], [0.45, 'rgba(255,110,40,0.22)'], [1, 'rgba(255,80,20,0)']]);
  const addGlow = (bone, size, kind, y = 0) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    sp.userData.size = size; sp.renderOrder = 6; sp.position.y = y;
    bone.add(sp);
    flames.glows.push({ sprite: sp, bone, kind });
  };
  flames.mats = { wing: [], tail: [], main: [] };
  const mount = (boneName, kind, style, opts, glow) => {
    const bone = boneNamed(boneName);
    if (!bone) { console.warn('GS1000: missing flame bone', boneName); return; }
    const pl = makePlume(style, opts);
    bone.add(pl.group);
    flames.mats[kind].push(...pl.mats);
    if (glow) addGlow(bone, glow, kind, opts.offset || 0);
  };
  // ring-wing lift fans: wide downward columns
  mount('Wing_Flames_L', 'wing', 'lift', { r0: 0.4, r1: 0.62, len: 1.8 }, 0.9);
  mount('Wing_Flames_R', 'wing', 'lift', { r0: 0.4, r1: 0.62, len: 1.8 }, 0.9);
  // rear lift rings
  mount('Flames_Tail_L', 'tail', 'lift', { r0: 0.3, r1: 0.5, len: 1.5, offset: 0.08 }, 0.7);
  mount('Flames_Tail_R', 'tail', 'lift', { r0: 0.3, r1: 0.5, len: 1.5, offset: 0.08 }, 0.7);
  // main engine: 8 rear jets (two columns of four) behind the exhaust covers.
  // They ride on the exhaust bone, so they swing out when the covers fold.
  flames.rearJets = [];
  model.traverse((o) => {
    if (!o.isSkinnedMesh || !/^Main_Thruster2?$/.test(o.name)) return;
    for (const j of findJets(o)) {
      const len = Math.max(j.length * 12.5, 2.3);      // long jets: the main engine reads from far away
      const pl = makePlume('main', { r0: j.radius * 0.9, r1: j.radius * 2.8, len });
      for (const m of pl.mats) m.uniforms.uGain.value *= 0.55;   // 8 small jets: keep each one translucent
      const holder = new THREE.Group();
      holder.position.copy(j.nozzle);
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), j.dir);
      holder.add(pl.group);
      j.bone.add(holder);
      flames.mats.main.push(...pl.mats);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
      glow.renderOrder = 6; glow.userData.size = j.radius * 5;
      holder.add(glow);
      flames.rearJets.push({ holder, glow, dir: j.dir });
    }
  });
  console.info(`GS1000: ${flames.rearJets.length} rear jets`);
  // shooting-star tail: a long glowing streak behind the main engine that stretches with throttle and speed
  const trailGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 60, true);   // vertices are rewritten each frame by bendTrail()
  trailGeo.translate(0, 0.5, 0);
  {
    const pos = trailGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i), k = Math.pow(1 - t, 1.35) * (0.55 + 0.45 * Math.min(1, t * 12));   // bulb at the head, fine tail
      pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k);
    }
    trailGeo.computeVertexNormals();
  }
  const trailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uLen: { value: 1 } },
    vertexShader: `varying float vT; varying float vA; varying vec3 vN; varying vec3 vV;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main(){ vT = uv.y; vA = uv.x; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform float uPower; uniform float uTime; uniform float uLen; varying float vT; varying float vA; varying vec3 vN; varying vec3 vV;
      #include <logdepthbuf_pars_fragment>
      float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
      float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
      void main(){
        #include <logdepthbuf_fragment>
        if (uPower < 0.003) discard;
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float core = pow(facing, 1.6);
        // streaks flowing down the tail
        float streak = 0.65 + 0.35 * n1(vA * 40.0 + 3.0) * n1(vT * uLen * 0.25 - uTime * 30.0);
        // fades in behind the flames (no white puff at the nozzles), then thins out to the tip
        float fade = pow(1.0 - vT, 1.8) * smoothstep(0.03, 0.14, vT);
        vec3 head = vec3(1.0, 0.7, 0.4), mid = vec3(1.0, 0.55, 0.24), tail = vec3(0.7, 0.18, 0.08);
        vec3 col = mix(head, mid, smoothstep(0.0, 0.25, vT));
        col = mix(col, tail, smoothstep(0.25, 0.85, vT));
        float a = fade * core * streak * uPower;
        gl_FragColor = vec4(col * a * 1.6, a);
      }`,
  });
  flames.trail = new THREE.Mesh(trailGeo, trailMat);
  flames.trail.frustumCulled = false; flames.trail.renderOrder = 6;
  scene.add(flames.trail);
  const starTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(220,235,255,0.85)'], [0.4, 'rgba(255,170,90,0.25)'], [1, 'rgba(255,120,40,0)']]);
  flames.starHead = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
  flames.starHead.renderOrder = 7;
  scene.add(flames.starHead);
  // stabiliser (RCS) jets: short cold-gas plumes, length follows the bone scale
  stabBones = Object.values(meta.stabilisers).map((n) => boneNamed(n.replace(/\./g, '')));
  flames.rcs = stabBones.map((b) => {
    if (!b) return null;
    const pl = makePlume('rcs', { r0: 0.05, r1: 0.12, len: 0.6 });
    b.add(pl.group);
    return pl;
  });

  // light the ground and hull with the engines
  flames.liftLight = new THREE.PointLight(0xff9a50, 0, 45, 2);
  flames.mainLight = new THREE.PointLight(0xb8c4ff, 0, 30, 2);
  ship.add(flames.liftLight, flames.mainLight);
  flames.liftLight.position.set(0, -4, 0);
  flames.mainLight.position.set(0, 0, -3.5);

  // stabiliser bones (top 4 first, then bottom 4) in controller order
  // each plume mesh is skinned to one S_Thrust bone (+ its tip child); a fully
  // collapsed bone degenerates the skinning, so plumes are hidden when off
  for (const o of stabMeshes) {
    if (!o.isSkinnedMesh) continue;
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    let idx = -1;
    for (let v = 0; v < si.count && idx < 0; v++) {
      for (let c = 0; c < 4; c++) {
        if (sw.getComponent(v, c) <= 0) continue;
        const i = stabBones.indexOf(o.skeleton.bones[si.getComponent(v, c)]);
        if (i >= 0) { idx = i; break; }
      }
    }
    o.userData.stab = idx;
  }

  // no pilot on board: remove the human figure (body, clothes and its rig)
  const human = [];
  model.traverse((o) => { if (/^HG_/.test(o.name)) human.push(o); });
  for (const o of human) if (o.parent) o.parent.remove(o);
  // the old pilot's joystick floats beside K-7's console once the human is gone
  const stray = [];
  model.traverse((o) => { if (o.isMesh && /^Cylinder01[23]$/.test(o.name)) stray.push(o); });
  for (const o of stray) if (o.parent) o.parent.remove(o);

  // rest (bind) transforms, captured before any animation is applied
  const rest = new Map();
  model.traverse((o) => { if (o.isBone) rest.set(o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });

  // animation: base pose + one additive, scrubbed action per control
  mixer = new THREE.AnimationMixer(model);
  // clone first: the GLB shares keyframe buffers between clips, and
  // makeClipAdditive edits values in place
  for (const clip of gltf.animations.map((c) => c.clone())) {
    let t0 = Infinity;
    for (const tr of clip.tracks) t0 = Math.min(t0, tr.times[0]);
    for (const tr of clip.tracks) tr.shift(-t0);
    clip.resetDuration();
    if (clip.name === 'base') {
      const a = mixer.clipAction(clip); a.play(); a.paused = true; actions.base = a; continue;
    }
    const info = meta.clips[clip.name];
    if (!info) continue;
    // baked at the scene frame rate: duration spans meta.frames frames
    const fps = meta.frames / clip.duration;
    THREE.AnimationUtils.makeClipAdditive(clip, info.ref, clip, fps);
    const a = mixer.clipAction(clip);
    a.blendMode = THREE.AdditiveAnimationBlendMode;
    a.play(); a.paused = true;
    actions[clip.name] = { action: a, info, dur: clip.duration };
  }
  // Bones baked under a zero-scaled parent (the stabiliser plume tips) carry
  // meaningless values in the clips; pin those to their rest transform.
  mixer.update(0);
  pinned = [];
  for (const [b, [p, q, sc]] of rest) {
    const bad = b.position.length() > 30 || Math.max(Math.abs(b.scale.x), Math.abs(b.scale.y), Math.abs(b.scale.z)) > 20;
    if (bad) pinned.push([b, p, q, sc]);
  }
  console.info(`GS1000: ${pinned.length} bones pinned to rest`, pinned.map((x) => x[0].name));
}

function setPose(name, value) {
  // value in the control's own range (min..max) — normalised into the baked clip
  const a = actions[name];
  if (!a) return;
  const t = clamp((value - a.info.min) / (a.info.max - a.info.min), 0, 0.9999);
  a.action.time = t * a.dur;
}

// ---------------------------------------------------------------- effects
function setupFx() {
  // transonic vapour shell: a teardrop around the ship, its round end wrapping
  // the nose and its pinched tip trailing behind
  const prof = [];
  const L = 17, K = 4.7, Z0 = 3.9 - L / 2;
  for (let i = 0; i <= 48; i++) {
    const u = (i / 48) * Math.PI;            // 0: pinch (back) .. PI: round (front)
    prof.push(new THREE.Vector2(Math.max(1e-3, K * Math.sin(u) * Math.pow(Math.sin(u / 2), 1.6)), -Math.cos(u) * L / 2));
  }
  const g = new THREE.LatheGeometry(prof, 64);
  g.rotateX(Math.PI / 2); g.translate(0, 0, Z0);
  // aV: 0 at the pinch .. 1 at the nose
  machCone = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { strength: { value: 0 }, time: { value: 0 }, flash: { value: 0 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
      void main(){ vUv = uv; vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP; uniform float strength; uniform float time; uniform float flash;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }
      void main(){
        #include <logdepthbuf_fragment>
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float along = vUv.y;                                  // 0 pinch .. 1 nose
        float streak = n2(vec2(vUv.x*40.0, vP.z*0.8 - time*6.0))*0.6 + n2(vec2(vUv.x*90.0, vP.z*2.0 - time*11.0))*0.4;
        float body = smoothstep(0.0, 0.35, along) * (0.35 + 0.65*smoothstep(0.55, 1.0, along));
        float a = (0.18 + 0.82*pow(rim, 1.6)) * body * (0.55 + 0.6*streak);
        gl_FragColor = vec4(vec3(0.9,0.95,1.0) * a * (strength + flash), 1.0); }`,
  }));
  machCone.frustumCulled = false;
  ship.add(machCone);

  // rotor-wash dust (points blown outward below the ship)
  const N = 500;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xa07e68, size: 3.2, map: radialTexture([[0, 'rgba(255,255,255,0.9)'], [0.4, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]), transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true }));
  dust.frustumCulled = false;
  dust.userData = { vel: new Float32Array(N * 3), life: new Float32Array(N), n: N };
  scene.add(dust);
}

const booms = [];
function sonicBoom() {
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.position.copy(S.pos);
  ring.quaternion.copy(S.q);
  scene.add(ring);
  booms.push({ ring, t: 0 });
  if (S.space < 0.5) machCone.material.uniforms.flash.value = 0.8;
  const f = $('flash'); f.style.transition = 'none'; f.style.opacity = 0.35;
  requestAnimationFrame(() => { f.style.transition = 'opacity 1.2s'; f.style.opacity = 0; });
  audio.boom();
  message('SONIC BOOM', S.vel.length() > SOUND ? 'Mach 1 exceeded' : 'Dropped below Mach 1');
}


// ---------------------------------------------------------------- hull looks
// Live reflections: a cube camera follows the ship and captures the sky,
// ground, pad and carrier, so the glossy hull mirrors where it is.
const envRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const envCam = new THREE.CubeCamera(0.5, 40000, envRT);
let envT = 0;
let navLights = [], navHalos = [], frontLights = null;
function toPhysical(m, extra) {
  const p = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = { STANDARD: '', PHYSICAL: '' };
  Object.assign(p, extra);
  return p;
}
function setupLooks() {
  scene.add(envCam);
  const hull = new Set(['GLASS NEW', 'Car Paint', 'Car Paint.002', 'Carbon Fiber 04', 'Metal Paint', 'Metal Paint.001']);
  const cache = new Map();
  const FRONT = new Set(['Torus009_1', 'Torus068_1', 'Torus064']);
  let frontMat = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const swap = (mt) => {
      if (!mt || !mt.isMeshStandardMaterial) return mt;
      if (mt.name === 'Material.001' && FRONT.has(o.name)) {
        if (!frontMat) { frontMat = mt.clone(); frontMat.name = 'GS_Front_Lights'; frontMat.userData.on = mt.emissiveIntensity || 1; }
        return frontMat;
      }
      if (cache.has(mt)) return cache.get(mt);
      let out = mt;
      if (mt.name.startsWith('GS Nav Light')) {
        // the tiny balls in the stabiliser recesses are the nav lamps (red front, green back)
        const red = mt.name.includes('Red');
        out = mt.clone();
        out.color.setHex(red ? 0x3a0000 : 0x003a12);
        out.emissive.setHex(red ? 0xff0000 : 0x10ff40);
        out.toneMapped = false;            // keep the lamp colour pure (no orange shift)
        navLights.push({ mat: out, red, phase: red ? 0 : 0.65 });
      } else if (mt.name === 'Glass' || mt.name === 'GS Canopy Iridescent') {
        // canopy: semi-transparent, tinted, with an iridescent thin-film sheen
        out = new THREE.MeshPhysicalMaterial({
          name: 'GS_Canopy_Iridescent', color: 0x6fc4d8, roughness: 0.04, metalness: 0.05, transparent: true, opacity: 0.5,
          iridescence: 1, iridescenceIOR: 1.75, iridescenceThicknessRange: [180, 640], clearcoat: 1, clearcoatRoughness: 0.02,
          specularIntensity: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.7,
        });
      } else if (hull.has(mt.name)) {
        out = toPhysical(mt, { clearcoat: 0.2, clearcoatRoughness: 0.3, envMapIntensity: 0.3 });
        if (mt.name === 'GLASS NEW') {
          // outer shell: milky white, see-through, frosted — barely any reflection or refraction,
          // so it keeps the same colour on the ground, at night and in space
          out = new THREE.MeshPhysicalMaterial({
            name: 'GS_Milky_Shell', color: 0xf3f5f7, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false,
            roughness: 0.45, metalness: 0, clearcoat: 0.08, clearcoatRoughness: 0.4, ior: 1.15, specularIntensity: 0.25,
            sheen: 0.4, sheenColor: 0xffffff, sheenRoughness: 0.8, emissive: 0xe8ecf0, emissiveIntensity: 0.14, envMapIntensity: 0.12,
          });
        }
      }
      out.envMap = envRT.texture;
      if (out.envMapIntensity === 1) out.envMapIntensity = 1.1;
      cache.set(mt, out);
      return out;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });

  // a soft light halo around each tiny lamp ball (ship-local centres; red front, green back; top and bottom recesses)
  const halo = (c) => radialTexture([[0, 'rgba(255,255,255,1)'], [0.12, c + '0.9)'], [0.4, c + '0.3)'], [1, c + '0)']]);
  const hR = halo('rgba(255,30,20,'), hG = halo('rgba(40,255,90,');
  navHalos = [];
  for (const sx of [1, -1]) for (const [y, zR, zG] of [[2.15, 0.73, -0.23], [-2.2, 0.73, -0.23]]) for (const red of [true, false]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: red ? hR : hG, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    sp.position.set(0.338 * sx, y, red ? zR : zG); ship.add(sp);
    navHalos.push({ sp, red });
  }
  // see-through shields and canopy: a fixed draw order (back faces, then front faces) so their
  // transparency no longer flips with the camera angle as three.js re-sorts them by distance
  const GLASSY = { 'GLASS NEW': 1, 'GS_Milky_Shell': 1, 'GS_Canopy_Iridescent': 2, 'Plastic Glass Shader.002': 2 };
  const glassy = [];
  model.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && GLASSY[o.material.name]) glassy.push(o); });
  const backMats = new Map(), frontMats = new Map();
  for (const o of glassy) {
    const m = o.material, rank = GLASSY[m.name];
    if (!backMats.has(m)) {
      const b = m.clone(); b.side = THREE.BackSide; b.depthWrite = false; backMats.set(m, b);
      const f = m.clone(); f.side = THREE.FrontSide; f.depthWrite = false; frontMats.set(m, f);
    }
    const back = o.clone();               // shares geometry (and skeleton for skinned parts)
    back.material = backMats.get(m); back.renderOrder = rank;
    o.parent.add(back);
    o.material = frontMats.get(m); o.renderOrder = 10 - rank;   // canopy front 8, shield front 9 (outermost last)
  }
  // the 5 white front lights: emissive lamps plus a real forward spotlight
  const wTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(235,245,255,0.6)'], [1, 'rgba(220,235,255,0)']]);
  const spot = new THREE.SpotLight(0xf2f6ff, 0, 160, 0.42, 0.55, 1.4);
  spot.position.set(0, -0.02, 2.6); spot.target.position.set(0, -2.5, 40);
  ship.add(spot, spot.target);
  const glows = [[0, -0.02, 2.62, 1.5], [0.31, 1.03, 2.0, 0.5], [-0.31, 1.03, 2.0, 0.5], [0.31, -1.07, 2.0, 0.5], [-0.31, -1.07, 2.0, 0.5]].map(([x, y, z, sz]) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: wTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 }));
    sp.position.set(x, y, z); sp.scale.setScalar(sz); ship.add(sp); return sp;
  });
  frontLights = { mat: frontMat, spot, glows };
  console.info(`GS1000: ${navLights.length} nav lights, front lights ${frontMat ? 'found' : 'missing'}`);
}
function updateLooks(dt, t) {
  // reflections
  // (each capture draws the scene 6 times, so it runs ~8x/s when moving fast and
  // ~1.3x/s when slow or parked, and skips the shadow passes — keeps frames even)
  envT -= dt;
  if (envT <= 0) {
    envT = 0.12 + 0.63 * (1 - clamp(S.vel.length() / 40, 0, 1));
    envCam.position.copy(S.pos);
    ship.visible = false;
    const sh = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    envCam.update(renderer, scene);
    renderer.shadowMap.autoUpdate = sh;
    ship.visible = true;
  }
  // nav lamps: a double flash every 1.3 s over a dim steady glow
  for (const n of navLights) {
    const c = ((t + n.phase) % 1.3);
    const flash = c < 0.08 || (c > 0.2 && c < 0.28) ? 1 : 0;
    n.mat.emissiveIntensity = S.navLights ? 1 + 4 * flash : 0;
  }
  for (const h of navHalos) {
    const c = ((t + (h.red ? 0 : 0.65)) % 1.3);
    const flash = c < 0.08 || (c > 0.2 && c < 0.28) ? 1 : 0;
    const k = S.navLights ? 0.35 + 0.65 * flash : 0;
    h.sp.visible = k > 0; h.sp.material.opacity = k; h.sp.scale.setScalar(0.3 + 0.9 * flash);
  }
  if (frontLights) {
    const on = S.frontLights;
    if (frontLights.mat) {
      frontLights.mat.emissiveIntensity = on ? frontLights.mat.userData.on * 1.3 : 0;
      frontLights.mat.color.setHex(on ? 0x000000 : 0x2a2b2e);
    }
    frontLights.spot.intensity = on ? 160 : 0;
    for (const g of frontLights.glows) g.visible = on;
  }
}

// ---------------------------------------------------------------- input
const ACTIONS = {
  KeyF: () => toggle('wings'), KeyR: () => toggle('rearEngines'), KeyT: () => toggle('exhaust'),
  KeyG: () => toggle('gear'), KeyO: () => toggle('door'), KeyP: () => toggle('glass'),
  KeyB: () => toggle('ramp'), KeyK: () => toggle('shields'), KeyM: () => toggle('screens'),
  KeyX: () => act('sas'), KeyV: () => act('cam'), KeyH: () => act('help'),
  KeyL: () => act('apland'), KeyU: () => act('aptakeoff'), KeyN: () => act('demo'),
  KeyY: () => act('autodock'), KeyZ: () => act('station'), KeyJ: () => act('liftmode'),
  BracketLeft: () => setPower('lift', -0.1), BracketRight: () => setPower('lift', 0.1),
  Semicolon: () => setPower('rcs', -0.1), Quote: () => setPower('rcs', 0.1),
  Escape: () => act('menu'),
  KeyI: () => act('speedhold'), Digit0: () => act('fullstop'),
  Digit1: () => act('navlights'), Digit2: () => act('frontlights'), Digit3: () => act('daytime'), Digit4: () => crewToggle(),
};
function setPower(kind, d) {
  if (kind === 'lift') S.liftPower = clamp(Math.round((S.liftPower + d) * 10) / 10, 0.2, 1);
  else S.rcsPower = clamp(Math.round((S.rcsPower + d) * 10) / 10, 0.1, 1);
  message(kind === 'lift' ? 'LIFT POWER' : 'RCS POWER', `${Math.round((kind === 'lift' ? S.liftPower : S.rcsPower) * 100)}%`);
}
addEventListener('keydown', (e) => {
  if (e.repeat) { keys.add(e.code); return; }
  if (e.target && e.target.tagName === 'INPUT') e.target.blur();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash'].includes(e.code)) e.preventDefault();
  if (paused && e.code !== 'Escape') return;
  keys.add(e.code);
  if (ACTIONS[e.code]) ACTIONS[e.code]();
  if (/^Key[WASDQEC]$|^Space$|^Arrow|^Shift|^Control/.test(e.code) && ap && !demo) {
    // any manual flight input disengages the autopilot
    if (/^Key[WASDQEC]$|^Space$|^Arrow/.test(e.code)) { ap = null; message('AUTOPILOT OFF', 'Manual control'); }
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => { act(b.dataset.act); b.blur(); }));
$('crewbtn').addEventListener('click', (e) => { audio.resume(); crewToggle(); e.currentTarget.blur(); });
// thruster power sliders (main throttle, lift power limit, RCS power)
$('p-main').addEventListener('input', (e) => { S.throttle = clamp(e.target.value / 100, 0, 1); });
$('p-lift').addEventListener('input', (e) => { S.liftPower = clamp(e.target.value / 100, 0.2, 1); });
$('p-rcs').addEventListener('input', (e) => { S.rcsPower = clamp(e.target.value / 100, 0.1, 1); });
$('p-speed').addEventListener('input', (e) => { S.speedSet = clamp(+e.target.value, -SPACE_REV, SPACE_VMAX); S.speedHold = true; });
for (const id of ['p-main', 'p-lift', 'p-rcs', 'p-speed']) $(id).addEventListener('change', (e) => e.target.blur());

function act(a) {
  audio.resume();
  switch (a) {
    case 'sas': S.sas = !S.sas; message(`STABILITY ASSIST ${S.sas ? 'ON' : 'OFF'}`); break;
    case 'navlights': S.navLights = !S.navLights; message(`NAV LIGHTS ${S.navLights ? 'ON' : 'OFF'}`, S.navLights ? 'Red front, green back, flashing' : ''); if (robot) robot.press('screens'); break;
    case 'daytime': {
      const next = world.dayRate === 1 ? 60 : world.dayRate === 60 ? 0 : 1;
      world.dayRate = next;
      message(next === 1 ? 'DAY CYCLE: NORMAL' : next === 60 ? 'DAY CYCLE: FAST' : 'DAY CYCLE: PAUSED', next === 1 ? 'Sunset about 15 minutes after midday' : next === 60 ? 'A full day and night in about a minute' : 'Time of day held');
      break;
    }
    case 'frontlights': S.frontLights = !S.frontLights; message(`FRONT LIGHTS ${S.frontLights ? 'ON' : 'OFF'}`); if (robot) robot.press('screens'); break;
    case 'cam': cycleCamera(); break;
    case 'sound': audio.toggle(); message(`SOUND ${audio.on ? 'ON' : 'OFF'}`); break;
    case 'help': $('help').classList.toggle('hidden'); break;
    case 'apland': demo = null; startAutoland(); break;
    case 'aptakeoff': demo = null; startTakeoff(); break;
    case 'demo': startDemo(); break;
    case 'scn-approach': demo = null; ap = null; scenario('approach'); break;
    case 'scn-pad': demo = null; ap = null; scenario('pad'); break;
    case 'autodock': demo = null; if (S.docked) undock(); else { if (M.on) M.assists.add('auto-dock'); startAutoDock(); } break;
    case 'station': S.stationKeep = !S.stationKeep; if (S.stationKeep) S.speedSet = 0; message(`STATION-KEEPING ${S.stationKeep ? 'ON' : 'OFF'}`, S.stationKeep ? 'RCS holds the ship still in space' : ''); break;
    case 'liftmode': S.liftManual = !S.liftManual; S.liftCmd = S.lift; message(`LIFT ${S.liftManual ? 'MANUAL' : 'AUTO-HOVER'}`, S.liftManual ? '↑/↓ (or Space/C) set lift-engine output directly' : '↑/↓ (or Space/C) set climb rate'); break;
    case 'menu': showMenu(paused ? false : true); break;
    case 'speedhold': S.speedHold = !S.speedHold; S.speedSet = clamp(Math.round(S.vel.length() / 10) * 10, 0, SPACE_VMAX);
      message(`SPEED HOLD ${S.speedHold ? 'ON' : 'OFF'}`, S.speedHold ? 'In space ↑/↓ set the cruise speed; the ship holds it' : '↑/↓ drive the main throttle directly'); break;
    case 'fullstop': S.speedSet = 0; S.speedHold = true; message('ALL STOP', 'Retro thrusters braking to 0 m/s'); break;
    case 'mission': startMission(); break;
    case 'free': startFree(); break;
    case 'retry': startMission(); break;
  }
  if (M.on && (a === 'apland' || a === 'aptakeoff')) M.assists.add(a === 'apland' ? 'auto-land' : 'auto-takeoff');
  refreshButtons();
}

function canOperate(key, open) {
  const spd = S.vel.length();
  const landed = S.mode === 'LANDED';
  if (S.mode === 'CRASHED') return 'Ship destroyed — pick a scenario to restart';
  if (key === 'ramp' && open && !landed && !S.docked) return 'Ramp can only deploy on the ground or docked';
  if (key === 'ramp' && !open && trip) return 'K-7 is still outside — wait for it to come aboard';
  if (key === 'ramp' && open && (S.tgt.door < 0.5 || S.tgt.glass < 0.5)) {
    const need = [S.tgt.door < 0.5 && 'front door (O)', S.tgt.glass < 0.5 && 'canopy glass (P)'].filter(Boolean).join(' and ');
    return `Ramp locked — open the ${need} first`;
  }
  if ((key === 'door' || key === 'glass') && !open && (S.tgt.ramp > 0.5 || S.sys.ramp > 0.02)) return 'Close the boarding ramp (B) first';
  if (key === 'glass' && open && spd > 25) return 'Canopy glass only opens below 25 m/s';
  if (key === 'wings' && open && spd > WING_OPEN_LIMIT) return `Ring wings blocked above ${WING_OPEN_LIMIT} m/s`;
  if (key === 'rearEngines' && open && spd > WING_OPEN_LIMIT) return `Rear engines blocked above ${WING_OPEN_LIMIT} m/s`;
  if (key === 'gear' && !open && landed) return 'Weight on wheels — take off first';
  return null;
}

function toggle(key, force) {
  const open = force !== undefined ? force : S.tgt[key] < 0.5;
  if (key === 'ramp' && !open && trip && OUTING[trip.kind]) { recallK7(); return false; }
  const why = canOperate(key, open);
  if (why) { if (force === undefined) message('BLOCKED', why); return false; }
  S.tgt[key] = open ? 1 : 0;
  audio.servo();
  if (robot) robot.press(key);
  return true;
}

// ---------------------------------------------------------------- scenarios
function scenario(kind) {
  if (trip) robotHome();          // K-7 can't be left outside (at the camp or on a ramp) when the ship jumps
  S.crashed = false; S.rating = ''; S.rates.set(0, 0, 0); S.wasSupersonic = false;
  S.wasHover = false; S.docked = false; S.undockHold = false; S.fuel = 100; S.hull = 100; S.stationKeep = false;
  S.liftCmd = 0; fuelWarned = false;
  if (kind === 'pad') {
    Object.assign(S.tgt, { wings: 0, rearEngines: 0, exhaust: 0, gear: 1, shields: 0, door: 0, glass: 0, ramp: 0, screens: 0 });
    S.pos.set(0, contactDepth(1), 0); S.vel.set(0, 0, 0); S.q.identity();
    S.mode = 'LANDED'; S.throttle = 0; S.lift = 0;
    message('PARKED ON PAD', 'U for auto-takeoff, or F + R then hold ↑ to lift off');
  } else {
    Object.assign(S.tgt, { wings: 0, rearEngines: 0, exhaust: 1, gear: 0, shields: 0, door: 0, glass: 0, ramp: 0, screens: 1 });
    S.pos.set(0, 1500, -12000); S.vel.set(0, 0, 620); S.q.identity();
    S.mode = 'FLIGHT'; S.throttle = 0.7; S.lift = 0; S.wasSupersonic = true;
    message('SUPERSONIC APPROACH', 'Mach 1.8 · 12 km out · press L to auto-land or fly it yourself');
  }
  Object.assign(S.sys, S.tgt);
  camState.smoothQ.copy(S.q);
  camState.lastPos.copy(S.pos);
  if (controls && camMode === 'orbit') setCamera('orbit');
}

const contactDepth = (gear = S.sys.gear) => 2.3 + 0.65 * gear;
// ground height under the ship: 0 on the plains, the top of a mesa when over one
let GY = 0;
const updateGY = () => (GY = world ? world.groundAt(S.pos.x, S.pos.z) : 0);

// ---------------------------------------------------------------- flight model
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Vector3();

function axes() {
  _f.set(0, 0, 1).applyQuaternion(S.q);
  _u.set(0, 1, 0).applyQuaternion(S.q);
  _r.set(-1, 0, 0).applyQuaternion(S.q);
}
function heading() { axes(); return Math.atan2(_f.x, _f.z); }
function quatFrom(dir, up = UP) { _m.lookAt(dir, ZERO, up); return new THREE.Quaternion().setFromRotationMatrix(_m); }
function levelQuat(yaw, pitch = 0, roll = 0) { return new THREE.Quaternion().setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')); }

function readPilot() {
  const k = (c) => (keys.has(c) ? 1 : 0);
  // Up/Down arrows drive the engines that are doing the work: the lift
  // thrusters when the ring wings (or the rear lift engines alone) carry the
  // ship, otherwise the main jets (in space: the set speed).
  const arrows = k('ArrowUp') - k('ArrowDown');
  const inSpace = S.space > 0.5 && S.mode !== 'LANDED';
  const liftMode = !inSpace && (S.sys.wings > 0.5 || (S.sys.rearEngines > 0.5 && mainJetsReady() < 0.5));
  const shiftCtrl = k('ShiftLeft') + k('ShiftRight') > 0 ? 1 : (k('ControlLeft') + k('ControlRight') > 0 ? -1 : 0);
  return {
    // W lean/pitch forward, S back, A roll left, D roll right, Q turn left, E turn right
    pitch: k('KeyW') - k('KeyS'), roll: k('KeyD') - k('KeyA'), yaw: k('KeyQ') - k('KeyE'),
    up: clamp(k('Space') - k('KeyC') + (liftMode ? arrows : 0), -1, 1),
    thr: shiftCtrl || (liftMode ? 0 : arrows),
    // space translation (RCS): Left/Right arrows sideways, Space/C up/down
    tz: 0, tx: k('ArrowRight') - k('ArrowLeft'), ty: k('Space') - k('KeyC'),
  };
}

function step(dt, t) {
  if (S.mode === 'CRASHED') return;
  if (S.tgt.glass > 0.5 && S.vel.length() > 25) { S.tgt.glass = 0; message('CANOPY CLOSING', 'Canopy glass is limited to 25 m/s'); }
  // systems move toward their targets
  for (const s of SYSTEMS) {
    const d = S.tgt[s.key] - S.sys[s.key];
    S.sys[s.key] += clamp(d, -s.rate * dt, s.rate * dt);
  }
  const sys = S.sys;
  updateGY();
  const pilot = ap ? ap.update(dt, t) : readPilot();
  S.space = spaceFactor(S.pos.y);
  const gEff = G * (1 - S.space);
  if (S.docked) { dockedStep(dt); return; }
  if (S.space > 0.5 && S.mode !== 'LANDED') { spaceStep(dt, pilot, gEff); return; }
  S.wasSpace = false; S.retro = 0;
  const dry = S.fuel <= 0;

  const hover = sys.wings > 0.5;
  // steering (+ = right). Q/E turn (hover: the ring wings tilt against each
  // other, right turn = right ring back, left ring forward); A/D roll, which in
  // hover leans the ship and slides it sideways.
  const yawIn = pilot.yaw, latFromKeys = pilot.roll;
  const steer = hover ? -yawIn : clamp(pilot.roll * 0.8 - pilot.yaw * 0.6, -1, 1);
  S.ctrl.turn = lerp(S.ctrl.turn, steer, 1 - Math.exp(-5 * dt));
  const liftCap = HOVER_LIFT * (0.62 * clamp((sys.wings - 0.3) / 0.7, 0, 1) + 0.38 * sys.rearEngines) * S.liftPower * (1 - S.space);
  const spd = S.vel.length();
  axes();

  // ---- throttle (manual: Shift/Ctrl ramp; autopilot gives absolute)
  if (pilot.throttle !== undefined) S.throttle = pilot.throttle;
  else S.throttle = clamp(S.throttle + pilot.thr * 0.45 * dt, 0, 1);
  // the 8 main jets swing to the stern only when the rear lift engines fold
  const mainAvail = mainJetsReady();
  if (mainAvail < 0.9) S.throttle = Math.min(S.throttle, mainAvail);
  if (dry) S.throttle = 0;

  // ---- attitude
  if (hover) {
    // hover: attitude follows translation input, yaw is direct
    // hover keeps its own heading; the turn rate follows the wing tilt
    if (!S.wasHover) S.hYaw = heading();
    S.hYaw -= S.ctrl.turn * 0.75 * dt;
    const yaw = S.hYaw;
    const pitchT = (pilot.fwdTilt !== undefined ? pilot.fwdTilt : pilot.pitch * 0.18);
    const rollT = (pilot.latTilt !== undefined ? pilot.latTilt : latFromKeys * 0.16);   // no bank on a turn: it spins in place
    const target = levelQuat(yaw, pitchT, rollT);
    S.q.slerp(target, 1 - Math.exp(-2.6 * dt));
    S.rates.set(0, 0, 0);
  } else if (pilot.attitude) {
    S.q.slerp(pilot.attitude, 1 - Math.exp(-(pilot.attRate || 0.8) * dt));
    S.rates.set(0, 0, 0);
  } else {
    const auth = clamp(0.25 + spd / 120, 0.25, 1);
    const want = new THREE.Vector3(pilot.pitch * 0.9, pilot.yaw * 0.45, pilot.roll * 1.7).multiplyScalar(auth);
    const damp = S.sas ? 4 : 0.6;
    S.rates.x += (want.x - S.rates.x) * (1 - Math.exp(-damp * dt));
    S.rates.y += (want.y - S.rates.y) * (1 - Math.exp(-damp * dt));
    S.rates.z += (want.z - S.rates.z) * (1 - Math.exp(-damp * dt));
    // bank-to-turn: rolled wings pull the nose round
    _e.setFromQuaternion(S.q, 'YXZ');
    const bankYaw = -Math.sin(_e.z) * clamp(spd / 200, 0, 1) * 0.35;
    _q.setFromEuler(new THREE.Euler(S.rates.x * dt, (S.rates.y + bankYaw) * dt, S.rates.z * dt, 'XYZ'));
    S.q.multiply(_q).normalize();
  }
  S.wasHover = hover && S.mode !== 'LANDED';
  S.ctrl.pitch = lerp(S.ctrl.pitch, hover ? pilot.pitch * 0.6 : pilot.pitch, 1 - Math.exp(-8 * dt));
  S.ctrl.roll = lerp(S.ctrl.roll, pilot.roll, 1 - Math.exp(-8 * dt));
  S.ctrl.yaw = lerp(S.ctrl.yaw, pilot.yaw, 1 - Math.exp(-6 * dt));
  axes();

  // ---- forces
  const acc = new THREE.Vector3(0, -gEff, 0);
  if (hover || sys.rearEngines > 0.5) {
    if (S.liftManual && !ap) {
      // manual lift: Space/C set the lift-engine output directly
      S.liftCmd = clamp(S.liftCmd + pilot.up * 0.45 * dt, 0, 1);
      S.lift = liftCap > 0.1 ? S.liftCmd : 0;
    } else {
      // altitude-rate hold through the lift engines
      S.vsTarget = pilot.vs !== undefined ? pilot.vs : (pilot.up < 0 ? -clamp(1.6 + (S.pos.y - GY - contactDepth()) * 0.35, 1.6, 9) : pilot.up * 10);
      const need = (gEff + 1.8 * (S.vsTarget - S.vel.y)) / Math.max(0.3, _u.y);
      let want = clamp(need / liftCap, 0, 1);
      if (pilot.vs === undefined) {
        // pilot input: ↑ drives the lift thrusters hard until ~12 m/s climb,
        // ↓ throttles them right back until ~9 m/s sink
        if (pilot.up > 0.5 && S.vel.y < 12) want = Math.max(want, 0.92);
        // near the ground the sink rate is cushioned so holding ↓ settles gently
        const sinkMax = clamp(1.6 + (S.pos.y - GY - contactDepth()) * 0.35, 1.6, 9);
        if (pilot.up < -0.5 && S.vel.y > -sinkMax) want = Math.min(want, 0.22);
        else if (pilot.up < -0.5) want = Math.max(want, clamp((gEff + 2.5 * (-sinkMax - S.vel.y)) / Math.max(0.3, _u.y) / liftCap, 0, 1));
      }
      S.lift = liftCap > 0.1 ? want : 0;
      // parked: the lift engines idle down unless asked to climb (no endless rotor-wash dust)
      if (S.mode === 'LANDED' && !(pilot.up > 0.3) && !(pilot.vs > 0)) S.lift = 0;
      S.liftCmd = S.lift;
    }
    if (!hover) S.lift *= clamp(1 - spd / 160, 0, 1);
    if (dry) S.lift = 0;
  } else {
    S.lift = Math.max(0, S.lift - dt * 2);
  }
  acc.addScaledVector(_u, S.lift * liftCap);
  acc.addScaledVector(_f, S.throttle * MAIN_THRUST * mainAvail);

  if (hover) {
    // stabiliser jets translate the ship; with SAS they also null drift
    const fwdIn = pilot.fwd !== undefined ? pilot.fwd : pilot.pitch;
    const latIn = pilot.lat !== undefined ? pilot.lat : latFromKeys;
    const hf = new THREE.Vector3(_f.x, 0, _f.z).normalize();
    const hr = new THREE.Vector3(-hf.z, 0, hf.x);   // pilot-right
    const cmd = hf.multiplyScalar(fwdIn).add(hr.multiplyScalar(latIn));
    if (cmd.lengthSq() > 1) cmd.normalize();
    const rcsMax = RCS * S.rcsPower * (dry ? 0 : 1);
    acc.addScaledVector(cmd, rcsMax);
    if (S.sas && cmd.lengthSq() < 0.01 && S.throttle < 0.05) acc.add(new THREE.Vector3(-S.vel.x, 0, -S.vel.z).multiplyScalar(0.35).clampLength(0, rcsMax));
    S.ctrl.fwd = fwdIn; S.ctrl.lat = latIn;
  } else { S.ctrl.fwd = 0; S.ctrl.lat = 0; }

  // aerodynamic lift with wings folded (lifting-body hull), and velocity alignment
  const vf = S.vel.dot(_f);
  if (!hover && S.mode !== 'LANDED') {
    const aero = clamp((Math.max(vf, 0) / 140) ** 2, 0, 1.15) * (1 - 0.5 * sys.wings) * (1 - S.space);
    acc.addScaledVector(_u, G * aero * Math.max(0, _u.y) + G * aero * 0.3);
    const align = clamp(spd / 160, 0, 1) * 1.4 * (1 - S.space);
    _v.copy(_f).multiplyScalar(Math.max(vf, 0));
    const lateral = _v.sub(S.vel).multiplyScalar(1 - Math.exp(-align * dt));
    S.vel.add(lateral);
  }
  const k = 5e-5 * (1 + 3 * sys.wings + 0.6 * sys.gear + 2.5 * sys.shields + 1.5 * sys.door + 2 * sys.ramp + 0.5 * sys.rearEngines);
  acc.addScaledVector(S.vel, -(k * spd + 0.05) * (1 - S.space));
  S.rcsLocal.set(S.ctrl.lat, 0, S.ctrl.fwd);
  burnFuel(dt, hover ? Math.min(1, Math.hypot(S.ctrl.fwd, S.ctrl.lat)) * S.rcsPower : 0);

  // turbulence in hover
  if (hover && S.mode !== 'LANDED') {
    acc.x += Math.sin(t * 1.3) * 0.25 + Math.sin(t * 3.7) * 0.15;
    acc.z += Math.cos(t * 1.1) * 0.25;
  }

  // ---- integrate
  if (S.mode === 'LANDED') {
    const vertical = acc.y;
    if (vertical > 0.2) {
      if (trip && !S.docked) { message('TAKEOFF BLOCKED', 'K-7 is outside — wait for it to come aboard'); S.lift = 0; }
      else if (sys.ramp > 0.02 || S.tgt.ramp > 0) { message('TAKEOFF BLOCKED', 'Retract the boarding ramp (B)'); S.lift = 0; }
      else { S.mode = hover ? 'HOVER' : 'FLIGHT'; S.rating = ''; S.runupWarned = false; message('LIFTOFF'); }
    }
    if (S.mode === 'LANDED') {
      // parked: the wheel brakes hold. The main jets only spool up (a run-up) —
      // the GS1000 takes off vertically, it never taxis or rolls off like a plane
      if (S.throttle > 0.18) {
        S.throttle = 0.18;
        if (!S.runupWarned) { S.runupWarned = true; message('BRAKES ON', 'Main jets can\'t move the ship on the ground — open the ring wings + rear engines (F, R) and hold ↑ to lift off'); }
      }
      S.vel.set(0, 0, 0);
      S.pos.addScaledVector(S.vel, dt);
      updateGY();
      S.pos.y = GY + contactDepth();
      const yaw = heading() + readYawOnGround(pilot) * dt;
      S.q.copy(levelQuat(yaw));
      return;
    }
  }
  S.vel.addScaledVector(acc, dt);
  S.pos.addScaledVector(S.vel, dt);
  if (S.mode !== 'LANDED') S.mode = hover ? 'HOVER' : 'FLIGHT';
  { const imp = world.collide(S.pos, S.vel, SHIP_R); if (imp > 0.6) hullHit(imp); }   // pillars, walls, arches at the relic sites

  // ---- sonic boom
  const nowSuper = S.vel.length() > SOUND;
  if (nowSuper !== S.wasSupersonic) { S.wasSupersonic = nowSuper; sonicBoom(); }

  // ---- ground contact
  const depth = contactDepth() * Math.max(0.6, _u.y) + 1.2 * (1 - _u.y);
  if (S.pos.y - depth <= GY) touchdown(depth);
}

// 0..1: exhaust covers open and the rear engine module folded back, which is
// what brings the 8 main jets to the stern
function mainJetsReady() { return S.sys.exhaust * clamp(1 - S.sys.rearEngines / 0.9, 0, 1); }

// ---------------------------------------------------------------- space flight
// Above the atmosphere: no lift, no drag, gravity fades to zero (the carrier's
// station-keeping zone). Attitude by rate control, translation by RCS.
// speed limit in vacuum: the top speed, tapering down as the ship nears ASTRAEA
function spaceSpeedCap() {
  // never faster than the retro thrusters can stop before the nearest hull
  const ds = space.surfaceDist(S.pos);
  const brake = Math.sqrt(2 * RETRO_ACC * 0.45 * Math.max(ds - 6, 0));
  // close to the hull: creep slowly enough that a touch never damages it
  return clamp(Math.max(brake, Math.min(4, 0.5 + ds * 0.08)), 0.5, SPACE_VMAX);
}

function spaceStep(dt, pilot, gEff) {
  const sys = S.sys;
  axes();
  const human = pilot.throttle === undefined && !pilot.attitude;
  if (!S.wasSpace) { S.speedSet = clamp(Math.round(S.vel.dot(_f) / 10) * 10, 0, SPACE_VMAX); S.wasSpace = true; }
  if (!human) S.throttle = pilot.throttle || 0;
  else if (S.speedHold) S.speedSet = clamp(S.speedSet + pilot.thr * (Math.abs(S.speedSet) < 30 ? 12 : SPEED_STEP) * dt, -SPACE_REV, SPACE_VMAX);
  else S.throttle = clamp(S.throttle + pilot.thr * 0.45 * dt, 0, 1);
  const mainAvail = mainJetsReady();
  const dry = S.fuel <= 0;

  if (pilot.attitude) {
    S.q.slerp(pilot.attitude, 1 - Math.exp(-(pilot.attRate || 1.2) * dt));
    S.rates.set(0, 0, 0);
  } else {
    const want = new THREE.Vector3(pilot.pitch * 0.7, pilot.yaw * 0.5, pilot.roll * 1.2);
    if (S.sas) S.rates.lerp(want, 1 - Math.exp(-3 * dt));      // SAS: rates follow the stick
    else S.rates.addScaledVector(want, dt * 0.8);                 // vacuum: spin keeps going
    _q.setFromEuler(new THREE.Euler(S.rates.x * dt, S.rates.y * dt, S.rates.z * dt, 'XYZ'));
    S.q.multiply(_q).normalize();
  }
  S.ctrl.pitch = lerp(S.ctrl.pitch, pilot.pitch, 1 - Math.exp(-8 * dt));
  S.ctrl.roll = lerp(S.ctrl.roll, pilot.roll, 1 - Math.exp(-8 * dt));
  S.ctrl.yaw = lerp(S.ctrl.yaw, pilot.yaw, 1 - Math.exp(-6 * dt));
  S.ctrl.turn = lerp(S.ctrl.turn, 0, 1 - Math.exp(-5 * dt));
  axes();

  const acc = new THREE.Vector3(0, -gEff, 0);
  const along = S.vel.dot(_f);
  S.speedCap = spaceSpeedCap();
  let retro = 0;
  if (human) {
    if (S.speedHold) {
      // speed hold: main jets accelerate, retro thrusters brake, toward the set speed
      const vt = clamp(S.speedSet, -S.speedCap, S.speedCap);
      const err = vt - along;
      S.throttle = err > 0.3 && mainAvail > 0.9 ? clamp(err / (MAIN_THRUST * 0.6), 0, 1) : 0;
      retro = err < -0.3 ? clamp(-err / (RETRO_ACC * 0.6), 0, 1) : 0;
    } else if (S.vel.length() > S.speedCap + 2) {
      // manual throttle still can't exceed the limit: auto-slow kicks in
      S.throttle = 0;
      retro = clamp((S.vel.length() - S.speedCap) / (RETRO_ACC * 0.6), 0, 1);
    }
  }
  if (mainAvail < 0.9) S.throttle = Math.min(S.throttle, mainAvail);
  if (dry) { S.throttle = 0; retro = 0; }
  S.retro = retro;
  S.autoSlow = human && S.speedCap < SPACE_VMAX - 1 && S.speedSet > S.speedCap + 1;
  acc.addScaledVector(_f, S.throttle * MAIN_THRUST * mainAvail - retro * RETRO_ACC);
  const rcsMax = RCS_SPACE * S.rcsPower * (dry ? 0 : 1);
  const rcs = new THREE.Vector3();
  if (pilot.rcsWorld) rcs.copy(pilot.rcsWorld).clampLength(0, rcsMax);
  else {
    rcs.addScaledVector(_r, pilot.tx || 0).addScaledVector(_u, pilot.ty || 0).addScaledVector(_f, pilot.tz || 0);
    if (rcs.lengthSq() > 1) rcs.normalize();
    rcs.multiplyScalar(rcsMax);
    if (rcs.lengthSq() < 1e-6 && S.throttle < 0.02 && (S.stationKeep || S.speedHold)) {
      // with speed hold the RCS also cancels sideways drift, so the ship goes where it points
      const drift = S.stationKeep ? S.vel.clone() : S.vel.clone().addScaledVector(_f, -along);
      rcs.copy(drift).multiplyScalar(-0.9).clampLength(0, rcsMax);
    } else if (rcs.lengthSq() < 1e-6 && S.speedHold && human) {
      rcs.copy(S.vel).addScaledVector(_f, -along).multiplyScalar(-0.9).clampLength(0, rcsMax);
    }
  }
  acc.add(rcs);
  S.rcsLocal.set(rcs.dot(_r), rcs.dot(_u), rcs.dot(_f)).divideScalar(RCS_SPACE);
  S.ctrl.fwd = S.rcsLocal.z; S.ctrl.lat = S.rcsLocal.x;
  S.lift = Math.max(0, S.lift - dt * 2);
  burnFuel(dt, rcs.length() / RCS_SPACE + retro * 2);

  S.vel.addScaledVector(acc, dt);
  S.pos.addScaledVector(S.vel, dt);
  S.mode = 'SPACE';
  const nowSuper = S.vel.length() > SOUND;
  if (nowSuper !== S.wasSupersonic) S.wasSupersonic = nowSuper;   // no sound in vacuum

  const impact = space.collide(S.pos, S.vel, SHIP_R);
  if (impact > 0.6) hullHit(impact);

  // docking clamps grab the ship when it settles over the dock ring
  const dockP = space.dockWorld();
  const dd = S.pos.distanceTo(dockP);
  if (S.undockHold && dd > 12) S.undockHold = false;
  if (!S.undockHold && dd < 5 && S.vel.length() < 2.5 && S.mode !== 'CRASHED') {
    S.docked = true; S.mode = 'DOCKED';
    S.dockYaw = Math.abs(heading()) < Math.PI / 2 ? 0 : Math.PI;
    S.tgt.gear = 1; S.throttle = 0; S.stationKeep = false;
    message('DOCKING CLAMPS ENGAGED', 'Welcome aboard ASTRAEA');
    audio.thud(0.4);
    if (ap && ap.kind === 'dock') ap.done = true;
  }
}

function dockedStep(dt) {
  S.pos.lerp(space.dockWorld(), 1 - Math.exp(-2.5 * dt));
  S.q.slerp(levelQuat(S.dockYaw), 1 - Math.exp(-2.5 * dt));
  S.vel.set(0, 0, 0); S.rates.set(0, 0, 0);
  S.throttle = 0; S.lift = 0; S.mode = 'DOCKED';
  S.ctrl.fwd = 0; S.ctrl.lat = 0; S.rcsLocal.set(0, 0, 0);
}

function undock() {
  if (!S.docked) return;
  if (trip) { message('UNDOCK BLOCKED', 'K-7 is still out in the bay'); return; }
  if (S.sys.ramp > 0.05 || S.tgt.ramp > 0) { message('UNDOCK BLOCKED', 'Close the ramp (B) first'); return; }
  S.docked = false; S.undockHold = true; S.mode = 'SPACE';
  message('CLAMPS RELEASED', 'Back out with ↓ (RCS) — or press L to auto-return');
  audio.servo();
}

let fuelWarned = false;
function burnFuel(dt, rcsFrac) {
  if (S.mode === 'LANDED' || S.mode === 'CRASHED' || S.docked) return;
  const lift = S.lift * S.liftPower;
  S.fuel = Math.max(0, S.fuel - (S.throttle * mainJetsReady() * FUEL_RATE.main + lift * FUEL_RATE.lift + rcsFrac * FUEL_RATE.rcs) * dt);
  if (S.fuel <= 0 && !fuelWarned) { fuelWarned = true; message('FUEL EXHAUSTED', 'All thrusters dead'); }
  if (S.fuel > 5) fuelWarned = false;
}

function hullHit(impact) {
  const dmg = (impact - 0.6) * 7;
  S.hull = Math.max(0, S.hull - dmg);
  audio.thud(Math.min(1, impact / 6));
  camState.shake = 0.4;
  if (M.on) M.hits++;
  const f = $('flash'); f.style.background = '#ff5a3a'; f.style.transition = 'none'; f.style.opacity = Math.min(0.5, dmg / 30);
  requestAnimationFrame(() => { f.style.transition = 'opacity .8s'; f.style.opacity = 0; setTimeout(() => (f.style.background = '#fff'), 900); });
  if (S.hull <= 0) {
    S.mode = 'CRASHED'; S.crashed = true; S.vel.set(0, 0, 0); ap = null; demo = null;
    message('HULL BREACH', 'The ship broke up on impact');
    audio.boom();
  } else message('IMPACT', `Hull ${Math.round(S.hull)}% — ${S.space > 0.5 ? 'slow down near the carrier' : 'mind the obstacles'}`);
}

// steer the thrust vector to reach a point and stop there: points the nose
// along the needed acceleration (flipping to brake) and fires the main jets
function thrustTo(target, vmax, aBrake) {
  const gEff = G * (1 - S.space);
  const r = target.clone().sub(S.pos);
  const d = r.length();
  const vdes = r.normalize().multiplyScalar(Math.min(Math.sqrt(2 * aBrake * Math.max(d - 15, 0)), vmax));
  const accW = vdes.sub(S.vel).multiplyScalar(0.55);
  accW.y += gEff;
  const mag = accW.length();
  axes();
  if (mag < 1.5) return { rcsWorld: accW.clone(), throttle: 0, pitch: 0, roll: 0, yaw: 0, up: 0 };
  const dir = accW.clone().divideScalar(mag);
  const att = quatFrom(dir, Math.abs(dir.y) > 0.95 ? new THREE.Vector3(0, 0, 1) : UP);
  const align = _f.dot(dir);
  const throttle = align > 0.97 ? clamp(mag / MAIN_THRUST, 0, 1) : 0;
  return { attitude: att, attRate: 1.6, throttle, rcsWorld: align > 0.97 ? null : accW.clone(), pitch: 0, roll: 0, yaw: 0, up: 0 };
}

// auto-dock: climb to orbit, intercept the carrier, then RCS into the bay
function startAutoDock() {
  if (S.mode === 'LANDED') { message('AUTO-DOCK', 'Take off first (U)'); return; }
  if (S.mode === 'CRASHED') return;
  let phase = S.space > 0.85 ? 'transfer' : 'climb', wp = 0;
  ap = {
    kind: 'dock', label: 'AUTO-DOCK',
    update() {
      const C = space.carrier.position;
      if (phase === 'climb') {
        ap.label = 'AUTO-DOCK · CLIMB';
        S.tgt.exhaust = 1; S.tgt.rearEngines = 0; S.tgt.gear = 0; S.tgt.ramp = 0; S.tgt.door = 0; S.tgt.glass = 0; S.tgt.shields = 0;
        if (S.sys.rearEngines < 0.1 && S.sys.exhaust > 0.9) S.tgt.wings = 0;
        if (S.space > 0.85) { phase = 'transfer'; message('AUTO-DOCK', 'In orbit — intercepting ASTRAEA'); }
        if (S.sys.wings > 0.5) return { vs: 8, fwd: 0, lat: 0, yaw: 0, throttle: 0, pitch: 0, roll: 0, up: 0 };
        const to = C.clone().sub(S.pos);
        return { attitude: levelQuat(Math.atan2(to.x, to.z), -0.62, 0), attRate: 0.7, throttle: 1, pitch: 0, roll: 0, yaw: 0, up: 0 };
      }
      if (phase === 'transfer') {
        // stage 1: a point 2 km out in front of the bay mouth (the path to it
        // swings wide of the hull); stage 2: 160 m out, slow
        const l = space.toLocal(S.pos);
        const inFront = l.z < -300 && Math.abs(l.x) < 400 && Math.abs(l.y) < 300;
        if (!ap.staged && inFront) ap.staged = true;
        ap.label = ap.staged ? 'AUTO-DOCK · APPROACH' : 'AUTO-DOCK · INTERCEPT';
        let target = ap.staged ? space.mouthWorld(160) : space.mouthWorld(2000);
        if (!ap.staged && S.pos.distanceTo(target) < 400) ap.staged = true;
        // keep well clear of the hull while swinging round
        const away = l.clone(); if (!ap.staged && away.length() < 900) target = space.carrier.position.clone().add(away.setLength(1200)).setZ(Math.min(space.carrier.position.z + away.z, space.carrier.position.z - 600));
        const p = ap.staged ? thrustTo(target, 120, 3) : thrustTo(target, SPACE_VMAX, 14);
        if (ap.staged && S.pos.distanceTo(space.mouthWorld(160)) < 60 && S.vel.length() < 12) { phase = 'final'; wp = 0; message('AUTO-DOCK', 'Final approach on RCS'); }
        return p;
      }
      ap.label = 'AUTO-DOCK · FINAL';
      S.tgt.gear = 1;
      const wps = [space.mouthWorld(30), space.mouthWorld(-12), space.dockWorld()];
      const tgt = wps[Math.min(wp, 2)];
      const r = tgt.clone().sub(S.pos); const d = r.length();
      if (d < 3 && wp < 2) wp++;
      const vmax = wp < 2 ? 9 : 3;
      const vdes = r.normalize().multiplyScalar(Math.min(Math.sqrt(2 * 1.5 * d), vmax));
      return { attitude: levelQuat(0), attRate: 1.4, throttle: 0, rcsWorld: vdes.sub(S.vel).multiplyScalar(1.5), pitch: 0, roll: 0, yaw: 0, up: 0 };
    },
  };
  message('AUTO-DOCK ENGAGED', 'Target: ASTRAEA hangar bay');
}

function readYawOnGround(pilot) { return S.vel.length() > 1 ? pilot.yaw * 0.3 : 0; }

function touchdown(depth) {
  const vs = S.vel.y;
  const horiz = Math.hypot(S.vel.x, S.vel.z);
  const tilt = THREE.MathUtils.radToDeg(Math.acos(clamp(_u.y, -1, 1)));
  const padDist = world.nearestPad(S.pos.x, S.pos.z);
  const gear = S.sys.gear > 0.95;
  if (gear && vs > -4 && tilt < 12 && horiz < 5) {
    const score = vs > -1 && horiz < 1 && padDist < 3 ? 'BUTTER' : vs > -2.2 && padDist < 8 ? 'SMOOTH' : 'FIRM';
    S.rating = `${score} · ${(-vs).toFixed(1)} m/s · ${padDist < 14 ? `${padDist.toFixed(1)} m from pad centre` : 'off pad'}`;
    message('TOUCHDOWN', S.rating);
    audio.thud(Math.min(1, -vs / 4));
  } else if (!gear && vs > -3 && tilt < 15 && horiz < 10) {
    S.rating = 'BELLY LANDING — hull scraped';
    message('BELLY LANDING', 'Lower the gear (G) before touchdown');
    audio.thud(1);
  } else {
    S.mode = 'CRASHED'; S.crashed = true; S.vel.set(0, 0, 0);
    S.pos.y = Math.max(S.pos.y, GY + 1.2);
    message('CRASH', `Impact ${(-vs).toFixed(0)} m/s vertical, ${horiz.toFixed(0)} m/s horizontal, ${tilt.toFixed(0)}° tilt — choose a scenario`);
    const f = $('flash'); f.style.background = '#ff5a3a'; f.style.transition = 'none'; f.style.opacity = 0.6;
    requestAnimationFrame(() => { f.style.transition = 'opacity 1.5s'; f.style.opacity = 0; setTimeout(() => (f.style.background = '#fff'), 1600); });
    audio.boom(); ap = null; demo = null;
    return;
  }
  S.mode = 'LANDED';
  S.pos.y = GY + contactDepth();
  S.vel.set(0, 0, 0);
  S.q.copy(levelQuat(heading()));
  S.throttle = 0; S.lift = 0;
  if (ap && ap.kind === 'land') ap.done = true;
}

// ---------------------------------------------------------------- autopilot
// where auto-land goes: the current relic site while fetching a relic, else the home GS pad
function landTarget() {
  const relicLeg = M.on && M.relic < RELICS && ['goto', 'load', 'loading', 'undock', 'depart'].includes(M.phase);
  // near K8's summit (and not fetching a relic): land at the camp's landing spot
  const sp = world.summitSpot;
  if (!relicLeg && sp && Math.hypot(S.pos.x - sp.x, S.pos.z - sp.z) < 3000) return { x: sp.x, z: sp.z, y: sp.y, clear: 25, name: 'K8 SUMMIT', yaw: sp.yaw };
  const st = world.sites[relicLeg ? M.relic : 0] || world.sites[0];
  return { x: st.x, z: st.z, y: 0, clear: st.clearAlt || 0, name: st.name, yaw: 0 };
}
function startAutoland() {
  const LT = landTarget();
  if (S.mode === 'LANDED') { message('ALREADY LANDED'); return; }
  if (S.mode === 'CRASHED') return;
  if (S.docked) { message('AUTOLAND', 'Undock first (Y)'); return; }
  let phase = S.pos.y > 3300 ? (space.inBay(S.pos) ? 'exit' : 'deorbit') : 'decel';
  ap = {
    kind: 'land', label: 'AUTOLAND',
    update(dt) {
      const sys = S.sys;
      const spd = S.vel.length();
      const to = new THREE.Vector3(LT.x - S.pos.x, 0, LT.z - S.pos.z);
      const dist = to.length();
      const alt = S.pos.y - GY - contactDepth();
      if (phase === 'exit') {
        // back straight out of the hangar on RCS before lighting the main jets
        ap.label = 'AUTOLAND · LEAVING BAY';
        S.tgt.gear = 0; S.tgt.door = 0; S.tgt.ramp = 0;
        const out = space.mouthWorld(90);
        const r = out.clone().sub(S.pos); const d = r.length();
        const vdes = r.normalize().multiplyScalar(Math.min(Math.sqrt(2 * 1.5 * d), 10));
        if (d < 8) { phase = 'deorbit'; message('AUTOLAND', 'Clear of the carrier — de-orbit burn'); }
        return { attitude: levelQuat(heading()), attRate: 1, throttle: 0, rcsWorld: vdes.sub(S.vel).multiplyScalar(1.5), pitch: 0, roll: 0, yaw: 0, up: 0 };
      }
      if (phase === 'deorbit') {
        ap.label = 'AUTOLAND · DE-ORBIT';
        S.tgt.exhaust = 1; S.tgt.rearEngines = 0; S.tgt.wings = 0; S.tgt.gear = 0;
        const h = new THREE.Vector3(S.pos.x - LT.x, 0, S.pos.z - LT.z);
        const entry = (h.length() > 1 ? h.normalize() : new THREE.Vector3(0, 0, -1)).multiplyScalar(Math.min(9000, Math.max(dist, 3000))).add(new THREE.Vector3(LT.x, 0, LT.z)).setY(2600);
        if (S.pos.y < 3300) { phase = 'decel'; message('AUTOLAND', 'Atmospheric entry'); }
        return thrustTo(entry, 650, 10);
      }
      if (phase === 'decel') {
        // wings folded: fly a speed schedule toward the pad on the main engine,
        // using the side shields as air brakes when too fast
        ap.label = 'AUTOLAND · INBOUND';
        const vt = clamp(dist * 0.06, 150, 650);
        S.tgt.exhaust = 1;
        let throttle = 0;
        if (spd < vt) { throttle = clamp((vt - spd) / 60, 0, 1); S.tgt.shields = 0; }
        else if (spd > vt + 25) { S.tgt.shields = 1; ap.label = 'AUTOLAND · BRAKING'; }
        // hold height over the target, and over any mountain ahead
        const ahead = world.heightNear(S.pos.x + S.vel.x * 8, S.pos.z + S.vel.z * 8, 1200);
        const holdAlt = Math.max(clamp(dist * 0.08, 250, 1500) + LT.y, ahead + 150, world.heightNear(S.pos.x, S.pos.z, 400) + 120);
        const dir = to.clone().normalize();
        dir.y = clamp((holdAlt - S.pos.y) / 800 - S.vel.y / 250, -0.2, 0.25);
        if (dist < 3200 && spd < WING_OPEN_LIMIT - 10) toggle('wings', true);
        if (sys.wings > 0.55) { phase = 'approach'; toggle('gear', true); message('AUTOLAND', 'Ring wings open — gear down, hover approach'); }
        return { attitude: quatFrom(dir.normalize()), attRate: 0.9, throttle, pitch: 0, roll: 0, yaw: 0, up: 0 };
      }
      // hover approach: main engine + stabiliser jets steer onto a braking
      // profile toward the pad, then a vertical descent
      ap.label = dist > 25 ? 'AUTOLAND · APPROACH' : alt > 8 ? 'AUTOLAND · DESCENT' : 'AUTOLAND · FLARE';
      S.tgt.shields = 0;
      S.tgt.exhaust = dist > 120 ? 1 : 0;
      if (dist < 1500) toggle('gear', true);
      const cruise = Math.min(Math.sqrt(2 * 2.2 * Math.max(dist - 2, 0)), 120);
      const vWant = to.clone().normalize().multiplyScalar(dist > 0.3 ? cruise : 0);
      const hv = new THREE.Vector3(S.vel.x, 0, S.vel.z);
      const hs = hv.length();
      const kd = 5e-5 * (1 + 3 * sys.wings + 0.6 * sys.gear + 0.5 * sys.rearEngines) * hs + 0.05;
      const accW = vWant.sub(hv).multiplyScalar(0.7).addScaledVector(hv, kd);
      // face the direction of travel far out, pad heading (north, +Z) when close
      const yawWant = dist > 60 ? Math.atan2(to.x, to.z) : (LT.yaw || 0);
      let dy = yawWant - heading(); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      axes();
      const hf = new THREE.Vector3(_f.x, 0, _f.z).normalize();
      const hr = new THREE.Vector3(-hf.z, 0, hf.x);
      const along = accW.dot(hf);
      if (sys.wings > 0.9) S.tgt.rearEngines = dist < 220 ? 1 : 0;
      const throttle = mainJetsReady() > 0.9 && along > RCS ? clamp((along - RCS * 0.5) / MAIN_THRUST, 0, 0.8) : 0;
      const rcs = accW.addScaledVector(hf, -throttle * MAIN_THRUST).clampLength(0, RCS);
      const fwd = rcs.dot(hf) / RCS, lat = rcs.dot(hr) / RCS;
      // stay above the site's pillars until right over the pad, then come straight down.
      // Heights are measured from the target's level (a summit sits ~1 km up) and
      // kept clear of any mountain nearby.
      const cruiseAlt = Math.max(dist > 400 ? clamp(dist * 0.06, 60, 300) : dist > 40 ? 40 : 0, dist < 700 && dist > 25 ? LT.clear : 0);
      const altT = S.pos.y - Math.max(GY, LT.y) - contactDepth();
      const terrain = world.heightNear(S.pos.x + S.vel.x * 5, S.pos.z + S.vel.z * 5, 150);
      const floorAlt = dist > 25 ? Math.max(0, terrain + 60 - Math.max(GY, LT.y)) : 0;
      let vs;
      if (dist > 25) vs = clamp((Math.max(cruiseAlt, floorAlt) + 25 - altT) * 0.25, -20, LT.clear || floorAlt ? 18 : 10);
      else vs = -clamp(alt * 0.3, 0.7, 9);
      return { fwd, lat, fwdTilt: fwd * 0.12, latTilt: lat * 0.12, vs, yaw: clamp(dy * 2, -1, 1), throttle, pitch: 0, roll: 0, up: 0 };
    },
  };
  message('AUTOLAND ENGAGED', `Target: ${LT.name}`);
}

function startTakeoff() {
  if (S.mode === 'CRASHED') return;
  let phase = S.mode === 'LANDED' ? 'prep' : 'climb';
  let timer = 0;
  ap = {
    kind: 'takeoff', label: 'AUTO-TAKEOFF',
    update(dt) {
      const sys = S.sys; timer += dt;
      const alt = S.pos.y - GY - contactDepth();
      const spd = S.vel.length();
      if (phase === 'prep') {
        ap.label = 'TAKEOFF · CONFIG';
        if (trip) { if (OUTING[trip.kind]) recallK7(); return { vs: -2, fwd: 0, lat: 0, yaw: 0, throttle: 0, pitch: 0, roll: 0, up: 0 }; }
        S.tgt.ramp = 0; if (sys.ramp < 0.02) { S.tgt.door = 0; S.tgt.glass = 0; }
        S.tgt.shields = 0; toggle('wings', true); toggle('rearEngines', true); S.tgt.gear = 1;
        if (sys.wings > 0.98 && sys.rearEngines > 0.98 && sys.ramp < 0.01 && sys.door < 0.3) { phase = 'lift'; message('AUTO-TAKEOFF', 'Vertical climb'); }
        return { vs: -2, fwd: 0, lat: 0, yaw: 0, throttle: 0, pitch: 0, roll: 0, up: 0 };
      }
      if (phase === 'lift') {
        ap.label = 'TAKEOFF · VERTICAL';
        if (alt > 18) S.tgt.gear = 0;
        if (alt > 55) { phase = 'accel'; S.tgt.exhaust = 1; message('TRANSITION', 'Main engine lit — accelerating'); }
        return { vs: 6, fwd: 0, lat: 0, yaw: 0, throttle: 0, pitch: 0, roll: 0, up: 0 };
      }
      if (phase === 'accel') {
        ap.label = 'TAKEOFF · TRANSITION';
        S.tgt.rearEngines = 0;
        const thr = mainJetsReady() > 0.9 ? 0.75 : 0;
        if (spd > 165) { S.tgt.wings = 0; S.tgt.rearEngines = 0; phase = 'climb'; message('WINGS FOLDED', 'Climbing out'); }
        return { vs: 2, fwd: 0, lat: 0, fwdTilt: 0.06, yaw: 0, throttle: thr, pitch: 0, roll: 0, up: 0 };
      }
      // climb out at 12° until 2 km
      ap.label = 'TAKEOFF · CLIMB';
      S.tgt.exhaust = 1; S.tgt.gear = 0;
      const yaw = heading();
      if (S.pos.y > 2000) { ap = null; S.throttle = 0.6; message('AUTO-TAKEOFF COMPLETE', 'You have control — Y flies to ASTRAEA, L lands'); }
      return { attitude: levelQuat(yaw, -0.21, 0), attRate: 0.6, throttle: 1, pitch: 0, roll: 0, yaw: 0, up: 0 };
    },
  };
  if (phase === 'prep') message('AUTO-TAKEOFF ENGAGED');
}

// full demo: approach → land → open everything → close → take off
function startDemo() {
  // the demo is a free-flight showcase: stand down any relic mission so the ramp
  // doesn't send K-7 on a trip (which would hold the ramp open)
  M.on = false; ap = null; robotHome();
  M.relic = 0; world.setTargetSite(-1, 0); resetSample();
  $('mission').classList.add('hidden');
  scenario('approach');
  startAutoland();
  const steps = [
    { until: () => S.mode === 'LANDED', msg: null },
    { wait: 2, run: () => message('DEMO', 'Ground systems'), cam: 'tower' },
    { wait: 1.5, run: () => { S.tgt.wings = 0; S.tgt.rearEngines = 0; } },
    { wait: 3, run: () => toggle('shields', true) },
    { wait: 3, run: () => toggle('glass', true), cam: 'orbit' },
    { wait: 3, run: () => toggle('door', true) },
    { wait: 3, run: () => toggle('ramp', true) },
    { wait: 6, run: () => toggle('screens', false) },
    { wait: 2, run: () => toggle('screens', true) },
    { wait: 3, run: () => toggle('exhaust', true) },
    { wait: 3, run: () => message('DEMO', 'Closing up') },
    { until: () => toggle('ramp', false) },
    { until: () => S.sys.ramp < 0.01, run: () => { toggle('door', false); toggle('glass', false); toggle('shields', false); toggle('exhaust', false); } },
    { wait: 3, run: () => { startTakeoff(); }, cam: 'chase' },
    { until: () => !ap, run: () => { message('DEMO COMPLETE', 'You have control'); demo = null; } },
  ];
  let i = 0, t = 0;
  demo = {
    update(dt) {
      const s = steps[i]; if (!s) { demo = null; return; }
      t += dt;
      const ready = s.until ? s.until() : t >= s.wait;
      if (ready) { s.run && s.run(); if (s.cam) setCamera(s.cam); i++; t = 0; }
    },
  };
  setCamera('chase');
}

// ---------------------------------------------------------------- cameras
const CAMS = ['chase', 'orbit', 'drone', 'cabin', 'cockpit', 'tower'];
let camMode = 'chase', controls = null;
const camState = { smoothQ: new THREE.Quaternion(), lastPos: new THREE.Vector3(), shake: 0 };
controls = new OrbitControls(camera, canvas);
controls.enabled = false; controls.enableDamping = true; controls.minDistance = 2.5; controls.maxDistance = 200;

// ---- drone: slow, multi-level cinematic shots around the ship (title screen, pause menu and the DRONE camera)
// Each shot gives camera position p and look point l as [side, up, forward] in the ship's yaw frame, for u = 0..1.
const DRONE_SHOTS = [
  { d: 9, f: (u) => { const a = lerp(-2.5, -1.7, u); return { p: [Math.sin(a) * 15, 1.4, Math.cos(a) * 15], l: [0, 1.8, 0], fov: 42 }; } },          // low ground-level dolly
  { d: 9, f: (u) => { const a = lerp(-1.0, 0.35, u); return { p: [Math.sin(a) * 26, 7, Math.cos(a) * 26], l: [0, 1, 0], fov: 45 }; } },              // mid-level orbit
  { d: 10, f: (u) => { const e = smoothstep(0, 1, u), a = 1.1 + 0.5 * u, r = lerp(22, 50, e); return { p: [Math.sin(a) * r, lerp(5, 46, e), Math.cos(a) * r], l: [0, 0, 0], fov: 48 }; } },   // crane rise
  { d: 9, f: (u) => { const a = 2.2 + 0.9 * u; return { p: [Math.sin(a) * 10, 62, Math.cos(a) * 10], l: [0, 0, 0], fov: 40 }; } },                   // high overhead
  { d: 8, f: (u) => ({ p: [8, lerp(14, 8, u), lerp(42, -36, u)], l: [0, 1, lerp(6, -4, u)], fov: 50 }) },                                              // flyover, nose to tail
  { d: 9, f: (u) => { const a = lerp(0.6, -0.35, u), r = lerp(12, 7.5, u); return { p: [Math.sin(a) * r, 3.2, Math.cos(a) * r], l: [0, 1.2, 1.5], fov: 38 }; } },   // push-in on the nose
];
const drone = { t: 0 };
const _dF = new THREE.Vector3(), _dR = new THREE.Vector3(), _dP = new THREE.Vector3(), _dL = new THREE.Vector3();
function droneFrame(v, out) { return out.copy(S.pos).addScaledVector(_dR, v[0]).addScaledVector(UP, v[1]).addScaledVector(_dF, v[2]); }
function updateDrone(dt) {
  drone.t += dt;
  const total = DRONE_SHOTS.reduce((a, sh) => a + sh.d, 0);
  let tt = drone.t % total, i = 0;
  while (tt > DRONE_SHOTS[i].d) { tt -= DRONE_SHOTS[i].d; i++; }
  const sh = DRONE_SHOTS[i], nx = DRONE_SHOTS[(i + 1) % DRONE_SHOTS.length];
  _dF.set(0, 0, 1).applyQuaternion(S.q).setY(0);
  if (_dF.lengthSq() < 1e-4) _dF.set(0, 0, 1);
  _dF.normalize(); _dR.crossVectors(UP, _dF).negate();       // pilot-right (−X) is the ship's right
  const a = sh.f(tt / sh.d);
  const BL = 2.6, w = smoothstep(sh.d - BL, sh.d, tt);       // glide into the next shot instead of cutting
  const b = w > 0 ? nx.f(0) : a;
  droneFrame(a.p, _dP).lerp(droneFrame(b.p, _dL), w);
  const pos = _dP.clone();
  droneFrame(a.l, _dL); const look = _dL.clone().lerp(droneFrame(b.l, new THREE.Vector3()), w);
  if (S.space < 0.5) pos.y = Math.max(pos.y, 0.8);
  camera.position.copy(pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(look);
  camera.fov = lerp(a.fov, b.fov, w);
}
// ---- smooth glide whenever the camera view changes (start pose kept relative to the ship, so it follows it)
const camBlend = { t: 1, off: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 50 };
const camTrue = { ok: false, p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 50 };
let camEff = 'chase';
function startCamBlend() {
  camBlend.t = 0;
  camBlend.off.copy(camera.position).sub(S.pos);
  camBlend.q.copy(camera.quaternion);
  camBlend.fov = camera.fov;
}
const menuOpen = () => !$('menu').classList.contains('hidden');

function setCamera(m) {
  if (m !== camMode) startCamBlend();
  camMode = m;
  camTrue.ok = false;            // the new mode frames itself this frame
  controls.enabled = m === 'orbit';
  if (m === 'orbit') {
    controls.target.copy(S.pos);
    axes();
    camera.position.copy(S.pos).addScaledVector(_f, 18).addScaledVector(_r, 14).add(new THREE.Vector3(0, 5, 0));
  }
  camera.near = m === 'cockpit' || m === 'cabin' ? 0.02 : 0.1; camera.updateProjectionMatrix();
  $('camname').textContent = { chase: 'CHASE CAM', drone: 'DRONE CAM · cinematic', orbit: 'ORBIT CAM · drag to look', cabin: 'CABIN · K-7 AT THE CONSOLE', cockpit: "COCKPIT · drag to look around · wheel zoom · double-click recentre", tower: 'PAD TOWER CAM' }[m];
  if (m === 'cockpit') { cockLook.yaw = 0; cockLook.pitch = 0; cockLook.fov = 75; message('COCKPIT VIEW', 'Drag the mouse to look around · wheel to zoom · double-click to look ahead'); }
  canvas.style.cursor = m === 'cockpit' ? 'grab' : '';
}
// cockpit mouse-look: drag to turn K-7's head (the camera), wheel to zoom, double-click to recentre
const cockLook = { yaw: 0, pitch: 0, fov: 75, drag: null };
canvas.addEventListener('pointerdown', (e) => {
  if (camMode !== 'cockpit' || menuOpen()) return;
  cockLook.drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (!cockLook.drag || camMode !== 'cockpit') return;
  const k = 0.0045 * cockLook.fov / 75;
  cockLook.yaw = clamp(cockLook.yaw - (e.clientX - cockLook.drag.x) * k, -2.6, 2.6);
  cockLook.pitch = clamp(cockLook.pitch - (e.clientY - cockLook.drag.y) * k, -1.2, 1.25);
  cockLook.drag.x = e.clientX; cockLook.drag.y = e.clientY;
});
const endLook = () => { if (cockLook.drag) { cockLook.drag = null; if (camMode === 'cockpit') canvas.style.cursor = 'grab'; } };
canvas.addEventListener('pointerup', endLook); canvas.addEventListener('pointercancel', endLook);
canvas.addEventListener('dblclick', () => { if (camMode === 'cockpit') { cockLook.yaw = 0; cockLook.pitch = 0; cockLook.fov = 75; } });
canvas.addEventListener('wheel', (e) => { if (camMode !== 'cockpit') return; e.preventDefault(); cockLook.fov = clamp(cockLook.fov * Math.exp(e.deltaY * 0.001), 25, 95); }, { passive: false });
function cycleCamera() {
  let i = CAMS.indexOf(camMode);
  do { i = (i + 1) % CAMS.length; } while (CAMS[i] === 'tower' && S.pos.distanceTo(new THREE.Vector3()) > 6000);
  setCamera(CAMS[i]);
}
setCamera('chase');

function updateCamera(dt) {
  axes();
  if (camTrue.ok) { camera.position.copy(camTrue.p); camera.quaternion.copy(camTrue.q); camera.fov = camTrue.fov; }
  const eff = menuOpen() ? 'drone' : camMode;
  if (eff !== camEff) { if (camTrue.ok) startCamBlend(); camEff = eff; }
  if (S.pos.distanceTo(camState.lastPos) > 200) camBlend.t = 1;   // teleported: no glide
  const spd = S.vel.length();
  camState.shake = lerp(camState.shake, clamp((spd > 280 && spd < 400 ? 0.25 : 0) + S.throttle * 0.05 + S.lift * (S.pos.y < 20 ? 0.06 : 0), 0, 0.4), 0.1);
  const shake = new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), 0).multiplyScalar(camState.shake * 0.15);
  if (eff === 'drone') {
    updateDrone(dt);
    camState.smoothQ.copy(S.q);
  } else if (camMode === 'chase') {
    camState.smoothQ.slerp(S.q, 1 - Math.exp(-3 * dt));
    const off = new THREE.Vector3(0, 5.5, -20 - clamp(spd / 40, 0, 8)).applyQuaternion(camState.smoothQ);
    camera.position.copy(S.pos).add(off).add(shake);
    { const cg = world.groundAt(camera.position.x, camera.position.z) + 1; if (camera.position.y < cg) camera.position.y = cg; }
    const look = new THREE.Vector3(0, 1.5, 12).applyQuaternion(camState.smoothQ).add(S.pos);
    camera.up.set(0, 1, 0).applyQuaternion(camState.smoothQ).lerp(UP, 0.5).normalize();
    camera.lookAt(look);
    camera.fov = lerp(camera.fov, 55 + clamp(spd / 30, 0, 18), 0.05);
  } else if (camMode === 'orbit') {
    const delta = S.pos.clone().sub(camState.lastPos);
    if (delta.length() > 200) setCamera('orbit');   // teleported: re-frame
    else { camera.position.add(delta); controls.target.add(delta); }
    camera.up.set(0, 1, 0);
    controls.update();
    { const cg = world.groundAt(camera.position.x, camera.position.z) + 0.8; if (camera.position.y < cg) camera.position.y = cg; }
    camera.fov = lerp(camera.fov, 50, 0.1);
  } else if (camMode === 'cabin') {
    const eye = CABIN_EYE.clone().applyQuaternion(S.q).add(S.pos);
    camera.position.copy(eye).add(shake.multiplyScalar(0.1));
    camera.up.copy(_u);
    camera.lookAt(SEAT.clone().add(new THREE.Vector3(0, 0.42, 1.1)).applyQuaternion(S.q).add(S.pos));
    camera.fov = lerp(camera.fov, 62, 0.1);
  } else if (camMode === 'cockpit') {
    const eye = COCKPIT_EYE.clone().applyQuaternion(S.q).add(S.pos);
    camera.position.copy(eye).add(shake.multiplyScalar(0.3));
    camera.up.copy(_u);
    // look direction from the mouse: yaw/pitch relative to the ship's nose
    const dir = new THREE.Vector3(0, -0.03, 1).applyEuler(new THREE.Euler(-cockLook.pitch, cockLook.yaw, 0, 'YXZ')).applyQuaternion(S.q);
    camera.lookAt(eye.clone().addScaledVector(dir, 10));
    camera.fov = lerp(camera.fov, cockLook.fov, 0.15);
  } else {
    camera.position.set(34, 9, -38);
    camera.up.set(0, 1, 0);
    camera.lookAt(S.pos);
    const d = camera.position.distanceTo(S.pos);
    camera.fov = lerp(camera.fov, clamp(2 * THREE.MathUtils.radToDeg(Math.atan(14 / d)), 0.8, 60), 0.1);
  }
  camera.updateProjectionMatrix();
  camState.lastPos.copy(S.pos);
  // menu on the left (wide screens): slide the picture right so the ship is framed beside it
  const shiftWant = menuOpen() && innerWidth >= 900 ? 0.2 : 0;
  camState.viewShift = lerp(camState.viewShift || 0, shiftWant, 1 - Math.exp(-4 * Math.min(dt, 0.1)));
  if (camState.viewShift > 0.002) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * camState.viewShift, 0, innerWidth, innerHeight);
  else if (camera.view && camera.view.enabled) camera.clearViewOffset();
  camTrue.ok = true; camTrue.p.copy(camera.position); camTrue.q.copy(camera.quaternion); camTrue.fov = camera.fov;
  if (camBlend.t < 1) {
    camBlend.t = Math.min(1, camBlend.t + dt / 1.1);
    const w = smoothstep(0, 1, camBlend.t);
    camera.position.copy(S.pos).add(camBlend.off).lerp(camTrue.p, w);
    camera.quaternion.slerpQuaternions(camBlend.q, camTrue.q, w);
    camera.fov = lerp(camBlend.fov, camTrue.fov, w);
    camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------- shooting-star tail that follows the flight path
// The tail's centre line runs back along where the engine has actually been, so it curves through turns
// (at low speed it simply points out of the engine). The tube is rebuilt on the CPU each frame.
const trailHist = [];
const TR_SEG = 60, TR_RAD = 28;
const _tc = Array.from({ length: TR_SEG + 1 }, () => new THREE.Vector3());
const _tq = new THREE.Vector3(), _tT = new THREE.Vector3(), _tN = new THREE.Vector3(), _tB = new THREE.Vector3(), _tLast = new THREE.Vector3();
function bendTrail(mesh, head, dir, L, R, dt, power) {
  // exhaust puffs: each leaves the nozzle along the engine axis at the moment it is emitted and keeps
  // drifting, so turning the ship swings the tail like a hose; in air they slow down and the tail
  // stretches out along the flight path (a shooting star)
  if (trailHist.length && trailHist[0].p.distanceTo(head) > 800) trailHist.length = 0;
  if (dt > 0) {
    const drag = Math.exp(-2.2 * (1 - S.space) * dt);
    for (const q of trailHist) { q.v.multiplyScalar(drag); q.p.addScaledVector(q.v, dt); q.age += dt; }
    const ve = 60 + 90 * power;
    trailHist.unshift({ p: head.clone(), v: S.vel.clone().addScaledVector(dir, ve), age: 0 });
    while (trailHist.length > 2 && (trailHist.length > 500 || trailHist[trailHist.length - 1].age > 3)) trailHist.pop();
  }
  if (trailHist.length > 1) _tLast.subVectors(trailHist[trailHist.length - 1].p, trailHist[trailHist.length - 2].p).normalize(); else _tLast.copy(dir);
  if (_tLast.lengthSq() < 0.5) _tLast.copy(dir);
  // centre points: walk back along the exhaust chain (newest first) by arc length
  let hi = 0, acc = 0, prev = head;
  for (let j = 0; j <= TR_SEG; j++) {
    const sArc = 0.6 + (j / TR_SEG) * L;
    const c = _tc[j];
    while (hi < trailHist.length) {
      const d = prev.distanceTo(trailHist[hi].p);
      if (acc + d >= sArc && d > 1e-6) break;
      acc += d; prev = trailHist[hi].p; hi++;
    }
    if (hi < trailHist.length) { const d = prev.distanceTo(trailHist[hi].p); c.copy(prev).lerp(trailHist[hi].p, d > 1e-6 ? (sArc - acc) / d : 0); }
    else c.copy(prev).addScaledVector(_tLast, sArc - acc);
  }
  // sweep the tapered tube along the centre line (parallel-transport frames, no twisting)
  mesh.position.copy(_tc[0]); mesh.quaternion.identity(); mesh.scale.set(1, 1, 1);
  const pos = mesh.geometry.attributes.position, nor = mesh.geometry.attributes.normal;
  _tN.set(0, 1, 0); if (Math.abs(dir.y) > 0.9) _tN.set(1, 0, 0);
  for (let j = 0; j <= TR_SEG; j++) {
    const a = _tc[Math.max(j - 1, 0)], b = _tc[Math.min(j + 1, TR_SEG)];
    _tT.subVectors(a, b); if (_tT.lengthSq() < 1e-10) _tT.copy(dir).negate(); _tT.normalize();
    _tN.addScaledVector(_tT, -_tN.dot(_tT)); if (_tN.lengthSq() < 1e-8) _tN.set(1, 0, 0).addScaledVector(_tT, -_tT.x); _tN.normalize();
    _tB.crossVectors(_tT, _tN);
    const t = j / TR_SEG;
    const k = R * Math.pow(1 - t, 1.35) * (0.35 + 0.65 * Math.min(1, t * 6));    // slim at the nozzles, fine tail
    const row = TR_SEG - j;                                                         // geometry row 0 is the tail end
    for (let c = 0; c <= TR_RAD; c++) {
      const th = (c / TR_RAD) * Math.PI * 2, sn = Math.sin(th), cs = Math.cos(th);
      const nx = _tN.x * sn + _tB.x * cs, ny = _tN.y * sn + _tB.y * cs, nz = _tN.z * sn + _tB.z * cs;
      const i = row * (TR_RAD + 1) + c;
      pos.setXYZ(i, _tc[j].x - _tc[0].x + nx * k, _tc[j].y - _tc[0].y + ny * k, _tc[j].z - _tc[0].z + nz * k);
      nor.setXYZ(i, nx, ny, nz);
    }
  }
  pos.needsUpdate = true; nor.needsUpdate = true;
}

// ---------------------------------------------------------------- visuals per frame
function updateVisuals(dt, t) {
  updateLooks(dt, t);
  ship.position.copy(S.pos);
  ship.quaternion.copy(S.q);
  const sys = S.sys;
  if (!mixer) return;

  for (const s of SYSTEMS) setPose(s.key, (s.key === 'screens' ? 1 - sys[s.key] : sys[s.key]) * 0.5);
  // wing tilt vectoring + yaw vanes respond to the pilot
  const hoverish = sys.wings;
  setPose('wingPitchFront', clamp((S.ctrl.pitch * 0.6 + S.ctrl.fwd * 0.4) * hoverish, -1, 1));
  setPose('wingPitchRear', clamp((S.ctrl.pitch * 0.6 + S.ctrl.fwd * 0.4) * sys.rearEngines, -1, 1));
  // folded wings stay put; the tilt fades in only as the rings finish deploying
  const ringsOut = clamp((sys.wings - 0.85) / 0.15, 0, 1);
  setPose('turn', clamp(S.ctrl.turn * 0.5 * ringsOut, -0.5, 0.5));
  setPose('consoleSlide', 0);
  mixer.update(0);
  for (const [b, p, q, sc] of pinned) { b.position.copy(p); b.quaternion.copy(q); b.scale.copy(sc); }

  // stabiliser jets (order: top L f/r, top R f/r, bottom L f/r, bottom R f/r — matches meta.stabilisers)
  const p = S.ctrl.pitch + S.ctrl.fwd * 0.5, r = S.ctrl.roll + S.ctrl.lat * 0.5;
  const pos = (v) => Math.max(0, v);
  const idle = S.mode === 'HOVER' ? 0.12 : 0;
  const tv = S.mode === 'SPACE' ? S.rcsLocal.y : 0;
  const rt = S.mode === 'SPACE' ? S.retro : 0;
  const jitter = (i) => (S.mode === 'HOVER' && Math.sin(t * 7 + i * 2.1) > 0.92 ? 0.5 : 0);
  const want = [
    pos(-r) + pos(p) + pos(-tv) + rt, pos(-r) + pos(-p) + pos(-tv),   // top L front/rear
    pos(r) + pos(p) + pos(-tv) + rt, pos(r) + pos(-p) + pos(-tv),     // top R front/rear
    pos(r) + pos(-p) + pos(tv) + rt, pos(r) + pos(p) + pos(tv),       // bottom L front/rear
    pos(-r) + pos(-p) + pos(tv) + rt, pos(-r) + pos(p) + pos(tv),     // bottom R front/rear
  ];
  const live = S.mode !== 'LANDED' && S.mode !== 'CRASHED' && S.mode !== 'DOCKED' && S.fuel > 0;
  for (let i = 0; i < 8; i++) {
    const w = live ? clamp((want[i] + idle + jitter(i)) * (0.25 + 0.75 * S.rcsPower), 0, 1) : 0;
    S.stab[i] = lerp(S.stab[i], w, 1 - Math.exp(-14 * dt));
    const b = stabBones[i]; if (b) b.scale.y = Math.max(0.05, S.stab[i] * (0.9 + 0.1 * Math.sin(t * 60 + i)));
  }
  // engine plumes
  const liftOn = S.mode === 'LANDED' || S.mode === 'CRASHED' || S.mode === 'DOCKED' ? 0 : S.lift * S.liftPower;
  const surge = 1 + 0.06 * Math.sin(t * 13) * Math.sin(t * 7.3);
  const pw = {
    wing: liftOn * clamp((sys.wings - 0.6) / 0.4, 0, 1) * surge,
    tail: liftOn * clamp((sys.rearEngines - 0.6) / 0.4, 0, 1) * surge,
    main: (S.fuel <= 0 || S.mode === 'DOCKED' ? 0 : mainJetsReady() > 0.97 && S.mode !== 'CRASHED' ? 0.1 + 0.9 * S.throttle : S.throttle * mainJetsReady()) * surge,
  };
  flames.power = flames.power || { wing: 0, tail: 0, main: 0 };
  for (const k of ['wing', 'tail', 'main']) {
    flames.power[k] = lerp(flames.power[k], clamp(pw[k], 0, 1), 1 - Math.exp(-10 * dt));
    for (const m of flames.mats[k]) { m.uniforms.uPower.value = flames.power[k]; m.uniforms.uTime.value = t; }
  }
  flames.rcs.forEach((pl, i) => {
    if (!pl) return;
    const v = S.stab[i];
    pl.group.visible = v > 0.04;
    for (const m of pl.mats) { m.uniforms.uPower.value = clamp(v * 1.3 * (0.3 + 0.7 * S.rcsPower), 0, 1); m.uniforms.uTime.value = t + i * 3.1; }
  });
  for (const gl of flames.glows) {
    const v = flames.power[gl.kind];
    const ws = gl.bone.getWorldScale(_v).x || 1;
    gl.sprite.scale.setScalar((gl.sprite.userData.size * (0.35 + 1.1 * v)) / ws);
    gl.sprite.material.opacity = clamp(Math.pow(v, 0.8) * 1.25, 0, 1) * (0.85 + 0.15 * Math.sin(t * 31 + ws));
    gl.sprite.visible = v > 0.01;
  }
  const lift = flames.power.wing + flames.power.tail;
  flames.liftLight.intensity = 190 * Math.pow(lift, 1.3) * (0.9 + 0.1 * Math.sin(t * 29));
  flames.mainLight.intensity = 45 * Math.pow(flames.power.main, 1.5);
  const tailHead = new THREE.Vector3(); let nj = 0;
  for (const j of flames.rearJets) {
    const v = flames.power.main;
    j.glow.scale.setScalar(j.glow.userData.size * (0.3 + 1.3 * v));
    j.glow.material.opacity = clamp(Math.pow(v, 0.8) * 1.3, 0, 1);
    j.glow.visible = v > 0.01;
    tailHead.add(j.holder.getWorldPosition(_v)); nj++;
  }
  // shooting-star tail: points back along the flight path once moving fast, else straight out of the engine
  if (flames.trail && nj) {
    tailHead.divideScalar(nj);
    const v = flames.power.main, spd = S.vel.length();
    const back = _f.clone().negate();
    const dir = spd > 1 ? back.lerp(S.vel.clone().normalize().negate(), smoothstep(30, 120, spd)).normalize() : back;
    const L = v * (45 + clamp(spd * 0.4, 0, 230));
    const R = 0.4 + 0.3 * v + L * 0.0025;
    const tr = flames.trail;
    tr.visible = v > 0.01;
    bendTrail(tr, tailHead, back, L, R, dt, v);
    tr.material.uniforms.uPower.value = clamp(v * 1.1, 0, 1);
    tr.material.uniforms.uTime.value = t;
    tr.material.uniforms.uLen.value = L;
    // bright head that stays visible as a point of light from far away
    const sh = flames.starHead;
    sh.position.copy(tailHead);
    const far = smoothstep(150, 600, camera.position.distanceTo(tailHead));   // only a point of light from afar
    sh.visible = v > 0.05 && far > 0.01;
    sh.scale.setScalar(0.018 + 0.03 * v * smoothstep(40, 300, spd));
    sh.material.opacity = clamp(v * 1.2, 0, 1) * far * (0.9 + 0.1 * Math.sin(t * 40));
  }

  // mach cone near the sound barrier
  const mach = S.vel.length() / SOUND;
  // the vapour teardrop builds up approaching Mach 1, is brightest at the boom
  // and thins out once well past it (no vapour above the atmosphere)
  const vap = (smoothstep(0.88, 0.99, mach) * (1 - smoothstep(1.04, 1.25, mach))) * (1 - S.space);
  const mu = machCone.material.uniforms;
  mu.strength.value = lerp(mu.strength.value, vap * 0.3, 1 - Math.exp(-6 * dt));
  mu.flash.value = Math.max(0, mu.flash.value - dt * 0.9);
  mu.time.value = t;
  machCone.scale.setScalar(1 + 0.12 * mu.flash.value);
  machCone.visible = mu.strength.value + mu.flash.value > 0.01;

  // sonic boom rings
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i]; b.t += dt;
    b.ring.scale.setScalar(4 + b.t * 220);
    b.ring.material.opacity = 0.6 * (1 - b.t / 2.5);
    if (b.t > 2.5) { scene.remove(b.ring); b.ring.geometry.dispose(); booms.splice(i, 1); }
  }

  // rotor-wash dust
  const alt = S.pos.y - GY - contactDepth();
  const wash = S.mode === 'HOVER' || (S.mode === 'LANDED' && S.lift > 0) ? clamp(S.lift * (1 - alt / 30), 0, 1) : 0;
  const d = dust.userData, arr = dust.geometry.attributes.position.array;
  const spawn = Math.floor(wash * 400 * dt);
  let spawned = 0;
  for (let i = 0; i < d.n; i++) {
    if (d.life[i] <= 0) {
      if (spawned < spawn) {
        spawned++;
        const a = Math.random() * Math.PI * 2, r0 = 2 + Math.random() * 3;
        arr[i * 3] = S.pos.x + Math.cos(a) * r0; arr[i * 3 + 1] = GY + 0.3; arr[i * 3 + 2] = S.pos.z + Math.sin(a) * r0;
        const sp = 12 + Math.random() * 14;
        d.vel[i * 3] = Math.cos(a) * sp; d.vel[i * 3 + 1] = 1 + Math.random() * 3; d.vel[i * 3 + 2] = Math.sin(a) * sp;
        d.life[i] = 1.2 + Math.random();
      } else { arr[i * 3 + 1] = -100; continue; }
    }
    d.life[i] -= dt;
    arr[i * 3] += d.vel[i * 3] * dt; arr[i * 3 + 1] += d.vel[i * 3 + 1] * dt; arr[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
    d.vel[i * 3] *= 0.97; d.vel[i * 3 + 2] *= 0.97;
  }
  dust.geometry.attributes.position.needsUpdate = true;
  dust.material.opacity = lerp(dust.material.opacity, wash > 0.02 ? 0.4 : 0, 0.05);

  // K-7 flies the ship from its console
  if (robot) {
    const ph = M.on ? PHASES[M.phase] : null;
    robot.update(dt, t, {
      pitch: S.ctrl.pitch, roll: S.ctrl.roll - S.ctrl.turn * 0.6, yaw: S.ctrl.yaw, throttle: S.throttle, sys: S.sys,
      alert: S.mode === 'CRASHED' || S.hull < 35 || S.fuel < 10 || !!$('warn').textContent.match(/SINK|GEAR UP|OVERSPEED/),
      look: -S.ctrl.turn * 0.8 + S.ctrl.yaw * 0.5 - S.ctrl.lat * 0.3, accel: S.throttle * mainJetsReady() - (S.vel.y < -6 ? 0.5 : 0),
      main: flames.power.main, lift: flames.power.wing, rcs: S.rcsPower, fuel: S.fuel / 100, hull: S.hull / 100,
      mode: S.mode, phase: ph ? ph.title : 'FREE FLIGHT', objective: ph ? ph.text : 'No mission — fly anywhere. Y flies to ASTRAEA, L lands at the pad.',
      ...consoleData(t), screensDown: S.sys.screens,
      walk: trip ? { stand: trip.stand, phase: trip.phase, move: trip.move, carry: trip.carry, reach: trip.reach, crouch: trip.crouch, air: trip.air,
        relax: trip.relax, beer: trip.beer, sip: trip.relax ? camp.sipK7 : 0, headYaw: trip.headYaw || 0, headPitch: trip.headPitch || 0 } : null,
    });
    robot.setHeadVisible(camEff !== 'cockpit');
  }
  updateSample(dt);
  if (trip && S.mode !== 'LANDED' && !S.docked && S.mode !== 'CRASHED') { robotHome(); message('K-7 ABOARD', 'K-7 scrambled back to its seat'); }
  updateTrip(dt);
  updateCamp(dt, t);
  updateCrew();
  if (displays) displays.update(dt, { ...consoleData(t), alert: S.mode === 'CRASHED' || S.hull < 35, main: flames.power.main, lift: flames.power.wing,
    rcs: S.rcsPower, fuel: S.fuel / 100, hull: S.hull / 100, mode: S.mode, sys: S.sys, space: S.space,
    phase: M.on ? PHASES[M.phase].title : 'FREE FLIGHT', objective: M.on ? PHASES[M.phase].text : 'No mission. Y flies to ASTRAEA, L lands at the pad.' },
  clamp((S.sys.screens - 0.85) / 0.15, 0, 1));
}

// data for K-7's console screens
function consoleData(t) {
  axes();
  _e.setFromQuaternion(S.q, 'YXZ');
  const spd = S.vel.length();
  const tg = missionTarget();
  let target = null;
  if (tg) {
    const d = S.pos.distanceTo(tg.pos);
    const close = -S.vel.dot(_v.copy(tg.pos).sub(S.pos).normalize());
    target = { label: tg.label, dist: d, close, space: !!tg.space, fast: !!tg.space && d < 2000 && close > Math.max(3, d / 12) };
  }
  const order = ['goto', 'load', 'launch', 'climb', 'intercept', 'dock', 'handover', 'undock', 'depart'];
  const k = M.on ? order.indexOf(M.phase === 'loading' ? 'load' : M.phase === 'transfer' ? 'handover' : M.phase === 'complete' ? 'zzz' : M.phase) : -2;
  const kk = M.phase === 'complete' ? order.length : k;
  return {
    t, bank: _e.z, pitchAng: -_e.x, speed: spd, mach: spd / SOUND, alt: Math.max(0, S.pos.y - GY - contactDepth()), vs: S.vel.y,
    hdg: heading(), hdgDeg: ((THREE.MathUtils.radToDeg(-heading()) % 360) + 360) % 360,
    pos: S.pos, carrier: CARRIER_POS, target, relic: M.on && M.relic > 0 && M.relic < RELICS ? { x: world.sites[M.relic].x, z: world.sites[M.relic].z, label: `R${M.relic + 1}` } : null,
    throttle: S.throttle, liftPower: S.liftPower, liftManual: S.liftManual, stationKeep: S.stationKeep, jetsReady: mainJetsReady() > 0.9,
    rcsOut: clamp(Math.max(...S.stab) * S.rcsPower, 0, 1),
    speedSet: clamp(S.speedSet, -S.speedCap, S.speedCap), speedHold: S.speedHold, retro: S.retro, inSpace: S.mode === 'SPACE',
    missionTime: M.on ? `${String(Math.floor(M.t / 60)).padStart(2, '0')}:${String(Math.floor(M.t % 60)).padStart(2, '0')}` : '',
    steps: M.on ? order.map((_, i) => (i < kk ? 2 : i === kk ? 1 : 0)) : [], progress: M.on && (M.phase === 'transfer' || M.phase === 'loading') ? M.progress : 0,
  };
}

// ---------------------------------------------------------------- HUD
let msgTimer = 0;
function message(title, sub = '') {
  const m = $('msg');
  m.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
  m.style.opacity = 1; msgTimer = 4;
}

const sysRows = {};
function buildSystemsPanel() {
  const box = $('sys');
  for (const s of SYSTEMS) {
    const row = document.createElement('div');
    row.className = 'sysrow';
    row.innerHTML = `<span class="nm">${s.name}<kbd>${s.kb}</kbd></span><span class="st"><div></div></span>`;
    row.addEventListener('click', () => { audio.resume(); toggle(s.key); });
    box.appendChild(row);
    sysRows[s.key] = row;
  }
}

function refreshButtons() {
  const on = { sas: S.sas, sound: audio.on, navlights: S.navLights, frontlights: S.frontLights, apland: ap && ap.kind === 'land', aptakeoff: ap && ap.kind === 'takeoff', demo: !!demo };
  document.querySelectorAll('[data-act]').forEach((b) => b.classList.toggle('on', !!on[b.dataset.act]));
}

let hudT = 0;
function updateHud(dt) {
  msgTimer -= dt;
  if (msgTimer < 0) $('msg').style.opacity = 0;
  hudT -= dt; if (hudT > 0) return; hudT = 0.1;
  const spd = S.vel.length();
  const alt = Math.max(0, S.pos.y - GY - contactDepth());
  $('h-speed').textContent = spd.toFixed(spd < 10 ? 1 : 0);
  $('h-mach').textContent = (spd / SOUND).toFixed(2);
  $('h-alt').textContent = alt < 100 ? alt.toFixed(1) : alt.toFixed(0);
  $('h-vs').textContent = (S.vel.y >= 0 ? '+' : '') + S.vel.y.toFixed(1);
  $('h-hdg').textContent = String(Math.round(((THREE.MathUtils.radToDeg(-heading()) % 360) + 360) % 360)).padStart(3, '0');
  const lt = landTarget();
  const pd = Math.hypot(S.pos.x - lt.x, S.pos.z - lt.z);
  $('h-pad').textContent = pd > 1000 ? (pd / 1000).toFixed(1) : pd.toFixed(0);
  $('h-padu').textContent = pd > 1000 ? 'km' : 'm';
  const mode = $('h-mode');
  mode.textContent = S.mode; mode.className = `tag ${S.mode === 'CRASHED' ? 'bad' : S.mode === 'LANDED' ? 'off' : ''}`;
  const apEl = $('h-ap');
  apEl.textContent = ap ? ap.label : 'OFF'; apEl.className = `tag ${ap ? 'warn' : 'off'}`;
  $('g-main').style.height = `${S.throttle * 100}%`;
  $('g-lift').style.height = `${(S.mode === 'LANDED' ? 0 : S.lift) * 100}%`;
  const cap = S.sys.wings > 0.5 ? 'hover' : 'aero';
  $('g-cap').style.height = `${clamp(cap === 'hover' ? (0.62 * S.sys.wings + 0.38 * S.sys.rearEngines) : (spd / 140) ** 2, 0, 1) * 100}%`;
  $('g-fuel').style.height = `${S.fuel}%`;
  $('g-hull').style.height = `${S.hull}%`;
  $('g-fuel').parentElement.classList.toggle('low', S.fuel < 15);
  $('g-hull').parentElement.classList.toggle('low', S.hull < 40);
  $('g-lift').style.height = `${(S.mode === 'LANDED' || S.mode === 'DOCKED' ? 0 : S.lift * S.liftPower) * 100}%`;
  // thruster panel follows the keyboard
  for (const [id, v] of [['p-main', S.throttle], ['p-lift', S.liftPower], ['p-rcs', S.rcsPower]]) {
    const el = $(id); if (document.activeElement !== el) el.value = Math.round(v * 100);
    $(`${id}-v`).textContent = `${Math.round(v * 100)}%`;
  }
  { const el = $('p-speed'); if (document.activeElement !== el) el.value = Math.round(S.speedSet); }
  $('p-speed-v').textContent = `${Math.round(S.mode === 'SPACE' ? clamp(S.speedSet, -S.speedCap, S.speedCap) : S.speedSet)}`;
  $('b-speedhold').innerHTML = `Speed hold: ${S.speedHold ? 'ON' : 'OFF'} <kbd>I</kbd>`;
  $('h-set').textContent = S.mode === 'SPACE' ? (S.speedHold ? `${clamp(S.speedSet, -S.speedCap, S.speedCap).toFixed(0)}` : 'MAN') : '—';
  $('b-liftmode').innerHTML = `Lift: ${S.liftManual ? 'MANUAL' : 'AUTO'} <kbd>J</kbd>`;
  $('b-dock').innerHTML = `${S.docked ? 'Undock' : 'Auto-dock'} <kbd>Y</kbd>`;
  // mission panel
  if (M.on) {
    const ph = PHASES[M.phase];
    $('m-phase').textContent = M.phase === 'complete' ? ph.title : `RELIC ${Math.min(M.relic + 1, RELICS)}/${RELICS} · ${ph.title}`;
    $('m-obj').textContent = ph.text;
    const t = M.t;
    $('m-time').textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    $('m-prog').style.width = `${M.progress * 100}%`;
    $('m-prog').parentElement.style.display = M.phase === 'transfer' || M.phase === 'loading' ? 'block' : 'none';
    const order = ['goto', 'load', 'launch', 'climb', 'intercept', 'dock', 'handover', 'undock', 'depart', 'complete'];
    const k = order.indexOf(M.phase === 'loading' ? 'load' : M.phase === 'transfer' ? 'handover' : M.phase);
    $('m-steps').innerHTML = order.slice(0, -1).map((o, i) => `<i class="${i < k ? 'done' : i === k ? 'cur' : ''}"></i>`).join('');
  }
  for (const s of SYSTEMS) {
    const row = sysRows[s.key]; if (!row) continue;
    row.querySelector('.st div').style.width = `${S.sys[s.key] * 100}%`;
    row.classList.toggle('locked', !!canOperate(s.key, S.tgt[s.key] < 0.5));
  }

  // warnings
  const w = [];
  if (S.mode !== 'LANDED' && S.mode !== 'CRASHED') {
    if (alt < 60 && S.vel.y < -4 && S.sys.gear < 0.9) w.push('GEAR UP — press G');
    if (alt < 80 && S.vel.y < -12) w.push('SINK RATE');
    if (S.mode === 'FLIGHT' && spd < 90 && S.sys.wings < 0.5) w.push('LOW SPEED — open ring wings (F) to hover');
    if (S.sys.ramp > 0.1) w.push('RAMP OPEN IN FLIGHT');
    if (S.sys.wings > 0.5 && spd > 200) w.push('WING OVERSPEED');
    if ((keys.has('ShiftLeft') || keys.has('ShiftRight') || (keys.has('ArrowUp') && S.sys.wings < 0.5 && S.sys.rearEngines < 0.5)) && mainJetsReady() < 0.9) w.push(S.sys.exhaust < 0.9 ? 'MAIN JETS: open exhaust covers (T)' : 'MAIN JETS STOWED: fold rear engines (R)');
    if (S.fuel < 15) w.push(S.fuel <= 0 ? 'NO FUEL' : 'LOW FUEL');
    if (S.hull < 40) w.push('HULL DAMAGE');
    if (S.mode === 'SPACE' && S.sys.wings > 0.5) w.push('RING WINGS GIVE NO LIFT IN VACUUM');
    if (S.mode === 'SPACE' && S.autoSlow) w.push(`AUTO-SLOW NEAR ASTRAEA · LIMIT ${S.speedCap.toFixed(0)} m/s`);
    if (S.mode === 'SPACE' && S.retro > 0.05) w.push('RETRO BRAKING');
    if (S.pos.length() > OPS_RADIUS) w.push('LEAVING OPERATIONS AREA — turn back');
    const dc = S.pos.distanceTo(space.carrier.position);
    if (S.mode === 'SPACE' && dc < 2500) {
      const close = -S.vel.dot(_v.copy(space.carrier.position).sub(S.pos).normalize());
      if (close > Math.max(15, dc / 10)) w.push('CLOSING TOO FAST — BRAKE');
    }
  }
  if (S.mode === 'DOCKED') w.push('DOCKED · O door · Y undock');
  if (S.mode === 'LANDED' && S.rating) w.push(S.rating);
  if (paused) w.length = 0;
  $('warn').textContent = w.join('  ·  ');
  refreshButtons();
  drawRadar();
}

let radarRange = 5000;
function drawRadar() {
  const c = $('radar'), g = c.getContext('2d');
  const W = c.width, R = W / 2 - 6;
  g.clearRect(0, 0, W, W);
  g.save(); g.translate(W / 2, W / 2);
  g.strokeStyle = 'rgba(56,230,255,.25)'; g.lineWidth = 1;
  for (const k of [1, 0.66, 0.33]) { g.beginPath(); g.arc(0, 0, R * k, 0, Math.PI * 2); g.stroke(); }
  g.beginPath(); g.moveTo(-R, 0); g.lineTo(R, 0); g.moveTo(0, -R); g.lineTo(0, R); g.stroke();
  const tg = missionTarget();
  const focus = tg ? tg.pos : new THREE.Vector3();
  const pd = Math.hypot(focus.x - S.pos.x, focus.z - S.pos.z);
  // zoom smoothly between scales so the blips glide instead of jumping when the scale changes
  const want = [200, 1000, 5000, 20000, 60000].find((r) => r > pd * 1.1) || 60000;
  radarRange = Math.exp(Math.log(radarRange) + (Math.log(want) - Math.log(radarRange)) * 0.08);
  const range = radarRange;
  // world → radar, heading-up
  const h = heading();
  const cx = Math.cos(h), sx = Math.sin(h);
  g.font = '10px ui-monospace, monospace';
  const blip = (wx, wz, col, label) => {
    const dx = wx - S.pos.x, dz = wz - S.pos.z;
    const fwd = dx * sx + dz * cx, right = -(dx * cx - dz * sx);
    const px = (right / range) * R, py = -(fwd / range) * R;
    const pr = Math.hypot(px, py);
    const k = pr > R ? R / pr : 1;
    g.fillStyle = col;
    g.beginPath(); g.arc(px * k, py * k, 5, 0, Math.PI * 2); g.fill();
    g.fillText(label, px * k + 7, py * k + 3);
  };
  blip(0, 0, '#38e6ff', 'PAD');
  blip(CARRIER_POS.x, CARRIER_POS.z, '#ffb547', 'ASTRAEA');
  blip(camp.centre.x, camp.centre.z, '#ff7a3a', 'K8');
  if (M.on && M.relic > 0 && M.relic < RELICS) { const st = world.sites[M.relic]; blip(st.x, st.z, '#ffd166', `R${M.relic + 1}`); }
  // ship marker
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = 'rgba(217,246,255,.6)'; g.font = '10px ui-monospace, monospace';
  g.fillText(range >= 1000 ? `${+(range / 1000).toFixed(range < 10000 ? 1 : 0)} km` : `${Math.round(range)} m`, 8, W - 8);
}


// ---------------------------------------------------------------- mission: the sample run
const PHASES = {
  goto: { title: 'FIND THE RELIC', text: 'Fly to the relic site on the marker and land on its numbered pad. Mind the pillars. L = auto-land' },
  load: { title: 'LOAD RELIC', text: 'Open the door (O), glass (P) and ramp (B): the relic cart comes over and K-7 loads it' },
  loading: { title: 'LOADING', text: 'K-7 is walking down the ramp to fetch the relic…' },
  launch: { title: 'LAUNCH', text: 'Close the ramp (B), then lift off: F + R and hold ↑ — or U for auto-takeoff' },
  climb: { title: 'CLIMB TO ORBIT', text: 'Reach 5,000 m: fold rear engines (R), open exhaust (T), throttle up (↑), pitch up (S)' },
  intercept: { title: 'RENDEZVOUS', text: 'Fly to carrier ASTRAEA. No air in space: flip and burn, or ↓ RCS, to brake. Y = auto-dock' },
  dock: { title: 'DOCK', text: 'Enter the hangar bay and settle over the glowing ring under 2.5 m/s. ↑/↓ set speed (below 0 reverses) · ←/→ slide · Space/C up/down · Z holds still' },
  handover: { title: 'HAND OVER', text: 'Docked. Open door (O), glass (P), then lower the ramp (B) — K-7 will carry the relic to the receptacle' },
  transfer: { title: 'TRANSFER', text: 'K-7 is delivering the relic · refuelling · repairing' },
  undock: { title: 'UNDOCK', text: 'Relic delivered! Close the ramp (B), then release the clamps (Y)' },
  depart: { title: 'DEPART', text: 'Back out of the bay (↓ arrow) and head for the next relic' },
  return: { title: 'RETURN TO BASE', text: 'Land on the GS pad: gear down (G), under 4 m/s. L = auto-land' },
  complete: { title: 'MISSION COMPLETE', text: 'All 8 relics delivered to ASTRAEA' },
  failed: { title: 'MISSION FAILED', text: 'Press Retry' },
};
const M = { on: false, relic: 0, glide: null, phase: 'load', t: 0, assists: new Set(), hits: 0, fuelUsed: 0, lastFuel: 100, failT: 0, phaseT: 0, progress: 0 };
const CABIN_SLOT = new THREE.Vector3(0.5, -0.74, 0.12);
const DOOR_PT = new THREE.Vector3(0, -0.4, 2.4);
let sample, cart, rampPts, sampleAnim = null, paused = false;
const RELICS = 8;
const RELIC_COLORS = [0x38e6ff, 0xff8a2a, 0x8aff5a, 0xff4fd8, 0xffd166, 0x7a8cff, 0xff5a4a, 0xffffff];
const trophies = [];

function setupMission() {
  // the sample: a glowing canister in a white frame
  sample = new THREE.Group();
  sample.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 10),
    new THREE.MeshStandardMaterial({ color: 0x08262e, emissive: 0x38e6ff, emissiveIntensity: 1.6, roughness: 0.2, flatShading: true })));
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.6, roughness: 0.35, flatShading: true });
  for (const y of [-0.19, 0.19]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 10), capMat); c.position.y = y; sample.add(c); }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.018, 6, 16), new THREE.MeshStandardMaterial({ color: 0xff8a2a, flatShading: true }));
  band.rotation.x = Math.PI / 2; sample.add(band);
  sample.add(new THREE.PointLight(0x38e6ff, 0.9, 3, 2));
  // hover cart that brings it to the ship
  cart = new THREE.Group();
  const cm = new THREE.MeshStandardMaterial({ color: 0x2a2f37, metalness: 0.5, roughness: 0.5, flatShading: true });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 0.7), cm); body.position.y = 0.45; body.castShadow = true; cart.add(body);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.04, 0.72), new THREE.MeshStandardMaterial({ color: 0xff8a2a })); stripe.position.y = 0.5; cart.add(stripe);
  for (const [x, z] of [[-0.38, -0.25], [0.38, -0.25], [-0.38, 0.25], [0.38, 0.25]]) {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 10), new THREE.MeshBasicMaterial({ color: 0x38e6ff }));
    pad.position.set(x, 0.32, z); cart.add(pad);
  }
  scene.add(cart);

  // pose the ramp fully open once to find where it meets the ground
  setPose('ramp', 0.5); mixer.update(0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3(), b = new THREE.Box3();
  const inv = ship.matrixWorld.clone().invert();
  model.traverse((o) => {
    if (!o.isSkinnedMesh || !/^GS_Boarding_Ramp/.test(o.name)) return;
    o.computeBoundingBox(); b.copy(o.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(inv); box.union(b);
  });
  setPose('ramp', 0); mixer.update(0);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const alongZ = size.z >= size.x;
  const far = (lo, hi) => (Math.abs(hi) > Math.abs(lo) ? hi : lo), near = (lo, hi) => (Math.abs(hi) > Math.abs(lo) ? lo : hi);
  const ground = -contactDepth(1);
  const tip = alongZ ? new THREE.Vector3(c.x, ground + 0.15, far(box.min.z, box.max.z)) : new THREE.Vector3(far(box.min.x, box.max.x), ground + 0.15, c.z);
  const top = alongZ ? new THREE.Vector3(c.x, -0.8, near(box.min.z, box.max.z)) : new THREE.Vector3(near(box.min.x, box.max.x), -0.8, c.z);
  const out = tip.clone().sub(top).setY(0).normalize();
  rampPts = { tip, top, cart: tip.clone().addScaledVector(out, 2.2).setY(ground) };
  console.info('GS1000: ramp', box.min.toArray().map((v) => +v.toFixed(2)), box.max.toArray().map((v) => +v.toFixed(2)));
  resetSample();
}

// ship-local point when the ship sits parked on the pad
const padLocal = (v) => v.clone().add(new THREE.Vector3(0, contactDepth(1), 0));

function resetSample() {
  sampleAnim = null;
  const i = M.on ? Math.min(M.relic, RELICS - 1) : 0;
  const st = world.sites[i];
  // the home cart waits at the ramp; at relic sites it parks beside the pad and glides over when the ramp opens
  if (i === 0) cart.position.copy(padLocal(rampPts.cart)); else cart.position.set(st.x + 9, 0, st.z + 9);
  cart.visible = true;
  M.glide = null;
  const col = RELIC_COLORS[i];
  sample.children[0].material.emissive.setHex(col);
  sample.children.find((c) => c.isPointLight).color.setHex(col);
  scene.attach(sample);
  sample.position.copy(cart.position).add(new THREE.Vector3(0, 0.78, 0));
  sample.rotation.set(0, 0, 0);
}

function animateSample(points, dur, done) {
  scene.attach(sample);
  sampleAnim = { points, dur, t: 0, done };
}
function updateSample(dt) {
  if (cart) cart.position.y = Math.sin(simT * 2) * 0.03;
  if (M.glide) {                                   // relic cart hovering over to the ramp
    const gl = M.glide; gl.t = Math.min(1, gl.t + dt / gl.dur);
    const e = gl.t * gl.t * (3 - 2 * gl.t);
    cart.position.x = THREE.MathUtils.lerp(gl.from.x, gl.to.x, e); cart.position.z = THREE.MathUtils.lerp(gl.from.z, gl.to.z, e);
    cart.position.y += Math.sin(gl.t * Math.PI) * 1.2;
    if (sample.parent === scene) sample.position.copy(cart.position).add(new THREE.Vector3(0, 0.78, 0));
  }
  if (!sampleAnim) return;
  const a = sampleAnim;
  a.t += dt;
  const f = clamp(a.t / a.dur, 0, 1), e = f * f * (3 - 2 * f);
  const segs = a.points.length - 1, x = e * segs, i = Math.min(Math.floor(x), segs - 1);
  sample.position.lerpVectors(a.points[i], a.points[i + 1], x - i);
  sample.position.y += Math.sin(f * Math.PI) * 0.15;
  sample.rotation.y += dt * 1.5;
  if (f >= 1) { sampleAnim = null; a.done && a.done(); }
}

function startLoad() {
  const toW = (v) => ship.localToWorld(v.clone());
  ship.updateMatrixWorld(true);
  animateSample([sample.position.clone(), toW(rampPts.tip).add(new THREE.Vector3(0, 0.3, 0)), toW(rampPts.top), toW(CABIN_SLOT)], 5, () => {
    ship.attach(sample); sample.position.copy(CABIN_SLOT); sample.rotation.set(0, 0, 0);
    setPhase('launch', 'Sample secured next to my seat. Close the ramp and let us fly.');
  });
}
function startTransfer() {
  ship.updateMatrixWorld(true);
  const p0 = new THREE.Vector3(); sample.getWorldPosition(p0);
  animateSample([p0, ship.localToWorld(DOOR_PT.clone()), space.receptWorld()], 6, null);
}


// ---------------------------------------------------------------- K-7 trips
// K-7 folds the screens away, hops out of the seat, walks down the ramp,
// carries the canister and comes back to its seat. Everything is in
// ship-local coordinates (the ship is parked: on the pad or clamped in the bay).
let trip = null;
// The seat sits on a raised deck (y ≈ -1.0); in front of it the cabin floor drops
// to y ≈ -1.42 and runs flat to the top of the ramp (measured from the model).
const WALK_SPEED = 1.05, STRIDE = 0.52, CABIN_FLOOR = -1.0, LOWER_FLOOR = -1.42;
let sitRock = null;
function placeSitRock(localFloorPt) {
  if (!sitRock) {
    sitRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.27, 0), new THREE.MeshStandardMaterial({ color: 0x6e4a3a, roughness: 1, flatShading: true }));
    sitRock.scale.set(1.15, 0.68, 1.05); sitRock.castShadow = true; sitRock.receiveShadow = true;
  }
  sitRock.position.copy(localFloorPt).add(new THREE.Vector3(0, 0.1, 0)); sitRock.rotation.y = Math.random() * 6;
  ship.add(sitRock);
}
function robotHome() {
  trip = null;
  if (sitRock) sitRock.removeFromParent();
  if (!robot) return;
  robot.body.position.set(0, 0, 0); robot.body.rotation.set(0, 0, 0);
}
function startTrip(kind, done) {
  if (!robot || trip) return;
  ship.updateMatrixWorld(true);
  const floor = -contactDepth(1);
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const standAt = v(0, CABIN_FLOOR, 0.62), aisle = v(0.45, CABIN_FLOOR, 0.45);
  const edge = v(0.4, CABIN_FLOOR, 0.78), below = v(0.4, LOWER_FLOOR, 1.12), fwd = v(0.2, LOWER_FLOOR, 1.45);
  const rTop = v(rampPts.top.x, LOWER_FLOOR, rampPts.top.z), rTip = v(rampPts.tip.x, floor, rampPts.tip.z + 0.2);
  const stepDown = { k: 'leap', d: 0.75, to: below, h: 0.12 }, stepUp = { k: 'leap', d: 0.8, to: edge, h: 0.18 };
  let goal;
  const segs = [];
  const prevScreens = S.tgt.screens;
  segs.push({ k: 'wait', d: 1.1, start: () => { robot.press('screens'); S.tgt.screens = 0; } });
  // spring out of the seat and land on the deck in front of it
  segs.push({ k: 'leap', d: 1.15, fromSeat: true, to: standAt, h: 0.32, yaw: 0 });
  if (kind === 'hang') {
    // walk over to the spare camp chair, sit, enjoy the view and a cold one until recalled
    const L = (w) => ship.worldToLocal(w.clone());
    const side = L(camp.k7Side).setY(floor), front = L(camp.k7Front).setY(floor), seat = L(camp.chairK7);
    const vd = L(camp.chairK7.clone().add(camp.viewDir)).sub(seat);
    const sitYaw = Math.atan2(vd.x, vd.z);
    const tipC = camp.toLocal(ship.localToWorld(rTip.clone()));
    const route = [fwd, rTop, rTip];
    if (tipC.z > -1.5) route.push(L(camp.toWorld(3.4, 0, THREE.MathUtils.clamp(tipC.z, -3, 6))).setY(floor));   // go round the fire, not through it
    segs.push({ k: 'walk', pts: [edge] }, stepDown, { k: 'walk', pts: [...route, side, front] });
    segs.push({ k: 'turn', d: 0.6, yaw: sitYaw });
    segs.push({ k: 'sit', d: 1.1, seat, down: true, start: () => { comms('K8 › Here, have a cold one. Best seat on the planet.'); } });
    segs.push({ k: 'hang' });
    segs.push({ k: 'sit', d: 1.0, seat, down: false, to: front });
    const back = [side, rTip, rTop, fwd, below];
    if (tipC.z > -1.5) back.unshift(L(camp.toWorld(3.4, 0, THREE.MathUtils.clamp(tipC.z, -3, 6))).setY(floor));
    segs.push({ k: 'walk', pts: back }, stepUp);
  } else if (kind === 'wander') {
    // anywhere else: stroll a few metres out, sit on a rock and look around until called back
    const W = (p) => ship.localToWorld(p.clone());
    let rock = null;
    for (let k = 0; k < 14 && !rock; k++) {
      const a = (Math.random() * 2 - 1) * 1.05, d = 4 + Math.random() * 5;
      const p = rTip.clone().add(new THREE.Vector3(Math.sin(a) * d, 0, Math.cos(a) * d));
      const pw = W(p);
      if (Math.abs(world.groundAt(pw.x, pw.z) - GY) > 0.5) continue;              // stay on this level (mesa edges)
      const probe = pw.clone().setY(GY + 1), pv = new THREE.Vector3();
      world.collide(probe, pv, 1.2);
      if (probe.distanceTo(pw.clone().setY(GY + 1)) > 1e-3) continue;              // not inside a pillar or wall
      rock = { p, a };
    }
    if (!rock) rock = { p: rTip.clone().add(new THREE.Vector3(0, 0, 3)), a: 0 };
    const sitYaw = rock.a + (Math.random() * 2 - 1) * 1.3;
    const dir = new THREE.Vector3(Math.sin(sitYaw), 0, Math.cos(sitYaw));
    const seat = rock.p.clone().setY(floor + 0.29), front = rock.p.clone().addScaledVector(dir, 0.5).setY(floor);
    placeSitRock(rock.p.clone().setY(floor));
    segs.push({ k: 'walk', pts: [edge] }, stepDown, { k: 'walk', pts: [fwd, rTop, rTip, front] });
    segs.push({ k: 'turn', d: 0.6, yaw: sitYaw });
    segs.push({ k: 'sit', d: 1.1, seat, down: true });
    segs.push({ k: 'hang' });
    segs.push({ k: 'sit', d: 1.0, seat, down: false, to: front });
    segs.push({ k: 'walk', pts: [rTip, rTop, fwd, below] }, stepUp);
  } else if (kind === 'load') {
    const c = padLocal(rampPts.cart);
    const dir = c.clone().sub(rTip).setY(0).normalize();
    goal = c.clone().addScaledVector(dir, -0.62).setY(floor);
    segs.push({ k: 'walk', pts: [edge] }, stepDown, { k: 'walk', pts: [fwd, rTop, rTip, goal] });
    segs.push({ k: 'pick', d: 1.3, mid: () => grab() });
    segs.push({ k: 'walk', pts: [rTip, rTop, fwd, below] }, stepUp, { k: 'walk', pts: [aisle] });
    segs.push({ k: 'turn', d: 0.5, yaw: Math.PI });
    segs.push({ k: 'place', d: 1.2, mid: () => { ship.attach(sample); sample.position.copy(CABIN_SLOT); sample.rotation.set(0, 0, 0); } });
  } else {
    segs.push({ k: 'walk', pts: [aisle] });
    segs.push({ k: 'turn', d: 0.5, yaw: Math.PI });
    segs.push({ k: 'pick', d: 1.2, mid: () => grab() });
    const rec = ship.worldToLocal(space.receptWorld());
    const dir = rec.clone().sub(rTip).setY(0).normalize();
    goal = rec.clone().addScaledVector(dir, -0.6).setY(floor);
    segs.push({ k: 'walk', pts: [edge] }, stepDown, { k: 'walk', pts: [fwd, rTop, rTip, goal] });
    segs.push({ k: 'place', d: 1.3, mid: () => { space.carrier.attach(sample); sample.position.copy(space.receptLocal()); sample.rotation.set(0, 0, 0); } });
    segs.push({ k: 'walk', pts: [rTip, rTop, fwd, below] }, stepUp);
  }
  // face the chair, then leap up, spin round in the air and drop into the seat
  segs.push({ k: 'walk', pts: [standAt] });
  segs.push({ k: 'turn', d: 0.45, yaw: Math.PI });
  segs.push({ k: 'leap', d: 1.25, toSeat: true, h: 0.34, yaw: Math.PI * 2 });
  segs.push({ k: 'wait', d: 0.6, start: () => { S.tgt.screens = prevScreens; if (prevScreens > 0.5) robot.press('screens'); } });
  function grab() { robot.carry.attach(sample); sample.position.set(0, 0, 0); sample.rotation.set(0, 0, 0); trip.carry = 1; }
  trip = { segs, i: 0, t: 0, foot: standAt.clone(), yaw: 0, stand: 0, phase: 0, move: 0, carry: 0, reach: 0, crouch: 0, air: 0, relax: 0, beer: 0, progress: 0, done, kind, body: SEAT.clone() };
  if (camMode === 'cockpit' || camMode === 'cabin') setCamera('orbit');
  segs[0].start && segs[0].start();
}
function updateTrip(dt) {
  if (!trip || !robot) return;
  const tr = trip, sg = tr.segs[tr.i];
  if (!sg) { const d = tr.done; robotHome(); d && d(); return; }
  tr.t += dt;
  const standBody = (f) => f.clone().add(new THREE.Vector3(0, robot.STAND_H, 0));
  let fin = false;
  tr.move = Math.max(0, tr.move - dt * 4); tr.reach = 0;
  if (sg.k === 'wait') fin = tr.t >= sg.d;
  else if (sg.k === 'leap') {
    // crouch (0–28%), flight on an arc (28–80%), landing squash (80–100%)
    if (!sg.a) {
      sg.a = sg.fromSeat ? SEAT.clone() : standBody(tr.foot);
      sg.b = sg.toSeat ? SEAT.clone() : standBody(sg.to);
      sg.y0 = tr.yaw; sg.y1 = sg.yaw !== undefined ? sg.yaw : tr.yaw;
      if (sg.yaw === undefined && sg.to) { const h = sg.to.clone().sub(tr.foot).setY(0); if (h.lengthSq() > 1e-4) sg.y1 = sg.y0 + Math.atan2(Math.sin(Math.atan2(h.x, h.z) - sg.y0), Math.cos(Math.atan2(h.x, h.z) - sg.y0)); }
    }
    const f = clamp(tr.t / sg.d, 0, 1), C = 0.28, L = 0.8;
    const seatBend = sg.fromSeat ? 0 : 1;   // seated legs are already folded
    if (f < C) {
      const c = Math.sin((f / C) * Math.PI * 0.5);
      tr.body.copy(sg.a); tr.body.y -= 0.1 * c * seatBend + 0.04 * c;
      tr.crouch = c * seatBend; tr.air = -0.6 * c; tr.stand = sg.fromSeat ? 0 : 1;
      if (sg.fromSeat) { tr.body.z += 0.04 * c; }
    } else if (f < L) {
      const u = (f - C) / (L - C), e = u * u * (3 - 2 * u);
      tr.body.lerpVectors(sg.a, sg.b, e); tr.body.y += Math.sin(u * Math.PI) * sg.h;
      tr.yaw = sg.y0 + (sg.y1 - sg.y0) * e;
      tr.air = Math.sin(u * Math.PI); tr.crouch = 0.45 * Math.sin(u * Math.PI);
      tr.stand = sg.fromSeat ? Math.min(1, e * 1.6) : sg.toSeat ? 1 - Math.max(0, e - 0.35) / 0.65 : 1;
    } else {
      const c = Math.sin(((f - L) / (1 - L)) * Math.PI);
      tr.body.copy(sg.b); tr.body.y -= 0.08 * c * (sg.toSeat ? 0.4 : 1);
      tr.yaw = sg.y1; tr.air = 0; tr.crouch = sg.toSeat ? 0 : c; tr.stand = sg.toSeat ? 0 : 1;
    }
    if (sg.to) { if (f >= L) tr.foot.copy(sg.to); }
    fin = f >= 1;
    if (fin) { tr.crouch = 0; tr.air = 0; if (sg.toSeat) tr.yaw = 0; }
  } else if (sg.k === 'sit') {
    // lower into (down) or rise out of (up) a camp chair, facing the view
    if (!sg.a) { sg.a = tr.body.clone(); sg.b = sg.down ? sg.seat.clone() : standBody(sg.to); }
    const f = clamp(tr.t / sg.d, 0, 1), e = f * f * (3 - 2 * f);
    tr.body.lerpVectors(sg.a, sg.b, e);
    tr.body.y -= Math.sin(f * Math.PI) * 0.06;
    tr.stand = sg.down ? 1 - e : e; tr.crouch = Math.sin(f * Math.PI) * 0.6;
    if (!sg.down) { tr.relax = 0; tr.beer = 0; if (f >= 1) tr.foot.copy(sg.to); }
    fin = f >= 1;
    if (fin) { tr.crouch = 0; if (sg.down) { tr.relax = 1; tr.beer = tr.kind === 'hang' ? 1 : 0; } }
  } else if (sg.k === 'hang') {
    tr.stand = 0; tr.relax = 1; tr.beer = tr.kind === 'hang' ? 1 : 0;
    if (tr.kind === 'wander') {
      // gaze wanders: the horizon, the ground, the sky (more sky at night)
      tr.lookT = (tr.lookT || 0) - dt;
      if (tr.lookT <= 0) {
        tr.lookT = 2.5 + Math.random() * 4.5;
        tr.lookYaw = (Math.random() * 2 - 1) * 1.1;
        tr.lookPitch = Math.random() < 0.25 + 0.4 * (world.night || 0) ? -0.5 - Math.random() * 0.3 : -0.1 + Math.random() * 0.35;
      }
      tr.headYaw = lerp(tr.headYaw || 0, tr.lookYaw, 1 - Math.exp(-2.5 * dt));
      tr.headPitch = lerp(tr.headPitch || 0, tr.lookPitch, 1 - Math.exp(-2.5 * dt));
    } else {
      // look out at the view, turn to K8 when he talks, up at the sky at night
      tr.headYaw = lerp(tr.headYaw || 0, campTalk.who === 'K8' && campTalk.t < 5 ? -0.5 : 0.2 * Math.sin(simT * 0.17), 1 - Math.exp(-2 * dt));
      tr.headPitch = lerp(-0.05, -0.4, world.night || 0);
    }
    fin = !!tr.recall;
  } else if (sg.k === 'walk') {
    if (!sg.q) { sg.q = sg.pts.map((p) => p.clone()); }
    let step = WALK_SPEED * dt;
    while (step > 0 && sg.q.length) {
      const to = sg.q[0], d = to.distanceTo(tr.foot);
      const h = to.clone().sub(tr.foot).setY(0);
      if (h.lengthSq() > 1e-4) {
        let dy = Math.atan2(h.x, h.z) - tr.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        tr.yaw += dy * (1 - Math.exp(-10 * dt));
      }
      if (d <= step) { tr.foot.copy(to); sg.q.shift(); step -= d; tr.phase += d / STRIDE * Math.PI * 2; }
      else { tr.foot.addScaledVector(to.clone().sub(tr.foot).normalize(), step); tr.phase += step / STRIDE * Math.PI * 2; step = 0; }
    }
    tr.move = 1;
    tr.body.copy(standBody(tr.foot)); tr.body.y += Math.abs(Math.sin(tr.phase)) * 0.025;
    fin = sg.q.length === 0;
  } else if (sg.k === 'turn') {
    if (sg.y0 === undefined) sg.y0 = tr.yaw;
    let dy = sg.yaw - sg.y0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const f = clamp(tr.t / sg.d, 0, 1);
    tr.yaw = sg.y0 + dy * f; tr.phase += dt * 6; tr.move = 0.35;
    tr.body.copy(standBody(tr.foot));
    fin = f >= 1;
  } else if (sg.k === 'pick' || sg.k === 'place') {
    const f = clamp(tr.t / sg.d, 0, 1);
    tr.reach = Math.sin(f * Math.PI);
    if (f >= 0.5 && !sg.didMid) { sg.didMid = true; sg.mid && sg.mid(); if (sg.k === 'place') tr.carry = 0; }
    tr.body.copy(standBody(tr.foot)); tr.body.y -= 0.12 * tr.reach;
    fin = f >= 1;
  }
  robot.body.position.copy(tr.body).sub(SEAT);
  robot.body.rotation.set(0, tr.yaw, 0);
  if (fin) { tr.i++; tr.t = 0; const n = tr.segs[tr.i]; n && n.start && n.start(); }
  tr.progress = tr.i / tr.segs.length;
}

// ---------------------------------------------------------------- K8's summit camp
// K8 holds Hemant Singh's consciousness. Land near his camp on the highest
// summit and he talks about the scenery, the stars, the universe and existence;
// open the ramp and K-7 walks over to share the view and a cold one.
const K8_DAY = [
  'Look at that horizon. Every ridge out there took a million years to carve, and we get to see it all at once.',
  'From up here the relic sites look like toys. Funny how the things we chase shrink when you climb high enough.',
  'Hemant built me to hold his thoughts, so here is one: slow down and look. The view is free.',
  'The wind up here has crossed half the planet just to say hello.',
  'Every rock down there is older than every story ever told. Still, they are happy to be part of ours.',
  'You flew a starship up a mountain to sit with a robot. That is a good day by any measure.',
  'See the shadows of the mesas? The sun is drawing a map for us, and it redraws it every hour.',
  'Clouds, dust, light — the planet never paints the same picture twice. That is why I keep watching.',
];
const K8_NIGHT = [
  'There — first star. The light hitting your sensors left it before anyone here had a name.',
  'We are made of stuff that was cooked inside stars. Sitting here, we are just stardust looking back at home.',
  'The universe is almost fourteen billion years old, and it still found time for this campfire.',
  'Every point of light up there could be someone else\'s campfire, on someone else\'s mountain.',
  'Space is mostly empty. That is what makes the bright bits matter.',
  'If you ever feel small, remember: your atoms took a thirteen-billion-year trip to be right here, right now.',
  'That pale band is our galaxy, seen edge-on. A hundred billion suns, and we get front-row seats.',
  'Existence is the strangest gift — nobody asked for it, and yet here we are, enjoying the view.',
  'Watch for shooting stars. Each one is a grain of dust that crossed the dark just to shine for a second.',
  'Somewhere up there ASTRAEA is drifting past. Even a carrier looks like a star from here.',
  'The fire, the stars, the engine still ticking as it cools — that is the whole universe making small talk.',
];
const K8_DUETS = [
  ['K8', 'Cheers, K-7. To long flights and soft landings.', 'K-7', 'And to the pilot who keeps us in one piece.'],
  ['K8', 'Ever wonder what is past the last star?', 'K-7', 'More stars, probably. And a better parking spot.'],
  ['K-7', 'My sensors say this is the best view on the planet.', 'K8', 'Your sensors have good taste.'],
  ['K8', 'Hemant made me to think the big thoughts. You got to fly the ship. I think we both won.', 'K-7', 'I will take the ship. You keep the thoughts.'],
  ['K-7', 'Is it strange that a robot enjoys a sunset?', 'K8', 'No stranger than stardust enjoying anything at all.'],
  ['K-7', 'How long have you been up here?', 'K8', 'Long enough to know the stars by their first names.'],
  ['K8', 'Do you ever just… stop computing and look?', 'K-7', 'Doing it right now. Highly recommended.'],
];
const campTalk = { t: 0, who: '', greeted: false, wave: 0, sinceLand: 0, queue: [], k: 0 };
function campDist() { return Math.hypot(S.pos.x - camp.centre.x, S.pos.z - camp.centre.z, Math.max(0, S.pos.y - contactDepth(1) - camp.top)); }
function campSay(who, text) { campTalk.who = who; campTalk.t = 0; comms(`${who} › ${text}`); }
const OUTING = { hang: true, wander: true };     // K-7 trips that last until it is called back
const crew = { wantOut: false, closeDoors: false };
function recallK7() {
  if (!trip || !OUTING[trip.kind] || trip.recall) return;
  trip.recall = true;
  message('K-7 HEADING BACK', 'The ramp closes once K-7 is back in its seat');
  if (trip.kind === 'hang') campSay('K8', 'Fly safe, you two. The fire will be here when you come back.');
  else comms('K-7 › Coming! Nice spot, though.');
}
const crewDone = () => { S.tgt.ramp = 0; campTalk.justBack = true; crew.closeDoors = true; if (robot) robot.press('ramp'); message('RAMP CLOSING', 'K-7 is back in its seat'); };
// the Get off / Get back on button (key 4): works wherever the ship is parked
function crewToggle() {
  if (trip && OUTING[trip.kind]) { recallK7(); return; }
  if (trip) { message('K-7 IS BUSY', 'Wait for it to finish the relic run'); return; }
  if (S.mode !== 'LANDED' || S.docked) { message('LAND FIRST', 'K-7 can only get off once the ship is parked'); return; }
  crew.wantOut = true; crew.closeDoors = false;
  S.tgt.door = 1; S.tgt.glass = 1; S.tgt.ramp = 1;
  if (robot) robot.press('ramp');
  message('K-7 GETTING OFF', campDist() < 60 ? 'Heading over to K8\'s spare chair' : 'Off for a stretch and a look around');
}
function updateCrew() {
  if (crew.wantOut) {
    if (S.mode !== 'LANDED' || S.docked || trip) crew.wantOut = false;     // (near K8 the camp may already have sent K-7 out)
    else if (!trip && S.sys.ramp > 0.98) { crew.wantOut = false; startTrip(campDist() < 60 ? 'hang' : 'wander', crewDone); }
  }
  if (crew.closeDoors && S.sys.ramp < 0.02) { crew.closeDoors = false; S.tgt.door = 0; S.tgt.glass = 0; }
  const b = $('crewbtn');
  const outing = trip && OUTING[trip.kind];
  const show = !menuOpen() && ((S.mode === 'LANDED' && !S.docked && !trip) || outing);
  b.classList.toggle('hidden', !show);
  if (show) {
    const label = outing ? (trip.recall ? 'K-7 is walking back…' : 'Get back on  (4)') : crew.wantOut ? 'K-7 getting off…' : 'Get off  (4)';
    if (b.textContent !== label) b.textContent = label;
    b.disabled = !!(outing && trip.recall) || crew.wantOut;
  }
}
function updateCamp(dt, t) {
  const d = campDist();
  const near = S.mode === 'LANDED' && d < 60;
  campTalk.t += dt;
  const approaching = S.mode !== 'LANDED' && S.mode !== 'CRASHED' && d < 260;
  campTalk.wave = approaching || (near && campTalk.sinceLand < 5) ? 1 : 0;
  const hanging = trip && trip.kind === 'hang' && trip.relax;
  if (campTalk.justBack && S.sys.ramp < 0.02) campTalk.justBack = false;
  // while K-7 is out at the camp the ramp stays down; closing it means "come back"
  if (trip && OUTING[trip.kind]) { if (S.tgt.ramp < 0.5 && !trip.recall) recallK7(); S.tgt.ramp = 1; }
  if (near && !demo) {
    campTalk.sinceLand += dt;
    if (!campTalk.greeted) {
      campTalk.greeted = true;
      campSay('K8', 'Hey, you made it to the top! Open the ramp — I saved a chair and a cold one for K-7.');
    } else if (campTalk.queue.length && campTalk.t > 5) {
      const [who, text] = campTalk.queue.shift(); campSay(who, text);
    } else if (campTalk.t > 11) {
      const k = campTalk.k++;
      if (hanging && k % 3 !== 2) { const du = K8_DUETS[(k >> 0) % K8_DUETS.length]; campSay(du[0], du[1]); campTalk.queue.push([du[2], du[3]]); }
      else { const pool = (world.night || 0) > 0.35 ? K8_NIGHT : K8_DAY; campSay('K8', pool[k % pool.length]); }
    }
    // open the ramp: K-7 heads over to the spare chair
    if (S.sys.ramp > 0.98 && S.tgt.ramp > 0.5 && !trip && !campTalk.justBack) {
      startTrip('hang', crewDone);
    }
  } else {
    campTalk.sinceLand = 0;
    if (d > 400) { campTalk.greeted = false; campTalk.queue.length = 0; }
  }
  camp.update(t, dt, { camPos: camera.position, night: world.night || 0, space: S.space, waveK8: campTalk.wave,
    talkK8: campTalk.who === 'K8' && campTalk.t < 4 ? 1 : 0, lookK8: hanging && campTalk.who === 'K-7' && campTalk.t < 4 ? 0.55 : 0 });
}

function comms(text) {
  const log = $('comms-log');
  const line = document.createElement('div');
  line.className = 'cl';
  log.appendChild(line);
  while (log.children.length > 3) log.removeChild(log.firstChild);
  let i = 0;
  const type = () => { line.textContent = text.slice(0, ++i); if (i < text.length) setTimeout(type, 18); };
  type();
  $('comms').classList.add('talk'); clearTimeout(comms.t); comms.t = setTimeout(() => $('comms').classList.remove('talk'), 2600);
}

function setPhase(p, say) {
  M.phase = p; M.phaseT = 0; M.progress = 0;
  if (say) comms(say);
  if (p !== 'complete' && p !== 'failed') message(PHASES[p].title, PHASES[p].text);
}

function startMission() {
  ap = null; demo = null; paused = false; robotHome();
  scenario('pad');
  Object.assign(M, { on: true, t: 0, assists: new Set(), hits: 0, fuelUsed: 0, lastFuel: 100, failT: 0, progress: 0, saidForgot: false, relic: 0, glide: null });
  for (const tr of trophies.splice(0)) tr.removeFromParent();
  world.setTargetSite(-1, 0);
  resetSample();
  for (const id of ['menu', 'result']) $(id).classList.add('hidden');
  for (const id of ['hud', 'mission', 'comms']) $(id).classList.remove('hidden');
  $('comms-log').innerHTML = '';
  setCamera('chase');
  setPhase('load', "K-7 online. ASTRAEA wants 8 relics from the surface, one trip at a time. The first is on our own pad — open the door (O), the glass (P) and then the ramp (B), and I'll fetch it.");
}
function startFree() {
  M.on = false; ap = null; demo = null; paused = false; robotHome();
  M.relic = 0; world.setTargetSite(-1, 0);
  scenario('pad'); resetSample();
  for (const id of ['menu', 'result', 'mission']) $(id).classList.add('hidden');
  for (const id of ['hud', 'comms']) $(id).classList.remove('hidden');
  $('comms-log').innerHTML = '';
  comms('Free flight. ASTRAEA is parked in orbit — Y flies us there, L brings us home. Seven relic sites are out on the plains. K8 keeps a campfire on the highest summit — follow the smoke by day, the fire by night.');
  setCamera('chase');
}
function showMenu(open) {
  paused = open;
  $('menu').classList.toggle('hidden', !open);
  $('m-resume').classList.toggle('hidden', !open || $('hud').classList.contains('hidden'));
}

function fail(reason) {
  M.phase = 'failed'; ap = null;
  comms(`Mission failed: ${reason}.`);
  showResult(false, reason);
}
function complete() {
  M.phase = 'complete';
  comms('That is all eight relics safe aboard ASTRAEA. Mission complete — outstanding flying!');
  showResult(true);
}
function showResult(ok, reason = '') {
  const t = M.t, mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(Math.floor(t % 60)).padStart(2, '0');
  const land = (S.rating || '').split(' ·')[0] || '—';
  let stars = 0;
  if (ok) {
    stars = 1;
    if (S.hull >= 60 && /BUTTER|SMOOTH/.test(land)) stars = 2;
    if (S.hull >= 90 && /BUTTER|SMOOTH/.test(land) && M.assists.size === 0) stars = 3;
  }
  $('r-title').textContent = ok ? 'MISSION COMPLETE' : 'MISSION FAILED';
  $('r-title').className = ok ? 'ok' : 'bad';
  $('r-stars').textContent = ok ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '';
  $('r-stats').innerHTML = ok
    ? `<div><span>Time</span><b>${mm}:${ss}</b></div><div><span>Landing</span><b>${land}</b></div>
       <div><span>Hull</span><b>${Math.round(S.hull)}%</b></div><div><span>Fuel burned</span><b>${Math.round(M.fuelUsed)}%</b></div>
       <div><span>Collisions</span><b>${M.hits}</b></div><div><span>Assists</span><b>${M.assists.size ? [...M.assists].join(', ') : 'none — hand flown'}</b></div>`
    : `<div><span>Reason</span><b>${reason}</b></div><div><span>Reached</span><b>${PHASES[M.lastPhase || 'load'].title}</b></div>`;
  setTimeout(() => $('result').classList.remove('hidden'), ok ? 1500 : 1800);
}

// a relic reached ASTRAEA's receptacle: keep it on display in the bay, then reveal the next site
function relicDelivered() {
  const tr = sample.clone();
  tr.traverse((o) => { if (o.material) o.material = o.material.clone(); });
  space.carrier.add(tr);
  const k = trophies.length;
  tr.position.set(-3.5 + (k % 4) * 1.0, -14.6, 11.2 + Math.floor(k / 4) * 1.0);
  tr.rotation.set(0, 0, 0);
  trophies.push(tr);
  M.relic++;
  if (M.relic >= RELICS) { complete(); return; }
  resetSample();
  const nx = world.sites[M.relic];
  setPhase('undock', `Relic ${M.relic} of ${RELICS} delivered, tanks full. Next one is at ${nx.name}. Close the ramp and release the clamps.`);
}

function updateMission(dt) {
  if (!M.on) return;
  M.phaseT += dt;
  if (M.phase === 'complete' || M.phase === 'failed') return;
  M.lastPhase = M.phase;
  M.t += dt;
  if (S.fuel < M.lastFuel) M.fuelUsed += M.lastFuel - S.fuel;
  M.lastFuel = S.fuel;
  const site = world.sites[Math.min(M.relic, RELICS - 1)];
  const padDist = Math.hypot(S.pos.x - site.x, S.pos.z - site.z);
  if (S.mode === 'CRASHED') { fail(S.hull <= 0 ? 'the hull was breached' : 'the ship crashed'); return; }
  if (S.fuel <= 0 && S.mode !== 'LANDED' && !S.docked) { M.failT += dt; if (M.failT > 12) { fail('out of fuel, adrift'); return; } } else M.failT = 0;
  switch (M.phase) {
    case 'goto':
      if (S.mode === 'LANDED') {
        if (padDist < 14 && !/BELLY/.test(S.rating)) { M.saidForgot = false; setPhase('load', `Down at ${site.name}. Open the door (O), glass (P) and ramp (B) and the relic cart will come over.`); }
        else if (M.phaseT > 4 && campDist() > 90) { comms(`Relic ${M.relic + 1} is on the ${site.name} pad (R${M.relic + 1}). Land on it.`); M.phaseT = 0; }
      }
      break;
    case 'load':
      if (S.mode === 'LANDED' && S.sys.ramp > 0.98) {
        if (padDist > 14) { if (M.phaseT > 4 && campDist() > 90) { comms(`The relic cart is on the ${site.name} pad. Land there first.`); M.phaseT = 0; } break; }
        if (!M.glide) {                            // cart hovers over to the foot of the ramp
          const to = ship.localToWorld(rampPts.cart.clone());
          M.glide = { from: cart.position.clone(), to, t: 0, dur: Math.max(0.3, Math.min(3, cart.position.distanceTo(to) / 4)) };
          break;
        }
        if (M.glide.t < 1) break;
        startTrip('load', () => setPhase('launch', `Relic ${M.relic + 1} strapped in next to my seat. Close the ramp (B) and let us fly.`));
        setPhase('loading', 'Screens up. Hopping out to fetch the relic from the cart.');
      } else if (S.mode !== 'LANDED' && M.phaseT > 2 && !M.saidForgot) { M.saidForgot = true; comms("Wait — we haven't loaded the relic! Land back on the pad."); }
      break;
    case 'launch':
      if (S.mode !== 'LANDED' && S.pos.y - GY - contactDepth() > 25) setPhase('climb', 'Liftoff! Fold the rear engines and light the main jets. Orbit starts 5 km up.');
      break;
    case 'climb':
      if (S.space > 0.95) setPhase('intercept', "We're in orbit. ASTRAEA is on the marker. No air up here — we have to brake ourselves.");
      break;
    case 'intercept':
      if (S.pos.distanceTo(space.carrier.position) < 900) setPhase('dock', 'Bay is open. Line up with the amber frame and come in slow on RCS.');
      break;
    case 'dock':
      if (S.docked) setPhase('handover', 'Clamps locked. Open the door (O) and glass (P), lower the ramp (B) and I will walk the canister over.');
      break;
    case 'handover':
      if (S.sys.ramp > 0.98 && !trip) {
        startTrip('drop', () => relicDelivered());
        setPhase('transfer', `Taking relic ${M.relic + 1} across to the receptacle. The deck crew is topping up our tanks.`);
      }
      break;
    case 'loading':
      M.progress = trip ? trip.progress : 1;
      break;
    case 'transfer':
      M.progress = trip ? trip.progress : 1;
      S.fuel = Math.min(100, S.fuel + dt * 14); S.hull = Math.min(100, S.hull + dt * 6); M.lastFuel = S.fuel;
      break;
    case 'undock':
      if (!S.docked) setPhase('depart', 'Clamps free. Ease back out — mind the walls.');
      break;
    case 'depart':
      if (!space.inBay(S.pos) && S.pos.distanceTo(space.mouthWorld(0)) > 150) {
        const nx = world.sites[M.relic];
        world.setTargetSite(M.relic, M.relic);
        setPhase('goto', `Clear of ASTRAEA. Relic ${M.relic + 1} of ${RELICS} is at ${nx.name} — it's on the marker. Expect obstacles around the pad.`);
      }
      break;
    case 'return':
      if (S.mode === 'LANDED') {
        if (padDist < 14 && !/BELLY/.test(S.rating)) complete();
        else if (M.phaseT > 3) { comms('That is not the pad. Hop over to the GS pad and land there.'); M.phaseT = 0; }
      }
      break;
  }
}

// where the objective marker points
function missionTarget() {
  const pad = { pos: new THREE.Vector3(0, 1, 0), label: 'GS PAD' };
  const carrier = { pos: space.mouthWorld(0), label: 'ASTRAEA', space: true };
  if (!M.on) return S.pos.distanceTo(space.carrier.position) < 4000 ? null : (S.pos.y > 3000 ? carrier : null);
  switch (M.phase) {
    case 'goto': { const st = world.sites[M.relic]; return { pos: new THREE.Vector3(st.x, 1, st.z), label: `R${M.relic + 1} · ${st.name}` }; }
    case 'load': case 'loading': return { pos: cart.position.clone().setY(1), label: `RELIC ${M.relic + 1}` };
    case 'climb': case 'intercept': return carrier;
    case 'dock': return { pos: space.dockWorld(), label: 'DOCK', space: true };
    case 'depart': return { pos: space.mouthWorld(150), label: 'EXIT', space: true };
    case 'return': return pad;
    default: return null;
  }
}

const _p = new THREE.Vector3();
function updateMarker() {
  const el = $('marker');
  const tg = $('hud').classList.contains('hidden') ? null : missionTarget();
  if (!tg) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  _p.copy(tg.pos).project(camera);
  const behind = _p.z > 1;
  let x = _p.x, y = _p.y;
  if (behind) { x = -x; y = -y; }
  const off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.88;
  if (off) { const k = Math.min(0.92 / Math.max(Math.abs(x), 1e-6), 0.88 / Math.max(Math.abs(y), 1e-6)); x *= k; y *= k; }
  el.style.left = `${(x * 0.5 + 0.5) * innerWidth}px`;
  el.style.top = `${(-y * 0.5 + 0.5) * innerHeight}px`;
  el.classList.toggle('edge', off);
  const d = S.pos.distanceTo(tg.pos);
  const close = -S.vel.dot(_p.copy(tg.pos).sub(S.pos).normalize());
  $('mk-label').textContent = tg.label;
  $('mk-dist').textContent = `${d > 1000 ? (d / 1000).toFixed(1) + ' km' : d.toFixed(0) + ' m'}${tg.space ? ` · ${close >= 0 ? '▼' : '▲'}${Math.abs(close).toFixed(close < 20 ? 1 : 0)} m/s` : ''}`;
  el.classList.toggle('fast', !!tg.space && d < 2000 && close > Math.max(3, d / 12));
}

// ---------------------------------------------------------------- main loop
let lastFrame = performance.now();
const dbg = { timeScale: 1, maxDt: 0.1 };   // test hook: run the sim faster than real time
let simT = 0;
function loop(now = performance.now()) {
  requestAnimationFrame(loop);
  const dt = Math.min(Math.max(now - lastFrame, 0) / 1000, dbg.maxDt) * dbg.timeScale;
  lastFrame = now;
  const sub = paused ? 0 : Math.ceil(dt / (1 / 120));
  for (let i = 0; i < sub; i++) {
    const h = dt / sub; simT += h;
    if (demo) demo.update(h);
    step(h, simT);
    if (ap && ap.done) { ap = null; }
  }
  if (!paused) updateMission(dt);
  updateVisuals(paused ? 0 : dt, simT);
  updateCamera(dt);
  world.update(simT, S.pos, S.space, camera.position);
  space.update(simT, camera.position);
  updateMarker();
  audio.update(S, camMode);
  updateHud(dt);
  renderer.render(scene, camera);
}

// debug hook for automated checks
// advance the simulation synchronously (fixed 1/60 s steps), independent of rendering
function advance(seconds, h = 1 / 60) {
  const n = Math.round(seconds / h);
  for (let i = 0; i < n; i++) {
    simT += h;
    if (demo) demo.update(h);
    step(h, simT);
    if (ap && ap.done) ap = null;
    updateMission(h);
    if (i % 6 === 0) updateVisuals(h * 6, simT);
  }
}
window.__gs = { dbg, S, M, relicDelivered: () => relicDelivered(), get trophies() { return trophies; }, space, world, resetSample: () => resetSample(), setCamera, advance, renderOnce() { updateVisuals(1 / 60, simT); updateCamera(1); world.update(simT, S.pos, S.space, camera.position); space.update(simT, camera.position); updateMarker(); updateHud(1); renderer.render(scene, camera); }, startAutoDock, startAutoland, get controls() { return controls; }, act, scenario, toggle, startMission, get robot() { return robot; }, get sample() { return sample; }, ship, scene, camera, get model() { return model; }, get mixer() { return mixer; }, flames, get actions() { return actions; }, get ap() { return ap; }, get demo() { return demo; }, get machCone() { return machCone; } };
