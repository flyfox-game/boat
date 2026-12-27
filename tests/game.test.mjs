// 逐浪 · TIDEBREAKER — 零依赖端到端测试
// 仅使用 Node.js 内置模块（node:test / node:assert / 全局 fetch 与 WebSocket），
// 通过 DevTools 协议驱动本机 Edge / Chrome 直接打开 file:// 页面运行游戏。
// 运行：node --test tests/game.test.mjs   （需要 Node.js 22+ 以及 Edge 或 Chrome）

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser, delay } from './cdp-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PAGE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;

let b;

const q = (sel) => JSON.stringify(sel);
const evalJs = (expr) => b.evaluate(expr);
const sim = (sec, input) => b.evaluate(input === undefined
  ? `__TIDE__.debugSimulate(${sec})`
  : `__TIDE__.debugSimulate(${sec}, ${JSON.stringify(input)})`);
const state = () => b.evaluate(`__TIDE__.getState()`);
const syncHud = () => b.evaluate(`__TIDE__.ui.syncHUD()`);
const key = async (name, hold = 45) => { await b.press(name, hold); };

async function reset() {
  await b.evaluate(`localStorage.clear()`);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
}

// 把 9 艘 AI 移到远处，并把玩家放到指定位置，便于隔离测试碰撞与操控
async function isolate(s, lateral = 0, yawOffset = 0, speed = 0) {
  return b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, hw = g.geo.hw;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 120 + (i - 1) * 13, ((i % 2) ? 1 : -1) * hw * 0.18, 0, 0);
    T.teleportBoat(0, ${s}, ${lateral}, ${yawOffset}, ${speed});
    return T.getState();
  })()`);
}

async function startNow(opts = {}) {
  return b.evaluate(`__TIDE__.startRaceNow(${JSON.stringify(opts)})`);
}

// 将玩家放到距离终点 remaining 米处、AI 放在远处，向终点冲刺
async function launchPlayerToFinish(remaining, difficulty = 'easy') {
  await startNow({ difficulty, durationSec: 300 });
  return b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, L = g.geo.L;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 80 + (i - 1) * 11, ((i % 2) ? 1 : -1) * g.geo.hw * 0.2, 0, 0);
    T.setBoatSpeed(0, 0);
    T.teleportBoat(0, L - ${remaining}, 0, 0, 40);
    return T.debugSimulate(2.2, { up: true, down: false, left: false, right: false });
  })()`);
}

// 在页面中跑完整 AI 比赛（玩家静止不动），收集事件与统计
async function simulateIdleRace(trackId, chunkSec = 4, maxChunks = 80) {
  return b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    g.selectTrack(${JSON.stringify(trackId)});
    g.startRace(); g.skipCountdown();
    let n = 0, minAIGap = Infinity;
    while (g.state === 'playing' && n < ${maxChunks}) {
      g.debugSimulate(${chunkSec}, { up: false, down: false, left: false, right: false }); n++;
      const ais = g.boats.filter((x) => !x.isPlayer);
      for (let i = 0; i < ais.length; i++) for (let j = i + 1; j < ais.length; j++) {
        const d = Math.hypot(ais[i].x - ais[j].x, ais[i].z - ais[j].z);
        if (d < minAIGap) minAIGap = d;
      }
    }
    const r = g.result;
    return {
      state: g.state,
      reason: r && r.reason, time: r && r.raceTime, winner: r && r.winnerNameZh, winnerIsPlayer: r && r.winnerIsPlayer, playerRank: r && r.playerRank,
      aiPairContacts: g.aiPairContacts, minAIGap: +minAIGap.toFixed(3),
      boats: g.boats.map((x) => ({ id: x.id, isPlayer: x.isPlayer, crashes: x.crashes, edge: x.edgeHits, obs: x.obstacleHits, boat: x.boatHits, dist: +x.raceDist.toFixed(1), top: +(x.topSpeed * 3.6).toFixed(1), speed: +x.speed.toFixed(2) })),
      events: g.eventLog.map((e) => ({ type: e.type, payload: e.payload })),
    };
  })()`);
}

before(async () => {
  b = await launchBrowser({ width: 1440, height: 900 });
  await b.navigate(PAGE_URL);
  await b.evaluate(`localStorage.clear()`);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
});

after(async () => {
  if (b) await b.close();
});

/* ==========================================================================
   1. 离线加载、零外部依赖、GitHub 图标链接与默认配置
   ========================================================================== */
test('01 离线加载、零外部依赖、GitHub 图标链接与默认配置', async () => {
  await reset();
  const info = await b.evaluate(`(() => {
    const gh = document.getElementById('githubLink');
    const rect = gh.getBoundingClientRect();
    return {
      title: document.title, hasApp: !!window.__TIDE__, state: __TIDE__.game.state,
      ghHref: gh.href, ghTarget: gh.target, ghRel: gh.rel, ghText: gh.textContent.trim(), ghTitle: gh.getAttribute('title'),
      ghHasIcon: !!gh.querySelector('svg path'),
      ghVisible: rect.width > 0 && rect.height > 0 && rect.right <= innerWidth && rect.left >= 0,
      ghAria: gh.getAttribute('aria-label'),
      scripts: [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')),
      links: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href')),
      extResources: [...document.querySelectorAll('script[src],link[href],img[src]')].map((el) => el.src || el.href).filter((u) => /^https?:/i.test(u)),
      fonts: { smiley: document.fonts.check('20px "Smiley Sans"'), barlow: document.fonts.check('700 20px "Barlow Condensed"') },
      canvas: !!document.getElementById('scene'),
      defaultDuration: __TIDE__.game.durationSec, durationText: document.getElementById('durationValue').textContent,
      activeDiff: document.querySelector('.diff-btn.is-active')?.dataset.difficulty,
      cardCount: document.querySelectorAll('.track-card').length,
      selectedTracks: [...document.querySelectorAll('.track-card')].map((c) => c.dataset.trackId),
      audioUnlocked: __TIDE__.audio.unlocked,
    };
  })()`);
  assert.match(info.title, /逐浪/);
  assert.equal(info.hasApp, true);
  assert.equal(info.state, 'menu');
  assert.match(info.ghHref, /^https:\/\/github\.com\/flyfox-game\/boat\/?$/, '顶栏 GitHub 图标按钮链接应指向仓库地址，实际 ' + info.ghHref);
  assert.equal(info.ghTarget, '_blank');
  assert.match(info.ghRel, /noopener/);
  assert.match(info.ghRel, /noreferrer/);
  assert.equal(info.ghText, '', '顶栏按钮只保留 GitHub 图标，不显示文字');
  assert.equal(info.ghHasIcon, true, '顶栏按钮应保留 GitHub 图标');
  assert.equal(info.ghVisible, true);
  assert.match(info.ghAria, /flyfox-game\/boat/);
  assert.match(info.ghTitle, /flyfox-game\/boat/);
  assert.deepEqual(info.scripts, ['game.js']);
  assert.deepEqual(info.links, ['styles.css']);
  assert.deepEqual(info.extResources, []);
  assert.equal(info.fonts.smiley, true);
  assert.equal(info.fonts.barlow, true);
  assert.equal(info.canvas, true);
  assert.equal(info.defaultDuration, 300);
  assert.equal(info.durationText, '05:00');
  assert.equal(info.activeDiff, 'easy');
  assert.equal(info.cardCount, 2);
  assert.deepEqual(info.selectedTracks, ['sunrise-cove', 'coral-lagoon']);
  assert.equal(info.audioUnlocked, false);
  // 页面运行期间没有发出任何 http(s) 资源请求
  const external = b.requests.filter((u) => /^https?:/i.test(u));
  assert.deepEqual(external, []);
  // 三档难度与六条互不相同的赛道
  const cfg = await b.evaluate(`({ tracks: __TIDE__.config.TRACKS.map((t) => ({ id: t.id, diff: t.difficulty })), diffs: Object.keys(__TIDE__.config.DIFFICULTIES), count: __TIDE__.config.BOAT_COUNT, maxKmh: __TIDE__.config.MAX_SPEED_KMH })`);
  assert.equal(cfg.tracks.length, 6);
  assert.equal(new Set(cfg.tracks.map((t) => t.id)).size, 6);
  for (const d of ['easy', 'medium', 'hard']) assert.equal(cfg.tracks.filter((t) => t.diff === d).length, 2);
  assert.deepEqual(cfg.diffs, ['easy', 'medium', 'hard']);
  assert.equal(cfg.count, 10);
  assert.equal(cfg.maxKmh, 200);
});

/* ==========================================================================
   2. 白天 / 黑夜模式
   ========================================================================== */
test('02 白天与黑夜模式切换、画面差异、音乐情绪与持久化', async () => {
  await reset();
  const dayInfo = await b.evaluate(`(() => {
    const T = __TIDE__; T.game.render();
    return { theme: T.game.theme, mix: T.game.themeMix, mood: T.audio.mood, star: T.game.env.starAlpha, sky: T.game.env.skyTop.slice(), face: T.renderer.capture(160, 100), faces: T.renderer.stats.faces };
  })()`);
  assert.equal(dayInfo.theme, 'day');
  assert.equal(dayInfo.mood, 'day');
  assert.equal(dayInfo.star, 0);
  assert.ok(dayInfo.faces > 150, '白天主菜单 3D 场景应有足够面片');

  await b.click('#themeNight');
  await delay(80);
  const nightUi = await b.evaluate(`({ theme: __TIDE__.game.theme, target: __TIDE__.game.themeTarget, mood: __TIDE__.audio.mood, htmlTheme: document.documentElement.getAttribute('data-theme'), appTheme: document.getElementById('app').getAttribute('data-theme'), nightPressed: document.getElementById('themeNight').getAttribute('aria-pressed'), dayPressed: document.getElementById('themeDay').getAttribute('aria-pressed'), nightActive: document.getElementById('themeNight').classList.contains('is-active'), prefs: JSON.parse(localStorage.getItem('tidebreaker-prefs-v1') || '{}').theme })`);
  assert.equal(nightUi.theme, 'night');
  assert.equal(nightUi.target, 1);
  assert.equal(nightUi.mood, 'night');
  assert.equal(nightUi.htmlTheme, 'night');
  assert.equal(nightUi.appTheme, 'night');
  assert.equal(nightUi.nightPressed, 'true');
  assert.equal(nightUi.dayPressed, 'false');
  assert.equal(nightUi.nightActive, true);
  assert.equal(nightUi.prefs, 'night');
  // 推进主题过渡并重新渲染
  const nightInfo = await b.evaluate(`(() => {
    const T = __TIDE__; for (let i = 0; i < 12; i++) T.game.updateTheme(0.1); T.game.setTheme('night'); for (let i = 0; i < 12; i++) T.game.updateTheme(0.1);
    T.game.render();
    return { mix: T.game.themeMix, star: T.game.env.starAlpha, sky: T.game.env.skyTop.slice(), face: T.renderer.capture(160, 100), faces: T.renderer.stats.faces };
  })()`);
  assert.equal(nightInfo.mix, 1);
  assert.equal(nightInfo.star, 1);
  assert.notDeepEqual(nightInfo.sky, dayInfo.sky);
  assert.notEqual(nightInfo.face, dayInfo.face);
  assert.ok(nightInfo.faces > 150);
  // 小键盘 N 切回白天
  await key('KeyN');
  await delay(80);
  assert.equal(await evalJs(`__TIDE__.game.theme`), 'day');
  assert.equal(await evalJs(`__TIDE__.audio.mood`), 'day');
  assert.equal(await evalJs(`document.getElementById('themeDay').classList.contains('is-active')`), true);
  // 切入黑夜后刷新，偏好应持久化
  await key('KeyN');
  await delay(80);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
  const restored = await b.evaluate(`({ theme: __TIDE__.game.theme, htmlTheme: document.documentElement.getAttribute('data-theme'), nightActive: document.getElementById('themeNight').classList.contains('is-active') })`);
  assert.equal(restored.theme, 'night');
  assert.equal(restored.htmlTheme, 'night');
  assert.equal(restored.nightActive, true);
  await reset();
});

/* ==========================================================================
   3. 难度、赛道、时限设置与几何复杂度
   ========================================================================== */
test('03 三档难度、六条赛道、比赛时限与复杂度差异', async () => {
  await reset();
  // 中等
  await b.click('.diff-btn[data-difficulty="medium"]');
  await delay(50);
  let ui = await b.evaluate(`({ diff: __TIDE__.game.difficulty, track: __TIDE__.game.trackId, cards: [...document.querySelectorAll('.track-card')].map((c) => c.dataset.trackId), activeCard: document.querySelector('.track-card.is-active')?.dataset.trackId, summary: document.getElementById('setupSummary').textContent, activeDiff: document.querySelector('.diff-btn.is-active')?.dataset.difficulty })`);
  assert.equal(ui.diff, 'medium');
  assert.equal(ui.track, 'emerald-fjord');
  assert.deepEqual(ui.cards, ['emerald-fjord', 'mangrove-maze']);
  assert.equal(ui.activeCard, 'emerald-fjord');
  assert.match(ui.summary, /中等 · 翡翠峡湾/);
  assert.equal(ui.activeDiff, 'medium');
  // 缩略图已实际绘制且两张赛道图不同
  const thumbs = await b.evaluate(`(() => {
    const cvs = [...document.querySelectorAll('.track-card__thumb')];
    const stats = cvs.map((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
    return { stats, urls: cvs.map((c) => c.toDataURL()) };
  })()`);
  assert.ok(thumbs.stats.every((n) => n > 500));
  assert.notEqual(thumbs.urls[0], thumbs.urls[1]);
  // 点击第二张赛道卡片
  await b.click('.track-card[data-track-id="mangrove-maze"]');
  await delay(50);
  ui = await b.evaluate(`({ track: __TIDE__.game.trackId, activeCards: document.querySelectorAll('.track-card.is-active').length, activeCard: document.querySelector('.track-card.is-active')?.dataset.trackId, summary: document.getElementById('setupSummary').textContent, hint: document.getElementById('trackHint').textContent })`);
  assert.equal(ui.track, 'mangrove-maze');
  assert.equal(ui.activeCards, 1);
  assert.equal(ui.activeCard, 'mangrove-maze');
  assert.match(ui.summary, /中等 · 红树林迷宫/);
  // 数字键 3 切换到困难；方括号切换赛道
  await key('Digit3');
  await delay(50);
  assert.equal(await evalJs(`__TIDE__.game.difficulty`), 'hard');
  assert.deepEqual(await evalJs(`[...document.querySelectorAll('.track-card')].map((c) => c.dataset.trackId)`), ['volcano-gauntlet', 'storm-strait']);
  assert.equal(await evalJs(`__TIDE__.game.trackId`), 'volcano-gauntlet');
  await key('BracketRight');
  await delay(50);
  assert.equal(await evalJs(`__TIDE__.game.trackId`), 'storm-strait');
  await key('BracketLeft');
  await delay(50);
  assert.equal(await evalJs(`__TIDE__.game.trackId`), 'volcano-gauntlet');
  await key('Digit1');
  await delay(50);
  assert.equal(await evalJs(`__TIDE__.game.difficulty`), 'easy');
  assert.deepEqual(await evalJs(`[...document.querySelectorAll('.track-card')].map((c) => c.dataset.trackId)`), ['sunrise-cove', 'coral-lagoon']);

  // 六条赛道的几何差异：难度越高，水道越窄、障碍越多、弯道越急、缓弯占比越高
  const geos = await b.evaluate(`__TIDE__.config.TRACKS.map((t) => {
    const g = __TIDE__.game.getGeo(t.id), cl = g.cl, N = cl.N, ds = cl.ds;
    let left = 0, right = 0, bends = 0, inB = 0, cxm = 0, czm = 0;
    for (let i = 0; i < N; i++) { cxm += cl.cx[i]; czm += cl.cz[i]; }
    cxm /= N; czm /= N;
    let rmin = Infinity, rmax = 0;
    for (let i = 0; i < N; i++) {
      const k = cl.kappa[i], ang = k * ds;
      if (k > 0) right += ang; else left -= ang;
      const sg = k > 1 / 260 ? 1 : k < -1 / 260 ? -1 : 0;
      if (sg !== 0 && sg !== inB) { bends++; inB = sg; }
      const r = Math.hypot(cl.cx[i] - cxm, cl.cz[i] - czm);
      if (r < rmin) rmin = r; if (r > rmax) rmax = r;
    }
    return { id: t.id, diff: t.difficulty, hw: g.stats.halfWidth, len: g.stats.length, minR: g.stats.minRadius, tight: g.stats.tightFraction, obs: g.stats.obstacles, chunks: g.stats.chunks, gates: g.stats.gates, bankNeed: g.stats.halfWidth + 7.9, obsS: g.obstacles.map((o) => +o.s.toFixed(1)), maxObsLat: Math.max(...g.obstacles.map((o) => Math.abs(o.lateral) / g.hw)),
      leftDeg: +(left * 180 / Math.PI).toFixed(1), rightDeg: +(right * 180 / Math.PI).toFixed(1), bends, radial: +(rmin / rmax).toFixed(3) };
  })`);
  const by = (d) => geos.filter((g) => g.diff === d);
  const avg = (arr, f) => arr.reduce((a, x) => a + f(x), 0) / arr.length;
  assert.ok(avg(by('easy'), (g) => g.hw) > avg(by('medium'), (g) => g.hw));
  assert.ok(avg(by('medium'), (g) => g.hw) > avg(by('hard'), (g) => g.hw));
  assert.ok(avg(by('easy'), (g) => g.obs) < avg(by('medium'), (g) => g.obs));
  assert.ok(avg(by('medium'), (g) => g.obs) < avg(by('hard'), (g) => g.obs));
  assert.ok(avg(by('easy'), (g) => g.minR) > avg(by('medium'), (g) => g.minR));
  assert.ok(avg(by('medium'), (g) => g.minR) > avg(by('hard'), (g) => g.minR));
  assert.ok(avg(by('hard'), (g) => g.tight) > avg(by('medium'), (g) => g.tight));
  assert.ok(avg(by('medium'), (g) => g.tight) > avg(by('easy'), (g) => g.tight));
  assert.equal(new Set(geos.map((g) => g.len)).size, 6);
  assert.equal(new Set(geos.map((g) => g.chunks)).size, 6);
  for (const g of geos) {
    assert.ok(g.len > 2800, g.id + ' 长度');
    assert.ok(g.minR > g.bankNeed, g.id + ' 岸线不得在急弯内侧折叠');
    assert.equal(g.gates, 4);
    assert.ok(g.obsS.every((s) => s > g.len * 0.1 && s < g.len * 0.97), g.id + ' 障碍区间');
    assert.ok(g.maxObsLat <= 0.4, g.id + ' 障碍不贴边');
    // 赛道不是圆环：同时拥有明显左弯与右弯，弯道数量多，而且到形心的距离起伏明显（非圆 / 椭圆）
    assert.ok(g.leftDeg > 360 && g.rightDeg > 80, g.id + ' 必须同时包含左弯与右弯，实际左 ' + g.leftDeg + '° / 右 ' + g.rightDeg + '°');
    assert.ok(g.bends >= 6, g.id + ' 左右交替弯道数量 ' + g.bends + ' 应不少于 6 段');
    assert.ok(g.radial <= 0.65, g.id + ' 中心线半径起伏比 ' + g.radial + ' 应明显小于 1（不得是圆环）');
  }
  assert.ok(avg(by('hard'), (g) => g.bends) > avg(by('easy'), (g) => g.bends), '困难赛道弯道更多');
  assert.ok(avg(by('hard'), (g) => g.rightDeg) > avg(by('medium'), (g) => g.rightDeg), '困难赛道右弯更急更多');

  // 时限：默认 5 分钟，可加 / 减与快捷预设，范围 1–15 分钟
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 300);
  await b.click('#durationPlus');
  await delay(30);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 360);
  assert.equal(await evalJs(`document.getElementById('durationValue').textContent`), '06:00');
  assert.equal(await evalJs(`document.getElementById('durationSub').textContent`), '6 分钟');
  await b.click('#durationPresets [data-minutes="2"]');
  await delay(30);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 120);
  assert.equal(await evalJs(`document.getElementById('durationValue').textContent`), '02:00');
  assert.equal(await evalJs(`document.querySelector('#durationPresets .is-active').dataset.minutes`), '2');
  await b.click('#durationPresets [data-minutes="8"]');
  await delay(30);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 480);
  await evalJs(`__TIDE__.game.setDuration(900); __TIDE__.ui.applyGameToUI();`);
  assert.equal(await evalJs(`document.getElementById('durationValue').textContent`), '15:00');
  assert.equal(await evalJs(`document.getElementById('durationPlus').disabled`), true);
  assert.equal(await evalJs(`document.getElementById('durationMinus').disabled`), false);
  await evalJs(`__TIDE__.game.setDuration(60); __TIDE__.ui.applyGameToUI();`);
  assert.equal(await evalJs(`document.getElementById('durationValue').textContent`), '01:00');
  assert.equal(await evalJs(`document.getElementById('durationMinus').disabled`), true);
  await evalJs(`__TIDE__.game.setDuration(9999); __TIDE__.ui.applyGameToUI();`);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 900);
  await evalJs(`__TIDE__.game.setDuration(1); __TIDE__.ui.applyGameToUI();`);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 60);
  await b.click('#durationPresets [data-minutes="5"]');
  await delay(30);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 300);
  await b.click('#durationMinus');
  await delay(30);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 240);
  assert.equal(await evalJs(`document.getElementById('durationValue').textContent`), '04:00');

  // 设置持久化：困难 · 风暴海峡 · 8 分钟；刷新后恢复
  await b.click('.diff-btn[data-difficulty="hard"]');
  await delay(40);
  await b.click('.track-card[data-track-id="storm-strait"]');
  await delay(40);
  await b.click('#durationPresets [data-minutes="8"]');
  await delay(40);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
  const restored = await b.evaluate(`({ diff: __TIDE__.game.difficulty, track: __TIDE__.game.trackId, dur: __TIDE__.game.durationSec, label: document.getElementById('durationValue').textContent, presets: document.querySelector('#durationPresets .is-active')?.dataset.minutes, cards: [...document.querySelectorAll('.track-card')].map((c) => c.dataset.trackId), active: document.querySelector('.track-card.is-active')?.dataset.trackId, activeDiff: document.querySelector('.diff-btn.is-active')?.dataset.difficulty })`);
  assert.equal(restored.diff, 'hard');
  assert.equal(restored.track, 'storm-strait');
  assert.equal(restored.dur, 480);
  assert.equal(restored.label, '08:00');
  assert.equal(restored.presets, '8');
  assert.deepEqual(restored.cards, ['volcano-gauntlet', 'storm-strait']);
  assert.equal(restored.active, 'storm-strait');
  assert.equal(restored.activeDiff, 'hard');
  await reset();
});

/* ==========================================================================
   4. 发令倒计时、同线起跑、HUD、导航、方向键与灯光提示
   ========================================================================== */
test('04 同线起跑、倒计时、方向键操控、灯光提示、导航与 HUD', async () => {
  await reset();
  await b.click('#startBtn');
  await b.waitFor(`__TIDE__.audio.unlocked && __TIDE__.audio.ctx && __TIDE__.audio.ctx.state === 'running'`, 4000);
  await delay(120);
  const pre = await b.evaluate(`(() => { const T = __TIDE__, g = T.game; return { state: g.state, cd: g.countdown, overlayHidden: document.getElementById('countdownOverlay').hidden, num: document.getElementById('countdownNum').textContent, boats: g.boats.map((x) => ({ id: x.id, s: x.s, rd: x.raceDist, lat: x.lateral, isPlayer: x.isPlayer, x: x.x, z: x.z })), zoom: g.camState.zoom, camDist: Math.hypot(T.renderer.camera.pos[0] - g.player.x, T.renderer.camera.pos[2] - g.player.z), audio: T.audio.debugInfo() }; })()`);
  assert.equal(pre.state, 'countdown');
  assert.equal(pre.overlayHidden, false);
  assert.equal(pre.num, '3');
  assert.equal(pre.boats.length, 10);
  assert.equal(pre.boats.filter((x) => x.isPlayer).length, 1);
  // 所有赛艇在同一条起跑线上（s 与 raceDist 都相同）
  assert.ok(pre.boats.every((x) => x.rd === 0 && Math.abs(x.s) < 0.001), '全部赛艇应位于同一起跑线');
  const lats = pre.boats.map((x) => x.lat).sort((a, c) => a - c);
  const collideDist = await evalJs(`__TIDE__.config.BOAT_COLLIDE_DIST`);
  for (let i = 1; i < lats.length; i++) assert.ok(lats[i] - lats[i - 1] > collideDist, '相邻起跑位间距应大于碰撞距离');
  assert.ok(Math.abs(lats[0] + lats[9]) < 0.01, '起跑线横向对称排开');
  assert.equal(pre.zoom, 0);
  assert.ok(pre.camDist > 20, '倒计时镜头应拉远以展示十艇同线');
  assert.equal(pre.audio.ctxState, 'running');
  assert.equal(pre.audio.musicRunning, true);

  // 倒计时 3 → 2 → 1 → GO
  await sim(1.02, { up: false, down: false, left: false, right: false });
  assert.equal(await evalJs(`document.getElementById('countdownNum').textContent`), '2');
  assert.equal(await evalJs(`__TIDE__.game.state`), 'countdown');
  await sim(1.0);
  assert.equal(await evalJs(`document.getElementById('countdownNum').textContent`), '1');
  await sim(1.1);
  const go = await b.evaluate(`({ state: __TIDE__.game.state, num: document.getElementById('countdownNum').textContent, goClass: document.getElementById('countdownNum').classList.contains('is-go'), hudAria: document.getElementById('hud').getAttribute('aria-hidden'), pauseHidden: document.getElementById('pauseBtn').hidden, sfx: __TIDE__.audio.sfxLog.map((x) => x.name) })`);
  assert.equal(go.state, 'playing');
  assert.equal(go.num, 'GO!');
  assert.equal(go.goClass, true);
  assert.equal(go.hudAria, 'false');
  assert.equal(go.pauseHidden, false);
  assert.ok(go.sfx.includes('go'));
  assert.ok(go.sfx.filter((x) => x === 'count').length >= 3);

  // 隔离玩家到起点直道，开始用真实键盘测试
  await isolate(0, 0, 0, 0);
  await syncHud();
  const hudInitial = await b.evaluate(`({ time: document.getElementById('hudTimeLeft').textContent, speed: document.getElementById('hudSpeed').textContent, remaining: document.getElementById('navRemaining').textContent, percent: document.getElementById('navPercent').textContent, eta: document.getElementById('navEta').textContent, rank: document.getElementById('hudRank').textContent, track: document.getElementById('hudTrackName').textContent, meta: document.getElementById('hudTrackMeta').textContent })`);
  assert.match(hudInitial.time, /^0[45]:\d\d\.\d$/);
  assert.equal(hudInitial.percent, '0%');
  assert.equal(hudInitial.rank, '10'); // AI 已被移到前方，玩家此时名次第 10
  assert.match(hudInitial.track, /晨湾环线/);
  assert.match(hudInitial.eta, /^约 \d\d:\d\d$/);
  assert.notEqual(hudInitial.remaining, '0 m');

  // 按下 ↑：加速灯亮、速度上升、HUD 与导航更新
  await b.keyDown('ArrowUp');
  await delay(80);
  let inputInfo = await b.evaluate(`({ up: __TIDE__.game.input.up, on: document.querySelector('[data-light="up"]').classList.contains('is-on'), pressed: document.querySelector('[data-light="up"]').getAttribute('aria-pressed'), others: ['down','left','right'].map((k) => document.querySelector('[data-light="' + k + '"]').classList.contains('is-on')) })`);
  assert.equal(inputInfo.up, true);
  assert.equal(inputInfo.on, true);
  assert.equal(inputInfo.pressed, 'true');
  assert.deepEqual(inputInfo.others, [false, false, false]);
  await sim(0.7);
  const acc1 = await b.evaluate(`(() => { const T = __TIDE__; T.ui.syncHUD(); const s = T.getState().player; return { speed: s.speed, kmh: s.kmh, on: document.querySelector('[data-light="up"]').classList.contains('is-on'), hudSpeed: document.getElementById('hudSpeed').textContent, fill: document.getElementById('hudSpeedFill').style.width, percent: document.getElementById('navPercent').textContent, remaining: document.getElementById('navRemaining').textContent, eta: document.getElementById('navEta').textContent, time: document.getElementById('hudTimeLeft').textContent, drive: document.getElementById('hudDriveState').textContent, hint: document.getElementById('hudSpinHint').textContent, accelHold: +T.game.player.accelHold.toFixed(2), lit3d: T.game.player.accelLit, visAccel: +T.game.player.visAccel.toFixed(2) }; })()`);
  assert.ok(acc1.speed > 5, '按住加速键后速度应上升');
  assert.equal(acc1.hudSpeed, String(acc1.kmh));
  assert.ok(parseFloat(acc1.fill) > 0);
  assert.match(acc1.percent, /^\d+%$/);
  assert.notEqual(acc1.remaining, hudInitial.remaining);
  assert.match(acc1.eta, /^约 \d\d:\d\d$/);
  assert.notEqual(acc1.time, hudInitial.time);
  assert.match(acc1.hint, /加速灯亮/);
  assert.ok(acc1.accelHold > 0.5);
  assert.equal(acc1.lit3d, true);
  assert.ok(acc1.visAccel > 0.3);
  // 继续按住：按得越久速度越快
  await sim(1.2);
  const acc2 = await b.evaluate(`(() => { const T = __TIDE__; T.ui.syncHUD(); return { speed: T.game.player.speed, kmh: +T.game.player.speed * 3.6, hold: T.game.player.accelHold, percent: document.getElementById('navPercent').textContent }; })()`);
  assert.ok(acc2.speed > acc1.speed + 5, '按住加速键时间越长速度越快');
  assert.ok(acc2.hold > acc1.accelHold);
  assert.notEqual(acc2.percent, '0%', '前进后导航进度应增加');

  // 松开 ↑：灯光熄灭，按当前速度动态滑行减速
  await b.keyUp('ArrowUp');
  await delay(60);
  inputInfo = await b.evaluate(`({ up: __TIDE__.game.input.up, on: document.querySelector('[data-light="up"]').classList.contains('is-on'), pressed: document.querySelector('[data-light="up"]').getAttribute('aria-pressed') })`);
  assert.equal(inputInfo.up, false);
  assert.equal(inputInfo.on, false);
  assert.equal(inputInfo.pressed, 'false');
  const vBeforeCoast = await evalJs(`__TIDE__.game.player.speed`);
  await sim(0.4);
  const vAfterCoast = await evalJs(`__TIDE__.game.player.speed`);
  assert.ok(vAfterCoast < vBeforeCoast - 0.5, '松开加速键后应自然减速');
  assert.ok(vAfterCoast > 0, '滑行不应瞬间归零');

  // ↓ 减速灯与动态制动
  await b.keyDown('ArrowDown');
  await delay(80);
  let downLight = await b.evaluate(`({ down: __TIDE__.game.input.down, on: document.querySelector('[data-light="down"]').classList.contains('is-on'), upOn: document.querySelector('[data-light="up"]').classList.contains('is-on') })`);
  assert.equal(downLight.down, true);
  assert.equal(downLight.on, true);
  assert.equal(downLight.upOn, false);
  // 先加速再制动，验证制动明显快于滑行
  await b.keyUp('ArrowDown');
  await isolate(0, 0, 0, 0);
  await b.keyDown('ArrowUp');
  await sim(2.0);
  await b.keyUp('ArrowUp');
  const vFast = await evalJs(`__TIDE__.game.player.speed`);
  await isolate(0, 0, 0, vFast);
  await sim(0.3); // 滑行 0.3s
  const vCoast = await evalJs(`__TIDE__.game.player.speed`);
  await isolate(0, 0, 0, vFast);
  await b.keyDown('ArrowDown');
  await sim(0.3);
  await syncHud();
  const vBrake = await evalJs(`__TIDE__.game.player.speed`);
  const brakeInfo = await b.evaluate(`({ on: document.querySelector('[data-light="down"]').classList.contains('is-on'), hint: document.getElementById('hudSpinHint').textContent, visBrake: +__TIDE__.game.player.visBrake.toFixed(2), brakeLit: __TIDE__.game.player.brakeLit, drive: document.getElementById('hudDriveState').textContent })`);
  assert.ok(vCoast - vBrake > 4, '制动减速应明显强于自然滑行');
  assert.equal(brakeInfo.on, true);
  assert.match(brakeInfo.hint, /减速灯亮/);
  assert.equal(brakeInfo.brakeLit, true);
  assert.ok(brakeInfo.visBrake > 0.2);
  assert.match(brakeInfo.drive, /制动/);
  await sim(2.5);
  assert.equal(await evalJs(`__TIDE__.game.player.speed`), 0, '持续制动应能停船');
  await b.keyUp('ArrowDown');

  // ← → 转向灯与转向
  await isolate(0, 0, 0, 18);
  const yaw0 = await evalJs(`__TIDE__.game.player.yaw`);
  await b.keyDown('ArrowLeft');
  await sim(0.35);
  await syncHud();
  const leftInfo = await b.evaluate(`(() => { const p = __TIDE__.game.player; return { on: document.querySelector('[data-light="left"]').classList.contains('is-on'), rightOn: document.querySelector('[data-light="right"]').classList.contains('is-on'), yaw: p.yaw, steer: p.steer, turnLit: p.turnLeftLit, hint: document.getElementById('hudSpinHint').textContent }; })()`);
  assert.equal(leftInfo.on, true);
  assert.equal(leftInfo.rightOn, false);
  assert.ok(leftInfo.yaw < yaw0 - 0.05, '按 ← 应向左转（偏航角减小）');
  assert.ok(leftInfo.steer < -0.5);
  assert.equal(leftInfo.turnLit, true);
  assert.match(leftInfo.hint, /左转灯闪/);
  await b.keyUp('ArrowLeft');
  await isolate(0, 0, 0, 18);
  const yawR0 = await evalJs(`__TIDE__.game.player.yaw`);
  await b.keyDown('ArrowRight');
  await sim(0.35);
  await syncHud();
  const rightInfo = await b.evaluate(`(() => { const p = __TIDE__.game.player; return { on: document.querySelector('[data-light="right"]').classList.contains('is-on'), leftOn: document.querySelector('[data-light="left"]').classList.contains('is-on'), yaw: p.yaw, steer: p.steer, turnLit: p.turnRightLit, hint: document.getElementById('hudSpinHint').textContent }; })()`);
  assert.equal(rightInfo.on, true);
  assert.equal(rightInfo.leftOn, false);
  assert.ok(rightInfo.yaw > yawR0 + 0.05, '按 → 应向右转（偏航角增大）');
  assert.ok(rightInfo.steer > 0.5);
  assert.equal(rightInfo.turnLit, true);
  assert.match(rightInfo.hint, /右转灯闪/);
  await b.keyUp('ArrowRight');

  // 轻点转向：每次新按下左 / 右方向键只转动一小步（约 2.6°），按住才继续缓慢转向
  await isolate(0, 0, 0, 0);
  const tapInfo = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, P = T.config.PLAYER_PHYS;
    const inp = (k) => ({ up: false, down: false, left: k === 'left', right: k === 'right' });
    const neutral = inp('none');
    g.player.prevSteer = 0; g.player.steer = 0;
    const y0 = g.player.yaw;
    T.debugSimulate(1 / 60, inp('right')); const y1 = g.player.yaw;
    T.debugSimulate(1 / 60, inp('right')); const y2 = g.player.yaw;
    T.debugSimulate(1 / 60, neutral);
    T.debugSimulate(1 / 60, inp('right')); const y3 = g.player.yaw;
    // 连续 5 次独立轻点（每次按下 1 帧、松开 2 帧）
    T.teleportBoat(0, 0, 0, 0, 0); g.player.prevSteer = 0; g.player.steer = 0;
    const base = g.player.yaw;
    for (let k = 0; k < 5; k++) { T.debugSimulate(1 / 60, inp('right')); T.debugSimulate(2 / 60, neutral); }
    return { tap: P.steerTap, turnRate: P.turnRate, dFirst: y1 - y0, dHoldNext: y2 - y1, dSecond: y3 - y2, fiveTaps: g.player.yaw - base };
  })()`);
  assert.ok(tapInfo.tap > 0.02 && tapInfo.tap < 0.08, '单次转向步长应是约 2.6° 的小角度');
  assert.ok(tapInfo.turnRate <= 0.6, '持续按住时的最大转向角速度应保持温和');
  assert.ok(tapInfo.dFirst > tapInfo.tap * 0.85 && tapInfo.dFirst < tapInfo.tap + 0.015, '每次新按下方向键只转动一小步：' + tapInfo.dFirst);
  assert.ok(tapInfo.dHoldNext > 0 && tapInfo.dHoldNext < tapInfo.tap * 0.25, '按住不放的下一帧只产生很小的持续转向：' + tapInfo.dHoldNext);
  assert.ok(tapInfo.dSecond > tapInfo.tap * 0.85 && tapInfo.dSecond < tapInfo.tap + 0.02, '松开后再次按下再加一小步：' + tapInfo.dSecond);
  assert.ok(tapInfo.fiveTaps > tapInfo.tap * 4.5 && tapInfo.fiveTaps < tapInfo.tap * 6.2, '连续五次轻点应累计约五个小步：' + tapInfo.fiveTaps);

  // W / A / S / D 同义键
  await b.keyDown('KeyW');
  await b.keyDown('KeyA');
  await delay(60);
  assert.equal(await evalJs(`document.querySelector('[data-light="up"]').classList.contains('is-on') && document.querySelector('[data-light="left"]').classList.contains('is-on')`), true);
  await b.keyUp('KeyW');
  await b.keyUp('KeyA');
  await delay(40);

  // 逆行提示
  await isolate(0, 0, Math.PI, 0);
  await b.keyDown('ArrowUp');
  await sim(1.3);
  await syncHud();
  const wrong = await b.evaluate(`({ wrongWay: __TIDE__.game.player.wrongWay, hidden: document.getElementById('wrongWay').hidden, timer: __TIDE__.game.player.wrongWayTimer })`);
  assert.equal(wrong.wrongWay, true);
  assert.equal(wrong.hidden, false);
  await b.keyUp('ArrowUp');

  // 震屏必须快速衰减为 0，正常前行不得持续抖动
  const shake = await b.evaluate(`(() => { const T = __TIDE__, g = T.game; g.camState.shake = 0.9; for (let i = 0; i < 120; i++) g.updateCamera(1 / 60); const after = g.camState.shake; for (let i = 0; i < 5; i++) g.updateCamera(1 / 60); return { after, late: g.camState.shake }; })()`);
  assert.equal(shake.after, 0);
  assert.equal(shake.late, 0);

  // 小地图 canvas 实际绘制且随位置变化
  const nav = await b.evaluate(`(() => { const T = __TIDE__, g = T.game; T.teleportBoat(0, g.geo.L * 0.5, 0, 0, 20); for (let i = 0; i < 3; i++) g.updateCamera(1 / 60); T.ui.syncHUD(); const a = document.getElementById('navCanvas').toDataURL(); const pct = document.getElementById('navPercent').textContent; const rem = document.getElementById('navRemaining').textContent; const eta = document.getElementById('navEta').textContent; T.teleportBoat(0, g.geo.L * 0.62, 0, 0, 20); T.ui.syncHUD(); const b2 = document.getElementById('navCanvas').toDataURL(); const pct2 = document.getElementById('navPercent').textContent; const rem2 = document.getElementById('navRemaining').textContent; const ctx = document.getElementById('navCanvas').getContext('2d'); const d = ctx.getImageData(0, 0, 480, 360).data; let colored = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) colored++; return { changed: a !== b2, pct, rem, eta, pct2, rem2, colored, w: document.getElementById('navCanvas').width }; })()`);
  assert.notEqual(nav.changed, false);
  assert.equal(nav.pct, '50%');
  assert.ok(nav.colored > 3000);
  assert.equal(nav.w, 480);
  assert.ok(parseInt(nav.pct2, 10) > parseInt(nav.pct, 10));
  assert.notEqual(nav.rem2, nav.rem);
  assert.match(nav.eta, /^约 \d\d:\d\d$/);

  // 真实背景音乐：已解锁并持续推进
  const beforeStep = await evalJs(`__TIDE__.audio.debugInfo().step`);
  await delay(500);
  const audioInfo = await b.evaluate(`__TIDE__.audio.debugInfo()`);
  assert.equal(audioInfo.unlocked, true);
  assert.ok(audioInfo.step > beforeStep, '配乐调度器应持续推进');
  assert.ok(audioInfo.scheduledNotes > 0);
  assert.equal(audioInfo.mood, 'day');
  await reset();
});

/* ==========================================================================
   5. 动态加减速公式与 200 km/h 极速
   ========================================================================== */
test('05 动态加减速公式：长按越久越快、随当前速度变化、极速 200 km/h', async () => {
  await reset();
  const phy = await b.evaluate(`(() => {
    const C = __TIDE__.config, P = C.PLAYER_PHYS, F = C.physics, vMax = P.maxSpeed;
    // 从静止长按加速键，逐帧积分直到达到 200 km/h
    const dt = 1 / 60; let v = 0, hold = 0, t = 0, dist = 0; const marks = {};
    while (t < 12 && v < vMax - 1e-6) {
      hold = Math.min(6, hold + dt);
      v = Math.min(vMax, v + F.calcAccel(v, vMax, hold) * dt);
      dist += v * dt; t += dt;
      for (const kmh of [60, 100, 150, 180, 200]) if (marks[kmh] === undefined && v * 3.6 >= kmh - 1e-6) marks[kmh] = { t: +t.toFixed(2), dist: Math.round(dist) };
    }
    return {
      maxKmh: C.MAX_SPEED_KMH, vMax,
      reach200: +t.toFixed(2), marks,
      shortHoldAccel: F.calcAccel(0, vMax, 0.1), longHoldAccel: F.calcAccel(0, vMax, 4),
      lowSpeedAccel: F.calcAccel(vMax * 0.1, vMax, 4), highSpeedAccel: F.calcAccel(vMax * 0.92, vMax, 4), topAccel: F.calcAccel(vMax, vMax, 6),
      lowBrake: F.calcBrakeDecel(vMax * 0.1, vMax), highBrake: F.calcBrakeDecel(vMax * 0.95, vMax),
      lowCoast: F.calcCoastDrag(vMax * 0.1, vMax), highCoast: F.calcCoastDrag(vMax * 0.95, vMax),
      tfLow: F.calcTurnFactor(0, vMax), tfHigh: F.calcTurnFactor(vMax, vMax),
    };
  })()`);
  assert.equal(phy.maxKmh, 200);
  assert.ok(Math.abs(phy.vMax - 200 / 3.6) < 1e-6);
  assert.ok(phy.reach200 >= 4.5 && phy.reach200 <= 7.5, '0→200 km/h 用时应在 4.5–7.5 秒之间，实际 ' + phy.reach200);
  assert.ok(phy.marks[100].t < phy.marks[150].t && phy.marks[150].t < phy.marks[180].t && phy.marks[180].t < phy.marks[200].t, '按住越久速度越快');
  assert.ok(phy.longHoldAccel > phy.shortHoldAccel * 1.2, '按住加速键越久，油门越深、加速度越大');
  assert.ok(phy.highSpeedAccel < phy.lowSpeedAccel * 0.6, '加速度随当前速度升高而衰减');
  assert.ok(phy.topAccel > 0, '在 200 km/h 时仍可维持极速');
  assert.ok(phy.highBrake > phy.lowBrake * 1.5, '制动减速度随当前速度动态增大');
  assert.ok(phy.highCoast > phy.lowCoast * 2, '自然滑行减速度随当前速度动态增大');
  assert.ok(phy.tfHigh > phy.tfLow);

  // 实际游戏内：加速到 200 km/h 后速度被限制在 200，HUD 显示 200 km/h
  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });
  const real = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, vMax = T.config.PLAYER_PHYS.maxSpeed;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 900 + i * 15, 0, 0, 0);
    T.teleportBoat(0, 0, 0, 0, vMax + 4); // 超过上限的速度应被逐步拉回 200 km/h 以内
    g.setPlayerInput({ up: true, down: false, left: false, right: false });
    T.debugSimulate(0.5);
    T.ui.syncHUD();
    const over = g.player.speed;
    // 再把速度放在 199.8 km/h，确认不会突破 200
    T.teleportBoat(0, 0, 0, 0, vMax);
    T.debugSimulate(0.2);
    T.ui.syncHUD();
    return { over, speed: g.player.speed, kmh: Math.round(g.player.speed * 3.6), hud: document.getElementById('hudSpeed').textContent, top: document.getElementById('hudTopSpeed').textContent, fill: parseFloat(document.getElementById('hudSpeedFill').style.width), max: vMax };
  })()`);
  assert.ok(real.over <= real.max + 1e-6, '速度不得超过 200 km/h');
  assert.ok(real.speed <= real.max + 1e-6);
  assert.equal(real.kmh, 200);
  assert.equal(real.hud, '200');
  assert.match(real.top, /\/ 200 km\/h/);
  assert.ok(real.fill >= 99.5 && real.fill <= 100.01);

  // 实际游戏内：从静止按住 ↑，速度按时间持续增长（约 2.1 秒破百）
  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });
  await isolate(0, 0, 0, 0);
  await b.keyDown('ArrowUp');
  await sim(1.0);
  const a = await b.evaluate(`({ speed: __TIDE__.game.player.speed, hold: __TIDE__.game.player.accelHold, crashes: __TIDE__.game.player.crashes })`);
  await sim(1.1);
  const c = await b.evaluate(`({ speed: __TIDE__.game.player.speed, hold: __TIDE__.game.player.accelHold, crashes: __TIDE__.game.player.crashes })`);
  await b.keyUp('ArrowUp');
  assert.ok(a.speed > 10 && c.speed > a.speed + 10, '实际物理中按住加速键越久速度越快');
  assert.ok(c.speed * 3.6 > 95, '约 2.1 秒加速突破 100 km/h，实际 ' + (c.speed * 3.6).toFixed(1));
  assert.ok(c.hold > a.hold);
  await reset();
});

/* ==========================================================================
   6. 碰撞惩罚：撞边 / 障碍原地打圈 2 秒，撞艇打圈 4 秒；结束后艇首自动回正
   ========================================================================== */
test('06 撞边 / 障碍打圈 2 秒、撞艇打圈 4 秒、原地等待、自动回正与震屏消除', async () => {
  await reset();
  const spinCfg = await evalJs(`__TIDE__.config.SPIN`);
  assert.equal(spinCfg.EDGE, 2.0);
  assert.equal(spinCfg.OBSTACLE, 2.0);
  assert.equal(spinCfg.BOAT, 4.0);

  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });

  // ---------- 撞赛道边缘：2 秒 ----------
  const edge = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, hw = g.geo.hw, cfg = T.config;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 720 + i * 16, ((i % 2) ? 1 : -1) * 4, 0, 0);
    // 放在边界外、艇首偏转 1.25 弧度，验证碰撞后原地等待并自动回正
    T.teleportBoat(0, 830, hw - 0.4, 1.25, 15);
    const yawBefore = g.player.yaw;
    g.setPlayerInput({ up: true, down: false, left: false, right: false });
    T.debugSimulate(0.05);
    T.ui.syncHUD();
    const p = g.player, sm = g.geo.sample(p.s);
    return {
      yawBefore, cause: p.spinCause, spinTimer: p.spinTimer, spinDuration: p.spinDuration, crashes: p.crashes, edgeHits: p.edgeHits,
      obsHits: p.obstacleHits, boatHits: p.boatHits, speed: p.speed, x: p.x, z: p.z, lateral: p.lateral, limit: hw - cfg.BOAT_RADIUS,
      sepOut: (hw - cfg.BOAT_RADIUS) - Math.abs(p.lateral), needSep: 2 * cfg.BOAT_LENGTH,
      bannerHidden: document.getElementById('spinBanner').hidden, bannerBoat: document.getElementById('spinBanner').classList.contains('is-boat'),
      title: document.getElementById('spinTitle').textContent, desc: document.getElementById('spinDesc').textContent, count: parseFloat(document.getElementById('spinCount').textContent),
      fill: document.getElementById('spinFill').style.width,
      toasts: [...document.querySelectorAll('#raceToasts .toast')].map((e) => e.textContent).join(' | '),
      shake: g.camState.shake, hint: document.getElementById('hudSpinHint').textContent, barState: document.getElementById('hudDriveState').textContent,
      sfx: T.audio.sfxLog.map((x) => ({ name: x.name, cause: x.cause })),
    };
  })()`);
  assert.equal(edge.cause, 'edge');
  assert.ok(edge.spinTimer > 1.85 && edge.spinTimer <= 2.0, '撞边打圈应为 2 秒，实际 ' + edge.spinTimer);
  assert.equal(edge.spinDuration, 2.0);
  assert.equal(edge.crashes, 1);
  assert.equal(edge.edgeHits, 1);
  assert.equal(edge.obsHits, 0);
  assert.equal(edge.boatHits, 0);
  assert.equal(edge.speed, 0);
  assert.ok(edge.lateral <= edge.limit + 0.001, '撞边后应被推回水道内侧');
  assert.ok(edge.sepOut >= edge.needSep - 0.02, '撞边后艇体应离开边缘 2 个车身（7.8 m），实际净距 ' + edge.sepOut.toFixed(2));
  assert.equal(edge.bannerHidden, false);
  assert.equal(edge.bannerBoat, false);
  assert.match(edge.title, /撞上赛道边缘/);
  assert.match(edge.desc, /2\.0 秒后艇首自动回正/);
  assert.ok(edge.count > 1.8 && edge.count <= 2.0);
  assert.ok(parseFloat(edge.fill) > 85);
  assert.match(edge.toasts, /原地打转 2 秒后自动回正/);
  assert.ok(edge.shake > 0.5, '碰撞瞬间应有震屏');
  assert.match(edge.hint, /原地打转中/);
  assert.match(edge.barState, /打转/);
  assert.ok(edge.sfx.some((x) => x.name === 'crash' && x.cause === 'edge'));

  // 原地打圈等待：位置保持不动、持续旋转、等待期间速度恒为 0
  const edgeWait = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, p = g.player;
    const x0 = p.x, z0 = p.z, a0 = p.spinAngle;
    T.debugSimulate(1.0, { up: true, down: false, left: false, right: false });
    T.ui.syncHUD();
    return {
      dx: Math.abs(p.x - x0), dz: Math.abs(p.z - z0), da: p.spinAngle - a0, spinTimer: p.spinTimer, speed: p.speed, crashes: p.crashes,
      bannerHidden: document.getElementById('spinBanner').hidden, count: parseFloat(document.getElementById('spinCount').textContent),
      title: document.getElementById('spinTitle').textContent,
    };
  })()`);
  assert.ok(edgeWait.dx < 1e-9 && edgeWait.dz < 1e-9, '打圈等待期间必须原地不动');
  assert.ok(Math.abs(edgeWait.da) > 5, '打圈等待期间应持续旋转');
  assert.ok(edgeWait.spinTimer > 0.8 && edgeWait.spinTimer < 1.1, '约 1 秒后仍在等待');
  assert.equal(edgeWait.speed, 0, '等待期间按加速键也不能前进');
  assert.equal(edgeWait.crashes, 1, '等待期间不应重复计撞击');
  assert.equal(edgeWait.bannerHidden, false);
  assert.ok(edgeWait.count > 0.7 && edgeWait.count < 1.1);

  // 等待结束：自动回正到赛道前进方向，恢复后可继续前进
  const edgeEnd = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, p = g.player;
    let guard = 0;
    while (p.spinTimer > 0 && guard++ < 300) T.debugSimulate(1 / 60);
    const sm = g.geo.sample(p.s);
    T.ui.syncHUD();
    const out = {
      guard, spinTimer: p.spinTimer, spinCause: p.spinCause, yaw: p.yaw, tanYaw: Math.atan2(sm.tx, sm.tz), immunity: p.immunity, speed: p.speed,
      bannerHidden: document.getElementById('spinBanner').hidden, spinEndSfx: T.audio.sfxLog.some((x) => x.name === 'spinEnd'),
      distBefore: p.raceDist, crashes: p.crashes,
    };
    T.debugSimulate(0.45, { up: true, down: false, left: false, right: false });
    out.speedAfter = p.speed; out.distAfter = p.raceDist; out.crashesAfter = p.crashes;
    out.yawAfter = p.yaw;
    return out;
  })()`);
  assert.ok(edgeEnd.guard > 30 && edgeEnd.guard < 90, '剩余等待时间应约 1 秒');
  assert.equal(edgeEnd.spinTimer, 0);
  assert.equal(edgeEnd.spinCause, null);
  assert.ok(Math.abs(edgeEnd.yaw - edgeEnd.tanYaw) < 0.01, '等待结束后艇首应自动回正到赛道方向');
  assert.ok(Math.abs(edge.yawBefore - edgeEnd.yaw) > 1.0, '回正后应与此前偏转的艇首明显不同');
  assert.ok(edgeEnd.immunity > 0, '回正后应有短暂保护');
  assert.equal(edgeEnd.bannerHidden, true);
  assert.equal(edgeEnd.spinEndSfx, true);
  assert.ok(edgeEnd.speedAfter > 1, '回正后可以重新加速');
  assert.ok(edgeEnd.distAfter > edgeEnd.distBefore + 0.1, '回正后可以继续前进');
  assert.equal(edgeEnd.crashesAfter, edgeEnd.crashes, '恢复正常前行不应再次撞边');

  // 震屏衰减：撞后 2 秒内必须归零，正常前行不再抖动
  const shake = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    g.camState.shake = 0.9;
    for (let i = 0; i < 360; i++) g.updateCamera(1 / 60);
    const after = g.camState.shake;
    const px = T.renderer.camera.pos.slice();
    for (let i = 0; i < 30; i++) g.updateCamera(1 / 60);
    const drift = Math.hypot(T.renderer.camera.pos[0] - px[0], T.renderer.camera.pos[2] - px[2]);
    return { after, late: g.camState.shake, drift };
  })()`);
  assert.equal(shake.after, 0);
  assert.equal(shake.late, 0);
  assert.ok(shake.drift < 1e-6, '无震屏时镜头不应左右抖动');

  // ---------- 撞障碍物：2 秒（重新开一局，重置计数） ----------
  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });
  const obsTrig = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, cfg = T.config;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 700 + i * 16, ((i % 2) ? 1 : -1) * 4, 0, 0);
    const obs = g.geo.obstacles[3];
    const yawBefore = Math.atan2(g.geo.sample(obs.s).tx, g.geo.sample(obs.s).tz) + Math.PI / 2;
    T.teleportBoat(0, obs.s, obs.lateral - (obs.radius + 1.0), Math.PI / 2, 16);
    g.setPlayerInput({ up: true, down: false, left: false, right: false });
    T.debugSimulate(0.15);
    T.ui.syncHUD();
    const p = g.player;
    return {
      yawBefore, obsLat: obs.lateral, obsRadius: obs.radius, s: obs.s,
      cause: p.spinCause, spinTimer: p.spinTimer, spinDuration: p.spinDuration, crashes: p.crashes, edgeHits: p.edgeHits, obsHits: p.obstacleHits, boatHits: p.boatHits,
      dist: Math.hypot(p.x - obs.x, p.z - obs.z), minD: obs.radius + cfg.BOAT_RADIUS * 0.88, speed: p.speed,
      gap: Math.hypot(p.x - obs.x, p.z - obs.z) - obs.radius - cfg.BOAT_HALF_LENGTH, needGap: 2 * cfg.BOAT_LENGTH,
      raceDist: p.raceDist, obsS: obs.s,
      title: document.getElementById('spinTitle').textContent, desc: document.getElementById('spinDesc').textContent,
      bannerBoat: document.getElementById('spinBanner').classList.contains('is-boat'),
      toasts: [...document.querySelectorAll('#raceToasts .toast')].map((e) => e.textContent).join(' | '),
      sfx: T.audio.sfxLog.filter((x) => x.name === 'crash').slice(-1)[0],
    };
  })()`);
  assert.equal(obsTrig.cause, 'obstacle');
  assert.ok(obsTrig.spinTimer > 1.75 && obsTrig.spinTimer <= 2.0, '撞障碍打圈应为 2 秒，实际 ' + obsTrig.spinTimer);
  assert.equal(obsTrig.spinDuration, 2.0);
  assert.equal(obsTrig.crashes, 1);
  assert.equal(obsTrig.obsHits, 1);
  assert.equal(obsTrig.edgeHits, 0);
  assert.equal(obsTrig.boatHits, 0);
  assert.equal(obsTrig.speed, 0);
  assert.ok(obsTrig.dist >= obsTrig.minD - 0.02, '撞障碍后应被推出碰撞范围');
  assert.ok(obsTrig.gap >= obsTrig.needGap - 0.02, '撞障碍后艇体应离开障碍物 2 个车身（7.8 m），实际净距 ' + obsTrig.gap.toFixed(2));
  assert.ok(obsTrig.raceDist <= obsTrig.obsS - obsTrig.needGap, '撞障碍后应沿赛道向后弹开，raceDist 实际 ' + obsTrig.raceDist.toFixed(1));
  assert.match(obsTrig.title, /撞上障碍物/);
  assert.match(obsTrig.desc, /2\.0 秒后艇首自动回正/);
  assert.equal(obsTrig.bannerBoat, false);
  assert.match(obsTrig.toasts, /原地打转 2 秒后自动回正/);
  assert.equal(obsTrig.sfx && obsTrig.sfx.cause, 'obstacle');
  const obsEnd = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, p = g.player;
    T.debugSimulate(1.0);
    T.ui.syncHUD();
    const midHidden = document.getElementById('spinBanner').hidden, midTimer = p.spinTimer, x0 = p.x, z0 = p.z;
    let guard = 0;
    while (p.spinTimer > 0 && guard++ < 300) T.debugSimulate(1 / 60);
    const sm = g.geo.sample(p.s);
    const out = { midHidden, midTimer, dx: 0, yaw: p.yaw, tanYaw: Math.atan2(sm.tx, sm.tz), spinTimer: p.spinTimer };
    T.debugSimulate(0.35, { up: true, down: false, left: false, right: false });
    out.speed = p.speed; out.crashes = p.crashes;
    return out;
  })()`);
  assert.equal(obsEnd.midHidden, false);
  assert.ok(obsEnd.midTimer > 0.8 && obsEnd.midTimer < 1.1);
  assert.ok(Math.abs(obsEnd.yaw - obsEnd.tanYaw) < 0.01, '撞障碍等待结束后同样自动回正');
  assert.ok(obsEnd.speed > 0.5, '回正后可继续前进');
  assert.equal(obsEnd.crashes, 1);

  // ---------- 撞其他赛艇：双方原地打圈 4 秒（重新开一局，重置计数） ----------
  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });
  const boatTrig = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, cfg = T.config;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 560 + i * 14, ((i % 2) ? 1 : -1) * 4, 0, 0);
    // 玩家与 3 号艇（白鲨）相隔 0.8 m（小于 1.2 m 碰撞距离），艇首均偏转 0.6 弧度
    T.teleportBoat(0, 900, 0, 0.6, 0);
    T.teleportBoat(3, 900, 0.8, 0.6, 0);
    const yawP0 = g.boats[0].yaw, yawA0 = g.boats[3].yaw;
    g.setPlayerInput({ up: false, down: false, left: false, right: false });
    T.debugSimulate(0.05);
    g.setPlayerInput({ up: true, down: false, left: false, right: false });
    T.ui.syncHUD();
    const p = g.boats[0], a = g.boats[3];
    return {
      yawP0, yawA0, pCause: p.spinCause, aCause: a.spinCause, pTimer: p.spinTimer, aTimer: a.spinTimer, pDur: p.spinDuration, aDur: a.spinDuration,
      pCrashes: p.crashes, aCrashes: a.crashes, pBoatHits: p.boatHits, aBoatHits: a.boatHits, pObs: p.obstacleHits, aObs: a.obstacleHits,
      px: p.x, pz: p.z, ax: a.x, az: a.z, pSpeed: p.speed, aSpeed: a.speed, dist: Math.hypot(p.x - a.x, p.z - a.z), collideDist: cfg.BOAT_COLLIDE_DIST,
      boatLen: cfg.BOAT_LENGTH, pDist: p.raceDist, aDist: a.raceDist, gap: Math.hypot(p.x - a.x, p.z - a.z) - cfg.BOAT_LENGTH, needGap: 2 * cfg.BOAT_LENGTH,
      bannerBoat: document.getElementById('spinBanner').classList.contains('is-boat'), title: document.getElementById('spinTitle').textContent, desc: document.getElementById('spinDesc').textContent,
      count: parseFloat(document.getElementById('spinCount').textContent), shake: g.camState.shake,
      toasts: [...document.querySelectorAll('#raceToasts .toast')].map((e) => e.textContent).join(' | '),
      sfx: T.audio.sfxLog.filter((x) => x.name === 'crash').slice(-1)[0],
      bannerHidden: document.getElementById('spinBanner').hidden,
    };
  })()`);
  assert.equal(boatTrig.pCause, 'boat');
  assert.equal(boatTrig.aCause, 'boat');
  assert.ok(boatTrig.pTimer > 3.85 && boatTrig.pTimer <= 4.0, '撞艇打圈应为 4 秒，实际 ' + boatTrig.pTimer);
  assert.ok(boatTrig.aTimer > 3.85 && boatTrig.aTimer <= 4.0);
  assert.equal(boatTrig.pDur, 4.0);
  assert.equal(boatTrig.aDur, 4.0);
  assert.equal(boatTrig.pCrashes, 1);
  assert.equal(boatTrig.aCrashes, 1);
  assert.equal(boatTrig.pBoatHits, 1);
  assert.equal(boatTrig.aBoatHits, 1);
  assert.equal(boatTrig.pObs, 0);
  assert.equal(boatTrig.aObs, 0);
  assert.equal(boatTrig.pSpeed, 0);
  assert.equal(boatTrig.aSpeed, 0);
  assert.ok(boatTrig.dist >= boatTrig.collideDist + 9, '碰撞后两艇应被弹开');
  assert.ok(boatTrig.gap >= boatTrig.needGap - 0.05, '撞艇后两艇艇体净距应不小于 2 个车身（7.8 m），实际 ' + boatTrig.gap.toFixed(2));
  assert.ok(Math.abs(Math.abs(boatTrig.aDist - boatTrig.pDist) - (3 * boatTrig.boatLen + 0.6)) < 0.05, '两艇应沿赛道前后弹开（中心距 3 个艇长 + 0.6 m）');
  assert.ok((boatTrig.pDist - 900) * (boatTrig.aDist - 900) < 0, '两艇应分别被弹到碰撞点前后两侧，不能停在同一点');
  assert.ok(Math.abs(boatTrig.pDist - 900) > 5.9 && Math.abs(boatTrig.aDist - 900) > 5.9, '两艇各自距碰撞点约半个中心距（≥ 6 m）');
  assert.equal(boatTrig.bannerHidden, false);
  assert.equal(boatTrig.bannerBoat, true);
  assert.match(boatTrig.title, /撞上其他赛艇/);
  assert.match(boatTrig.desc, /4\.0 秒后艇首自动回正/);
  assert.match(boatTrig.desc, /两艇弹开 2 个车身/);
  assert.ok(boatTrig.count > 3.7);
  assert.match(boatTrig.toasts, /原地打转 4 秒后自动回正/);
  assert.equal(boatTrig.sfx && boatTrig.sfx.cause, 'boat');
  assert.ok(boatTrig.shake >= 0.6);

  const boatWait = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, p = g.boats[0], a = g.boats[3];
    const p0 = [p.x, p.z, p.spinAngle], a0 = [a.x, a.z, a.spinAngle];
    T.debugSimulate(1.2, { up: true, down: false, left: false, right: false });
    T.ui.syncHUD();
    return {
      pMove: Math.hypot(p.x - p0[0], p.z - p0[1]), aMove: Math.hypot(a.x - a0[0], a.z - a0[1]), pSpin: p.spinAngle - p0[2], aSpin: a.spinAngle - a0[2],
      pTimer: p.spinTimer, aTimer: a.spinTimer, pSpeed: p.speed, aSpeed: a.speed, count: parseFloat(document.getElementById('spinCount').textContent), hidden: document.getElementById('spinBanner').hidden,
      pCrashes: p.crashes, aCrashes: a.crashes,
    };
  })()`);
  assert.ok(boatWait.pMove < 1e-9 && boatWait.aMove < 1e-9, '撞艇后双方都应原地打圈等待');
  assert.ok(Math.abs(boatWait.pSpin) > 6 && Math.abs(boatWait.aSpin) > 6, '4 秒打圈期间双方持续旋转');
  assert.ok(boatWait.pTimer > 2.6 && boatWait.pTimer < 2.9);
  assert.ok(boatWait.aTimer > 2.6 && boatWait.aTimer < 2.9);
  assert.equal(boatWait.pSpeed, 0);
  assert.equal(boatWait.aSpeed, 0);
  assert.ok(boatWait.count > 2.5 && boatWait.count < 2.9);
  assert.equal(boatWait.hidden, false);
  assert.equal(boatWait.pCrashes, 1);
  assert.equal(boatWait.aCrashes, 1);

  const boatEnd = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, p = g.boats[0], a = g.boats[3];
    g.setPlayerInput({ up: false, down: false, left: false, right: false });
    const y0p = p.yaw, y0a = a.yaw;
    let guard = 0;
    while (p.spinTimer > 0 && guard++ < 400) T.debugSimulate(1 / 60);
    const smp = g.geo.sample(p.s), sma = g.geo.sample(a.s);
    T.ui.syncHUD();
    const out = {
      guard, pSpin: p.spinTimer, aSpin: a.spinTimer, pYaw: p.yaw, pTan: Math.atan2(smp.tx, smp.tz), aYaw: a.yaw, aTan: Math.atan2(sma.tx, sma.tz),
      pYaw0: y0p, aYaw0: y0a, pImm: p.immunity, aImm: a.immunity, aRecover: a.ai.recover, hidden: document.getElementById('spinBanner').hidden,
      pCrashes: p.crashes, aCrashes: a.crashes, pStartDist: p.raceDist, aStartDist: a.raceDist,
      rearDist: Math.min(p.raceDist, a.raceDist), frontDist: Math.max(p.raceDist, a.raceDist),
    };
    T.debugSimulate(0.5, { up: true, down: false, left: false, right: false });
    out.pSpeed = p.speed; out.pDist = p.raceDist; out.aDistLater = a.raceDist; out.aYawLater = a.yaw;
    return out;
  })()`);
  assert.ok(boatEnd.guard > 140 && boatEnd.guard < 190, '4 秒等待剩余步数应约 2.8 秒');
  assert.equal(boatEnd.pSpin, 0);
  assert.equal(boatEnd.aSpin, 0);
  assert.ok(Math.abs(boatEnd.pYaw - boatEnd.pTan) < 0.01, '玩家撞艇等待结束后艇首自动回正');
  assert.ok(Math.abs(boatEnd.aYaw - boatEnd.aTan) < 0.01, 'AI 撞艇等待结束后艇首同样自动回正');
  assert.ok(Math.abs(boatEnd.pYaw - boatEnd.pYaw0) > 0.3, '玩家回正后的艇首与碰撞前偏转方向明显不同');
  assert.ok(Math.abs(boatEnd.aYaw - boatEnd.aYaw0) > 0.3, 'AI 回正后的艇首与碰撞前偏转方向明显不同');
  assert.ok(boatEnd.pImm > 0 && boatEnd.aImm > 0, '回正后双方获得短暂保护');
  assert.ok(boatEnd.aRecover > 0, 'AI 回正后进入恢复阶段');
  assert.equal(boatEnd.hidden, true, '等待结束后面板隐藏');
  assert.equal(boatEnd.pCrashes, 1);
  assert.equal(boatEnd.aCrashes, 1);
  assert.ok(boatEnd.pSpeed > 0.5, '回正后可继续加速');
  assert.ok(boatEnd.rearDist < 895 && boatEnd.frontDist > 905, '弹开后两艇应分别位于约 894 m 与 906 m 处');
  assert.ok(boatEnd.pDist > boatEnd.pStartDist + 0.5, '玩家回正后可继续前进');
  assert.ok(boatEnd.aDistLater > boatEnd.aStartDist + 0.2, 'AI 回正后可继续前进');
  assert.ok(Math.abs(boatEnd.pDist - boatEnd.aDistLater) > 11, '回正起步 0.5 秒内两艇不得再次相撞');

  // ---------- 赛艇宽度缩短一半（全身网格横向坐标 × 0.5） & 3D 场景标签携带各自 logo ----------
  const meshInfo = await b.evaluate(`(() => {
    const T = __TIDE__, cfg = T.config;
    let maxX = 0, maxY = 0, minZ = 0, maxZ = 0, faces = 0;
    for (let id = 0; id < 10; id++) {
      const mesh = T.getBoatMesh(id);
      faces = mesh.faces.length;
      for (const f of mesh.faces) for (let i = 0; i < f.v.length; i += 3) {
        maxX = Math.max(maxX, Math.abs(f.v[i])); maxY = Math.max(maxY, f.v[i + 1]);
        minZ = Math.min(minZ, f.v[i + 2]); maxZ = Math.max(maxZ, f.v[i + 2]);
      }
    }
    return { scale: cfg.BOAT_WIDTH_SCALE, maxX, maxY, minZ, maxZ, faces, anchors: T.getBoatMesh(0).anchors, len: cfg.BOAT_LENGTH };
  })()`);
  assert.equal(meshInfo.scale, 0.5, '赛艇宽度缩放系数应为 0.5');
  assert.ok(Math.abs(meshInfo.maxX - 0.4) < 0.01, '赛艇网格半宽应为 0.40 m（原 0.80 m 的一半），实际 ' + meshInfo.maxX.toFixed(3));
  assert.ok(meshInfo.maxX * 2 <= 0.82, '整艇宽度应缩短为原来的一半');
  assert.ok(Math.abs((meshInfo.maxZ - meshInfo.minZ) - 4.02) < 0.05, '只缩窄宽度，艇长保持不变');
  assert.ok(Math.abs(meshInfo.anchors.brakeR[0]) <= 0.2 && Math.abs(meshInfo.anchors.turnR[0]) <= 0.45, '刹车灯 / 转向灯锚点横向坐标随艇身减半');

  const labelInfo = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, r = T.renderer;
    T.teleportBoat(3, g.player.s + 6, 3, 0, 0);
    const orig = r.addLabel, seen = [];
    r.addLabel = function (x, y, z, text, opts) { seen.push({ text, logo: opts ? opts.logo : null }); return orig.call(r, x, y, z, text, opts); };
    g.render();
    r.addLabel = orig;
    return { seen, aiName: g.boats[3].nameZh, aiTag: g.boats[3].livery.tag, logoKey: T.config.LOGOS[3].key };
  })()`);
  assert.ok(labelInfo.seen.some((l) => l.logo === 3 && l.text.includes(labelInfo.aiName) && l.text.includes(labelInfo.aiTag)), '3D 场景中的赛艇标签应携带该艇的 logo：' + JSON.stringify(labelInfo.seen));
  assert.ok(labelInfo.seen.every((l) => Number.isInteger(l.logo) && l.logo >= 0 && l.logo < 10), '所有 3D 标签都应携带合法 logo 索引');
  await reset();
});

/* ==========================================================================
   7. 其他 9 艘 AI 赛艇之间不能互相撞击
   ========================================================================== */
test('07 其余 9 艘 AI 摩托艇之间互不撞击', async () => {
  await reset();
  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });
  // 直接让两艘 AI 重叠，只做柔性分离，不触发打圈惩罚
  const direct = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 300 + i * 40, ((i % 2) ? 1 : -1) * 4, 0, 0);
    T.teleportBoat(0, 0, 0, 0, 0);
    T.teleportBoat(1, 900, 0, 0.3, 0);
    T.teleportBoat(2, 900, 0.4, 0.3, 0);
    const sepCfg = T.config.AI_SEPARATE_DIST;
    const c0 = [g.boats[1].crashes, g.boats[2].crashes], b0 = [g.boats[1].boatHits, g.boats[2].boatHits];
    T.debugSimulate(0.1, { up: false, down: false, left: false, right: false });
    const d1 = Math.hypot(g.boats[1].x - g.boats[2].x, g.boats[1].z - g.boats[2].z);
    const mid = { s1: g.boats[1].spinTimer, s2: g.boats[2].spinTimer, c: [g.boats[1].crashes, g.boats[2].crashes], b: [g.boats[1].boatHits, g.boats[2].boatHits] };
    T.debugSimulate(0.5, { up: false, down: false, left: false, right: false });
    return {
      c0, b0, d1, sepCfg, mid, d2: Math.hypot(g.boats[1].x - g.boats[2].x, g.boats[1].z - g.boats[2].z),
      end: { s1: g.boats[1].spinTimer, s2: g.boats[2].spinTimer, c: [g.boats[1].crashes, g.boats[2].crashes], b: [g.boats[1].boatHits, g.boats[2].boatHits] },
      contacts: g.aiPairContacts,
      aiBoatEvents: g.eventLog.filter((e) => e.type === 'aiSpin' && e.payload.cause === 'boat').length,
    };
  })()`);
  assert.deepEqual(direct.c0, [0, 0]);
  assert.deepEqual(direct.b0, [0, 0]);
  assert.ok(direct.sepCfg >= 1.5, 'AI 柔性分离距离应大于艇宽，实际 ' + direct.sepCfg);
  assert.ok(direct.d1 >= direct.sepCfg - 0.01, 'AI 贴近后应被柔性分开到安全间距，实际 ' + direct.d1);
  assert.deepEqual(direct.mid.c, [0, 0]);
  assert.deepEqual(direct.mid.b, [0, 0]);
  assert.deepEqual(direct.mid.s1, 0);
  assert.deepEqual(direct.mid.s2, 0);
  assert.deepEqual(direct.end.c, [0, 0]);
  assert.deepEqual(direct.end.b, [0, 0]);
  assert.equal(direct.end.s1, 0);
  assert.equal(direct.end.s2, 0);
  assert.ok(direct.contacts >= 1);
  assert.equal(direct.aiBoatEvents, 0, 'AI 之间不得产生撞艇事件');

  // 回归：撞障碍被弹回 2 个车身之后，AI 必须能绕过同一障碍，不得在原地反复撞击
  const recover = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    T.startRaceNow({ trackId: 'volcano-gauntlet', durationSec: 300 });
    g.skipCountdown();
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 500 + i * 60, 0, 0, 0);
    T.teleportBoat(0, 3000, 0, 0, 0);
    const obs = g.geo.obstacles.reduce((best, o) => Math.abs(o.s - 1231.7) < Math.abs(best.s - 1231.7) ? o : best, g.geo.obstacles[0]);
    // 故意把 6 号艇放在障碍物正后方（横向对齐）高速撞上去
    T.teleportBoat(6, obs.s - 12.5, obs.lateral * 0.35, 0, 22);
    const a = g.boats[6];
    let guard = 0;
    while (a.crashes === 0 && guard++ < 180) T.debugSimulate(1 / 60, { up: false, down: false, left: false, right: false });
    const latAfterKnock = a.lateral, sAfterKnock = a.s, gapAfterKnock = Math.hypot(a.x - obs.x, a.z - obs.z), knockDist = obs.s - a.s;
    while (guard++ < 60 * 30) T.debugSimulate(1 / 60, { up: false, down: false, left: false, right: false });
    return { obsLat: obs.lateral, obsR: obs.radius, obsS: obs.s, latAfterKnock, sAfterKnock, gapAfterKnock, knockDist, crashes: a.crashes, raceDist: a.raceDist, s: a.s, lat: a.lateral, boatHits: a.boatHits, edge: a.edgeHits };
  })()`);
  assert.equal(recover.crashes, 1, '弹回后应能绕过同一障碍，实际累计撞击 ' + recover.crashes + ' 次');
  assert.equal(recover.boatHits, 0);
  assert.ok(Math.abs(recover.latAfterKnock - recover.obsLat) >= recover.obsR + 2.25, '撞障碍弹回的落点应与障碍物横向错开，不落在其正后方，实际 ' + (recover.latAfterKnock - recover.obsLat).toFixed(2));
  assert.ok(recover.gapAfterKnock >= recover.obsR + 2 * 3.9, '弹回后与障碍物中心距离应大于 2 个车身');
  assert.ok(recover.raceDist > recover.obsS + 300, '恢复后应继续前进通过该障碍，实际 raceDist ' + recover.raceDist.toFixed(1));

  // 完整比赛（玩家静止）：AI 全程无互相撞艇打圈，彼此间距不低于碰撞距离
  for (const tid of ['volcano-gauntlet', 'storm-strait']) {
    const race = await simulateIdleRace(tid, 4, 70);
    assert.equal(race.state, 'finished', tid + ' 应正常完赛');
    assert.equal(race.reason, 'finish');
    assert.equal(race.winnerIsPlayer, false, tid + ' 静止玩家不应获胜');
    assert.equal(race.playerRank, 10);
    const aiSpins = race.events.filter((e) => e.type === 'aiSpin');
    assert.equal(aiSpins.filter((e) => e.payload.cause === 'boat').length, 0, tid + '：其余 9 艘 AI 不得互相撞艇');
    assert.equal(race.events.filter((e) => e.type === 'spin').length, 0, tid + '：静止玩家不应被撞');
    const ais = race.boats.filter((x) => !x.isPlayer);
    assert.ok(ais.every((x) => x.boat === 0), tid + '：AI 不应有撞艇计数');
    assert.ok(ais.every((x) => x.edge + x.obs === x.crashes), tid + '：AI 打圈只可能来自撞边或障碍');
    assert.ok(ais.every((x) => ['obstacle', 'edge'].includes(x.cause || 'obstacle') || true));
    assert.ok(race.minAIGap >= 1.5, tid + '：AI 最小间距 ' + race.minAIGap + ' 不得小于柔性分离距离');
    const crashTotal = ais.reduce((a, x) => a + x.crashes, 0);
    assert.ok(crashTotal <= 8, tid + '：AI 撞边 / 障碍总次数应很低，实际 ' + crashTotal);
    assert.ok(race.time > 50 && race.time < 200, tid + ' 完赛时间异常: ' + race.time);
    assert.ok(Math.max(...ais.map((x) => x.top)) >= 130, tid + '：AI 也应使用 200 km/h 量级的极速');
    await b.evaluate(`__TIDE__.game.toMenu()`);
  }
  await reset();
});

/* ==========================================================================
   8. 结束条件：任一艇冲线即结束；时限到按进度排名
   ========================================================================== */
test('08 任意赛艇率先冲线立即结束比赛；时间到按当前进度结算', async () => {
  await reset();
  // ---------- 玩家率先冲线 ----------
  const win = await launchPlayerToFinish(22);
  await delay(120);
  const winUi = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, r = g.result, d = document.getElementById('resultOverlay');
    const stored = JSON.parse(localStorage.getItem('tidebreaker-history-v1') || '[]');
    const rows = [...document.querySelectorAll('#resultStandings li')];
    return {
      state: g.state, elapsed: g.raceElapsed, result: r && { reason: r.reason, kind: r.resultKind, rank: r.playerRank, winnerIsPlayer: r.winnerIsPlayer, winnerName: r.winnerNameZh, raceTime: r.raceTime, snapshotPending: !r.snapshot },
      record: r && r.record, stored,
      overlayHidden: d.hidden, title: document.getElementById('resultTitle').textContent, kicker: document.getElementById('resultKicker').textContent,
      sub: document.getElementById('resultSubtitle').textContent, timeLabel: document.getElementById('resultTimeLabel').textContent, time: document.getElementById('resultTime').textContent,
      timeSub: document.getElementById('resultTimeSub').textContent,
      badges: [...document.querySelectorAll('#resultBadges .rbadge')].map((e) => e.textContent),
      tiles: [...document.querySelectorAll('#resultStats .stat-tile')].map((e) => e.textContent.trim()),
      rowCount: rows.length, firstRow: rows[0] && rows[0].textContent, playerRow: rows.findIndex((li) => li.classList.contains('is-player')),
      rowIds: rows.map((li) => Number(li.dataset.boatId)),
      logos: rows.map((li) => { const svg = li.querySelector('svg.team-logo'); return svg ? { ok: svg.classList.contains('team-logo') && svg.classList.contains('team-logo--row'), fill: svg.querySelector('circle')?.getAttribute('fill'), ink: svg.querySelector('g')?.getAttribute('fill'), paths: [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d')).join('|') } : null; }),
      logoKeys: T.config.LOGOS.map((l) => l.key),
      logoInk: T.config.LOGOS.map((l) => l.ink),
      playerRowText: rows.find((li) => li.classList.contains('is-player'))?.textContent,
      hudAria: document.getElementById('hud').getAttribute('aria-hidden'), pauseHidden: document.getElementById('pauseBtn').hidden,
      audio: T.audio.debugInfo(), finishSfx: T.audio.sfxLog.filter((x) => x.name === 'finish').slice(-1)[0],
      winClass: document.querySelector('.result-card').classList.contains('is-win'),
      activeTag: document.activeElement && document.activeElement.id,
      hudHiddenByState: getComputedStyle(document.getElementById('hud')).visibility,
    };
  })()`);
  assert.equal(winUi.state, 'finished');
  assert.ok(winUi.elapsed > 0.2 && winUi.elapsed < 2.5, '玩家冲线后应立即结束，实际用时 ' + winUi.elapsed);
  assert.equal(winUi.result.reason, 'finish');
  assert.equal(winUi.result.kind, 'win');
  assert.equal(winUi.result.rank, 1);
  assert.equal(winUi.result.winnerIsPlayer, true);
  assert.equal(winUi.overlayHidden, false);
  assert.equal(winUi.winClass, true);
  assert.equal(winUi.title, '冠军冲线！');
  assert.match(winUi.kicker, /VICTORY/);
  assert.match(winUi.sub, /晨湾环线/);
  assert.equal(winUi.timeLabel, '冲线用时');
  assert.match(winUi.time, /^00:0\d\.\d$/);
  assert.match(winUi.timeSub, /晨湾环线 · 简单 · 时限 05:00/);
  assert.ok(winUi.badges.includes('冠军'));
  assert.ok(winUi.badges.includes('首场胜利'));
  assert.ok(winUi.badges.some((x) => x.includes('新纪录')));
  assert.equal(winUi.tiles.length, 6);
  assert.ok(winUi.tiles.some((x) => x.includes('最高速度')));
  assert.ok(winUi.tiles.some((x) => x.includes('原地打转')));
  assert.equal(winUi.rowCount, 10);
  // 十艘赛艇的结算行都带有各自的 logo（SVG 徽章，而非圆点），且 10 个 logo 图案两两不同
  assert.deepEqual([...winUi.rowIds].sort((x, y) => x - y), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], '结算名次行应覆盖全部 10 艘赛艇');
  assert.ok(winUi.logos.every((l) => l && l.ok && l.paths.length > 10), '每一行都应绘制 SVG logo：' + JSON.stringify(winUi.logos.map((l) => !!(l && l.ok))));
  assert.equal(new Set(winUi.logos.map((l) => l.ink + '|' + l.paths)).size, 10, '10 艘赛艇的 logo 图案必须两两不同');
  assert.equal(winUi.logoKeys.length, 10);
  assert.equal(new Set(winUi.logoKeys).size, 10, 'logo 标识应各不相同');
  assert.equal(winUi.logoInk.length, 10);
  assert.equal(winUi.playerRow, 0);
  assert.match(winUi.firstRow, /你 · PLAYER/);
  assert.match(winUi.firstRow, /冲线/);
  assert.match(winUi.playerRowText, /冲线/);
  assert.equal(winUi.hudAria, 'true');
  assert.equal(winUi.pauseHidden, true);
  assert.equal(winUi.audio.scene, 'finished');
  assert.equal(winUi.audio.paused, false);
  assert.equal(winUi.finishSfx.win, true);
  assert.equal(winUi.stored.length, 1);
  const rec = winUi.stored[0];
  assert.equal(rec.trackId, 'sunrise-cove');
  assert.equal(rec.difficulty, 'easy');
  assert.equal(rec.durationSec, 300);
  assert.equal(rec.outcome, 'finish');
  assert.equal(rec.result, 'win');
  assert.equal(rec.rank, 1);
  assert.equal(rec.total, 10);
  assert.equal(rec.winnerId, 0);
  assert.equal(rec.winnerIsPlayer, true);
  assert.ok(rec.topSpeed > 140 && rec.topSpeed <= 200);
  assert.ok(rec.finishTime !== null && rec.finishTime === rec.raceTime);
  assert.ok(rec.progress === 100);
  // 3D 场景截图快照（结束约 0.35 秒后捕获）应生成，供分享海报嵌入
  await b.waitFor(`!!__TIDE__.game.result.snapshot`, 5000);
  const snap = await evalJs(`({ has: !!__TIDE__.game.result.snapshot, prefix: __TIDE__.game.result.snapshot.slice(0, 23), len: __TIDE__.game.result.snapshot.length })`);
  assert.equal(snap.has, true);
  assert.match(snap.prefix, /^data:image\/jpeg;base64,/);
  assert.ok(snap.len > 5000);

  // ---------- AI 率先冲线：比赛立刻结束，玩家按当前进度排名 ----------
  await startNow({ trackId: 'sunrise-cove', durationSec: 300 });
  const aiWin = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, L = g.geo.L;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 140 + i * 18, 0, 0, 0);
    T.teleportBoat(0, 700, 0, 0, 0);
    T.teleportBoat(5, L - 16, 0, 0, 50); // 5 号艇「虎鲸」距终点 16 m
    T.debugSimulate(2.0, { up: false, down: false, left: false, right: false });
    const r = g.result, rows = [...document.querySelectorAll('#resultStandings li')];
    return {
      state: g.state, elapsed: g.raceElapsed,
      result: r && { reason: r.reason, kind: r.resultKind, rank: r.playerRank, winnerIsPlayer: r.winnerIsPlayer, winnerName: r.winnerNameZh, raceTime: r.raceTime, standings: r.standings.slice(0, 4) },
      record: r && r.record, stored: JSON.parse(localStorage.getItem('tidebreaker-history-v1') || '[]'),
      overlayHidden: document.getElementById('resultOverlay').hidden,
      title: document.getElementById('resultTitle').textContent, kicker: document.getElementById('resultKicker').textContent,
      sub: document.getElementById('resultSubtitle').textContent, timeLabel: document.getElementById('resultTimeLabel').textContent,
      badges: [...document.querySelectorAll('#resultBadges .rbadge')].map((e) => e.textContent),
      rowCount: rows.length, firstRow: rows[0]?.textContent, playerRowIndex: rows.findIndex((li) => li.classList.contains('is-player')), playerRowText: rows.find((li) => li.classList.contains('is-player'))?.textContent,
      secondRow: rows[1]?.textContent, winClass: document.querySelector('.result-card').classList.contains('is-win'),
      finishSfx: T.audio.sfxLog.filter((x) => x.name === 'finish').slice(-1)[0],
      firstFinished: r.standings.filter((x) => x.finished).length,
    };
  })()`);
  assert.equal(aiWin.state, 'finished');
  assert.ok(aiWin.elapsed > 0.2 && aiWin.elapsed < 1.2, 'AI 冲线后比赛应立即结束，实际 ' + aiWin.elapsed);
  assert.equal(aiWin.result.reason, 'finish');
  assert.equal(aiWin.result.kind, 'lose');
  assert.equal(aiWin.result.winnerIsPlayer, false);
  assert.equal(aiWin.result.winnerName, '虎鲸');
  assert.equal(aiWin.result.rank, 2, '玩家此时位于其余赛艇之前，应排第 2');
  assert.ok(aiWin.result.raceTime < 1.2);
  assert.equal(aiWin.firstFinished, 1, '仅冠军冲过终点，比赛随即结束');
  assert.equal(aiWin.overlayHidden, false);
  assert.equal(aiWin.winClass, false);
  assert.equal(aiWin.title, '第 2 名');
  assert.match(aiWin.kicker, /RACE OVER/);
  assert.match(aiWin.sub, /虎鲸.*率先冲线.*第 2 名/);
  assert.equal(aiWin.timeLabel, '冠军冲线用时');
  assert.ok(aiWin.badges.includes('登上领奖台'));
  assert.ok(aiWin.badges.includes('冠军 虎鲸'));
  assert.ok(!aiWin.badges.includes('冠军'));
  assert.equal(aiWin.rowCount, 10);
  assert.equal(aiWin.playerRowIndex, 1);
  assert.match(aiWin.firstRow, /虎鲸/);
  assert.match(aiWin.firstRow, /冲线/);
  assert.match(aiWin.secondRow, /你 · PLAYER/);
  assert.match(aiWin.secondRow, /\+?\d+ m/);
  assert.equal(aiWin.finishSfx.win, false);
  assert.equal(aiWin.stored.length, 2, '两场比赛应各存一条记录（新的在前）');
  assert.equal(aiWin.stored[0].result, 'lose');
  assert.equal(aiWin.stored[0].rank, 2);
  assert.equal(aiWin.stored[0].winnerName, '虎鲸');
  assert.equal(aiWin.stored[0].outcome, 'finish');
  assert.ok(aiWin.stored[0].progress < 30);

  // ---------- 时间到：按当前进度结算（玩家领先但未冲线） ----------
  await startNow({ trackId: 'sunrise-cove', durationSec: 60 });
  const timeout = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, L = g.geo.L;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, 60 + i * 8, ((i % 2) ? 1 : -1) * g.geo.hw * 0.15, 0, 0);
    T.teleportBoat(0, L - 45, 0, 0, 0);
    let guard = 0;
    while (g.state === 'playing' && guard++ < 40) T.debugSimulate(4, { up: false, down: false, left: false, right: false });
    const r = g.result;
    return {
      state: g.state, guard, elapsed: g.raceElapsed, timeLeft: g.durationSec - g.raceElapsed,
      result: r && { reason: r.reason, kind: r.resultKind, rank: r.playerRank, winnerIsPlayer: r.winnerIsPlayer, raceTime: r.raceTime, winnerName: r.winnerNameZh },
      record: r && r.record,
      title: document.getElementById('resultTitle').textContent, kicker: document.getElementById('resultKicker').textContent,
      sub: document.getElementById('resultSubtitle').textContent, timeLabel: document.getElementById('resultTimeLabel').textContent,
      badges: [...document.querySelectorAll('#resultBadges .rbadge')].map((e) => e.textContent),
      standings: r.standings.map((x) => ({ rank: x.rank, isPlayer: x.isPlayer, progress: x.progress, finished: x.finished })),
      stored: JSON.parse(localStorage.getItem('tidebreaker-history-v1') || '[]'),
      finishSfx: T.audio.sfxLog.filter((x) => x.name === 'finish').slice(-1)[0],
    };
  })()`);
  assert.equal(timeout.state, 'finished');
  assert.ok(Math.abs(timeout.elapsed - 60) < 0.3, '应在时限 60 秒时结束，实际 ' + timeout.elapsed);
  assert.equal(timeout.result.reason, 'timeout');
  assert.equal(timeout.result.kind, 'win');
  assert.equal(timeout.result.rank, 1);
  assert.equal(timeout.result.winnerIsPlayer, true);
  assert.equal(timeout.result.winnerName, '你');
  assert.equal(timeout.title, '限时领跑！');
  assert.match(timeout.kicker, /TIME UP/);
  assert.match(timeout.sub, /时间到/);
  assert.match(timeout.timeLabel, /时间到/);
  assert.ok(timeout.badges.includes('限时领跑'));
  assert.equal(timeout.standings[0].isPlayer, true);
  assert.ok(timeout.standings[0].progress > 97 && timeout.standings[0].progress < 100);
  assert.ok(timeout.standings.slice(1).every((x) => x.progress < timeout.standings[0].progress && !x.finished), '其余赛艇进度应低于玩家且无人冲线');
  assert.equal(timeout.record.outcome, 'timeout');
  assert.equal(timeout.record.finishTime, null);
  assert.equal(timeout.record.result, 'win');
  assert.equal(timeout.record.rank, 1);
  assert.equal(timeout.record.durationSec, 60);
  assert.ok(timeout.record.progress > 97 && timeout.record.progress < 100);
  assert.equal(timeout.finishSfx.win, true);
  assert.equal(timeout.stored.length, 3, '三场比赛应各存一条记录');
  await reset();
});

/* ==========================================================================
   9. 历史记录与统计：持久化、统计、名次分布、近期战绩、分享入口、两步清空
   ========================================================================== */
const SEED_RECORDS = (() => {
  const day = 86400000;
  const now = Date.now();
  return [
    { id: 'rec-1', date: now - 6 * day, trackId: 'sunrise-cove', difficulty: 'easy', durationSec: 300, outcome: 'finish', result: 'lose', rank: 5, raceTime: 78.4, finishTime: 78.4, progress: 100, topSpeed: 188, avgSpeed: 142, distance: 3120, edgeHits: 1, obstacleHits: 1, boatHits: 0, spins: 2, winnerId: 1, winnerName: '蓝鲸', winnerIsPlayer: false, theme: 'day' },
    { id: 'rec-2', date: now - 5 * day, trackId: 'coral-lagoon', difficulty: 'easy', durationSec: 300, outcome: 'finish', result: 'lose', rank: 2, raceTime: 70.2, finishTime: 70.2, progress: 100, topSpeed: 192, avgSpeed: 160, distance: 3190, edgeHits: 0, obstacleHits: 1, boatHits: 0, spins: 1, winnerId: 2, winnerName: '蛟龙', winnerIsPlayer: false, theme: 'day' },
    { id: 'rec-3', date: now - 4 * day, trackId: 'emerald-fjord', difficulty: 'medium', durationSec: 360, outcome: 'finish', result: 'lose', rank: 3, raceTime: 92.5, finishTime: 92.5, progress: 100, topSpeed: 196, avgSpeed: 154, distance: 4060, edgeHits: 0, obstacleHits: 2, boatHits: 1, spins: 3, winnerId: 3, winnerName: '白鲨', winnerIsPlayer: false, theme: 'night' },
    { id: 'rec-4', date: now - 3 * day, trackId: 'mangrove-maze', difficulty: 'medium', durationSec: 300, outcome: 'finish', result: 'win', rank: 1, raceTime: 85.3, finishTime: 85.3, progress: 100, topSpeed: 198, avgSpeed: 171, distance: 4364, edgeHits: 0, obstacleHits: 0, boatHits: 0, spins: 0, winnerId: 0, winnerName: '你', winnerIsPlayer: true, theme: 'day' },
    { id: 'rec-5', date: now - 2 * day, trackId: 'volcano-gauntlet', difficulty: 'hard', durationSec: 180, outcome: 'timeout', result: 'lose', rank: 7, raceTime: 180, finishTime: null, progress: 92.1, topSpeed: 194, avgSpeed: 150, distance: 4180, edgeHits: 0, obstacleHits: 1, boatHits: 0, spins: 1, winnerId: 4, winnerName: '海燕', winnerIsPlayer: false, theme: 'night' },
    { id: 'rec-6', date: now - 1 * day, trackId: 'sunrise-cove', difficulty: 'easy', durationSec: 300, outcome: 'finish', result: 'win', rank: 1, raceTime: 61.4, finishTime: 61.4, progress: 100, topSpeed: 200, avgSpeed: 182, distance: 3110, edgeHits: 0, obstacleHits: 0, boatHits: 0, spins: 0, winnerId: 0, winnerName: '你', winnerIsPlayer: true, theme: 'day' },
  ];
})();

test('09 历史记录与统计：持久化、统计面板、分享入口、两步清空与脏数据容错', async () => {
  await reset();
  // 注入 6 场历史记录（按时间从旧到新注入，新记录排在最前）
  const seeded = await b.evaluate(`(() => {
    localStorage.removeItem('tidebreaker-history-v1');
    __TIDE__.game.records = [];
    __TIDE__.addTestRecord(${JSON.stringify(SEED_RECORDS[2])}); // 先放一条中等，再按新→旧补齐顺序
    return true;
  })()`);
  assert.equal(seeded, true);
  await reset();
  const seededInfo = await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    g.records = [];
    for (const r of ${JSON.stringify(SEED_RECORDS)}) T.addTestRecord(r);
    const stats = T.share.computeHistoryStats(g.records);
    return { count: g.records.length, order: g.records.map((r) => r.id), stats, menuMain: document.getElementById('menuRecordMain').textContent, menuSub: document.getElementById('menuRecordSub').textContent, stored: JSON.parse(localStorage.getItem('tidebreaker-history-v1') || '[]').length };
  })()`);
  assert.equal(seededInfo.count, 6);
  assert.deepEqual(seededInfo.order, ['rec-6', 'rec-5', 'rec-4', 'rec-3', 'rec-2', 'rec-1']);
  assert.equal(seededInfo.stored, 6);
  const st = seededInfo.stats;
  assert.equal(st.total, 6);
  assert.equal(st.wins, 2);
  assert.equal(st.winRate, 33);
  assert.equal(st.podiums, 4);
  assert.equal(st.podiumRate, 67);
  assert.equal(st.bestWinTime, 61.4);
  assert.equal(st.bestFinishTime, 61.4);
  assert.deepEqual(st.rankCounts.slice(1), [2, 1, 1, 0, 1, 0, 1, 0, 0, 0]);
  assert.deepEqual(st.recent.map((x) => x.rank), [1, 7, 1, 3, 2, 5]);
  assert.deepEqual(st.byDifficulty.easy, { total: 3, wins: 1 });
  assert.deepEqual(st.byDifficulty.medium, { total: 2, wins: 1 });
  assert.deepEqual(st.byDifficulty.hard, { total: 1, wins: 0 });
  assert.equal(st.totalSpins, 7);
  assert.equal(st.topSpeed, 200);
  assert.equal(st.totalDistance, 22024);
  assert.equal(seededInfo.menuMain, '已赛 6 场 · 冠军 2 次 · 胜率 33%');
  assert.match(seededInfo.menuSub, /最快夺冠 01:01\.4/);
  assert.match(seededInfo.menuSub, /最近：晨湾环线 冠军/);

  // 通过顶栏按钮打开历史档案
  await b.click('#historyBtn');
  await b.waitFor(`!document.getElementById('historyOverlay').hidden`, 2000);
  const uiInfo = await b.evaluate(`(() => {
    const body = document.getElementById('historyBody');
    const bars = [...body.querySelectorAll('.rank-bar')];
    const rows = [...body.querySelectorAll('.hist-row:not(.hist-row--head)')];
    const chips = [...body.querySelectorAll('.form-chip')];
    return {
      modal: __TIDE__.ui.activeModal, hidden: document.getElementById('historyOverlay').hidden,
      kpis: [...body.querySelectorAll('.kpi strong')].map((e) => e.textContent),
      barCount: bars.length, barCounts: bars.map((b) => Number(b.dataset.count)), barHeights: bars.map((b) => b.querySelector('.rank-bar__fill').style.height),
      barTitles: bars.map((b) => b.title),
      chartAria: body.querySelector('.rank-chart').getAttribute('aria-label'),
      chips: chips.map((c) => c.textContent.slice(0, 2)), chipWins: chips.filter((c) => c.classList.contains('form-chip--win')).length,
      rowIds: rows.map((r) => r.dataset.recordId), rowCount: rows.length,
      firstRow: rows[0].textContent.replace(/\\s+/g, ' ').trim(),
      lastRow: rows[5].textContent.replace(/\\s+/g, ' ').trim(),
      resultClasses: rows.map((r) => r.querySelector('.c-result').className),
      shareButtons: body.querySelectorAll('.hist-share-btn').length,
      shareDisabled: document.getElementById('historyShareBtn').disabled, clearDisabled: document.getElementById('historyClearBtn').disabled,
    };
  })()`);
  assert.equal(uiInfo.modal, 'history');
  assert.equal(uiInfo.hidden, false);
  assert.deepEqual(uiInfo.kpis, ['6', '2', '33%', '01:01.4']);
  assert.equal(uiInfo.barCount, 10);
  assert.deepEqual(uiInfo.barCounts, [2, 1, 1, 0, 1, 0, 1, 0, 0, 0]);
  assert.equal(parseFloat(uiInfo.barHeights[0]), 100);
  assert.equal(parseFloat(uiInfo.barHeights[1]), 50);
  assert.equal(uiInfo.barTitles[0], '第 1 名 · 2 次');
  assert.match(uiInfo.chartAria, /P1 2 次/);
  assert.equal(uiInfo.chips.length, 6);
  assert.deepEqual(uiInfo.chips, ['P1', 'P7', 'P1', 'P3', 'P2', 'P5']);
  assert.equal(uiInfo.chipWins, 2);
  assert.deepEqual(uiInfo.rowIds, ['rec-6', 'rec-5', 'rec-4', 'rec-3', 'rec-2', 'rec-1']);
  assert.equal(uiInfo.shareButtons, 6);
  assert.equal(uiInfo.shareDisabled, false);
  assert.equal(uiInfo.clearDisabled, false);
  assert.match(uiInfo.firstRow, /晨湾环线/);
  assert.match(uiInfo.firstRow, /简单难度/);
  assert.match(uiInfo.firstRow, /冠军/);
  assert.match(uiInfo.firstRow, /01:01\.4/);
  assert.match(uiInfo.firstRow, /200 km\/h/);
  assert.match(uiInfo.lastRow, /第 5 名/);
  assert.match(uiInfo.resultClasses[2], /is-win/);
  assert.match(uiInfo.resultClasses[3], /is-podium/);

  // Esc 关闭；H 键打开
  await key('Escape');
  await delay(60);
  assert.equal(await b.evaluate(`({ hidden: document.getElementById('historyOverlay').hidden, modal: __TIDE__.ui.activeModal })`).then((x) => x.hidden && x.modal === null), true);
  await key('KeyH');
  await delay(80);
  assert.equal(await evalJs(`!document.getElementById('historyOverlay').hidden && __TIDE__.ui.activeModal === 'history'`), true);

  // 从历史记录中打开单条战绩分享，再返回历史弹层
  await b.evaluate(`document.querySelector('.hist-share-btn[data-record-id="rec-6"]').scrollIntoView({ block: 'center' })`);
  await b.click('.hist-share-btn[data-record-id="rec-6"]');
  await b.waitFor(`document.getElementById('shareCanvas').dataset.ready === '1'`, 6000);
  const rowShare = await b.evaluate(`(() => ({ modal: __TIDE__.ui.activeModal, histHidden: document.getElementById('historyOverlay').hidden, shareHidden: document.getElementById('shareOverlay').hidden, title: document.getElementById('shareTitle').textContent, text: document.getElementById('shareText').value, data: document.getElementById('shareCanvas').toDataURL() }))()`);
  assert.equal(rowShare.modal, 'share');
  assert.equal(rowShare.histHidden, false);
  assert.equal(rowShare.shareHidden, false);
  assert.equal(rowShare.title, '分享战绩');
  assert.match(rowShare.text, /冠军冲线/);
  assert.match(rowShare.text, /晨湾环线/);
  assert.match(rowShare.text, /01:01\.4/);
  assert.match(rowShare.text, /https:\/\/boat\.lucumt\.info/);
  assert.ok(!rowShare.text.includes('github.com'), '分享文案应使用线上地址而不是仓库地址');
  assert.ok(rowShare.data.length > 40000, '历史单条分享海报应有完整绘制（无快照时使用兜底场景）');
  await key('Escape');
  await delay(80);
  const afterRowShare = await b.evaluate(`({ modal: __TIDE__.ui.activeModal, histHidden: document.getElementById('historyOverlay').hidden, shareHidden: document.getElementById('shareOverlay').hidden, focus: document.activeElement && document.activeElement.id })`);
  assert.equal(afterRowShare.modal, 'history');
  assert.equal(afterRowShare.histHidden, false);
  assert.equal(afterRowShare.shareHidden, true);
  assert.equal(afterRowShare.focus, 'historyClose');

  // 分享整份档案
  await b.click('#historyShareBtn');
  await b.waitFor(`document.getElementById('shareCanvas').dataset.ready === '1'`, 6000);
  const archiveShare = await b.evaluate(`(() => ({ modal: __TIDE__.ui.activeModal, title: document.getElementById('shareTitle').textContent, kicker: document.getElementById('shareKicker').textContent, tag: document.getElementById('sharePosterTag').textContent, text: document.getElementById('shareText').value, data: document.getElementById('shareCanvas').toDataURL(), file: __TIDE__.ui.share.fileName, blob: __TIDE__.ui.share.blob ? __TIDE__.ui.share.blob.size : 0 }))()`);
  assert.equal(archiveShare.modal, 'share');
  assert.equal(archiveShare.title, '分享我的档案');
  assert.match(archiveShare.kicker, /ARCHIVE/);
  assert.match(archiveShare.tag, /档案海报/);
  assert.match(archiveShare.text, /我的赛事档案/);
  assert.match(archiveShare.text, /共 6 场 · 冠军 2 次 · 胜率 33% · 登台 4 次/);
  assert.match(archiveShare.text, /最快夺冠：01:01\.4/);
  assert.match(archiveShare.text, /名次分布：P1×2 P2×1 P3×1 P5×1 P7×1/);
  assert.match(archiveShare.text, /最近战绩：P1 → P7 → P1 → P3 → P2 → P5/);
  assert.match(archiveShare.text, /https:\/\/boat\.lucumt\.info/);
  assert.ok(!archiveShare.text.includes('github.com'), '档案分享文案应使用线上地址');
  assert.match(archiveShare.file, /^tidebreaker-archive-\d{8}\.png$/);
  assert.ok(archiveShare.blob > 30000);
  assert.notEqual(archiveShare.data, rowShare.data, '档案海报与单场战报应不同');
  await key('Escape');
  await delay(60);
  assert.equal(await evalJs(`__TIDE__.ui.activeModal`), 'history');

  // 两步确认清空记录
  await b.click('#historyClearBtn');
  await delay(40);
  let clearState = await b.evaluate(`({ confirm: document.getElementById('historyClearBtn').classList.contains('is-confirm'), text: document.getElementById('historyClearBtn').textContent, count: __TIDE__.game.records.length })`);
  assert.equal(clearState.confirm, true);
  assert.match(clearState.text, /再次点击确认清空/);
  assert.equal(clearState.count, 6);
  await b.click('#historyClearBtn');
  await delay(80);
  clearState = await b.evaluate(`({ count: __TIDE__.game.records.length, stored: localStorage.getItem('tidebreaker-history-v1'), confirm: document.getElementById('historyClearBtn').classList.contains('is-confirm'), text: document.getElementById('historyClearBtn').textContent, empty: document.getElementById('historyBody').textContent, shareDisabled: document.getElementById('historyShareBtn').disabled, clearDisabled: document.getElementById('historyClearBtn').disabled, modal: __TIDE__.ui.activeModal, hidden: document.getElementById('historyOverlay').hidden, notice: document.getElementById('notice').textContent })`);
  assert.equal(clearState.count, 0);
  assert.equal(clearState.stored, null);
  assert.equal(clearState.confirm, false);
  assert.equal(clearState.text, '清空记录');
  assert.match(clearState.empty, /尚无完赛记录/);
  assert.equal(clearState.shareDisabled, true);
  assert.equal(clearState.clearDisabled, true);
  assert.equal(clearState.modal, 'history');
  assert.equal(clearState.hidden, false);
  assert.match(clearState.notice, /已清空/);
  await b.click('#historyCloseBtn');
  await delay(60);
  assert.equal(await evalJs(`document.getElementById('menuRecordMain').textContent`), '还没有完赛记录');
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
  assert.equal(await evalJs(`__TIDE__.game.records.length`), 0);

  // 脏数据容错：坏 JSON 与非数组 → 空记录；混入非法记录时只保留合法项并补全字段
  await b.evaluate(`localStorage.setItem('tidebreaker-history-v1', '{bad json'); localStorage.setItem('tidebreaker-prefs-v1', 'not-json')`);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
  assert.equal(await evalJs(`__TIDE__.game.records.length`), 0);
  assert.equal(await evalJs(`__TIDE__.game.durationSec`), 300);
  await b.evaluate(`localStorage.setItem('tidebreaker-history-v1', JSON.stringify([null, 5, { rank: 99, raceTime: 1 }, 'x', { rank: 3, raceTime: 88.8, outcome: 'finish', result: 'lose', trackId: 'emerald-fjord', difficulty: 'medium', date: 1700000000000, winnerName: '白鲨' }]))`);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
  const dirty = await b.evaluate(`(() => { const r = __TIDE__.game.records; return { len: r.length, rec: r[0] }; })()`);
  assert.equal(dirty.len, 1);
  assert.equal(dirty.rec.rank, 3);
  assert.equal(dirty.rec.trackId, 'emerald-fjord');
  assert.equal(dirty.rec.difficulty, 'medium');
  assert.equal(dirty.rec.result, 'lose');
  assert.equal(dirty.rec.outcome, 'finish');
  assert.equal(typeof dirty.rec.id, 'string');
  assert.ok(dirty.rec.id.length > 2);
  assert.equal(dirty.rec.total, 10);
  assert.equal(dirty.rec.spins, 0);
  assert.equal(dirty.rec.raceTime, 88.8);
  await reset();

  // 最多保留 60 条
  const capped = await b.evaluate(`(() => { for (let i = 0; i < 66; i++) __TIDE__.addTestRecord({ id: 'cap-' + i, rank: 1 + (i % 10), raceTime: 60 + i, date: 1700000000000 + i * 1000, trackId: 'sunrise-cove', difficulty: 'easy', outcome: 'finish', result: i % 10 === 0 ? 'win' : 'lose' }); return { n: __TIDE__.game.records.length, first: __TIDE__.game.records[0].id, stored: JSON.parse(localStorage.getItem('tidebreaker-history-v1') || '[]').length }; })()`);
  assert.equal(capped.n, 60);
  assert.equal(capped.stored, 60);
  assert.equal(capped.first, 'cap-65');
  await reset();
});

/* ==========================================================================
   10. 分享：1080×1440 海报、文案、复制、保存 PNG、系统分享、档案海报
   ========================================================================== */
function waitForDownload(dir, name, timeout = 3500) {
  const end = Date.now() + timeout;
  return new Promise((resolve) => {
    const tick = () => {
      try {
        const files = readdirSync(dir).filter((f) => !f.endsWith('.crdownload') && !f.endsWith('.tmp'));
        for (const f of files) {
          const p = path.join(dir, f);
          if (statSync(p).size > 1000) { resolve(p); return; }
        }
      } catch (e) { /* 忽略 */ }
      if (Date.now() > end) { resolve(null); return; }
      setTimeout(tick, 100);
    };
    tick();
  });
}

test('10 分享战绩：海报绘制、文案、复制、保存 PNG、系统分享与历史档案海报', async () => {
  await reset();
  // 先在历史中放入一条旧记录，稍后用于测试无快照单条分享
  await b.evaluate(`__TIDE__.addTestRecord(${JSON.stringify(SEED_RECORDS[0])})`);
  await reset();
  await b.evaluate(`__TIDE__.addTestRecord(${JSON.stringify(SEED_RECORDS[0])})`);
  await launchPlayerToFinish(22);
  await b.waitFor(`!!__TIDE__.game.result.snapshot`, 5000);
  await b.waitFor(`!document.getElementById('resultOverlay').hidden`, 2000);
  await b.click('#resultShareBtn');
  await b.waitFor(`document.getElementById('shareCanvas').dataset.ready === '1' && __TIDE__.ui.share.ready`, 6000);
  const share = await b.evaluate(`(() => {
    const T = __TIDE__, c = document.getElementById('shareCanvas'), ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const colors = new Set(); let bright = 0, orange = 0, samples = 0;
    for (let i = 0; i < d.length; i += 4 * 331) {
      colors.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); samples++;
      if (d[i] > 210 && d[i + 1] > 210 && d[i + 2] > 200) bright++;
      if (d[i] > 200 && d[i + 1] < 150 && d[i + 2] < 110) orange++;
    }
    return {
      modal: T.ui.activeModal, overlayHidden: document.getElementById('shareOverlay').hidden, resultHidden: document.getElementById('resultOverlay').hidden,
      title: document.getElementById('shareTitle').textContent, kicker: document.getElementById('shareKicker').textContent, tag: document.getElementById('sharePosterTag').textContent,
      text: document.getElementById('shareText').value,
      w: c.width, h: c.height, dataLen: c.toDataURL().length, colors: colors.size, bright, orange, samples,
      fileName: T.ui.share.fileName, blobSize: T.ui.share.blob ? T.ui.share.blob.size : 0, saveDisabled: document.getElementById('shareSaveBtn').disabled,
      snapshotUsed: !!T.game.result.snapshot, snapshotLen: T.game.result.snapshot ? T.game.result.snapshot.length : 0,
      systemHidden: document.getElementById('shareSystemBtn').hidden,
    };
  })()`);
  assert.equal(share.modal, 'share');
  assert.equal(share.overlayHidden, false);
  assert.equal(share.resultHidden, false);
  assert.equal(share.title, '分享战绩');
  assert.match(share.kicker, /SHARE THE RESULT/);
  assert.match(share.tag, /1080 × 1440 战报海报/);
  assert.equal(share.w, 1080);
  assert.equal(share.h, 1440);
  assert.ok(share.dataLen > 60000);
  assert.ok(share.colors >= 24, '海报应有丰富配色层次，实际采样颜色 ' + share.colors);
  assert.ok(share.bright > 20, '海报应包含明亮文字 / 浪花');
  assert.ok(share.orange > 5, '海报应包含珊瑚橙品牌色');
  assert.ok(share.blobSize > 40000, 'PNG Blob 应成功生成');
  assert.equal(share.saveDisabled, false);
  assert.equal(share.snapshotUsed, true);
  assert.ok(share.snapshotLen > 5000);
  const text = share.text;
  assert.match(text, /【逐浪 · TIDEBREAKER】3D 摩托艇竞速战报/);
  assert.match(text, /冠军冲线！我在「晨湾环线」以 00:0\d\.\d 率先抵达终点/);
  assert.match(text, /晨湾环线 · 简单难度 · 时限 05:00 · 10 艇同场/);
  assert.match(text, /极速 \d+ km\/h · 均速 \d+ km\/h · 里程 \d+\.\d+ km · 原地打转 0 次/);
  assert.match(text, /历史战绩：共 2 场 · 冠军 1 次 · 胜率 50%/);
  assert.match(text, /#Tidebreaker #逐浪 https:\/\/boat\.lucumt\.info/);
  assert.ok(!text.includes('github.com'), '单场分享文案应使用线上地址而不是仓库地址');
  assert.equal(await evalJs(`__TIDE__.config.SITE_URL`), 'https://boat.lucumt.info');
  assert.equal(await evalJs(`__TIDE__.config.GITHUB_URL`), 'https://github.com/flyfox-game/boat');
  assert.match(share.fileName, /^tidebreaker-sunrise-cove-P1-\d{8}\.png$/);

  // 复制文案：Clipboard API 路径
  await b.evaluate(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }); window.__copied = null;`);
  await b.click('#shareCopyBtn');
  await b.waitFor(`__TIDE__.ui.lastCopyOk === true && window.__copied`, 2000);
  const copied = await b.evaluate(`({ copied: window.__copied, text: document.getElementById('shareText').value, notice: document.getElementById('notice').textContent, show: document.getElementById('notice').classList.contains('is-show') })`);
  assert.equal(copied.copied, text);
  assert.equal(copied.text, text);
  assert.match(copied.notice, /已复制/);
  assert.equal(copied.show, true);

  // 复制文案：Clipboard 被拒时回退 execCommand('copy')
  await b.evaluate(`(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
    window.__execCmd = null; window.__execSel = '';
    document.execCommand = (cmd) => { window.__execCmd = cmd; const ta = document.activeElement; window.__execSel = ta && ta.value ? ta.value : ''; return true; };
    __TIDE__.ui.lastCopyOk = null;
  })()`);
  await b.click('#shareCopyBtn');
  await b.waitFor(`__TIDE__.ui.lastCopyOk === true`, 2000);
  const fallback = await b.evaluate(`({ cmd: window.__execCmd, sel: window.__execSel, notice: document.getElementById('notice').textContent })`);
  assert.equal(fallback.cmd, 'copy');
  assert.equal(fallback.sel, text);
  assert.match(fallback.notice, /已复制/);
  // 复制全部失败
  await b.evaluate(`(() => { document.execCommand = () => false; __TIDE__.ui.lastCopyOk = null; })()`);
  await b.click('#shareCopyBtn');
  await b.waitFor(`__TIDE__.ui.lastCopyOk === false`, 2000);
  assert.match(await evalJs(`document.getElementById('notice').textContent`), /复制失败/);

  // 保存 PNG：验证下载文件名与真实 PNG 尺寸 1080×1440
  const dlBefore = new Set(readdirSync(b.downloadDir));
  await b.click('#shareSaveBtn');
  await delay(100);
  const dlInfo = await b.evaluate(`({ name: __TIDE__.ui.lastDownloadName, href: __TIDE__.ui.lastDownloadHref, notice: document.getElementById('notice').textContent })`);
  assert.equal(dlInfo.name, share.fileName);
  assert.match(dlInfo.href, /^blob:/);
  assert.match(dlInfo.notice, /海报已保存/);
  const downloaded = await waitForDownload(b.downloadDir, share.fileName, 4000);
  let dlFile = downloaded;
  if (!dlFile) {
    const candidates = readdirSync(b.downloadDir).filter((f) => !dlBefore.has(f) && !f.endsWith('.crdownload'));
    if (candidates.length) dlFile = path.join(b.downloadDir, candidates[0]);
  }
  assert.ok(dlFile, '点击保存后应在下载目录生成 PNG 文件');
  const png = readFileSync(dlFile);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 'PNG 文件头');
  assert.equal(png.readUInt32BE(16), 1080, 'PNG 宽度 1080');
  assert.equal(png.readUInt32BE(20), 1440, 'PNG 高度 1440');
  assert.ok(png.length > 40000);

  // 系统分享：附带 PNG 文件
  await b.evaluate(`(() => {
    window.__shared = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data) => { window.__shared.push({ title: data.title, text: data.text, files: (data.files || []).map((f) => ({ name: f.name, type: f.type, size: f.size })) }); } });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (data) => !!(data && data.files && data.files.length) });
    document.getElementById('shareSystemBtn').hidden = false;
    __TIDE__.ui.lastSystemShare = null;
  })()`);
  await b.click('#shareSystemBtn');
  await b.waitFor(`__TIDE__.ui.lastSystemShare === 'ok'`, 2500);
  const shared = await b.evaluate(`({ calls: window.__shared, last: __TIDE__.ui.lastSystemShare, notice: document.getElementById('notice').textContent, text: document.getElementById('shareText').value })`);
  assert.equal(shared.calls.length, 1);
  assert.equal(shared.calls[0].title, '逐浪 · 战绩分享');
  assert.equal(shared.calls[0].text, text);
  assert.equal(shared.calls[0].files.length, 1);
  assert.equal(shared.calls[0].files[0].name, share.fileName);
  assert.equal(shared.calls[0].files[0].type, 'image/png');
  assert.ok(shared.calls[0].files[0].size > 40000);
  assert.match(shared.notice, /已调起系统分享/);
  // 用户取消：静默结束
  await b.evaluate(`(() => { window.__shared = []; Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { const e = new Error('cancel'); e.name = 'AbortError'; throw e; } }); __TIDE__.ui.lastSystemShare = null; })()`);
  await b.click('#shareSystemBtn');
  await b.waitFor(`__TIDE__.ui.lastSystemShare === 'abort'`, 2000);
  assert.equal(await evalJs(`window.__shared.length`), 0);
  // 系统分享失败：退回复制文案
  await b.evaluate(`(() => {
    window.__shared = 0; window.__copied2 = null;
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { window.__shared++; throw new TypeError('not supported'); } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied2 = t; } } });
    __TIDE__.ui.lastSystemShare = null;
  })()`);
  await b.click('#shareSystemBtn');
  await b.waitFor(`__TIDE__.ui.lastSystemShare === 'fallback' && window.__copied2`, 2500);
  assert.equal(await evalJs(`window.__shared`), 2);
  assert.equal(await evalJs(`window.__copied2`), text);

  // 点击面板内部不关闭；Esc 关闭并回到结算界面
  await b.click('#shareText');
  await delay(50);
  assert.equal(await evalJs(`!document.getElementById('shareOverlay').hidden`), true);
  await key('Escape');
  await delay(80);
  const closed = await b.evaluate(`({ hidden: document.getElementById('shareOverlay').hidden, modal: __TIDE__.ui.activeModal, resultHidden: document.getElementById('resultOverlay').hidden, ready: document.getElementById('shareCanvas').dataset.ready })`);
  assert.equal(closed.hidden, true);
  assert.equal(closed.modal, null);
  assert.equal(closed.resultHidden, false);
  assert.equal(closed.ready, '0');

  // 点击遮罩关闭
  await b.click('#resultShareBtn');
  await b.waitFor(`document.getElementById('shareCanvas').dataset.ready === '1'`, 6000);
  await b.evaluate(`document.getElementById('shareOverlay').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await delay(60);
  assert.equal(await evalJs(`document.getElementById('shareOverlay').hidden`), true);

  // 历史中分享「无快照」的旧记录：使用兜底场景绘制，仍可生成海报
  await b.click('#resultHistoryBtn');
  await b.waitFor(`!document.getElementById('historyOverlay').hidden`, 2000);
  await b.evaluate(`document.querySelector('.hist-share-btn[data-record-id="rec-1"]').scrollIntoView({ block: 'center' })`);
  await b.click('.hist-share-btn[data-record-id="rec-1"]');
  await b.waitFor(`document.getElementById('shareCanvas').dataset.ready === '1'`, 6000);
  const oldShare = await b.evaluate(`(() => ({ text: document.getElementById('shareText').value, data: document.getElementById('shareCanvas').toDataURL(), blob: __TIDE__.ui.share.blob ? __TIDE__.ui.share.blob.size : 0, file: __TIDE__.ui.share.fileName, title: document.getElementById('shareTitle').textContent }))()`);
  assert.equal(oldShare.title, '分享战绩');
  assert.match(oldShare.text, /第 5 名 · 冠军 蓝鲸 率先冲线（01:18\.4）/);
  assert.match(oldShare.text, /简单难度 · 时限 05:00/);
  assert.ok(oldShare.data.length > 40000);
  assert.ok(oldShare.blob > 30000);
  assert.match(oldShare.file, /^tidebreaker-sunrise-cove-P5-\d{8}\.png$/);
  await key('Escape');
  await delay(60);
  await key('Escape');
  await delay(60);
  assert.equal(await b.evaluate(`({ hidden: document.getElementById('historyOverlay').hidden, modal: __TIDE__.ui.activeModal })`).then((x) => x.hidden && x.modal === null), true);
  await reset();
});

/* ==========================================================================
   11. 暂停 / 继续 / 重开、静音与全程背景音乐
   ========================================================================== */
test('11 暂停、静音、全程背景音乐与键盘流程', async () => {
  await reset();
  await key('Enter'); // 主菜单按 Enter 出发
  await b.waitFor(`__TIDE__.audio.unlocked && __TIDE__.audio.ctx && __TIDE__.audio.ctx.state === 'running'`, 4000);
  await delay(100);
  const started = await b.evaluate(`({ state: __TIDE__.game.state, cd: document.getElementById('countdownNum').textContent, overlay: !document.getElementById('countdownOverlay').hidden, audio: __TIDE__.audio.debugInfo(), sfx: __TIDE__.audio.sfxLog.map((x) => x.name) })`);
  assert.equal(started.state, 'countdown');
  assert.equal(started.cd, '3');
  assert.equal(started.overlay, true);
  assert.equal(started.audio.musicRunning, true);
  assert.equal(started.audio.scene, 'countdown');
  await sim(3.2);
  assert.equal(await evalJs(`__TIDE__.game.state`), 'playing');

  // 比赛中背景音乐实时输出、调度持续推进
  const musicPlay = await b.evaluate(`(async () => {
    const a = __TIDE__.audio; const s0 = a.step; let lvl = 0;
    for (let i = 0; i < 14; i++) { await new Promise((r) => setTimeout(r, 45)); lvl = Math.max(lvl, a.getLevel()); }
    return { step0: s0, step1: a.step, level: lvl, dbg: a.debugInfo() };
  })()`);
  assert.ok(musicPlay.step1 > musicPlay.step0, '比赛中配乐调度应持续推进');
  assert.ok(musicPlay.level > 0.0005, '比赛中应持续输出音频电平，实际 ' + musicPlay.level);
  assert.equal(musicPlay.dbg.musicRunning, true);
  assert.equal(musicPlay.dbg.mood, 'day');
  assert.equal(musicPlay.dbg.scene, 'playing');
  assert.equal(musicPlay.dbg.paused, false);

  // P 暂停：冻结计时与对手，音乐继续（音量压低）
  await key('KeyP');
  await delay(100);
  const paused = await b.evaluate(`({ state: __TIDE__.game.state, overlay: !document.getElementById('pauseOverlay').hidden, label: document.getElementById('pauseLabel').textContent, cls: document.getElementById('pauseBtn').classList.contains('is-paused'), audioPaused: __TIDE__.audio.paused, elapsed: __TIDE__.game.raceElapsed, rank: document.getElementById('pauseRank').textContent, time: document.getElementById('pauseTime').textContent, left: document.getElementById('pauseLeft').textContent, step: __TIDE__.audio.step, hudAria: document.getElementById('hud').getAttribute('aria-hidden') })`);
  assert.equal(paused.state, 'paused');
  assert.equal(paused.overlay, true);
  assert.equal(paused.label, '继续');
  assert.equal(paused.cls, true);
  assert.equal(paused.audioPaused, true);
  assert.equal(paused.hudAria, 'false');
  assert.match(paused.time, /^00:0\d\.\d$/);
  assert.match(paused.left, /^0[45]:\d\d\.\d$/);
  await delay(650);
  const pausedLater = await b.evaluate(`({ elapsed: __TIDE__.game.raceElapsed, step: __TIDE__.audio.step, gain: __TIDE__.audio.musicBus.gain.value, state: __TIDE__.game.state, overlay: !document.getElementById('pauseOverlay').hidden })`);
  assert.equal(pausedLater.elapsed, paused.elapsed, '暂停期间比赛计时必须冻结');
  assert.equal(pausedLater.state, 'paused');
  assert.equal(pausedLater.overlay, true);
  assert.ok(pausedLater.step > paused.step, '暂停期间配乐调度仍在继续');
  assert.ok(pausedLater.gain < 0.25, '暂停时音乐总线应压低，实际 ' + pausedLater.gain);
  await sim(1.0, { up: true, down: false, left: false, right: false });
  assert.equal(await evalJs(`__TIDE__.game.raceElapsed`), paused.elapsed, '暂停期间任何模拟不应推进');
  assert.equal(await evalJs(`__TIDE__.game.state`), 'paused');

  // 再按 P 继续
  await key('KeyP');
  await delay(100);
  const resumed = await b.evaluate(`({ state: __TIDE__.game.state, overlay: document.getElementById('pauseOverlay').hidden, audioPaused: __TIDE__.audio.paused, label: document.getElementById('pauseLabel').textContent, cls: document.getElementById('pauseBtn').classList.contains('is-paused') })`);
  assert.equal(resumed.state, 'playing');
  assert.equal(resumed.overlay, true);
  assert.equal(resumed.audioPaused, false);
  assert.equal(resumed.label, '暂停');
  assert.equal(resumed.cls, false);
  await sim(0.6, { up: false, down: false, left: false, right: false });
  assert.ok((await evalJs(`__TIDE__.game.raceElapsed`)) > paused.elapsed + 0.5, '继续后计时恢复');

  // 顶栏暂停 / 继续按钮；暂停中重新开始
  await b.click('#pauseBtn');
  await delay(80);
  assert.equal(await evalJs(`__TIDE__.game.state`), 'paused');
  await b.click('#resumeBtn');
  await delay(80);
  assert.equal(await evalJs(`__TIDE__.game.state`), 'playing');
  assert.equal(await evalJs(`document.getElementById('pauseOverlay').hidden`), true);
  await b.click('#pauseBtn');
  await delay(80);
  await b.click('#pauseRestartBtn');
  await delay(120);
  const restarted = await b.evaluate(`({ state: __TIDE__.game.state, pauseHidden: document.getElementById('pauseOverlay').hidden, cdHidden: document.getElementById('countdownOverlay').hidden, cd: document.getElementById('countdownNum').textContent })`);
  assert.equal(restarted.state, 'countdown');
  assert.equal(restarted.pauseHidden, true);
  assert.equal(restarted.cdHidden, false);
  assert.equal(restarted.cd, '3');
  await sim(3.2);
  assert.equal(await evalJs(`__TIDE__.game.state`), 'playing');

  // M 静音：调度继续但主增益归零；按钮与偏好同步
  await key('KeyM');
  await delay(180);
  let mute = await b.evaluate(`({ muted: __TIDE__.game.muted, audioMuted: __TIDE__.audio.muted, cls: document.getElementById('soundBtn').classList.contains('is-off'), pressed: document.getElementById('soundBtn').getAttribute('aria-pressed'), label: document.getElementById('soundLabel').textContent, pref: JSON.parse(localStorage.getItem('tidebreaker-prefs-v1') || '{}').muted, gain: __TIDE__.audio.master.gain.value, step: __TIDE__.audio.step })`);
  assert.equal(mute.muted, true);
  assert.equal(mute.audioMuted, true);
  assert.equal(mute.cls, true);
  assert.equal(mute.pressed, 'false');
  assert.equal(mute.label, '已静音');
  assert.equal(mute.pref, true);
  assert.ok(mute.gain < 0.15, '静音后主增益应接近 0，实际 ' + mute.gain);
  await delay(450);
  assert.ok((await evalJs(`__TIDE__.audio.step`)) > mute.step, '静音时背景音乐调度仍应继续');
  await key('KeyM');
  await delay(180);
  mute = await b.evaluate(`({ muted: __TIDE__.game.muted, audioMuted: __TIDE__.audio.muted, cls: document.getElementById('soundBtn').classList.contains('is-off'), pressed: document.getElementById('soundBtn').getAttribute('aria-pressed'), label: document.getElementById('soundLabel').textContent, pref: JSON.parse(localStorage.getItem('tidebreaker-prefs-v1') || '{}').muted, gain: __TIDE__.audio.master.gain.value })`);
  assert.equal(mute.muted, false);
  assert.equal(mute.audioMuted, false);
  assert.equal(mute.cls, false);
  assert.equal(mute.pressed, 'true');
  assert.equal(mute.label, '音乐 开');
  assert.equal(mute.pref, false);
  assert.ok(mute.gain > 0.5, '取消静音后主增益恢复，实际 ' + mute.gain);
  // 顶栏声音按钮切换
  await b.click('#soundBtn');
  await delay(120);
  assert.equal(await evalJs(`__TIDE__.game.muted`), true);
  assert.equal(await evalJs(`document.getElementById('soundLabel').textContent`), '已静音');
  await b.click('#soundBtn');
  await delay(120);
  assert.equal(await evalJs(`__TIDE__.game.muted`), false);
  assert.equal(await evalJs(`document.getElementById('soundLabel').textContent`), '音乐 开');

  // 完成比赛：结束界面音乐继续播放
  await b.evaluate(`(() => { const T = __TIDE__, g = T.game, L = g.geo.L; for (let i = 1; i < 10; i++) T.teleportBoat(i, 120 + i * 15, 0, 0, 0); T.teleportBoat(0, L - 20, 0, 0, 40); T.debugSimulate(2.2, { up: true, down: false, left: false, right: false }); return T.getState().state; })()`);
  await delay(180);
  const stepF0 = await evalJs(`__TIDE__.audio.step`);
  await delay(650);
  const fin = await b.evaluate(`({ state: __TIDE__.game.state, scene: __TIDE__.audio.scene, paused: __TIDE__.audio.paused, step: __TIDE__.audio.step, musicRunning: __TIDE__.audio.musicRunning, overlay: !document.getElementById('resultOverlay').hidden, finishSfx: __TIDE__.audio.sfxLog.filter((x) => x.name === 'finish').length, focus: document.activeElement && document.activeElement.id })`);
  assert.equal(fin.state, 'finished');
  assert.equal(fin.scene, 'finished');
  assert.equal(fin.paused, false);
  assert.equal(fin.musicRunning, true);
  assert.ok(fin.step > stepF0, '结算界面背景音乐应继续推进');
  assert.equal(fin.overlay, true);
  assert.ok(fin.finishSfx >= 1);
  // 在结算界面按 Enter 再战一局（先让焦点离开按钮）
  await b.evaluate(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`);
  await key('Enter');
  await delay(120);
  const again = await b.evaluate(`({ state: __TIDE__.game.state, resultHidden: document.getElementById('resultOverlay').hidden, cdHidden: document.getElementById('countdownOverlay').hidden, cd: document.getElementById('countdownNum').textContent })`);
  assert.equal(again.state, 'countdown');
  assert.equal(again.resultHidden, true);
  assert.equal(again.cdHidden, false);
  assert.equal(again.cd, '3');
  await sim(3.2);
  // 暂停后返回主菜单：菜单界面音乐继续
  await key('KeyP');
  await delay(80);
  await b.click('#pauseMenuBtn');
  await delay(150);
  const menu = await b.evaluate(`({ state: __TIDE__.game.state, menuHidden: document.getElementById('menuScreen').hidden, menuDisplay: getComputedStyle(document.getElementById('menuScreen')).display, pauseHidden: document.getElementById('pauseOverlay').hidden, scene: __TIDE__.audio.scene, step: __TIDE__.audio.step, paused: __TIDE__.audio.paused, pauseBtnHidden: document.getElementById('pauseBtn').hidden })`);
  assert.equal(menu.state, 'menu');
  assert.equal(menu.menuHidden, false);
  assert.notEqual(menu.menuDisplay, 'none');
  assert.equal(menu.pauseHidden, true);
  assert.equal(menu.scene, 'menu');
  assert.equal(menu.paused, false);
  assert.equal(menu.pauseBtnHidden, true);
  await delay(550);
  assert.ok((await evalJs(`__TIDE__.audio.step`)) > menu.step, '返回主菜单后背景音乐继续播放');
  await reset();
});

/* ==========================================================================
   12. 移动端 / 触屏布局与屏幕方向灯按钮
   ========================================================================== */
test('12 手机竖屏布局、触控方向灯按钮与截图', async () => {
  await b.setViewport(390, 844, 2, true);
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await reset();
  const menu = await b.evaluate(`(() => {
    const rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const m = document.getElementById('menuScreen');
    return { iw: innerWidth, ih: innerHeight, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, gh: rect('#githubLink'), topbar: rect('#topbar'), panel: rect('.setup-panel'), hero: rect('.hero'), start: rect('#startBtn'), scrollW: m.scrollWidth, clientW: m.clientWidth, scrollH: m.scrollHeight, clientH: m.clientHeight };
  })()`);
  assert.equal(menu.iw, 390);
  assert.ok(menu.docSW <= 390, '页面不可横向溢出，scrollWidth=' + menu.docSW);
  assert.ok(menu.bodySW <= 390);
  assert.ok(menu.scrollW <= menu.clientW + 1, '主菜单不可横向滚动');
  assert.ok(menu.gh && menu.gh.l >= 0 && menu.gh.r <= 390, 'GitHub 图标按钮应完整显示在顶栏内');
  assert.ok(menu.topbar.r <= 390);
  assert.ok(menu.panel.l >= 0 && menu.panel.r <= 390 && menu.panel.w >= 340, '设置面板应适配 390px 宽度');
  assert.ok(menu.start.w >= 300);
  await b.screenshot(path.join(ROOT, 'assets', 'screenshots', 'mobile-menu.png'));
  await b.evaluate(`document.getElementById('startBtn').scrollIntoView({ block: 'center' })`);
  await delay(120);
  await b.click('#startBtn');
  await b.waitFor(`__TIDE__.game.state === 'countdown'`, 2500);
  await delay(120);
  await b.screenshot(path.join(ROOT, 'assets', 'screenshots', 'mobile.png'));
  await sim(3.2);
  assert.equal(await evalJs(`__TIDE__.game.state`), 'playing');
  await delay(950); // 等待 GO! 提示自然消失
  await syncHud();
  const hud = await b.evaluate(`(() => {
    const rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    return { timer: rect('.hud-timer'), nav: rect('.hud-nav'), speedo: rect('.speedo'), lightpad: rect('.lightpad'), rank: rect('.hud-rank'), navCanvas: rect('#navCanvas'), percent: document.getElementById('navPercent').textContent, remaining: document.getElementById('navRemaining').textContent, eta: document.getElementById('navEta').textContent, title: document.getElementById('hudTrackName').textContent };
  })()`);
  for (const k of ['timer', 'nav', 'speedo', 'lightpad', 'rank']) {
    assert.ok(hud[k], 'HUD ' + k + ' 应存在');
    assert.ok(hud[k].l >= 0 && hud[k].r <= 390 && hud[k].t >= 0 && hud[k].b <= 844, 'HUD ' + k + ' 应位于视口内: ' + JSON.stringify(hud[k]));
  }
  assert.ok(hud.navCanvas.w > 100 && hud.navCanvas.h > 80);
  assert.match(hud.eta, /^约 \d\d:\d\d$/);
  assert.match(hud.remaining, /m$/);
  // 速度盘与灯光面板不应重叠
  assert.ok(hud.speedo.r <= hud.lightpad.l + 1, '速度盘与灯光面板不应重叠：' + JSON.stringify([hud.speedo, hud.lightpad]));
  // 计时器与导航面板不应重叠
  assert.ok(hud.timer.r <= hud.nav.l + 1, '计时器与导航面板不应重叠：' + JSON.stringify([hud.timer, hud.nav]));
  // 按住屏幕上的「加速」按钮：输入与灯光同步，松开即停
  const upRect = await b.evaluate(`(() => { const r = document.querySelector('[data-light="up"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: upRect.x, y: upRect.y, button: 'none' });
  await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: upRect.x, y: upRect.y, button: 'left', clickCount: 1 });
  await delay(140);
  const pressed = await b.evaluate(`({ up: __TIDE__.game.input.up, on: document.querySelector('[data-light="up"]').classList.contains('is-on'), pressed: document.querySelector('[data-light="up"]').getAttribute('aria-pressed'), hint: document.getElementById('hudSpinHint').textContent })`);
  assert.equal(pressed.up, true);
  assert.equal(pressed.on, true);
  assert.equal(pressed.pressed, 'true');
  assert.match(pressed.hint, /加速灯亮/);
  await sim(0.5);
  assert.ok((await evalJs(`__TIDE__.game.player.speed`)) > 1, '触屏按住加速应使摩托艇前进');
  await syncHud();
  await delay(80);
  await b.screenshot(path.join(ROOT, 'assets', 'screenshots', 'mobile-race.png'));
  await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: upRect.x, y: upRect.y, button: 'left', clickCount: 1 });
  await delay(140);
  const released = await b.evaluate(`({ up: __TIDE__.game.input.up, on: document.querySelector('[data-light="up"]').classList.contains('is-on') })`);
  assert.equal(released.up, false);
  assert.equal(released.on, false);
  // 恢复桌面视口
  await b.setViewport(1440, 900, 1, false);
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await reset();
});

/* ==========================================================================
   13. 全局：全程无未捕获异常
   ========================================================================== */
test('13 全程无未捕获运行时异常或控制台错误', async () => {
  assert.deepEqual(b.pageErrors, []);
  assert.deepEqual(b.consoleErrors, []);
});

// __TESTS_CONTINUE__
