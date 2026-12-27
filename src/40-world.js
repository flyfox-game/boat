/* ==========================================================================
   40-world.js — 赛道几何、分块网格、障碍/门架/道具布置、天空与水面渲染
   ========================================================================== */

const TRACK_DS = 4;
const CHUNK_SEGS = 4;
const WATER_COLS = 4;
const CHUNK_CULL_DIST = 160;

function buildCenterline(def) {
  const n = def.radial.length;
  const controls = [];
  for (let i = 0; i < n; i++) {
    const a = (def.rotation || 0) + (i * Math.PI * 2) / n;
    const r = def.baseRadius * def.radial[i];
    controls.push([Math.cos(a) * r * def.scaleX, Math.sin(a) * r * def.scaleZ]);
  }
  // 闭合 Catmull-Rom 密集采样
  const sub = 40;
  const dense = [];
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
  };
  for (let i = 0; i < n; i++) {
    const p0 = controls[(i - 1 + n) % n], p1 = controls[i], p2 = controls[(i + 1) % n], p3 = controls[(i + 2) % n];
    for (let k = 0; k < sub; k++) dense.push(cr(p0, p1, p2, p3, k / sub));
  }
  const dn = dense.length;
  const cum = new Float64Array(dn + 1);
  for (let i = 0; i < dn; i++) {
    const a = dense[i], b = dense[(i + 1) % dn];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const total = cum[dn];
  const N = Math.round(total / TRACK_DS);
  const ds = total / N;
  // 等弧长重采样
  const cx = new Float64Array(N), cz = new Float64Array(N);
  let j = 0;
  for (let k = 0; k < N; k++) {
    const target = k * ds;
    while (j < dn - 1 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = (target - cum[j]) / seg;
    const a = dense[j], b = dense[(j + 1) % dn];
    cx[k] = a[0] + (b[0] - a[0]) * t;
    cz[k] = a[1] + (b[1] - a[1]) * t;
  }
  const compute = () => {
    const tx = new Float64Array(N), tz = new Float64Array(N), rx = new Float64Array(N), rz = new Float64Array(N);
    const kappa = new Float64Array(N), absK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = cx[b] - cx[a], dz = cz[b] - cz[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      tx[i] = dx; tz[i] = dz; rx[i] = dz; rz[i] = -dx;
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      const da = wrapAngle(Math.atan2(tx[b], tz[b]) - Math.atan2(tx[a], tz[a]));
      kappa[i] = da / (2 * ds);
      absK[i] = Math.abs(kappa[i]);
    }
    return { tx, tz, rx, rz, kappa, absK };
  };
  let frame = compute();
  // 将起终点旋转到最平直的路段（平滑后 |曲率| 最小处）
  const smoothK = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (let k = -6; k <= 6; k++) s += frame.absK[(i + k + N) % N];
    smoothK[i] = s;
  }
  let bestI = 0;
  for (let i = 1; i < N; i++) if (smoothK[i] < smoothK[bestI]) bestI = i;
  if (bestI !== 0) {
    const rcx = new Float64Array(N), rcz = new Float64Array(N);
    for (let i = 0; i < N; i++) { rcx[i] = cx[(i + bestI) % N]; rcz[i] = cz[(i + bestI) % N]; }
    cx.set(rcx); cz.set(rcz);
    frame = compute();
  }
  return { N, length: total, ds, cx, cz, tx: frame.tx, tz: frame.tz, rx: frame.rx, rz: frame.rz, kappa: frame.kappa, absK: frame.absK };
}

function trackPointAtS(cl, s, lateral = 0) {
  const L = cl.length, N = cl.N, ds = cl.ds;
  const f = mod(s, L) / ds;
  const i0 = Math.floor(f) % N, i1 = (i0 + 1) % N, t = f - Math.floor(f);
  let tx = cl.tx[i0] + (cl.tx[i1] - cl.tx[i0]) * t;
  let tz = cl.tz[i0] + (cl.tz[i1] - cl.tz[i0]) * t;
  const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
  const x = cl.cx[i0] + (cl.cx[i1] - cl.cx[i0]) * t;
  const z = cl.cz[i0] + (cl.cz[i1] - cl.cz[i0]) * t;
  return {
    x: x + tz * lateral, z: z - tx * lateral,
    cx: x, cz: z, tx, tz, rx: tz, rz: -tx, idx: i0,
  };
}

function projectOnTrack(cl, px, pz, hintIdx = -1) {
  const N = cl.N, ds = cl.ds, L = cl.length;
  let start = 0, count = N;
  if (hintIdx >= 0) {
    start = hintIdx - 6;
    count = 13;
  }
  let bestD = Infinity, bestI = 0, bestT = 0, bestQx = 0, bestQz = 0, bestTx = 0, bestTz = 0;
  for (let k = 0; k < count; k++) {
    const i = mod(start + k, N), j = (i + 1) % N;
    const ax = cl.cx[i], az = cl.cz[i];
    const abx = cl.cx[j] - ax, abz = cl.cz[j] - az;
    const len2 = abx * abx + abz * abz || 1;
    let t = ((px - ax) * abx + (pz - az) * abz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + abx * t, qz = az + abz * t;
    const dx = px - qx, dz = pz - qz;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d; bestI = i; bestT = t; bestQx = qx; bestQz = qz;
      const l = Math.sqrt(len2);
      bestTx = abx / l; bestTz = abz / l;
    }
  }
  const rx = bestTz, rz = -bestTx;
  const lateral = (px - bestQx) * rx + (pz - bestQz) * rz;
  return {
    s: mod((bestI + bestT) * ds, L), lateral, idx: bestI, t: bestT,
    qx: bestQx, qz: bestQz, tx: bestTx, tz: bestTz, rx, rz,
  };
}

class TrackGeometry {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.halfWidth = def.halfWidth;
    this.hw = def.halfWidth;
    const cl = buildCenterline(def);
    this.cl = cl;
    this.N = cl.N; this.ds = cl.ds; this.length = cl.length; this.L = cl.length;
    this.cullDist = CHUNK_CULL_DIST;
    this.chunks = [];
    this.obstacles = [];
    this.gates = [];
    this.stats = this._computeStats();
    this._build();
  }

  _computeStats() {
    const cl = this.cl, N = this.N;
    let minR = Infinity, tight = 0;
    for (let i = 0; i < N; i++) {
      const k = cl.absK[i];
      const R = k > 1e-6 ? 1 / k : 1e9;
      if (R < minR) minR = R;
      if (R < 70) tight++;
    }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const pad = this.hw + 8;
    for (let i = 0; i < N; i++) {
      minX = Math.min(minX, cl.cx[i] - pad); maxX = Math.max(maxX, cl.cx[i] + pad);
      minZ = Math.min(minZ, cl.cz[i] - pad); maxZ = Math.max(maxZ, cl.cz[i] + pad);
    }
    return {
      length: Math.round(this.length),
      halfWidth: this.hw,
      minRadius: Math.round(minR),
      tightFraction: +(tight / N).toFixed(3),
      samples: N,
      obstacles: this.def.obstacleCount,
      bbox: { minX, maxX, minZ, maxZ },
    };
  }

  sample(s) { return trackPointAtS(this.cl, s); }
  pointAt(s, lateral) { const p = trackPointAtS(this.cl, s, lateral); return [p.x, p.z]; }
  project(x, z, hintIdx = -1) { return projectOnTrack(this.cl, x, z, hintIdx); }
  projectGlobal(x, z) { return projectOnTrack(this.cl, x, z, -1); }

  maxCurvatureAhead(s, dist, step = 2) {
    let m = 0;
    const n = Math.max(1, Math.round(dist / step));
    for (let k = 1; k <= n; k++) {
      const idx = mod(Math.floor(mod(s + k * step, this.length) / this.ds), this.N);
      const v = this.cl.absK[idx];
      if (v > m) m = v;
    }
    return m;
  }

  // 距离赛道中心线的最近点（用于调试/测试）
  signedLateral(x, z) { return this.projectGlobal(x, z).lateral; }

  _build() {
    const def = this.def, hw = this.hw, cl = this.cl, N = this.N, ds = this.ds, L = this.length;
    const biome = BIOMES[def.biome];
    const sink = createStaticSink(biome.day, biome.night);
    const rngObs = makeRng(hashString(def.id + ':obs'));
    // ---------- 障碍物 ----------
    const OBS_TYPES = [
      { type: 'rock', radius: 2.0, scale: 1.0 },
      { type: 'pylon', radius: 1.6, scale: 1.15 },
      { type: 'crate', radius: 1.85, scale: 1.2 },
    ];
    const obsCount = def.obstacleCount;
    for (let k = 0; k < obsCount; k++) {
      const frac = 0.16 + ((k + 0.5) / obsCount) * 0.78 + (rngObs() - 0.5) * 0.014;
      const s = mod(frac, 1) * L;
      const side = k % 2 === 0 ? 1 : -1;
      const lateral = side * hw * (0.14 + rngObs() * 0.22);
      const pickR = rngObs();
      const kind = pickR < 0.42 ? OBS_TYPES[0] : pickR < 0.68 ? OBS_TYPES[1] : OBS_TYPES[2];
      const p = trackPointAtS(cl, s, lateral);
      this.obstacles.push({
        id: k, s, lateral, x: p.x, z: p.z, radius: kind.radius, type: kind.type, scale: kind.scale,
        yaw: rngObs() * Math.PI * 2, seed: Math.floor(rngObs() * 0x7fffffff),
        chunk: Math.floor((s / ds) / CHUNK_SEGS) % Math.max(1, Math.ceil(N / CHUNK_SEGS)),
      });
    }
    // ---------- 分块 ----------
    const chunkCount = Math.ceil(N / CHUNK_SEGS);
    const bankY = (lat) => {
      const d = Math.abs(lat) - (hw + 2.25);
      return 1.35 + clamp(d / 3.8, 0, 1) * 0.37;
    };
    for (let c = 0; c < chunkCount; c++) {
      const cSink = createStaticSink(biome.day, biome.night);
      const segStart = c * CHUNK_SEGS;
      const segEnd = Math.min(N, segStart + CHUNK_SEGS);
      const water = [];
      const glows = [];
      for (let i = segStart; i < segEnd; i++) {
        const j = (i + 1) % N;
        const ax = cl.cx[i], az = cl.cz[i], bx = cl.cx[j], bz = cl.cz[j];
        const arx = cl.rx[i], arz = cl.rz[i], brx = cl.rx[j], brz = cl.rz[j];
        // 岸坡、岸顶、外崖（两侧）
        for (const side of [-1, 1]) {
          const P = (x, z, rx, rz, lat, y) => [x + rx * lat * side, y, z + rz * lat * side];
          const lat0 = hw + 0.15, lat1 = hw + 2.25, lat2 = hw + 6.05, lat3 = hw + 7.9;
          const a0 = P(ax, az, arx, arz, lat0, 0.04), b0 = P(bx, bz, brx, brz, lat0, 0.04);
          const a1 = P(ax, az, arx, arz, lat1, 1.35), b1 = P(bx, bz, brx, brz, lat1, 1.35);
          const a2 = P(ax, az, arx, arz, lat2, 1.72), b2 = P(bx, bz, brx, brz, lat2, 1.72);
          const a3 = P(ax, az, arx, arz, lat3, -1.6), b3 = P(bx, bz, brx, brz, lat3, -1.6);
          cSink.add(side > 0 ? [a0, b0, b1, a1] : [b0, a0, a1, b1], i % 2 ? 'bankSlope' : 'bankLow', { seam: true });
          cSink.add(side > 0 ? [a1, b1, b2, a2] : [b1, a1, a2, b2], i % 3 === 0 ? 'bankTop' : 'bankTop', { seam: true });
          cSink.add(side > 0 ? [a2, b2, b3, a3] : [b2, a2, a3, b3], 'cliff', { seam: true });
          // 水线泡沫带
          const f0 = P(ax, az, arx, arz, hw - 0.62, 0.075), f1 = P(bx, bz, brx, brz, hw - 0.62, 0.075);
          const f2 = P(bx, bz, brx, brz, hw + 0.18, 0.075), f3 = P(ax, az, arx, arz, hw + 0.18, 0.075);
          cSink.add([f0, f1, f2, f3], 'foam', { seam: true, alpha: 0.56, emissive: 0.3 });
        }
        // 水面分列面片
        for (let col = 0; col < WATER_COLS; col++) {
          const l0 = -hw + (2 * hw * col) / WATER_COLS;
          const l1 = -hw + (2 * hw * (col + 1)) / WATER_COLS;
          const v = [
            ax + arx * l0, 0.02, az + arz * l0,
            bx + brx * l0, 0.02, bz + brz * l0,
            bx + brx * l1, 0.02, bz + brz * l1,
            ax + arx * l1, 0.02, az + arz * l1,
          ];
          const midLat = (l0 + l1) / 2;
          water.push({
            v, mx: (ax + bx) / 2 + ((arx + brx) / 2) * midLat, mz: (az + bz) / 2 + ((arz + brz) / 2) * midLat,
            ms: (i + 0.5) * ds, mlat: midLat, edge: col === 0 || col === WATER_COLS - 1, col, seg: i,
          });
        }
        // 岸线浮标：每两段一对，红白交替
        if (i % 2 === 0) {
          const sm = trackPointAtS(cl, i * ds);
          for (const side of [-1, 1]) {
            const lat = side * (hw + 0.82);
            const bx2 = sm.cx + sm.rx * lat, bz2 = sm.cz + sm.rz * lat;
            const key = ((i / 2 + (side > 0 ? 1 : 0)) % 2 === 0) ? 'accent1' : 'misc';
            const g = buildEdgeMarker(cSink, bx2, 0.06, bz2, Math.atan2(sm.tx, sm.tz), key);
            glows.push({ x: g[0], y: g[1], z: g[2], color: 'accent2', size: 1.35, kind: 'buoy', day: 0.18, night: 0.9 });
          }
        }
      }
      // 障碍物模型（挂到对应分块）
      for (const obs of this.obstacles) {
        if (obs.chunk !== c) continue;
        const gs = buildObstacleModel(cSink, obs.type, obs.x, obs.z, obs.yaw, obs.scale, obs.seed);
        for (const g of gs) glows.push({ x: g[0], y: g[1], z: g[2], color: g[3], size: 2.1, kind: 'obstacle', day: 0.35, night: 1.0 });
        // 障碍周围浪花提示环（无碰撞的小型水面浮圈）
        const ringR = obs.radius + 0.75;
        const ringCol = 'accent2';
        for (let q = 0; q < 6; q++) {
          const a0 = (q / 6) * Math.PI * 2, a1 = ((q + 0.62) / 6) * Math.PI * 2;
          const rr0 = ringR - 0.16, rr1 = ringR + 0.16;
          const v = [
            obs.x + Math.cos(a0) * rr0, 0.09, obs.z + Math.sin(a0) * rr0,
            obs.x + Math.cos(a0) * rr1, 0.09, obs.z + Math.sin(a0) * rr1,
            obs.x + Math.cos(a1) * rr1, 0.09, obs.z + Math.sin(a1) * rr1,
            obs.x + Math.cos(a1) * rr0, 0.09, obs.z + Math.sin(a1) * rr0,
          ];
          cSink.add(v, ringCol, { emissive: 0.55, alpha: 0.75 });
        }
      }
      // 岸边道具
      const rng = makeRng(hashString(def.id + ':chunk:' + c));
      const chunkS0 = segStart * ds;
      const gateSList = [0, 0.25 * L, 0.5 * L, 0.75 * L];
      const nearGate = (s) => gateSList.some((g) => Math.abs(forwardDelta(g, s, L)) < 8.5);
      const props = biome.props;
      const landmarkEvery = 13;
      for (const side of [-1, 1]) {
        let count = 1 + (rng() < 0.55 ? 1 : 0);
        const isLandmark = (c % landmarkEvery === 5) && ((c % 2 === 0) ? side === 1 : side === -1);
        for (let pI = 0; pI < count; pI++) {
          const sOff = (rng() * 0.84 + 0.08) * (segEnd - segStart) * ds;
          const sProp = mod(chunkS0 + sOff, L);
          if (nearGate(sProp)) continue;
          let type;
          let scale = 0.9 + rng() * 0.42;
          if (isLandmark && pI === 0) {
            if (biome.landmark === 'lighthouse') { type = 'lighthouse'; scale = 0.95 + rng() * 0.1; }
            else { type = 'torchTower'; scale = 0.95 + rng() * 0.1; }
          } else {
            type = props[Math.floor(rng() * props.length)];
          }
          const lat = side * (hw + (type === 'lighthouse' || type === 'torchTower' ? 4.15 : 3.15 + rng() * 2.05));
          const sm = trackPointAtS(cl, sProp);
          const px = sm.cx + sm.rx * lat, pz = sm.cz + sm.rz * lat;
          const py = bankY(lat) - 0.06;
          const yaw = rng() * Math.PI * 2;
          const gs = buildProp(cSink, type, px, py, pz, yaw, scale, def);
          for (const g of gs) {
            const isBig = type === 'lighthouse' || type === 'torchTower';
            glows.push({
              x: g[0], y: g[1], z: g[2], color: def.biome === 'volcano' ? 'accent1' : 'accent2',
              size: isBig ? 5.2 : 2.2, kind: 'prop', day: 0.25, night: 1.0,
            });
          }
        }
      }
      const midS = (segStart + (segEnd - segStart) / 2) * ds;
      const mid = trackPointAtS(cl, midS);
      this.chunks.push({
        c, segStart, segEnd,
        center: [mid.cx, 0, mid.cz],
        faces: cSink.faces, water, glows,
      });
    }
    // ---------- 起终点门与分段门 ----------
    const gateDefs = [
      { s: 0, kind: 'start' },
      { s: 0.25 * L, kind: 'split' },
      { s: 0.5 * L, kind: 'split' },
      { s: 0.75 * L, kind: 'split' },
    ];
    for (const gd of gateDefs) {
      const gSink = createStaticSink(biome.day, biome.night);
      const gGlows = [];
      buildGate(gSink, this, gd.s, gd.kind, gGlows);
      const ci = Math.floor((mod(gd.s, L) / ds) / CHUNK_SEGS) % chunkCount;
      const ch = this.chunks[ci];
      for (const f of gSink.faces) ch.faces.push(f);
      for (const g of gGlows) {
        ch.glows.push({
          x: g.x, y: g.y, z: g.z, color: g.color, size: g.size, kind: g.kind,
          day: gd.kind === 'start' ? 0.45 : 0.3, night: 1.0,
        });
      }
      this.gates.push({ s: gd.s, kind: gd.kind, x: trackPointAtS(cl, gd.s).cx, z: trackPointAtS(cl, gd.s).cz });
    }
    this.stats.gates = this.gates.length;
    this.stats.chunks = this.chunks.length;
    this.stats.trackFaces = this.chunks.reduce((a, ch) => a + ch.faces.length, 0);
    this.stats.waterFaces = this.chunks.reduce((a, ch) => a + ch.water.length, 0);
  }
}

/* ----------------------------- 环境调色板 ----------------------------- */

function envTableFrom(theme, biome) {
  const out = {};
  for (const key of Object.keys(theme)) {
    const v = theme[key];
    out[key] = typeof v === 'string' ? hexToRgb(v) : v;
  }
  for (const key of Object.keys(biome)) {
    if (typeof biome[key] === 'string') out[key] = hexToRgb(biome[key]);
  }
  const ld = out.lightDir;
  const l = Math.hypot(ld[0], ld[1], ld[2]) || 1;
  out.lightDir = [ld[0] / l, ld[1] / l, ld[2] / l];
  const sd = out.sunDir;
  const sl = Math.hypot(sd[0], sd[1], sd[2]) || 1;
  out.sunDir = [sd[0] / sl, sd[1] / sl, sd[2] / sl];
  return out;
}

const ENV_RGB_TABLE = {};
function initEnvTables() {
  if (ENV_RGB_TABLE.ready) return;
  for (const biomeId of Object.keys(BIOMES)) {
    ENV_RGB_TABLE[biomeId] = {
      day: envTableFrom(THEMES.day, BIOMES[biomeId].day),
      night: envTableFrom(THEMES.night, BIOMES[biomeId].night),
    };
  }
  ENV_RGB_TABLE.ready = true;
}

function getEnv(trackDef, themeMix) {
  initEnvTables();
  const table = ENV_RGB_TABLE[trackDef.biome] || ENV_RGB_TABLE.coral;
  const A = table.day, B = table.night, t = clamp(themeMix, 0, 1);
  const out = { mix: t };
  for (const key of Object.keys(A)) {
    const a = A[key], b = B[key];
    if (Array.isArray(a)) out[key] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    else out[key] = a + (b - a) * t;
  }
  return out;
}

/* ----------------------------- 天空与远海 ----------------------------- */

const SKY_STARS = (() => {
  const r = makeRng(20261227);
  const arr = [];
  for (let i = 0; i < 150; i++) {
    const az = r() * Math.PI * 2;
    const el = 0.05 + r() * 1.2;
    arr.push({ dx: Math.cos(el) * Math.sin(az), dy: Math.sin(el), dz: Math.cos(el) * Math.cos(az), size: 0.7 + r() * 1.5, ph: r() * 6.28, sp: 0.6 + r() * 1.4 });
  }
  return arr;
})();

const SKY_CLOUDS = (() => {
  const r = makeRng(77123);
  const arr = [];
  for (let i = 0; i < 16; i++) {
    const az = (i / 16) * Math.PI * 2 + r() * 0.3;
    const el = 0.1 + r() * 0.36;
    const puffs = [];
    const n = 4 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) puffs.push({ ox: (k - (n - 1) / 2) * 0.8 + (r() - 0.5) * 0.4, oy: (r() - 0.5) * 0.35, rx: 0.7 + r() * 0.6, ry: 0.32 + r() * 0.22 });
    arr.push({ az, el, scale: 0.045 + r() * 0.035, puffs, speed: 0.004 + r() * 0.006, shade: r() * 0.5 });
  }
  return arr;
})();

function drawSky(renderer, env, time, opts = {}) {
  const ctx = renderer.ctx, w = renderer.width, h = renderer.height, cam = renderer.camera;
  const hy = clamp(cam.horizonY, -h * 0.2, h * 0.85);
  const skyBottom = Math.max(hy, 0);
  // 天空渐变
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(skyBottom, 1));
  sky.addColorStop(0, rgbCss(env.skyTop[0], env.skyTop[1], env.skyTop[2]));
  sky.addColorStop(0.55, rgbCss(env.skyMid[0], env.skyMid[1], env.skyMid[2]));
  sky.addColorStop(1, rgbCss(env.skyHorizon[0], env.skyHorizon[1], env.skyHorizon[2]));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, Math.max(0, skyBottom + 2));

  // 星空
  if (env.starAlpha > 0.02) {
    for (let i = 0; i < SKY_STARS.length; i++) {
      const st = SKY_STARS[i];
      const pt = cam.dirToScreen(st.dx, st.dy, st.dz);
      if (!pt) continue;
      if (pt.y > skyBottom - 2 || pt.x < -5 || pt.x > w + 5) continue;
      const tw = 0.55 + 0.45 * Math.sin(time * st.sp + st.ph);
      ctx.globalAlpha = env.starAlpha * tw * clamp(st.dy * 2.2, 0.1, 1);
      ctx.fillStyle = i % 7 === 0 ? '#ffe9c4' : '#e8f3ff';
      const sz = st.size * (0.8 + env.starAlpha * 0.3);
      ctx.fillRect(pt.x, pt.y, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  // 云层
  const cloudAlpha = lerp(0.78, 0.34, env.mix);
  for (let i = 0; i < SKY_CLOUDS.length; i++) {
    const cl = SKY_CLOUDS[i];
    const az = cl.az + time * cl.speed * (opts.cloudSpeed || 1);
    const ce = Math.cos(cl.el), se = Math.sin(cl.el);
    const pt = cam.dirToScreen(Math.sin(az) * ce, se, Math.cos(az) * ce);
    if (!pt) continue;
    const base = (cl.scale * cam.focal * 1.6);
    if (pt.x < -base * 4 || pt.x > w + base * 4 || pt.y > skyBottom) continue;
    // 每朵云所有云团合并为一条路径并只填充一次，避免重叠处出现半透明斑块
    ctx.globalAlpha = cloudAlpha * (0.72 + 0.2 * Math.sin(cl.az * 3.1));
    ctx.fillStyle = rgbCss(
      lerp(env.cloud[0], env.cloudShade[0], cl.shade),
      lerp(env.cloud[1], env.cloudShade[1], cl.shade),
      lerp(env.cloud[2], env.cloudShade[2], cl.shade),
    );
    ctx.beginPath();
    for (let k = 0; k < cl.puffs.length; k++) {
      const pf = cl.puffs[k];
      ctx.moveTo(pt.x + pf.ox * base + pf.rx * base, pt.y + pf.oy * base);
      ctx.ellipse(pt.x + pf.ox * base, pt.y + pf.oy * base, pf.rx * base, pf.ry * base, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 太阳 / 月亮
  const sd = env.sunDir;
  const body = cam.dirToScreen(sd[0], sd[1], sd[2]);
  const refX = body ? body.x : w * 0.2;
  if (body) {
    const night = env.mix;
    const R = Math.min(w, h) * (0.036 - night * 0.006);
    const gr = ctx.createRadialGradient(body.x, body.y, R * 0.2, body.x, body.y, R * 7.5);
    gr.addColorStop(0, rgbCss(env.sunGlow[0], env.sunGlow[1], env.sunGlow[2], 0.72 - night * 0.2));
    gr.addColorStop(0.35, rgbCss(env.sunGlow[0], env.sunGlow[1], env.sunGlow[2], 0.24));
    gr.addColorStop(1, rgbCss(env.sunGlow[0], env.sunGlow[1], env.sunGlow[2], 0));
    ctx.fillStyle = gr;
    ctx.fillRect(body.x - R * 8, body.y - R * 8, R * 16, R * 16);
    ctx.fillStyle = rgbCss(env.sun[0], env.sun[1], env.sun[2]);
    ctx.beginPath();
    ctx.arc(body.x, body.y, R, 0, Math.PI * 2);
    ctx.fill();
    if (night > 0.35) {
      // 月牙遮罩
      ctx.fillStyle = rgbCss(env.skyTop[0], env.skyTop[1], env.skyTop[2], clamp((night - 0.35) / 0.5, 0, 0.92));
      ctx.beginPath();
      ctx.arc(body.x + R * 0.42, body.y - R * 0.22, R * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 远海
  const seaTop = Math.max(0, skyBottom);
  const sea = ctx.createLinearGradient(0, seaTop, 0, h);
  sea.addColorStop(0, rgbCss(env.seaFar[0], env.seaFar[1], env.seaFar[2]));
  sea.addColorStop(0.35, rgbCss(lerp(env.seaFar[0], env.seaNear[0], 0.55), lerp(env.seaFar[1], env.seaNear[1], 0.55), lerp(env.seaFar[2], env.seaNear[2], 0.55)));
  sea.addColorStop(1, rgbCss(env.seaNear[0], env.seaNear[1], env.seaNear[2]));
  ctx.fillStyle = sea;
  ctx.fillRect(0, seaTop, w, h - seaTop);

  // 地平线雾带
  const haze = ctx.createLinearGradient(0, seaTop - 26, 0, seaTop + 34);
  haze.addColorStop(0, rgbCss(env.fog[0], env.fog[1], env.fog[2], 0));
  haze.addColorStop(0.5, rgbCss(env.fog[0], env.fog[1], env.fog[2], 0.6));
  haze.addColorStop(1, rgbCss(env.fog[0], env.fog[1], env.fog[2], 0));
  ctx.fillStyle = haze;
  ctx.fillRect(0, seaTop - 26, w, 60);

  // 日月倒影光带
  if (body) {
    const glow = env.sunGlow;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const reflH = Math.min(h - seaTop, h * 0.34);
    for (let k = 0; k < 14; k++) {
      const t = k / 13;
      const yy = seaTop + 4 + t * t * reflH;
      const halfW = (14 + t * 90) * (0.55 + 0.45 * Math.sin(time * 1.6 + k * 1.9));
      ctx.fillStyle = rgbCss(glow[0], glow[1], glow[2], (0.34 - t * 0.27) * (0.45 + 0.55 * env.glowAlpha));
      ctx.beginPath();
      ctx.ellipse(refX + Math.sin(time * 0.8 + k) * 10, yy, Math.max(4, halfW), 1.6 + t * 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 水面碎光
    for (let k = 0; k < 12; k++) {
      const tt = (k + 0.5) / 12;
      const yy = seaTop + 10 + tt * reflH * 0.9;
      const xx = refX + Math.sin(k * 12.3 + time * 0.5) * (60 + 130 * tt);
      const ww = 10 + 34 * tt * (0.6 + 0.4 * Math.sin(time * 2.1 + k));
      ctx.fillStyle = rgbCss(glow[0], glow[1], glow[2], 0.12 * (0.4 + env.glowAlpha));
      ctx.fillRect(xx - ww / 2, yy, ww, 1.5);
    }
    ctx.restore();
  }
}

/* ----------------------------- 世界面片提交 ----------------------------- */

function shadeStaticFace(face, env, camX, camY, camZ) {
  const t = env.mix;
  const br = face.cd[0] + (face.cn[0] - face.cd[0]) * t;
  const bg = face.cd[1] + (face.cn[1] - face.cd[1]) * t;
  const bb = face.cd[2] + (face.cn[2] - face.cd[2]) * t;
  const c = face.c;
  const dx = camX - c[0], dy = camY - c[1], dz = camZ - c[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  let r, g, b;
  if (face.e > 0) {
    const k = face.e;
    r = br * (1 - k * 0.25) + 20 * k;
    g = bg * (1 - k * 0.25) + 20 * k;
    b = bb * (1 - k * 0.25) + 20 * k;
  } else {
    const n = face.n;
    const facing = n[0] * dx + n[1] * dy + n[2] * dz;
    const sgn = facing >= 0 ? 1 : -1;
    const ld = env.lightDir;
    const ndl = Math.max(0, sgn * (n[0] * ld[0] + n[1] * ld[1] + n[2] * ld[2]));
    const half = Math.max(0, sgn * n[1]) * 0.08; // 朝上的面略亮
    const light = env.ambient + env.diffuse * ndl + half;
    r = br * light; g = bg * light; b = bb * light;
  }
  const fogT = clamp((dist - env.fogStart) / (env.fogEnd - env.fogStart), 0, 1);
  r = r + (env.fog[0] - r) * fogT;
  g = g + (env.fog[1] - g) * fogT;
  b = b + (env.fog[2] - b) * fogT;
  return rgbCss(r, g, b);
}

function renderWorld(renderer, geo, env, time) {
  const cam = renderer.camera;
  const camX = cam.pos[0], camY = cam.pos[1], camZ = cam.pos[2];
  const fx = cam.forward[0], fz = cam.forward[2];
  const t = env.mix;
  const glowA = lerp(0.3, 1.0, t);
  const wDeep = env.waterDeep, wMid = env.waterMid, wHi = env.waterHi, foam = env.foam;
  const cull = geo.cullDist;
  const fadeStart = cull * 0.8;
  for (let ci = 0; ci < geo.chunks.length; ci++) {
    const ch = geo.chunks[ci];
    const dx = ch.center[0] - camX, dz = ch.center[2] - camZ;
    const dist = Math.hypot(dx, dz);
    if (dist > cull) continue;
    const fwd = dx * fx + dz * fz;
    if (fwd < -30) continue;
    renderer.stats.chunks++;
    const fade = 1 - clamp((dist - fadeStart) / (cull - fadeStart), 0, 1);
    const faces = ch.faces;
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i];
      const fill = shadeStaticFace(face, env, camX, camY, camZ);
      renderer.addPolyFlat(face.v, fill, { seam: !!face.s, alpha: face.a * fade });
    }
    const water = ch.water;
    for (let i = 0; i < water.length; i++) {
      const q = water[i];
      // 沿赛道弧长推进的柔和涌浪带，横向扰动很小，避免出现明显棋盘格
      const w1 = Math.sin(q.ms * 0.19 - time * 1.85 + Math.sin(q.mlat * 0.17 + q.ms * 0.035 + time * 0.5) * 0.9);
      const w2 = Math.sin(q.ms * 0.065 + time * 0.75 + q.mlat * 0.2);
      const wv = clamp(0.5 + 0.34 * w1 + 0.16 * w2, 0, 1);
      const k1 = clamp(0.28 + wv * 0.72, 0, 1);
      let r = wDeep[0] + (wMid[0] - wDeep[0]) * k1;
      let g = wDeep[1] + (wMid[1] - wDeep[1]) * k1;
      let b = wDeep[2] + (wMid[2] - wDeep[2]) * k1;
      // 浪峰高光
      const hf = smoothstep(0.66, 0.98, wv);
      const hk = hf * (0.42 + 0.2 * (1 - t));
      r += (wHi[0] - r) * hk; g += (wHi[1] - g) * hk; b += (wHi[2] - b) * hk;
      // 夜间月光碎光
      if (t > 0.05 && wv > 0.76) {
        const k = ((wv - 0.76) / 0.24) * t * 0.42;
        r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k;
      }
      if (q.edge) {
        const k = 0.16 + 0.16 * wv;
        r += (foam[0] - r) * k; g += (foam[1] - g) * k; b += (foam[2] - b) * k;
      }
      renderer.addPolyFlat(q.v, rgbCss(r, g, b), { seam: true, alpha: fade });
    }
    const glows = ch.glows;
    for (let i = 0; i < glows.length; i++) {
      const gl = glows[i];
      const col = env[gl.color] || env.accent2;
      const a = (gl.day + (gl.night - gl.day) * t) * fade;
      if (a <= 0.02) continue;
      renderer.addSprite(gl.x, gl.y, gl.z, rgbCss(col[0], col[1], col[2]), gl.size, { alpha: a, add: true, min: 2, max: 90 });
    }
  }
}
