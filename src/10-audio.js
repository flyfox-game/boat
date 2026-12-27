/* ==========================================================================
   10-audio.js — Web Audio 实时合成音频引擎
   自适应昼夜配乐（菜单 / 比赛 / 暂停 / 结算全程播放）、海浪环境声、引擎声与音效
   ========================================================================== */

const MUSIC_SCORES = {
  day: {
    bpm: 112,
    chords: [
      [53, 57, 60, 64], // Fmaj7
      [55, 59, 62, 66], // G6
      [57, 60, 64, 67], // Am7
      [48, 52, 55, 59], // Cmaj7
    ],
    bass: [1, 0, 1, 0, 1, 0, 2, 0, 1, 0, 1, 0, 1, 0, 2, 0],
    arp: [0, -1, 1, 2, 3, -1, 2, 1, 0, -1, 1, 2, 4, -1, 3, 2],
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    openHat: [2, 6, 10, 14],
    closedHat: [1, 3, 5, 7, 9, 11, 13, 15],
  },
  night: {
    bpm: 96,
    chords: [
      [45, 48, 52, 55], // Am7
      [41, 45, 48, 52], // Fmaj7
      [48, 52, 55, 59], // Cmaj7
      [43, 47, 50, 53], // G7-ish
    ],
    bass: [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 2, 0],
    arp: [0, -1, -1, 2, -1, 3, -1, 1, 0, -1, 2, -1, 4, -1, 3, -1],
    kick: [0, 7, 8, 10],
    snare: [8],
    openHat: [6, 14],
    closedHat: [2, 4, 10, 12],
  },
};

function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.engineBus = null;
    this.analyser = null;
    this.noiseBuffer = null;
    this.unlocked = false;
    this.muted = false;
    this.mood = 'day';
    this.scene = 'menu';
    this.paused = false;
    this.musicRunning = false;
    this.schedulerId = null;
    this.step = 0;
    this.nextNoteTime = 0;
    this.scheduledNotes = 0;
    this.barCount = 0;
    this.sfxLog = [];
    this.engine = null;
    this.ambience = null;
    this._levelBuf = null;
    this._unlockResolvers = [];
  }

  get bpm() { return MUSIC_SCORES[this.mood].bpm; }

  ensureContext() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0.0001 : 0.9;
      const comp = this.ctx.createDynamicsCompressor ? this.ctx.createDynamicsCompressor() : null;
      if (comp) {
        comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
        this.master.connect(comp);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        comp.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      } else {
        this.master.connect(this.ctx.destination);
      }
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.34;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.62;
      this.sfxBus.connect(this.master);
      this.engineBus = this.ctx.createGain();
      this.engineBus.gain.value = 1;
      this.engineBus.connect(this.master);
      // 白噪声缓冲
      const len = Math.floor(this.ctx.sampleRate * 2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
      this._levelBuf = new Uint8Array(this.analyser ? this.analyser.fftSize : 1024);
      return true;
    } catch (e) {
      this.ctx = null;
      return false;
    }
  }

  unlock() {
    if (!this.ensureContext()) return Promise.resolve(false);
    const finish = () => {
      if (this.unlocked) return true;
      this.unlocked = true;
      this._startMusic();
      this._startAmbience();
      this._startEngine();
      this._applyMusicGain();
      const rs = this._unlockResolvers.splice(0);
      rs.forEach((fn) => fn(true));
      return true;
    };
    if (this.ctx.state === 'suspended') {
      try {
        const p = this.ctx.resume();
        if (p && p.then) return p.then(finish, finish);
      } catch (e) { /* 忽略 */ }
    }
    return Promise.resolve(finish());
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this.muted ? 0.0001 : 0.9, t, 0.03);
    }
  }

  setMood(mood) {
    if (!MUSIC_SCORES[mood]) return;
    this.mood = mood;
  }

  setScene(scene) {
    this.scene = scene;
    this._applyMusicGain();
  }

  setPaused(paused) {
    this.paused = !!paused;
    this._applyMusicGain();
  }

  _applyMusicGain() {
    if (!this.ctx || !this.musicBus) return;
    const target = this.paused ? 0.11 : (this.scene === 'finished' ? 0.36 : 0.34);
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(target, t, 0.09);
  }

  _startMusic() {
    if (this.musicRunning || !this.ctx) return;
    this.musicRunning = true;
    this.nextNoteTime = this.ctx.currentTime + 0.08;
    this.schedulerId = setInterval(() => this._scheduler(), 36);
  }

  _scheduler() {
    if (!this.ctx || !this.musicRunning) return;
    const now = this.ctx.currentTime;
    // 标签页后台节流后避免一次性追赶过多音符
    if (this.nextNoteTime < now - 0.4) this.nextNoteTime = now + 0.05;
    let guard = 0;
    while (this.nextNoteTime < now + 0.16 && guard++ < 8) {
      const score = MUSIC_SCORES[this.mood];
      const stepDur = 60 / score.bpm / 4;
      this._scheduleStep(this.step, this.nextNoteTime, score, stepDur);
      this.step++;
      this.nextNoteTime += stepDur;
    }
  }

  /* ----------------------------- 配乐分步编排 ----------------------------- */

  _scheduleStep(step, t, score, stepDur) {
    const pos = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const chord = score.chords[bar];
    if (pos === 0) {
      this.barCount++;
      this._pad(chord, t, stepDur * 16, this.mood === 'night');
    }
    // 贝斯
    const bassSel = score.bass[pos];
    if (bassSel) {
      const root = chord[0] - 24 + (bassSel === 2 ? 12 : bassSel === 3 ? 7 : 0);
      this._bass(midiToFreq(root), t, stepDur * 1.55, this.mood === 'night' ? 0.21 : 0.19);
      this._bass(midiToFreq(root + 12), t, stepDur * 1.2, 0.045);
    }
    // 琶音 / 拨弦
    const arpSel = score.arp[pos];
    if (arpSel >= 0) {
      const ext = [chord[0], chord[1], chord[2], chord[3], chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[3] + 12, chord[0] + 24, chord[1] + 24];
      const octave = (bar === 1 || bar === 3) && pos >= 8 ? 12 : 0;
      const note = ext[arpSel % ext.length] + octave;
      this._pluck(midiToFreq(note), t, stepDur, this.mood);
    }
    // 鼓组
    if (score.kick.includes(pos)) this._kick(t, this.mood === 'night' ? 0.42 : 0.4);
    if (score.snare.includes(pos)) this._snare(t, this.mood === 'night' ? 0.22 : 0.18);
    if (score.openHat.includes(pos)) this._hat(t, 0.085, 0.14, 5200);
    if (score.closedHat.includes(pos)) this._hat(t, 0.045, 0.036, 7600);
    // 夜间钟琴点缀
    if (this.mood === 'night' && (pos === 6 || pos === 14) && bar % 2 === 0) {
      const top = [chord[2] + 24, chord[3] + 24, chord[1] + 24, chord[2] + 24][bar];
      this._bell(midiToFreq(top), t, stepDur * 3.2, 0.05);
    }
    // 白天高音闪光
    if (this.mood === 'day' && pos === 10 && bar % 2 === 1) {
      this._bell(midiToFreq(chord[3] + 24), t, stepDur * 2.4, 0.04);
    }
    this.scheduledNotes++;
  }

  _pad(notes, t, dur, dark) {
    const ctx = this.ctx;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(dark ? 560 : 880, t);
    filt.frequency.linearRampToValueAtTime(dark ? 760 : 1280, t + dur * 0.5);
    filt.frequency.linearRampToValueAtTime(dark ? 520 : 760, t + dur + 0.5);
    filt.Q.value = 0.7;
    const g = ctx.createGain();
    const peak = dark ? 0.075 : 0.06;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.42);
    g.gain.setValueAtTime(peak, t + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.55);
    filt.connect(g); g.connect(this.musicBus);
    for (let i = 0; i < notes.length; i++) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sawtooth';
        o.frequency.value = midiToFreq(notes[i]);
        o.detune.value = det + (i - 1.5) * 1.5;
        const og = ctx.createGain();
        og.gain.value = i === 0 ? 0.24 : 0.11;
        o.connect(og); og.connect(filt);
        o.start(t); o.stop(t + dur + 0.65);
      }
    }
  }

  _bass(freq, t, dur, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, t);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq / 2, t);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(170, t + dur);
    f.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + dur + 0.06); o2.start(t); o2.stop(t + dur + 0.06);
  }

  _pluck(freq, t, stepDur, mood) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    if (mood === 'night') {
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.setValueAtTime(freq * 2.003, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.22;
      f.type = 'lowpass'; f.frequency.value = 3600;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.105, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 3.4);
      o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + stepDur * 3.6); o2.start(t); o2.stop(t + stepDur * 3.6);
    } else {
      o.type = 'square';
      o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(2600, t);
      f.frequency.exponentialRampToValueAtTime(1100, t + stepDur * 2.2);
      f.Q.value = 1.5;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.062, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 2.1);
      o.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + stepDur * 2.2);
    }
  }

  _bell(freq, t, dur, gain) {
    const ctx = this.ctx;
    for (const [mult, gk] of [[1, 1], [2.76, 0.32], [5.4, 0.14]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * gk, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + dur + 0.03);
    }
  }

  _kick(t, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + 0.27);
  }

  _noiseBurst(t, dur, gain, type, freq, q, dest, sweepTo) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q || 0.8;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    const off = Math.random() * 1.2;
    src.start(t, off, dur + 0.05); src.stop(t + dur + 0.06);
  }

  _snare(t, gain) {
    const ctx = this.ctx;
    this._noiseBurst(t, 0.17, gain, 'bandpass', 1900, 0.9, this.musicBus);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(130, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.7, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + 0.13);
  }

  _hat(t, gain, dur, cutoff) {
    this._noiseBurst(t, dur, gain, 'highpass', cutoff, 0.7, this.musicBus);
  }

  /* ----------------------------- 环境声与引擎 ----------------------------- */

  _startAmbience() {
    if (!this.ctx || this.ambience) return;
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.master);
    const mk = (type, freq, q, gain, lfoRate, lfoDepth) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer; src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      const lfo = ctx.createOscillator(); lfo.frequency.value = lfoRate;
      const lg = ctx.createGain(); lg.gain.value = lfoDepth;
      lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(bus);
      src.start(); lfo.start();
    };
    mk('lowpass', 460, 0.4, 0.052, 0.12, 0.024);
    mk('bandpass', 1350, 0.6, 0.013, 0.19, 0.008);
    mk('lowpass', 1900, 0.3, 0.008, 0.07, 0.004);
    this.ambience = { bus };
  }

  _startEngine() {
    if (!this.ctx || this.engine) return;
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 58;
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 87;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 460; f.Q.value = 1.2;
    const g = ctx.createGain(); g.gain.value = 0.0001;
    const oscMix = ctx.createGain(); oscMix.gain.value = 0.5;
    o1.connect(oscMix); o2.connect(oscMix); oscMix.connect(f); f.connect(g); g.connect(this.engineBus);
    o1.start(); o2.start();
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 760; nf.Q.value = 0.6;
    const ng = ctx.createGain(); ng.gain.value = 0.0001;
    src.connect(nf); nf.connect(ng); ng.connect(this.engineBus);
    src.start();
    this.engine = { o1, o2, f, g, ng, nf, gain: 0.0001, noiseGain: 0.0001 };
  }

  setEngine(active, speedRatio, throttle, spinning) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const sr = clamp(speedRatio, 0, 1.1), th = clamp(throttle, 0, 1);
    const targetG = active ? (spinning ? 0.025 : 0.038 + th * 0.05 + sr * 0.018) : 0.0001;
    const targetN = active ? (spinning ? 0.012 : 0.018 + sr * 0.055) : 0.0001;
    const f1 = spinning ? 44 : 52 + sr * 92 + th * 16;
    if (Math.abs(e.gain - targetG) > 0.002) {
      e.gain = targetG;
      e.g.gain.setTargetAtTime(targetG, t, 0.06);
      e.o1.frequency.setTargetAtTime(f1, t, 0.07);
      e.o2.frequency.setTargetAtTime(f1 * 1.5, t, 0.07);
      e.f.frequency.setTargetAtTime(380 + sr * 820 + th * 260, t, 0.08);
    }
    if (Math.abs(e.noiseGain - targetN) > 0.002) {
      e.noiseGain = targetN;
      e.ng.gain.setTargetAtTime(targetN, t, 0.07);
      e.nf.frequency.setTargetAtTime(620 + sr * 900, t, 0.08);
    }
  }

  /* ----------------------------- 音效 ----------------------------- */

  _log(name, extra) {
    const item = Object.assign({ name, t: this.ctx ? +this.ctx.currentTime.toFixed(3) : 0 }, extra || {});
    this.sfxLog.push(item);
    if (this.sfxLog.length > 120) this.sfxLog.shift();
  }

  _sfxTone(type, freq, dur, gain, opts = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = opts.t !== undefined ? opts.t : ctx.currentTime + (opts.delay || 0);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t + dur);
    let node = o;
    if (opts.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(opts.cutoff, t); f.Q.value = opts.q || 0.8;
      o.connect(f); node = f;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + (opts.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.04);
  }

  _sfxNoise(dur, gain, type, freq, q, opts = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (opts.delay || 0);
    this._noiseBurst(t, dur, gain, type, freq, q, this.sfxBus, opts.sweepTo);
  }

  playClick() {
    this._log('click');
    this._sfxTone('triangle', 760, 0.07, 0.09, { slideTo: 1180 });
  }

  playCountdown(isGo) {
    this._log(isGo ? 'go' : 'count', {});
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    if (isGo) {
      [0, 0.07, 0.14].forEach((d, i) => {
        this._sfxTone('square', [660, 880, 1320][i], 0.28, 0.11, { t: t + d, cutoff: 2800 });
        this._sfxTone('triangle', [1320, 1760, 2640][i], 0.24, 0.07, { t: t + d });
      });
    } else {
      this._sfxTone('square', 620, 0.16, 0.11, { t, cutoff: 2000 });
      this._sfxTone('sine', 310, 0.16, 0.1, { t });
    }
  }

  playCrash(cause) {
    this._log('crash', { cause });
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.005;
    // 通用：落水冲击 + 低频闷响
    this._noiseBurst(t, cause === 'edge' ? 0.55 : 0.45, 0.32, 'lowpass', cause === 'boat' ? 1800 : 1100, 0.6, this.sfxBus, 320);
    this._sfxTone('sine', cause === 'boat' ? 170 : 130, 0.32, 0.3, { t, slideTo: 42 });
    if (cause === 'boat') {
      // 船体金属撞击：非谐波泛音
      this._sfxTone('triangle', 412, 0.42, 0.16, { t, slideTo: 335 });
      this._sfxTone('square', 613, 0.32, 0.09, { t, slideTo: 540, cutoff: 2400 });
      this._sfxTone('sine', 1040, 0.25, 0.08, { t });
      this._noiseBurst(t + 0.03, 0.22, 0.16, 'bandpass', 2600, 2.2, this.sfxBus);
    } else if (cause === 'obstacle') {
      // 礁石 / 木箱：开裂木响
      this._noiseBurst(t, 0.2, 0.26, 'bandpass', 420, 1.6, this.sfxBus);
      this._sfxTone('square', 190, 0.16, 0.13, { t, slideTo: 110, cutoff: 900 });
      this._noiseBurst(t + 0.08, 0.3, 0.13, 'highpass', 2200, 0.7, this.sfxBus);
    } else {
      // 撞岸：长水花 + 沙石
      this._noiseBurst(t + 0.02, 0.42, 0.15, 'bandpass', 1500, 0.8, this.sfxBus, 700);
      this._sfxTone('triangle', 240, 0.18, 0.12, { t, slideTo: 140 });
    }
  }

  playFinish(win) {
    this._log('finish', { win: !!win });
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    if (win) {
      const seq = [[60, 0], [64, 0.11], [67, 0.22], [72, 0.33], [76, 0.46], [79, 0.6], [84, 0.78]];
      seq.forEach(([m, d]) => {
        this._sfxTone('square', midiToFreq(m), 0.36, 0.085, { t: t + d, cutoff: 3200 });
        this._sfxTone('triangle', midiToFreq(m + 12), 0.42, 0.055, { t: t + d });
      });
      this._sfxTone('triangle', midiToFreq(48), 1.1, 0.1, { t, attack: 0.04 });
      this._sfxTone('triangle', midiToFreq(55), 1.1, 0.08, { t, attack: 0.04 });
      this._sfxTone('triangle', midiToFreq(64), 1.1, 0.08, { t, attack: 0.04 });
    } else {
      const seq = [[69, 0], [67, 0.18], [64, 0.36], [60, 0.56], [57, 0.8]];
      seq.forEach(([m, d]) => {
        this._sfxTone('triangle', midiToFreq(m), 0.4, 0.09, { t: t + d });
        this._sfxTone('sine', midiToFreq(m - 12), 0.5, 0.07, { t: t + d });
      });
    }
  }

  playOvertake(up) {
    this._log('overtake', { up: !!up });
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    if (up) {
      this._sfxTone('sine', 880, 0.12, 0.08, { t });
      this._sfxTone('sine', 1320, 0.16, 0.08, { t: t + 0.07 });
    } else {
      this._sfxTone('sine', 660, 0.12, 0.05, { t });
      this._sfxTone('sine', 440, 0.16, 0.05, { t: t + 0.07 });
    }
  }

  playWarn() {
    this._log('warn', {});
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    this._sfxTone('square', 520, 0.11, 0.07, { t, cutoff: 1800 });
    this._sfxTone('square', 520, 0.11, 0.07, { t: t + 0.18, cutoff: 1800 });
  }

  playSpinEnd() {
    this._log('spinEnd', {});
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    this._sfxTone('sine', 440, 0.14, 0.09, { t, slideTo: 880 });
    this._sfxTone('triangle', 880, 0.16, 0.06, { t: t + 0.08 });
  }

  getLevel() {
    if (!this.analyser || !this._levelBuf) return 0;
    try {
      this.analyser.getByteTimeDomainData(this._levelBuf);
      let sum = 0;
      for (let i = 0; i < this._levelBuf.length; i++) {
        const v = (this._levelBuf[i] - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / this._levelBuf.length);
    } catch (e) { return 0; }
  }

  debugInfo() {
    return {
      unlocked: this.unlocked,
      ctxState: this.ctx ? this.ctx.state : 'none',
      musicRunning: this.musicRunning,
      step: this.step,
      barCount: this.barCount,
      scheduledNotes: this.scheduledNotes,
      mood: this.mood,
      bpm: this.bpm,
      scene: this.scene,
      paused: this.paused,
      muted: this.muted,
      level: +this.getLevel().toFixed(4),
      sfxCount: this.sfxLog.length,
    };
  }
}
