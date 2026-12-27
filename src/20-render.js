/* ==========================================================================
   20-render.js — 三维数学、相机、软件 3D 渲染器（Canvas 2D）
   透视投影、近平面裁剪、画家算法深度排序、平面光照、雾化、发光精灵与标签
   ========================================================================== */

function v3sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function v3add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function v3scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function v3dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function v3cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function v3len(a) { return Math.hypot(a[0], a[1], a[2]); }
function v3norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function v3lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

// 多边形法线（Newell 方法，对四边形/三角形均稳定）
function polyNormal(v) {
  const n = v.length / 3;
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = v[i * 3], y1 = v[i * 3 + 1], z1 = v[i * 3 + 2];
    const x2 = v[j * 3], y2 = v[j * 3 + 1], z2 = v[j * 3 + 2];
    nx += (y1 - y2) * (z1 + z2);
    ny += (z1 - z2) * (x1 + x2);
    nz += (x1 - x2) * (y1 + y2);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

class Camera3D {
  constructor() {
    this.pos = [0, 5, -10];
    this.forward = [0, 0, 1];
    this.right = [1, 0, 0];
    this.up = [0, 1, 0];
    this.fov = 60;
    this.near = 0.55;
    this.w = 1280;
    this.h = 720;
    this.focal = 600;
    this.cx = 640;
    this.cy = 360;
    this.horizonY = 220;
    this.pitch = 0;
    this.roll = 0;
  }

  setLookAt(pos, target, fovDeg, roll = 0) {
    this.pos[0] = pos[0]; this.pos[1] = pos[1]; this.pos[2] = pos[2];
    const f = v3norm([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
    const r0 = v3norm(v3cross([0, 1, 0], f));
    const u0 = v3cross(f, r0);
    let r = r0, u = u0;
    if (roll) {
      const c = Math.cos(roll), s = Math.sin(roll);
      r = [r0[0] * c + u0[0] * s, r0[1] * c + u0[1] * s, r0[2] * c + u0[2] * s];
      u = [u0[0] * c - r0[0] * s, u0[1] * c - r0[1] * s, u0[2] * c - r0[2] * s];
    }
    this.forward = f; this.right = r; this.up = u;
    this.fov = fovDeg;
    this.roll = roll;
    this.focal = (this.h * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
    this.cx = this.w * 0.5;
    this.cy = this.h * 0.5;
    const hlen = Math.hypot(f[0], f[2]) || 0.0001;
    this.pitch = Math.atan2(-f[1], hlen);
    this.horizonY = this.cy + this.focal * (f[1] / hlen);
  }

  // 将世界方向投影到屏幕（用于天空、太阳、月亮、星空）
  dirToScreen(dx, dy, dz) {
    const f = this.forward, r = this.right, u = this.up;
    const x = dx * r[0] + dy * r[1] + dz * r[2];
    const y = dx * u[0] + dy * u[1] + dz * u[2];
    const z = dx * f[0] + dy * f[1] + dz * f[2];
    if (z <= 0.02) return null;
    return { x: this.cx + (x / z) * this.focal, y: this.cy - (y / z) * this.focal, z };
  }

  // 返回世界坐标在屏幕上的位置；depth 为相机空间前向距离
  worldToScreen(x, y, z) {
    const dx = x - this.pos[0], dy = y - this.pos[1], dz = z - this.pos[2];
    const f = this.forward, r = this.right, u = this.up;
    const cz = dx * f[0] + dy * f[1] + dz * f[2];
    if (cz <= this.near) return null;
    const cxv = dx * r[0] + dy * r[1] + dz * r[2];
    const cyv = dx * u[0] + dy * u[1] + dz * u[2];
    const k = this.focal / cz;
    return { x: this.cx + cxv * k, y: this.cy - cyv * k, scale: k, z: cz };
  }
}

// 解析 CSS 颜色为 rgb 数组（支持 #hex 与 rgb()）
function cssToRgb(css) {
  if (Array.isArray(css)) return css;
  if (css.charCodeAt(0) === 35) return hexToRgb(css);
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map(Number);
    return [p[0], p[1], p[2]];
  }
  return [255, 255, 255];
}

// 队徽 Canvas 绘制（与 SVG 排名列表使用同一套 LOGOS 路径）
const _logoPathCache = new Map();
function getLogoPaths(id) {
  let p = _logoPathCache.get(id);
  if (!p) {
    p = LOGOS[id].paths.map((d) => new Path2D(d));
    _logoPathCache.set(id, p);
  }
  return p;
}

function drawBoatLogo(ctx, id, cx, cy, r, opts = {}) {
  const i = clamp(Math.round(Number(id) || 0), 0, BOAT_COUNT - 1);
  const lv = LIVERIES[i], lg = LOGOS[i];
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = lv.primary;
  ctx.fill();
  ctx.lineWidth = opts.lineWidth || Math.max(1.1, r * 0.17);
  ctx.strokeStyle = opts.ring || 'rgba(3, 13, 21, 0.9)';
  ctx.stroke();
  const sc = (r * 1.42) / 24;
  ctx.translate(cx - 12 * sc, cy - 12 * sc);
  ctx.scale(sc, sc);
  ctx.fillStyle = lg.ink;
  const paths = getLogoPaths(i);
  for (let k = 0; k < paths.length; k++) ctx.fill(paths[k]);
  ctx.restore();
}

class Renderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 1280; this.height = 720; this.dpr = 1;
    this.camera = new Camera3D();
    this.faces = [];
    this.fx = [];
    this.labels = [];
    this.glowCache = new Map();
    this.stats = { faces: 0, lights: 0, labels: 0, chunks: 0 };
    this.time = 0;
    // 近平面裁剪暂存区
    this._cx = new Float64Array(16);
    this._cy = new Float64Array(16);
    this._cz = new Float64Array(16);
    this._ox = new Float64Array(20);
    this._oy = new Float64Array(20);
    this._oz = new Float64Array(20);
  }

  resize(w, h, dpr) {
    this.width = w; this.height = h; this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.camera.w = w; this.camera.h = h;
  }

  beginFrame(time) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.time = time;
    this.faces.length = 0;
    this.fx.length = 0;
    this.labels.length = 0;
    this.stats.faces = 0; this.stats.lights = 0; this.stats.labels = 0; this.stats.chunks = 0;
    this.camera.w = this.width; this.camera.h = this.height;
  }

  // 提交平面多边形：v 为扁平世界坐标 [x,y,z,...]，fill 为 CSS 颜色
  addPolyFlat(v, fill, opts) {
    const cam = this.camera;
    const n = v.length / 3;
    if (n < 3) return;
    const px = cam.pos[0], py = cam.pos[1], pz = cam.pos[2];
    const rx = cam.right[0], ry = cam.right[1], rz = cam.right[2];
    const ux = cam.up[0], uy = cam.up[1], uz = cam.up[2];
    const fx = cam.forward[0], fy = cam.forward[1], fz = cam.forward[2];
    const cxA = this._cx, cyA = this._cy, czA = this._cz;
    const near = cam.near;
    let anyFront = false;
    for (let i = 0; i < n; i++) {
      const dx = v[i * 3] - px, dy = v[i * 3 + 1] - py, dz = v[i * 3 + 2] - pz;
      cxA[i] = dx * rx + dy * ry + dz * rz;
      cyA[i] = dx * ux + dy * uy + dz * uz;
      const czv = dx * fx + dy * fy + dz * fz;
      czA[i] = czv;
      if (czv > near) anyFront = true;
    }
    if (!anyFront) return;
    // 近平面裁剪（Sutherland–Hodgman，单平面）
    const oxA = this._ox, oyA = this._oy, ozA = this._oz;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const az = czA[i], bz = czA[j];
      const ain = az >= near, bin = bz >= near;
      if (ain) {
        oxA[m] = cxA[i]; oyA[m] = cyA[i]; ozA[m] = az; m++;
      }
      if (ain !== bin) {
        const t = (near - az) / (bz - az);
        oxA[m] = cxA[i] + (cxA[j] - cxA[i]) * t;
        oyA[m] = cyA[i] + (cyA[j] - cyA[i]) * t;
        ozA[m] = near; m++;
      }
    }
    if (m < 3) return;
    const w = this.width, h = this.height;
    const focal = cam.focal, ccx = cam.cx, ccy = cam.cy;
    const p = new Array(m * 2);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sumZ = 0;
    for (let i = 0; i < m; i++) {
      const z = ozA[i];
      const inv = focal / z;
      const sx = ccx + oxA[i] * inv;
      const sy = ccy - oyA[i] * inv;
      p[i * 2] = sx; p[i * 2 + 1] = sy;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
      sumZ += z;
    }
    const pad = 60;
    if (maxX < -pad || minX > w + pad || maxY < -pad || minY > h + pad) return;
    const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
    if (alpha <= 0.004) return;
    this.faces.push({
      p, z: sumZ / m + ((opts && opts.bias) || 0), f: fill, a: alpha,
      seam: !!(opts && opts.seam),
    });
  }

  // 提交由世界坐标点数组构成的多边形
  addPoly(points, fill, opts) {
    const flat = [];
    for (let i = 0; i < points.length; i++) flat.push(points[i][0], points[i][1], points[i][2]);
    this.addPolyFlat(flat, fill, opts);
  }

  // 发光精灵 / 粒子（在世界坐标处绘制，按深度排序）
  addSprite(x, y, z, colorCss, sizeWorld, opts) {
    this.fx.push({
      x, y, z, c: colorCss, s: sizeWorld,
      a: opts && opts.alpha !== undefined ? opts.alpha : 1,
      add: opts ? opts.add !== false : true,
      min: (opts && opts.min) || 1.5, max: (opts && opts.max) || 140,
      stretch: (opts && opts.stretch) || 0, yaw: (opts && opts.yaw) || 0,
    });
  }

  // 世界空间标签（对手编号等）
  addLabel(x, y, z, text, opts = {}) {
    this.labels.push({
      x, y, z, text, color: opts.color || '#ffffff', bg: opts.bg || 'rgba(4,20,30,0.78)',
      border: opts.border || null, size: opts.size || 11, alpha: opts.alpha !== undefined ? opts.alpha : 1,
      minZ: opts.minZ || 0, maxZ: opts.maxZ || 999, dy: opts.dy || 0, accent: opts.accent || null,
      logo: opts.logo === undefined || opts.logo === null ? null : opts.logo,
    });
  }

  getGlow(colorCss) {
    let g = this.glowCache.get(colorCss);
    if (g) return g;
    const rgb = cssToRgb(colorCss);
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    const [r, gg, b] = rgb;
    const wr = Math.round(r + (255 - r) * 0.42), wg = Math.round(gg + (255 - gg) * 0.42), wb = Math.round(b + (255 - b) * 0.42);
    gr.addColorStop(0, `rgba(${wr},${wg},${wb},0.92)`);
    gr.addColorStop(0.2, `rgba(${r},${gg},${b},0.8)`);
    gr.addColorStop(0.52, `rgba(${r},${gg},${b},0.32)`);
    gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    g = c;
    this.glowCache.set(colorCss, g);
    return g;
  }

  flush() {
    const ctx = this.ctx;
    const cam = this.camera;
    const faces = this.faces;
    faces.sort((a, b) => b.z - a.z);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    let drawn = 0;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const p = f.p;
      ctx.globalAlpha = f.a;
      ctx.fillStyle = f.f;
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]);
      ctx.closePath();
      ctx.fill();
      if (f.seam) {
        ctx.strokeStyle = f.f;
        ctx.lineWidth = 1.05;
        ctx.stroke();
      }
      drawn++;
    }
    ctx.globalAlpha = 1;
    this.stats.faces = drawn;

    // 精灵、灯光
    const fx = this.fx;
    const projected = [];
    for (let i = 0; i < fx.length; i++) {
      const s = fx[i];
      const pt = cam.worldToScreen(s.x, s.y, s.z);
      if (!pt) continue;
      const r = clamp(s.s * pt.scale, s.min, s.max);
      if (pt.x < -r * 2 || pt.x > this.width + r * 2 || pt.y < -r * 2 || pt.y > this.height + r * 2) continue;
      projected.push({ s, x: pt.x, y: pt.y, r, z: pt.z });
    }
    projected.sort((a, b) => b.z - a.z);
    let lights = 0;
    for (let i = 0; i < projected.length; i++) {
      const p = projected[i], s = p.s;
      const img = this.getGlow(s.c);
      ctx.globalCompositeOperation = s.add ? 'lighter' : 'source-over';
      ctx.globalAlpha = clamp(s.a, 0, 1);
      ctx.drawImage(img, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      if (s.add) lights++;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.stats.lights = lights;

    // 标签
    if (this.labels.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < this.labels.length; i++) {
        const L = this.labels[i];
        const pt = cam.worldToScreen(L.x, L.y, L.z);
        if (!pt || pt.z < L.minZ || pt.z > L.maxZ) continue;
        const fade = L.maxZ < 900 ? clamp(1 - (pt.z - L.maxZ * 0.7) / (L.maxZ * 0.3), 0.15, 1) : 1;
        const alpha = L.alpha * fade;
        if (alpha <= 0.03) continue;
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${L.size}px "Barlow Condensed", "Smiley Sans", sans-serif`;
        const tw = ctx.measureText(L.text).width;
        const hasLogo = L.logo !== null && L.logo !== undefined;
        const padX = 7, logoD = L.size + 4, extra = hasLogo ? logoD + 4 : (L.accent ? 8 : 0);
        const bw = tw + padX * 2 + extra, bh = L.size + 8;
        const bx = pt.x - bw / 2, by = pt.y - bh / 2 + L.dy;
        const r = Math.min(6, bh / 2);
        ctx.fillStyle = L.bg;
        ctx.beginPath();
        ctx.moveTo(bx + r, by);
        ctx.lineTo(bx + bw - r, by);
        ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
        ctx.lineTo(bx + bw, by + bh - r);
        ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
        ctx.lineTo(bx + r, by + bh);
        ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
        ctx.lineTo(bx, by + r);
        ctx.quadraticCurveTo(bx, by, bx + r, by);
        ctx.closePath();
        if (L.border) { ctx.strokeStyle = L.border; ctx.lineWidth = 1; ctx.stroke(); }
        ctx.fill();
        if (hasLogo) {
          const lr = logoD / 2;
          drawBoatLogo(ctx, L.logo, bx + 4 + lr, pt.y + L.dy, lr, { lineWidth: 1.2 });
        } else if (L.accent) {
          ctx.fillStyle = L.accent;
          ctx.beginPath();
          ctx.arc(bx + 6, pt.y + L.dy, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = L.color;
        ctx.fillText(L.text, pt.x + (hasLogo ? (logoD + 4) / 2 : (L.accent ? 4 : 0)), pt.y + L.dy + 0.5);
        this.stats.labels++;
      }
      ctx.globalAlpha = 1;
    }
  }

  // 屏幕空间速度线（高速时的边缘流线）
  drawSpeedLines(amount, colorRgb, time) {
    if (amount <= 0.02) return;
    const ctx = this.ctx, w = this.width, h = this.height;
    const cx = w * 0.5, cy = h * 0.46;
    const maxR = Math.hypot(w, h) * 0.62;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const count = Math.round(18 + amount * 26);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.18;
      const phase = (time * (0.9 + (i % 5) * 0.13) + i * 0.618) % 1;
      const r0 = maxR * (0.56 + phase * 0.5);
      const len = (26 + (i % 4) * 18) * (0.5 + amount) * (0.4 + phase * 0.8);
      const x0 = cx + Math.cos(a) * r0, y0 = cy + Math.sin(a) * r0 * 0.72;
      const x1 = cx + Math.cos(a) * (r0 + len), y1 = cy + Math.sin(a) * (r0 + len) * 0.72;
      ctx.strokeStyle = `rgba(${colorRgb[0]},${colorRgb[1]},${colorRgb[2]},${(0.05 + 0.2 * phase) * amount})`;
      ctx.lineWidth = 1 + (i % 3) * 0.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 截取当前画布为 JPEG 数据（用于分享海报）
  capture(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const sw = this.canvas.width, sh = this.canvas.height;
    const scale = Math.max(w / sw, h / sh);
    const dw = sw * scale, dh = sh * scale;
    x.drawImage(this.canvas, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return c.toDataURL('image/jpeg', 0.86);
  }
}
