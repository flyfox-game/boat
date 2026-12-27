/* ==========================================================================
   80-main.js — 启动、尺寸适配、主循环与调试接口 window.__TIDE__
   ========================================================================== */

function bootTidebreaker() {
  const canvas = document.getElementById('scene');
  const renderer = new Renderer3D(canvas);
  const effects = new Effects();
  const audio = new AudioEngine();
  const game = new Game(renderer, audio, effects);
  const ui = new UI(game, audio, renderer, effects);
  ui.init();

  let width = window.innerWidth || 1440, height = window.innerHeight || 900;
  let qualityScale = 1;
  function computeDpr() {
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5) * qualityScale;
    if (width * height > 1920 * 1080) dpr = Math.min(dpr, 1.25);
    if (width < 760) dpr = Math.min(dpr, 1.25) * Math.max(1, qualityScale - 0.0);
    return Math.max(0.8, dpr);
  }
  function resize() {
    width = Math.max(320, window.innerWidth || 1440);
    height = Math.max(320, window.innerHeight || 900);
    renderer.resize(width, height, computeDpr());
    if (game.geo) game.updateCamera(0);
  }
  window.addEventListener('resize', () => { resize(); });
  resize();
  game.updateCamera(0);

  // 主循环
  let last = performance.now();
  let frameCounter = 0;
  let slowAcc = 0, slowFrames = 0, sampledFrames = 0;
  function loop(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt < 0) dt = 0;
    if (dt > 0.12) dt = 0.12;
    frameCounter++;
    if (frameCounter > 90 && game.state === 'playing') {
      slowAcc += dt; slowFrames++; sampledFrames++;
      if (slowFrames >= 90) {
        const avg = slowAcc / slowFrames;
        if (avg > 0.034 && qualityScale > 0.68) { qualityScale = Math.max(0.68, qualityScale - 0.16); resize(); }
        slowAcc = 0; slowFrames = 0;
      }
    }
    try {
      game.frame(Math.min(dt, 0.05));
      game.render();
      ui.syncHUD();
    } catch (err) {
      // 渲染异常不应让整个循环停止；记录到控制台便于排查
      if (!loop._errShown) { console.error('[Tidebreaker] loop error', err); loop._errShown = true; }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // 调试 / 自动化测试接口
  const api = {
    version: '1.0.0',
    game, audio, ui, renderer, effects,
    config: {
      GITHUB_URL, SITE_URL, STORAGE_KEYS, DEFAULT_DURATION, DURATION_MIN, DURATION_MAX, DURATION_STEP, DURATION_PRESETS,
      SPIN, PLAYER_PHYS, DIFFICULTIES, DIFFICULTY_ORDER, TRACKS, LIVERIES, LOGOS, BOAT_COUNT, BOAT_RADIUS, BOAT_COLLIDE_DIST, BOAT_LENGTH, BOAT_HALF_LENGTH, BOAT_WIDTH_SCALE, AI_SEPARATE_DIST,
      TRACK_DS, CHUNK_SEGS, MAX_RECORDS, MAX_SPEED_KMH,
      physics: { calcAccel, calcBrakeDecel, calcCoastDrag, calcTurnFactor },
    },
    share: {
      POSTER_W, POSTER_H, computeHistoryStats, buildShareText, renderShareCard, createShareCanvas,
      loadShareImage, posterFileName, canvasToBlob, formatRaceTime, resultLabel, trackNameFor,
    },
    logoSvgMarkup, drawBoatLogo,
    getState() { return game.getState(); },
    getGeo(id) { return game.getGeo(id || game.trackId); },
    getNavigationInfo() { return game.getNavigationInfo(); },
    startRaceNow(opts) {
      if (opts && (opts.difficulty || opts.trackId) && game.state !== 'menu') game.toMenu();
      if (opts && opts.difficulty) game.selectDifficulty(opts.difficulty);
      if (opts && opts.trackId) game.selectTrack(opts.trackId);
      if (opts && opts.durationSec) game.setDuration(opts.durationSec);
      game.startRace();
      game.skipCountdown();
      return game.getState();
    },
    teleportBoat(id, s, lateral = 0, yawOffset = 0, speed = 0) {
      const b = game.boats[id];
      if (!b) return null;
      const L = game.geo.L;
      const ss = mod(s, L);
      const sm = game.geo.sample(ss);
      b.x = sm.cx + sm.rx * lateral;
      b.z = sm.cz + sm.rz * lateral;
      b.yaw = wrapAngle(Math.atan2(sm.tx, sm.tz) + yawOffset);
      b.s = ss; b.idx = sm.idx; b.lateral = lateral;
      b.raceDist = ss; b.startDist = ss; b.progress = clamp(ss / L, 0, 1);
      b.speed = speed; b.steer = 0; b.spinTimer = 0; b.immunity = 0; b.spinAngle = 0; b.etaSpeed = speed;
      b.visYaw = b.yaw;
      return { id, x: b.x, z: b.z, s: ss, lateral };
    },
    setBoatSpeed(id, speed) { const b = game.boats[id]; if (b) b.speed = speed; },
    getBoatMesh(id) { return buildBoatMesh(LIVERIES[id] || LIVERIES[0]); },
    forceSpin(id, cause) {
      const b = game.boats[id] || game.player;
      if (!b) return false;
      const dur = cause === 'boat' ? SPIN.BOAT : (cause === 'obstacle' ? SPIN.OBSTACLE : SPIN.EDGE);
      return game.triggerSpin(b, dur, cause === 'boat' || cause === 'obstacle' ? cause : 'edge');
    },
    debugSimulate(seconds, input) { return game.debugSimulate(seconds, input); },
    addTestRecord(rec) {
      const r = game.normalizeRecord(rec);
      game.records.unshift(r);
      if (game.records.length > MAX_RECORDS) game.records.length = MAX_RECORDS;
      game.saveRecords();
      if (ui) { ui.updateMenuRecord(); if (ui.activeModal === 'history') ui.renderHistory(); }
      return r;
    },
    getEventLog() { return game.eventLog.slice(); },
  };
  window.__TIDE__ = api;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootTidebreaker, { once: true });
} else {
  bootTidebreaker();
}
