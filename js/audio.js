// Procedural engine audio (WebAudio). Off until the user enables it.
export class SimAudio {
  constructor() { this.on = false; this.ctx = null; }

  init() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    this.noise = buf;
    this.master = ctx.createGain(); this.master.gain.value = 0.6; this.master.connect(ctx.destination);
    const chain = (freq, q) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master); src.start();
      return { f, g };
    };
    this.rumble = chain(160, 0.7);   // main engine
    this.lift = chain(420, 1.2);     // lift fans
    this.wind = chain(900, 0.4);     // airflow
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 110;
    const of = ctx.createBiquadFilter(); of.type = 'bandpass'; of.frequency.value = 900; of.Q.value = 6;
    this.whineGain = ctx.createGain(); this.whineGain.gain.value = 0;
    o.connect(of).connect(this.whineGain).connect(this.master); o.start();
    this.whine = o;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  toggle() {
    if (!this.ctx) this.init();
    this.on = !this.on;
    this.master.gain.setTargetAtTime(this.on ? 0.6 : 0, this.ctx.currentTime, 0.1);
    this.resume();
  }

  update(S, cam) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const spd = S.vel.length();
    const inside = cam === 'cockpit' ? 0.5 : 1;
    const air = S.mode !== 'LANDED' && S.mode !== 'CRASHED';
    this.rumble.g.gain.setTargetAtTime(S.throttle * S.sys.exhaust * 0.9 * inside, t, 0.1);
    this.rumble.f.frequency.setTargetAtTime(120 + S.throttle * 260, t, 0.1);
    this.lift.g.gain.setTargetAtTime((air ? S.lift : 0) * 0.5 * inside, t, 0.1);
    this.wind.g.gain.setTargetAtTime(Math.min(1, spd / 400) * 0.35 * (1 - (S.space || 0)), t, 0.2);
    this.wind.f.frequency.setTargetAtTime(500 + Math.min(spd, 700) * 3, t, 0.2);
    this.whineGain.gain.setTargetAtTime((air ? S.lift : 0) * 0.04 + S.throttle * 0.03, t, 0.1);
    this.whine.frequency.setTargetAtTime(90 + S.lift * 120 + S.throttle * 160, t, 0.2);
  }

  burst(dur, freq, vol) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + dur);
  }
  boom() { this.burst(1.8, 220, 2.5); }
  thud(k) { this.burst(0.5, 140, 0.8 + k); }
  servo() {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(180, t); o.frequency.linearRampToValueAtTime(260, t + 0.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.7);
  }
}
