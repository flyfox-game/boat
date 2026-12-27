// 逐浪 · TIDEBREAKER — 生成 README 与文档使用的界面截图（零依赖，使用本机 Edge / Chrome）
// 用法：node tools/screenshots.mjs
import path from 'node:path';
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser, delay } from '../tests/cdp-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'assets', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const PAGE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;

const b = await launchBrowser({ width: 1440, height: 900 });
const shot = async (name) => { await delay(140); await b.screenshot(path.join(SHOTS, name)); console.log('  ✓', name); };

try {
  await b.navigate(PAGE_URL);
  await b.evaluate(`localStorage.clear()`);
  await b.reload();
  await b.evaluate(`document.fonts && document.fonts.ready`);
  await delay(1100);
  await shot('menu-day.png');
  copyFileSync(path.join(SHOTS, 'menu-day.png'), path.join(ROOT, 'tidebreaker-game-page.png'));

  // 主菜单 · 黑夜
  await b.press('KeyN');
  await delay(100);
  await b.evaluate(`for (let i = 0; i < 12; i++) __TIDE__.game.updateTheme(0.1);`);
  await delay(500);
  await shot('menu-night.png');
  await b.press('KeyN');
  await delay(100);
  await b.evaluate(`for (let i = 0; i < 12; i++) __TIDE__.game.updateTheme(0.1);`);
  await delay(400);

  // 发令倒计时 · 十艇同线
  await b.click('#startBtn');
  await delay(350);
  await b.evaluate(`(() => { const T = __TIDE__; T.game.countdown = 2.7; T.ui.showCountdown(3); })()`);
  await shot('countdown.png');
  await b.keyUp('ArrowUp');

  // 白天竞速
  await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    T.startRaceNow({ trackId: 'sunrise-cove', durationSec: 300 });
    document.getElementById('countdownOverlay').hidden = true;
    clearTimeout(T.ui.countdownHideTimer);
    T.ui.clearToasts();
    const L = g.geo.L, s0 = L * 0.36, hw = g.geo.hw;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, s0 - 26 + i * 10, ((i % 2) ? 1 : -1) * hw * 0.3, 0, 42);
    T.teleportBoat(0, s0, 0, 0, 45);
    g.camState.zoom = 1; g.camState.yaw = g.player.yaw; g.camState.shake = 0;
    T.debugSimulate(0.5, { up: true, down: false, left: false, right: false });
    g.camState.zoom = 1; g.camState.fov = 68; g.camState.shake = 0;
    g.debugFreeze = true;
  })()`);
  await b.keyDown('ArrowUp');
  await shot('race-day.png');
  await b.keyUp('ArrowUp');

  // 黑夜竞速（转向中，转向灯与加速灯点亮）
  await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, L = g.geo.L, hw = g.geo.hw;
    T.ui.clearToasts();
    g.setTheme('night');
    for (let i = 0; i < 12; i++) g.updateTheme(0.1);
    const s0 = L * 0.615;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, s0 + 18 + i * 10, ((i % 2) ? 1 : -1) * hw * 0.32, 0, 42);
    T.teleportBoat(0, s0, -2, 0, 44);
    g.camState.zoom = 1; g.camState.yaw = g.player.yaw; g.camState.shake = 0; g.camState.fov = 67;
    T.debugSimulate(0.42, { up: true, down: false, left: false, right: true });
    g.camState.zoom = 1; g.camState.shake = 0;
    g.debugFreeze = true;
  })()`);
  await b.keyDown('ArrowUp');
  await b.keyDown('ArrowRight');
  await shot('race-night.png');
  await b.keyUp('ArrowRight');
  await b.keyUp('ArrowUp');

  // 困难赛道 · 火山回廊（黑夜）
  await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game, L = g.geo.L, hw = g.geo.hw;
    T.startRaceNow({ trackId: 'volcano-gauntlet', durationSec: 300 });
    document.getElementById('countdownOverlay').hidden = true;
    clearTimeout(T.ui.countdownHideTimer);
    T.ui.clearToasts();
    const s0 = L * 0.30;
    for (let i = 1; i < 10; i++) T.teleportBoat(i, s0 + 24 + i * 9, ((i % 2) ? 1 : -1) * hw * 0.3, 0, 40);
    T.teleportBoat(0, s0, 0, 0, 42);
    g.camState.zoom = 1; g.camState.yaw = g.player.yaw; g.camState.shake = 0; g.camState.fov = 67;
    T.debugSimulate(0.45, { up: true, down: false, left: false, right: false });
    g.camState.zoom = 1; g.camState.shake = 0;
    g.debugFreeze = true;
  })()`);
  await b.keyDown('ArrowUp');
  await shot('race-volcano-night.png');
  await b.keyUp('ArrowUp');
  await b.evaluate(`__TIDE__.game.debugFreeze = false;`);

  // 切回白天，注入 5 条过往负场记录后，让外置自动驾驶跑完一场真实的简单赛道比赛，生成结算 / 分享 / 档案截图
  await b.evaluate(`(() => {
    const T = __TIDE__, g = T.game;
    g.setTheme('day');
    for (let i = 0; i < 12; i++) g.updateTheme(0.1);
    const day = 86400000, now = Date.now();
    const seeds = [
      { id: 'shot-1', date: now - 6 * day, trackId: 'sunrise-cove', difficulty: 'easy', durationSec: 300, outcome: 'finish', result: 'lose', rank: 4, raceTime: 72.6, finishTime: 72.6, progress: 100, topSpeed: 188, avgSpeed: 151, distance: 3120, edgeHits: 1, obstacleHits: 1, boatHits: 0, spins: 2, winnerId: 1, winnerName: '蓝鲸', winnerIsPlayer: false, theme: 'day' },
      { id: 'shot-2', date: now - 5 * day, trackId: 'coral-lagoon', difficulty: 'easy', durationSec: 300, outcome: 'finish', result: 'lose', rank: 2, raceTime: 68.9, finishTime: 68.9, progress: 100, topSpeed: 193, avgSpeed: 164, distance: 3190, edgeHits: 0, obstacleHits: 1, boatHits: 0, spins: 1, winnerId: 2, winnerName: '蛟龙', winnerIsPlayer: false, theme: 'day' },
      { id: 'shot-3', date: now - 4 * day, trackId: 'emerald-fjord', difficulty: 'medium', durationSec: 360, outcome: 'finish', result: 'lose', rank: 3, raceTime: 88.2, finishTime: 88.2, progress: 100, topSpeed: 196, avgSpeed: 161, distance: 4060, edgeHits: 0, obstacleHits: 2, boatHits: 1, spins: 3, winnerId: 3, winnerName: '白鲨', winnerIsPlayer: false, theme: 'night' },
      { id: 'shot-4', date: now - 3 * day, trackId: 'volcano-gauntlet', difficulty: 'hard', durationSec: 180, outcome: 'timeout', result: 'lose', rank: 6, raceTime: 180, finishTime: null, progress: 94.6, topSpeed: 194, avgSpeed: 152, distance: 4280, edgeHits: 0, obstacleHits: 1, boatHits: 0, spins: 1, winnerId: 4, winnerName: '海燕', winnerIsPlayer: false, theme: 'night' },
      { id: 'shot-5', date: now - 2 * day, trackId: 'mangrove-maze', difficulty: 'medium', durationSec: 300, outcome: 'finish', result: 'lose', rank: 5, raceTime: 91.7, finishTime: 91.7, progress: 100, topSpeed: 191, avgSpeed: 158, distance: 4364, edgeHits: 1, obstacleHits: 0, boatHits: 0, spins: 1, winnerId: 5, winnerName: '虎鲸', winnerIsPlayer: false, theme: 'day' },
    ];
    for (const r of seeds) T.addTestRecord(r);
    T.startRaceNow({ trackId: 'sunrise-cove', durationSec: 300 });
    document.getElementById('countdownOverlay').hidden = true;
    clearTimeout(T.ui.countdownHideTimer);
    T.ui.clearToasts();
    const geo = g.geo, L = geo.L, P = T.config.PLAYER_PHYS;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
    const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const safe = geo.hw - 1.6, dt = 1 / 60;
    let chosenLat = 0, guard = 0;
    // 适配「轻点转向 + 弯道限速」的自动驾驶：候选走线评分避障 / 避艇，纯追踪轻点方向键，弯前收油
    while (g.state === 'playing' && guard++ < 60 * 240) {
      const p = g.player, v = p.speed;
      const curLat = clamp(p.lateral, -safe, safe);
      const nearObs = [];
      for (const o of geo.obstacles) { let a = o.s - p.s; if (a < -L / 2) a += L; if (a > L / 2) a -= L; if (a > 0.8 && a < 90) nearObs.push({ lat: o.lateral, r: o.radius, ahead: a }); }
      const nearBoats = [];
      for (const o of g.boats) { if (o === p) continue; let a = o.s - p.s; if (a < -L / 2) a += L; if (a > L / 2) a -= L; if (a > -3.2 && a < 42) nearBoats.push({ lat: o.lateral, ahead: a, speed: o.speed, slow: o.spinTimer > 0 || o.immunity > 0 || (o.ai && o.ai.recover > 0) }); }
      const cands = [0, chosenLat, curLat];
      for (let i = 0; i <= 24; i++) cands.push(-safe + 2 * safe * i / 24);
      for (const o of nearObs) { cands.push(o.lat - (o.r + 2.1)); cands.push(o.lat + (o.r + 2.1)); cands.push(o.lat - (o.r + 2.6)); cands.push(o.lat + (o.r + 2.6)); }
      for (const o of nearBoats) for (const dd of [2.3, 2.8, 4.0, 5.2]) { cands.push(o.lat - dd); cands.push(o.lat + dd); }
      let bestLat = chosenLat, bestScore = -Infinity;
      for (let lat of cands) {
        lat = clamp(lat, -safe, safe);
        let score = -Math.abs(lat - chosenLat) * 1.2 - Math.abs(lat - curLat) * 0.25 - Math.abs(lat) * 0.08;
        score -= smooth(safe - 1.4, safe, Math.abs(lat)) * 2.2;
        for (const o of nearObs) { const req = o.r + 2.0, gap = Math.abs(lat - o.lat); if (gap < req) score -= 1100 * clamp(1.35 - o.ahead / 100, 0.5, 1.3) * (1 + (req - gap) / req); }
        for (const o of nearBoats) {
          const req = o.slow ? 2.5 : 2.25, gap = Math.abs(lat - o.lat), closing = v - o.speed, alongside = o.ahead < 6.5;
          let cross = false;
          if (alongside && Math.abs(curLat - o.lat) > 0.01) {
            const sideP = curLat > o.lat ? 1 : -1, sideL = lat > o.lat ? 1 : -1;
            if (sideL !== sideP || Math.abs(lat - o.lat) < 0.02) cross = true;
          }
          if (gap < req || cross) {
            let w = clamp(0.6 + Math.max(0, closing) / 9, 0.6, 1.45) * clamp(1.35 - Math.max(0, o.ahead) / 46, 0.45, 1.2);
            if (alongside) w = Math.max(w, 1.2);
            score -= 900 * w * (1 + (req - Math.min(gap, req)) / req);
            if (cross) score -= 1500;
          }
        }
        if (score > bestScore) { bestScore = score; bestLat = lat; }
      }
      chosenLat = clamp(chosenLat + clamp(bestLat - chosenLat, -7 * dt, 7 * dt), -safe, safe);
      const targetLat = chosenLat;
      let speedCap = Infinity;
      for (const o of nearObs) if (Math.abs(targetLat - o.lat) < o.r + 1.35 && o.ahead < 30) speedCap = Math.min(speedCap, Math.max(3, (o.ahead - 2.4) * 0.7));
      for (const o of nearBoats) {
        const req = o.slow ? 2.5 : 2.25, gap = Math.abs(targetLat - o.lat);
        if (gap >= req) continue;
        if (o.slow) { if (o.ahead < 24 && o.ahead > 0.5) speedCap = Math.min(speedCap, Math.max(0.2, (o.ahead - 6.4) * 0.8)); }
        else if (o.ahead > 0.5 && o.ahead < 14 && v - o.speed > -1) speedCap = Math.min(speedCap, Math.max(4, o.speed * (o.ahead < 7 ? 0.8 : 0.92)));
        else if (o.ahead >= -2.8 && o.ahead <= 1.5) speedCap = Math.min(speedCap, Math.max(4, o.speed + 1.5));
      }
      const kNow = geo.maxCurvatureAhead(p.s + 2, 14 + v * 0.8, 2);
      const kAhead = geo.maxCurvatureAhead(p.s + 3, 16 + v * v / 44, 2);
      const kUse = Math.max(kNow, kAhead);
      let vCorner = 999;
      if (kUse > 1e-5) {
        const denom = kUse - (P.turnRate * P.turnFactorSpeed) / P.maxSpeed;
        const vSteer = denom > 1e-4 ? (P.turnRate * P.turnFactorBase) / denom : 999;
        vCorner = vSteer * 0.93;
      }
      const wantSpeed = Math.min(P.maxSpeed, vCorner, speedCap);
      const radius = kNow > 1e-4 ? 1 / kNow : 999;
      let look = clamp(10 + v * 0.44, 11, 24);
      if (radius < 120) look = Math.min(look, Math.max(9, radius * 0.5));
      const tp = geo.sample(p.s + look), tx = tp.cx + tp.rx * targetLat, tz = tp.cz + tp.rz * targetLat;
      const diff = wrap(Math.atan2(tx - p.x, tz - p.z) - p.yaw) + clamp((targetLat - p.lateral) * 0.07, -0.32, 0.32);
      const input = { up: false, down: false, left: false, right: false };
      if (diff > 0.013) input.right = true; else if (diff < -0.013) input.left = true;
      if (v < wantSpeed - 0.4) input.up = true; else if (v > wantSpeed + 0.7) input.down = true;
      g.debugSimulate(dt, input);
    }
    return { state: g.state };
  })()`);
  await b.waitFor(`__TIDE__.game.state === 'finished' && !!__TIDE__.game.result`, 15000);
  const result = await b.evaluate(`(() => { const r = __TIDE__.game.result; return { kind: r && r.resultKind, rank: r && r.playerRank, time: r && r.raceTime, winner: r && r.winnerNameZh, crashes: r && r.record.spins, top: r && r.record.topSpeed }; })()`);
  console.log('  autopilot race:', JSON.stringify(result));
  await b.waitFor(`!!__TIDE__.game.result.snapshot`, 6000);
  await delay(260);
  await shot('result.png');
  await b.click('#resultShareBtn');
  await b.waitFor(`document.getElementById('shareCanvas').dataset.ready === '1'`, 6000);
  await delay(320);
  await shot('share.png');
  const poster = await b.evaluate(`document.getElementById('shareCanvas').toDataURL('image/png')`);
  writeFileSync(path.join(SHOTS, 'share-poster.png'), Buffer.from(poster.split(',')[1], 'base64'));
  await b.press('Escape');
  await delay(180);
  await b.click('#resultHistoryBtn');
  await b.waitFor(`!document.getElementById('historyOverlay').hidden`, 2000);
  await delay(300);
  await shot('history.png');
  console.log('errors:', b.pageErrors, b.consoleErrors);
} finally {
  await b.close();
}
