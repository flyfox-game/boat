/* ==========================================================================
   65-share.js — 历史统计、分享文案与 1080×1440 战报 / 档案海报绘制
   ========================================================================== */

const POSTER_W = 1080;
const POSTER_H = 1440;

function formatRaceTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  const whole = Math.floor(rem);
  const tenth = Math.floor(rem * 10 + 1e-6) % 10;
  return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenth}`;
}

function ordinalEn(n) {
  const v = n % 100;
  const suf = (v >= 11 && v <= 13) ? 'TH' : ({ 1: 'ST', 2: 'ND', 3: 'RD' }[n % 10] || 'TH');
  return `${n}${suf}`;
}

function computeHistoryStats(records) {
  const list = (Array.isArray(records) ? records : []).filter((r) => r && typeof r === 'object' && typeof r.raceTime === 'number' && r.rank >= 1 && r.rank <= BOAT_COUNT);
  const total = list.length;
  let wins = 0, podiums = 0, bestWinTime = null, bestFinishTime = null;
  let distance = 0, spins = 0, edgeHits = 0, obstacleHits = 0, boatHits = 0, topSpeed = 0;
  const rankCounts = new Array(BOAT_COUNT + 1).fill(0);
  const byDifficulty = { easy: { total: 0, wins: 0 }, medium: { total: 0, wins: 0 }, hard: { total: 0, wins: 0 } };
  for (const r of list) {
    const win = r.result === 'win';
    if (win) wins++;
    if (r.rank <= 3) podiums++;
    rankCounts[r.rank] = (rankCounts[r.rank] || 0) + 1;
    if (r.outcome === 'finish') {
      if (bestFinishTime === null || r.raceTime < bestFinishTime) bestFinishTime = r.raceTime;
      if (win && (bestWinTime === null || r.raceTime < bestWinTime)) bestWinTime = r.raceTime;
    }
    distance += Number(r.distance) || 0;
    spins += Number(r.spins) || 0;
    edgeHits += Number(r.edgeHits) || 0;
    obstacleHits += Number(r.obstacleHits) || 0;
    boatHits += Number(r.boatHits) || 0;
    topSpeed = Math.max(topSpeed, Number(r.topSpeed) || 0);
    const d = DIFFICULTIES[r.difficulty];
    if (d) { byDifficulty[r.difficulty].total++; if (win) byDifficulty[r.difficulty].wins++; }
  }
  const recent = list.slice(0, 10).map((r) => ({ rank: r.rank, result: r.result, trackId: r.trackId, raceTime: r.raceTime, outcome: r.outcome }));
  return {
    total, wins, podiums, winRate: total ? Math.round((wins / total) * 100) : 0, podiumRate: total ? Math.round((podiums / total) * 100) : 0,
    bestWinTime, bestFinishTime, rankCounts, byDifficulty, recent,
    totalDistance: Math.round(distance), totalSpins: spins, edgeHits, obstacleHits, boatHits, topSpeed,
    latest: list[0] || null, records: list,
  };
}

function trackNameFor(record) {
  const td = getTrackById(record.trackId);
  return td ? td.nameZh : '未知赛道';
}

function resultLabel(record) {
  return record.rank === 1 ? '冠军' : `第 ${record.rank} 名`;
}

function buildShareText(payload) {
  if (!payload) return '';
  if (payload.mode === 'history') {
    const st = payload.stats || computeHistoryStats(payload.records || []);
    const lines = [];
    lines.push('【逐浪 · TIDEBREAKER】我的赛事档案');
    lines.push(`共 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}% · 登台 ${st.podiums} 次`);
    if (st.bestWinTime !== null) lines.push(`最快夺冠：${formatRaceTime(st.bestWinTime)}`);
    let distLine = [];
    for (let r = 1; r <= BOAT_COUNT; r++) if (st.rankCounts[r]) distLine.push(`P${r}×${st.rankCounts[r]}`);
    if (distLine.length) lines.push(`名次分布：${distLine.join(' ')}`);
    if (st.recent.length) lines.push(`最近战绩：${st.recent.map((x) => `P${x.rank}`).join(' → ')}`);
    lines.push(`3D 摩托艇竞速 · ${GITHUB_URL}`);
    return lines.join('\n');
  }
  const r = payload.record;
  const st = payload.stats || null;
  const lines = [];
  lines.push('【逐浪 · TIDEBREAKER】3D 摩托艇竞速战报');
  if (r.outcome === 'finish' && r.rank === 1) {
    lines.push(`冠军冲线！我在「${trackNameFor(r)}」以 ${formatRaceTime(r.raceTime)} 率先抵达终点`);
  } else if (r.outcome === 'finish') {
    lines.push(`第 ${r.rank} 名 · 冠军 ${r.winnerName} 率先冲线（${formatRaceTime(r.raceTime)}），比赛随即结束`);
  } else if (r.outcome === 'timeout' && r.rank === 1) {
    lines.push(`时间到！我在「${trackNameFor(r)}」以 ${r.progress}% 进度领跑全场`);
  } else if (r.outcome === 'timeout') {
    lines.push(`时间到 · 第 ${r.rank} 名 · 已赛进度 ${r.progress}%（冠军：${r.winnerName}）`);
  } else {
    lines.push(`第 ${r.rank} 名完赛 · 冠军 ${r.winnerName}（${formatRaceTime(r.raceTime)}）`);
  }
  lines.push(`${trackNameFor(r)} · ${DIFFICULTIES[r.difficulty] ? DIFFICULTIES[r.difficulty].labelZh : r.difficulty}难度 · 时限 ${formatDurationLabel(r.durationSec)} · 10 艇同场`);
  lines.push(`极速 ${r.topSpeed} km/h · 均速 ${r.avgSpeed} km/h · 里程 ${(r.distance / 1000).toFixed(2)} km · 原地打转 ${r.spins} 次`);
  if (st && st.total > 0) lines.push(`历史战绩：共 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}%`);
  lines.push(`${SHARE_HASHTAG} ${GITHUB_URL}`);
  return lines.join('\n');
}

function posterPalette(theme) {
  if (theme === 'night') {
    return {
      bg0: '#040a1c', bg1: '#0d1d3c', bg2: '#13284b',
      text: '#eef5ff', muted: '#9bb4d2', faint: 'rgba(238,245,255,0.08)',
      line: 'rgba(238,245,255,0.2)', panel: 'rgba(255,255,255,0.065)',
      accent: '#ff6a48', accent2: '#5ff0d0', gold: '#ffd66b', ink: '#04101c',
      win: '#ffd66b', lose: '#eef5ff',
    };
  }
  return {
    bg0: '#042832', bg1: '#0a4552', bg2: '#0d5662',
    text: '#f4fbf8', muted: '#a9cdd0', faint: 'rgba(244,251,248,0.08)',
    line: 'rgba(244,251,248,0.22)', panel: 'rgba(255,255,255,0.075)',
    accent: '#ff5a36', accent2: '#25d3d6', gold: '#ffd447', ink: '#04222c',
    win: '#ffd447', lose: '#f4fbf8',
  };
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fontStr(weight, size, family) {
  if (family === 'num') return `${weight} ${size}px "Barlow Condensed", "Smiley Sans", "Arial Narrow", sans-serif`;
  if (family === 'cn') return `${weight} ${size}px "Smiley Sans", "Microsoft YaHei", "PingFang SC", sans-serif`;
  return `${weight} ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
}

function posterBackdrop(ctx, pal, theme, timeStr) {
  const g = ctx.createLinearGradient(0, 0, POSTER_W * 0.4, POSTER_H);
  g.addColorStop(0, pal.bg0); g.addColorStop(0.55, pal.bg1); g.addColorStop(1, pal.bg2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);
  // 斜向速度条纹
  ctx.save();
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? pal.accent : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    const x0 = POSTER_W - 300 + i * 46;
    ctx.moveTo(x0, 0); ctx.lineTo(x0 + 26, 0); ctx.lineTo(x0 - 190, POSTER_H); ctx.lineTo(x0 - 216, POSTER_H);
    ctx.closePath();
    ctx.globalAlpha = i === 0 ? 0.55 : 0.1;
    ctx.fill();
  }
  ctx.restore();
  // 底部海浪弧线
  ctx.save();
  ctx.strokeStyle = pal.accent2;
  ctx.globalAlpha = 0.13;
  ctx.lineWidth = 3;
  for (let k = 0; k < 4; k++) {
    ctx.beginPath();
    for (let x = 0; x <= POSTER_W; x += 24) {
      const y = POSTER_H - 60 - k * 46 + Math.sin(x * 0.012 + k * 1.3) * 16;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  // 细边框
  ctx.strokeStyle = pal.line; ctx.lineWidth = 2;
  rr(ctx, 26, 26, POSTER_W - 52, POSTER_H - 52, 26); ctx.stroke();
  // 右下角水印日期
  if (timeStr) {
    ctx.fillStyle = pal.muted; ctx.globalAlpha = 0.65;
    ctx.font = fontStr(600, 22, 'num'); ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(timeStr, POSTER_W - 72, POSTER_H - 114);
    ctx.globalAlpha = 1;
  }
}

function drawPosterBrand(ctx, pal, chipText) {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = pal.text;
  ctx.font = fontStr(400, 60, 'cn');
  ctx.fillText('逐浪', 68, 112);
  ctx.fillStyle = pal.accent2;
  rr(ctx, 204, 64, 12, 48, 4); ctx.fill();
  ctx.fillStyle = pal.text;
  ctx.font = fontStr(800, 34, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText('TIDEBREAKER', 232, 100);
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(600, 21, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.fillText('3D JETSKI REGATTA', 234, 124);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // 右上角标签
  ctx.font = fontStr(700, 24, 'num');
  const tw = ctx.measureText(chipText).width;
  const cw = tw + 44;
  ctx.fillStyle = pal.accent;
  rr(ctx, POSTER_W - 68 - cw, 66, cw, 44, 8); ctx.fill();
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(chipText, POSTER_W - 68 - cw / 2, 89);
  ctx.textBaseline = 'alphabetic';
}

function drawFallbackScene(ctx, pal, x, y, w, h, trackName, theme) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const sky = ctx.createLinearGradient(0, y, 0, y + h * 0.62);
  if (theme === 'night') { sky.addColorStop(0, '#050d26'); sky.addColorStop(1, '#1b3a63'); }
  else { sky.addColorStop(0, '#1a84bd'); sky.addColorStop(1, '#ffe0ad'); }
  ctx.fillStyle = sky; ctx.fillRect(x, y, w, h * 0.64);
  const sea = ctx.createLinearGradient(0, y + h * 0.6, 0, y + h);
  if (theme === 'night') { sea.addColorStop(0, '#0c2a4a'); sea.addColorStop(1, '#041428'); }
  else { sea.addColorStop(0, '#2bb4c4'); sea.addColorStop(1, '#0c7e96'); }
  ctx.fillStyle = sea; ctx.fillRect(x, y + h * 0.6, w, h * 0.4);
  // 日 / 月
  ctx.fillStyle = theme === 'night' ? '#eef2de' : '#fff6d8';
  ctx.beginPath(); ctx.arc(x + w * 0.78, y + h * 0.22, 46, 0, Math.PI * 2); ctx.fill();
  // 远岸剪影
  ctx.fillStyle = theme === 'night' ? '#122a3f' : '#226173';
  ctx.beginPath(); ctx.moveTo(x, y + h * 0.62);
  for (let i = 0; i <= 12; i++) ctx.lineTo(x + w * i / 12, y + h * (0.56 - Math.abs(Math.sin(i * 1.7)) * 0.06));
  ctx.lineTo(x + w, y + h * 0.64); ctx.lineTo(x, y + h * 0.64); ctx.closePath(); ctx.fill();
  // 波纹
  ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 3;
  for (let k = 0; k < 6; k++) {
    ctx.beginPath();
    for (let xx = x; xx <= x + w; xx += 26) {
      const yy = y + h * (0.68 + k * 0.055) + Math.sin(xx * 0.02 + k) * 5;
      if (xx === x) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    }
    ctx.stroke();
  }
  // 摩托艇与尾迹
  const bx = x + w * 0.34, by = y + h * 0.74;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(bx - 30, by + 6); ctx.lineTo(bx - 200, by + 44); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(bx - 30, by + 14); ctx.lineTo(bx - 170, by + 68); ctx.stroke();
  ctx.fillStyle = '#ff5a36';
  ctx.beginPath(); ctx.moveTo(bx - 60, by + 8); ctx.lineTo(bx + 72, by - 8); ctx.lineTo(bx + 46, by + 22); ctx.lineTo(bx - 48, by + 32); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff6ea';
  ctx.beginPath(); ctx.moveTo(bx + 10, by - 2); ctx.lineTo(bx + 76, by - 10); ctx.lineTo(bx + 48, by + 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1b2730';
  rr(ctx, bx - 24, by - 38, 34, 46, 10); ctx.fill();
  ctx.fillStyle = '#fff6ea';
  ctx.beginPath(); ctx.arc(bx - 6, by - 52, 18, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function loadShareImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    let done = false;
    const fin = (ok) => { if (done) return; done = true; resolve(ok ? img : null); };
    img.onload = () => fin(true);
    img.onerror = () => fin(false);
    img.src = src;
    if (img.decode) img.decode().then(() => { if (img.naturalWidth > 0) fin(true); }).catch(() => {});
    setTimeout(() => fin(img.naturalWidth > 0), 1500);
  });
}

function drawPhotoFrame(ctx, pal, x, y, w, h, snapshot, label, sub, theme) {
  ctx.save();
  rr(ctx, x, y, w, h, 28); ctx.clip();
  const iw = snapshot && (snapshot.naturalWidth || snapshot.width) || 0;
  const ih = snapshot && (snapshot.naturalHeight || snapshot.height) || 0;
  if (iw > 0 && ih > 0) {
    const sc = Math.max(w / iw, h / ih);
    const dw = iw * sc, dh = ih * sc;
    try { ctx.drawImage(snapshot, x + (w - dw) / 2, y + (h - dh) / 2 - 10, dw, dh); } catch (e) { drawFallbackScene(ctx, pal, x, y, w, h, label, theme); }
  } else {
    drawFallbackScene(ctx, pal, x, y, w, h, label, theme);
  }
  // 底部暗化渐变
  const g = ctx.createLinearGradient(0, y + h * 0.45, 0, y + h);
  g.addColorStop(0, 'rgba(3,16,24,0)');
  g.addColorStop(1, 'rgba(3,14,22,0.88)');
  ctx.fillStyle = g; ctx.fillRect(x, y + h * 0.4, w, h * 0.6);
  // 左下赛艇信息
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.accent2;
  rr(ctx, x + 30, y + h - 96, 8, 56, 4); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = fontStr(400, 48, 'cn');
  ctx.fillText(label, x + 54, y + h - 48);
  ctx.fillStyle = 'rgba(255,255,255,0.84)';
  ctx.font = fontStr(600, 25, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText(sub, x + 56, y + h - 20);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.restore();
  ctx.strokeStyle = pal.line; ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 28); ctx.stroke();
}

function drawPosterFooter(ctx, pal) {
  // 底部棋盘格条
  const y = POSTER_H - 92, x = 68, w = POSTER_W - 136;
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = i % 2 === 0 ? pal.text : pal.faint;
    ctx.globalAlpha = i % 2 === 0 ? 0.85 : 1;
    ctx.fillRect(x + (w / 40) * i, y, w / 40 + 0.5, 8);
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(600, 27, 'num');
  ctx.fillText(GITHUB_URL.replace('https://', ''), x, POSTER_H - 50);
  ctx.textAlign = 'right';
  ctx.font = fontStr(600, 24, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText('JOIN THE RACE · 3D JETSKI REGATTA', POSTER_W - 68, POSTER_H - 50);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function drawRacePoster(ctx, payload) {
  const r = payload.record;
  const pal = posterPalette(r.theme);
  const st = payload.stats || computeHistoryStats([r]);
  const date = new Date(r.date || Date.now());
  const dateStr = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
  posterBackdrop(ctx, pal, r.theme, dateStr);
  drawPosterBrand(ctx, pal, 'RACE REPORT · 战报');
  const diff = DIFFICULTIES[r.difficulty] || DIFFICULTIES.easy;
  const td = getTrackById(r.trackId);
  const sub = `${td ? td.nameEn : 'TRACK'} · ${diff.labelEn} · ${formatDurationLabel(r.durationSec)}`;
  drawPhotoFrame(ctx, pal, 68, 152, 944, 408, payload.snapshot, trackNameFor(r), sub, r.theme);

  // 结果标题
  const win = r.result === 'win';
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(500, 25, 'cn');
  ctx.fillText(r.outcome === 'timeout' ? '时间到 · 最终名次' : '最终名次', 70, 618);
  ctx.fillStyle = win ? pal.win : pal.text;
  ctx.font = fontStr(400, r.rank === 1 ? 136 : 120, 'cn');
  const head = resultLabel(r);
  ctx.fillText(head, 64, 752);
  const hw = ctx.measureText(head).width;
  ctx.fillStyle = pal.accent2;
  ctx.font = fontStr(800, 34, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  let en = r.rank === 1 ? 'CHAMPION' : `${ordinalEn(r.rank)} PLACE`;
  ctx.fillText(en, 70 + hw + 22, 706);
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(600, 25, 'num');
  ctx.fillText(r.outcome === 'timeout' ? `TIME UP · ${r.progress}% COURSE` : `${diff.labelEn} · ${r.total} BOATS`, 70 + hw + 24, 744);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  // 奖牌徽章
  let badgeX = 70;
  const badges = [];
  if (r.isNewBest && r.result === 'win' && r.outcome === 'finish') badges.push('新纪录 · 最快夺冠');
  else if (r.isFirstWin) badges.push('首场胜利');
  if (r.outcome === 'timeout' && r.rank === 1) badges.push('限时领跑');
  if (win) badges.push('夺冠');
  if (badges.length) {
    ctx.font = fontStr(400, 25, 'cn');
    badges.forEach((txt, i) => {
      const bw = ctx.measureText(txt).width + 30;
      ctx.fillStyle = i === 0 ? pal.gold : pal.faint;
      rr(ctx, badgeX, 774, bw, 36, 18); ctx.fill();
      ctx.fillStyle = i === 0 ? pal.ink : pal.text;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, badgeX + 15, 793);
      badgeX += bw + 10;
    });
  }

  // 右侧用时
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(500, 25, 'cn');
  ctx.fillText(r.outcome === 'timeout' ? '比赛用时（时间到）' : (win ? '冲线用时' : '冠军冲线用时'), 1014, 618);
  ctx.fillStyle = pal.text;
  ctx.font = fontStr(800, 106, 'num');
  ctx.fillText(formatRaceTime(r.raceTime), 1016, 724);
  ctx.fillStyle = pal.accent2;
  ctx.font = fontStr(600, 26, 'num');
  const rightSub = r.result === 'win'
    ? `WINNER · ${fmtSpeed(r.topSpeed)} KM/H TOP`
    : (r.outcome === 'timeout' ? `TIME UP · RANKED BY PROGRESS` : `WINNER ${r.winnerName} · RACE ENDED`);
  ctx.fillText(rightSub, 1015, 760);

  // 统计磁贴 3×2
  const gx = 68, gy = 842, gw = 944, gap = 16;
  const tw = (gw - gap * 2) / 3, th = 128, tgap = 16;
  const stats = [
    ['最高速度', String(r.topSpeed), 'km/h'],
    ['平均速度', String(r.avgSpeed), 'km/h'],
    ['行驶里程', (r.distance / 1000).toFixed(2), 'km'],
    ['撞边 / 障碍', String((r.edgeHits || 0) + (r.obstacleHits || 0)), '次 · 各停 2 秒'],
    ['撞艇', String(r.boatHits || 0), '次 · 停 4 秒'],
    ['原地打转', String(r.spins || 0), '次'],
  ];
  stats.forEach((it, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = gx + col * (tw + gap), y = gy + row * (th + tgap);
    ctx.fillStyle = pal.panel; rr(ctx, x, y, tw, th, 18); ctx.fill();
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, x, y, tw, th, 18); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 22, 'cn');
    ctx.fillText(it[0], x + 22, y + 38);
    ctx.fillStyle = pal.text; ctx.font = fontStr(700, 54, 'num');
    ctx.fillText(it[1], x + 20, y + 94);
    const vw = ctx.measureText(it[1]).width;
    ctx.fillStyle = pal.accent2; ctx.font = fontStr(500, 21, 'cn');
    ctx.fillText(it[2], x + 28 + vw, y + 94);
  });

  // 历史战绩横条
  const hy = 1142;
  ctx.fillStyle = pal.panel; rr(ctx, 68, hy, 944, 132, 22); ctx.fill();
  ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, 68, hy, 944, 132, 22); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 23, 'cn');
  ctx.fillText('我的历史战绩', 96, hy + 44);
  ctx.fillStyle = pal.text; ctx.font = fontStr(400, 42, 'cn');
  ctx.fillText(`共 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}%`, 96, hy + 98);
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 23, 'cn');
  ctx.fillText('最快夺冠', 984, hy + 44);
  ctx.fillStyle = pal.accent2; ctx.font = fontStr(700, 46, 'num');
  ctx.fillText(st.bestWinTime !== null ? formatRaceTime(st.bestWinTime) : '— — : — —', 984, hy + 96);

  // 冠军信息条
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 24, 'cn');
  let info = `${td ? td.nameZh : ''} · ${diff.labelZh}难度 · 时限 ${formatDurationLabel(r.durationSec)} · 10 艇同场`;
  if (!win) info += ` · 冠军 ${r.winnerName}`;
  ctx.fillText(info, 70, 1322);
  drawPosterFooter(ctx, pal);
}

function fmtSpeed(v) { return String(Math.round(v)); }

function drawHistoryPoster(ctx, payload) {
  const st = payload.stats || computeHistoryStats(payload.records || []);
  const pal = posterPalette(payload.theme || 'night');
  const date = new Date();
  const dateStr = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
  posterBackdrop(ctx, pal, payload.theme || 'night', dateStr);
  drawPosterBrand(ctx, pal, 'RACE ARCHIVE · 档案');
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 27, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.fillText('MY RACE ARCHIVE', 70, 188);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.fillStyle = pal.text; ctx.font = fontStr(400, 82, 'cn');
  ctx.fillText('我的赛事档案', 64, 268);
  ctx.textAlign = 'right'; ctx.fillStyle = pal.accent2; ctx.font = fontStr(600, 28, 'cn');
  ctx.fillText(`参赛 ${st.total} 场 · 登台 ${st.podiums} 次`, 1014, 258);

  // KPI 四格
  const gx = 68, gy = 306, gap = 16, tw = (944 - gap * 3) / 4, th = 158;
  const kpis = [
    ['总场次', String(st.total), 'RACES'],
    ['冠军', String(st.wins), 'WINS'],
    ['胜率', `${st.winRate}%`, 'WIN RATE'],
    ['最快夺冠', st.bestWinTime !== null ? formatRaceTime(st.bestWinTime) : '—', 'BEST WIN'],
  ];
  kpis.forEach((it, i) => {
    const x = gx + i * (tw + gap);
    ctx.fillStyle = pal.panel; rr(ctx, x, gy, tw, th, 20); ctx.fill();
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, x, gy, tw, th, 20); ctx.stroke();
    ctx.fillStyle = i === 1 ? pal.gold : (i === 3 ? pal.accent2 : pal.text);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = fontStr(700, it[1].length > 6 ? 50 : 72, 'num');
    ctx.fillText(it[1], x + 22, gy + 92);
    ctx.fillStyle = pal.text; ctx.font = fontStr(500, 24, 'cn');
    ctx.fillText(it[0], x + 22, gy + 130);
    ctx.textAlign = 'right'; ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 18, 'num');
    ctx.fillText(it[2], x + tw - 18, gy + 128);
  });

  // 名次分布柱状图
  const cy = 500, ch = 300;
  ctx.fillStyle = pal.panel; rr(ctx, 68, cy, 944, ch, 22); ctx.fill();
  ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, 68, cy, 944, ch, 22); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.text; ctx.font = fontStr(500, 30, 'cn');
  ctx.fillText('名次分布', 96, cy + 48);
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 21, 'cn');
  ctx.fillText('每档名次出现次数', 222, cy + 47);
  const baseY = cy + ch - 52, topY = cy + 78, plotH = baseY - topY;
  const maxCount = Math.max(1, ...st.rankCounts.slice(1));
  ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(98, baseY + 0.5); ctx.lineTo(984, baseY + 0.5); ctx.stroke();
  const colW = (984 - 112) / BOAT_COUNT;
  for (let r = 1; r <= BOAT_COUNT; r++) {
    const count = st.rankCounts[r] || 0;
    const bw = 42;
    const bx = 112 + (r - 1) * colW + (colW - bw) / 2;
    const bh = count > 0 ? Math.max(8, (count / maxCount) * plotH) : 0;
    if (bh > 0) {
      ctx.fillStyle = r === 1 ? pal.gold : (r <= 3 ? pal.accent2 : 'rgba(160,205,214,0.62)');
      rr(ctx, bx, baseY - bh, bw, bh + 2, 6); ctx.fill();
      ctx.fillStyle = pal.text; ctx.font = fontStr(700, 26, 'num'); ctx.textAlign = 'center';
      ctx.fillText(String(count), bx + bw / 2, baseY - bh - 9);
    } else {
      ctx.fillStyle = pal.faint; rr(ctx, bx, baseY - 3, bw, 4, 2); ctx.fill();
    }
    ctx.fillStyle = r <= 3 ? pal.text : pal.muted; ctx.font = fontStr(600, 23, 'num'); ctx.textAlign = 'center';
    ctx.fillText(`P${r}`, bx + bw / 2, baseY + 30);
  }

  // 近期战绩条带
  const ry = 844;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.text; ctx.font = fontStr(500, 30, 'cn');
  ctx.fillText('近期战绩', 70, ry + 38);
  ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 22, 'num');
  ctx.textAlign = 'right';
  ctx.fillText('LATEST →', 1014, ry + 36);
  if (!st.recent.length) {
    ctx.textAlign = 'left'; ctx.fillStyle = pal.muted; ctx.font = fontStr(400, 30, 'cn');
    ctx.fillText('还没有完赛记录，去完成第一场比赛吧。', 70, ry + 104);
  } else {
    const n = st.recent.length;
    const chipW = Math.min(86, (944 - (n - 1) * 10) / n), chipH = 72;
    st.recent.forEach((x, i) => {
      const cx0 = 68 + i * (chipW + 10);
      const first = x.rank === 1;
      ctx.fillStyle = first ? pal.gold : (x.rank <= 3 ? 'rgba(95,240,208,0.22)' : pal.panel);
      rr(ctx, cx0, ry + 62, chipW, chipH, 14); ctx.fill();
      ctx.strokeStyle = first ? pal.gold : pal.line; ctx.lineWidth = 1.5; rr(ctx, cx0, ry + 62, chipW, chipH, 14); ctx.stroke();
      ctx.fillStyle = first ? pal.ink : pal.text;
      ctx.font = fontStr(800, 38, 'num'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`P${x.rank}`, cx0 + chipW / 2, ry + 62 + chipH / 2 - 2);
    });
    ctx.textBaseline = 'alphabetic';
  }

  // 最近比赛列表
  const ly = 990;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.text; ctx.font = fontStr(500, 30, 'cn');
  ctx.fillText('最近比赛', 70, ly + 20);
  const rows = st.records.slice(0, 4);
  rows.forEach((r, i) => {
    const y = ly + 46 + i * 66;
    ctx.fillStyle = i % 2 === 0 ? pal.panel : 'rgba(255,255,255,0.025)';
    rr(ctx, 68, y, 944, 56, 12); ctx.fill();
    const d = new Date(r.date || Date.now());
    const ds = `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left'; ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 26, 'num');
    ctx.fillText(ds, 88, y + 29);
    ctx.fillStyle = pal.text; ctx.font = fontStr(400, 27, 'cn');
    ctx.fillText(trackNameFor(r), 160, y + 29);
    const diff = DIFFICULTIES[r.difficulty];
    ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 22, 'cn');
    ctx.fillText(`${diff ? diff.labelZh : ''}难度`, 382, y + 29);
    ctx.textAlign = 'right';
    ctx.fillStyle = r.rank === 1 ? pal.gold : (r.rank <= 3 ? pal.accent2 : pal.text);
    ctx.font = fontStr(400, 28, 'cn');
    ctx.fillText(resultLabel(r), 812, y + 29);
    ctx.fillStyle = pal.text; ctx.font = fontStr(600, 30, 'num');
    ctx.fillText(r.outcome === 'timeout' ? `时间到 ${r.progress}%` : formatRaceTime(r.raceTime), 988, y + 29);
    ctx.textBaseline = 'alphabetic';
  });

  // 底部总结
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 24, 'cn');
  ctx.fillText(`累计里程 ${(st.totalDistance / 1000).toFixed(1)} km · 原地打转 ${st.totalSpins} 次 · 极速 ${st.topSpeed} km/h`, 70, 1330);
  drawPosterFooter(ctx, pal);
}

function renderShareCard(ctx, payload, snapshot) {
  ctx.save();
  ctx.clearRect(0, 0, POSTER_W, POSTER_H);
  ctx.textBaseline = 'alphabetic';
  if (payload.mode === 'history') drawHistoryPoster(ctx, payload);
  else drawRacePoster(ctx, Object.assign({}, payload, { snapshot: snapshot !== undefined ? snapshot : payload.snapshot }));
  ctx.restore();
}

function createShareCanvas(payload, snapshot) {
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_W; canvas.height = POSTER_H;
  const ctx = canvas.getContext('2d');
  renderShareCard(ctx, payload, snapshot);
  return canvas;
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (blob) { resolve(blob); return; }
        resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
      }, 'image/png');
    } else {
      resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
    }
  });
}

function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',');
  const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/png';
  const bin = atob(parts[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function posterFileName(payload) {
  const d = new Date();
  const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  if (payload.mode === 'history') return `tidebreaker-archive-${date}.png`;
  const r = payload.record;
  return `tidebreaker-${r.trackId || 'race'}-P${r.rank}-${date}.png`;
}
