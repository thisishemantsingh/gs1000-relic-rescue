// K8's summit camp on top of the highest mountain: two camp chairs, a campfire
// that comes alive at night (smoke by day), a beach umbrella, a cooler of cold
// ones, a telescope, a sign, a lantern-ringed landing spot and K8 himself —
// the robot that holds Hemant Singh's consciousness. Shooting stars streak
// across the night sky.
import * as THREE from 'three';
import { buildRobot } from './robot.js';
import { planetDrop } from './world.js';

const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})();
const smokeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})();
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, flatShading: true, ...o });

export function buildCamp(scene, world) {
  const M = world.summitMesa;
  // the camp sits toward the sunset side of the summit, chairs facing the sunset
  const SUN_AZ = new THREE.Vector3(-0.55, 0, -0.8).normalize();
  const yaw = Math.atan2(SUN_AZ.x, SUN_AZ.z);
  const cx = M.x + SUN_AZ.x * M.rt * 0.66, cz = M.z + SUN_AZ.z * M.rt * 0.66;
  const top = M.top;
  const group = new THREE.Group(); group.name = 'K8_Camp';
  group.position.set(cx, top, cz); group.rotation.y = yaw;
  scene.add(group);
  const add = (geo, m, x, y, z, parent = group) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  // camp-local (x right, z toward the view) → physical world coordinates (no planet drop)
  const toWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(new THREE.Vector3(cx, top, cz));

  // ---- camp chairs (low beach chairs: seat ~0.25 m up, canvas back)
  const alu = mat(0xb9c0c7, { metalness: 0.7, roughness: 0.35 });
  const chair = (x, cloth) => {
    const c = new THREE.Group(); c.position.set(x, 0, 0); group.add(c);
    const fabric = mat(cloth, { side: THREE.DoubleSide, roughness: 0.9 });
    add(new THREE.BoxGeometry(0.5, 0.03, 0.42), fabric, 0, 0.22, 0.02, c);
    const back = add(new THREE.BoxGeometry(0.5, 0.6, 0.03), fabric, 0, 0.5, -0.24, c); back.rotation.x = -0.32;
    for (const sx of [-0.26, 0.26]) {
      add(new THREE.BoxGeometry(0.03, 0.03, 0.55), alu, sx, 0.3, 0.02, c);                         // armrest
      const l1 = add(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), alu, sx, 0.15, 0.0, c); l1.rotation.x = 0.6;
      const l2 = add(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), alu, sx, 0.15, 0.0, c); l2.rotation.x = -0.6;
    }
    return c;
  };
  chair(-0.85, 0x2e6fb0);           // K8's chair
  chair(0.85, 0xd8562b);            // the spare: K-7's
  const SEAT_H = 0.29;

  // ---- campfire: stone ring, logs, flames + light that wake up at night
  const fire = new THREE.Group(); fire.position.set(0, 0, 2.5); group.add(fire);
  const stone = mat(0x6d6a66, { roughness: 1 });
  for (let k = 0; k < 9; k++) {
    const a = k / 9 * Math.PI * 2;
    const s = add(new THREE.DodecahedronGeometry(0.16, 0), stone, Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55, fire);
    s.rotation.set(k, k * 2, 0); s.scale.y = 0.7;
  }
  const wood = mat(0x4a2e1a, { roughness: 1 });
  for (let k = 0; k < 4; k++) {
    const l = add(new THREE.CylinderGeometry(0.05, 0.06, 0.8, 6), wood, 0, 0.12, 0, fire);
    l.rotation.set(Math.PI / 2 - 0.35, k * Math.PI / 4, 0);
  }
  const embers = add(new THREE.CylinderGeometry(0.3, 0.36, 0.05, 10), new THREE.MeshStandardMaterial({ color: 0x1a0d08, emissive: 0xff4a10, emissiveIntensity: 0.6 }), 0, 0.05, 0, fire);
  const flameMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const flames = [[0xff6a1a, 0.26, 0.9], [0xffa531, 0.18, 0.7], [0xffe08a, 0.1, 0.45]].map(([c, r, h], i) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7, 1, true), flameMat(c));
    f.position.y = 0.1 + h / 2; f.userData = { h, ph: i * 1.7 }; fire.add(f); return f;
  });
  const tongues = [0, 1, 2, 3].map((k) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 5, 1, true), flameMat(0xff8a2a));
    f.userData = { a: k * Math.PI / 2 + 0.4, ph: k * 2.3 }; fire.add(f); return f;
  });
  const fireLight = new THREE.PointLight(0xff8a3a, 0, 16, 1.6); fireLight.position.set(0, 0.8, 0); fire.add(fireLight);
  const fireGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff9a40, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  fireGlow.position.y = 0.7; fireGlow.scale.setScalar(3.2); fire.add(fireGlow);
  // constant-size beacon so the fire can be found from far away at night
  const farGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
  farGlow.position.y = 1.5; farGlow.scale.setScalar(0.035); fire.add(farGlow);
  // sparks
  const NS = 40, sparkGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(NS * 3), spV = new Float32Array(NS * 3), spL = new Float32Array(NS);
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: 0xffb060, size: 0.06, map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  sparks.frustumCulled = false; fire.add(sparks);
  // smoke column (visible from far away by day)
  const smoke = Array.from({ length: 16 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0xb8b2ab, transparent: true, depthWrite: false, opacity: 0 }));
    s.userData = { age: i / 16 * 14 }; fire.add(s); return s;
  });

  // ---- beach umbrella (striped, tilted toward the view) and a cooler of cold ones
  const umb = new THREE.Group(); umb.position.set(-0.1, 0, -0.75); umb.rotation.x = 0.22; group.add(umb);
  add(new THREE.CylinderGeometry(0.022, 0.022, 2.4, 6), alu, 0, 1.2, 0, umb);
  const stripes = document.createElement('canvas'); stripes.width = 256; stripes.height = 8;
  { const g = stripes.getContext('2d'); for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#f4efe6' : '#e0452f'; g.fillRect(k * 32, 0, 32, 8); } }
  const stTex = new THREE.CanvasTexture(stripes); stTex.colorSpace = THREE.SRGBColorSpace;
  const canopy = add(new THREE.ConeGeometry(1.7, 0.5, 16, 1, true), new THREE.MeshStandardMaterial({ map: stTex, side: THREE.DoubleSide, roughness: 0.85 }), 0, 2.3, 0, umb);
  canopy.castShadow = true;
  add(new THREE.SphereGeometry(0.04, 8, 6), alu, 0, 2.57, 0, umb);
  const cooler = new THREE.Group(); cooler.position.set(-1.75, 0, 0.25); cooler.rotation.y = 0.3; group.add(cooler);
  add(new THREE.BoxGeometry(0.55, 0.36, 0.36), mat(0x1f7ac2), 0, 0.18, 0, cooler);
  add(new THREE.BoxGeometry(0.57, 0.06, 0.38), mat(0xf3f3f3), 0, 0.39, 0, cooler);
  const bottle = (x, z, parent) => {
    const b = new THREE.Group(); b.position.set(x, 0.42, z); parent.add(b);
    const glass = new THREE.MeshStandardMaterial({ color: 0x5a2e0c, roughness: 0.25 });
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 8), glass, 0, 0.065, 0, b);
    add(new THREE.CylinderGeometry(0.011, 0.027, 0.06, 8), glass, 0, 0.16, 0, b);
    return b;
  };
  bottle(-0.15, 0.05, cooler); bottle(0.12, -0.06, cooler);
  for (let k = 0; k < 3; k++) { const b = bottle(-0.5 - k * 0.09, 0.3 + k * 0.07, group); b.position.y = 0; b.rotation.z = k === 2 ? 1.5 : 0; }   // empties

  // ---- telescope pointed at the sky
  const scope = new THREE.Group(); scope.position.set(2.5, 0, 0.6); group.add(scope);
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI * 2, l = add(new THREE.CylinderGeometry(0.015, 0.015, 1.25, 5), mat(0x222222), Math.cos(a) * 0.22, 0.58, Math.sin(a) * 0.22, scope);
    l.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
  }
  const tube = add(new THREE.CylinderGeometry(0.07, 0.09, 1.0, 10), mat(0xe8e8e8, { metalness: 0.4 }), 0, 1.25, 0.1, scope); tube.rotation.x = 0.9;

  // ---- sign facing the landing spot
  const signC = document.createElement('canvas'); signC.width = 512; signC.height = 256;
  { const g = signC.getContext('2d'); g.fillStyle = '#6b4325'; g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#3b2414'; g.lineWidth = 6; for (let y = 40; y < 256; y += 52) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    g.fillStyle = '#ffe2b0'; g.textAlign = 'center'; g.font = 'bold 96px monospace'; g.fillText('K8 SUMMIT', 256, 120);
    g.font = '30px monospace'; g.fillText('best view on the planet', 256, 172); g.fillText('est. by Hemant Singh', 256, 216); }
  const signTex = new THREE.CanvasTexture(signC); signTex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Group(); sign.position.set(-3.2, 0, -3.5); sign.rotation.y = Math.PI + 0.35; group.add(sign);
  add(new THREE.CylinderGeometry(0.04, 0.05, 1.5, 6), wood, -0.5, 0.75, 0, sign); add(new THREE.CylinderGeometry(0.04, 0.05, 1.5, 6), wood, 0.5, 0.75, 0, sign);
  add(new THREE.BoxGeometry(1.4, 0.7, 0.05), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.9 }), wood], 0, 1.15, 0, sign);

  // ---- landing spot behind the chairs: a ring of lanterns
  const LAND_Z = -26;
  const landRing = new THREE.Group(); landRing.position.set(0, 0, LAND_Z); group.add(landRing);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x221a10, emissive: 0xffc070, emissiveIntensity: 2 });
  const lamps = [];
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2;
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 5), mat(0x3a3a3a), Math.cos(a) * 11, 0.3, Math.sin(a) * 11, landRing);
    lamps.push(add(new THREE.SphereGeometry(0.09, 8, 6), lampMat, Math.cos(a) * 11, 0.65, Math.sin(a) * 11, landRing));
  }
  const pad = add(new THREE.CircleGeometry(9.5, 40), new THREE.MeshStandardMaterial({ color: 0x4a3328, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false }), 0, 0.04, 0, landRing);
  pad.rotation.x = -Math.PI / 2; pad.castShadow = false;
  const spotW = toWorld(0, 0, LAND_Z);
  world.summitSpot = { x: spotW.x, z: spotW.z, y: top, yaw };     // ships landing here face the camp / view

  // ---- K8: graphite shell, gold trim, warm amber eyes; sits in his chair with a cold one
  const k8 = buildRobot({ name: 'K8', shell: 0x34383f, dark: 0x16181c, accent: 0xd4a637, eye: 0xffb547, console: false });
  k8.group.position.set(-0.85, SEAT_H, 0); group.add(k8.group);
  const labelC = document.createElement('canvas'); labelC.width = 256; labelC.height = 96;
  { const g = labelC.getContext('2d'); g.fillStyle = 'rgba(10,12,16,0.65)'; g.beginPath(); g.roundRect(4, 8, 248, 80, 20); g.fill();
    g.fillStyle = '#ffb547'; g.font = 'bold 54px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('K8', 128, 50); }
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(labelC), transparent: true, depthWrite: false }));
  label.scale.set(0.5, 0.19, 1); label.position.set(-0.85, 1.45, 0); group.add(label);
  const k8Info = {
    pitch: 0, roll: 0, yaw: 0, throttle: 0, accel: 0, look: 0, screensDown: 0, alert: false, main: 0, lift: 0, sys: {},
    walk: { stand: 0, phase: 0, move: 0, carry: 0, reach: 0, relax: 1, beer: 1, sip: 0, wave: 0, headYaw: 0, headPitch: 0 },
  };

  // ---- shooting stars (night only, around the camera)
  const streaks = [];
  const streakMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  let nextStreak = 3;

  const camp = {
    group, k8, toWorld, top, yaw, seatH: SEAT_H,
    // physical positions (world, no planet drop) used by K-7's walk
    chairK7: toWorld(0.85, SEAT_H, 0),
    chairK8: toWorld(-0.85, SEAT_H, 0),
    fire: toWorld(0, 0, 2.5),
    centre: toWorld(0, 0, 0),
    viewDir: new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)),
    k7Side: toWorld(1.8, 0, -0.25),
    k7Front: toWorld(0.85, 0, 0.62),
    toLocal: (w) => w.clone().sub(new THREE.Vector3(cx, top, cz)).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw),
    sipK7: 0,
    update(t, dt, { camPos, night, space, waveK8 = 0, talkK8 = 0, lookK8 = 0 }) {
      group.position.y = top - planetDrop(cx - camPos.x, cz - camPos.z);
      const near = Math.hypot(camPos.x - cx, camPos.z - cz, camPos.y - top);
      // fire: full flames from dusk; embers and a smoke column by day
      const lit = THREE.MathUtils.smoothstep(night, 0.05, 0.5);
      const flick = 0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.3 + 1);
      flames.forEach((f) => {
        const k = lit * (0.85 + 0.25 * Math.sin(t * 9 + f.userData.ph));
        f.scale.set(Math.max(0.01, k), Math.max(0.01, k * (0.9 + 0.3 * Math.sin(t * 11 + f.userData.ph))), Math.max(0.01, k));
        f.position.y = 0.1 + f.userData.h / 2 * f.scale.y; f.visible = lit > 0.02;
        f.rotation.y = t * 0.6 + f.userData.ph;
      });
      tongues.forEach((f) => {
        const u = ((t * 1.6 + f.userData.ph) % 1);
        const k = lit * Math.sin(u * Math.PI);
        f.visible = lit > 0.02;
        f.position.set(Math.cos(f.userData.a) * 0.12, 0.3 + u * 0.7, Math.sin(f.userData.a) * 0.12);
        f.scale.setScalar(Math.max(0.01, k));
      });
      embers.material.emissiveIntensity = 0.5 + 1.8 * lit * flick;
      fireLight.intensity = lit * 9 * flick;
      fireGlow.material.opacity = lit * 0.55 * flick;
      farGlow.visible = lit > 0.05 && near > 120 && space < 0.5;
      farGlow.material.opacity = lit * THREE.MathUtils.smoothstep(near, 120, 600);
      // sparks rise from the fire at night
      for (let i = 0; i < NS; i++) {
        spL[i] -= dt;
        if (spL[i] <= 0) {
          if (Math.random() < lit * 0.9) {
            sp[i * 3] = (Math.random() - 0.5) * 0.4; sp[i * 3 + 1] = 0.3; sp[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
            spV[i * 3] = (Math.random() - 0.5) * 0.3; spV[i * 3 + 1] = 0.8 + Math.random() * 1.4; spV[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
            spL[i] = 0.8 + Math.random() * 1.6;
          } else { sp[i * 3 + 1] = -100; continue; }
        }
        sp[i * 3] += spV[i * 3] * dt + Math.sin(t * 3 + i) * 0.003; sp[i * 3 + 1] += spV[i * 3 + 1] * dt; sp[i * 3 + 2] += spV[i * 3 + 2] * dt;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      // smoke: a tall drifting column, thick by day, faint at night
      const smokeK = 0.25 + 0.75 * (1 - lit);
      smoke.forEach((s) => {
        s.userData.age = (s.userData.age + dt) % 14;
        const u = s.userData.age / 14;
        s.position.set(Math.sin(u * 5 + t * 0.2) * 3 * u + u * u * 30, 1 + u * 140, u * u * 18);
        s.scale.setScalar(1.5 + u * 26);
        s.material.opacity = smokeK * 0.5 * Math.sin(Math.min(1, u * 6) * Math.PI / 2) * (1 - u);
      });
      // landing lanterns glow brighter at night
      lampMat.emissiveIntensity = 0.6 + 2.6 * lit;
      // K8 relaxes: sips now and then, waves when a ship arrives, looks up at night
      const w = k8Info.walk;
      const sipCycle = (t % 11) / 11;
      w.sip = sipCycle > 0.82 ? Math.sin((sipCycle - 0.82) / 0.18 * Math.PI) : 0;
      w.wave = THREE.MathUtils.lerp(w.wave, waveK8, 1 - Math.exp(-4 * dt));
      w.headPitch = THREE.MathUtils.lerp(-0.05, -0.45, lit) + 0.08 * Math.sin(t * 0.4) - 0.1 * talkK8;
      w.headYaw = lookK8 ? lookK8 : 0.25 * Math.sin(t * 0.23) - 0.35 * w.wave;
      if (talkK8) w.headYaw += 0.06 * Math.sin(t * 6);
      k8.update(dt, t, k8Info);
      // the second chair's occupant (K-7) sips on its own rhythm
      const c7 = ((t + 4) % 13) / 13;
      camp.sipK7 = c7 > 0.84 ? Math.sin((c7 - 0.84) / 0.16 * Math.PI) : 0;
      // shooting stars
      nextStreak -= dt;
      if (night > 0.6 && space < 0.5 && nextStreak <= 0) {
        nextStreak = 2.5 + Math.random() * 6;
        const az = Math.random() * Math.PI * 2, el = 0.35 + Math.random() * 0.6, R = 2600;
        const p0 = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(R).add(camPos);
        const dir = new THREE.Vector3(Math.random() - 0.5, -0.35 - Math.random() * 0.3, Math.random() - 0.5).normalize();
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 0, 0, 0]), 3));
        const line = new THREE.Line(geo, streakMat); line.frustumCulled = false; scene.add(line);
        streaks.push({ line, p0, dir, age: 0, life: 0.7 + Math.random() * 0.6, speed: 900 + Math.random() * 700 });
      }
      for (let i = streaks.length - 1; i >= 0; i--) {
        const s = streaks[i]; s.age += dt;
        const head = s.p0.clone().addScaledVector(s.dir, s.speed * s.age);
        const tail = head.clone().addScaledVector(s.dir, -Math.min(s.age, 0.25) * s.speed);
        const a = s.line.geometry.attributes.position.array; head.toArray(a, 0); tail.toArray(a, 3);
        s.line.geometry.attributes.position.needsUpdate = true;
        const k = Math.sin(Math.min(1, s.age / s.life) * Math.PI);
        s.line.geometry.attributes.color.array.set([k, k * 0.95, k * 0.85, 0, 0, 0]); s.line.geometry.attributes.color.needsUpdate = true;
        if (s.age >= s.life) { scene.remove(s.line); s.line.geometry.dispose(); streaks.splice(i, 1); }
      }
    },
  };
  return camp;
}
