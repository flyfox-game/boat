/* ==========================================================================
   50-effects.js — 水花粒子、尾迹泡沫、碰撞飞溅与冲线彩带
   ========================================================================== */

class Effects {
  constructor() {
    this.particles = [];
    this.wakes = new Map();
    this.wakeTimers = new Map();
    this.maxParticles = 520;
  }

  reset() {
    this.particles.length = 0;
    this.wakes.clear();
    this.wakeTimers.clear();
  }

  resetBoat(boatId) {
    this.wakes.delete(boatId);
    this.wakeTimers.delete(boatId);
  }

  _push(p) {
    if (this.particles.length >= this.maxParticles) this.particles.shift();
    this.particles.push(p);
  }

  // 船尾 / 船侧水雾
  emitSpray(x, y, z, vx, vy, vz, count, opts = {}) {
    const color = opts.color || '#f4fffe';
    const spread = opts.spread || 1.6;
    for (let i = 0; i < count; i++) {
      const life = (opts.life || 0.55) * (0.65 + Math.random() * 0.6);
      this._push({
        x: x + (Math.random() - 0.5) * 0.5, y: y + Math.random() * 0.3, z: z + (Math.random() - 0.5) * 0.5,
        vx: vx + (Math.random() - 0.5) * spread, vy: vy * (0.6 + Math.random() * 0.7), vz: vz + (Math.random() - 0.5) * spread,
        life, maxLife: life, size: (opts.size || 0.3) * (0.6 + Math.random() * 0.8),
        grow: opts.grow === undefined ? 1.8 : opts.grow, color, alpha: opts.alpha === undefined ? 0.8 : opts.alpha,
        gravity: opts.gravity === undefined ? 7.5 : opts.gravity, drag: opts.drag === undefined ? 0.6 : opts.drag,
        add: !!opts.add,
      });
    }
  }

  emitBoost(x, y, z, yaw, power = 1, night = 0) {
    const bx = -Math.sin(yaw), bz = -Math.cos(yaw);
    const count = power > 0.85 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const life = 0.22 + Math.random() * 0.22;
      this._push({
        x: x + (Math.random() - 0.5) * 0.26, y: y + (Math.random() - 0.5) * 0.2, z: z + (Math.random() - 0.5) * 0.26,
        vx: bx * (3.5 + Math.random() * 3.5) * power, vy: 0.3 + Math.random() * 0.9, vz: bz * (3.5 + Math.random() * 3.5) * power,
        life, maxLife: life, size: (0.34 + Math.random() * 0.28) * (0.7 + power * 0.5), grow: 1.2,
        color: i === 0 ? '#8ff4ff' : (night > 0.5 ? '#9ff7ff' : '#fff2b8'), alpha: 0.85, gravity: -0.4, drag: 1.2, add: true,
      });
    }
  }

  emitSplash(x, z, power = 1, accent = '#ffffff') {
    const n = Math.round(22 + power * 10);
    this.emitSpray(x, 0.3, z, 0, 3.2 + power * 2, 0, n, {
      color: '#f6fffe', spread: 5.2 * power + 1.4, life: 0.85, size: 0.34, grow: 1.4, alpha: 0.9, gravity: 9.5,
    });
    this.emitSpray(x, 0.5, z, 0, 1.6, 0, Math.round(6 + power * 4), {
      color: accent, spread: 2.6, life: 0.65, size: 0.3, grow: 0.8, alpha: 0.95, gravity: 5, add: true,
    });
  }

  emitConfetti(x, y, z, count = 46) {
    const colors = ['#ffd447', '#ff5a36', '#37e6d0', '#ffffff', '#7fb8ff', '#ff8fc8'];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.2 + Math.random() * 5.2;
      const life = 1.3 + Math.random() * 1.1;
      this._push({
        x, y: y + Math.random() * 1.5, z,
        vx: Math.cos(a) * sp, vy: 4 + Math.random() * 5.5, vz: Math.sin(a) * sp,
        life, maxLife: life, size: 0.22 + Math.random() * 0.2, grow: 0.5,
        color: colors[i % colors.length], alpha: 0.95, gravity: 7.2, drag: 0.35, add: true,
      });
    }
  }

  // 玩家撞击提示：环绕水花
  emitCrashRing(x, z, accent) {
    this.emitSpray(x, 0.2, z, 0, 2.6, 0, 16, { color: '#f6fffe', spread: 4.4, life: 0.7, size: 0.36, grow: 1.5, alpha: 0.85, gravity: 8.5 });
    this.emitSpray(x, 0.4, z, 0, 1.4, 0, 8, { color: accent, spread: 2.2, life: 0.55, size: 0.3, grow: 0.7, alpha: 0.9, gravity: 4, add: true });
  }

  emitWake(boat, dt) {
    if (!boat || boat.spinTimer > 0 || boat.speed < 4.5) return;
    const timer = (this.wakeTimers.get(boat.id) || 0) + dt;
    const interval = clamp(0.14 - boat.speed * 0.0016, 0.085, 0.13);
    if (timer < interval) { this.wakeTimers.set(boat.id, timer); return; }
    this.wakeTimers.set(boat.id, timer - interval);
    let list = this.wakes.get(boat.id);
    if (!list) { list = []; this.wakes.set(boat.id, list); }
    const life = 1.05;
    const size = 0.5 + clamp(boat.speed / 31, 0, 1) * 0.42;
    // 船尾两侧各留一条泡沫带，向外后方散开
    const sx = Math.sin(boat.visYaw || boat.yaw), sz = Math.cos(boat.visYaw || boat.yaw);
    const bobY = (boat.visY || 0) * 0.2 + 0.1;
    const pl = boatLocalToWorld(boat, -0.24, bobY, -1.95);
    const pr = boatLocalToWorld(boat, 0.24, bobY, -1.95);
    list.push({ x: pl[0], z: pl[2], life, maxLife: life, size, vx: -sx * 0.6, vz: -sz * 0.6 });
    list.push({ x: pr[0], z: pr[2], life, maxLife: life, size, vx: -sx * 0.6, vz: -sz * 0.6 });
    if (list.length > 34) list.splice(0, list.length - 34);
  }

  update(dt) {
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) { ps.splice(i, 1); continue; }
      const dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vz *= dr;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05 && p.gravity > 0) { p.y = 0.05; p.vy = 0; p.vx *= 0.7; p.vz *= 0.7; }
    }
    for (const [id, list] of this.wakes) {
      for (let i = list.length - 1; i >= 0; i--) {
        const n = list[i];
        n.life -= dt;
        if (n.life <= 0) { list.splice(i, 1); continue; }
        // 泡沫向两侧缓缓扩散
        n.x += (n.vx || 0) * dt; n.z += (n.vz || 0) * dt;
        n.vx = (n.vx || 0) * Math.max(0, 1 - dt * 2.2); n.vz = (n.vz || 0) * Math.max(0, 1 - dt * 2.2);
      }
      if (!list.length) this.wakes.delete(id);
    }
  }

  submit(renderer, env) {
    const foam = env.foam;
    // 尾迹泡沫：柔和的水面白色泡沫光斑，沿船尾向后渐渐消散
    const fr = lerp(foam[0], 255, 0.3), fg = lerp(foam[1], 255, 0.3), fb = lerp(foam[2], 255, 0.3);
    const foamCss = rgbCss(fr, fg, fb);
    for (const [, list] of this.wakes) {
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        const k = clamp(n.life / n.maxLife, 0, 1);
        const age = 1 - k;
        const size = n.size * (1.1 + age * 1.25);
        const a = k * k * 0.5 * (0.55 + 0.45 * env.ambient);
        renderer.addSprite(n.x, 0.14, n.z, foamCss, size, { alpha: a, add: false, min: 2, max: 30 });
      }
    }
    // 粒子
    const ps = this.particles;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      const k = clamp(p.life / p.maxLife, 0, 1);
      const size = p.size * (1 + (1 - k) * p.grow);
      renderer.addSprite(p.x, p.y, p.z, p.color, size, { alpha: clamp(p.alpha * (k < 0.35 ? k / 0.35 : 1), 0, 1), add: p.add, min: 1, max: 46 });
    }
  }
}
