// K-7: a low-poly robot pilot sitting in the GS1000's seat, with its own flight
// console (joystick, throttle lever, system buttons and a live screen). Its arms
// follow the controls with two-bone IK, so every input the player gives is
// visibly made by the robot.
import * as THREE from 'three';

const flat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.35, flatShading: true, ...opts });
const glowMat = (color, k = 2.5) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: k, flatShading: true });

const UPY = new THREE.Vector3(0, 1, 0);

// a unit cylinder along +Y (base at 0) that can be stretched between two points
function limb(r0, r1, mat, segs = 6) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, segs, 1);
  g.translate(0, 0.5, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}
function placeLimb(mesh, a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(d.length(), 1e-4);
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UPY, d.divideScalar(len));
  mesh.scale.set(1, len, 1);
}

// two-bone IK: elbow position for shoulder S reaching target T
function solveElbow(S, T, a, b, pole) {
  const d = new THREE.Vector3().subVectors(T, S);
  let len = d.length();
  len = THREE.MathUtils.clamp(len, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const dir = d.normalize();
  const x = (a * a - b * b + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(a * a - x * x, 0));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const elbow = S.clone().addScaledVector(dir, x).addScaledVector(p, h);
  const reach = S.clone().addScaledVector(dir, len);
  return { elbow, hand: reach };
}

export const BUTTONS = ['wings', 'rearEngines', 'exhaust', 'gear', 'door', 'glass', 'ramp', 'shields', 'screens'];
const BUTTON_LABEL = ['WNG', 'REAR', 'EXH', 'GEAR', 'DOOR', 'CNPY', 'RAMP', 'SHLD', 'SCRN'];

export function buildRobot(opts = {}) {
  // opts: { name, shell, accent, eye, console } — K-7 by default; K8 at the summit camp has no console
  const group = new THREE.Group();          // origin: middle of the seat, robot faces +Z
  group.name = (opts.name || 'K7') + '_Robot';
  // body: the walking robot (moved around by the game when K-7 leaves the
  // seat); lean: leans into turns inside it
  const body = new THREE.Group(); body.name = 'K7_Body';
  group.add(body);
  const lean = new THREE.Group(); body.add(lean);

  const shell = flat(opts.shell ?? 0xd8dde3, { metalness: 0.25, roughness: 0.45 });
  const dark = flat(opts.dark ?? 0x2a2f37);
  const joint = flat(0x5b6470, { metalness: 0.6 });
  const accent = flat(opts.accent ?? 0xff8a2a, { roughness: 0.5 });
  const eyeCol = opts.eye ?? 0x38e6ff;
  const eye = glowMat(eyeCol, 3);
  const core = glowMat(eyeCol, 2);
  const tip = glowMat(0xff3b30, 3);

  const add = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };

  // pelvis + legs (IK: seated, standing or walking)
  add(lean, new THREE.BoxGeometry(0.28, 0.1, 0.2), dark, 0, 0.05, 0);
  const THIGH = 0.281, SHIN = 0.316;
  const legs = [-1, 1].map((s) => {
    const thigh = limb(0.055, 0.045, shell); lean.add(thigh);
    const knee = add(lean, new THREE.IcosahedronGeometry(0.048, 0), joint, 0, 0, 0);
    const shin = limb(0.045, 0.038, shell); lean.add(shin);
    const foot = new THREE.Group(); lean.add(foot);
    add(foot, new THREE.BoxGeometry(0.08, 0.05, 0.14), dark, 0, -0.02, 0.03);
    return { s, thigh, knee, shin, foot };
  });

  // torso: a faceted barrel with a glowing reactor core on the chest
  const chest = new THREE.Group(); chest.position.set(0, 0.1, 0); lean.add(chest);
  const torsoGeo = new THREE.CylinderGeometry(0.16, 0.12, 0.32, 6, 1); torsoGeo.translate(0, 0.16, 0); torsoGeo.scale(1, 1, 0.78);
  add(chest, torsoGeo, shell, 0, 0, 0);
  add(chest, new THREE.BoxGeometry(0.2, 0.06, 0.2), accent, 0, 0.29, 0).scale.set(1, 1, 0.8);
  add(chest, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 6), core, 0, 0.18, 0.115).rotation.x = Math.PI / 2;
  add(chest, new THREE.BoxGeometry(0.14, 0.012, 0.01), accent, 0, 0.1, 0.112);
  // backpack / power cell
  add(chest, new THREE.BoxGeometry(0.18, 0.2, 0.07), dark, 0, 0.16, -0.12);

  // head
  const neck = add(chest, new THREE.CylinderGeometry(0.035, 0.045, 0.06, 6), joint, 0, 0.35, 0);
  const head = new THREE.Group(); head.position.set(0, 0.38, 0); chest.add(head);
  add(head, new THREE.BoxGeometry(0.22, 0.16, 0.18), shell, 0, 0.08, 0);
  add(head, new THREE.BoxGeometry(0.235, 0.05, 0.12), dark, 0, 0.09, -0.02);          // ear band
  const visor = add(head, new THREE.BoxGeometry(0.17, 0.045, 0.02), eye, 0, 0.09, 0.09);
  add(head, new THREE.BoxGeometry(0.16, 0.012, 0.01), accent, 0, 0.035, 0.092);
  add(head, new THREE.CylinderGeometry(0.006, 0.006, 0.1, 4), joint, 0.07, 0.21, -0.03);
  const antenna = add(head, new THREE.IcosahedronGeometry(0.016, 0), tip, 0.07, 0.265, -0.03);
  for (const s of [-1, 1]) add(head, new THREE.CylinderGeometry(0.03, 0.03, 0.02, 6), joint, 0.118 * s, 0.09, 0).rotation.z = Math.PI / 2;

  // arms (IK-driven)
  const UA = 0.2, FA = 0.21;
  const arms = [-1, 1].map((s) => {
    const shoulder = add(chest, new THREE.IcosahedronGeometry(0.05, 0), joint, 0.19 * s, 0.26, 0);
    const upper = limb(0.038, 0.032, shell); chest.add(upper);
    const elbow = add(chest, new THREE.IcosahedronGeometry(0.034, 0), joint, 0, 0, 0);
    const fore = limb(0.032, 0.028, shell); chest.add(fore);
    const hand = new THREE.Group(); chest.add(hand);
    add(hand, new THREE.BoxGeometry(0.06, 0.04, 0.07), dark, 0, 0, 0);
    add(hand, new THREE.BoxGeometry(0.06, 0.012, 0.03), accent, 0, 0.02, 0.0);
    return { s, shoulder, upper, elbow, fore, hand };
  });

  // ---- console (in front of the robot)
  const desk = new THREE.Group(); desk.position.set(0, -0.02, 0.5); group.add(desk);
  const deskMat = flat(0x1d2229, { metalness: 0.5 });
  add(desk, new THREE.BoxGeometry(0.1, 0.32, 0.1), deskMat, 0, -0.12, 0.05);
  const top = new THREE.Group(); top.position.set(0, 0.06, 0); top.rotation.x = 0.45; desk.add(top);
  add(top, new THREE.BoxGeometry(0.56, 0.025, 0.22), deskMat, 0, 0, 0);
  add(top, new THREE.BoxGeometry(0.57, 0.006, 0.226), glowMat(0x38e6ff, 0.6), 0, -0.013, 0);
  // buttons (one per ship system) in a 3x3 grid in the middle
  const buttons = BUTTONS.map((key, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.014, 0.034), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x38e6ff, emissiveIntensity: 0.2, flatShading: true }));
    m.position.set(-0.05 + (i % 3) * 0.05, 0.018, -0.05 + Math.floor(i / 3) * 0.045);
    top.add(m);
    return { key, mesh: m, label: BUTTON_LABEL[i], press: 0 };
  });
  // joystick (right) and throttle lever (left)
  const stickBase = add(top, new THREE.CylinderGeometry(0.035, 0.04, 0.02, 8), joint, 0.19, 0.02, 0.02);
  const stick = new THREE.Group(); stick.position.copy(stickBase.position); top.add(stick);
  add(stick, new THREE.CylinderGeometry(0.009, 0.012, 0.11, 6), dark, 0, 0.055, 0);
  const grip = add(stick, new THREE.BoxGeometry(0.03, 0.05, 0.034), accent, 0, 0.12, 0);
  const slot = add(top, new THREE.BoxGeometry(0.03, 0.01, 0.16), dark, -0.19, 0.015, 0);
  const lever = new THREE.Group(); lever.position.set(-0.19, 0.015, 0); top.add(lever);
  add(lever, new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), joint, 0, 0.04, 0);
  const knob = add(lever, new THREE.BoxGeometry(0.05, 0.03, 0.03), glowMat(0x8a5cff, 1.2), 0, 0.085, 0);
  const tmp = new THREE.Vector3();
  const state = { press: null, pressT: 0, look: 0, blink: 0 };
  // where a carried object sits (in front of the chest, between the hands)
  const carry = new THREE.Group(); carry.position.set(0, 0.13, 0.24); chest.add(carry);
  const lerpV = (a, b, k) => a.clone().lerp(b, k);
  const deskLight = new THREE.PointLight(0x58d8ff, 0.5, 1.2, 2); deskLight.position.set(0, 0.2, 0.05); desk.add(deskLight);
  if (opts.console === false) desk.visible = false;
  // a bottle for relaxing (held in the right hand)
  const beer = new THREE.Group(); beer.visible = false;
  const glass = new THREE.MeshStandardMaterial({ color: 0x5a2e0c, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 });
  add(beer, new THREE.CylinderGeometry(0.024, 0.024, 0.1, 8), glass, 0, 0.0, 0);
  add(beer, new THREE.CylinderGeometry(0.009, 0.022, 0.045, 8), glass, 0, 0.072, 0);
  add(beer, new THREE.CylinderGeometry(0.0255, 0.0255, 0.04, 8), flat(0xf2e6c8, { metalness: 0 }), 0, 0.005, 0);
  add(beer, new THREE.CylinderGeometry(0.011, 0.011, 0.008, 8), flat(0xc9a227, { metalness: 0.8 }), 0, 0.098, 0);
  arms[1].hand.add(beer); beer.position.set(0, 0.035, 0.02);

  // world-ish helpers in the chest's space
  const toChest = (obj, local) => { obj.updateWorldMatrix(true, false); tmp.copy(local).applyMatrix4(obj.matrixWorld); return chest.worldToLocal(tmp.clone()); };

  return {
    group, head, desk, buttons, body, carry, beer,
    // feet-to-body-origin height when standing (body.y = floor + STAND_H)
    STAND_H: 0.575,
    setHeadVisible(v) { head.visible = v; neck.visible = v; },
    // flash a console button and send the left hand to press it
    press(key) {
      const b = buttons.find((x) => x.key === key);
      if (!b) return;
      b.press = 1; state.press = b; state.pressT = 0.7;
    },
    update(dt, t, info) {
      // controls on the console follow the ship's inputs
      stick.rotation.set(info.pitch * 0.35, 0, -info.roll * 0.35);
      stick.rotateY(info.yaw * 0.3);
      lever.position.z = -0.06 + 0.12 * info.throttle;
      knob.material.emissiveIntensity = 0.4 + 2.4 * info.throttle;
      for (const b of buttons) {
        const on = info.sys[b.key] > 0.5;
        b.press = Math.max(0, b.press - dt * 2.5);
        b.mesh.material.emissive.setHex(on ? 0x38e6ff : 0x223038);
        b.mesh.material.emissiveIntensity = (on ? 1.6 : 0.25) + b.press * 3;
        b.mesh.position.y = 0.018 - b.press * 0.008;
      }
      // body: a slight lean into turns and g-forces, breathing idle
      // walk = { stand 0..1, phase, move 0..1, carry 0..1, reach 0..1 } when out of the seat
      const w = info.walk || { stand: 0, phase: 0, move: 0, carry: 0, reach: 0 };
      const crouch = w.crouch || 0, air = w.air || 0;   // knee bend before/after a leap, arms up in flight
      const seated = w.stand < 0.5;
      const kL = 1 - Math.exp(-4 * dt);
      lean.rotation.z = THREE.MathUtils.lerp(lean.rotation.z, seated ? -info.roll * 0.06 : 0, kL);
      const relax = seated && (w.relax || opts.console === false);
      beer.visible = !!w.beer;
      lean.rotation.x = THREE.MathUtils.lerp(lean.rotation.x, relax ? -0.14 : seated ? info.accel * 0.05 : 0.05 * w.move + 0.4 * w.reach, 1 - Math.exp(-8 * dt));
      // legs
      for (const L of legs) {
        const ph = w.phase + (L.s > 0 ? 0 : Math.PI);
        const hip = new THREE.Vector3(0.085 * L.s, 0.05, 0.02);
        const sitAnkle = new THREE.Vector3(0.1 * L.s, -0.24, 0.36);
        const standAnkle = new THREE.Vector3(0.09 * L.s, -0.53 + 0.055 * Math.max(0, Math.cos(ph)) * w.move + 0.2 * crouch, 0.02 + 0.13 * Math.sin(ph) * w.move - 0.05 * crouch);
        const ankle = lerpV(sitAnkle, standAnkle, w.stand);
        const pole = new THREE.Vector3(0, 0.6 * (1 - w.stand), 1);
        const { elbow: knee, hand: a } = solveElbow(hip, ankle, THIGH, SHIN, pole);
        placeLimb(L.thigh, hip, knee); L.knee.position.copy(knee); placeLimb(L.shin, knee, a);
        L.foot.position.copy(a);
      }
      chest.position.y = 0.1 + Math.sin(t * 1.7) * 0.004;
      // head looks where the ship is turning, glances at the screen now and then
      const glance = Math.sin(t * 0.37) > 0.93 ? 0.35 : 0;
      state.look = THREE.MathUtils.lerp(state.look, info.look, 1 - Math.exp(-3 * dt));
      if (relax) head.rotation.set(THREE.MathUtils.lerp(head.rotation.x, (w.headPitch || 0) + 0.35 * (w.sip || 0), 1 - Math.exp(-3 * dt)), THREE.MathUtils.lerp(head.rotation.y, w.headYaw || 0, 1 - Math.exp(-3 * dt)), 0);
      else if (seated) head.rotation.set(glance * 0.5 - 0.18 * (info.screensDown || 0) + Math.sin(t * 0.9) * 0.02, state.look * 0.6, -info.roll * 0.08);
      else head.rotation.set(0.25 * w.reach + Math.sin(t * 0.9) * 0.03, Math.sin(t * 0.5) * 0.15 * (1 - w.move), 0);
      // eyes: cyan normally, red on alerts, blink every few seconds
      state.blink = (t % 4.3) < 0.12 ? 0.15 : 1;
      visor.material.emissive.setHex(info.alert ? 0xff4a3d : 0x38e6ff);
      visor.material.emissiveIntensity = 3 * state.blink;
      visor.scale.y = state.blink < 1 ? 0.25 : 1;
      antenna.material.emissiveIntensity = Math.sin(t * 5) > 0.3 ? 4 : 0.3;
      core.emissiveIntensity = 1.2 + 1.5 * Math.max(info.main, info.lift) + 0.3 * Math.sin(t * 3);

      // arms: right hand on the stick, left on the throttle (or pressing a button)
      state.pressT -= dt;
      if (state.pressT <= 0) state.press = null;
      for (const arm of arms) {
        const S = arm.shoulder.position;
        let target;
        if (!seated) {
          // out of the seat: arms swing while walking, or hold the carried object
          const ph = w.phase + (arm.s > 0 ? Math.PI : 0);
          const swing = new THREE.Vector3(0.2 * arm.s, -0.1, 0.02 + 0.09 * Math.sin(ph) * w.move);
          const hold = new THREE.Vector3(0.16 * arm.s, 0.13 - 0.05 * w.reach, 0.24 + 0.08 * w.reach);
          target = lerpV(swing, hold, Math.max(w.carry, w.reach));
          if (w.carry < 0.5) target.add(new THREE.Vector3(0.06 * arm.s * air, 0.22 * air - 0.06 * crouch, 0.12 * air - 0.08 * crouch));
          const pole = new THREE.Vector3(arm.s * 0.8, -1, -0.3);
          const { elbow, hand } = solveElbow(S, target, UA, FA, pole);
          placeLimb(arm.upper, S, elbow); arm.elbow.position.copy(elbow); placeLimb(arm.fore, elbow, hand);
          arm.hand.position.copy(hand);
          arm.hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hand.clone().sub(elbow).normalize());
          continue;
        }
        if (relax) {
          // relaxing in a camp chair: right hand holds the bottle (raised to sip),
          // left hand rests on the knee or waves
          let pole;
          if (arm.s > 0) {
            target = lerpV(new THREE.Vector3(0.2, 0.0, 0.17), new THREE.Vector3(0.05, 0.4, 0.17), w.sip || 0);
            pole = new THREE.Vector3(1, -0.6, -0.4);
          } else {
            const wv = w.wave || 0;
            target = lerpV(new THREE.Vector3(-0.2, -0.02, 0.16), new THREE.Vector3(-0.34 + 0.07 * Math.sin(t * 9), 0.6, 0.1), wv);
            pole = new THREE.Vector3(-1, -0.6 + wv, -0.4);
          }
          const { elbow, hand } = solveElbow(S, target, UA, FA, pole);
          placeLimb(arm.upper, S, elbow); arm.elbow.position.copy(elbow); placeLimb(arm.fore, elbow, hand);
          arm.hand.position.copy(hand);
          arm.hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hand.clone().sub(elbow).normalize());
          continue;
        }
        if (arm.s > 0) target = toChest(grip, new THREE.Vector3(0, 0.0, 0));
        else if (state.press) {
          const k = Math.sin(Math.min(1, (0.7 - state.pressT) / 0.7) * Math.PI);
          const btn = toChest(state.press.mesh, new THREE.Vector3(0, 0.03, 0));
          const home = toChest(knob, new THREE.Vector3(0, 0.0, 0));
          target = home.lerp(btn, k);
        } else target = toChest(knob, new THREE.Vector3(0, 0.0, 0));
        const pole = new THREE.Vector3(arm.s * 0.6, -1, -0.4);
        const { elbow, hand } = solveElbow(S, target, UA, FA, pole);
        placeLimb(arm.upper, S, elbow);
        arm.elbow.position.copy(elbow);
        placeLimb(arm.fore, elbow, hand);
        arm.hand.position.copy(hand);
        arm.hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hand.clone().sub(elbow).normalize());
      }

    },
  };
}
