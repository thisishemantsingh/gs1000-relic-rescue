// Infographics on the GS1000's own drop-down console screens (the panels the
// M key lowers). The three front panels share one texture atlas (right, centre,
// left strips of the top half); the wide plate behind them has its own. Both
// map rotated 180° on the meshes, so every panel is drawn through a rotated,
// aspect-corrected transform.
import * as THREE from 'three';

const C = { bg: '#03111a', line: 'rgba(56,230,255,.4)', cyan: '#38e6ff', amber: '#ffb547', ink: '#e3f8ff', dim: '#7096a6', red: '#ff5a4a', green: '#2bd47b', violet: '#b38cff' };
const txt = (g, s, x, y, col = C.ink, size = 18, align = 'left', bold = false) => { g.fillStyle = col; g.font = `${bold ? 'bold ' : ''}${size}px monospace`; g.textAlign = align; g.fillText(s, x, y); g.textAlign = 'left'; };
const fmtD = (d) => (d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${d.toFixed(0)} m`);
const wrap = (s, n) => (s || '').match(new RegExp(`.{1,${n}}(\\s|$)`, 'g')) || [];
function frame(g, W, H, title, alert) {
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = alert ? C.red : C.line; g.lineWidth = 4; g.strokeRect(6, 6, W - 12, H - 12);
  txt(g, title, 18, 40, alert ? C.red : C.cyan, 26, 'left', true);
  g.fillStyle = 'rgba(56,230,255,.15)'; g.fillRect(16, 52, W - 32, 2);
}

// ---- centre: FLIGHT — artificial horizon + air data
function drawFlight(g, W, H, i) {
  frame(g, W, H, 'FLIGHT', i.alert);
  txt(g, i.mode, W - 18, 40, i.mode === 'CRASHED' ? C.red : C.amber, 22, 'right', true);
  const cx = W / 2, cy = 185, r = 118;
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip();
  g.translate(cx, cy); g.rotate(-i.bank); g.translate(0, i.pitchAng * 180);
  g.fillStyle = i.space > 0.5 ? '#0a0f24' : '#1b4f6e'; g.fillRect(-400, -800, 800, 800);
  g.fillStyle = '#5a3424'; g.fillRect(-400, 0, 800, 800);
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(-400, 0); g.lineTo(400, 0); g.stroke();
  g.lineWidth = 2;
  for (let k = -4; k <= 4; k++) { if (!k) continue; const y = -k * 0.1745 * 180; g.beginPath(); g.moveTo(-(k % 2 ? 20 : 40), y); g.lineTo(k % 2 ? 20 : 40, y); g.stroke(); }
  g.restore();
  g.strokeStyle = C.amber; g.lineWidth = 5; g.beginPath(); g.moveTo(cx - 60, cy); g.lineTo(cx - 18, cy); g.lineTo(cx, cy + 12); g.lineTo(cx + 18, cy); g.lineTo(cx + 60, cy); g.stroke();
  g.strokeStyle = C.line; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  // heading tape under the ball
  const hd = i.hdgDeg;
  g.save(); g.beginPath(); g.rect(40, 316, W - 80, 30); g.clip();
  for (let d = Math.floor(hd / 10) * 10 - 40; d <= hd + 40; d += 10) {
    const x = cx + (d - hd) * 5.5;
    g.fillStyle = C.dim; g.fillRect(x - 1, 316, 2, d % 30 === 0 ? 12 : 7);
    if (d % 30 === 0) txt(g, String(((d % 360) + 360) % 360).padStart(3, '0'), x, 343, C.ink, 15, 'center');
  }
  g.restore();
  g.fillStyle = C.amber; g.beginPath(); g.moveTo(cx, 318); g.lineTo(cx - 7, 308); g.lineTo(cx + 7, 308); g.fill();
  const rows = [['SPD', `${i.speed.toFixed(i.speed < 10 ? 1 : 0)} m/s`], ['MACH', i.mach.toFixed(2)], ['ALT', fmtD(i.alt)], ['V/S', `${i.vs >= 0 ? '+' : ''}${i.vs.toFixed(1)}`]];
  rows.forEach(([k, v], n) => {
    const x = 24 + (n % 2) * (W / 2), y = 392 + Math.floor(n / 2) * 52;
    txt(g, k, x, y, C.dim, 17); txt(g, v, x, y + 26, C.ink, 26, 'left', true);
  });
  const gf = i.space > 0.5 ? 'ORBIT · ZERO G' : i.space > 0.05 ? 'UPPER ATMOSPHERE' : 'ATMOSPHERE';
  txt(g, gf, W / 2, H - 14, i.space > 0.5 ? C.violet : C.dim, 16, 'center');
}

// ---- left: PROPULSION — one bar per thruster group; flames grow with power
function vbar(g, x, y, w, h, v, col, label, sub) {
  g.fillStyle = '#0b2230'; g.fillRect(x, y, w, h);
  const f = Math.max(0, Math.min(1, v));
  const gr = g.createLinearGradient(0, y + h, 0, y); gr.addColorStop(0, col); gr.addColorStop(1, '#ffffff');
  g.globalAlpha = 0.35 + 0.65 * f; g.fillStyle = gr; g.fillRect(x, y + h * (1 - f), w, h * f); g.globalAlpha = 1;
  g.save(); g.translate(x + w / 2, y - 8); g.globalAlpha = 0.2 + 0.8 * f;
  g.fillStyle = col; g.beginPath(); g.moveTo(-w * 0.35, 0); g.quadraticCurveTo(0, -10 - 34 * f, w * 0.35, 0); g.fill();
  g.fillStyle = '#fff'; g.globalAlpha = f * 0.8; g.beginPath(); g.moveTo(-w * 0.15, 0); g.quadraticCurveTo(0, -6 - 18 * f, w * 0.15, 0); g.fill();
  g.restore();
  txt(g, label, x + w / 2, y + h + 22, C.dim, 15, 'center');
  txt(g, sub, x + w / 2, y + h + 44, C.ink, 17, 'center', true);
}
function drawProp(g, W, H, i) {
  frame(g, W, H, 'THRUST', i.fuel < 0.15);
  vbar(g, 22, 96, 54, 170, i.main, C.violet, 'MAIN', `${Math.round(i.throttle * 100)}%`);
  vbar(g, 118, 96, 54, 170, i.lift, C.amber, 'LIFT', `${Math.round(i.liftPower * 100)}%`);
  vbar(g, 214, 96, 54, 170, i.rcsOut, '#9fe9ff', 'RCS', `${Math.round(i.rcs * 100)}%`);
  // fuel ring
  const cx = W / 2, cy = 400, r = 52;
  g.lineWidth = 14; g.strokeStyle = '#0b2230'; g.beginPath(); g.arc(cx, cy, r, 0.75 * Math.PI, 2.25 * Math.PI); g.stroke();
  g.strokeStyle = i.fuel < 0.15 ? C.red : C.green; g.beginPath(); g.arc(cx, cy, r, 0.75 * Math.PI, (0.75 + 1.5 * Math.max(0, i.fuel)) * Math.PI); g.stroke();
  txt(g, `${Math.round(i.fuel * 100)}%`, cx, cy + 8, C.ink, 24, 'center', true);
  txt(g, 'FUEL', cx, cy + r + 6, C.dim, 15, 'center');
  if (i.inSpace) {
    txt(g, i.speedHold ? `SET ${Math.round(i.speedSet)} m/s` : 'SET: MANUAL', cx, H - 40, C.cyan, 16, 'center', true);
    txt(g, i.retro > 0.05 ? 'RETRO BRAKING' : i.jetsReady ? 'JETS READY' : 'JETS STOWED', cx, H - 18, i.retro > 0.05 ? C.amber : C.dim, 14, 'center');
  } else {
    txt(g, i.jetsReady ? 'JETS READY' : 'JETS STOWED', cx, H - 40, i.jetsReady ? C.green : C.amber, 15, 'center');
    txt(g, `LIFT ${i.liftManual ? 'MANUAL' : 'AUTO'} · HOLD ${i.stationKeep ? 'ON' : 'OFF'}`, cx, H - 18, C.dim, 13, 'center');
  }
}

// ---- right: NAV — heading-up radar with pad, carrier and the objective
function drawNav(g, W, H, i) {
  frame(g, W, H, 'NAV', !!(i.target && i.target.fast));
  const cx = W / 2, cy = 200, R = 122;
  const tgtD = i.target ? i.target.dist : Math.hypot(i.pos.x, i.pos.z);
  const range = [200, 1000, 5000, 20000, 60000, 300000].find((x) => x > tgtD * 1.15) || 300000;
  g.strokeStyle = 'rgba(56,230,255,.28)'; g.lineWidth = 2;
  for (const k of [1, 0.66, 0.33]) { g.beginPath(); g.arc(cx, cy, R * k, 0, Math.PI * 2); g.stroke(); }
  g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
  if (g.createConicGradient) {
    const a = (i.t * 1.6) % (Math.PI * 2);
    const sw = g.createConicGradient(a, cx, cy);
    sw.addColorStop(0, 'rgba(56,230,255,0)'); sw.addColorStop(0.09, 'rgba(56,230,255,.3)'); sw.addColorStop(0.0901, 'rgba(56,230,255,0)');
    g.fillStyle = sw; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  }
  const cs = Math.cos(i.hdg), sn = Math.sin(i.hdg);
  const blip = (wx, wz, col, label) => {
    const dx = wx - i.pos.x, dz = wz - i.pos.z;
    const f = dx * sn + dz * cs, rt = -(dx * cs - dz * sn);
    let px = (rt / range) * R, py = -(f / range) * R; const pr = Math.hypot(px, py); if (pr > R) { px *= R / pr; py *= R / pr; }
    g.fillStyle = col; g.beginPath(); g.arc(cx + px, cy + py, 8, 0, Math.PI * 2); g.fill();
    txt(g, label, cx + px, cy + py - 12, col, 15, 'center', true);
  };
  blip(0, 0, C.cyan, 'PAD');
  blip(i.carrier.x, i.carrier.z, C.amber, 'ASTRAEA');
  if (i.relic) blip(i.relic.x, i.relic.z, '#ffd166', i.relic.label);
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy - 12); g.lineTo(cx + 8, cy + 9); g.lineTo(cx, cy + 4); g.lineTo(cx - 8, cy + 9); g.closePath(); g.fill();
  txt(g, `RNG ${fmtD(range)}`, 18, 352, C.dim, 15);
  txt(g, `ALT ${fmtD(i.alt)}`, W - 18, 352, C.dim, 15, 'right');
  if (i.target) {
    txt(g, i.target.label, 18, 394, C.amber, 19, 'left', true);
    txt(g, fmtD(i.target.dist), 18, 428, C.ink, 26, 'left', true);
    if (i.target.space) txt(g, `${i.target.close >= 0 ? 'CLOSING' : 'OPENING'} ${Math.abs(i.target.close).toFixed(1)} m/s`, 18, 460, i.target.fast ? C.red : C.ink, 16);
  } else txt(g, 'NO TARGET', 18, 410, C.dim, 18);
}

// ---- wide top plate: MISSION + SYSTEMS (only its upper part shows above the panels)
const SYS_NAMES = { wings: 'WINGS', rearEngines: 'REAR', exhaust: 'EXHST', gear: 'GEAR', door: 'DOOR', glass: 'CANPY', ramp: 'RAMP', shields: 'SHLD', screens: 'SCRN' };
function drawTop(g, W, H, i) {
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = C.line; g.lineWidth = 4; g.strokeRect(6, 6, W - 12, H - 12);
  // mission (left two thirds)
  txt(g, 'MISSION', 20, 38, C.cyan, 22, 'left', true);
  txt(g, i.missionTime || '', W * 0.62, 38, C.ink, 22, 'right', true);
  g.fillStyle = 'rgba(56,230,255,.15)'; g.fillRect(16, 48, W - 32, 2);
  txt(g, i.phase || 'FREE FLIGHT', 20, 72, C.amber, 21, 'left', true);
  wrap(i.objective, 34).slice(0, 3).forEach((l, n) => txt(g, l.trim(), 20, 102 + n * 24, C.ink, 17));
  const steps = i.steps || [];
  const sw = (W * 0.62 - 20) / Math.max(steps.length, 1);
  steps.forEach((st, n) => { g.fillStyle = st === 2 ? C.cyan : st === 1 ? C.amber : '#16303d'; g.fillRect(20 + n * sw, 182, sw - 5, 9); });
  if (i.progress > 0) { g.fillStyle = '#0b2230'; g.fillRect(20, 200, W * 0.62 - 20, 12); g.fillStyle = C.amber; g.fillRect(20, 200, (W * 0.62 - 20) * i.progress, 12); }
  // systems (right third): one tile per system
  const keys = Object.keys(SYS_NAMES);
  const x0 = W * 0.65, tw = (W - x0 - 14) / 3, th = 48;
  txt(g, 'SYSTEMS', x0, 38, C.cyan, 22, 'left', true);
  keys.forEach((k, n) => {
    const v = i.sys[k] || 0, x = x0 + (n % 3) * tw, y = 50 + Math.floor(n / 3) * th;
    g.fillStyle = v > 0.98 ? 'rgba(56,230,255,.25)' : '#0b2230'; g.fillRect(x + 2, y, tw - 4, th - 6);
    g.fillStyle = v > 0.02 && v < 0.98 ? C.amber : C.cyan; g.fillRect(x + 2, y + th - 12, (tw - 4) * v, 6);
    txt(g, SYS_NAMES[k], x + tw / 2, y + 24, v > 0.5 ? '#fff' : C.dim, 15, 'center', true);
  });
  txt(g, `HULL ${Math.round(i.hull * 100)}%`, W * 0.4, 38, i.hull < 0.4 ? C.red : C.green, 18, 'right', true);
}

export function setupShipScreens(model) {
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const atlas = mk(2048, 1024), top = mk(1024, 512);
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const tAtlas = tex(atlas), tTop = tex(top);
  const matA = new THREE.MeshBasicMaterial({ map: tAtlas, toneMapped: false, side: THREE.DoubleSide });
  const matT = new THREE.MeshBasicMaterial({ map: tTop, toneMapped: false, side: THREE.DoubleSide });
  let found = 0;
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (/^(Plane001|Plane002|Plane004_2)$/.test(o.name)) { o.material = matA; o.renderOrder = 2; found++; }
    if (o.name === 'Cylinder012_2') { o.material = matT; o.renderOrder = 2; found++; }
  });
  // panel regions: [u0, u1] in the atlas' top half, physical width/height of the panel
  const panels = [
    { u0: 0.26, u1: 0.74, aspect: 1.09, draw: drawFlight, c: atlas },   // centre
    { u0: 0.74, u1: 0.92, aspect: 0.57, draw: drawProp, c: atlas },     // left (Plane001)
    { u0: 0.08, u1: 0.26, aspect: 0.57, draw: drawNav, c: atlas },      // right (Plane002)
    { u0: 0, u1: 1, aspect: 1.3, draw: drawTop, c: top, full: true },   // wide plate
  ];
  let next = 0, timer = 0, lastPower = -1;
  const paint = (p, info, power) => {
    const g = p.c.getContext('2d');
    const x0 = p.u0 * p.c.width, w = (p.u1 - p.u0) * p.c.width, h = p.full ? p.c.height : p.c.height / 2;
    const vw = h * p.aspect;   // virtual canvas with the panel's real shape
    g.save();
    g.beginPath(); g.rect(x0, 0, w, h); g.clip();
    g.translate(x0 + w, h); g.rotate(Math.PI); g.scale(w / vw, 1);
    if (power > 0.02) {
      p.draw(g, vw, h, info);
      if (power < 1) { g.fillStyle = `rgba(0,0,0,${1 - power})`; g.fillRect(0, 0, vw, h); }
    } else { g.fillStyle = '#020507'; g.fillRect(0, 0, vw, h); }
    g.restore();
  };
  return {
    found,
    // power: 0 (folded, dark) .. 1 (lowered, lit)
    update(dt, info, power) {
      timer -= dt;
      const changed = Math.abs(power - lastPower) > 0.02;
      if (timer > 0 && !changed) return;
      timer = 0.05;
      if (changed) { panels.forEach((p) => paint(p, info, power)); lastPower = power; }
      else paint(panels[next++ % panels.length], info, power);
      tAtlas.needsUpdate = true; tTop.needsUpdate = true;
    },
  };
}
