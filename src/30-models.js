/* ==========================================================================
   30-models.js — 摩托艇、道具、障碍物、浮标与起终点门的程序化 3D 模型
   ========================================================================== */

function darkenRgb(rgb, f) { return [rgb[0] * f, rgb[1] * f, rgb[2] * f]; }
function lightenRgb(rgb, f) { return [rgb[0] + (255 - rgb[0]) * f, rgb[1] + (255 - rgb[1]) * f, rgb[2] + (255 - rgb[2]) * f]; }

// 局部坐标 -> 世界坐标（绕 Y 轴偏航 yaw，与赛道前进 yaw 约定一致：+Z 为船头）
function localToWorld(lx, ly, lz, ox, oy, oz, yaw, scale = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [ox + (lx * c + lz * s) * scale, oy + ly * scale, oz + (-lx * s + lz * c) * scale];
}

// 收集静态世界面片（带昼夜双色），供 TrackGeometry 分块复用
function createStaticSink(paletteDay, paletteNight) {
  const faces = [];
  const resolve = (key) => {
    if (typeof key === 'string') {
      if (key.charCodeAt(0) === 35) { const c = hexToRgb(key); return [c, c]; }
      return [hexToRgb(paletteDay[key] || '#888888'), hexToRgb(paletteNight[key] || paletteDay[key] || '#888888')];
    }
    if (Array.isArray(key)) {
      if (typeof key[0] === 'number') return [key, key];
      return [hexToRgb(key[0]), hexToRgb(key[1] || key[0])];
    }
    return [hexToRgb(key.d), hexToRgb(key.n || key.d)];
  };
  const sink = {
    faces,
    add(verts, colorKey, opts = {}) {
      const flat = [];
      let cx = 0, cy = 0, cz = 0;
      const n = Array.isArray(verts[0]) ? verts.length : verts.length / 3;
      for (let i = 0; i < n; i++) {
        const x = Array.isArray(verts[0]) ? verts[i][0] : verts[i * 3];
        const y = Array.isArray(verts[0]) ? verts[i][1] : verts[i * 3 + 1];
        const z = Array.isArray(verts[0]) ? verts[i][2] : verts[i * 3 + 2];
        flat.push(x, y, z); cx += x; cy += y; cz += z;
      }
      if (n < 3) return;
      const [cd, cn] = resolve(colorKey);
      const nrm = polyNormal(flat);
      const face = {
        v: flat, n: nrm, c: [cx / n, cy / n, cz / n],
        cd, cn, e: opts.emissive || 0, a: opts.alpha === undefined ? 1 : opts.alpha,
        s: !!opts.seam,
      };
      if (opts.glow) face.glow = opts.glow;
      faces.push(face);
    },
    addLocal(pts, ox, oy, oz, yaw, scale, colorKey, opts = {}) {
      const out = [];
      for (let i = 0; i < pts.length; i++) out.push(localToWorld(pts[i][0], pts[i][1], pts[i][2], ox, oy, oz, yaw, scale));
      sink.add(out, colorKey, opts);
    },
  };
  return sink;
}

// 便捷：带偏航的盒子（底面在 y0，中心位于 x,z），仅生成顶面与四个侧面
function sinkBox(sink, x, y0, z, w, h, d, yaw, colorKey, opts = {}) {
  const hw = w / 2, hd = d / 2;
  const y1 = y0 + h;
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y0, z, yaw, 1);
  const a = P(-hw, 0, -hd), b = P(hw, 0, -hd), c = P(hw, 0, hd), dd = P(-hw, 0, hd);
  const e = P(-hw, h, -hd), f = P(hw, h, -hd), g = P(hw, h, hd), hh = P(-hw, h, hd);
  const topKey = opts.topKey || colorKey;
  sink.add([e, f, g, hh], topKey, opts);
  sink.add([a, b, f, e], colorKey, opts);
  sink.add([b, c, g, f], opts.sideKey || colorKey, opts);
  sink.add([c, dd, hh, g], colorKey, opts);
  sink.add([dd, a, e, hh], opts.sideKey || colorKey, opts);
  if (opts.bottom) sink.add([a, dd, c, b], colorKey, opts);
}

// 四棱锥（树冠层、屋顶、伞盖）
function sinkPyramid(sink, x, y0, z, halfW, height, yaw, colorKey, opts = {}) {
  const base = [[-halfW, 0, -halfW], [halfW, 0, -halfW], [halfW, 0, halfW], [-halfW, 0, halfW]].map((p) => localToWorld(p[0], p[1], p[2], x, y0, z, yaw, 1));
  const apex = [x, y0 + height, z];
  for (let i = 0; i < 4; i++) sink.add([base[i], base[(i + 1) % 4], apex], colorKey, opts);
}

// 细四棱柱 / 倾斜树干
function sinkPrism(sink, x, z, y0, y1, r0, r1, leanX, leanZ, yaw, colorKey, opts = {}) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const ring = (y, r, ox, oz) => [[-r, 0, -r], [r, 0, -r], [r, 0, r], [-r, 0, r]].map((p) => [
    x + ox + p[0] * c + p[2] * s, y, z + oz - p[0] * s + p[2] * c,
  ]);
  const A = ring(y0, r0, 0, 0), B = ring(y1, r1, leanX, leanZ);
  for (let i = 0; i < 4; i++) sink.add([A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]], colorKey, opts);
}

/* ----------------------------- 场景道具模型 ----------------------------- */

function modelPalm(sink, x, y, z, yaw, scale) {
  const h = 4.4 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.55, 0.25 * scale, 0.2 * scale, 0.18 * scale, 0.05 * scale, yaw + 0.4, 'trunk');
  const tx = x + 0.38 * scale, tz = z + 0.1 * scale;
  sinkPrism(sink, tx, tz, y + h * 0.55, y + h, 0.2 * scale, 0.13 * scale, 0.16 * scale, 0.06 * scale, yaw + 0.9, 'trunk');
  const cx = tx + 0.2 * scale, cy = y + h, cz = tz + 0.08 * scale;
  const fronds = 7;
  for (let k = 0; k < fronds; k++) {
    const a = yaw + k * (Math.PI * 2 / fronds) + 0.25;
    const dx = Math.cos(a), dz = Math.sin(a);
    const px = -dz, pz = dx;
    const L = (2.1 + (k % 3) * 0.22) * scale;
    const inner = [cx + dx * 0.12 * scale, cy + 0.03 * scale, cz + dz * 0.12 * scale];
    const left = [cx + dx * 0.62 * L + px * 0.38 * L, cy + 0.34 * scale, cz + dz * 0.62 * L + pz * 0.38 * L];
    const tip = [cx + dx * L, cy - 0.62 * scale, cz + dz * L];
    const right = [cx + dx * 0.62 * L - px * 0.38 * L, cy + 0.34 * scale, cz + dz * 0.62 * L - pz * 0.38 * L];
    sink.add([inner, left, tip, right], k % 3 === 0 ? 'leaf2' : 'leaf1');
  }
  sinkBox(sink, cx, cy - 0.16 * scale, cz, 0.34 * scale, 0.22 * scale, 0.34 * scale, yaw, 'trunk');
}

function modelPine(sink, x, y, z, yaw, scale) {
  const h = 5.2 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.42, 0.24 * scale, 0.18 * scale, 0, 0, yaw, 'trunk');
  sinkPyramid(sink, x, y + h * 0.26, z, 1.55 * scale, h * 0.38, yaw, 'leaf1');
  sinkPyramid(sink, x, y + h * 0.5, z, 1.22 * scale, h * 0.36, yaw + Math.PI / 4, 'leaf2');
  sinkPyramid(sink, x, y + h * 0.72, z, 0.86 * scale, h * 0.36, yaw, 'leaf1');
}

function modelRock(sink, x, y, z, yaw, scale, colorKey = 'rock') {
  const r = makeRng(Math.floor((x * 13.1 + z * 7.7) * 100) >>> 0);
  const pts = [];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a = yaw + i * Math.PI * 2 / n + r() * 0.3;
    const rr = (0.95 + r() * 0.45) * scale;
    pts.push([x + Math.cos(a) * rr, y + (r() * 0.35) * scale, z + Math.sin(a) * rr]);
  }
  const top = [x + (r() - 0.5) * 0.4 * scale, y + (1.55 + r() * 0.5) * scale, z + (r() - 0.5) * 0.4 * scale];
  for (let i = 0; i < n; i++) {
    sink.add([pts[i], pts[(i + 1) % n], top], i % 2 ? colorKey : 'rockDark');
  }
}

function modelHut(sink, x, y, z, yaw, scale) {
  sinkBox(sink, x, y, z, 3.6 * scale, 2.1 * scale, 2.8 * scale, yaw, 'wood', { sideKey: 'trunk' });
  sinkPyramid(sink, x, y + 2.1 * scale, z, 2.65 * scale, 1.75 * scale, yaw + Math.PI / 4, 'accent1');
  // 门口
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const fz = 1.41 * scale, hw = 0.5 * scale;
  const P = (lx, ly, lz) => [x + (lx * c + lz * s), y + ly, z + (-lx * s + lz * c)];
  sink.add([P(-hw, 0.05, fz), P(hw, 0.05, fz), P(hw, 1.35 * scale, fz), P(-hw, 1.35 * scale, fz)], 'rockDark');
}

function modelUmbrella(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 2.6 * scale, 0.08 * scale, 0.07 * scale, 0, 0, yaw, 'misc');
  sinkPyramid(sink, x, y + 2.25 * scale, z, 1.85 * scale, 0.95 * scale, yaw + Math.PI / 4, 'accent1');
}

function modelLighthouse(sink, x, y, z, yaw, scale) {
  const h = 10.5 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.36, 1.08 * scale, 0.86 * scale, 0, 0, yaw, 'misc');
  sinkPrism(sink, x, z, y + h * 0.36, y + h * 0.48, 0.9 * scale, 0.86 * scale, 0, 0, yaw, 'accent1');
  sinkPrism(sink, x, z, y + h * 0.48, y + h * 0.86, 0.84 * scale, 0.62 * scale, 0, 0, yaw, 'misc');
  sinkPrism(sink, x, z, y + h * 0.86, y + h * 0.9, 0.88 * scale, 0.88 * scale, 0, 0, yaw, 'rockDark');
  // 灯室（自发光）
  sinkPrism(sink, x, z, y + h * 0.9, y + h * 0.985, 0.56 * scale, 0.56 * scale, 0, 0, yaw, ['#fff2b0', '#ffe08a'], { emissive: 0.95 });
  sinkPyramid(sink, x, y + h * 0.985, z, 0.86 * scale, 1.15 * scale, yaw, 'accent1');
  return [x, y + h * 0.945, z];
}

function modelTorchTower(sink, x, y, z, yaw, scale) {
  const h = 8.5 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.55, 1.25 * scale, 0.92 * scale, 0, 0, yaw, 'rockDark');
  sinkPrism(sink, x, z, y + h * 0.55, y + h * 0.86, 0.92 * scale, 0.64 * scale, 0, 0, yaw, 'rock');
  sinkPrism(sink, x, z, y + h * 0.86, y + h * 0.95, 0.82 * scale, 0.82 * scale, 0, 0, yaw, 'rockDark');
  sinkPyramid(sink, x, y + h * 0.95, z, 0.55 * scale, 1.3 * scale, yaw, 'accent1', { emissive: 0.9 });
  return [x, y + h * 1.08, z];
}

function modelTorch(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 2.0 * scale, 0.12 * scale, 0.09 * scale, 0, 0, yaw, 'rockDark');
  sinkPyramid(sink, x, y + 1.95 * scale, z, 0.44 * scale, 0.95 * scale, yaw + 0.5, 'accent1', { emissive: 0.85 });
  sinkPyramid(sink, x, y + 2.15 * scale, z, 0.28 * scale, 0.7 * scale, yaw + 1.2, 'accent2', { emissive: 0.95 });
  return [x, y + 2.55 * scale, z];
}

function modelDeadTree(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 3.4 * scale, 0.2 * scale, 0.1 * scale, 0.1 * scale, 0, yaw, 'trunk');
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y, z, yaw, scale);
  sink.add([P(-0.12, 2.0, 0), P(-1.3, 4.2, 0.2), P(-1.0, 4.35, 0.2), P(0.06, 2.3, 0)], 'trunk');
  sink.add([P(0.08, 2.4, 0.05), P(1.25, 3.9, -0.25), P(1.0, 4.15, -0.25), P(-0.04, 2.7, 0.05)], 'trunk');
}

function modelStone(sink, x, y, z, yaw, scale) {
  sinkBox(sink, x, y, z, 1.1 * scale, 2.6 * scale, 1.1 * scale, yaw, 'rock', { topKey: 'rockDark' });
  sinkBox(sink, x, y + 2.6 * scale, z, 1.5 * scale, 0.35 * scale, 1.5 * scale, yaw, 'misc');
}

function modelFlag(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 4.2 * scale, 0.07 * scale, 0.05 * scale, 0, 0, yaw, 'misc');
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y, z, yaw, scale);
  sink.add([P(0.05, 4.15, 0), P(1.85, 3.85, 0.12), P(0.05, 3.4, 0), P(1.85, 3.15, 0.12)], 'accent1');
  sink.add([P(0.05, 3.4, 0), P(1.85, 3.15, 0.12), P(0.05, 2.85, 0), P(1.85, 2.45, 0.12)], 'accent2');
}

function modelDriftwood(sink, x, y, z, yaw, scale) {
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y, z, yaw, scale);
  sink.add([P(-1.3, 0.15, 0), P(1.3, 0.25, 0), P(1.3, 0.5, 0), P(-1.3, 0.4, 0)], 'wood');
  sink.add([P(-1.0, 0.1, 0.35), P(0.9, 0.2, 0.35), P(0.9, 0.38, 0.35), P(-1.0, 0.28, 0.35)], 'rockDark');
  sink.add([P(-0.3, 0.45, -0.12), P(0.75, 0.95, -0.12), P(0.75, 1.1, -0.12), P(-0.3, 0.6, -0.12)], 'wood');
}

// 根据主题与随机数在岸上生成道具，返回需要发光的点
function buildProp(sink, type, x, y, z, yaw, scale, track) {
  switch (type) {
    case 'palm': modelPalm(sink, x, y, z, yaw, scale); return [];
    case 'pine': modelPine(sink, x, y, z, yaw, scale); return [];
    case 'rock': modelRock(sink, x, y, z, yaw, scale); return [];
    case 'hut': modelHut(sink, x, y, z, yaw, scale); return [];
    case 'umbrella': modelUmbrella(sink, x, y, z, yaw, scale); return [];
    case 'lighthouse': return [modelLighthouse(sink, x, y, z, yaw, scale)];
    case 'torchTower': return [modelTorchTower(sink, x, y, z, yaw, scale)];
    case 'torch': return [modelTorch(sink, x, y, z, yaw, scale)];
    case 'deadTree': modelDeadTree(sink, x, y, z, yaw, scale); return [];
    case 'stone': modelStone(sink, x, y, z, yaw, scale); return [];
    case 'flag': modelFlag(sink, x, y, z, yaw, scale); return [];
    case 'driftwood': modelDriftwood(sink, x, y, z, yaw, scale); return [];
    default: modelRock(sink, x, y, z, yaw, scale); return [];
  }
}

/* ----------------------------- 浮标与障碍物 ----------------------------- */

function buildEdgeMarker(sink, x, y, z, yaw, colorKey) {
  // 浮标：四棱锥 + 顶部小灯
  sinkPyramid(sink, x, y - 0.05, z, 0.42, 1.25, yaw + Math.PI / 4, colorKey);
  sinkPyramid(sink, x, y + 0.78, z, 0.2, 0.45, yaw, 'misc', { emissive: 0.6 });
  return [x, y + 1.45, z];
}

function buildObstacleModel(sink, type, x, z, yaw, scale, seed) {
  const r = makeRng(seed);
  const glows = [];
  if (type === 'rock') {
    const n = 6; const pts = [];
    for (let i = 0; i < n; i++) {
      const a = yaw + i * Math.PI * 2 / n + r() * 0.26;
      const rr = (1.55 + r() * 0.5) * scale;
      pts.push([x + Math.cos(a) * rr, 0.15 + r() * 0.3, z + Math.sin(a) * rr]);
    }
    const top = [x + 0.15, 2.7 * scale + r() * 0.5, z - 0.12];
    for (let i = 0; i < n; i++) sink.add([pts[i], pts[(i + 1) % n], top], i % 2 ? 'rock' : 'rockDark');
    // 次级小礁石
    const sx = x + Math.cos(yaw + 1.2) * 2.1 * scale, sz = z + Math.sin(yaw + 1.2) * 2.1 * scale;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + yaw;
      const p1 = [sx + Math.cos(a) * 0.7 * scale, 0.05, sz + Math.sin(a) * 0.7 * scale];
      const p2 = [sx + Math.cos(a + Math.PI / 2) * 0.7 * scale, 0.05, sz + Math.sin(a + Math.PI / 2) * 0.7 * scale];
      sink.add([p1, p2, [sx, 0.95 * scale, sz]], i % 2 ? 'rockDark' : 'rock');
    }
  } else if (type === 'pylon') {
    // 红白相间的警戒桩
    sinkPrism(sink, x, z, -0.15, 0.9 * scale, 1.05 * scale, 0.98 * scale, 0, 0, yaw, 'accent1');
    sinkPrism(sink, x, z, 0.9 * scale, 1.65 * scale, 0.96 * scale, 0.9 * scale, 0, 0, yaw, 'misc');
    sinkPrism(sink, x, z, 1.65 * scale, 2.25 * scale, 0.88 * scale, 0.8 * scale, 0, 0, yaw, 'accent1');
    sinkPrism(sink, x, z, 2.25 * scale, 2.5 * scale, 0.84 * scale, 0.4 * scale, 0, 0, yaw, 'rockDark');
    sinkPyramid(sink, x, 2.45 * scale, z, 0.3 * scale, 0.55 * scale, yaw + 0.4, 'accent2', { emissive: 0.95 });
    glows.push([x, 2.95 * scale, z, 'accent2']);
  } else {
    // 漂浮货箱与油桶
    const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, 0, z, yaw, scale);
    const hw = 1.05, hd = 1.05, y0 = 0.12, y1 = 1.72;
    const b = [P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0, hd), P(-hw, y0, hd)];
    const t = [P(-hw, y1, -hd), P(hw, y1, -hd), P(hw, y1, hd), P(-hw, y1, hd)];
    sink.add([t[0], t[1], t[2], t[3]], 'wood');
    for (let i = 0; i < 4; i++) sink.add([b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]], i % 2 ? 'wood' : 'trunk');
    // 警示条
    const s0 = P(-hw * 1.01, 1.25, hd * 1.01), s1 = P(hw * 1.01, 1.25, hd * 1.01), s2 = P(hw * 1.01, 1.5, hd * 1.01), s3 = P(-hw * 1.01, 1.5, hd * 1.01);
    sink.add([s0, s1, s2, s3], 'accent2', { emissive: 0.3 });
    sinkPyramid(sink, x, y1 + 0.0, z, 0.34, 0.6, yaw + 0.3, 'accent1', { emissive: 0.85 });
    glows.push([x, 2.65 * scale, z, 'accent2']);
  }
  return glows;
}

/* ----------------------------- 起终点门 ----------------------------- */

// 在指定弧长 s 处架设跨越水道的门架（start 为起终点门，split 为分段计时门）
function buildGate(sink, geo, s, kind, glowsOut) {
  const hw = geo.halfWidth;
  const sample = geo.sample(s);
  const c = sample.x, cz = sample.z, rx = sample.rx, rz = sample.rz;
  const fx = sample.tx, fz = sample.tz;
  const yaw = Math.atan2(fx, fz);
  const isStart = kind === 'start';
  const span = hw + 1.9;
  const height = isStart ? 8.6 : 7.2;
  const pillarW = isStart ? 1.15 : 0.85;
  const baseY = 0.25;
  const mk = (lat, y, ahead) => [c + rx * lat + fx * ahead, y, cz + rz * lat + fz * ahead];
  const sideSigns = [-1, 1];
  for (const side of sideSigns) {
    const lat = side * span;
    const cx = c + rx * lat, czp = cz + rz * lat;
    sinkBox(sink, cx, baseY, czp, pillarW, height * 0.45, pillarW, yaw, 'misc');
    sinkBox(sink, cx, baseY + height * 0.45, czp, pillarW, height * 0.2, pillarW, yaw, 'accent1');
    sinkBox(sink, cx, baseY + height * 0.65, czp, pillarW, height * 0.35, pillarW, yaw, 'misc');
    // 柱顶灯
    sinkBox(sink, cx, baseY + height, czp, pillarW * 0.8, 0.5, pillarW * 0.8, yaw, 'accent2', { emissive: 0.95 });
    glowsOut.push({ x: cx, y: baseY + height + 0.25, z: czp, color: isStart ? 'accent2' : 'accent3', size: 1.9, kind: 'gate' });
  }
  // 横梁：上弦杆与下弦杆 + 中央横幅
  const beamY = baseY + height - 0.25;
  const t = 0.55; // 横梁前后厚度
  const mkQuad = (side, yTop, yBot, lat0, lat1, colorKey, opts) => {
    const a0 = mk(lat0, yTop, side * t * 0.5), a1 = mk(lat1, yTop, side * t * 0.5);
    const b1 = mk(lat1, yBot, side * t * 0.5), b0 = mk(lat0, yBot, side * t * 0.5);
    sink.add(side > 0 ? [a0, a1, b1, b0] : [a1, a0, b0, b1], colorKey, opts);
  };
  // 顶梁
  for (const side of [-1, 1]) mkQuad(side, beamY + 1.0, beamY + 0.2, -span, span, 'rockDark');
  sink.add([mk(-span, beamY + 1.0, -t / 2), mk(span, beamY + 1.0, -t / 2), mk(span, beamY + 1.0, t / 2), mk(-span, beamY + 1.0, t / 2)], 'rockDark');
  sink.add([mk(-span, beamY + 0.2, -t / 2), mk(span, beamY + 0.2, -t / 2), mk(span, beamY + 0.2, t / 2), mk(-span, beamY + 0.2, t / 2)], 'misc');
  // 横幅
  const bannerTop = beamY + 0.2, bannerBot = beamY - 1.25;
  if (isStart) {
    // 棋盘格终点横幅（横跨水道的 8 列 × 2 行）
    const cols = 8, rows = 2;
    for (const side of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        for (let cI = 0; cI < cols; cI++) {
          const lat0 = -span + 0.6 + (2 * span - 1.2) * cI / cols;
          const lat1 = -span + 0.6 + (2 * span - 1.2) * (cI + 1) / cols;
          const yT = bannerTop - (bannerTop - bannerBot) * r / rows;
          const yB = bannerTop - (bannerTop - bannerBot) * (r + 1) / rows;
          const light = (r + cI) % 2 === 0;
          mkQuad(side, yT, yB, lat0, lat1, light ? ['#ffffff', '#e9f2ff'] : ['#101820', '#0a1220'], { emissive: 0.45 });
        }
      }
    }
    // 横幅下方居中红条
    for (const side of [-1, 1]) mkQuad(side, bannerBot + 0.62, bannerBot + 0.05, -4.2, 4.2, 'accent1', { emissive: 0.5 });
    for (const side of [-1, 1]) mkQuad(side, bannerBot + 0.05, bannerBot - 0.35, -span, span, 'rockDark');
  } else {
    for (const side of [-1, 1]) {
      mkQuad(side, bannerTop, bannerBot, -span * 0.55, span * 0.55, 'accent3', { emissive: 0.45 });
      mkQuad(side, bannerTop, bannerBot, -span, -span * 0.55, 'rockDark');
      mkQuad(side, bannerTop, bannerBot, span * 0.55, span, 'rockDark');
    }
  }
  // 横梁中央灯
  glowsOut.push({ x: c, y: beamY + 0.3, z: cz, color: isStart ? 'accent2' : 'accent3', size: 2.3, kind: 'gate' });
  // 起点棋盘格水线（s=0 前后两排）
  if (isStart) {
    const cols = Math.max(8, Math.round(hw * 0.8));
    const cellW = (2 * hw) / cols;
    for (let row = 0; row < 2; row++) {
      const sA = -1.7 + row * 1.7, sB = sA + 1.7;
      const sa = geo.sample(sA), sb = geo.sample(sB);
      for (let col = 0; col < cols; col++) {
        const l0 = -hw + col * cellW, l1 = l0 + cellW;
        const P = (sm, lat) => [sm.x + sm.rx * lat, 0.105, sm.z + sm.rz * lat];
        const light = (row + col) % 2 === 0;
        sink.add([P(sa, l0), P(sa, l1), P(sb, l1), P(sb, l0)], light ? ['#ffffff', '#eaf3ff'] : ['#0b141c', '#07101c'], { emissive: 0.62 });
      }
    }
  }
}

/* ----------------------------- 玩家与 AI 摩托艇 ----------------------------- */

function orientedBoxFacesM(a, b, w, h) {
  const axis = v3norm(v3sub(b, a));
  let upRef = [0, 1, 0];
  if (Math.abs(v3dot(axis, upRef)) > 0.95) upRef = [0, 0, 1];
  const side = v3norm(v3cross(axis, upRef));
  const up2 = v3cross(side, axis);
  const corners = (p) => [
    v3add(v3add(p, v3scale(side, w / 2)), v3scale(up2, h / 2)),
    v3add(v3add(p, v3scale(side, -w / 2)), v3scale(up2, h / 2)),
    v3add(v3add(p, v3scale(side, -w / 2)), v3scale(up2, -h / 2)),
    v3add(v3add(p, v3scale(side, w / 2)), v3scale(up2, -h / 2)),
  ];
  const A = corners(a), B = corners(b);
  const quads = [];
  for (let i = 0; i < 4; i++) quads.push([A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]]);
  return quads;
}

function buildBoatMesh(livery) {
  const faces = [];
  const primary = hexToRgb(livery.primary);
  const secondary = hexToRgb(livery.secondary);
  const accent = hexToRgb(livery.accent);
  const suit = hexToRgb(livery.suit);
  const helmet = hexToRgb(livery.helmet);
  const dark = [18, 25, 32];
  const add = (pts, rgb, opts = {}) => {
    const flat = [];
    let cx = 0, cy = 0, cz = 0;
    // 所有摩托艇宽度缩短一半：横向坐标统一乘以 BOAT_WIDTH_SCALE
    for (let i = 0; i < pts.length; i++) { const sx = pts[i][0] * BOAT_WIDTH_SCALE; flat.push(sx, pts[i][1], pts[i][2]); cx += sx; cy += pts[i][1]; cz += pts[i][2]; }
    faces.push({ v: flat, n: polyNormal(flat), c: [cx / pts.length, cy / pts.length, cz / pts.length], col: rgb, e: opts.emissive || 0 });
  };
  const box = (cx, cy, cz, w, h, d, rgb, skipBottom = true, topRgb = null) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const p = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    add([p[4], p[5], p[6], p[7]], topRgb || rgb);
    add([p[0], p[1], p[5], p[4]], rgb);
    add([p[1], p[2], p[6], p[5]], rgb);
    add([p[2], p[3], p[7], p[6]], rgb);
    add([p[3], p[0], p[4], p[7]], rgb);
    if (!skipBottom) add([p[0], p[3], p[2], p[1]], rgb);
  };

  // 1) 艇体放样：四个横截面，六条纵向面片带
  const SEC = [
    { z: -1.80, hw: 0.54, yb: 0.36, yc: 0.50, yt: 0.78 },
    { z: -0.45, hw: 0.80, yb: 0.12, yc: 0.39, yt: 0.86 },
    { z: 0.85, hw: 0.60, yb: 0.25, yc: 0.47, yt: 0.90 },
    { z: 1.98, hw: 0.05, yb: 0.62, yc: 0.70, yt: 0.94 },
  ];
  const rings = SEC.map((s) => [
    [-s.hw * 0.88, s.yt, s.z], // 0 左甲板缘
    [-s.hw, s.yc, s.z],        // 1 左舷折线
    [0, s.yb, s.z],            // 2 龙骨
    [s.hw, s.yc, s.z],         // 3 右舷折线
    [s.hw * 0.88, s.yt, s.z],  // 4 右甲板缘
    [0, s.yt + 0.05, s.z],     // 5 甲板中线
  ]);
  const deckCol = darkenRgb(primary, 0.82);
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    const front = i === rings.length - 2;
    const sideCol = front ? accent : primary;
    const dkCol = front ? darkenRgb(accent, 0.85) : deckCol;
    add([A[2], A[1], B[1], B[2]], secondary);
    add([A[2], A[3], B[3], B[2]], secondary);
    add([A[1], A[0], B[0], B[1]], sideCol);
    add([A[3], A[4], B[4], B[3]], sideCol);
    add([A[0], A[5], B[5], B[0]], dkCol);
    add([A[5], A[4], B[4], B[5]], dkCol);
  }
  // 艇尾封板与船首封板
  add([rings[0][0], rings[0][5], rings[0][4], rings[0][3], rings[0][2], rings[0][1]], darkenRgb(primary, 0.55));
  add([rings[3][1], rings[3][2], rings[3][3], rings[3][4], rings[3][5], rings[3][0]], accent);
  // 船头防撞条
  add([[-0.3, 0.93, 1.15], [0.3, 0.93, 1.15], [0.06, 0.96, 1.95], [-0.06, 0.96, 1.95]], secondary, { emissive: 0.1 });

  // 2) 座椅与靠背
  box(0, 1.03, -0.55, 0.48, 0.26, 1.32, dark, true, [32, 42, 52]);
  box(0, 1.23, -1.12, 0.44, 0.2, 0.16, dark, true);
  // 3) 骑手躯干（梯形截面）
  const torsoB = [[-0.2, 1.13, -0.5], [0.2, 1.13, -0.5], [0.2, 1.13, -0.24], [-0.2, 1.13, -0.24]];
  const torsoT = [[-0.3, 1.74, -0.4], [0.3, 1.74, -0.4], [0.27, 1.74, -0.14], [-0.27, 1.74, -0.14]];
  add([torsoB[3], torsoB[2], torsoT[2], torsoT[3]], suit);
  add([torsoB[1], torsoB[0], torsoT[0], torsoT[1]], suit);
  add([torsoB[0], torsoB[3], torsoT[3], torsoT[0]], suit);
  add([torsoB[2], torsoB[1], torsoT[1], torsoT[2]], suit);
  add([torsoT[0], torsoT[1], torsoT[2], torsoT[3]], accent);
  // 背部号码条
  add([[-0.12, 1.28, -0.245], [0.12, 1.28, -0.245], [0.15, 1.62, -0.155], [-0.15, 1.62, -0.155]], secondary, { emissive: 0.08 });
  // 4) 头盔与面罩
  box(0, 1.97, -0.16, 0.38, 0.36, 0.42, helmet, false, lightenRgb(helmet, 0.2));
  add([[-0.15, 1.9, 0.052], [0.15, 1.9, 0.052], [0.14, 2.05, 0.052], [-0.14, 2.05, 0.052]], [20, 28, 38]);
  // 头盔顶部条纹
  add([[-0.05, 2.155, -0.32], [0.05, 2.155, -0.32], [0.05, 2.155, 0.0], [-0.05, 2.155, 0.0]], primary);
  // 5) 手臂（握把）
  for (const s of [-1, 1]) {
    const quads = orientedBoxFacesM([s * 0.33, 1.66, -0.22], [s * 0.44, 1.34, 0.42], 0.14, 0.14);
    for (const q of quads) add(q, suit);
  }
  // 6) 车把立柱与横把
  for (const q of orientedBoxFacesM([0, 0.92, 0.42], [0, 1.34, 0.46], 0.1, 0.1)) add(q, dark);
  for (const q of orientedBoxFacesM([-0.52, 1.34, 0.46], [0.52, 1.34, 0.46], 0.1, 0.1)) add(q, dark);
  // 把手末端
  box(-0.52, 1.34, 0.46, 0.13, 0.14, 0.14, accent, false);
  box(0.52, 1.34, 0.46, 0.13, 0.14, 0.14, accent, false);
  // 7) 艇尾推进器
  box(0, 0.56, -1.9, 0.38, 0.32, 0.28, [20, 27, 34], false);
  return { faces, anchors: BOAT_ANCHORS, livery };
}

const BOAT_ANCHORS = {
  boost: [0, 0.56, -2.08],
  bow: [0, 1.0, 1.88],
  brakeL: [-0.18, 0.82, -1.82],
  brakeR: [0.18, 0.82, -1.82],
  turnL: [-0.43, 0.94, 0.35],
  turnR: [0.43, 0.94, 0.35],
  headTop: [0, 2.55, -0.1],
  sternL: [-0.26, 0.08, -1.7],
  sternR: [0.26, 0.08, -1.7],
};

function buildAllBoatMeshes() {
  return LIVERIES.map((lv) => buildBoatMesh(lv));
}

// 船体局部坐标 → 世界坐标（含横摇、纵摇、打圈旋转、浮沉）
function boatLocalToWorld(boat, lx, ly, lz) {
  const roll = boat.visRoll || 0, pitch = boat.visPitch || 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const x1 = lx * cr - ly * sr;
  const y1 = lx * sr + ly * cr;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y2 = y1 * cp + lz * sp;
  const z2 = -y1 * sp + lz * cp;
  return localToWorld(x1, y2, z2, boat.x, boat.visY || 0, boat.z, boat.visYaw, 1);
}

// 提交一艘赛艇的网格到渲染器
function submitBoat(renderer, boat, mesh, env, time) {
  const faces = mesh.faces;
  const roll = boat.visRoll || 0, pitch = boat.visPitch || 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(boat.visYaw), sy = Math.sin(boat.visYaw);
  const ox = boat.x, oy = boat.visY || 0, oz = boat.z;
  const camX = renderer.camera.pos[0], camY = renderer.camera.pos[1], camZ = renderer.camera.pos[2];
  const ld = env.lightDir;
  const amb = env.ambient, dif = env.diffuse;
  const fog = env.fog, fogStart = env.fogStart, fogEnd = env.fogEnd;
  const visited = {};
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    // 旋转法线：roll(Z) -> pitch(X) -> yaw(Y)
    let n = face.n;
    let nx = n[0] * cr - n[1] * sr, ny = n[0] * sr + n[1] * cr, nz = n[2];
    const ny2 = ny * cp + nz * sp, nz2 = -ny * sp + nz * cp;
    const wnx = nx * cy + nz2 * sy, wny = ny2, wnz = -nx * sy + nz2 * cy;
    // 旋转顶点
    const v = face.v;
    const out = [];
    for (let i = 0; i < v.length; i += 3) {
      const lx = v[i], ly = v[i + 1], lz = v[i + 2];
      const x1 = lx * cr - ly * sr, y1 = lx * sr + ly * cr;
      const y2 = y1 * cp + lz * sp, z2 = -y1 * sp + lz * cp;
      out.push(ox + x1 * cy + z2 * sy, oy + y2, oz - x1 * sy + z2 * cy);
    }
    // 面中心（约等于原点 + 旋转中心）
    const c = face.c;
    const c1x = c[0] * cr - c[1] * sr, c1y = c[0] * sr + c[1] * cr;
    const c2y = c1y * cp + c[2] * sp, c2z = -c1y * sp + c[2] * cp;
    const ccx = ox + c1x * cy + c2z * sy, ccy = oy + c2y, ccz = oz - c1x * sy + c2z * cy;
    // 双面光照：法线翻向相机
    const vx = camX - ccx, vy = camY - ccy, vz = camZ - ccz;
    const vb = Math.hypot(vx, vy, vz) || 1;
    const facing = (wnx * vx + wny * vy + wnz * vz) / vb;
    const sgn = facing >= 0 ? 1 : -1;
    const ndl = Math.max(0, (wnx * sgn) * ld[0] + (wny * sgn) * ld[1] + (wnz * sgn) * ld[2]);
    const light = face.e > 0 ? 1 : amb + dif * ndl;
    const col = face.col;
    let r = col[0] * light, g = col[1] * light, b = col[2] * light;
    if (face.e > 0) {
      const k = face.e;
      r = r * (1 - k) + (col[0] + 18) * k; g = g * (1 - k) + (col[1] + 18) * k; b = b * (1 - k) + (col[2] + 18) * k;
    }
    const fogT = clamp((vb - fogStart) / (fogEnd - fogStart), 0, 0.82);
    r = r * (1 - fogT) + fog[0] * fogT; g = g * (1 - fogT) + fog[1] * fogT; b = b * (1 - fogT) + fog[2] * fogT;
    const fill = rgbCss(r, g, b);
    renderer.addPolyFlat(out, fill, { seam: false });
  }
}
