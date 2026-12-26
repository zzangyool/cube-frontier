'use strict';
// ===== Synthesized sound effects + generative ambient music (WebAudio, no files) =====

const MAT_SOUND = {
  grass: { type: 'lowpass', f: 900, q: 0.8, dur: 0.16, g: 0.55 },
  dirt: { type: 'lowpass', f: 700, q: 0.9, dur: 0.15, g: 0.6 },
  stone: { type: 'bandpass', f: 1500, q: 1.2, dur: 0.12, g: 0.8, tone: 180 },
  wood: { type: 'bandpass', f: 520, q: 2.2, dur: 0.13, g: 0.9, tone: 140 },
  sand: { type: 'highpass', f: 2600, q: 0.6, dur: 0.18, g: 0.45 },
  gravel: { type: 'bandpass', f: 1100, q: 0.7, dur: 0.17, g: 0.7 },
  snow: { type: 'lowpass', f: 1800, q: 0.5, dur: 0.15, g: 0.4 },
  glass: { type: 'highpass', f: 3500, q: 1, dur: 0.1, g: 0.6, tone: 1800 },
  metal: { type: 'bandpass', f: 2500, q: 4, dur: 0.12, g: 0.7, tone: 900 },
  water: { type: 'lowpass', f: 600, q: 1, dur: 0.2, g: 0.5 },
  lava: { type: 'lowpass', f: 400, q: 1, dur: 0.2, g: 0.5 },
  cloth: { type: 'lowpass', f: 1100, q: 0.5, dur: 0.14, g: 0.4 },
};

const Sound = {
  ctx: null, master: null, sfx: null, music: null, noise: null, reverb: null,
  sfxVol: 0.8, musicVol: 0.5, musicOn: true, musicTimer: null, musicPlaying: false,

  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }   // (an iPhone calls it 'interrupted' after a while in the background)
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.applyVolumes();
    // white noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // reverb impulse
    const rl = ctx.sampleRate * 3.2;
    const ir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < rl; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 2.6);
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.reverb.connect(wet); wet.connect(this.music);
  },

  // silent while the app is in the background (not suspended: the sounds made meanwhile would all play at once later)
  hush(on) { if (this.ctx) this.master.gain.value = on ? 0 : 0.9; },

  applyVolumes() {
    if (!this.ctx) return;
    this.sfx.gain.value = this.sfxVol;
    this.music.gain.value = this.musicOn ? this.musicVol * 0.6 : 0;
  },

  noiseBurst(type, freq, q, dur, gain, delay = 0, rate = 1, dest) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise; src.playbackRate.value = rate;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = freq; flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(dest || this.sfx);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  },

  // oscillator voice with optional vibrato, filter and sustain (used for animal / monster calls)
  voice(dest, o) {
    const ctx = this.ctx, t = ctx.currentTime + (o.delay || 0), dur = o.dur;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sawtooth';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    if (o.vib) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = o.vib; lg.gain.value = o.vibDepth || 10;
      lfo.connect(lg); lg.connect(osc.frequency);
      lfo.start(t); lfo.stop(t + dur + 0.05);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack || 0.015));
    if (o.sustain) g.gain.linearRampToValueAtTime(o.gain * 0.75, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter; f.frequency.value = o.ff; f.Q.value = o.q || 1;
      osc.connect(f); f.connect(g);
    } else osc.connect(g);
    g.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.05);
  },

  // gain + stereo pan node for a sound at a world position (null when out of earshot)
  lx: 0, ly: 0, lz: 0, lyaw: 0,
  setListener(x, y, z, yaw) { this.lx = x; this.ly = y; this.lz = z; this.lyaw = yaw; },
  spatial(x, y, z, range) {
    if (!this.ctx) return null;
    const dx = x - this.lx, dy = y - this.ly, dz = z - this.lz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz), r = range || 16;
    if (d > r) return null;
    const g = this.ctx.createGain();
    g.gain.value = Math.pow(1 - d / r, 1.4);
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      const rx = Math.cos(this.lyaw), rz = -Math.sin(this.lyaw);
      p.pan.value = d > 0.05 ? clamp((dx * rx + dz * rz) / d, -1, 1) * 0.7 : 0;
      g.connect(p); p.connect(this.sfx);
    } else g.connect(this.sfx);
    return g;
  },

  mob(type, kind, x, y, z) {
    const d = this.spatial(x, y, z, type === 'ender_dragon' ? 140 : kind === 'idle' ? 16 : 22);
    if (!d) return;
    const r = 0.9 + Math.random() * 0.2, R = Math.random;
    switch (type + '.' + kind) {
      case 'pig.idle':
        this.voice(d, { f0: 240 * r, f1: 170 * r, dur: 0.13, gain: 0.24, filter: 'lowpass', ff: 900, q: 3 });
        this.voice(d, { f0: 220 * r, f1: 150 * r, dur: 0.16, gain: 0.22, filter: 'lowpass', ff: 850, q: 3, delay: 0.17 });
        break;
      case 'pig.hurt':
        this.voice(d, { f0: 520 * r, f1: 330 * r, dur: 0.1, gain: 0.26, filter: 'lowpass', ff: 1500, q: 4 });
        this.voice(d, { f0: 500 * r, f1: 300 * r, dur: 0.12, gain: 0.24, filter: 'lowpass', ff: 1500, q: 4, delay: 0.11 });
        break;
      case 'pig.death': this.voice(d, { f0: 420 * r, f1: 110 * r, dur: 0.6, gain: 0.26, filter: 'lowpass', ff: 1200, q: 3 }); break;
      case 'cow.idle': this.voice(d, { f0: 150 * r, f1: 112 * r, dur: 1.1, gain: 0.3, filter: 'lowpass', ff: 520, q: 4, vib: 5, vibDepth: 4, sustain: true, attack: 0.12 }); break;
      case 'cow.hurt': this.voice(d, { f0: 240 * r, f1: 160 * r, dur: 0.35, gain: 0.28, filter: 'lowpass', ff: 900, q: 3 }); break;
      case 'cow.death': this.voice(d, { f0: 190 * r, f1: 70 * r, dur: 1.0, gain: 0.28, filter: 'lowpass', ff: 600, q: 3, sustain: true }); break;
      case 'sheep.idle': this.voice(d, { f0: 340 * r, f1: 300 * r, dur: 0.6, gain: 0.22, filter: 'bandpass', ff: 1300, q: 1.2, vib: 23, vibDepth: 28, sustain: true, attack: 0.05 }); break;
      case 'sheep.hurt': this.voice(d, { f0: 450 * r, f1: 380 * r, dur: 0.28, gain: 0.24, filter: 'bandpass', ff: 1500, q: 1.2, vib: 25, vibDepth: 30 }); break;
      case 'sheep.death': this.voice(d, { f0: 380 * r, f1: 200 * r, dur: 0.8, gain: 0.24, filter: 'bandpass', ff: 1200, q: 1.2, vib: 20, vibDepth: 30, sustain: true }); break;
      case 'sheep.eat': for (let i = 0; i < 4; i++) this.noiseBurst('lowpass', 1500, 1, 0.07, 0.35, i * 0.12, 1, d); break;
      case 'zombie.idle':
        this.voice(d, { f0: 100 * r, f1: 74 * r, dur: 1.2, gain: 0.34, filter: 'lowpass', ff: 420, q: 5, vib: 4, vibDepth: 6, sustain: true, attack: 0.2 });
        this.noiseBurst('lowpass', 320, 1, 1.0, 0.12, 0, 1, d);
        break;
      case 'zombie.hurt':
        this.voice(d, { f0: 170 * r, f1: 95 * r, dur: 0.3, gain: 0.32, filter: 'lowpass', ff: 700, q: 4 });
        this.noiseBurst('lowpass', 600, 1, 0.2, 0.2, 0, 1, d);
        break;
      case 'zombie.death': this.voice(d, { f0: 130 * r, f1: 45 * r, dur: 1.1, gain: 0.32, filter: 'lowpass', ff: 500, q: 4, sustain: true }); break;
      case 'skeleton.idle': for (let i = 0; i < 5; i++) this.noiseBurst('bandpass', 2600 * r, 5, 0.035, 0.4, i * 0.06 + R() * 0.02, 1, d); break;
      case 'skeleton.hurt':
        for (let i = 0; i < 4; i++) this.noiseBurst('bandpass', 3000 * r, 5, 0.03, 0.45, i * 0.04, 1, d);
        this.voice(d, { type: 'square', f0: 700 * r, f1: 480 * r, dur: 0.12, gain: 0.07 });
        break;
      case 'skeleton.death': for (let i = 0; i < 10; i++) this.noiseBurst('bandpass', 2200 + R() * 1500, 5, 0.035, 0.4, i * 0.05 + R() * 0.03, 1, d); break;
      case 'skeleton.shoot': this.bow(d); break;
      case 'spider.idle': for (let i = 0; i < 5; i++) this.noiseBurst('bandpass', 3600 * r, 3, 0.05, 0.32, i * 0.07, 1, d); break;
      case 'spider.hurt':
        this.noiseBurst('bandpass', 2200, 2, 0.18, 0.38, 0, 1, d);
        this.voice(d, { type: 'square', f0: 900 * r, f1: 600 * r, dur: 0.1, gain: 0.06 });
        break;
      case 'spider.death':
        this.noiseBurst('highpass', 2500, 0.8, 0.8, 0.3, 0, 1, d);
        this.voice(d, { type: 'square', f0: 700 * r, f1: 200 * r, dur: 0.5, gain: 0.06 });
        break;
      // villagers: nasal "hrmm" murmurs
      case 'villager.idle':
        this.voice(d, { f0: 210 * r, f1: 190 * r, dur: 0.28, gain: 0.2, filter: 'bandpass', ff: 950, q: 2.2, vib: 8, vibDepth: 7, attack: 0.04 });
        this.voice(d, { f0: 240 * r, f1: 175 * r, dur: 0.34, gain: 0.2, filter: 'bandpass', ff: 900, q: 2.2, vib: 8, vibDepth: 7, delay: 0.3, attack: 0.04 });
        break;
      case 'villager.no':
        this.voice(d, { f0: 260 * r, f1: 220 * r, dur: 0.18, gain: 0.22, filter: 'bandpass', ff: 1000, q: 2, attack: 0.03 });
        this.voice(d, { f0: 230 * r, f1: 170 * r, dur: 0.3, gain: 0.22, filter: 'bandpass', ff: 900, q: 2, delay: 0.2, attack: 0.03 });
        break;
      case 'villager.hurt': this.voice(d, { f0: 330 * r, f1: 240 * r, dur: 0.25, gain: 0.24, filter: 'bandpass', ff: 1200, q: 2 }); break;
      case 'villager.death': this.voice(d, { f0: 300 * r, f1: 110 * r, dur: 0.8, gain: 0.24, filter: 'bandpass', ff: 1000, q: 2, sustain: true }); break;
      // iron golems: clanking metal
      case 'iron_golem.hurt':
        this.noiseBurst('bandpass', 1800 * r, 3, 0.18, 0.55, 0, 1, d);
        this.voice(d, { type: 'triangle', f0: 320 * r, f1: 240 * r, dur: 0.22, gain: 0.18 });
        break;
      case 'iron_golem.death':
        for (let i = 0; i < 3; i++) this.noiseBurst('bandpass', 1400 - i * 300, 3, 0.3, 0.5, i * 0.18, 1, d);
        this.voice(d, { type: 'triangle', f0: 160, f1: 60, dur: 1.0, gain: 0.25 });
        break;
      case 'iron_golem.attack':
        this.noiseBurst('lowpass', 320, 1, 0.3, 0.9, 0, 0.7, d);
        this.voice(d, { type: 'sine', f0: 95, f1: 45, dur: 0.3, gain: 0.5 });
        break;
      case 'villager.yes':
        this.voice(d, { f0: 240 * r, f1: 300 * r, dur: 0.2, gain: 0.22, filter: 'bandpass', ff: 1000, q: 2, attack: 0.03 });
        this.voice(d, { f0: 280 * r, f1: 330 * r, dur: 0.22, gain: 0.2, filter: 'bandpass', ff: 1050, q: 2, delay: 0.2, attack: 0.03 });
        break;
      // creepers: silent until they hiss
      case 'creeper.fuse': {
        const dd = this.spatial(x, y, z, 24);
        if (dd) { dd.gain.value = Math.max(dd.gain.value, 0.35); this.noiseBurst('highpass', 2600, 0.6, 1.5, 0.6, 0, 1, dd); this.noiseBurst('bandpass', 4200, 2, 1.3, 0.25, 0.1, 1, dd); }
        break;
      }
      case 'creeper.hurt': case 'creeper.death':
        this.noiseBurst('bandpass', 1600 * r, 1.4, kind === 'death' ? 0.6 : 0.25, 0.45, 0, 1, d);
        this.voice(d, { type: 'triangle', f0: 300 * r, f1: kind === 'death' ? 90 : 200, dur: kind === 'death' ? 0.5 : 0.2, gain: 0.12 });
        break;
      // chickens: clucks
      case 'chicken.idle':
        for (let i = 0; i < 3; i++) this.voice(d, { type: 'square', f0: (720 + R() * 140) * r, f1: 520 * r, dur: 0.07, gain: 0.07, filter: 'bandpass', ff: 1400, q: 3, delay: i * 0.13 });
        break;
      case 'chicken.hurt': this.voice(d, { type: 'square', f0: 1100 * r, f1: 700 * r, dur: 0.14, gain: 0.09, filter: 'bandpass', ff: 1600, q: 2 }); break;
      case 'chicken.death': this.voice(d, { type: 'square', f0: 1000 * r, f1: 400 * r, dur: 0.35, gain: 0.09, filter: 'bandpass', ff: 1400, q: 2 }); break;
      case 'chicken.plop': this.noiseBurst('lowpass', 500, 2, 0.08, 0.5, 0, 1, d); this.voice(d, { type: 'sine', f0: 260, f1: 140, dur: 0.1, gain: 0.25 }); break;
      // wolves: barks, a growl when biting, a yelp when hurt
      case 'wolf.idle':
        if (R() < 0.5) { this.voice(d, { f0: 420 * r, f1: 300 * r, dur: 0.12, gain: 0.22, filter: 'lowpass', ff: 1400, q: 3 }); this.voice(d, { f0: 440 * r, f1: 300 * r, dur: 0.12, gain: 0.2, filter: 'lowpass', ff: 1400, q: 3, delay: 0.22 }); }
        else for (let i = 0; i < 4; i++) this.noiseBurst('bandpass', 1100, 1.5, 0.1, 0.25, i * 0.16, 1, d);
        break;
      case 'wolf.growl': this.voice(d, { f0: 110 * r, f1: 90 * r, dur: 0.45, gain: 0.3, filter: 'lowpass', ff: 500, q: 4, vib: 28, vibDepth: 18 }); break;
      case 'wolf.hurt': this.voice(d, { f0: 900 * r, f1: 600 * r, dur: 0.18, gain: 0.22, filter: 'bandpass', ff: 1500, q: 2 }); break;
      case 'wolf.death': this.voice(d, { f0: 800 * r, f1: 250 * r, dur: 0.7, gain: 0.22, filter: 'bandpass', ff: 1300, q: 2, sustain: true }); break;
      // ----- the Nether -----
      case 'ghast.idle':   // a far, sad wail
        this.voice(d, { type: 'triangle', f0: 520 * r, f1: 380 * r, dur: 1.6, gain: 0.16, filter: 'bandpass', ff: 900, q: 2, vib: 5, vibDepth: 25, sustain: true, attack: 0.3 });
        this.voice(d, { type: 'sine', f0: 780 * r, f1: 560 * r, dur: 1.4, gain: 0.08, vib: 6, vibDepth: 30, sustain: true, attack: 0.3, delay: 0.1 });
        break;
      case 'ghast.charge':   // the scream before it spits
        this.voice(d, { type: 'sawtooth', f0: 900 * r, f1: 1400 * r, dur: 0.7, gain: 0.18, filter: 'bandpass', ff: 1600, q: 2, vib: 14, vibDepth: 60 });
        this.voice(d, { type: 'square', f0: 640 * r, f1: 1000 * r, dur: 0.6, gain: 0.06, filter: 'lowpass', ff: 2400, q: 1 });
        break;
      case 'ghast.shoot': case 'blaze.shoot':
        this.noiseBurst('lowpass', type === 'ghast' ? 700 : 1200, 1, type === 'ghast' ? 0.6 : 0.35, 0.5, 0, type === 'ghast' ? 0.6 : 0.9, d);
        this.voice(d, { type: 'sawtooth', f0: 160, f1: 60, dur: 0.4, gain: 0.12, filter: 'lowpass', ff: 600 });
        break;
      case 'ghast.hurt': this.voice(d, { type: 'sawtooth', f0: 1300 * r, f1: 900 * r, dur: 0.4, gain: 0.16, filter: 'bandpass', ff: 1800, q: 2, vib: 20, vibDepth: 80 }); break;
      case 'ghast.death': this.voice(d, { type: 'sawtooth', f0: 1100 * r, f1: 200 * r, dur: 1.6, gain: 0.18, filter: 'bandpass', ff: 1400, q: 1.5, vib: 9, vibDepth: 60, sustain: true }); break;
      case 'zombified_piglin.idle': case 'piglin.idle':
        this.voice(d, { f0: (type === 'piglin' ? 210 : 150) * r, f1: (type === 'piglin' ? 160 : 110) * r, dur: 0.22, gain: 0.26, filter: 'lowpass', ff: 800, q: 4, vib: 30, vibDepth: 14 });
        this.voice(d, { f0: (type === 'piglin' ? 230 : 160) * r, f1: (type === 'piglin' ? 150 : 100) * r, dur: 0.26, gain: 0.24, filter: 'lowpass', ff: 760, q: 4, vib: 28, vibDepth: 14, delay: 0.26 });
        break;
      case 'zombified_piglin.hurt': case 'piglin.hurt': this.voice(d, { f0: 420 * r, f1: 260 * r, dur: 0.2, gain: 0.26, filter: 'lowpass', ff: 1300, q: 4, vib: 35, vibDepth: 20 }); break;
      case 'zombified_piglin.death': case 'piglin.death': this.voice(d, { f0: 360 * r, f1: 90 * r, dur: 0.8, gain: 0.26, filter: 'lowpass', ff: 1000, q: 4, vib: 25, vibDepth: 20, sustain: true }); break;
      case 'piglin.admire':   // a pleased snort
        this.voice(d, { f0: 300 * r, f1: 420 * r, dur: 0.18, gain: 0.24, filter: 'lowpass', ff: 1100, q: 4, vib: 30, vibDepth: 18 });
        this.voice(d, { f0: 340 * r, f1: 480 * r, dur: 0.2, gain: 0.22, filter: 'lowpass', ff: 1100, q: 4, vib: 30, vibDepth: 18, delay: 0.22 });
        break;
      case 'blaze.idle':   // a rattling breath
        this.noiseBurst('bandpass', 500 * r, 1.5, 0.7, 0.35, 0, 0.6, d);
        this.noiseBurst('bandpass', 380 * r, 1.5, 0.8, 0.3, 0.8, 0.5, d);
        break;
      case 'blaze.hurt': for (let i = 0; i < 3; i++) this.noiseBurst('bandpass', 2600 + R() * 1200, 6, 0.06, 0.4, i * 0.05, 1, d); this.voice(d, { f0: 400 * r, f1: 250 * r, dur: 0.25, gain: 0.12, filter: 'bandpass', ff: 900, q: 3 }); break;
      case 'blaze.death': this.noiseBurst('lowpass', 600, 1, 1.2, 0.5, 0, 0.5, d); this.voice(d, { f0: 300 * r, f1: 60 * r, dur: 1.1, gain: 0.14, filter: 'bandpass', ff: 700, q: 2, sustain: true }); break;
      case 'magma_cube.jump': case 'magma_cube.idle':
        this.noiseBurst('lowpass', 420, 2, 0.16, 0.45, 0, 0.7, d);
        this.voice(d, { type: 'sine', f0: 110 * r, f1: 70 * r, dur: 0.18, gain: 0.25 });
        break;
      case 'magma_cube.hurt': case 'magma_cube.death': this.noiseBurst('lowpass', 900, 3, 0.22, 0.5, 0, 0.9, d); this.voice(d, { type: 'sine', f0: 200 * r, f1: 90 * r, dur: 0.25, gain: 0.22 }); break;
      case 'wither_skeleton.idle': for (let i = 0; i < 5; i++) this.noiseBurst('bandpass', 1600 * r, 5, 0.04, 0.4, i * 0.07 + R() * 0.02, 1, d); break;
      case 'wither_skeleton.hurt': for (let i = 0; i < 4; i++) this.noiseBurst('bandpass', 1500 + R() * 900, 5, 0.04, 0.45, i * 0.04, 1, d); break;
      case 'wither_skeleton.death': for (let i = 0; i < 10; i++) this.noiseBurst('bandpass', 1300 + R() * 1000, 5, 0.04, 0.4, i * 0.05 + R() * 0.03, 1, d); break;
      // ----- the End -----
      case 'enderman.idle':   // a low, warbling murmur
        this.voice(d, { type: 'sawtooth', f0: 70 * r, f1: 55 * r, dur: 1.1, gain: 0.16, filter: 'lowpass', ff: 420, q: 6, vib: 11, vibDepth: 14, sustain: true, attack: 0.2 });
        this.voice(d, { type: 'sine', f0: 640 * r, f1: 420 * r, dur: 0.5, gain: 0.04, vib: 30, vibDepth: 60, delay: 0.4 });
        break;
      case 'enderman.scream':   // the shriek when it's provoked
        this.voice(d, { type: 'sawtooth', f0: 380 * r, f1: 1500 * r, dur: 0.9, gain: 0.2, filter: 'bandpass', ff: 1800, q: 1.5, vib: 24, vibDepth: 120 });
        this.voice(d, { type: 'square', f0: 140 * r, f1: 110 * r, dur: 1.0, gain: 0.07, filter: 'lowpass', ff: 600, vib: 13, vibDepth: 20 });
        break;
      case 'enderman.hurt': this.voice(d, { type: 'sawtooth', f0: 300 * r, f1: 140 * r, dur: 0.35, gain: 0.2, filter: 'bandpass', ff: 900, q: 2, vib: 30, vibDepth: 50 }); break;
      case 'enderman.death':
        this.voice(d, { type: 'sawtooth', f0: 260 * r, f1: 50 * r, dur: 1.4, gain: 0.2, filter: 'bandpass', ff: 700, q: 2, vib: 18, vibDepth: 60, sustain: true });
        this.enderTp(x, y, z);
        break;
      case 'silverfish.idle': for (let i = 0; i < 4; i++) this.noiseBurst('highpass', 5200 * r, 3, 0.03, 0.18, i * 0.05, 1, d); break;
      case 'silverfish.hurt': this.voice(d, { type: 'square', f0: 2200 * r, f1: 1600 * r, dur: 0.1, gain: 0.05 }); this.noiseBurst('highpass', 4800, 2, 0.08, 0.25, 0, 1, d); break;
      case 'silverfish.death': this.voice(d, { type: 'square', f0: 2000 * r, f1: 700 * r, dur: 0.3, gain: 0.05 }); break;
      case 'ender_dragon.idle': case 'ender_dragon.growl':   // a deep, rolling growl
        this.voice(d, { type: 'sawtooth', f0: 75 * r, f1: 52 * r, dur: 1.8, gain: 0.32, filter: 'lowpass', ff: 380, q: 5, vib: 7, vibDepth: 8, sustain: true, attack: 0.25 });
        this.noiseBurst('lowpass', 260, 1, 1.5, 0.3, 0.1, 0.5, d);
        break;
      case 'ender_dragon.roar':
        this.voice(d, { type: 'sawtooth', f0: 120 * r, f1: 70 * r, dur: 1.6, gain: 0.34, filter: 'bandpass', ff: 600, q: 1.4, vib: 9, vibDepth: 25, sustain: true, attack: 0.1 });
        this.noiseBurst('bandpass', 900, 0.8, 1.3, 0.35, 0, 0.7, d);
        break;
      case 'ender_dragon.flap': this.noiseBurst('lowpass', 320, 0.7, 0.45, 0.55, 0, 0.5, d); this.noiseBurst('lowpass', 260, 0.7, 0.4, 0.4, 0.32, 0.45, d); break;
      case 'ender_dragon.shoot': this.noiseBurst('bandpass', 700, 1, 0.6, 0.5, 0, 0.7, d); this.voice(d, { type: 'sawtooth', f0: 220, f1: 90, dur: 0.5, gain: 0.15, filter: 'lowpass', ff: 700 }); break;
      case 'ender_dragon.hurt': this.voice(d, { type: 'sawtooth', f0: 160 * r, f1: 90 * r, dur: 0.6, gain: 0.3, filter: 'bandpass', ff: 700, q: 2, vib: 12, vibDepth: 25 }); break;
      case 'ender_dragon.death':
        this.voice(d, { type: 'sawtooth', f0: 150 * r, f1: 40 * r, dur: 6, gain: 0.32, filter: 'bandpass', ff: 600, q: 1.2, vib: 6, vibDepth: 30, sustain: true, attack: 0.2 });
        this.noiseBurst('lowpass', 400, 1, 5, 0.3, 0, 0.4, d);
        break;
    }
  },
  // an X더맨 (or a pearl's thrower) vanishing and appearing: a quick wobbling whoosh
  enderTp(x, y, z) {
    const d = this.spatial(x, y, z, 18);
    if (!d) return;
    this.voice(d, { type: 'sine', f0: 420, f1: 1300, dur: 0.35, gain: 0.18, vib: 35, vibDepth: 120 });
    this.noiseBurst('bandpass', 1600, 1.2, 0.3, 0.25, 0, 1, d);
  },
  // an X더 포탈 opening: a huge chord heard everywhere
  endPortalOpen() {
    if (!this.ctx) return;
    [130.8, 196, 261.6, 311.1, 392].forEach((f, i) => this.tone(f, 4.5, i < 2 ? 'sawtooth' : 'triangle', 0.09, f * 0.99, i * 0.03));
    this.noiseBurst('lowpass', 500, 0.7, 3.5, 0.4, 0, 0.4);
  },
  // Bed Wars: a bed destroyed (own: this player's team's), heard everywhere
  bedGone(own) {
    if (!this.ctx) return;
    (own ? [220, 207, 165] : [330, 440, 660]).forEach((f, i) => this.tone(f, own ? 1.4 : 0.35, own ? 'sawtooth' : 'triangle', 0.14, own ? f * 0.8 : f, i * (own ? 0.18 : 0.1)));
    this.noiseBurst('lowpass', own ? 400 : 900, 0.8, own ? 1.2 : 0.5, 0.3, 0, 0.5);
  },
  eyePlace(x, y, z) {
    const d = this.spatial(x, y, z, 16);
    if (d) { this.tone(880, 0.25, 'triangle', 0.15, 1320, 0, d); this.noiseBurst('bandpass', 2400, 2, 0.12, 0.3, 0, 1, d); }
  },
  // ---- the newer things: chests, buckets, experience, enchanting, trading, fishing, throwing ----
  chest(open, x, y, z) {
    const d = this.spatial(x, y, z, 16);
    if (!d) return;
    this.noiseBurst('bandpass', open ? 700 : 500, 2, 0.22, 0.5, 0, 1, d);
    this.voice(d, { type: 'triangle', f0: open ? 160 : 210, f1: open ? 260 : 120, dur: 0.25, gain: 0.14 });
    if (!open) this.noiseBurst('lowpass', 400, 1, 0.08, 0.6, 0.18, 1, d);
  },
  bucket(fill, lava) {
    if (!this.ctx) return;
    if (lava) { this.noiseBurst('lowpass', 300, 1, 0.5, 0.5); this.tone(90, 0.4, 'sine', 0.2, 60); return; }
    for (let i = 0; i < 4; i++) this.noiseBurst('lowpass', 900 + (fill ? i : -i) * 200, 1, 0.12, 0.35, i * 0.07);
  },
  fizz(x, y, z) {
    const d = this.spatial(x, y, z, 16);
    if (d) { this.noiseBurst('highpass', 3500, 0.7, 0.6, 0.45, 0, 1, d); this.noiseBurst('highpass', 5000, 0.7, 0.4, 0.2, 0.15, 1, d); }
  },
  orb() { if (this.ctx) this.tone(1300 + Math.random() * 900, 0.12, 'sine', 0.12, 1900 + Math.random() * 600); },
  levelUp() {
    if (!this.ctx) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.16, f * 1.01, i * 0.09));
  },
  enchant() {
    if (!this.ctx) return;
    for (let i = 0; i < 6; i++) this.tone(900 + Math.random() * 1400, 0.5, 'sine', 0.07, 2600, i * 0.06);
    this.noiseBurst('highpass', 5000, 1, 0.6, 0.12);
  },
  trade() { if (this.ctx) { this.tone(880, 0.1, 'triangle', 0.15, 1100); this.tone(1320, 0.14, 'triangle', 0.12, 1600, 0.08); } },
  drink() { if (this.ctx) for (let i = 0; i < 3; i++) this.noiseBurst('lowpass', 600, 2, 0.1, 0.4, i * 0.12); },
  milk(x, y, z) { const d = this.spatial(x, y, z, 12); if (d) for (let i = 0; i < 3; i++) this.noiseBurst('lowpass', 900, 1.5, 0.1, 0.4, i * 0.1, 1, d); },
  throw() { if (this.ctx) this.noiseBurst('bandpass', 900, 0.8, 0.16, 0.25); },
  cast() { if (this.ctx) { this.noiseBurst('bandpass', 1500, 0.8, 0.25, 0.3); this.tone(600, 0.2, 'triangle', 0.06, 300); } },
  splashSmall(x, y, z, big) {
    const d = this.spatial(x, y, z, 24);
    if (d) { this.noiseBurst('lowpass', big ? 1600 : 1200, 0.7, big ? 0.35 : 0.2, big ? 0.6 : 0.35, 0, 1, d); this.noiseBurst('bandpass', 2600, 1, 0.15, 0.2, 0.05, 1, d); }
  },
  glass(x, y, z) {
    const d = this.spatial(x, y, z, 24);
    if (!d) return;
    this.noiseBurst('highpass', 3500, 1, 0.15, 0.5, 0, 1, d);
    for (let i = 0; i < 4; i++) this.tone(2400 + Math.random() * 1800, 0.25, 'sine', 0.1, 900, i * 0.03, d);
  },
  eggBreak(x, y, z) { const d = this.spatial(x, y, z, 16); if (d) this.noiseBurst('bandpass', 1800, 1.2, 0.1, 0.4, 0, 1, d); },
  door(open, x, y, z) {
    const d = this.spatial(x, y, z, 16);
    if (!d) return;
    this.noiseBurst('bandpass', open ? 650 : 500, 2.5, 0.16, 0.6, 0, 1, d);
    this.voice(d, { type: 'triangle', f0: open ? 180 : 140, f1: open ? 240 : 100, dur: 0.14, gain: 0.12 });
  },
  equip() {
    if (!this.ctx) return;
    this.noiseBurst('bandpass', 2600, 2, 0.08, 0.35);
    this.tone(700, 0.1, 'triangle', 0.12, 1000, 0.04);
  },
  // ----- nether portals, fire -----
  portalOpen(x, y, z) {
    const d = this.spatial(x, y, z, 24);
    if (!d) return;
    this.voice(d, { type: 'sine', f0: 120, f1: 480, dur: 1.4, gain: 0.3, vib: 7, vibDepth: 30, sustain: true, attack: 0.05 });
    this.noiseBurst('bandpass', 800, 1.5, 1.2, 0.3, 0, 0.5, d);
  },
  // the hum near a portal
  portalHum(x, y, z) {
    const d = this.spatial(x, y, z, 10);
    if (!d) return;
    this.voice(d, { type: 'sine', f0: 92, f1: 88, dur: 3, gain: 0.2, vib: 3, vibDepth: 6, sustain: true, attack: 0.8 });
    this.voice(d, { type: 'triangle', f0: 184, f1: 190, dur: 3, gain: 0.05, vib: 5, vibDepth: 12, sustain: true, attack: 0.8 });
  },
  // a rising whoosh while a portal pulls the player in
  portalTrigger() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.voice(this.sfx, { type: 'sine', f0: 90, f1: 420, dur: 4, gain: 0.22, vib: 6, vibDepth: 18, sustain: true, attack: 0.4 });
    this.voice(this.sfx, { type: 'triangle', f0: 180, f1: 840, dur: 4, gain: 0.06, vib: 9, vibDepth: 30, sustain: true, attack: 0.6 });
  },
  portalTravel() {
    if (!this.ctx) return;
    this.noiseBurst('lowpass', 1400, 1, 1.4, 0.55, 0, 0.5);
    this.tone(520, 1.2, 'sine', 0.2, 120);
  },
  fireCrackle(x, y, z) {
    const d = this.spatial(x, y, z, 10);
    if (!d) return;
    for (let i = 0; i < 4; i++) this.noiseBurst('highpass', 2400 + Math.random() * 2000, 1, 0.03, 0.25 + Math.random() * 0.2, Math.random() * 0.5, 1, d);
    this.noiseBurst('lowpass', 300, 0.7, 0.8, 0.12, 0, 0.4, d);
  },
  fireball(x, y, z) {
    const d = this.spatial(x, y, z, 16);
    if (d) this.noiseBurst('lowpass', 900, 1, 0.45, 0.5, 0, 0.8, d);
  },
  extinguish(x, y, z) {
    const d = this.spatial(x, y, z, 12);
    if (d) this.noiseBurst('highpass', 2000, 0.8, 0.35, 0.4, 0, 1, d);
  },
  // the Nether: a low rumbling drone and darker music; the End: a thin hollow wind and strange music
  setDimension(dim) {
    if (dim === this.dimMood) return;
    this.dimMood = dim;
    this.netherMood = dim === 'nether';
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.netherSrc) this.stopDrone();
    if (dim !== 'overworld') {
      const end = dim === 'end';
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = end ? 0.6 : 0.25;
      const lp = ctx.createBiquadFilter(); lp.type = end ? 'bandpass' : 'lowpass'; lp.frequency.value = end ? 420 : 140; lp.Q.value = end ? 4 : 2;
      const g = ctx.createGain(); g.gain.value = 0;
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = end ? 0.05 : 0.07; lg.gain.value = end ? 180 : 60; lfo.connect(lg); lg.connect(lp.frequency);
      src.connect(lp); lp.connect(g); g.connect(this.sfx);
      src.start(); lfo.start();
      g.gain.setTargetAtTime(end ? 0.22 : 0.5, ctx.currentTime, 1.5);
      this.netherSrc = src; this.netherLfo = lfo; this.netherGain = g;
    }
  },
  setNether(on) { this.setDimension(on ? 'nether' : 'overworld'); },
  stopDrone() {
    const ctx = this.ctx;
    if (this.netherSrc) {
      const src = this.netherSrc, lfo = this.netherLfo;
      this.netherGain.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
      setTimeout(() => { try { src.stop(); lfo.stop(); } catch (e) { /* already stopped */ } }, 3000);
      this.netherSrc = null; this.netherLfo = null; this.netherGain = null;
    }
  },
  // looping rain hiss; muffled under a roof
  rain(level, muffled) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.rainGain) {
      if (level <= 0.01) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(lp); lp.connect(hp); hp.connect(g); g.connect(this.sfx);
      src.start();
      this.rainSrc = src; this.rainGain = g; this.rainLp = lp;
    }
    this.rainGain.gain.setTargetAtTime(level * 0.2, ctx.currentTime, 0.4);
    this.rainLp.frequency.setTargetAtTime(muffled ? 700 : 2400, ctx.currentTime, 0.3);
    if (level <= 0.01 && this.rainGain.gain.value < 0.004) {
      try { this.rainSrc.stop(); } catch (e) { /* already stopped */ }
      this.rainSrc = null; this.rainGain = null; this.rainLp = null;
    }
  },
  thunder(dist) {
    if (!this.ctx) return;
    const v = clamp(1.25 - dist / 160, 0.25, 1), delay = Math.min(2.5, dist / 110);
    if (dist < 24) this.noiseBurst('highpass', 1800, 0.7, 0.3, 0.6 * v, 0);
    this.noiseBurst('lowpass', 200, 0.8, 3.4, 0.95 * v, delay, 0.35);
    this.noiseBurst('lowpass', 520, 0.7, 1.4, 0.55 * v, delay + 0.05, 0.6);
    this.tone(55, 2.6, 'sine', 0.45 * v, 30, delay);
  },
  bow(dest) {
    if (!this.ctx) return;
    this.noiseBurst('bandpass', 1600, 1, 0.14, 0.4, 0, 1, dest);
    this.tone(520, 0.14, 'triangle', 0.15, 160, 0, dest);
  },
  // a pistol shot: at a place, or (without one) in the player's own hand
  gunshot(x, y, z) {
    const d = x === undefined ? this.sfx : this.spatial(x, y, z, 64);
    if (!d) return;
    this.noiseBurst('highpass', 1600, 0.7, 0.07, 0.75, 0, 1, d);
    this.noiseBurst('lowpass', 1300, 0.8, 0.2, 0.9, 0, 0.8, d);
    this.noiseBurst('lowpass', 420, 0.7, 0.5, 0.35, 0.03, 0.6, d);
    this.tone(170, 0.13, 'triangle', 0.55, 48, 0, d);
  },
  bulletHit(x, y, z) {
    const d = this.spatial(x, y, z, 24);
    if (!d) return;
    this.noiseBurst('bandpass', 2600, 1.5, 0.05, 0.6, 0, 1, d);
    this.tone(1500 + Math.random() * 900, 0.12, 'sine', 0.06, 700, 0.01, d);
  },
  // a hit stopped by a shield: a dull knock on the boards, the frame ringing a little
  shieldBlock(x, y, z) {
    const d = this.spatial(x, y, z, 24);
    if (!d) return;
    const v = 0.92 + Math.random() * 0.16;
    this.noiseBurst('lowpass', 700 * v, 1.2, 0.12, 0.9, 0, 0.9, d);
    this.tone(190 * v, 0.14, 'triangle', 0.5, 95, 0, d);
    this.tone(1180 * v, 0.22, 'sine', 0.09, 1060 * v, 0.005, d);
  },
  shieldBreak(x, y, z) {
    const d = this.spatial(x, y, z, 24);
    if (!d) return;
    for (let i = 0; i < 4; i++) this.noiseBurst('bandpass', 900 + Math.random() * 900, 2, 0.07, 0.8, i * 0.045, 1, d);
    this.tone(260, 0.3, 'sawtooth', 0.16, 70, 0, d);
    this.tone(820, 0.3, 'sine', 0.1, 420, 0.05, d);
  },
  // reloading: 0 the magazine let go, 1 the new one pushed in, 2 the slide snapping shut
  gunClack(step, x, y, z) {
    const d = x === undefined ? this.sfx : this.spatial(x, y, z, 16);
    if (!d) return;
    const [f, g, low] = [[2400, 0.4, 420], [1500, 0.7, 210], [2100, 0.8, 300]][step];
    this.noiseBurst('bandpass', f, 2.5, 0.04, g, 0, 1, d);
    this.noiseBurst('highpass', 3600, 1, 0.025, g * 0.6, step === 2 ? 0.06 : 0.02, 1, d);
    this.tone(low, 0.05, 'square', 0.07, low * 0.6, 0, d);
  },
  dryFire() {
    if (!this.ctx) return;
    this.noiseBurst('highpass', 3200, 1, 0.025, 0.4);
    this.noiseBurst('bandpass', 1800, 3, 0.03, 0.3, 0.05);
  },
  arrowHit(x, y, z) {
    const d = this.spatial(x, y, z, 20);
    if (!d) return;
    this.noiseBurst('lowpass', 1000, 1, 0.07, 0.5, 0, 1, d);
    this.tone(220, 0.06, 'sine', 0.2, 120, 0, d);
  },
  hit(crit) {
    if (!this.ctx) return;
    this.noiseBurst('lowpass', 1400, 1, 0.09, 0.55);
    this.tone(160, 0.08, 'sine', 0.3, 90);
    if (crit) this.tone(1800, 0.12, 'triangle', 0.1, 1200, 0.02);
  },
  fuse(x, y, z) {
    const d = this.spatial(x, y, z, 24);
    if (!d) return;
    this.noiseBurst('highpass', 3000, 0.7, 1.4, 0.35, 0, 1, d);
    this.noiseBurst('bandpass', 5000, 2, 0.8, 0.15, 0.3, 1, d);
  },
  ignite() {
    if (!this.ctx) return;
    this.noiseBurst('highpass', 4500, 1, 0.08, 0.5);
    this.noiseBurst('bandpass', 2500, 2, 0.15, 0.3, 0.05);
  },
  explode(x, y, z) {
    const d = this.spatial(x, y, z, 64);
    if (!d) return;
    d.gain.value = Math.max(d.gain.value, 0.25);
    this.noiseBurst('lowpass', 900, 0.7, 1.8, 1.0, 0, 0.6, d);
    this.noiseBurst('lowpass', 260, 1, 2.4, 1.0, 0, 0.4, d);
    this.noiseBurst('bandpass', 2500, 0.8, 0.5, 0.4, 0.02, 1, d);
    this.tone(70, 1.6, 'sine', 0.9, 28, 0, d);
    for (let i = 0; i < 6; i++) this.noiseBurst('bandpass', 1200 + Math.random() * 2000, 3, 0.05, 0.25, 0.25 + Math.random() * 0.9, 1, d);
  },
  swing() { if (this.ctx) this.noiseBurst('bandpass', 700, 0.8, 0.14, 0.12); },
  shear(x, y, z) {
    const d = this.spatial(x, y, z, 16);
    if (!d) return;
    this.noiseBurst('highpass', 4000, 1, 0.04, 0.5, 0, 1, d);
    this.noiseBurst('highpass', 4200, 1, 0.04, 0.5, 0.09, 1, d);
  },

  tone(freq, dur, type, gain, slideTo, delay = 0, dest) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx);
    o.start(t); o.stop(t + dur + 0.05);
  },

  matSound(mat, scale, gainMul, delay) {
    const m = MAT_SOUND[mat] || MAT_SOUND.stone;
    const v = 0.9 + Math.random() * 0.2;
    this.noiseBurst(m.type, m.f * v, m.q, m.dur * scale, m.g * gainMul, delay || 0, v);
    if (m.tone) this.tone(m.tone * v, m.dur * scale * 0.8, 'triangle', 0.18 * gainMul, m.tone * 0.6, delay || 0);
  },

  break(mat) {
    if (!this.ctx) return;
    this.matSound(mat, 1.6, 1);
    this.matSound(mat, 1.2, 0.6, 0.05);
    if (mat === 'glass') for (let i = 0; i < 4; i++) this.tone(2400 + Math.random() * 1800, 0.25, 'sine', 0.12, 900, i * 0.03);
  },
  place(mat) { if (this.ctx) this.matSound(mat, 1.1, 0.9); },
  dig(mat) { if (this.ctx) this.matSound(mat, 0.8, 0.45); },
  step(mat, mul) { if (this.ctx) this.matSound(mat, 0.7, 0.22 * (mul || 1)); },
  hurt() {
    if (!this.ctx) return;
    this.tone(320, 0.22, 'square', 0.18, 140);
    this.noiseBurst('lowpass', 800, 1, 0.12, 0.3);
  },
  eat() {
    if (!this.ctx) return;
    for (let i = 0; i < 3; i++) this.noiseBurst('bandpass', 1400 + Math.random() * 600, 2, 0.07, 0.4, i * 0.09);
  },
  burp() { if (this.ctx) this.tone(140, 0.3, 'sawtooth', 0.12, 90); },
  pop() { if (this.ctx) this.tone(500 + Math.random() * 300, 0.09, 'sine', 0.25, 1300); },
  click() { if (this.ctx) { this.tone(900, 0.05, 'square', 0.08, 600); } },
  craft() { if (this.ctx) { this.tone(600, 0.08, 'triangle', 0.2, 900); this.tone(900, 0.12, 'triangle', 0.18, 1300, 0.07); } },
  splash() { if (this.ctx) { this.noiseBurst('lowpass', 1200, 0.7, 0.45, 0.5); this.noiseBurst('bandpass', 2400, 1, 0.3, 0.2, 0.08); } },
  death() { if (this.ctx) { this.tone(300, 0.9, 'sawtooth', 0.15, 60); } },

  // ---- ambient music: slow pentatonic phrases with reverb and long gaps ----
  startMusic() {
    if (!this.ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.scheduleMusic(2);
  },
  stopMusic() {
    this.musicPlaying = false;
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = null;
  },
  scheduleMusic(delaySec) {
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = setTimeout(() => {
      if (!this.musicPlaying) return;
      const dur = this.playPhrase();
      this.scheduleMusic(dur + 8 + Math.random() * 14);
    }, delaySec * 1000);
  },
  note(freq, t, len, gain) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(gain * 0.35, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = freq * 2.001;
    const g2 = ctx.createGain(); g2.gain.value = 0.18;
    o1.connect(g); o2.connect(g2); g2.connect(g);
    g.connect(this.music); g.connect(this.reverb);
    o1.start(t); o2.start(t); o1.stop(t + len + 0.1); o2.stop(t + len + 0.1);
  },
  playPhrase() {
    const ctx = this.ctx;
    // in the Nether: low, minor and slow; in the End: drifting whole tones
    const dark = !!this.netherMood, end = this.dimMood === 'end';
    const roots = end ? [110, 123.47, 98.0] : dark ? [130.81, 116.54, 98.0] : [261.63, 220.0, 174.61, 196.0]; // C A F G (Nether: C Bb G)
    const scale = end ? [0, 2, 4, 6, 8, 10, 12, 14, 16] : dark ? [0, 3, 5, 6, 7, 10, 12, 15] : [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    const root = roots[Math.random() * roots.length | 0];
    const base = end ? 220 : dark ? 196.0 : 261.63;
    let t = ctx.currentTime + 0.1;
    const n = 6 + (Math.random() * 8 | 0);
    this.note(root / 2, t, 6, 0.16);
    let idx = Math.random() * 5 | 0;
    for (let i = 0; i < n; i++) {
      idx = clamp(idx + (Math.random() * 5 | 0) - 2, 0, scale.length - 1);
      const f = base * Math.pow(2, scale[idx] / 12);
      this.note(f, t, 2.8, 0.09 + Math.random() * 0.04);
      if (Math.random() < 0.25) this.note(f * Math.pow(2, -5 / 12), t, 2.8, 0.05);
      t += [0.5, 0.75, 1, 1, 1.5][Math.random() * 5 | 0];
      if (i === (n >> 1)) this.note(root / 2 * 1.5, t, 5, 0.12);
    }
    return t - ctx.currentTime + 3;
  },
};
