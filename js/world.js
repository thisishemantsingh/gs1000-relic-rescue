// Planet surface, sky, landing pad and scenery for the GS1000 simulator.
import * as THREE from 'three';

function noiseCanvas(size, base, spread, seed = 1, scales = [64, 16, 4]) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  let s = seed * 9301;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const grids = scales.map((cell) => {
    const n = Math.ceil(size / cell) + 1;
    return { cell, n, v: Array.from({ length: n * n }, rnd) };
  });
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0, w = 0, amp = 1;
      for (const gr of grids) {
        const fx = x / gr.cell, fy = y / gr.cell;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = smooth(fx - ix), ty = smooth(fy - iy);
        const n = gr.n - 1;
        const at = (a, b) => gr.v[(b % n) * gr.n + (a % n)];
        const a = at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx;
        const b = at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx;
        v += (a * (1 - ty) + b * ty) * amp; w += amp; amp *= 0.55;
      }
      v /= w;
      const i = (y * size + x) * 4;
      img.data[i] = base[0] + (v - 0.5) * spread[0];
      img.data[i + 1] = base[1] + (v - 0.5) * spread[1];
      img.data[i + 2] = base[2] + (v - 0.5) * spread[2];
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Relic sites, collected in this order. Site 0 is the home GS pad.
export const RELIC_SITES = [
  { name: 'GS PAD', x: 0, z: 0, kind: 'home' },
  { name: 'PILLAR GARDEN', x: 2600, z: -1900, kind: 'pillars' },
  { name: 'TWIN WALLS', x: -3300, z: 2300, kind: 'walls' },
  { name: 'STONE ARCH', x: 4700, z: 4100, kind: 'arch' },
  { name: 'SPIRE FOREST', x: -5200, z: -3500, kind: 'spires' },
  { name: 'BROKEN RING', x: 1300, z: 7100, kind: 'ring' },
  { name: 'MONOLITH GATE', x: -7000, z: 5600, kind: 'gate' },
  { name: 'CRATER RIM', x: 7400, z: -5200, kind: 'crater' },
];

// Planet curvature (visual only): everything on the surface drops by d²/2R with
// distance d from the camera, so the horizon curves away like a real planet.
const PLANET_R = 60000;
const curveU = { uCamXZ: { value: new THREE.Vector2() }, uCurve: { value: 1 / (2 * PLANET_R) } };
export const planetDrop = (dx, dz) => (dx * dx + dz * dz) * curveU.uCurve.value;
function curveMaterial(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, curveU);
    sh.vertexShader = 'uniform vec2 uCamXZ;\nuniform float uCurve;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 cwp = modelMatrix * mvPosition;
      vec2 cdx = cwp.xz - uCamXZ;
      cwp.y -= dot(cdx, cdx) * uCurve;
      mvPosition = viewMatrix * cwp;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'planet-curve';
  return m;
}

export function buildWorld(scene, renderer) {
  const world = { beacons: [], padLights: [] };

  // ---- sky dome (twilight gradient + stars)
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: new THREE.Vector3(-0.55, 0.22, -0.8).normalize() }, uSpace: { value: 0 }, uDay: { value: 0 }, uNight: { value: 0 } },
    vertexShader: `varying vec3 vDirV; void main(){ vDirV = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `
      varying vec3 vDirV; uniform vec3 sunDir; uniform float uSpace; uniform float uDay; uniform float uNight;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        vec3 vDir = normalize(vDirV);   // re-normalise per pixel: interpolation shortens it and the sun glow showed the sphere's facets
        float h = clamp(vDir.y, -0.2, 1.0);
        // twilight palette, blended to day and to night by the time of day
        vec3 zenith = mix(mix(vec3(0.012, 0.018, 0.06), vec3(0.16, 0.26, 0.52), uDay), vec3(0.002, 0.003, 0.01), uNight);
        vec3 mid = mix(mix(vec3(0.07, 0.07, 0.17), vec3(0.42, 0.48, 0.68), uDay), vec3(0.006, 0.008, 0.022), uNight);
        vec3 horizon = mix(mix(vec3(0.62, 0.33, 0.24), vec3(0.86, 0.66, 0.52), uDay), vec3(0.03, 0.025, 0.045), uNight);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.18, h));
        col = mix(col, zenith, smoothstep(0.15, 0.7, h));
        float sd = max(dot(vDir, sunDir), 0.0);
        col += (vec3(1.0, 0.55, 0.3) * pow(sd, 18.0) * 0.7 * (1.0 - 0.5 * uDay) + vec3(1.0,0.85,0.7) * pow(sd, 900.0) * 6.0) * (1.0 - uNight);
        vec3 q = floor(vDir * 420.0);
        float st = step(0.9965, hash(q)) * smoothstep(0.08, 0.45, h) * (1.0 - 0.97 * uDay) * (1.0 + 0.8 * uNight);
        col += st * vec3(0.9, 0.95, 1.0) * hash(q + 3.1);
        // gas-giant moon: a lit sphere with cloud bands, a terminator and a thin atmosphere rim
        vec3 md = normalize(vec3(0.45, 0.42, 0.78));
        vec3 mu = normalize(cross(md, vec3(0.0, 1.0, 0.0))), mv = cross(mu, md);
        vec2 mp = vec2(dot(vDir, mu), dot(vDir, mv)) / 0.085;
        float mr2 = dot(mp, mp);
        float mIn = (dot(vDir, md) > 0.0) ? 1.0 - smoothstep(0.96, 1.0, mr2) : 0.0;
        vec3 mn = normalize(mp.x * mu + mp.y * mv - sqrt(max(1.0 - mr2, 0.0)) * md);
        float lat = dot(mn, normalize(mv + 0.25 * mu));
        float bands = 0.5 + 0.5 * sin(lat * 19.0 + sin(lat * 7.0) * 1.6);
        vec3 surf = mix(vec3(0.62, 0.42, 0.3), vec3(0.9, 0.78, 0.62), bands);
        float lit = smoothstep(-0.08, 0.35, dot(mn, sunDir));
        vec3 moonCol = surf * (0.04 + 0.96 * lit) * (0.55 + 0.45 * sqrt(max(1.0 - mr2, 0.0)));
        float rim = (dot(vDir, md) > 0.0) ? exp(-abs(sqrt(mr2) - 1.0) * 28.0) * (0.15 + 0.85 * lit) : 0.0;
        col = mix(col, moonCol, mIn) + vec3(0.9, 0.6, 0.4) * rim * 0.18;
        // orbit: black sky, dense stars and a faint galactic band above a dark planet with a blue limb
        if (uSpace > 0.0) {
          vec3 sp = vec3(0.0, 0.0, 0.006);
          vec3 q2 = floor(vDir * 700.0);
          float st2 = step(0.993, hash(q2)) * hash(q2 + 7.7);
          float band = exp(-pow(dot(vDir, normalize(vec3(0.3, 0.8, -0.5))) * 3.2, 2.0));
          sp += vec3(0.05, 0.045, 0.06) * band * (0.5 + hash(floor(vDir * 90.0)) * 0.5);
          sp += st2 * vec3(0.85, 0.9, 1.0) * 1.3 + st * vec3(1.0);
          sp += vec3(1.0,0.85,0.7) * pow(sd, 1400.0) * 8.0 + vec3(1.0, 0.8, 0.6) * pow(sd, 60.0) * 0.25;
          sp = mix(sp, moonCol, mIn) + vec3(0.9, 0.6, 0.4) * rim * 0.25;
          float below = smoothstep(0.0, -0.02, vDir.y);
          vec3 planet = vec3(0.075, 0.05, 0.045);
          sp = mix(sp, planet, below);
          sp += vec3(0.35, 0.55, 1.0) * exp(-abs(vDir.y + 0.004) * 55.0) * 0.55;
          col = mix(col, sp, uSpace);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 24), skyMat);
  sky.renderOrder = -1;
  scene.add(sky);
  world.sky = sky;

  // environment reflections from the sky
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
  const fill = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8), new THREE.MeshBasicMaterial({ color: 0x6a4c40 }));
  fill.position.set(0, -6, 0); fill.scale.set(9, 1, 9); envScene.add(fill);
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.9;

  scene.fog = new THREE.FogExp2(0x5a3a36, 0.000085);

  // ---- lights
  const sun = new THREE.DirectionalLight(0xffd9b8, 2.6);
  sun.position.set(-550, 220, -800).normalize().multiplyScalar(120);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  world.sun = sun;
  const hemi = new THREE.HemisphereLight(0x6f7fb8, 0x4a2f25, 0.55);
  scene.add(hemi);

  // ---- ground
  const gtex = new THREE.CanvasTexture(noiseCanvas(512, [118, 86, 70], [90, 70, 60], 3, [128, 32, 8, 2]));
  gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping; gtex.repeat.set(1800, 1800);
  gtex.colorSpace = THREE.SRGBColorSpace; gtex.anisotropy = 8;
  const dtex = new THREE.CanvasTexture(noiseCanvas(512, [128, 128, 128], [200, 200, 200], 7, [32, 8, 2]));
  dtex.wrapS = dtex.wrapT = THREE.RepeatWrapping; dtex.repeat.set(1800, 1800);
  const GROUND = 120000;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND, 240, 240),
    curveMaterial(new THREE.MeshStandardMaterial({ map: gtex, bumpMap: dtex, bumpScale: 0.6, roughness: 0.95, metalness: 0 })));
  ground.frustumCulled = false;
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // large-scale albedo variation
  const big = new THREE.CanvasTexture(noiseCanvas(256, [128, 128, 128], [140, 130, 120], 11, [64, 32, 16]));
  big.colorSpace = THREE.SRGBColorSpace; big.wrapS = big.wrapT = THREE.RepeatWrapping;
  const overlay = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND, 240, 240), curveMaterial(new THREE.MeshBasicMaterial({
    map: big, transparent: true, opacity: 0.28, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false })));
  overlay.frustumCulled = false;
  overlay.rotation.x = -Math.PI / 2; overlay.position.y = -0.02;
  scene.add(overlay);

  // ---- landing pad (approach from -Z)
  const pad = new THREE.Group();
  const padTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#2a2d33'; g.fillRect(0, 0, 1024, 1024);
    g.strokeStyle = '#3a3e46'; g.lineWidth = 3;
    for (let i = 0; i < 1024; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 1024); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(1024, i); g.stroke(); }
    g.strokeStyle = '#e8e2d0'; g.lineWidth = 18;
    g.beginPath(); g.arc(512, 512, 330, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 8; g.beginPath(); g.arc(512, 512, 450, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#e8e2d0'; g.font = 'bold 230px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('GS', 512, 512);
    g.fillStyle = '#ffb547';
    for (let k = 0; k < 4; k++) { g.save(); g.translate(512, 512); g.rotate(k * Math.PI / 2); g.fillRect(-14, -500, 28, 70); g.restore(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(14, 14.6, 0.5, 64),
    [new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.7, metalness: 0.3 }),
     new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.75, metalness: 0.1 }),
     new THREE.MeshStandardMaterial({ color: 0x24262b })]);
  deck.position.y = -0.25 + 0.03;     // deck top 3 cm above ground level deck.receiveShadow = true; deck.castShadow = true;
  pad.add(deck);
  // edge lights
  const lightGeo = new THREE.SphereGeometry(0.13, 10, 8);
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * Math.PI * 2;
    const m = new THREE.Mesh(lightGeo, new THREE.MeshBasicMaterial({ color: 0x38e6ff }));
    m.position.set(Math.cos(a) * 14.2, 0.06, Math.sin(a) * 14.2);
    pad.add(m); world.padLights.push(m);
  }
  // approach strobe line along -Z
  for (let i = 1; i <= 24; i++) {
    const m = new THREE.Mesh(lightGeo, new THREE.MeshBasicMaterial({ color: 0xffb547 }));
    m.position.set(0, 0.08, -15 - i * 9); m.scale.setScalar(1.6);
    pad.add(m); world.beacons.push(m);
  }
  // beacon masts
  for (const [x, z] of [[18, 18], [-18, 18], [18, -18], [-18, -18]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 7, 8), new THREE.MeshStandardMaterial({ color: 0x40444c, metalness: 0.6, roughness: 0.4 }));
    mast.position.set(x, 3.5, z); mast.castShadow = true; pad.add(mast);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
    lamp.position.set(x, 7.1, z); pad.add(lamp); world.beacons.push(lamp);
  }
  // far-visibility: constant-size glow sprites on the mast lamps and pad rim, a light beam and floodlights
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  world.glowTex = glowTex;
  world.farGlows = [];
  const farGlow = (x, y, z, color, size, kind) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
    sp.position.set(x, y, z); sp.scale.setScalar(size); pad.add(sp);
    world.farGlows.push({ sp, size, kind });
  };
  for (const [x, z] of [[18, 18], [-18, 18], [18, -18], [-18, -18]]) farGlow(x, 7.1, z, 0xff3b30, 0.05, 'mast');
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; farGlow(Math.cos(a) * 14.2, 0.3, Math.sin(a) * 14.2, 0x38e6ff, 0.03, 'rim'); }
  farGlow(0, 1.5, 0, 0x38e6ff, 0.07, 'core');
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uOpacity: { value: 1 }, uColor: { value: new THREE.Color(0.35, 0.85, 1.0) } },
    vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main(){ vH = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform float uOpacity; uniform vec3 uColor; varying float vH; varying vec3 vN; varying vec3 vV;
      #include <logdepthbuf_pars_fragment>
      void main(){
      #include <logdepthbuf_fragment>
      float edge = pow(abs(dot(vN, vV)), 1.5);
      float a = edge * pow(1.0 - vH, 1.6) * uOpacity * 0.8;
      gl_FragColor = vec4(uColor * a, a); }`,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(6, 2.5, 900, 24, 1, true), beamMat);
  beam.position.y = 450; pad.add(beam);
  world.padBeam = beam;
  for (const [x, z] of [[18, 18], [-18, 18], [18, -18], [-18, -18]]) {      // mast floodlights onto the deck
    const fl = new THREE.SpotLight(0xdff3ff, 160, 60, 0.75, 0.6, 1.5);
    fl.position.set(x * 0.98, 6.8, z * 0.98); fl.target.position.set(0, 0, 0);
    pad.add(fl, fl.target);
  }
  const padGlow = new THREE.PointLight(0x38e6ff, 25, 40, 2);
  padGlow.position.set(0, 3, 0); pad.add(padGlow);
  scene.add(pad);
  world.pad = pad;

  // ---- scenery: rocks + mesas give speed and scale cues
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = curveMaterial(new THREE.MeshStandardMaterial({ color: 0x6b4a3c, roughness: 0.95, flatShading: true }));
  const nearSite = (x, z, r) => RELIC_SITES.some((st) => Math.hypot(x - st.x, z - st.z) < r);
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 1400);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
  let seed = 42; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < rocks.count; i++) {
    const r = 40 + Math.pow(rnd(), 0.6) * 9000, a = rnd() * Math.PI * 2;
    v.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    let s = 0.4 + Math.pow(rnd(), 4) * (r < 200 ? 3 : 18);
    if (nearSite(v.x, v.z, 110)) s = 0.001;            // keep landing sites clear
    sv.set(s * (0.8 + rnd() * 0.6), s * (0.4 + rnd() * 0.5), s * (0.8 + rnd() * 0.6));
    v.y = sv.y * 0.3;
    e.set(rnd() * 3, rnd() * 3, rnd() * 3); q.setFromEuler(e);
    m4.compose(v, q, sv); rocks.setMatrixAt(i, m4);
  }
  rocks.castShadow = true; rocks.receiveShadow = true; rocks.frustumCulled = false;
  scene.add(rocks);
  // ---- mountains: flat-topped mesas. Their outline wobbles with angle (and a
  // little with height) through one smooth function, so duplicated seam/cap
  // vertices move together (no cracks) and the same function gives solid
  // collisions and landable tops.
  const mesaMat = curveMaterial(new THREE.MeshStandardMaterial({ color: 0x7a4d3b, roughness: 1, flatShading: true }));
  world.mesas = [];
  const BASE_Y = -2;
  const addMesa = (x, z, h, rb, rt, sides, wob) => {
    const m = { x, z, h, rb, rt, sides, wob, top: BASE_Y + h, inner: Math.cos(Math.PI / sides) };
    m.fn = (a, yf) => 1 + wob[0] * Math.sin(3 * a + wob[1] + yf * 1.3) + wob[2] * Math.sin(5 * a + wob[3] - yf * 2.1);
    const g = new THREE.CylinderGeometry(rt, rb, h, sides, 3);
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const vx = pos.getX(k), vz = pos.getZ(k);
      if (vx * vx + vz * vz < 1e-6) continue;
      const f = m.fn(Math.atan2(vz, vx), (pos.getY(k) + h / 2) / h);
      pos.setX(k, vx * f); pos.setZ(k, vz * f);
    }
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mesaMat);
    mesh.position.set(x, BASE_Y + h / 2, z);
    mesh.frustumCulled = false; mesh.receiveShadow = true;
    scene.add(mesh);
    m.mesh = mesh;
    world.mesas.push(m);
    return m;
  };
  // the highest mountain: K8's summit (taller than any other mesa)
  const SUMMIT = { x: -1500, z: 3900 };
  world.summitMesa = addMesa(SUMMIT.x, SUMMIT.z, 960, 720, 270, 13, [0.05, 0.7, 0.03, 2.1]);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 3500 + rnd() * 14000;
    const h = 120 + rnd() * 600, w = 300 + rnd() * 1300;
    const rt = w * (0.55 + rnd() * 0.2), sides = 9 + Math.floor(rnd() * 5);
    const wob = [0.05 + rnd() * 0.07, rnd() * 6, 0.03 + rnd() * 0.05, rnd() * 6];
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (nearSite(x, z, w + 900) || Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < w * 1.2 + 720 + 500) continue;
    addMesa(x, z, h, w, rt, sides, wob);
  }
  // radius of a mesa's outline at angle a and height y (polygon facets averaged in)
  const mesaR = (m, a, y) => {
    const yf = THREE.MathUtils.clamp((y - BASE_Y) / m.h, 0, 1);
    return THREE.MathUtils.lerp(m.rb, m.rt, yf) * m.fn(a, yf) * (1 + m.inner) / 2;
  };
  // ground height under (x, z): a mesa top, else the plain (0)
  world.groundAt = (x, z) => {
    for (const m of world.mesas) {
      const dx = x - m.x, dz = z - m.z;
      if (Math.abs(dx) > m.rt * 1.3 || Math.abs(dz) > m.rt * 1.3) continue;
      if (Math.hypot(dx, dz) < m.rt * m.fn(Math.atan2(dz, dx), 1) * m.inner) return m.top;
    }
    return 0;
  };
  // highest terrain within radius rad of (x, z) — autopilots use it to stay clear
  world.heightNear = (x, z, rad) => {
    let h = 0;
    for (const m of world.mesas) if (Math.hypot(x - m.x, z - m.z) < m.rb * 1.2 + rad) h = Math.max(h, m.top);
    return h;
  };

  // ---- relic sites: landing pads ringed by huge obstacles
  world.obstacles = [];          // { x, z, r, h } vertical cylinders, or { box: Box3 } in world space
  world.sites = [];
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8a5a45, roughness: 0.95, flatShading: true });
  const darkStone = new THREE.MeshStandardMaterial({ color: 0x5e3d31, roughness: 1, flatShading: true });
  let sseed = 7; const srnd = () => ((sseed = (sseed * 16807) % 2147483647) / 2147483647);
  const sitePadTex = (label) => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#2b2a2e'; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = '#ffb547'; g.lineWidth = 14; g.beginPath(); g.arc(256, 256, 200, 0, Math.PI * 2); g.stroke();
    g.setLineDash([26, 18]); g.lineWidth = 6; g.beginPath(); g.arc(256, 256, 238, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#ffb547'; g.font = 'bold 150px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 256, 262);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  };
  const addPillar = (grp, st, x, z, r, h, mat = stoneMat, sides = 8) => {
    const geo = new THREE.CylinderGeometry(r * (0.75 + srnd() * 0.15), r, h, sides, 4);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) { const f = 0.9 + srnd() * 0.2; pos.setX(k, pos.getX(k) * f); pos.setZ(k, pos.getZ(k) * f); }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.position.set(x, h / 2, z); m.rotation.y = srnd() * 6; m.castShadow = true; m.receiveShadow = true;
    grp.add(m);
    world.obstacles.push({ x: st.x + x, z: st.z + z, r, h });
    return h;
  };
  const addBlock = (grp, st, x0, y0, z0, x1, y1, z1, mat = stoneMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.castShadow = true; m.receiveShadow = true; grp.add(m);
    world.obstacles.push({ box: new THREE.Box3(new THREE.Vector3(st.x + x0, y0, st.z + z0), new THREE.Vector3(st.x + x1, y1, st.z + z1)) });
    return y1;
  };
  const glowTexS = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(g.canvas);
  })();
  RELIC_SITES.forEach((st, i) => {
    if (st.kind === 'home') { world.sites.push({ ...st, group: pad, clearAlt: 0, beam: null, glow: null, home: true }); return; }
    const grp = new THREE.Group(); grp.position.set(st.x, 0, st.z); scene.add(grp);
    // pad deck with its number, amber rim lights
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(12, 12.6, 0.5, 48),
      [new THREE.MeshStandardMaterial({ color: 0x26262a, roughness: 0.7, metalness: 0.3 }),
       new THREE.MeshStandardMaterial({ map: sitePadTex(`R${i + 1}`), roughness: 0.75 }),
       new THREE.MeshStandardMaterial({ color: 0x26262a })]);
    deck.position.y = -0.25 + 0.03; deck.receiveShadow = true; grp.add(deck);
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2;
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb547 }));
      l.position.set(Math.cos(a) * 12.3, 0.08, Math.sin(a) * 12.3); grp.add(l);
    }
    let top = 0;
    const ring = (n, r0, r1, rr0, rr1, h0, h1, mat) => {
      for (let k = 0; k < n; k++) {
        const a = (k + srnd() * 0.5) / n * Math.PI * 2, r = r0 + srnd() * (r1 - r0);
        top = Math.max(top, addPillar(grp, st, Math.cos(a) * r, Math.sin(a) * r, rr0 + srnd() * (rr1 - rr0), h0 + srnd() * (h1 - h0), mat));
      }
    };
    switch (st.kind) {
      case 'pillars': ring(7, 30, 46, 5, 8, 110, 200); ring(5, 55, 75, 3, 5, 20, 60, darkStone); break;
      case 'walls':   // land in a corridor between two cliff walls; open to north and south
        top = Math.max(addBlock(grp, st, -32, 0, -80, -22, 170, 80), addBlock(grp, st, 22, 0, -80, 32, 150, 80));
        addBlock(grp, st, -22, 0, -80, -14, 40, -60, darkStone); addBlock(grp, st, 14, 0, 55, 22, 55, 75, darkStone);
        break;
      case 'arch':    // a stone arch just south of the pad: fly through it or over it
        top = Math.max(addBlock(grp, st, -34, 0, -40, -24, 120, -28), addBlock(grp, st, 24, 0, -40, 34, 120, -28), addBlock(grp, st, -34, 108, -40, 34, 126, -28));
        ring(4, 45, 60, 4, 6, 50, 90);
        break;
      case 'spires': ring(16, 22, 75, 1.8, 3.4, 60, 170, darkStone); break;
      case 'ring':    // broken ring of tall standing stones
        for (let k = 0; k < 11; k++) {
          if (k === 3 || k === 8) continue;
          const a = k / 11 * Math.PI * 2, r = 38, h = 60 + srnd() * 90;
          addPillar(grp, st, Math.cos(a) * r, Math.sin(a) * r, 5.5, h, stoneMat, 4); top = Math.max(top, h);
        }
        break;
      case 'gate':    // two monoliths with a lintel just north of the pad
        top = Math.max(addBlock(grp, st, -30, 0, 28, -20, 190, 36), addBlock(grp, st, 20, 0, 28, 30, 190, 36), addBlock(grp, st, -30, 178, 28, 30, 192, 36, darkStone));
        ring(3, 50, 65, 6, 9, 80, 140);
        break;
      case 'crater':  // a rim of boulders with three tall pillars inside
        for (let k = 0; k < 18; k++) {
          const a = k / 18 * Math.PI * 2, r = 58 + srnd() * 8, rr = 7 + srnd() * 7;
          const b = new THREE.Mesh(new THREE.DodecahedronGeometry(rr, 0), darkStone);
          b.position.set(Math.cos(a) * r, rr * 0.5, Math.sin(a) * r); b.scale.y = 0.9 + srnd() * 0.6; b.rotation.set(srnd() * 3, srnd() * 3, 0);
          b.castShadow = true; grp.add(b);
          world.obstacles.push({ x: st.x + b.position.x, z: st.z + b.position.z, r: rr * 0.85, h: rr * 1.3 });
        }
        ring(3, 28, 36, 5, 7, 120, 160);
        break;
    }
    // far-visibility: beacon beam (only for the active target) and a constant-size glow
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(6, 2.5, 900, 24, 1, true), beamMat.clone());
    beam.material.uniforms = { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.72, 0.28) } };
    beam.position.y = 450; beam.visible = false; grp.add(beam);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexS, color: 0xffb547, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
    glow.position.y = top + 8; glow.scale.setScalar(0.03); glow.visible = false; grp.add(glow);
    world.sites.push({ ...st, group: grp, clearAlt: top + 35, beam, glow });
  });
  world.targetSite = -1;
  world.setTargetSite = (i, done = 0) => {
    world.targetSite = i;
    world.sites.forEach((st, k) => {
      if (!st.beam) return;
      st.beam.visible = k === i;
      st.glow.visible = k === i || k >= done;
      st.glow.material.color.setHex(k === i ? 0xffb547 : k < done ? 0x555555 : 0x8a6a40);
    });
  };
  world.nearestPad = (x, z) => Math.min(world.sites.reduce((b, st) => Math.min(b, Math.hypot(x - st.x, z - st.z)), Infinity),
    world.summitSpot ? Math.hypot(x - world.summitSpot.x, z - world.summitSpot.z) : Infinity);
  // ship (sphere) against the obstacles: pushes it out and bounces it, returns the impact speed
  const _cp = new THREE.Vector3(), _n = new THREE.Vector3();
  world.collide = (pos, vel, r) => {
    let impact = 0;
    for (const o of world.obstacles) {
      if (o.box) {
        const b = o.box;
        if (pos.x < b.min.x - r || pos.x > b.max.x + r || pos.z < b.min.z - r || pos.z > b.max.z + r || pos.y > b.max.y + r) continue;
        _cp.set(THREE.MathUtils.clamp(pos.x, b.min.x, b.max.x), THREE.MathUtils.clamp(pos.y, b.min.y, b.max.y), THREE.MathUtils.clamp(pos.z, b.min.z, b.max.z));
      } else {
        const dx = pos.x - o.x, dz = pos.z - o.z;
        if (Math.abs(dx) > o.r + r || Math.abs(dz) > o.r + r || pos.y > o.h + r) continue;
        const d = Math.hypot(dx, dz);
        const k = d > o.r ? o.r / d : 1;
        _cp.set(o.x + dx * k, THREE.MathUtils.clamp(pos.y, 0, o.h), o.z + dz * k);
      }
      _n.subVectors(pos, _cp);
      let dist = _n.length();
      if (dist >= r) continue;
      if (dist < 1e-4) {                                   // centre inside: leave sideways (or upward over a box top)
        if (o.box) _n.set(0, 1, 0); else _n.set(pos.x - o.x, 0, pos.z - o.z).normalize();
        dist = 0;
      } else _n.divideScalar(dist);
      pos.addScaledVector(_n, r - dist);
      const vn = vel.dot(_n);
      if (vn < 0) { impact = Math.max(impact, -vn); vel.addScaledVector(_n, -1.35 * vn); vel.multiplyScalar(0.8); }
    }
    // mesas: pushed straight out from the slope; their tops are ground (see groundAt)
    for (const m of world.mesas) {
      const dx = pos.x - m.x, dz = pos.z - m.z;
      if (Math.abs(dx) > m.rb * 1.25 + r || Math.abs(dz) > m.rb * 1.25 + r || pos.y > m.top + r) continue;
      const d = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
      const R = mesaR(m, a, Math.min(pos.y, m.top));
      if (d >= R + r) continue;
      const Rtop = m.rt * m.fn(a, 1) * m.inner;
      if (d < Rtop && pos.y > m.top - 40) continue;          // above the top: that is a landing, not a wall
      _n.set(dx, 0, dz).divideScalar(Math.max(d, 1e-3));
      pos.x = m.x + _n.x * (R + r); pos.z = m.z + _n.z * (R + r);
      const vn = vel.dot(_n);
      if (vn < 0) { impact = Math.max(impact, -vn); vel.addScaledVector(_n, -1.35 * vn); vel.multiplyScalar(0.8); }
    }
    return impact;
  };

  const fogAir = new THREE.Color(0x5a3a36), fogSpace = new THREE.Color(0x150d0b);
  const fogDay = new THREE.Color(0x9c7f72), fogNight = new THREE.Color(0x07070d), fogNow = new THREE.Color();
  // ---- day / night: the sun circles through the sky every DAY_LEN seconds (~67 min; sunset ~15 min after midday)
  const DAY_LEN = 4000, SUN_AZ = new THREE.Vector3(-0.55, 0, -0.8).normalize(), MOON_DIR = new THREE.Vector3(0.45, 0.42, 0.78).normalize();
  const sunCol = new THREE.Color(), sunLow = new THREE.Color(0xff9a60), sunHigh = new THREE.Color(0xfff1e2), moonCol = new THREE.Color(0x9fb4ff);
  const lightDir = new THREE.Vector3();
  world.dayPhase = 0;                     // starts at midday; sunset comes ~15 minutes into play
  world.dayRate = 1;                      // 0 freezes the cycle
  let lastT = null;
  world.update = (t, shipPos, space = 0, camPos = shipPos) => {
    curveU.uCamXZ.value.set(camPos.x, camPos.z);
    for (const st of world.sites) st.group.position.y = -planetDrop(st.x - camPos.x, st.z - camPos.z);
    for (const st of world.sites) {
      if (!st.beam || !st.beam.visible) continue;
      const d = Math.hypot(shipPos.x - st.x, shipPos.z - st.z, shipPos.y);
      st.beam.material.uniforms.uOpacity.value = THREE.MathUtils.smoothstep(d, 80, 500) * (1 - space) * (0.8 + 0.2 * Math.sin(t * 2));
    }
    const dt = lastT === null ? 0 : THREE.MathUtils.clamp(t - lastT, 0, 1); lastT = t;
    world.dayPhase = (world.dayPhase + dt * world.dayRate / DAY_LEN) % 1;
    const elev = 0.75 * Math.cos(world.dayPhase * Math.PI * 2) - 0.12;          // sun elevation (rad)
    const sunDir = skyMat.uniforms.sunDir.value.copy(SUN_AZ).multiplyScalar(Math.cos(elev)).setY(Math.sin(elev)).normalize();
    const day = THREE.MathUtils.smoothstep(elev, 0.08, 0.45), night = THREE.MathUtils.smoothstep(-elev, 0.04, 0.22);
    world.day = day; world.night = night; world.sunElev = elev;
    skyMat.uniforms.uDay.value = day; skyMat.uniforms.uNight.value = night;
    skyMat.uniforms.uSpace.value = space;
    fogNow.copy(fogAir).lerp(fogDay, day).lerp(fogNight, night);
    scene.fog.color.copy(fogNow).lerp(fogSpace, space);
    // sunlight by day, a dim blue moonlight by night (in orbit the sun always shines)
    const sunK = THREE.MathUtils.smoothstep(elev, -0.06, 0.25), moonK = THREE.MathUtils.smoothstep(-elev, 0.06, 0.3);
    const lit = Math.max(sunK, space);
    if (sunK > 0 || space > 0.5) {
      lightDir.copy(space > 0.5 ? SUN_AZ.clone().setY(0.4).normalize() : sunDir);
      sunCol.copy(sunLow).lerp(sunHigh, THREE.MathUtils.smoothstep(elev, 0.05, 0.6));
      sun.color.copy(sunCol); sun.intensity = 2.6 * lit * (0.75 + 0.35 * day);
    } else {
      lightDir.copy(MOON_DIR);
      sun.color.copy(moonCol); sun.intensity = 0.4 * moonK;
    }
    const amb = THREE.MathUtils.lerp(1, 0.22, night * (1 - space));
    hemi.intensity = (0.55 + 0.25 * day * (1 - space)) * amb - 0.3 * space;
    scene.environmentIntensity = (0.9 + 0.3 * day * (1 - space)) * amb - 0.45 * space;
    // move the tiled ground with the ship (snapped to one texture tile so it never swims)
    const tile = GROUND / 1800;
    const gx = Math.round(shipPos.x / tile) * tile, gz = Math.round(shipPos.z / tile) * tile;
    ground.position.set(gx, -0.05, gz); overlay.position.set(gx, -0.02, gz);   // ground layers sit below the pad deck (no z-fighting)
    big.offset.set(gx / GROUND, -gz / GROUND);     // pattern stays put on the ground (no jump when re-centring)
    // keep shadows around the ship
    sun.target.position.copy(shipPos);
    sun.position.copy(shipPos).addScaledVector(lightDir, 150);
    sky.position.copy(shipPos).setY(0);
    const blink = (Math.sin(t * 3) > 0.6) ? 1 : 0.15;
    world.beacons.forEach((b, i) => {
      const on = i < 24 ? ((Math.floor(t * 12) % 24) === 23 - i ? 1 : 0.12) : blink;
      b.material.color.setScalar(0).add(new THREE.Color(i < 24 ? 0xffb547 : 0xff3b30).multiplyScalar(on));
    });
    const pulse = 0.55 + 0.45 * Math.sin(t * 2);
    // far-visibility glows fade in with distance from the pad; the beam fades out close up and in orbit
    const dPad = Math.hypot(shipPos.x, shipPos.y, shipPos.z);
    const far = THREE.MathUtils.smoothstep(dPad, 120, 600);
    for (const g of world.farGlows) {
      const k = g.kind === 'mast' ? blink : g.kind === 'rim' ? pulse : 0.75 + 0.25 * pulse;
      g.sp.visible = far > 0.01;
      g.sp.material.opacity = far * k;
    }
    beamMat.uniforms.uOpacity.value = THREE.MathUtils.smoothstep(dPad, 60, 400) * (1 - space);
    world.padLights.forEach((l) => l.material.color.setRGB(0.22 * pulse, 0.9 * pulse, pulse));
  };
  return world;
}
