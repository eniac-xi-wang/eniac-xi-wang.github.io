(() => {
  class FlightEngine {
    constructor(random = Math.random, width = 720, height = 142) { this.random = random; this.width = width; this.height = height; this.reset('ready'); }
    reset(state = 'playing') {
      this.player = { x: this.width * .16, y: this.height / 2, vx: 0, vy: 0, hp: 3, level: 1, shield: 1.2, warpCooldown: 0 };
      this.score = 0; this.kills = 0; this.time = 0; this.fireClock = 0; this.spawnClock = .45; this.waveClock = 12;
      this.bullets = []; this.enemies = []; this.hostile = []; this.pickups = []; this.events = []; this.state = state;
    }
    resize(width, height) {
      const sx = width / this.width, sy = height / this.height;
      for (const item of [this.player, ...this.enemies, ...this.bullets, ...this.hostile, ...this.pickups]) {
        item.x *= sx; item.y *= sy;
        if (item.baseY !== undefined) item.baseY *= sy;
      }
      this.width = width; this.height = height;
    }
    warpTo(x, y) {
      const p = this.player;
      if (this.state !== 'playing' || p.warpCooldown > 0 || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      x = Math.max(12, Math.min(this.width - 12, x)); y = Math.max(14, Math.min(this.height - 14, y));
      if (Math.hypot(x - p.x, y - p.y) < 8) return null;
      const path = { fromX: p.x, fromY: p.y, x, y };
      p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.warpCooldown = .6; p.shield = Math.max(p.shield, .32);
      return path;
    }
    spawn(type, y) {
      const roll = this.random();
      type = type ?? (roll < .13 ? 2 : roll < .42 ? 1 : 0);
      y = y ?? 18 + this.random() * (this.height - 36);
      const hp = [1, 2, 7][type];
      this.enemies.push({ type, x: this.width + 18, y, baseY: y, hp, maxHp: hp, radius: [7, 8, 12][type], age: 0,
        speed: [72, 84, 48][type] + Math.min(35, this.time * .16), phase: this.random() * Math.PI * 2,
        fire: type === 0 ? 2.5 : 1.1, flash: 0, dead: false });
    }
    fire() {
      const p = this.player;
      const offsets = p.level === 1 ? [[0, 0]] : p.level === 2 ? [[-5, 0], [5, 0]] : [[-6, -.16], [0, 0], [6, .16]];
      for (const [offset, angle] of offsets) this.bullets.push({ x: p.x + 11, y: p.y + offset, vx: Math.cos(angle) * 340, vy: Math.sin(angle) * 340, dead: false });
    }
    hurt() {
      const p = this.player;
      if (p.shield > 0 || this.state !== 'playing') return;
      p.hp--; p.shield = 1.5; p.level = Math.max(1, p.level - 1);
      this.events.push({ type: 'hit', x: p.x, y: p.y });
      if (p.hp <= 0) { this.state = 'over'; this.events.push({ type: 'over' }); }
    }
    destroy(enemy) {
      if (enemy.dead) return;
      enemy.dead = true; this.kills++; this.score += [80, 150, 400][enemy.type];
      this.events.push({ type: 'explode', x: enemy.x, y: enemy.y, size: enemy.radius });
      if (this.kills % 6 === 0) this.pickups.push({ x: enemy.x, y: enemy.y, kind: this.kills % 12 === 0 ? 'life' : 'power', dead: false });
    }
    step(dt, control = {}) {
      if (this.state !== 'playing') return;
      dt = Math.max(0, Math.min(.05, dt)); this.events = []; this.time += dt;
      const p = this.player;
      p.shield = Math.max(0, p.shield - dt);
      p.warpCooldown = Math.max(0, p.warpCooldown - dt);
      let dx = control.x || 0, dy = control.y || 0;
      if (control.target) { dx = control.target.x - p.x; dy = control.target.y - p.y; }
      const length = Math.hypot(dx, dy);
      const speed = control.target ? Math.min(190, length * 12) : 160;
      const vx = length ? dx / length * speed : 0, vy = length ? dy / length * speed : 0;
      p.vx += (vx - p.vx) * Math.min(1, dt * 18); p.vy += (vy - p.vy) * Math.min(1, dt * 18);
      p.x = Math.max(12, Math.min(this.width - 12, p.x + p.vx * dt)); p.y = Math.max(14, Math.min(this.height - 14, p.y + p.vy * dt));
      this.fireClock -= dt;
      if (this.fireClock <= 0) { this.fire(); this.fireClock += .135; }
      this.spawnClock -= dt;
      if (this.spawnClock <= 0) {
        if (this.enemies.length < 36) this.spawn();
        this.spawnClock = Math.max(.24, .84 - this.time * .004) * (.8 + this.random() * .4);
      }
      this.waveClock -= dt;
      if (this.waveClock <= 0) {
        if (this.enemies.length < 30) for (let i = 0; i < 4; i++) { this.spawn(0, 20 + i * (this.height - 40) / 3); this.enemies[this.enemies.length - 1].x += i * 26; }
        this.waveClock += Math.max(8, 12 - this.time / 100);
      }
      for (const bullet of this.bullets) { bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; if (bullet.y < -10 || bullet.y > this.height + 10 || bullet.x > this.width + 10) bullet.dead = true; }
      for (const enemy of this.enemies) {
        enemy.age += dt; enemy.x -= enemy.speed * dt; enemy.flash = Math.max(0, enemy.flash - dt);
        if (enemy.type === 1) enemy.y = Math.max(14, Math.min(this.height - 14, enemy.baseY + Math.sin(enemy.age * 2 + enemy.phase) * 18));
        enemy.fire -= dt;
        if (enemy.fire <= 0 && enemy.x < this.width - 8 && enemy.x > p.x + 20) {
          const aimed = enemy.type > 0;
          const angle = aimed ? Math.atan2(p.y - enemy.y, p.x - enemy.x) : Math.PI;
          const shots = enemy.type === 2 ? [-.26, 0, .26] : [0];
          const velocity = 110 + Math.min(28, this.time * .15);
          for (const offset of shots) this.hostile.push({ x: enemy.x - 7, y: enemy.y, vx: Math.cos(angle + offset) * velocity, vy: Math.sin(angle + offset) * velocity, dead: false });
          enemy.fire = enemy.type === 2 ? 1.35 : 2.1;
        }
        for (const bullet of this.bullets) {
          if (bullet.dead || enemy.dead) continue;
          if (Math.abs(bullet.x - enemy.x) < enemy.radius + 4 && Math.abs(bullet.y - enemy.y) < enemy.radius) {
            bullet.dead = true; enemy.hp--; enemy.flash = .07;
            if (enemy.hp <= 0) this.destroy(enemy);
          }
        }
        if (!enemy.dead && Math.hypot(enemy.x - p.x, enemy.y - p.y) < enemy.radius + 4) { this.hurt(); enemy.dead = true; this.events.push({ type: 'explode', x: enemy.x, y: enemy.y, size: enemy.radius }); }
        if (enemy.x < -25) enemy.dead = true;
      }
      for (const bullet of this.hostile) {
        bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt;
        if (Math.hypot(bullet.x - p.x, bullet.y - p.y) < 5) { bullet.dead = true; this.hurt(); }
        if (bullet.x < -10 || bullet.x > this.width + 10 || bullet.y < -15 || bullet.y > this.height + 15) bullet.dead = true;
      }
      for (const pickup of this.pickups) {
        pickup.x -= 55 * dt;
        if (this.state === 'playing' && Math.hypot(pickup.x - p.x, pickup.y - p.y) < 14) {
          pickup.dead = true; this.score += 50;
          if (pickup.kind === 'power') p.level = Math.min(3, p.level + 1); else p.hp = Math.min(3, p.hp + 1);
          this.events.push({ type: 'pickup', x: p.x, y: p.y, kind: pickup.kind });
        }
        if (pickup.x < -10) pickup.dead = true;
      }
      this.bullets = this.bullets.filter(item => !item.dead); this.enemies = this.enemies.filter(item => !item.dead);
      this.hostile = this.hostile.filter(item => !item.dead); this.pickups = this.pickups.filter(item => !item.dead);
    }
  }
  globalThis.FlightEngine = FlightEngine;
})();
