/* ============================================================
   PROCEDURAL ENGINE AUDIO (WebAudio)
   ============================================================ */
export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.started = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(ctx.destination);

    /* ---- engine ---- */
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 520;
    this.engineFilter.Q.value = 2.5;
    this.engineGain.connect(this.engineFilter);
    this.engineFilter.connect(this.master);

    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc1.frequency.value = 60;
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    this.osc2.frequency.value = 30;
    this.osc3 = ctx.createOscillator();
    this.osc3.type = 'triangle';
    this.osc3.frequency.value = 90;

    const g1 = ctx.createGain(); g1.gain.value = 0.55;
    const g2 = ctx.createGain(); g2.gain.value = 0.32;
    const g3 = ctx.createGain(); g3.gain.value = 0.18;
    this.osc1.connect(g1); g1.connect(this.engineGain);
    this.osc2.connect(g2); g2.connect(this.engineGain);
    this.osc3.connect(g3); g3.connect(this.engineGain);

    // exhaust grit
    this.noiseBuf = this.makeNoise(2.0);
    const grit = ctx.createBufferSource();
    grit.buffer = this.noiseBuf;
    grit.loop = true;
    this.gritFilter = ctx.createBiquadFilter();
    this.gritFilter.type = 'bandpass';
    this.gritFilter.frequency.value = 180;
    this.gritFilter.Q.value = 0.9;
    this.gritGain = ctx.createGain();
    this.gritGain.gain.value = 0.0;
    grit.connect(this.gritFilter);
    this.gritFilter.connect(this.gritGain);
    this.gritGain.connect(this.master);
    grit.start();
    this.grit = grit;

    /* ---- wind ---- */
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 420;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0;
    wind.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();
    this.wind = wind;

    /* ---- tyre screech ---- */
    const screech = ctx.createBufferSource();
    screech.buffer = this.noiseBuf;
    screech.loop = true;
    this.screechFilter = ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1750;
    this.screechFilter.Q.value = 3.2;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0.0;
    screech.connect(this.screechFilter);
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.master);
    screech.start();
    this.screech = screech;

    this.osc1.start();
    this.osc2.start();
    this.osc3.start();

    this.ready = true;
    this.started = true;
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    return buf;
  }

  update({ speed, maxSpeed, throttle, skid, nitro, onRoad, running }) {
    if (!this.ready || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const t = Math.min(1, speed / Math.max(1, maxSpeed * 3.6));
    const rpm = 0.16 + t * 0.84 + (nitro ? 0.12 : 0);
    const base = 52 + rpm * 150 + Math.sin(now * 31) * 2.2;

    this.osc1.frequency.setTargetAtTime(base, now, 0.05);
    this.osc2.frequency.setTargetAtTime(base * 0.5, now, 0.06);
    this.osc3.frequency.setTargetAtTime(base * 1.5 + 4, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(320 + rpm * 1500 + throttle * 450, now, 0.06);

    const targetGain = running ? 0.035 + throttle * 0.045 + t * 0.03 : 0.0;
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
    this.gritGain.gain.setTargetAtTime(running ? 0.006 + throttle * 0.012 : 0, now, 0.1);

    const windTarget = running ? t * t * 0.05 : 0;
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(320 + t * 900, now, 0.2);

    const screechTarget = running ? skid * 0.09 * (onRoad ? 1 : 0.4) : 0;
    this.screechGain.gain.setTargetAtTime(screechTarget, now, 0.06);
    this.screechFilter.frequency.setTargetAtTime(1500 + skid * 900, now, 0.08);
  }

  impact(strength = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600 + strength * 900;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.35 * strength, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + 0.32);
  }

  rev() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.osc1.frequency.cancelScheduledValues(now);
    this.osc1.frequency.setValueAtTime(55, now);
    this.osc1.frequency.linearRampToValueAtTime(190, now + 0.35);
    this.osc1.frequency.linearRampToValueAtTime(70, now + 1.1);
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ready) return;
    this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08);
  }

  setRunning(on) {
    if (!this.ready) return;
    this.running = on;
    if (!on) {
      const now = this.ctx.currentTime;
      this.engineGain.gain.setTargetAtTime(0, now, 0.1);
      this.gritGain.gain.setTargetAtTime(0, now, 0.1);
      this.windGain.gain.setTargetAtTime(0, now, 0.1);
      this.screechGain.gain.setTargetAtTime(0, now, 0.1);
    }
  }
}
