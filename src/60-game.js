/* ==========================================================================
   60-game.js — 游戏状态机、物理、AI、碰撞惩罚、赛事进程、记录持久化与渲染编排
   ========================================================================== */

class Game {
  constructor(renderer, audio, effects) {
    this.renderer = renderer;
    this.audio = audio;
    this.effects = effects;
    this.meshes = buildAllBoatMeshes();
    this.geos = new Map();
    this.state = 'menu';
    this.time = 0;
    this.theme = 'day';
    this.themeMix = 0;
    this.themeTarget = 0;
    this.difficulty = 'easy';
    this.trackId = 'sunrise-cove';
    this.trackDef = getTrackById(this.trackId);
    this.durationSec = DEFAULT_DURATION;
    this.muted = false;
    this.lastTrackByDiff = { easy: 'sunrise-cove', medium: 'emerald-fjord', hard: 'volcano-gauntlet' };
    this.countdown = 0;
    this.raceElapsed = 0;
    this.boats = [];
    this.player = null;
    this.showcase = null;
    this.geo = null;
    this.env = null;
    this.result = null;
    this.records = [];
    this.input = { up: false, down: false, left: false, right: false };
    this.playerRank = 1;
    this.prevPlayerRank = 1;
    this.finishTimer = 0;
    this.aiPairContacts = 0;
    this.nextGateIndex = 0;
    this.lowTimeWarned = false;
    this.camState = { yaw: 0, shake: 0, fov: 58, orbit: 0, orbitYaw: 0, zoom: 0 };
    this.eventLog = [];
    this.onEvent = null;
    this.frameCount = 0;
    this.lastInputActive = false;
    this.debugFreeze = false;
    this.loadPrefs();
    this.loadRecords();
    this.themeMix = this.theme === 'night' ? 1 : 0;
    this.themeTarget = this.themeMix;
    this._applyTrack(this.trackId);
    this.audio.setMood(this.theme);
    this.audio.setMuted(this.muted);
    this.audio.setScene('menu');
    this.setupShowcase();
  }

  /* ----------------------------- 偏好与记录持久化 ----------------------------- */

  loadPrefs() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(STORAGE_KEYS.prefs) || 'null'); } catch (e) { p = null; }
    if (!p || typeof p !== 'object') return;
    if (p.theme === 'day' || p.theme === 'night') this.theme = p.theme;
    if (p.difficulty && DIFFICULTIES[p.difficulty]) this.difficulty = p.difficulty;
    if (typeof p.durationSec === 'number' && isFinite(p.durationSec)) {
      this.durationSec = clamp(Math.round(p.durationSec / DURATION_STEP) * DURATION_STEP, DURATION_MIN, DURATION_MAX);
    }
    if (typeof p.muted === 'boolean') this.muted = p.muted;
    if (p.trackId && getTrackById(p.trackId)) {
      const td = getTrackById(p.trackId);
      this.lastTrackByDiff[td.difficulty] = td.id;
      if (td.difficulty === this.difficulty) this.trackId = td.id;
    }
    if (p.lastTrackByDiff && typeof p.lastTrackByDiff === 'object') {
      for (const d of DIFFICULTY_ORDER) {
        const id = p.lastTrackByDiff[d];
        const td = id && getTrackById(id);
        if (td && td.difficulty === d) this.lastTrackByDiff[d] = td.id;
      }
    }
    const tracksForDiff = getTracksByDifficulty(this.difficulty);
    if (!tracksForDiff.some((t) => t.id === this.trackId)) this.trackId = this.lastTrackByDiff[this.difficulty] || tracksForDiff[0].id;
  }

  savePrefs() {
    const data = {
      theme: this.theme, difficulty: this.difficulty, trackId: this.trackId,
      durationSec: this.durationSec, muted: this.muted, lastTrackByDiff: this.lastTrackByDiff,
    };
    try { localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(data)); } catch (e) { /* 忽略 */ }
  }

  loadRecords() {
    let arr = null;
    try { arr = JSON.parse(localStorage.getItem(STORAGE_KEYS.records) || '[]'); } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    this.records = arr.filter((r) => r && typeof r === 'object' && typeof r.rank === 'number' && r.rank >= 1 && r.rank <= BOAT_COUNT && typeof r.raceTime === 'number')
      .slice(0, MAX_RECORDS)
      .map((r) => this.normalizeRecord(r));
  }

  normalizeRecord(r) {
    const track = getTrackById(r.trackId);
    const nid = typeof r.id === 'string' && r.id ? r.id : ('r' + Math.random().toString(36).slice(2, 9));
    return Object.assign({
      id: nid,
      date: typeof r.date === 'number' ? r.date : Date.now(),
      trackId: r.trackId || 'sunrise-cove',
      difficulty: DIFFICULTIES[r.difficulty] ? r.difficulty : (track ? track.difficulty : 'easy'),
      durationSec: typeof r.durationSec === 'number' ? r.durationSec : DEFAULT_DURATION,
      outcome: r.outcome === 'timeout' ? 'timeout' : 'finish',
      result: r.result === 'win' ? 'win' : 'lose',
      rank: clamp(Math.round(r.rank), 1, BOAT_COUNT),
      total: BOAT_COUNT,
      raceTime: Math.max(0, Number(r.raceTime) || 0),
      finishTime: r.outcome === 'timeout' ? null : (typeof r.finishTime === 'number' ? r.finishTime : Math.max(0, Number(r.raceTime) || 0)),
      progress: clamp(Number(r.progress) || 0, 0, 100),
      topSpeed: Math.max(0, Math.round(Number(r.topSpeed) || 0)),
      avgSpeed: Math.max(0, Math.round(Number(r.avgSpeed) || 0)),
      distance: Math.max(0, Math.round(Number(r.distance) || 0)),
      edgeHits: Math.max(0, Math.round(Number(r.edgeHits) || 0)),
      obstacleHits: Math.max(0, Math.round(Number(r.obstacleHits) || 0)),
      boatHits: Math.max(0, Math.round(Number(r.boatHits) || 0)),
      spins: Math.max(0, Math.round(Number(r.spins) || 0)),
      winnerId: typeof r.winnerId === 'number' ? r.winnerId : 1,
      winnerName: typeof r.winnerName === 'string' ? r.winnerName : '蓝鲸',
      winnerIsPlayer: !!r.winnerIsPlayer,
      theme: r.theme === 'night' ? 'night' : 'day',
    });
  }

  saveRecords() {
    try { localStorage.setItem(STORAGE_KEYS.records, JSON.stringify(this.records)); } catch (e) { /* 忽略 */ }
  }

  clearRecords() {
    this.records = [];
    try { localStorage.removeItem(STORAGE_KEYS.records); } catch (e) { /* 忽略 */ }
  }

  /* ----------------------------- 菜单配置 ----------------------------- */

  _applyTrack(trackId) {
    const def = getTrackById(trackId) || TRACKS[0];
    this.trackId = def.id;
    this.trackDef = def;
    this.difficulty = def.difficulty;
    this.lastTrackByDiff[def.difficulty] = def.id;
    if (!this.geos.has(def.id)) this.geos.set(def.id, new TrackGeometry(def));
    this.geo = this.geos.get(def.id);
    this.env = getEnv(this.trackDef, this.themeMix);
  }

  getGeo(trackId) {
    if (!this.geos.has(trackId)) this.geos.set(trackId, new TrackGeometry(getTrackById(trackId)));
    return this.geos.get(trackId);
  }

  selectDifficulty(diff) {
    if (!DIFFICULTIES[diff]) return false;
    if (this.state !== 'menu') return false;
    this.difficulty = diff;
    const trackId = this.lastTrackByDiff[diff] || getTracksByDifficulty(diff)[0].id;
    this._applyTrack(trackId);
    this.setupShowcase();
    this.savePrefs();
    return true;
  }

  selectTrack(trackId) {
    const def = getTrackById(trackId);
    if (!def) return false;
    if (this.state !== 'menu') return false;
    this._applyTrack(def.id);
    this.setupShowcase();
    this.savePrefs();
    return true;
  }

  setDuration(sec) {
    const v = clamp(Math.round((Number(sec) || DEFAULT_DURATION) / DURATION_STEP) * DURATION_STEP, DURATION_MIN, DURATION_MAX);
    this.durationSec = v;
    this.savePrefs();
    return v;
  }

  adjustDuration(delta) { return this.setDuration(this.durationSec + delta); }

  setTheme(theme, immediate) {
    this.theme = theme === 'night' ? 'night' : 'day';
    this.themeTarget = this.theme === 'night' ? 1 : 0;
    if (immediate) this.themeMix = this.themeTarget;
    this.audio.setMood(this.theme);
    this.savePrefs();
    this._emit('theme', { theme: this.theme, immediate: !!immediate });
  }

  toggleTheme() { this.setTheme(this.theme === 'day' ? 'night' : 'day'); }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.savePrefs();
    this._emit('mute', { muted: this.muted });
    return this.muted;
  }

  setMuted(m) {
    this.muted = !!m;
    this.audio.setMuted(this.muted);
    this.savePrefs();
    this._emit('mute', { muted: this.muted });
  }

  _emit(type, payload) {
    const ev = { type, payload, t: Date.now() };
    this.eventLog.push(ev);
    if (this.eventLog.length > 260) this.eventLog.shift();
    if (typeof this.onEvent === 'function') {
      try { this.onEvent(type, payload); } catch (e) { /* 界面回调异常不影响主循环 */ }
    }
  }

  _setState(next) {
    const prev = this.state;
    this.state = next;
    this.audio.setScene(next);
    if (prev !== next) this._emit('state', { prev, next });
  }

  updateTheme(dt) {
    if (this.themeMix === this.themeTarget) return;
    const step = dt / 1.1;
    if (this.themeMix < this.themeTarget) this.themeMix = Math.min(this.themeTarget, this.themeMix + step);
    else this.themeMix = Math.max(this.themeTarget, this.themeMix - step);
    this.env = getEnv(this.trackDef, this.themeMix);
  }

  /* ----------------------------- 展示（主菜单背景） ----------------------------- */

  setupShowcase() {
    const geo = this.geo;
    const L = geo.L;
    const s0 = 0.42 * L;
    const sm = geo.sample(s0);
    const livery = LIVERIES[0];
    this.showcase = {
      id: 0, isPlayer: true, livery, mesh: this.meshes[0],
      x: sm.x, z: sm.z, yaw: Math.atan2(sm.tx, sm.tz), speed: 15.5, steer: 0,
      s: s0, idx: sm.idx, lateral: 0, raceDist: s0,
      spinTimer: 0, spinAngle: 0, spinDir: 1, spinCause: null, spinDuration: 0, immunity: 0,
      input: { up: true, down: false, left: false, right: false },
      accelLit: true, brakeLit: false, turnLeftLit: false, turnRightLit: false,
      visYaw: Math.atan2(sm.tx, sm.tz), visRoll: 0, visPitch: 0, visY: 0, visAccel: 0.6, visBrake: 0, visSteer: 0,
      sprayT: 0, crashes: 0, edgeHits: 0, obstacleHits: 0, boatHits: 0,
    };
    this.camState.yaw = this.showcase.yaw;
    this.camState.fov = 56;
    this.camState.shake = 0;
    this.camState.orbit = 0;
    if (this.state === 'menu') this.effects.reset();
  }

  updateShowcase(dt) {
    const sh = this.showcase, geo = this.geo;
    if (!sh) return;
    const hw = geo.hw;
    const lane = Math.sin(this.time * 0.19) * hw * 0.24;
    const tp = trackPointAtS(geo.cl, sh.s + 17 + sh.speed * 0.5, lane);
    const desiredYaw = Math.atan2(tp.x - sh.x, tp.z - sh.z);
    const diff = wrapAngle(desiredYaw - sh.yaw);
    sh.steer += (clamp(diff * 1.7, -0.62, 0.62) - sh.steer) * Math.min(1, dt * 1.8);
    const wantSpeed = 15.5 + Math.sin(this.time * 0.21) * 1.9;
    sh.speed += (wantSpeed - sh.speed) * Math.min(1, dt * 0.7);
    sh.speed = clamp(sh.speed, 8, 19);
    sh.yaw = wrapAngle(sh.yaw + sh.steer * 1.05 * dt);
    sh.x += Math.sin(sh.yaw) * sh.speed * dt;
    sh.z += Math.cos(sh.yaw) * sh.speed * dt;
    let pr = geo.project(sh.x, sh.z, sh.idx);
    if (Math.abs(pr.lateral) > hw - 3.2) {
      const lim = clamp(pr.lateral, -(hw - 3.2), hw - 3.2);
      const sm = geo.sample(pr.s);
      sh.x = sm.cx + sm.rx * lim; sh.z = sm.cz + sm.rz * lim;
      pr = geo.project(sh.x, sh.z, pr.idx);
    }
    sh.idx = pr.idx; sh.s = pr.s; sh.lateral = pr.lateral; sh.raceDist = sh.s;
    sh.accelLit = true; sh.brakeLit = false; sh.turnLeftLit = sh.steer < -0.16; sh.turnRightLit = sh.steer > 0.16;
    // 尾迹与水雾
    this.effects.emitWake(sh, dt);
    sh.sprayT = (sh.sprayT || 0) + dt;
    if (sh.sprayT > 0.07) {
      sh.sprayT = 0;
      const st = boatLocalToWorld(sh, (Math.random() - 0.5) * 0.6, 0.12, -1.9);
      const bx = -Math.sin(sh.yaw), bz = -Math.cos(sh.yaw);
      this.effects.emitSpray(st[0], 0.15, st[2], bx * 2.2, 1.2 + Math.random() * 1.2, bz * 2.2, 1, {
        size: 0.26, life: 0.5, alpha: 0.62, spread: 1.0, gravity: 5.5,
      });
    }
  }

  /* ----------------------------- 赛艇创建与比赛开始 ----------------------------- */

  createBoats() {
    const geo = this.geo, hw = geo.hw, def = this.trackDef, diff = DIFFICULTIES[def.difficulty];
    const boats = [];
    // 十艘赛艇在同一条起跑线上横向一字排开（s = 0），玩家位于中线偏左的第 5 道
    const startHalf = hw - 2.05;
    const slotLat = (slot) => -startHalf + (2 * startHalf * slot) / (BOAT_COUNT - 1);
    const slotOf = { 0: 4, 1: 0, 2: 1, 3: 2, 4: 3, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9 };
    const sm = geo.sample(0);
    const baseYaw = Math.atan2(sm.tx, sm.tz);
    for (let id = 0; id < BOAT_COUNT; id++) {
      const livery = LIVERIES[id];
      const slot = slotOf[id];
      const lateral = slotLat(slot);
      const x = sm.cx + sm.rx * lateral, z = sm.cz + sm.rz * lateral;
      const yaw = baseYaw;
      const rng = makeRng(4242 + id * 97);
      let ai = null;
      if (id !== 0) {
        const k = (id - 1) / 8;
        const baseTop = lerp(diff.aiTop[0], diff.aiTop[1], k) + (rng() - 0.5) * 0.012;
        const sideSign = lateral >= 0 ? 1 : -1;
        ai = {
          baseTop, topFactor: baseTop, latAccel: diff.aiLatAccel * (0.93 + rng() * 0.14),
          wobble: diff.aiWobble * (0.42 + rng() * 0.5),
          side: sideSign, startLat: lateral, slot,
          lane: lateral, laneGoal: lateral, laneTimer: 14 + rng() * 6,
          phase: rng() * 6.28, rand: rng, steer: 0, accel: false, brake: false, targetSpeed: 0, desiredLat: lateral, chosenLat: lateral,
          avoidLateral: null, avoidDist: 0, recover: 0,
        };
      }
      const b = {
        id, isPlayer: id === 0, livery, mesh: this.meshes[id], nameZh: livery.nameZh, nameEn: livery.nameEn,
        x, z, yaw, speed: 0, speedFactor: 1, accelHold: 0, steer: 0, input: { up: false, down: false, left: false, right: false },
        spinTimer: 0, spinDuration: 0, spinAngle: 0, spinDir: 1, spinCause: null, spinFxT: 0, immunity: 0,
        s: 0, idx: sm.idx, lateral, raceDist: 0, startDist: 0, progress: 0, distance: 0, startSlot: slot,
        topSpeed: 0, crashes: 0, edgeHits: 0, obstacleHits: 0, boatHits: 0, finishTime: null, rank: 0,
        accelLit: false, brakeLit: false, turnLeftLit: false, turnRightLit: false,
        visYaw: yaw, visRoll: 0, visPitch: 0, visY: 0, visAccel: 0, visBrake: 0, visSteer: 0,
        wrongWayTimer: 0, wrongWay: false, etaSpeed: 0, ai,
      };
      boats.push(b);
    }
    return boats;
  }

  startRace() {
    if (!this.geo) return;
    this.geo = this.getGeo(this.trackId);
    this.env = getEnv(this.trackDef, this.themeMix);
    this.effects.reset();
    this.boats = this.createBoats();
    this.player = this.boats[0];
    this.result = null;
    this.raceElapsed = 0;
    this.countdown = 3.0;
    this.finishTimer = 0;
    this.aiPairContacts = 0;
    this.nextGateIndex = 0;
    this.lowTimeWarned = false;
    this.finalSprintWarned = false;
    this.input = { up: false, down: false, left: false, right: false };
    this.player.input = this.input;
    const initStandings = this.computeStandings();
    initStandings.forEach((b, i) => { b.rank = i + 1; });
    this.playerRank = initStandings.findIndex((b) => b.isPlayer) + 1;
    this.prevPlayerRank = this.playerRank;
    this.camState.yaw = this.player.yaw;
    this.camState.fov = 61;
    this.camState.shake = 0;
    this.camState.orbit = 0;
    this.camState.zoom = 0;
    this.audio.setPaused(false);
    this._setState('countdown');
    this.audio.setEngine(true, 0, 0, false);
    this.savePrefs();
    this.audio.playCountdown(false);
    this._emit('countdown', { value: 3 });
  }

  beginPlaying() {
    if (this.state !== 'countdown') return;
    this.countdown = 0;
    this.raceElapsed = 0;
    this._setState('playing');
    this.playerRank = this.computeStandings().findIndex((b) => b.isPlayer) + 1;
    this.prevPlayerRank = this.playerRank;
    this.audio.setPaused(false);
    this.audio.playCountdown(true);
    this._emit('go', { rank: this.playerRank });
  }

  skipCountdown() {
    if (this.state === 'countdown') this.beginPlaying();
  }

  pause() {
    if (this.state !== 'playing') return false;
    this._setState('paused');
    this.audio.setPaused(true);
    this.clearInputs();
    this.effects.wakeTimers.clear();
    this._emit('pause', {});
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this._setState('playing');
    this.audio.setPaused(false);
    this._emit('resume', {});
    return true;
  }

  togglePause() {
    if (this.state === 'playing') return this.pause();
    if (this.state === 'paused') return this.resume();
    return false;
  }

  toMenu() {
    this._setState('menu');
    this.audio.setPaused(false);
    this.audio.setEngine(false, 0, 0, false);
    this.countdown = 0;
    this.result = null;
    this.clearInputs();
    this.effects.reset();
    this.geo = this.getGeo(this.trackId);
    this.setupShowcase();
    this._emit('menu', {});
  }

  setPlayerInput(input) {
    const inp = this.input;
    inp.up = !!input.up; inp.down = !!input.down; inp.left = !!input.left; inp.right = !!input.right;
    if (this.player) this.player.input = inp;
  }

  clearInputs() {
    this.input.up = false; this.input.down = false; this.input.left = false; this.input.right = false;
  }

  /* ----------------------------- 主循环入口 ----------------------------- */

  frame(dt) {
    const step = clamp(dt || 0, 0, 0.05);
    this.frameCount++;
    this.updateTheme(step);
    this.time += step;
    if (this.debugFreeze) { this.env = getEnv(this.trackDef, this.themeMix); return; }
    if (this.state === 'menu') {
      this.updateShowcase(step);
      this.effects.update(step);
      this.updateBoatVisualStates(step, true);
    } else if (this.state === 'countdown') {
      this.updateCountdown(step);
      this.effects.update(step);
      this.updateBoatVisualStates(step);
    } else if (this.state === 'playing') {
      this.simulate(step);
    } else if (this.state === 'finished') {
      this.updateAfterFinish(step);
    }
    this.env = getEnv(this.trackDef, this.themeMix);
    this.updateCamera(step);
    this._updateAudioEngine();
  }

  updateCountdown(dt) {
    const prev = Math.ceil(this.countdown);
    this.countdown -= dt;
    if (this.countdown <= 0) {
      this.beginPlaying();
      return;
    }
    const now = Math.ceil(this.countdown);
    if (now !== prev && now >= 1) {
      this.audio.playCountdown(false);
      this._emit('countdown', { value: now });
    }
  }

  simulate(dt) {
    this.raceElapsed += dt;
    this.updateBoats(dt);
    this.resolveCollisions();
    this.effects.update(dt);
    this.updateBoatVisualStates(dt);
    this.updateRaceEvents();
    this.checkFinish();
  }

  // 供测试与调试的确定性快速推进
  debugSimulate(seconds, input, stepDt = 1 / 60) {
    const total = Math.max(0, seconds);
    const n = Math.ceil(total / stepDt);
    for (let i = 0; i < n; i++) {
      const dt = Math.min(stepDt, total - i * stepDt);
      if (dt <= 0) break;
      if (input !== undefined) this.setPlayerInput(input);
      this.updateTheme(dt);
      this.time += dt;
      if (this.state === 'countdown') { this.updateCountdown(dt); this.updateBoatVisualStates(dt); }
      else if (this.state === 'playing') this.simulate(dt);
      else if (this.state === 'finished') { this.updateAfterFinish(dt); break; }
      else break;
    }
    this.env = getEnv(this.trackDef, this.themeMix);
    this.updateCamera(1 / 60);
    this._updateAudioEngine();
    return this.getState();
  }

  _updateAudioEngine() {
    const active = this.state === 'playing' && this.player;
    if (!active) {
      this.audio.setEngine(false, 0, 0, false);
      return;
    }
    const p = this.player;
    const sp = clamp(p.speed / PLAYER_PHYS.maxSpeed, 0, 1.1);
    const th = (this.input.up && !this.input.down && p.spinTimer <= 0) ? 1 : 0;
    this.audio.setEngine(true, sp, th, p.spinTimer > 0);
  }

  /* ----------------------------- 物理与碰撞 ----------------------------- */

  updateBoats(dt) {
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      if (b.isPlayer) {
        b.input = this.input;
        b.accelLit = !!this.input.up && !this.input.down;
        b.brakeLit = !!this.input.down;
        b.turnLeftLit = !!this.input.left;
        b.turnRightLit = !!this.input.right;
      } else {
        this.computeAI(b, dt);
      }
      this.stepBoatPhysics(b, dt);
    }
  }

  stepBoatPhysics(b, dt) {
    const geo = this.geo;
    if (b.spinTimer > 0) {
      b.spinTimer -= dt;
      b.spinAngle += SPIN.RATE * b.spinDir * dt;
      b.speed = 0; b.steer = 0;
      b.accelLit = false; b.brakeLit = false; b.turnLeftLit = false; b.turnRightLit = false;
      // 打圈时原地溅起水花
      b.spinFxT = (b.spinFxT || 0) + dt;
      if (b.spinFxT > 0.16) {
        b.spinFxT = 0;
        this.effects.emitSpray(b.x + (Math.random() - 0.5) * 1.8, 0.25, b.z + (Math.random() - 0.5) * 1.8, 0, 1.6 + Math.random() * 1.2, 0, 2, {
          size: 0.3, life: 0.6, alpha: 0.75, spread: 1.8, gravity: 7,
        });
      }
      if (b.spinTimer <= 0) {
        b.spinTimer = 0; b.spinAngle = 0; b.spinCause = null; b.spinDuration = 0;
        // 等待结束后：艇首自动回正到当前赛道前进方向
        const sm = geo.sample(b.s);
        b.yaw = Math.atan2(sm.tx, sm.tz);
        b.steer = 0; b.prevSteer = 0;
        b.visYaw = b.yaw;
        b.immunity = b.ai ? 1.9 : SPIN.IMMUNITY;
        if (b.ai) {
          const safeLat = geo.hw - 2.05;
          const lat = clamp(b.lateral, -safeLat, safeLat);
          b.ai.lane = lat; b.ai.laneGoal = lat; b.ai.laneTimer = 4 + b.ai.rand() * 4;
          b.ai.chosenLat = lat;
          b.ai.recover = 1.05;
        }
        if (b.isPlayer) {
          this.camState.yaw = b.yaw;
          b.wrongWayTimer = 0; b.wrongWay = false;
          this.audio.playSpinEnd();
          this._emit('spinEnd', {});
        }
      }
      return;
    }
    if (b.immunity > 0) b.immunity = Math.max(0, b.immunity - dt);

    let accel, brake, steerTarget, tapSteer = 0;
    if (b.isPlayer) {
      accel = !!this.input.up && !this.input.down;
      brake = !!this.input.down;
      steerTarget = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      // 每次新按下左 / 右方向键只额外转动一小步（steerTap ≈ 2.6°）；按住时再以较慢角速度持续转向
      if (steerTarget !== 0 && steerTarget !== (b.prevSteer || 0)) tapSteer = steerTarget * PLAYER_PHYS.steerTap;
      b.prevSteer = steerTarget;
      b.steer += (steerTarget - b.steer) * clamp(dt * 9, 0, 1);
      b.accelLit = accel; b.brakeLit = brake; b.turnLeftLit = !!this.input.left && !b.input.down; b.turnRightLit = !!this.input.right && !b.input.down;
      if (b.brakeLit) { b.turnLeftLit = false; b.turnRightLit = false; }
      b.speedFactor = 1;
    } else {
      const ai = b.ai;
      accel = !!ai.accel; brake = !!ai.brake;
      b.prevSteer = 0;
      b.steer += (ai.steer - b.steer) * clamp(dt * 8.5, 0, 1);
      if (ai.recover > 0) ai.recover = Math.max(0, ai.recover - dt);
      b.accelLit = accel; b.brakeLit = brake;
      b.turnLeftLit = b.steer < -0.28; b.turnRightLit = b.steer > 0.28;
    }
    // 动态加减速：长按加速键油门逐步加深；加速、制动与滑行减速度都取决于当前速度
    if (accel) b.accelHold = Math.min(6, (b.accelHold || 0) + dt);
    else b.accelHold = Math.max(0, (b.accelHold || 0) - dt * 2.5);
    const baseMax = PLAYER_PHYS.maxSpeed;
    const maxSpeed = baseMax * b.speedFactor;
    if (brake) {
      b.speed = Math.max(0, b.speed - calcBrakeDecel(b.speed, baseMax) * dt);
    } else if (accel) {
      const a = calcAccel(b.speed, maxSpeed, b.accelHold);
      b.speed = Math.min(maxSpeed, b.speed + a * dt);
    } else {
      b.speed = Math.max(0, b.speed - calcCoastDrag(b.speed, baseMax) * dt);
    }
    if (b.speed > maxSpeed) {
      b.speed = Math.max(maxSpeed, b.speed - calcBrakeDecel(b.speed, baseMax) * 0.35 * dt);
    }

    const turnFactor = calcTurnFactor(b.speed, baseMax);
    if (tapSteer) b.yaw = wrapAngle(b.yaw + tapSteer);
    b.yaw = wrapAngle(b.yaw + b.steer * PLAYER_PHYS.turnRate * turnFactor * dt);
    b.x += Math.sin(b.yaw) * b.speed * dt;
    b.z += Math.cos(b.yaw) * b.speed * dt;

    // 赛道投影与进度
    const prevS = b.s;
    const pr = geo.project(b.x, b.z, b.idx);
    let d = pr.s - prevS;
    if (d > geo.L / 2) d -= geo.L; else if (d < -geo.L / 2) d += geo.L;
    b.idx = pr.idx; b.s = pr.s; b.lateral = pr.lateral;
    b.raceDist += d;
    if (d > 0) b.distance += d;
    b.progress = clamp(b.raceDist / geo.L, 0, 1);
    if (b.speed > b.topSpeed) b.topSpeed = b.speed;
    if (b.speed > 5) b.etaSpeed = b.etaSpeed > 0 ? b.etaSpeed + (b.speed - b.etaSpeed) * clamp(dt * 0.6, 0, 1) : b.speed;

    // 逆行检测（仅玩家）
    if (b.isPlayer) {
      const cosA = Math.sin(b.yaw) * pr.tx + Math.cos(b.yaw) * pr.tz;
      const wrong = cosA < -0.25 && b.speed > 3.5 && d < -0.001;
      if (wrong) b.wrongWayTimer += dt; else b.wrongWayTimer = Math.max(0, b.wrongWayTimer - dt * 2.5);
      const flag = b.wrongWayTimer > 0.75;
      if (flag !== b.wrongWay) {
        b.wrongWay = flag;
        if (flag) { this.audio.playWarn(); this._emit('wrongWay', { on: true }); }
        else this._emit('wrongWay', { on: false });
      }
    }

    // 撞击赛道边缘：向水道内侧弹开 2 个车身长度（7.8 m），再原地打圈 2 秒
    const limit = geo.hw - BOAT_RADIUS;
    if (Math.abs(pr.lateral) > limit) {
      const inside = Math.max(0, limit - 2 * BOAT_LENGTH);
      const lat = clamp(pr.lateral, -inside, inside);
      const sm = geo.sample(pr.s);
      b.x = sm.cx + sm.rx * lat; b.z = sm.cz + sm.rz * lat;
      const pr2 = geo.project(b.x, b.z, pr.idx);
      b.idx = pr2.idx; b.s = pr2.s; b.lateral = pr2.lateral;
      b.progress = clamp(b.raceDist / geo.L, 0, 1);
      if (b.spinTimer <= 0 && b.immunity <= 0) this.triggerSpin(b, SPIN.EDGE, 'edge');
    }
  }

  triggerSpin(b, duration, cause) {
    if (b.spinTimer > 0) return false;
    this.spinSeq = (this.spinSeq || 0) + 1;
    b.spinTimer = duration; b.spinDuration = duration; b.spinCause = cause; b.spinAngle = 0;
    b.spinDir = (this.spinSeq + b.id) % 2 === 0 ? 1 : -1;
    b.spinFxT = 0;
    b.speed = 0; b.steer = 0; b.accelHold = 0; b.prevSteer = 0;
    b.accelLit = false; b.brakeLit = false; b.turnLeftLit = false; b.turnRightLit = false;
    b.crashes++;
    if (cause === 'edge') b.edgeHits++;
    else if (cause === 'obstacle') b.obstacleHits++;
    else if (cause === 'boat') b.boatHits++;
    this.effects.emitCrashRing(b.x, b.z, cause === 'boat' ? '#ffd447' : '#ff7a54');
    if (b.isPlayer) {
      this.camState.shake = Math.max(this.camState.shake, cause === 'boat' ? 1.0 : 0.72);
      this.audio.playCrash(cause);
      this._emit('spin', { cause, duration, boatId: b.id });
    } else {
      const p = this.player;
      if (p && Math.hypot(p.x - b.x, p.z - b.z) < 55) this.audio.playCrash(cause);
      this._emit('aiSpin', { boatId: b.id, cause, duration });
    }
    return true;
  }

  // 把赛艇放到展开弧长对应的赛道位置（允许负的展开弧长表示起跑线后方）
  _placeBoatAt(boat, unwrappedDist, lateral) {
    const geo = this.geo, L = geo.L;
    const sm = trackPointAtS(geo.cl, mod(unwrappedDist, L), lateral);
    boat.x = sm.x; boat.z = sm.z;
    const pr = geo.project(boat.x, boat.z, sm.idx);
    boat.idx = pr.idx; boat.s = pr.s; boat.lateral = pr.lateral;
    boat.raceDist = unwrappedDist;
    boat.progress = clamp(unwrappedDist / L, 0, 1);
    boat.visYaw = boat.yaw;
    boat.etaSpeed = 0;
  }

  // 撞到障碍物后：沿赛道向后弹开，保证艇体与障碍物之间至少留出 2 个车身长度（2 × 3.9 m = 7.8 m）
  knockBackFromObstacle(boat, obs) {
    const geo = this.geo, L = geo.L, hw = geo.hw;
    const gap = 2 * BOAT_LENGTH;
    const need = obs.radius + gap + BOAT_HALF_LENGTH + 0.45;
    const safeLat = Math.max(0.5, hw - 2.2);
    // 落点选在障碍物靠赛道中线的一侧（与障碍物横向错开 2.3 m 以上），避免弹回后被放在障碍物正后方的碰撞走廊里
    const passSide = obs.lateral >= 0 ? -1 : 1;
    const latT = clamp(obs.lateral + passSide * (obs.radius + 2.3), -safeLat, safeLat);
    const baseDist = boat.raceDist;
    for (let extra = 0; extra <= 96; extra += 1.5) {
      const targetDist = baseDist - (need + extra);
      const sm = trackPointAtS(geo.cl, mod(targetDist, L), latT);
      if (Math.hypot(sm.x - obs.x, sm.z - obs.z) < obs.radius + gap + BOAT_HALF_LENGTH) continue;
      let ok = true;
      for (let k = 0; k < geo.obstacles.length; k++) {
        const o = geo.obstacles[k];
        if (o === obs) continue;
        if (Math.abs(forwardDelta(mod(targetDist, L), o.s, L)) > 10) continue;
        if (Math.hypot(sm.x - o.x, sm.z - o.z) < o.radius + gap + BOAT_HALF_LENGTH - 0.6) { ok = false; break; }
      }
      if (ok) {
        for (let k = 0; k < this.boats.length; k++) {
          const other = this.boats[k];
          if (other === boat) continue;
          if (Math.hypot(sm.x - other.x, sm.z - other.z) < 2 * BOAT_LENGTH + 0.6) { ok = false; break; }
        }
      }
      if (!ok) continue;
      this._placeBoatAt(boat, Math.max(0, targetDist), latT);
      return true;
    }
    // 兜底：沿远离障碍方向径向推出 2 个车身
    let ux = boat.x - obs.x, uz = boat.z - obs.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    const tx = obs.x + ux * (obs.radius + gap + BOAT_HALF_LENGTH + 0.3), tz = obs.z + uz * (obs.radius + gap + BOAT_HALF_LENGTH + 0.3);
    const pr = geo.project(tx, tz, boat.idx);
    boat.x = tx; boat.z = tz; boat.idx = pr.idx; boat.s = pr.s; boat.lateral = pr.lateral;
    const dd = forwardDelta(mod(baseDist, L), pr.s, L);
    boat.raceDist = Math.max(0, baseDist + dd);
    boat.progress = clamp(boat.raceDist / L, 0, 1);
    boat.etaSpeed = 0;
    return false;
  }

  // 撞艇后：两艇沿赛道一前一后分开，中心距离至少 3 个车身（艇体净距 ≥ 2 个车身长度 7.8 m），且不越过终点线
  separateBoatsAlongTrack(a, c) {
    const geo = this.geo, L = geo.L, hw = geo.hw;
    const D = 3 * BOAT_LENGTH + 0.6;
    const safeLat = Math.max(0, hw - 1.6);
    const latA = clamp(a.lateral, -safeLat, safeLat), latC = clamp(c.lateral, -safeLat, safeLat);
    const rel = forwardDelta(a.s, c.s, L); // c 相对 a 的展开弧长
    const anchor = a.raceDist + rel / 2;
    let front = anchor + D / 2, rear = anchor - D / 2;
    if (front > L - 0.8) { front = L - 0.8; rear = front - D; }
    if (rear < 0) { rear = 0; front = Math.min(L - 0.8, D); }
    let frontBoat, rearBoat, frontLat, rearLat;
    if (rel >= 0) { frontBoat = c; rearBoat = a; frontLat = latC; rearLat = latA; }
    else { frontBoat = a; rearBoat = c; frontLat = latA; rearLat = latC; }
    this._placeBoatAt(frontBoat, front, frontLat);
    this._placeBoatAt(rearBoat, rear, rearLat);
  }

  resolveCollisions() {
    const geo = this.geo, boats = this.boats, L = geo.L;
    const reproject = (b) => {
      const pr = geo.project(b.x, b.z, b.idx);
      b.idx = pr.idx; b.s = pr.s; b.lateral = pr.lateral;
    };
    // 障碍物（礁石 / 警戒桩 / 货箱）：先弹开 2 个车身距离，再原地打圈 2 秒
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      if (b.spinTimer > 0 || b.immunity > 0) continue;
      for (let k = 0; k < geo.obstacles.length; k++) {
        const obs = geo.obstacles[k];
        if (Math.abs(forwardDelta(b.s, obs.s, L)) > 12) continue;
        const dx = b.x - obs.x, dz = b.z - obs.z;
        const minD = obs.radius + BOAT_RADIUS * 0.9;
        if (dx * dx + dz * dz < minD * minD) {
          this.knockBackFromObstacle(b, obs);
          this.triggerSpin(b, SPIN.OBSTACLE, 'obstacle');
          break;
        }
      }
    }
    // 赛艇之间的接触：
    //   · 玩家与 AI 相撞：两艇沿赛道弹开 2 个车身净距，随后双方原地打圈 4 秒；
    //   · 其余 9 艘 AI 赛艇彼此之间绝不触发撞击打圈，只做无惩罚的柔性分离（保证它们互不撞击）。
    for (let i = 0; i < boats.length; i++) {
      const a = boats[i];
      if (a.spinTimer > 0) continue;
      for (let j = i + 1; j < boats.length; j++) {
        const c = boats[j];
        if (c.spinTimer > 0) continue;
        const dx = c.x - a.x, dz = c.z - a.z;
        const d2 = dx * dx + dz * dz;
        const aiPair = !a.isPlayer && !c.isPlayer;
        const minD = aiPair ? AI_SEPARATE_DIST : BOAT_COLLIDE_DIST;
        if (d2 >= minD * minD) continue;
        if (aiPair) {
          const d = Math.sqrt(d2) || 0.001;
          const ux = dx / d, uz = dz / d;
          const push = (minD - d) * 0.55 + 0.03;
          a.x -= ux * push; a.z -= uz * push;
          c.x += ux * push; c.z += uz * push;
          reproject(a); reproject(c);
          this.aiPairContacts++;
          continue;
        }
        if (a.immunity > 0 || c.immunity > 0) continue;
        // 玩家与 AI 相撞：先分开至少 2 个车身净距，再双方打圈 4 秒
        this.separateBoatsAlongTrack(a, c);
        this.triggerSpin(a, SPIN.BOAT, 'boat');
        this.triggerSpin(c, SPIN.BOAT, 'boat');
      }
    }
  }

  computeAI(b, dt) {
    const ai = b.ai, geo = this.geo, hw = geo.hw, L = geo.L, cl = geo.cl;
    const p = this.player;
    // 轻微追赶系数：落后玩家时略提速，领先过多时略收油，保持竞争张力
    let rubber = 0;
    if (p) rubber = clamp((p.raceDist - b.raceDist) / 520, -0.032, 0.038);
    b.speedFactor = clamp(ai.baseTop + rubber, 0.55, 1.02);

    const safeMax = hw - 1.65;
    const recovering = ai.recover > 0;
    // 车道目标：前 14 秒保持各自发车线，待车队拉开后再缓慢并入偏好的内线车道
    ai.laneTimer -= dt;
    if (ai.laneTimer <= 0) {
      ai.laneTimer = 5.5 + ai.rand() * 5;
      if (this.raceElapsed < 14) {
        ai.laneGoal = clamp(ai.startLat, -safeMax, safeMax);
      } else {
        const pickSide = ai.rand() < 0.66 ? ai.side : -ai.side;
        ai.laneGoal = clamp(pickSide * hw * (0.12 + ai.rand() * 0.22), -safeMax, safeMax);
      }
    }
    ai.lane += (ai.laneGoal - ai.lane) * Math.min(1, dt * (this.raceElapsed < 14 ? 0.9 : 0.34));
    const curLat = clamp(b.lateral, -safeMax, safeMax);
    const baseLat = recovering ? curLat : clamp(ai.lane + Math.sin(this.raceElapsed * 0.52 + ai.phase) * ai.wobble, -safeMax, safeMax);
    if (ai.chosenLat === undefined || !isFinite(ai.chosenLat)) ai.chosenLat = curLat;

    // 收集前方障碍与附近赛艇（艇宽减半后横向安全间距相应缩小）
    const nearObs = [];
    for (let k = 0; k < geo.obstacles.length; k++) {
      const obs = geo.obstacles[k];
      const ahead = forwardDelta(b.s, obs.s, L);
      if (ahead < 1.6 || ahead > 88) continue;
      nearObs.push({ lat: obs.lateral, r: obs.radius, ahead });
    }
    const nearBoats = [];
    for (let k = 0; k < this.boats.length; k++) {
      const o = this.boats[k];
      if (o === b) continue;
      const ahead = forwardDelta(b.s, o.s, L);
      if (ahead < -2.8 || ahead > 44) continue;
      const slow = o.spinTimer > 0 || o.immunity > 0 || (o.ai && o.ai.recover > 0);
      nearBoats.push({ lat: o.lateral, ahead, speed: o.speed, slow });
    }

    // 候选横向位置：偏好车道、当前横向位置及其左右错位、均匀网格、障碍绕行线与邻艇空位
    const cands = [];
    const pushCand = (v) => {
      v = clamp(v, -safeMax, safeMax);
      for (let q = 0; q < cands.length; q++) if (Math.abs(cands[q] - v) < 0.04) return;
      cands.push(v);
    };
    pushCand(baseLat); pushCand(curLat); pushCand(ai.chosenLat);
    for (let d = 1; d <= 4; d++) {
      const off = d * 1.65;
      pushCand(baseLat - off); pushCand(baseLat + off);
      pushCand(curLat - off); pushCand(curLat + off);
      pushCand(ai.chosenLat - off); pushCand(ai.chosenLat + off);
    }
    for (let i = 0; i <= 24; i++) pushCand(-safeMax + (2 * safeMax * i) / 24);
    for (let k = 0; k < nearObs.length; k++) {
      const o = nearObs[k];
      pushCand(o.lat - (o.r + 2.25)); pushCand(o.lat + (o.r + 2.25));
      pushCand(o.lat - (o.r + 2.65)); pushCand(o.lat + (o.r + 2.65));
    }
    for (let k = 0; k < nearBoats.length; k++) {
      const o = nearBoats[k];
      pushCand(o.lat - 1.7); pushCand(o.lat + 1.7);
      pushCand(o.lat - 3.4); pushCand(o.lat + 3.4);
    }

    // 为每个候选位置打分：越接近偏好车道 / 当前横向位置越好；压到障碍或与赛艇过近则施加大幅惩罚
    let bestLat = ai.chosenLat, bestScore = -Infinity;
    for (let ci = 0; ci < cands.length; ci++) {
      const lat = cands[ci];
      let score = -Math.abs(lat - baseLat) * 0.55 - Math.abs(lat - ai.chosenLat) * 0.95 - Math.abs(lat - curLat) * 0.2;
      score -= smoothstep(safeMax - 1.7, safeMax, Math.abs(lat)) * 2.4;
      for (let k = 0; k < nearObs.length; k++) {
        const o = nearObs[k];
        const req = o.r + 2.2;
        const gap = Math.abs(lat - o.lat);
        if (gap < req) {
          const w = clamp(1.35 - o.ahead / 96, 0.45, 1.25);
          score -= 950 * w * (1 + (req - gap) / req);
        }
      }
      for (let k = 0; k < nearBoats.length; k++) {
        const o = nearBoats[k];
        if (o.ahead < -2.4) continue;
        const req = o.slow ? 2.0 : 1.55;
        const gap = Math.abs(lat - o.lat);
        if (gap >= req) continue;
        const closing = b.speed - o.speed;
        let w = 0;
        if (o.slow || closing >= 1.5 || o.ahead <= 4.2) {
          w = clamp(0.4 + Math.max(0, closing) / 11, 0.4, 1.3) * clamp(1.3 - Math.max(0, o.ahead) / 48, 0.4, 1.15);
        }
        if (o.ahead < 0.8) w = 1.25; // 并排行驶时必须留出横向间距
        if (w > 0) {
          score -= 680 * w * (1 + (req - gap) / req);
          if (o.ahead > -2.4 && o.ahead < 5.5) score -= 190 * w;
          if (Math.abs(curLat - o.lat) < req && o.ahead > -2.4 && o.ahead <= 0.8) score -= 320;
        }
      }
      if (score > bestScore) { bestScore = score; bestLat = lat; }
    }
    // 带迟滞的走线平滑：目标横向位置每秒最多移动 6 m（打转恢复期 2.8 m），避免候选线来回跳变
    const maxMove = (recovering ? 2.8 : 6.0) * dt;
    ai.chosenLat = clamp(ai.chosenLat + clamp(clamp(bestLat, -safeMax, safeMax) - ai.chosenLat, -maxMove, maxMove), -safeMax, safeMax);
    const desiredLat = ai.chosenLat;

    // 速度约束：所选走线上仍有障碍或慢车时收油 / 跟车；打转恢复期低速回正
    let speedCap = Infinity;
    for (let k = 0; k < nearObs.length; k++) {
      const o = nearObs[k];
      // 以规划器最终选定的安全走线 bestLat 判断是否收油：变道过渡途中（chosenLat 横穿障碍带）不再误刹车，
      // 否则低速爬行会失去转向能力，反而无法在到达障碍前完成变道
      if (Math.abs(bestLat - o.lat) < o.r + 1.55 && o.ahead < 34) {
        speedCap = Math.min(speedCap, Math.max(3.2, (o.ahead - 2.6) * 0.7));
      }
    }
    for (let k = 0; k < nearBoats.length; k++) {
      const o = nearBoats[k];
      if (o.ahead < 0.8) continue;
      const blocking = Math.abs(desiredLat - o.lat) < (o.slow ? 2.0 : 1.5);
      if (!blocking) continue;
      if (o.slow) {
        if (o.ahead < 25) speedCap = Math.min(speedCap, Math.max(0.2, (o.ahead - 5.8) * 0.8));
      } else {
        const closing = b.speed - o.speed;
        if (o.ahead < 11 && closing > -0.5) speedCap = Math.min(speedCap, Math.max(4, o.speed * (o.ahead < 6.5 ? 0.8 : 0.92)));
        else if (o.ahead < 18 && closing > 2.0) speedCap = Math.min(speedCap, Math.max(5, o.speed + closing * (o.ahead - 8.5) / 10));
      }
    }
    if (recovering) speedCap = Math.min(speedCap, 6.5 + (1.0 - ai.recover) * 15);

    // 弯道曲率：同时受“侧向加速度”与“当前速度下的最大偏航角速度（轻点转向模型）”限制
    const kNow = geo.maxCurvatureAhead(b.s + 2, 15 + b.speed * 0.85, 2);
    const radius = kNow > 1e-4 ? 1 / kNow : 999;
    let look = clamp(10 + b.speed * 0.42, 11, 25);
    if (radius < 120) look = Math.min(look, Math.max(9, radius * 0.5));
    if (recovering) look = Math.min(look, 12);

    // 纯追踪 + 横向误差修正 → 期望偏航角速度 → 归一化转向指令
    const tp = trackPointAtS(cl, b.s + look);
    const tx = tp.cx + tp.rx * desiredLat, tz = tp.cz + tp.rz * desiredLat;
    const desiredYaw = Math.atan2(tx - b.x, tz - b.z);
    const diff = wrapAngle(desiredYaw - b.yaw);
    const eLat = desiredLat - b.lateral;
    const maxYawRate = Math.max(0.2, PLAYER_PHYS.turnRate * calcTurnFactor(b.speed, PLAYER_PHYS.maxSpeed));
    const wantYawRate = (2 * b.speed * Math.sin(diff)) / Math.max(4, look) + clamp(eLat * 0.35, -0.16, 0.16);
    const steerTarget = clamp(wantYawRate / maxYawRate, -1, 1);

    // 弯道限速：取侧向加速度限速与转向能力限速的较小值
    let vCorner = 999;
    if (kNow > 1e-5) {
      const P = PLAYER_PHYS;
      const denom = kNow - (P.turnRate * P.turnFactorSpeed) / P.maxSpeed;
      const vSteer = denom > 1e-4 ? (P.turnRate * P.turnFactorBase) / denom : 999;
      const vLat = Math.sqrt((ai.latAccel * 0.92) / kNow);
      vCorner = Math.min(vLat, vSteer * 0.96);
    }
    if (Math.abs(diff) > 0.28) vCorner *= 1 / (1 + (Math.abs(diff) - 0.28) * 1.2);
    const maxSpeed = PLAYER_PHYS.maxSpeed * b.speedFactor;
    const targetSpeed = Math.max(4.2, Math.min(maxSpeed, vCorner, speedCap));

    if (b.speed < targetSpeed - 0.7) { ai.accel = true; ai.brake = false; }
    else if (b.speed > targetSpeed + 0.9) { ai.accel = false; ai.brake = true; }
    else { ai.accel = false; ai.brake = false; }
    ai.steer = steerTarget; ai.targetSpeed = targetSpeed; ai.desiredLat = desiredLat;
  }

  /* ----------------------------- 名次、事件与结束 ----------------------------- */

  computeStandings() {
    return [...this.boats].sort((a, b) => (b.raceDist - a.raceDist) || (a.id - b.id));
  }

  updateRaceEvents() {
    const p = this.player, L = this.geo.L;
    const standings = this.computeStandings();
    const rank = standings.findIndex((b) => b.isPlayer) + 1;
    this.playerRank = rank;
    p.rank = rank;
    if (rank < this.prevPlayerRank && this.raceElapsed > 0.8) {
      this.audio.playOvertake(true);
      this._emit('overtake', { up: true, rank, prev: this.prevPlayerRank });
    } else if (rank > this.prevPlayerRank + 1 && this.raceElapsed > 0.8) {
      this._emit('overtake', { up: false, rank, prev: this.prevPlayerRank });
    }
    this.prevPlayerRank = rank;
    // 分段门提示（25% / 50% / 75%）
    const gates = [0.25 * L, 0.5 * L, 0.75 * L];
    while (this.nextGateIndex < gates.length && p.raceDist >= gates[this.nextGateIndex]) {
      this._emit('gate', { index: this.nextGateIndex + 1, total: 3, time: this.raceElapsed, rank, progress: (this.nextGateIndex + 1) * 25 });
      this.nextGateIndex++;
    }
    if (!this.finalSprintWarned && p.raceDist >= 0.86 * L) {
      this.finalSprintWarned = true;
      this._emit('finalSprint', { remaining: Math.max(0, L - p.raceDist) });
    }
    const left = Math.max(0, this.durationSec - this.raceElapsed);
    if (!this.lowTimeWarned && left <= 30) {
      this.lowTimeWarned = true;
      this._emit('timeLow', { left });
    }
  }

  checkFinish() {
    const L = this.geo.L;
    let winner = null;
    for (const b of this.boats) {
      if (b.raceDist >= L) {
        if (!winner || b.raceDist > winner.raceDist) winner = b;
      }
    }
    if (winner) {
      this.finishRace('finish', winner);
    } else if (this.raceElapsed >= this.durationSec) {
      this.finishRace('timeout', null);
    }
  }

  finishRace(reason, winnerBoat) {
    if (this.state !== 'playing') return;
    const standings = this.computeStandings();
    standings.forEach((b, i) => { b.rank = i + 1; });
    const player = this.player;
    const topBoat = standings[0];
    const raceTime = Math.round(this.raceElapsed * 10) / 10;
    if (reason === 'finish' && topBoat) topBoat.finishTime = raceTime;
    const prevStats = computeHistoryStats(this.records);
    const record = {
      id: 'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
      date: Date.now(),
      trackId: this.trackDef.id, difficulty: this.trackDef.difficulty, durationSec: this.durationSec,
      outcome: reason, result: player.rank === 1 ? 'win' : 'lose', rank: player.rank, total: BOAT_COUNT,
      raceTime, finishTime: reason === 'finish' ? raceTime : null,
      progress: Math.round(clamp(player.raceDist / this.geo.L, 0, 1) * 1000) / 10,
      topSpeed: Math.round(player.topSpeed * 3.6),
      avgSpeed: Math.round((player.distance / Math.max(0.1, this.raceElapsed)) * 3.6),
      distance: Math.round(player.distance),
      edgeHits: player.edgeHits, obstacleHits: player.obstacleHits, boatHits: player.boatHits,
      spins: player.edgeHits + player.obstacleHits + player.boatHits,
      winnerId: topBoat.id, winnerName: topBoat.livery.nameZh, winnerIsPlayer: topBoat.isPlayer,
      theme: this.theme,
    };
    const withNew = computeHistoryStats([record, ...this.records]);
    record.isNewBest = withNew.bestWinTime !== null && (prevStats.bestWinTime === null || withNew.bestWinTime < prevStats.bestWinTime);
    record.isFirstWin = prevStats.wins === 0 && record.result === 'win';
    this.records.unshift(record);
    if (this.records.length > MAX_RECORDS) this.records.length = MAX_RECORDS;
    this.saveRecords();
    const standingsOut = standings.map((b, i) => ({
      id: b.id, rank: i + 1, isPlayer: b.isPlayer, nameZh: b.livery.nameZh, nameEn: b.livery.nameEn, tag: b.livery.tag,
      primary: b.livery.primary, finished: reason === 'finish' && b.raceDist >= this.geo.L,
      progress: Math.round(clamp(b.raceDist / this.geo.L, 0, 1) * 1000) / 10,
      gap: Math.max(0, Math.round(topBoat.raceDist - b.raceDist)),
      raceDist: Math.round(b.raceDist), spins: b.crashes, speed: Math.round(b.speed * 3.6),
    }));
    this.result = {
      record, standings: standingsOut, reason,
      winnerId: topBoat.id, winnerIsPlayer: topBoat.isPlayer, winnerNameZh: topBoat.livery.nameZh, winnerNameEn: topBoat.livery.nameEn,
      raceTime, playerRank: player.rank, resultKind: player.rank === 1 ? 'win' : 'lose',
      trackId: this.trackDef.id, trackNameZh: this.trackDef.nameZh, trackNameEn: this.trackDef.nameEn,
      difficulty: this.trackDef.difficulty, durationSec: this.durationSec, theme: this.theme,
      totalDistance: Math.round(this.geo.L), snapshot: null,
    };
    this.finishTimer = 0;
    this.camState.orbit = 0;
    this.camState.orbitYaw = this.player.yaw;
    this.camState.shake = 0;
    this.clearInputs();
    this._setState('finished');
    this.audio.setPaused(false);
    this.audio.playFinish(record.result === 'win');
    this.audio.setEngine(false, 0, 0, false);
    if (topBoat) this.effects.emitConfetti(topBoat.x, 3.2, topBoat.z, 54);
    this._emit('finish', this.result);
  }

  updateAfterFinish(dt) {
    this.finishTimer += dt;
    for (const b of this.boats) {
      b.accelLit = false; b.brakeLit = false; b.turnLeftLit = false; b.turnRightLit = false;
      if (b.spinTimer > 0) { b.spinTimer = Math.max(0, b.spinTimer - dt); b.spinAngle += SPIN.RATE * b.spinDir * dt; b.spinTimer = 0; b.spinAngle = 0; }
      if (b.speed > 0) {
        b.speed = Math.max(0, b.speed - 9 * dt);
        b.x += Math.sin(b.yaw) * b.speed * dt;
        b.z += Math.cos(b.yaw) * b.speed * dt;
        b.steer += (0 - b.steer) * clamp(dt * 3, 0, 1);
        b.yaw = wrapAngle(b.yaw + b.steer * 0.6 * dt);
      }
    }
    this.effects.update(dt);
    this.updateBoatVisualStates(dt);
  }

  /* ----------------------------- 视觉状态与镜头 ----------------------------- */

  updateBoatVisualStates(dt, showcaseMode) {
    const list = showcaseMode ? [this.showcase] : this.boats;
    const k = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;
    for (const b of list) {
      if (!b) continue;
      const spinning = b.spinTimer > 0;
      const showAccel = !spinning && (b.accelLit || showcaseMode);
      const tA = showAccel ? 1 : 0, tB = !spinning && b.brakeLit ? 1 : 0;
      b.visAccel += (tA - b.visAccel) * k;
      b.visBrake += (tB - b.visBrake) * k;
      b.visSteer += ((spinning ? 0 : b.steer) - b.visSteer) * k;
      const spN = clamp(b.speed / PLAYER_PHYS.maxSpeed, 0, 1);
      const bob = Math.sin(this.time * 2.05 + b.id * 1.7) * 0.045 + Math.sin(this.time * 1.31 + b.id * 0.9) * 0.025;
      b.visY = bob + (b.visAccel * 0.03);
      if (spinning) {
        b.visYaw = b.yaw + b.spinAngle;
        b.visRoll = Math.sin(b.spinAngle * 0.5) * 0.2 + Math.sin(this.time * 3 + b.id) * 0.05;
        b.visPitch = Math.sin(b.spinAngle) * 0.07;
      } else {
        b.visYaw = b.yaw;
        b.visRoll = -b.visSteer * 0.36 * (0.35 + 0.65 * spN) + Math.sin(this.time * 1.6 + b.id) * 0.02;
        b.visPitch = b.visAccel * 0.075 - b.visBrake * 0.095 + Math.sin(this.time * 1.8 + b.id * 1.3) * 0.016;
      }
    }
  }

  updateCamera(dt) {
    const cam = this.renderer.camera, cs = this.camState;
    const w = Math.max(1, cam.w), h = Math.max(1, cam.h);
    cam.w = w; cam.h = h;
    // 撞击震屏随时间快速衰减，恢复正常行驶时画面保持稳定不抖动
    if (this.state !== 'paused') cs.shake = Math.max(0, cs.shake - dt * (2.8 + cs.shake * 3.2));
    if (this.state === 'menu' && this.showcase) {
      const sh = this.showcase;
      cs.yaw += wrapAngle(sh.yaw - cs.yaw) * Math.min(1, dt * 2.2);
      const f = [Math.sin(cs.yaw), Math.cos(cs.yaw)];
      const dist = 15.5, height = 6.4, lookAhead = 9;
      const px = sh.x - f[0] * dist, pz = sh.z - f[1] * dist;
      const tx = sh.x + f[0] * lookAhead, tz = sh.z + f[1] * lookAhead;
      cs.fov += (55 - cs.fov) * Math.min(1, dt * 3);
      cam.setLookAt([px, height + Math.sin(this.time * 0.5) * 0.25, pz], [tx, 1.5, tz], cs.fov, Math.sin(this.time * 0.4) * 0.012);
      return;
    }
    if (!this.player) return;
    const p = this.player;
    if (this.state === 'finished') {
      cs.orbit += dt * 0.42;
      const a = cs.orbitYaw + Math.PI * 0.25 + cs.orbit;
      const r = 13.5, hgt = 5.4;
      const px = p.x + Math.sin(a) * r, pz = p.z + Math.cos(a) * r;
      cam.setLookAt([px, hgt + Math.sin(cs.orbit * 0.7) * 0.8, pz], [p.x, 1.4, p.z], 54, 0);
      return;
    }
    if (this.state === 'countdown') cs.yaw += wrapAngle(p.yaw - cs.yaw) * Math.min(1, dt * 3.2);
    else if (this.state === 'playing') cs.yaw += wrapAngle(p.yaw - cs.yaw) * Math.min(1, dt * 4.6);
    else if (this.state === 'paused') { /* 保持镜头 */ }
    const f = [Math.sin(cs.yaw), Math.cos(cs.yaw)];
    const r = [f[1], -f[0]];
    const spN = clamp(p.speed / PLAYER_PHYS.maxSpeed, 0, 1);
    // 发令倒计时：镜头拉远拉高，完整展示十艘同线起跑的赛艇；鸣笛后平滑推近到追尾视角
    if (this.state === 'countdown') cs.zoom += (0 - cs.zoom) * Math.min(1, dt * 3.5);
    else if (this.state === 'playing') cs.zoom += (1 - cs.zoom) * Math.min(1, dt * 1.9);
    const z = clamp(cs.zoom, 0, 1);
    const ez = z * z * (3 - 2 * z);
    const dist = lerp(25.5, 11.4 + spN * 1.1, ez);
    const height = lerp(10.4, 4.65 + spN * 0.25, ez);
    const lookAhead = lerp(3.2, 7.2 + spN * 3.2, ez);
    const shake = cs.shake;
    const shx = Math.sin(this.time * 61) * shake * 0.45, shy = Math.cos(this.time * 53) * shake * 0.32;
    const px = p.x - f[0] * dist + shx, pz = p.z - f[1] * dist + shx * 0.5;
    const tx = p.x + f[0] * lookAhead + r[0] * p.steer * 1.4 * ez;
    const tz = p.z + f[1] * lookAhead + r[1] * p.steer * 1.4 * ez;
    const targetFov = this.state === 'paused' ? cs.fov : 61 + spN * 7 * ez + p.visAccel * 1.5 * ez;
    cs.fov += (targetFov - cs.fov) * Math.min(1, dt * 4);
    cam.setLookAt([px, height + shy, pz], [tx, 1.25 + shy * 0.5, tz], cs.fov, -p.visSteer * spN * 0.045 * ez);
  }

  /* ----------------------------- 导航信息 ----------------------------- */

  getNavigationInfo() {
    const p = this.player;
    const L = this.geo.L;
    if (!p) return { remaining: L, progress: 0, percent: 0, eta: 0, speedKmh: 0 };
    const remaining = Math.max(0, L - p.raceDist);
    const progress = clamp(p.raceDist / L, 0, 1);
    const speedMs = p.speed > 5 ? p.speed : Math.max(p.etaSpeed || 0, 22);
    const eta = remaining / Math.max(6, speedMs);
    return {
      remaining, progress, percent: Math.round(progress * 100), eta,
      speedKmh: Math.round(p.speed * 3.6), etaSpeedKmh: Math.round(speedMs * 3.6),
      total: L,
    };
  }

  getState() {
    const p = this.player;
    return {
      state: this.state, theme: this.theme, themeMix: +this.themeMix.toFixed(3), difficulty: this.difficulty, trackId: this.trackId,
      durationSec: this.durationSec, countdown: +this.countdown.toFixed(2), elapsed: +this.raceElapsed.toFixed(2),
      timeLeft: +Math.max(0, this.durationSec - this.raceElapsed).toFixed(2),
      playerRank: this.playerRank, muted: this.muted,
      player: p ? {
        x: +p.x.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(3), speed: +p.speed.toFixed(2), kmh: Math.round(p.speed * 3.6),
        s: +p.s.toFixed(1), lateral: +p.lateral.toFixed(2), raceDist: +p.raceDist.toFixed(1), progress: +p.progress.toFixed(4),
        spinTimer: +p.spinTimer.toFixed(2), spinCause: p.spinCause, spinAngle: +p.spinAngle.toFixed(2), immunity: +p.immunity.toFixed(2),
        crashes: p.crashes, edgeHits: p.edgeHits, obstacleHits: p.obstacleHits, boatHits: p.boatHits, rank: p.rank,
        steer: +p.steer.toFixed(2), accelLit: p.accelLit, brakeLit: p.brakeLit, turnLeftLit: p.turnLeftLit, turnRightLit: p.turnRightLit,
        wrongWay: p.wrongWay, topSpeed: +p.topSpeed.toFixed(2),
      } : null,
      boats: this.boats.map((b) => ({
        id: b.id, isPlayer: b.isPlayer, raceDist: +b.raceDist.toFixed(1), speed: +b.speed.toFixed(2),
        spinTimer: +b.spinTimer.toFixed(2), spinCause: b.spinCause, crashes: b.crashes, lateral: +b.lateral.toFixed(2),
      })),
      result: this.result ? { reason: this.result.reason, resultKind: this.result.resultKind, playerRank: this.result.playerRank, winnerNameZh: this.result.winnerNameZh, winnerIsPlayer: this.result.winnerIsPlayer, raceTime: this.result.raceTime } : null,
    };
  }

  /* ----------------------------- 渲染 ----------------------------- */

  submitBoatEffects(renderer, b, env) {
    const anchors = b.mesh.anchors;
    const night = env.mix;
    // 加速：船头绿光 + 船尾推进器光焰
    if (b.visAccel > 0.04) {
      const bow = boatLocalToWorld(b, anchors.bow[0], anchors.bow[1], anchors.bow[2]);
      const green = env.mix > 0.5 ? '#7dffc4' : '#7affc4';
      renderer.addSprite(bow[0], bow[1], bow[2], green, 0.8 + b.visAccel * 0.35, { alpha: b.visAccel * (0.34 + 0.25 * night), add: true, min: 1.5, max: 15 });
      const boost = boatLocalToWorld(b, anchors.boost[0], anchors.boost[1], anchors.boost[2]);
      const fx = Math.sin(b.visYaw), fz = Math.cos(b.visYaw);
      renderer.addSprite(boost[0] - fx * 0.35, boost[1], boost[2] - fz * 0.35, night > 0.5 ? '#8ff4ff' : '#ffe39a', 0.95 + b.visAccel * 0.55, { alpha: b.visAccel * (0.5 + 0.2 * night), add: true, min: 2, max: 21 });
    }
    // 减速：船尾双红灯
    if (b.visBrake > 0.05) {
      for (const key of ['brakeL', 'brakeR']) {
        const a = anchors[key];
        const wp = boatLocalToWorld(b, a[0], a[1], a[2]);
        renderer.addSprite(wp[0], wp[1], wp[2], '#ff3b30', 1.05, { alpha: b.visBrake * (0.6 + 0.25 * (1 - night)), add: true, min: 2, max: 16 });
      }
    }
    // 转向灯：左侧 / 右侧琥珀色闪烁
    const blink = Math.sin(this.time * 24 + b.id * 1.3) > 0.05 ? 1 : 0.22;
    const amber = '#ffb020';
    if (b.turnLeftLit && b.spinTimer <= 0) {
      const wp = boatLocalToWorld(b, anchors.turnL[0], anchors.turnL[1], anchors.turnL[2]);
      renderer.addSprite(wp[0], wp[1], wp[2], amber, 1.35, { alpha: blink * 0.82, add: true, min: 2, max: 19 });
    }
    if (b.turnRightLit && b.spinTimer <= 0) {
      const wp = boatLocalToWorld(b, anchors.turnR[0], anchors.turnR[1], anchors.turnR[2]);
      renderer.addSprite(wp[0], wp[1], wp[2], amber, 1.35, { alpha: blink * 0.82, add: true, min: 2, max: 19 });
    }
    // 夜间舷灯（左红右绿）
    if (night > 0.25) {
      const lp = boatLocalToWorld(b, -0.34, 0.86, 1.05), rp = boatLocalToWorld(b, 0.34, 0.86, 1.05);
      renderer.addSprite(lp[0], lp[1], lp[2], '#ff4a4a', 0.85, { alpha: night * 0.6, add: true, min: 1.5, max: 14 });
      renderer.addSprite(rp[0], rp[1], rp[2], '#35f090', 0.85, { alpha: night * 0.6, add: true, min: 1.5, max: 14 });
    }
    // 旋转时头顶警示光
    if (b.spinTimer > 0) {
      const top = boatLocalToWorld(b, 0, 2.75, 0);
      renderer.addSprite(top[0], top[1], top[2], b.spinCause === 'boat' ? '#ffd447' : '#ff7a54', 1.8, { alpha: 0.55 + 0.35 * Math.sin(this.time * 18), add: true, min: 2, max: 26 });
    }
  }

  render() {
    const renderer = this.renderer;
    const env = getEnv(this.trackDef, this.themeMix);
    this.env = env;
    renderer.beginFrame(this.time);
    drawSky(renderer, env, this.time, {});
    renderWorld(renderer, this.geo, env, this.time);
    const cam = renderer.camera;
    const cx = cam.pos[0], cz = cam.pos[2];
    if (this.state === 'menu' && this.showcase) {
      const sh = this.showcase;
      submitBoat(renderer, sh, sh.mesh, env, this.time);
      this.submitBoatEffects(renderer, sh, env);
      this.effects.submit(renderer, env);
      renderer.flush();
      renderer.drawSpeedLines(0.12, [205, 245, 250], this.time);
      return;
    }
    // 提交所有可见赛艇（远排序由渲染器统一处理）
    const visibleBoats = [];
    for (const b of this.boats) {
      const d = Math.hypot(b.x - cx, b.z - cz);
      if (d > 280) continue;
      visibleBoats.push({ b, d });
    }
    for (const { b } of visibleBoats) {
      submitBoat(renderer, b, b.mesh, env, this.time);
    }
    this.effects.submit(renderer, env);
    // 只给最近的 5 艘 AI 赛艇挂 3D 标签，并按横向顺序上下错开一行，避免十艇同线发车时标签互相遮挡
    const labelSet = new Map();
    visibleBoats
      .filter(({ b, d }) => !b.isPlayer && d < 90)
      .sort((x, y) => x.d - y.d)
      .slice(0, 5)
      .sort((x, y) => x.b.lateral - y.b.lateral)
      .forEach(({ b, d }, i) => labelSet.set(b, { d, dy: (i % 2) * -23 }));
    for (const { b, d } of visibleBoats) {
      this.submitBoatEffects(renderer, b, env);
      const lb = labelSet.get(b);
      if (lb) {
        const hp = boatLocalToWorld(b, 0, 2.55, 0);
        const maxZ = 90;
        renderer.addLabel(hp[0], hp[1], hp[2], `${b.livery.tag} · ${b.nameZh}`, {
          bg: 'rgba(4,20,30,0.78)', color: '#f2fbf8', logo: b.id, size: 11.5, maxZ, alpha: clamp(1.1 - lb.d / 95, 0.15, 1), dy: lb.dy,
        });
      }
    }
    renderer.flush();
    // 高速速度线
    if (this.state === 'playing' && this.player) {
      const spN = clamp(this.player.speed / PLAYER_PHYS.maxSpeed, 0, 1);
      const amount = smoothstep(0.72, 1.0, spN) * 0.62 + this.player.visAccel * 0.12;
      if (amount > 0.02) renderer.drawSpeedLines(amount, [225, 250, 250], this.time);
    }
    // 结束瞬间截取一张场景图供分享海报使用
    if (this.state === 'finished' && this.result && !this.result.snapshot && this.finishTimer > 0.32) {
      try { this.result.snapshot = renderer.capture(960, 600); } catch (e) { /* 忽略 */ }
    }
  }
}
