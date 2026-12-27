/* ==========================================================================
   70-ui.js — 界面控制器：菜单、HUD、导航小地图、灯光提示、历史档案与分享面板
   ========================================================================== */

const $id = (id) => document.getElementById(id);
const KEY_LIGHTS = ['up', 'down', 'left', 'right'];
const KEY_MAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
const SHARE_ICON_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M11 1.8 14.6 5.4 11 9V6.8C7.6 6.8 5 8 3.2 10.6 3.7 7 6.3 4.2 11 3.8z" fill="currentColor"/></svg>';

function escHtml(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDateTime(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function formatShortDate(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

class UI {
  constructor(game, audio, renderer, effects) {
    this.game = game;
    this.audio = audio;
    this.renderer = renderer;
    this.effects = effects;
    this.activeModal = null; // 'history' | 'share' | null
    this.keyState = { up: false, down: false, left: false, right: false };
    this.pointerState = { up: false, down: false, left: false, right: false };
    this.lightEls = {};
    this.navCache = new Map();
    this.navCtx = null;
    this.share = { payload: null, text: '', blob: null, ready: false, fileName: '', token: 0 };
    this.lastDownloadName = '';
    this.lastCopyOk = null;
    this.lastSystemShare = null;
    this.noticeTimer = null;
    this.clearConfirmTimer = null;
    this.countdownHideTimer = null;
    this.flashTimer = null;
    this.lastHud = {};
    this.unlocking = false;
    this.dom = {};
  }

  init() {
    const ids = [
      'app', 'topbar', 'brandHome', 'themeDay', 'themeNight', 'soundBtn', 'soundLabel', 'historyBtn', 'pauseBtn', 'pauseLabel', 'githubLink',
      'menuScreen', 'menuRecord', 'menuRecordMain', 'menuRecordSub', 'setupSummary', 'diffRow', 'trackRow', 'trackHint',
      'durationMinus', 'durationPlus', 'durationValue', 'durationSub', 'durationPresets', 'startBtn', 'startLabel',
      'hud', 'hudRank', 'hudTrackName', 'hudTrackMeta', 'hudTimer', 'hudTimeLeft', 'hudElapsed', 'hudLimit', 'hudTimeFill',
      'navCanvas', 'navPercent', 'navRemaining', 'navEta', 'navProgressFill', 'navCompass',
      'hudSpeed', 'hudSpeedFill', 'hudDriveState', 'hudTopSpeed', 'hudSpinHint', 'hudSpotterText', 'spinBanner', 'spinTitle', 'spinDesc', 'spinFill', 'spinCount',
      'wrongWay', 'raceToasts', 'speedVignette', 'flashLayer',
      'countdownOverlay', 'countdownTrack', 'countdownNum', 'countdownLabel',
      'pauseOverlay', 'pauseRank', 'pauseTime', 'pauseLeft', 'resumeBtn', 'pauseRestartBtn', 'pauseMenuBtn',
      'resultOverlay', 'resultCard', 'resultTop', 'resultKicker', 'resultTitle', 'resultSubtitle', 'resultBadges', 'resultTimeLabel', 'resultTime', 'resultTimeSub', 'resultStats', 'resultStandings',
      'resultRestartBtn', 'resultShareBtn', 'resultHistoryBtn', 'resultMenuBtn',
      'historyOverlay', 'historyBody', 'historyClose', 'historyCloseBtn', 'historyShareBtn', 'historyClearBtn',
      'shareOverlay', 'shareKicker', 'shareTitle', 'shareClose', 'shareCanvas', 'sharePosterTag', 'shareText', 'shareSaveBtn', 'shareCopyBtn', 'shareSystemBtn',
      'notice',
    ];
    for (const id of ids) this.dom[id] = $id(id);
    this.dom.resultCard = document.querySelector('.result-card');
    this.dom.navCanvas = $id('navCanvas');
    this.navCtx = this.dom.navCanvas.getContext('2d');
    for (const el of document.querySelectorAll('[data-light]')) this.lightEls[el.dataset.light] = el;
    this.bindEvents();
    this.game.onEvent = (type, payload) => this.handleGameEvent(type, payload);
    this.applyGameToUI(true);
    this.syncSoundUI();
    this.applyHUDVisibility();
  }

  /* ----------------------------- 事件绑定 ----------------------------- */

  bindEvents() {
    const d = this.dom;
    // 首次交互解锁 Web Audio
    window.addEventListener('pointerdown', () => this.ensureAudioUnlocked(), true);
    window.addEventListener('keydown', () => this.ensureAudioUnlocked(), true);
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener('blur', () => this.releaseAllInputs());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.releaseAllInputs();
        if (this.game.state === 'playing') this.game.pause();
      }
    });

    d.themeDay.addEventListener('click', () => { this.clickSound(); this.game.setTheme('day'); });
    d.themeNight.addEventListener('click', () => { this.clickSound(); this.game.setTheme('night'); });
    d.soundBtn.addEventListener('click', () => {
      this.ensureAudioUnlocked();
      this.game.toggleMute();
      this.clickSound();
    });
    d.historyBtn.addEventListener('click', () => {
      this.clickSound();
      if (this.game.state === 'playing') this.game.pause();
      if (this.game.state === 'countdown') return;
      this.openHistory();
    });
    d.pauseBtn.addEventListener('click', () => { this.clickSound(); this.game.togglePause(); });
    d.brandHome.addEventListener('click', () => {
      if (this.game.state === 'menu') return;
      if (this.game.state === 'playing') { this.showToast('比赛中 · 按 P 暂停后可返回主菜单', 'info'); return; }
      if (this.game.state === 'countdown') return;
      this.clickSound();
      this.closeAllModals();
      this.game.toMenu();
    });
    d.menuRecord.addEventListener('click', () => { this.clickSound(); this.openHistory(); });

    d.diffRow.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-difficulty]');
      if (!btn || this.game.state !== 'menu') return;
      this.clickSound();
      if (this.game.selectDifficulty(btn.dataset.difficulty)) this.applyGameToUI();
    });
    d.trackRow.addEventListener('click', (e) => {
      const card = e.target.closest('[data-track-id]');
      if (!card || this.game.state !== 'menu') return;
      this.clickSound();
      if (this.game.selectTrack(card.dataset.trackId)) this.applyGameToUI();
    });
    d.durationMinus.addEventListener('click', () => this.changeDuration(-DURATION_STEP));
    d.durationPlus.addEventListener('click', () => this.changeDuration(DURATION_STEP));
    d.durationPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-minutes]');
      if (!btn) return;
      this.clickSound();
      this.game.setDuration(Number(btn.dataset.minutes) * 60);
      this.applyGameToUI();
    });
    d.startBtn.addEventListener('click', () => this.requestStart());

    // 底部方向灯（同时也是触屏 / 鼠标按钮）
    for (const dir of KEY_LIGHTS) {
      const el = this.lightEls[dir];
      if (!el) continue;
      const on = (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        this.ensureAudioUnlocked();
        this.pointerState[dir] = true;
        this.applyInputs();
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      };
      const off = () => { if (this.pointerState[dir]) { this.pointerState[dir] = false; this.applyInputs(); } };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    window.addEventListener('pointerup', () => {
      let changed = false;
      for (const dir of KEY_LIGHTS) if (this.pointerState[dir]) { this.pointerState[dir] = false; changed = true; }
      if (changed) this.applyInputs();
    });

    // 暂停层
    d.resumeBtn.addEventListener('click', () => { this.clickSound(); this.game.resume(); });
    d.pauseRestartBtn.addEventListener('click', () => { this.clickSound(); this.requestStart(); });
    d.pauseMenuBtn.addEventListener('click', () => { this.clickSound(); this.closeAllModals(); this.game.toMenu(); });
    d.pauseOverlay.addEventListener('click', (e) => { if (e.target === d.pauseOverlay && this.game.state === 'paused' && !this.activeModal) this.game.resume(); });

    // 结算层
    d.resultRestartBtn.addEventListener('click', () => { this.clickSound(); this.requestStart(); });
    d.resultShareBtn.addEventListener('click', () => { this.clickSound(); this.openResultShare(); });
    d.resultHistoryBtn.addEventListener('click', () => { this.clickSound(); this.openHistory(); });
    d.resultMenuBtn.addEventListener('click', () => { this.clickSound(); this.closeAllModals(); this.game.toMenu(); });

    // 历史档案
    d.historyClose.addEventListener('click', () => this.closeHistory());
    d.historyCloseBtn.addEventListener('click', () => this.closeHistory());
    d.historyOverlay.addEventListener('click', (e) => { if (e.target === d.historyOverlay) this.closeHistory(); });
    d.historyShareBtn.addEventListener('click', () => {
      this.clickSound();
      if (!this.game.records.length) { this.showNotice('还没有可分享的战绩'); return; }
      const stats = computeHistoryStats(this.game.records);
      this.openShare({ mode: 'history', stats, records: this.game.records, theme: this.game.theme });
    });
    d.historyClearBtn.addEventListener('click', () => this.onClearClick());
    d.historyBody.addEventListener('click', (e) => {
      const btn = e.target.closest('.hist-share-btn');
      if (!btn) return;
      this.clickSound();
      const rec = this.game.records.find((r) => r.id === btn.dataset.recordId);
      if (!rec) return;
      const stats = computeHistoryStats(this.game.records);
      this.openShare({ mode: 'race', record: rec, current: false, winnerName: rec.winnerName, stats, snapshot: null, theme: rec.theme });
    });

    // 分享面板
    d.shareClose.addEventListener('click', () => this.closeShare());
    d.shareOverlay.addEventListener('click', (e) => { if (e.target === d.shareOverlay) this.closeShare(); });
    d.shareSaveBtn.addEventListener('click', () => this.downloadPoster());
    d.shareCopyBtn.addEventListener('click', () => { this.copyShareText(); });
    d.shareSystemBtn.addEventListener('click', () => { this.systemShare(); });
  }

  clickSound() { if (this.audio.ctx) this.audio.playClick(); }

  ensureAudioUnlocked() {
    if (this.audio.unlocked || this.unlocking) return;
    this.unlocking = true;
    Promise.resolve(this.audio.unlock()).then(() => {
      this.unlocking = false;
      this.syncSoundUI();
    }, () => { this.unlocking = false; });
  }

  /* ----------------------------- 输入与灯光 ----------------------------- */

  onKeyDown(e) {
    const t = e.target;
    const tag = t && t.tagName ? t.tagName : '';
    const typing = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';
    const g = this.game;

    // 模态层优先：仅响应 Escape
    if (this.activeModal) {
      if (e.key === 'Escape') { e.preventDefault(); if (this.activeModal === 'share') this.closeShare(); else if (this.activeModal === 'history') this.closeHistory(); }
      return;
    }
    if (typing) return;

    const dir = KEY_MAP[e.code];
    if (dir) {
      if (g.state === 'playing' || g.state === 'countdown') e.preventDefault();
      if (!e.repeat) {
        this.keyState[dir] = true;
        this.applyInputs();
      }
      return;
    }
    if (e.code === 'Space' && (g.state === 'playing' || g.state === 'countdown')) e.preventDefault();

    const isButtonLike = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT';
    if (e.code === 'KeyN') { if (!e.repeat) { this.clickSound(); g.toggleTheme(); } return; }
    if (e.code === 'KeyM') { if (!e.repeat) { this.ensureAudioUnlocked(); g.toggleMute(); } return; }

    if (g.state === 'menu') {
      if (isButtonLike && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.requestStart(); return; }
      if (e.code === 'Digit1') { this.selectDifficultyFromKey('easy'); return; }
      if (e.code === 'Digit2') { this.selectDifficultyFromKey('medium'); return; }
      if (e.code === 'Digit3') { this.selectDifficultyFromKey('hard'); return; }
      if (e.code === 'BracketLeft') { this.cycleTrack(-1); return; }
      if (e.code === 'BracketRight') { this.cycleTrack(1); return; }
      if (e.code === 'KeyH') { this.clickSound(); this.openHistory(); return; }
      return;
    }
    if (g.state === 'countdown') {
      if (e.code === 'Escape' || e.code === 'KeyP') { /* 发令期间不可暂停 */ }
      return;
    }
    if (g.state === 'playing') {
      if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); g.pause(); return; }
      if (e.code === 'KeyH') { g.pause(); this.openHistory(); return; }
      return;
    }
    if (g.state === 'paused') {
      if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); g.resume(); return; }
      if (e.code === 'KeyH') { this.openHistory(); return; }
      if (e.code === 'Enter' && !isButtonLike) { e.preventDefault(); g.resume(); return; }
      return;
    }
    if (g.state === 'finished') {
      if (isButtonLike && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.requestStart(); return; }
      if (e.code === 'KeyH') { this.openHistory(); return; }
    }
  }

  onKeyUp(e) {
    const dir = KEY_MAP[e.code];
    if (!dir) return;
    if (this.keyState[dir]) {
      this.keyState[dir] = false;
      this.applyInputs();
    }
  }

  releaseAllInputs() {
    let any = false;
    for (const dir of KEY_LIGHTS) {
      if (this.keyState[dir]) { this.keyState[dir] = false; any = true; }
      if (this.pointerState[dir]) { this.pointerState[dir] = false; any = true; }
    }
    if (any) this.applyInputs();
  }

  mergedInput() {
    return {
      up: this.keyState.up || this.pointerState.up,
      down: this.keyState.down || this.pointerState.down,
      left: this.keyState.left || this.pointerState.left,
      right: this.keyState.right || this.pointerState.right,
    };
  }

  applyInputs() {
    const inp = this.mergedInput();
    this.game.setPlayerInput(inp);
    this.updateLights(inp);
  }

  updateLights(inp) {
    const merged = inp || this.mergedInput();
    for (const dir of KEY_LIGHTS) {
      const el = this.lightEls[dir];
      if (!el) continue;
      const on = !!merged[dir];
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  selectDifficultyFromKey(diff) {
    if (this.game.state !== 'menu') return;
    this.clickSound();
    if (this.game.selectDifficulty(diff)) this.applyGameToUI();
  }

  cycleTrack(dir) {
    if (this.game.state !== 'menu') return;
    const list = getTracksByDifficulty(this.game.difficulty);
    const i = Math.max(0, list.findIndex((t) => t.id === this.game.trackId));
    const next = list[(i + dir + list.length) % list.length];
    this.clickSound();
    if (this.game.selectTrack(next.id)) this.applyGameToUI();
  }

  changeDuration(delta) {
    if (this.game.state !== 'menu') return;
    this.clickSound();
    this.game.adjustDuration(delta);
    this.applyGameToUI();
  }

  requestStart() {
    const st = this.game.state;
    if (st === 'countdown' || st === 'playing') return;
    this.ensureAudioUnlocked();
    this.clickSound();
    this.closeAllModals();
    this.game.startRace();
  }

  /* ----------------------------- 菜单刷新 ----------------------------- */

  applyGameToUI(silent) {
    const g = this.game;
    // 主题
    document.documentElement.setAttribute('data-theme', g.theme);
    this.dom.app.setAttribute('data-theme', g.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', g.theme === 'night' ? '#040a1c' : '#042832');
    this.dom.themeDay.classList.toggle('is-active', g.theme === 'day');
    this.dom.themeNight.classList.toggle('is-active', g.theme === 'night');
    this.dom.themeDay.setAttribute('aria-pressed', g.theme === 'day' ? 'true' : 'false');
    this.dom.themeNight.setAttribute('aria-pressed', g.theme === 'night' ? 'true' : 'false');
    // 难度
    for (const btn of this.dom.diffRow.querySelectorAll('[data-difficulty]')) {
      const on = btn.dataset.difficulty === g.difficulty;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // 赛道卡片
    this.renderTrackCards();
    // 时限
    const mins = g.durationSec / 60;
    this.dom.durationValue.textContent = formatDurationLabel(g.durationSec);
    this.dom.durationSub.textContent = `${mins} 分钟`;
    this.dom.durationMinus.disabled = g.durationSec <= DURATION_MIN;
    this.dom.durationPlus.disabled = g.durationSec >= DURATION_MAX;
    for (const btn of this.dom.durationPresets.querySelectorAll('[data-minutes]')) {
      btn.classList.toggle('is-active', Number(btn.dataset.minutes) * 60 === g.durationSec);
    }
    const diff = DIFFICULTIES[g.difficulty];
    this.dom.setupSummary.textContent = `${diff.labelZh} · ${g.trackDef.nameZh}`;
    this.dom.hudTrackName.textContent = g.trackDef.nameZh;
    this.dom.hudTrackMeta.textContent = `${diff.labelZh} · ${(g.geo.length / 1000).toFixed(2)} km · ${g.trackDef.obstacleCount} 处障碍`;
    this.updateMenuRecord();
    if (!silent) this.syncSoundUI();
  }

  updateMenuRecord() {
    const st = computeHistoryStats(this.game.records);
    const main = this.dom.menuRecordMain, sub = this.dom.menuRecordSub;
    if (!st.total) {
      main.textContent = '还没有完赛记录';
      sub.textContent = '完成第一场比赛，战绩与海报会保存在此浏览器';
    } else {
      main.textContent = `已赛 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}%`;
      const rec = st.latest;
      const best = st.bestWinTime !== null ? formatRaceTime(st.bestWinTime) : '—';
      sub.textContent = `最快夺冠 ${best} · 最近：${trackNameFor(rec)} ${resultLabel(rec)} · 点击查看档案`;
    }
  }

  renderTrackCards() {
    const g = this.game;
    const list = getTracksByDifficulty(g.difficulty);
    const row = this.dom.trackRow;
    row.innerHTML = '';
    for (const def of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-card' + (def.id === g.trackId ? ' is-active' : '');
      btn.dataset.trackId = def.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', def.id === g.trackId ? 'true' : 'false');
      btn.setAttribute('aria-label', `${def.nameZh}，${def.characterZh}`);
      const geo = g.getGeo(def.id);
      const st = geo.stats;
      btn.innerHTML = `<canvas class="track-card__thumb" width="156" height="140" aria-hidden="true"></canvas>
        <span class="track-card__info">
          <span class="track-card__name">${escHtml(def.nameZh)}</span>
          <span class="track-card__en">${escHtml(def.nameEn)}</span>
          <span class="track-card__meta">${(st.length / 1000).toFixed(2)}km · ${def.obstacleCount} 处障碍</span>
          <span class="track-card__desc">宽${def.halfWidth}m · ${escHtml(def.tagZh || '')}</span>
        </span>`;
      row.appendChild(btn);
      const cv = btn.querySelector('canvas');
      this.drawTrackThumb(cv, geo, def.id === g.trackId);
    }
    this.dom.trackHint.textContent = `${list.length} 条可选 · 点击卡片或按 [ ] 切换`;
  }

  drawTrackThumb(canvas, geo, active) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, active ? 'rgba(37,211,214,0.14)' : 'rgba(255,255,255,0.03)');
    grad.addColorStop(1, 'rgba(0,10,18,0.25)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const nav = this.getNavCache(geo, w, h, 18);
    this.drawTrackBase(ctx, geo, nav, {
      ribbon: active ? 'rgba(37, 211, 214, 0.34)' : 'rgba(37, 211, 214, 0.2)',
      outline: active ? 'rgba(122, 244, 244, 0.95)' : 'rgba(122, 244, 244, 0.55)',
      center: active ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.18)',
      obstacles: active ? 'rgba(255, 212, 71, 0.95)' : 'rgba(255, 212, 71, 0.55)',
      lineWidth: 3, centerWidth: 1.4, obsRadius: 3.4, tick: 10,
    });
  }

  /* ----------------------------- 导航小地图 ----------------------------- */

  getNavCache(geo, w, h, pad) {
    const key = `${geo.id}:${w}x${h}:${pad}`;
    if (this.navCache.has(key)) return this.navCache.get(key);
    const bbox = geo.stats.bbox;
    const bw = Math.max(1, bbox.maxX - bbox.minX), bh = Math.max(1, bbox.maxZ - bbox.minZ);
    const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
    const ox = (w - bw * scale) / 2 - bbox.minX * scale;
    const oy = (h - bh * scale) / 2 - bbox.minZ * scale;
    const cl = geo.cl, N = geo.N;
    const step = Math.max(1, Math.floor(N / 240));
    const pts = [];
    for (let i = 0; i < N; i += step) {
      pts.push({ x: ox + cl.cx[i] * scale, y: oy + cl.cz[i] * scale, rx: cl.rx[i], rz: cl.rz[i], tx: cl.tx[i], tz: cl.tz[i] });
    }
    const rib = clamp(geo.hw * scale * 2.7, 8, w * 0.085);
    const cache = { w, h, ox, oy, scale, pts, rib, geoId: geo.id };
    this.navCache.set(key, cache);
    return cache;
  }

  drawTrackBase(ctx, geo, cache, style) {
    const pts = cache.pts, rib = cache.rib;
    const n = pts.length;
    if (n < 3) return;
    // 水道带
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const lx = p.x - p.rx * rib, ly = p.y - p.rz * rib;
      if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
    }
    for (let i = n - 1; i >= 0; i--) {
      const p = pts[i];
      ctx.lineTo(p.x + p.rx * rib, p.y + p.rz * rib);
    }
    ctx.closePath();
    ctx.fillStyle = style.ribbon; ctx.fill();
    ctx.strokeStyle = style.outline; ctx.lineWidth = style.lineWidth; ctx.lineJoin = 'round'; ctx.stroke();
    // 中心线
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n];
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.setLineDash(style.centerDash || []);
    ctx.strokeStyle = style.center; ctx.lineWidth = style.centerWidth; ctx.stroke();
    ctx.setLineDash([]);
    // 分段门刻度
    if (style.gates) {
      for (const frac of [0.25, 0.5, 0.75]) {
        const sm = geo.sample(frac * geo.length);
        const sx = cache.ox + sm.cx * cache.scale, sy = cache.oy + sm.cz * cache.scale;
        ctx.strokeStyle = 'rgba(255,255,255,0.36)'; ctx.lineWidth = style.lineWidth * 0.8;
        ctx.beginPath();
        ctx.moveTo(sx - sm.rx * rib * 0.8, sy - sm.rz * rib * 0.8);
        ctx.lineTo(sx + sm.rx * rib * 0.8, sy + sm.rz * rib * 0.8);
        ctx.stroke();
      }
    }
    // 起终点线（棋盘格刻度）
    const p0 = pts[0];
    const tick = (style.tick || rib * 1.45);
    const nx = p0.rx, ny = p0.rz;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(2, 14, 22, 0.9)'; ctx.lineWidth = style.lineWidth * 2.6;
    ctx.beginPath(); ctx.moveTo(p0.x - nx * tick, p0.y - ny * tick); ctx.lineTo(p0.x + nx * tick, p0.y + ny * tick); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = style.lineWidth * 1.6;
    ctx.setLineDash([style.lineWidth * 1.4, style.lineWidth * 1.4]);
    ctx.beginPath(); ctx.moveTo(p0.x - nx * tick, p0.y - ny * tick); ctx.lineTo(p0.x + nx * tick, p0.y + ny * tick); ctx.stroke();
    ctx.setLineDash([]);
    // 障碍点
    if (style.obstacles) {
      ctx.fillStyle = style.obstacles;
      for (const obs of geo.obstacles) {
        const x = cache.ox + obs.x * cache.scale, y = cache.oy + obs.z * cache.scale;
        ctx.beginPath();
        ctx.arc(x, y, style.obsRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawMinimap() {
    const canvas = this.dom.navCanvas, ctx = this.navCtx, g = this.game;
    const w = canvas.width, h = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const night = g.themeMix > 0.5;
    const nav = this.getNavCache(g.geo, w, h, 30);
    // 背景细点
    ctx.fillStyle = night ? 'rgba(120, 160, 220, 0.12)' : 'rgba(180, 240, 240, 0.12)';
    for (let y = 24; y < h; y += 40) for (let x = 24; x < w; x += 40) ctx.fillRect(x, y, 2, 2);
    this.drawTrackBase(ctx, g.geo, nav, {
      ribbon: night ? 'rgba(60, 150, 200, 0.26)' : 'rgba(37, 211, 214, 0.24)',
      outline: night ? 'rgba(95, 240, 208, 0.85)' : 'rgba(140, 244, 244, 0.85)',
      center: 'rgba(255,255,255,0.24)', centerDash: [10, 10], obstacles: night ? 'rgba(255, 208, 110, 0.95)' : 'rgba(255, 205, 80, 0.95)',
      lineWidth: 3.2, centerWidth: 2, obsRadius: 4.6, tick: nav.rib * 1.35, gates: true,
    });
    const boats = g.boats;
    const mx = (x) => nav.ox + x * nav.scale;
    const my = (z) => nav.oy + z * nav.scale;
    // 终点棋子标记
    const f = g.geo.sample(0);
    const fx = mx(f.cx), fy = my(f.cz);
    ctx.save();
    ctx.translate(fx - f.rx * (nav.rib + 15), fy - f.rz * (nav.rib + 15));
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-7, -10, 2.5, 18);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) { ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0a1820'; ctx.fillRect(-4.5 + c * 6, -10 + r * 6, 6, 6); }
    ctx.restore();
    // 其余 9 艘 AI 赛艇：各自专属队徽（不再使用简单圆点）
    for (const b of boats) {
      if (b.isPlayer) continue;
      drawBoatLogo(ctx, b.id, mx(b.x), my(b.z), 10.5, { lineWidth: 2.1 });
    }
    // 玩家：专属队徽 + 呼吸光环 + 朝向指针
    const p = g.player || (boats.length ? boats[0] : null);
    if (p) {
      const x = mx(p.x), y = my(p.z);
      const dx = Math.sin(p.yaw), dy = Math.cos(p.yaw);
      const ang = Math.atan2(dy, dx);
      const pulse = 17 + Math.sin(g.time * 5) * 3;
      ctx.beginPath();
      ctx.arc(x, y, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 106, 72, 0.7)'; ctx.lineWidth = 2.6; ctx.stroke();
      drawBoatLogo(ctx, 0, x, y, 13, { ring: '#ffffff', lineWidth: 2.6 });
      ctx.save();
      ctx.translate(x + dx * 19, y + dy * 19); ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(7.5, 0); ctx.lineTo(-4.5, -5.4); ctx.lineTo(-1.8, 0); ctx.lineTo(-4.5, 5.4);
      ctx.closePath();
      ctx.fillStyle = '#ff6a48'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
  }

  /* ----------------------------- 游戏事件 ----------------------------- */

  handleGameEvent(type, payload) {
    const d = this.dom, g = this.game;
    switch (type) {
      case 'state': {
        d.app.dataset.state = payload.next;
        this.applyHUDVisibility();
        if (payload.next === 'countdown') {
          clearTimeout(this.overtakeTimer); this.pendingOvertakeRank = 0;
          this.closeAllModals();
          this.hideResultOverlay();
          d.pauseOverlay.hidden = true;
          d.spinBanner.hidden = true;
          d.wrongWay.hidden = true;
          this.releaseAllInputs();
          d.hudTrackName.textContent = g.trackDef.nameZh;
          d.hudTrackMeta.textContent = `${DIFFICULTIES[g.trackDef.difficulty].labelZh} · ${(g.geo.length / 1000).toFixed(2)} km · ${g.trackDef.obstacleCount} 处障碍`;
          d.countdownTrack.textContent = `${g.trackDef.nameZh} · ${DIFFICULTIES[g.trackDef.difficulty].labelZh} · 时限 ${formatDurationLabel(g.durationSec)}`;
          this.lastHud = {};
        } else if (payload.next === 'playing') {
          d.pauseOverlay.hidden = true;
        } else if (payload.next === 'paused') {
          this.releaseAllInputs();
          d.pauseRank.textContent = `P${g.playerRank}`;
          d.pauseTime.textContent = formatClock(g.raceElapsed, true);
          d.pauseLeft.textContent = formatClock(Math.max(0, g.durationSec - g.raceElapsed), true);
          d.pauseOverlay.hidden = false;
          d.pauseBtn.classList.add('is-paused');
          d.pauseLabel.textContent = '继续';
          this.updatePauseButton();
        } else if (payload.next === 'finished') {
          d.pauseOverlay.hidden = true;
          d.countdownOverlay.hidden = true;
          d.spinBanner.hidden = true;
          d.wrongWay.hidden = true;
          this.releaseAllInputs();
          this.applyHUDVisibility();
        } else if (payload.next === 'menu') {
          d.pauseOverlay.hidden = true;
          d.resultOverlay.hidden = true;
          d.countdownOverlay.hidden = true;
          d.spinBanner.hidden = true;
          d.wrongWay.hidden = true;
          this.clearToasts();
          this.releaseAllInputs();
          this.applyGameToUI();
          this.applyHUDVisibility();
        }
        if (payload.next === 'menu' || payload.next === 'finished') {
          d.pauseBtn.classList.remove('is-paused');
          d.pauseLabel.textContent = '暂停';
        }
        if (payload.next !== 'paused') this.updatePauseButton();
        break;
      }
      case 'countdown': {
        this.showCountdown(payload.value);
        break;
      }
      case 'go': {
        this.showGo();
        break;
      }
      case 'finish': {
        this.showResult(payload);
        this.updateMenuRecord();
        break;
      }
      case 'spin': {
        const isBoat = payload.cause === 'boat';
        const title = isBoat ? '撞上其他赛艇！双方弹开 2 个车身' : (payload.cause === 'obstacle' ? '撞上障碍物！已弹开 2 个车身' : '撞上赛道边缘！已弹开 2 个车身');
        this.showToast(`${title}，原地打转 ${payload.duration} 秒后自动回正`, 'bad');
        this.flash('danger');
        break;
      }
      case 'spinEnd': {
        this.showToast('旋转结束 · 重新出发', 'good');
        break;
      }
      case 'overtake': {
        if (payload.up) {
          this.pendingOvertakeRank = payload.rank;
          clearTimeout(this.overtakeTimer);
          this.overtakeTimer = setTimeout(() => {
            if (this.game.state === 'playing' && this.pendingOvertakeRank) {
              this.showToast(`超越成功 · 升至第 ${this.pendingOvertakeRank} 名`, 'good');
            }
            this.pendingOvertakeRank = 0;
          }, 460);
        }
        break;
      }
      case 'gate': {
        this.showToast(`分段 ${payload.index}/${payload.total} · ${formatRaceTime(payload.time)} · 第 ${payload.rank} 名`, 'gate');
        break;
      }
      case 'finalSprint': {
        this.showToast(`进入最后冲刺 · 距终点约 ${Math.max(0, Math.round(payload.remaining))} m`, 'gate');
        break;
      }
      case 'timeLow': {
        this.showToast('最后 30 秒！抓紧冲线', 'alert');
        break;
      }
      case 'wrongWay': {
        d.wrongWay.hidden = !payload.on;
        break;
      }
      case 'theme': {
        this.applyThemeOnly();
        break;
      }
      case 'mute': {
        this.syncSoundUI();
        break;
      }
      case 'pause': {
        d.pauseOverlay.hidden = false;
        break;
      }
      case 'resume': {
        d.pauseOverlay.hidden = true;
        d.pauseBtn.classList.remove('is-paused');
        d.pauseLabel.textContent = '暂停';
        break;
      }
      default: break;
    }
  }

  applyThemeOnly() {
    const g = this.game;
    document.documentElement.setAttribute('data-theme', g.theme);
    this.dom.app.setAttribute('data-theme', g.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', g.theme === 'night' ? '#040a1c' : '#042832');
    this.dom.themeDay.classList.toggle('is-active', g.theme === 'day');
    this.dom.themeNight.classList.toggle('is-active', g.theme === 'night');
    this.dom.themeDay.setAttribute('aria-pressed', g.theme === 'day' ? 'true' : 'false');
    this.dom.themeNight.setAttribute('aria-pressed', g.theme === 'night' ? 'true' : 'false');
  }

  applyHUDVisibility() {
    const st = this.game.state;
    const hud = this.dom.hud;
    hud.setAttribute('aria-hidden', st === 'menu' || st === 'finished' ? 'true' : 'false');
    this.updatePauseButton();
  }

  updatePauseButton() {
    const st = this.game.state;
    const show = st === 'playing' || st === 'paused';
    this.dom.pauseBtn.hidden = !show;
    this.dom.pauseBtn.classList.toggle('is-paused', st === 'paused');
    this.dom.pauseLabel.textContent = st === 'paused' ? '继续' : '暂停';
  }

  syncSoundUI() {
    const muted = this.game.muted;
    const btn = this.dom.soundBtn;
    btn.classList.toggle('is-off', muted);
    btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    this.dom.soundLabel.textContent = muted ? '已静音' : (this.audio.unlocked ? '音乐 开' : '点击开声');
    btn.title = muted ? '恢复全部声音 (M)' : (this.audio.unlocked ? '静音 (M)' : '点击开启背景音乐 (M)');
  }

  showCountdown(value) {
    const d = this.dom;
    clearTimeout(this.countdownHideTimer);
    d.countdownOverlay.hidden = false;
    d.countdownNum.classList.remove('is-go');
    d.countdownNum.textContent = String(value);
    d.countdownLabel.textContent = `准备出发 · ${value} 秒后鸣笛`;
    this.retriggerAnim(d.countdownNum);
  }

  showGo() {
    const d = this.dom;
    d.countdownOverlay.hidden = false;
    d.countdownNum.classList.add('is-go');
    d.countdownNum.textContent = 'GO!';
    d.countdownLabel.textContent = '鸣笛！全速出发';
    this.retriggerAnim(d.countdownNum);
    clearTimeout(this.countdownHideTimer);
    this.countdownHideTimer = setTimeout(() => {
      if (this.game.state !== 'countdown') d.countdownOverlay.hidden = true;
    }, 820);
  }

  retriggerAnim(el) {
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  flash(kind) {
    const el = this.dom.flashLayer;
    el.classList.toggle('is-win', kind === 'win');
    el.classList.add('is-on');
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => el.classList.remove('is-on'), 90);
  }

  showToast(text, kind) {
    const wrap = this.dom.raceToasts;
    if (!wrap) return;
    const div = document.createElement('div');
    div.className = 'toast' + (kind ? ` toast--${kind}` : '');
    div.textContent = text;
    wrap.appendChild(div);
    while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild);
    setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 2800);
  }

  clearToasts() { this.dom.raceToasts.innerHTML = ''; }

  showNotice(text, isError) {
    const el = this.dom.notice;
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('is-show');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => el.classList.remove('is-show'), 2400);
  }

  /* ----------------------------- 每帧 HUD 同步 ----------------------------- */

  syncHUD() {
    const g = this.game, d = this.dom;
    const st = g.state;
    this.updatePauseButton();
    if (st === 'menu' || st === 'finished') {
      d.speedVignette.style.setProperty('--speed-fx', '0');
      d.speedVignette.style.opacity = '0';
      return;
    }
    const p = g.player;
    if (!p) return;
    const input = this.mergedInput();
    const L = g.geo.L;
    const timeLeft = Math.max(0, g.durationSec - g.raceElapsed);
    const elapsed = g.raceElapsed;
    const standings = g.computeStandings();
    const rank = Math.max(1, standings.findIndex((b) => b.isPlayer) + 1);
    if (st === 'playing') g.playerRank = rank;
    // 名次 / 计时
    if (this.lastHud.rank !== rank) { d.hudRank.textContent = String(rank); this.lastHud.rank = rank; }
    d.hudTimeLeft.textContent = formatClock(timeLeft, true);
    d.hudElapsed.textContent = `已用时 ${formatClock(elapsed, true)}`;
    d.hudLimit.textContent = `时限 ${formatDurationLabel(g.durationSec)}`;
    d.hudTimeFill.style.width = `${clamp((timeLeft / g.durationSec) * 100, 0, 100)}%`;
    d.hudTimer.classList.toggle('is-low', timeLeft <= 30 && st !== 'countdown');
    // 速度
    const kmh = Math.round(p.speed * 3.6);
    d.hudSpeed.textContent = String(kmh);
    d.hudSpeedFill.style.width = `${clamp((p.speed / PLAYER_PHYS.maxSpeed) * 100, 0, 100)}%`;
    const topKmh = Math.round(p.topSpeed * 3.6);
    if (this.lastHud.top !== topKmh) { d.hudTopSpeed.textContent = `极速 ${topKmh} / 200 km/h`; this.lastHud.top = topKmh; }
    let drive = '滑行', driveMode = 'coast';
    if (p.spinTimer > 0) { drive = '打转回正中'; driveMode = 'spin'; }
    else if (p.wrongWay) { drive = '逆行中'; driveMode = 'brake'; }
    else if (input.down) { drive = '制动减速'; driveMode = 'brake'; }
    else if (input.up) { drive = '加速推进'; driveMode = 'accel'; }
    else if (p.speed < 0.5) { drive = '待命'; driveMode = 'idle'; }
    if (this.lastHud.drive !== drive) {
      d.hudDriveState.textContent = drive; d.hudDriveState.dataset.mode = driveMode; this.lastHud.drive = drive;
    }
    // 速度晕影
    const spN = clamp(p.speed / PLAYER_PHYS.maxSpeed, 0, 1);
    const fx = st === 'playing' ? clamp(smoothstep(0.68, 1, spN) * 0.85 + (input.up ? 0.1 : 0), 0, 1) : 0;
    d.speedVignette.style.setProperty('--speed-fx', fx.toFixed(3));
    d.speedVignette.style.opacity = fx > 0.01 ? '1' : '0';
    // 灯光
    this.updateLights(input);
    // 打转提示
    const spinning = (st === 'playing' || st === 'paused') && p.spinTimer > 0;
    if (spinning) {
      const cause = p.spinCause;
      const isBoat = cause === 'boat';
      d.spinBanner.hidden = false;
      d.spinBanner.classList.toggle('is-boat', isBoat);
      d.spinTitle.textContent = isBoat ? '撞上其他赛艇 · 双方弹开' : (cause === 'obstacle' ? '撞上障碍物 · 原地打转' : '撞上赛道边缘 · 原地打转');
      const full = p.spinDuration || (isBoat ? SPIN.BOAT : 2);
      d.spinDesc.textContent = `${isBoat ? '两艇' : '已'}弹开 2 个车身（7.8 m）· 打圈 ${full.toFixed(1)} 秒后艇首自动回正`;
      d.spinCount.textContent = Math.max(0, p.spinTimer).toFixed(1);
      d.spinFill.style.width = `${clamp((p.spinTimer / full) * 100, 0, 100)}%`;
    } else {
      d.spinBanner.hidden = true;
    }
    if (st !== 'playing') d.wrongWay.hidden = true;
    // 操作提示行
    let hint;
    if (st === 'countdown') hint = '发令准备 · 可提前亮灯';
    else if (p.spinTimer > 0) hint = `原地打转中 ${p.spinTimer.toFixed(1)}s · 结束后自动回正`;
    else if (p.wrongWay) hint = '逆行警告 · 请调头';
    else if (input.up && (input.left || input.right)) hint = `加速灯亮 · ${input.left ? '左' : '右'}转灯闪`;
    else if (input.up) hint = '加速灯亮 · 绿色';
    else if (input.down) hint = '减速灯亮 · 红色';
    else if (input.left) hint = '左转灯闪 · 琥珀色';
    else if (input.right) hint = '右转灯闪 · 琥珀色';
    else hint = '轻点 ← → 每次只转一小步';
    if (this.lastHud.hint !== hint) { d.hudSpinHint.textContent = hint; this.lastHud.hint = hint; }
    // 导航视图
    const info = g.getNavigationInfo();
    d.navPercent.textContent = `${Math.min(100, Math.round(info.progress * 100))}%`;
    d.navRemaining.textContent = info.remaining <= 0.5 ? '0 m' : formatMeters(info.remaining);
    if (info.remaining <= 0.5) d.navEta.textContent = '即将冲线';
    else if (p.spinTimer > 0) d.navEta.textContent = `约 ${formatClock(Math.ceil(info.eta))}`;
    else d.navEta.textContent = `约 ${formatClock(Math.ceil(info.eta))}`;
    d.navProgressFill.style.width = `${clamp(info.progress * 100, 0, 100)}%`;
    this.drawMinimap();
    // 观察员提示
    let spotter;
    const leader = standings[0];
    if (st === 'countdown') spotter = '发令在即 · 抢占内线入弯';
    else if (p.spinTimer > 0) spotter = p.spinCause === 'boat' ? '与对手碰撞 · 打圈 4 秒后回正出发' : '撞击受罚 · 打圈 2 秒后回正出发';
    else if (p.wrongWay) spotter = '方向反了，立即调头回到赛道方向';
    else if (rank === 1) spotter = '领跑全场 · 守住内线与弯心';
    else if (rank <= 3) spotter = `领奖台席位 P${rank} · 追赶 ${leader.livery.nameZh}`;
    else {
      const aheadBoat = standings[rank - 2];
      const gapAhead = aheadBoat ? Math.max(0, Math.round(aheadBoat.raceDist - p.raceDist)) : 0;
      spotter = gapAhead <= 28 ? `紧咬 P${rank - 1} ${aheadBoat.livery.nameZh} · 仅差 ${gapAhead} m` : `位列 P${rank} · 落后领跑者 ${Math.round(Math.max(0, leader.raceDist - p.raceDist))} m`;
    }
    if (this.lastHud.spotter !== spotter) { d.hudSpotterText.textContent = spotter; this.lastHud.spotter = spotter; }
  }

  /* ----------------------------- 暂停 ----------------------------- */

  /* ----------------------------- 结算面板 ----------------------------- */

  hideResultOverlay() {
    this.dom.resultOverlay.hidden = true;
    this.dom.resultCard.classList.remove('is-win', 'is-lose');
  }

  showResult(result) {
    const d = this.dom, r = result.record;
    const card = d.resultCard;
    const win = result.resultKind === 'win';
    card.classList.toggle('is-win', win);
    card.classList.toggle('is-lose', !win);
    const diff = DIFFICULTIES[result.difficulty] || DIFFICULTIES.easy;
    if (win && result.reason === 'finish') {
      d.resultKicker.textContent = 'VICTORY · 率先冲线';
      d.resultTitle.textContent = '冠军冲线！';
      d.resultSubtitle.textContent = `你在「${result.trackNameZh}」率先冲过终点，十艇之中第一个把名字留在浪尖上。`;
    } else if (win && result.reason === 'timeout') {
      d.resultKicker.textContent = 'TIME UP · 限时领跑';
      d.resultTitle.textContent = '限时领跑！';
      d.resultSubtitle.textContent = `时间到！没有赛艇冲线，你以 ${r.progress}% 的最高进度排名第一。`;
    } else if (result.reason === 'timeout') {
      d.resultKicker.textContent = 'TIME UP · 时间到';
      d.resultTitle.textContent = `第 ${result.playerRank} 名`;
      d.resultSubtitle.textContent = `时间到！按当前进度排名，「${result.winnerNameZh}」领跑全场，你已赛 ${r.progress}%。`;
    } else {
      d.resultKicker.textContent = 'RACE OVER · 比赛结束';
      d.resultTitle.textContent = `第 ${result.playerRank} 名`;
      d.resultSubtitle.textContent = `「${result.winnerNameZh}」率先冲线，比赛随即结束，你最终位列第 ${result.playerRank} 名。`;
    }
    // 徽章
    const badges = [];
    if (r.isNewBest && win && result.reason === 'finish') badges.push(['新纪录 · 最快夺冠', '']);
    if (r.isFirstWin) badges.push(['首场胜利', '']);
    if (win) badges.push([result.reason === 'timeout' ? '限时领跑' : '冠军', '']);
    else if (result.playerRank <= 3) badges.push(['登上领奖台', 'rbadge--aqua']);
    if (!win) badges.push([`冠军 ${result.winnerNameZh}`, 'rbadge--soft']);
    badges.push([`${diff.labelZh}难度`, 'rbadge--soft']);
    d.resultBadges.innerHTML = badges.map(([txt, cls]) => `<span class="rbadge ${cls}">${escHtml(txt)}</span>`).join('');
    d.resultTimeLabel.textContent = result.reason === 'timeout' ? '比赛用时（时间到）' : (win ? '冲线用时' : '冠军冲线用时');
    d.resultTime.textContent = formatRaceTime(result.raceTime);
    d.resultTimeSub.textContent = `${result.trackNameZh} · ${diff.labelZh} · 时限 ${formatDurationLabel(result.durationSec)}`;
    // 统计磁贴
    const tiles = [
      ['最高速度', String(r.topSpeed), 'km/h'],
      ['平均速度', String(r.avgSpeed), 'km/h'],
      ['行驶里程', (r.distance / 1000).toFixed(2), 'km'],
      ['撞边 / 障碍', String((r.edgeHits || 0) + (r.obstacleHits || 0)), '次 · 各停 2 秒'],
      ['撞艇', String(r.boatHits || 0), '次 · 停 4 秒'],
      ['原地打转', String(r.spins || 0), '次'],
    ];
    d.resultStats.innerHTML = tiles.map(([label, val, unit]) => `<div class="stat-tile"><span>${label}</span><strong>${val}<small>${unit}</small></strong></div>`).join('');
    // 最终排名
    const rows = result.standings.map((s, i) => {
      let val;
      if (result.reason === 'finish' && i === 0) val = `冲线 ${formatRaceTime(result.raceTime)}`;
      else if (result.reason === 'timeout') val = `${s.progress}%`;
      else val = `+${s.gap} m`;
      const cls = [i === 0 ? 'is-winner' : '', s.isPlayer ? 'is-player' : ''].filter(Boolean).join(' ');
      return `<li class="${cls}" data-boat-id="${s.id}"><span class="pos">${s.rank}</span>${logoSvgMarkup(s.id, 'team-logo--row')}<span class="who">${s.isPlayer ? '你 · PLAYER' : escHtml(s.nameZh)}<em>${s.isPlayer ? 'YOU' : escHtml(s.tag)}</em></span><span class="val">${val}</span></li>`;
    }).join('');
    d.resultStandings.innerHTML = rows;
    d.resultOverlay.hidden = false;
    if (win) this.flash('win');
    setTimeout(() => {
      if (!d.resultOverlay.hidden && document.activeElement !== d.resultShareBtn) {
        try { d.resultRestartBtn.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
      }
    }, 60);
  }

  /* ----------------------------- 历史档案 ----------------------------- */

  openHistory() {
    if (this.activeModal) return;
    this.activeModal = 'history';
    this.resetClearConfirm();
    this.dom.historyOverlay.hidden = false;
    this.renderHistory();
    try { this.dom.historyClose.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
  }

  closeHistory() {
    this.resetClearConfirm();
    this.dom.historyOverlay.hidden = true;
    if (this.activeModal === 'history') this.activeModal = null;
  }

  resetClearConfirm() {
    clearTimeout(this.clearConfirmTimer);
    const btn = this.dom.historyClearBtn;
    btn.classList.remove('is-confirm');
    btn.textContent = '清空记录';
  }

  onClearClick() {
    const btn = this.dom.historyClearBtn;
    if (!this.game.records.length) { this.showNotice('没有可清空的记录'); return; }
    if (!btn.classList.contains('is-confirm')) {
      btn.classList.add('is-confirm');
      btn.textContent = '再次点击确认清空';
      clearTimeout(this.clearConfirmTimer);
      this.clearConfirmTimer = setTimeout(() => this.resetClearConfirm(), 3500);
      return;
    }
    this.resetClearConfirm();
    this.game.clearRecords();
    this.renderHistory();
    this.updateMenuRecord();
    this.showNotice('历史记录已清空');
  }

  renderHistory() {
    const d = this.dom, g = this.game;
    const stats = computeHistoryStats(g.records);
    const shareBtn = d.historyShareBtn, clearBtn = d.historyClearBtn;
    if (!stats.total) {
      d.historyBody.innerHTML = `<div class="history-empty">
        <div class="history-empty__mark" aria-hidden="true">0</div>
        <h3>尚无完赛记录</h3>
        <p>完成一场比赛后，这里会自动统计你的场次、胜率、最快夺冠用时、名次分布与近期战绩，并支持生成 1080×1440 的档案海报分享。</p>
      </div>`;
      shareBtn.disabled = true;
      clearBtn.disabled = true;
      return;
    }
    shareBtn.disabled = false;
    clearBtn.disabled = false;
    const maxCount = Math.max(1, ...stats.rankCounts.slice(1));
    const bars = [];
    for (let r = 1; r <= BOAT_COUNT; r++) {
      const c = stats.rankCounts[r] || 0;
      const pct = c > 0 ? Math.max(4, (c / maxCount) * 100) : 0;
      const cls = ['rank-bar', r === 1 ? 'rank-bar--first' : (r <= 3 ? 'rank-bar--podium' : '')].filter(Boolean).join(' ');
      bars.push(`<div class="${cls}" title="第 ${r} 名 · ${c} 次" data-rank="${r}" data-count="${c}" aria-label="第 ${r} 名 ${c} 次">
        <span class="rank-bar__val">${c > 0 ? c : ''}</span>
        <span class="rank-bar__fill${c === 0 ? ' is-zero' : ''}" style="height:${c > 0 ? pct.toFixed(1) + '%' : '3px'}"></span>
        <span class="rank-bar__label">P${r}</span>
      </div>`);
    }
    const forms = stats.recent.map((x) => {
      const cls = x.rank === 1 ? 'form-chip--win' : (x.rank <= 3 ? 'form-chip--podium' : '');
      const td = getTrackById(x.trackId);
      return `<span class="form-chip ${cls}" title="${escHtml(td ? td.nameZh : '')} · 第 ${x.rank} 名">P${x.rank}<small>${escHtml(td ? td.nameZh.slice(0, 2) : '—')}</small></span>`;
    }).join('');
    const diffLine = DIFFICULTY_ORDER.map((id) => {
      const item = stats.byDifficulty[id];
      return `<span>${DIFFICULTIES[id].labelZh}<b>${item.wins} 胜 / ${item.total} 场</b></span>`;
    }).join('');
    const rowsHtml = g.records.map((r) => {
      const diff = DIFFICULTIES[r.difficulty] || DIFFICULTIES.easy;
      const td = getTrackById(r.trackId);
      const resCls = r.rank === 1 ? 'is-win' : (r.rank <= 3 ? 'is-podium' : 'is-out');
      const resTxt = r.outcome === 'timeout' ? `时间到 · ${resultLabel(r)}` : resultLabel(r);
      const timeTxt = r.outcome === 'timeout' ? `${r.progress}%` : formatRaceTime(r.raceTime);
      return `<div class="hist-row" data-record-id="${escHtml(r.id)}">
        <span class="c-date">${formatShortDate(r.date)}</span>
        <span class="c-track"><strong>${escHtml(td ? td.nameZh : '未知赛道')}</strong></span>
        <span class="c-diff">${escHtml(diff.labelZh)}难度</span>
        <span class="c-result ${resCls}">${escHtml(resTxt)}</span>
        <span class="c-time">${timeTxt}</span>
        <span class="c-speed">${r.topSpeed} km/h</span>
        <span class="c-spins">${r.spins} 次</span>
        <button type="button" class="hist-share-btn" data-record-id="${escHtml(r.id)}" title="分享这条战绩" aria-label="分享 ${escHtml((td ? td.nameZh : '') + ' ' + resTxt)} 的战绩">${SHARE_ICON_SVG}</button>
      </div>`;
    }).join('');
    d.historyBody.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi"><span>总场次</span><strong>${stats.total}</strong><small>RACES</small></div>
        <div class="kpi kpi--gold"><span>冠军次数</span><strong>${stats.wins}</strong><small>WINS</small></div>
        <div class="kpi"><span>胜率</span><strong>${stats.winRate}%</strong><small>WIN RATE</small></div>
        <div class="kpi kpi--aqua kpi--time"><span>最快夺冠</span><strong>${stats.bestWinTime !== null ? formatRaceTime(stats.bestWinTime) : '— — : — —'}</strong><small>BEST WIN</small></div>
      </div>
      <div class="hist-row-2">
        <section class="hist-panel" aria-label="名次分布">
          <div class="hist-panel__head"><h3>名次分布</h3><span class="hist-panel__sub">各名次出现次数 · 共 ${stats.total} 场</span></div>
          <div class="rank-chart" role="img" aria-label="名次分布柱状图：${Array.from({ length: BOAT_COUNT }, (_, i) => `P${i + 1} ${stats.rankCounts[i + 1] || 0} 次`).join('，')}">${bars.join('')}</div>
          <div class="diff-summary">${diffLine}<span>累计里程<b>${(stats.totalDistance / 1000).toFixed(1)} km</b></span><span>极速<b>${stats.topSpeed} km/h</b></span></div>
        </section>
        <section class="hist-panel" aria-label="近期战绩">
          <div class="hist-panel__head"><h3>近期战绩</h3><span class="hist-panel__sub">最近 ${stats.recent.length} 场（新 → 旧）</span></div>
          <div class="form-strip">${forms || '<span class="form-empty">暂无</span>'}</div>
          <div class="diff-summary"><span>登台<b>${stats.podiums} 次</b></span><span>登台率<b>${stats.podiumRate}%</b></span><span>撞艇<b>${stats.boatHits} 次</b></span><span>撞边/障碍<b>${stats.edgeHits + stats.obstacleHits} 次</b></span></div>
        </section>
      </div>
      <div class="hist-table">
        <div class="hist-table__scroll">
          <div class="hist-row hist-row--head" aria-hidden="true"><span>日期</span><span>赛道</span><span>难度</span><span>结果</span><span>用时 / 进度</span><span>最高速度</span><span>打转</span><span></span></div>
          ${rowsHtml}
        </div>
      </div>`;
  }

  /* ----------------------------- 分享 ----------------------------- */

  openResultShare() {
    const g = this.game;
    if (!g.result) return;
    const result = g.result;
    let snapshot = result.snapshot;
    if (!snapshot) {
      try { snapshot = this.renderer.capture(960, 600); } catch (e) { snapshot = null; }
    }
    const stats = computeHistoryStats(g.records);
    this.openShare({
      mode: 'race', record: result.record, current: true, winnerName: result.winnerNameZh,
      stats, snapshot, theme: result.theme,
    });
  }

  openShare(payload) {
    if (this.activeModal === 'share') return;
    const d = this.dom;
    this.activeModal = 'share';
    const token = ++this.share.token;
    this.share.payload = payload;
    this.share.blob = null;
    this.share.ready = false;
    this.share.fileName = posterFileName(payload);
    this.share.text = buildShareText(payload);
    d.shareText.value = this.share.text;
    d.shareTitle.textContent = payload.mode === 'history' ? '分享我的档案' : '分享战绩';
    d.shareKicker.textContent = payload.mode === 'history' ? 'SHARE YOUR ARCHIVE' : 'SHARE THE RESULT';
    d.sharePosterTag.textContent = payload.mode === 'history' ? '1080 × 1440 档案海报' : '1080 × 1440 战报海报';
    d.shareSaveBtn.disabled = true;
    d.shareSystemBtn.hidden = typeof navigator.share !== 'function';
    d.shareCanvas.dataset.ready = '0';
    d.shareOverlay.hidden = false;
    // 占位画面
    const ctx = d.shareCanvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#042832'; ctx.fillRect(0, 0, POSTER_W, POSTER_H);
    ctx.fillStyle = '#accdd0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '500 42px "Smiley Sans", "Microsoft YaHei", sans-serif';
    ctx.fillText('正在生成分享海报…', POSTER_W / 2, POSTER_H / 2);
    (async () => {
      let img = null;
      if (payload.mode === 'race' && payload.snapshot) img = await loadShareImage(payload.snapshot);
      try {
        if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 450))]);
      } catch (e) { /* 忽略 */ }
      if (token !== this.share.token) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      renderShareCard(ctx, payload, img);
      const blob = await canvasToBlob(d.shareCanvas);
      if (token !== this.share.token) return;
      this.share.blob = blob;
      this.share.ready = true;
      d.shareCanvas.dataset.ready = '1';
      d.shareSaveBtn.disabled = false;
    })().catch((err) => {
      if (token !== this.share.token) return;
      // 兜底：去掉快照重新绘制
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        renderShareCard(ctx, payload, null);
        this.share.ready = true;
        d.shareCanvas.dataset.ready = '1';
        d.shareSaveBtn.disabled = false;
        canvasToBlob(d.shareCanvas).then((b) => { if (token === this.share.token) this.share.blob = b; });
      } catch (e2) {
        this.showNotice('海报生成失败，仍可复制文案分享', true);
      }
    });
    try { d.shareClose.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
  }

  closeShare() {
    const d = this.dom;
    this.share.token++;
    this.share.ready = false;
    this.share.blob = null;
    d.shareOverlay.hidden = true;
    d.shareCanvas.dataset.ready = '0';
    if (this.activeModal === 'share') this.activeModal = d.historyOverlay.hidden ? null : 'history';
    if (this.activeModal === 'history') {
      try { d.historyClose.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
  }

  closeAllModals() {
    this.share.token++;
    this.share.ready = false;
    this.share.blob = null;
    this.dom.shareOverlay.hidden = true;
    this.dom.shareCanvas.dataset.ready = '0';
    this.resetClearConfirm();
    this.dom.historyOverlay.hidden = true;
    this.activeModal = null;
  }

  downloadPoster() {
    if (!this.share.blob) { this.showNotice('海报还在生成中，请稍候', true); return false; }
    const name = this.share.fileName || posterFileName(this.share.payload);
    let url;
    try { url = URL.createObjectURL(this.share.blob); } catch (e) { this.showNotice('浏览器不支持保存海报', true); return false; }
    const a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.lastDownloadName = name;
    this.lastDownloadHref = url;
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* 忽略 */ } }, 20000);
    this.showNotice(`海报已保存：${name}`);
    return true;
  }

  async copyShareText() {
    const text = this.share.text || this.dom.shareText.value;
    let ok = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = false; }
    }
    if (!ok) {
      try {
        const ta = this.dom.shareText;
        ta.focus(); ta.select();
        if (ta.setSelectionRange) ta.setSelectionRange(0, text.length);
        ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      } catch (e) { ok = false; }
    }
    this.lastCopyOk = ok;
    this.showNotice(ok ? '战绩文案已复制到剪贴板' : '复制失败，请手动选择文案复制', !ok);
    return ok;
  }

  async systemShare() {
    if (typeof navigator.share !== 'function') return false;
    const payload = this.share.payload;
    const text = this.share.text || this.dom.shareText.value;
    const title = payload && payload.mode === 'history' ? '逐浪 · 我的赛事档案' : '逐浪 · 战绩分享';
    let file = null;
    if (this.share.blob && typeof File === 'function') {
      try { file = new File([this.share.blob], this.share.fileName, { type: 'image/png' }); } catch (e) { file = null; }
    }
    try {
      if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text, files: [file] });
      } else {
        await navigator.share({ title, text });
      }
      this.lastSystemShare = 'ok';
      this.showNotice('已调起系统分享');
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') { this.lastSystemShare = 'abort'; return false; }
      try {
        await navigator.share({ title, text });
        this.lastSystemShare = 'text';
        this.showNotice('已调起系统分享');
        return true;
      } catch (err2) {
        if (err2 && err2.name === 'AbortError') { this.lastSystemShare = 'abort'; return false; }
        this.lastSystemShare = 'fallback';
        await this.copyShareText();
        return false;
      }
    }
  }
}
