'use strict';
// ===== Player: movement, collision, survival stats =====

const P_W = 0.6, P_H = 1.8, P_EYE = 1.62;
const GRAVITY = 28, JUMP_V = 8.6;
const WALK = 4.3, SPRINT = 5.9, FLY = 10.9, FLY_SPRINT = 21;
const RAW = { raw: true };

// damage after armour, with the original's formula (toughness helps against big hits)
function armorReduce(dmg, points, tough) {
  if (points <= 0) return dmg;
  return dmg * (1 - Math.min(20, Math.max(points / 5, points - (4 * dmg) / (tough + 8))) / 25);
}

class Player {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.onGround = false;
    this.flying = false;
    this.sprinting = false;
    this.inWater = false; this.headInWater = false; this.inLava = false;
    this.health = 20; this.hunger = 20; this.saturation = 5; this.exhaustion = 0;
    this.air = 15;
    this.spawn = new THREE.Vector3();
    this.fallPeak = null;
    this.walkDist = 0; this.stepAcc = 0;
    this.hurtTime = 0; this.invuln = 0;
    this.timers = { regen: 0, starve: 0, drown: 0, lava: 0, poison: 0, peace: 0 };
    this.effects = {};   // name -> seconds left (poison, hunger)
    this.lastSpace = 0;
    this.collidedH = false;
  }

  get eyeY() { return this.pos.y + P_EYE; }
  get mode() { return this.game.mode; }
  // can monsters attack this player? (same check is used for LAN friends)
  get targetable() { return this.game.mode === 'survival' && this.game.state !== 'dead' && this.health > 0; }

  intersectsBlock(x, y, z) {
    const hw = P_W / 2;
    return x + 1 > this.pos.x - hw && x < this.pos.x + hw &&
      z + 1 > this.pos.z - hw && z < this.pos.z + hw &&
      y + 1 > this.pos.y && y < this.pos.y + P_H;
  }

  // ---- collision ----
  moveAxis(axis, d) {
    if (d === 0) return false;
    const w = this.game.world, p = this.pos, hw = P_W / 2;
    p[axis] += d;
    const minX = Math.floor(p.x - hw), maxX = Math.floor(p.x + hw - 1e-7);
    const minY = Math.floor(p.y), maxY = Math.floor(p.y + P_H - 1e-7);
    const minZ = Math.floor(p.z - hw), maxZ = Math.floor(p.z + hw - 1e-7);
    let hit = false;
    for (let y = minY; y <= maxY; y++) for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
      const top = w.solidTop(x, y, z);
      if (top < 0 || p.y >= top) continue;
      hit = true;
      if (axis === 'x') p.x = d > 0 ? Math.min(p.x, x - hw - 1e-4) : Math.max(p.x, x + 1 + hw + 1e-4);
      else if (axis === 'y') p.y = d > 0 ? Math.min(p.y, y - P_H - 1e-4) : Math.max(p.y, top + 1e-4);
      else p.z = d > 0 ? Math.min(p.z, z - hw - 1e-4) : Math.max(p.z, z + 1 + hw + 1e-4);
    }
    return hit;
  }

  // is the body inside a solid block? (after leaving spectator mode)
  stuck() {
    const w = this.game.world, p = this.pos, hw = P_W / 2;
    for (let y = Math.floor(p.y); y <= Math.floor(p.y + P_H - 1e-7); y++)
      for (let z = Math.floor(p.z - hw); z <= Math.floor(p.z + hw - 1e-7); z++)
        for (let x = Math.floor(p.x - hw); x <= Math.floor(p.x + hw - 1e-7); x++) {
          const top = w.solidTop(x, y, z);
          if (top >= 0 && p.y < top) return true;
        }
    return false;
  }

  // move up out of any block the body is in
  unstick() {
    for (let i = 0; i < CH && this.stuck() && this.pos.y < CH; i++) this.pos.y = Math.floor(this.pos.y) + 1;
  }

  move(dx, dy, dz) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4));
    let groundHit = false, hx = false, hz = false, ceil = false;
    for (let s = 0; s < steps; s++) {
      if (this.moveAxis('y', dy / steps)) { if (dy < 0) groundHit = true; else ceil = true; dy = 0; }
      if (this.moveAxis('x', dx / steps)) { hx = true; dx = 0; }
      if (this.moveAxis('z', dz / steps)) { hz = true; dz = 0; }
    }
    if (groundHit || ceil) this.vel.y = 0;
    if (hx) this.vel.x = 0;
    if (hz) this.vel.z = 0;
    this.collidedH = hx || hz;
    return groundHit;
  }

  updateEnv() {
    const w = this.game.world, p = this.pos, hw = P_W / 2 - 0.05;
    let water = false, lava = false;
    for (let y = Math.floor(p.y + 0.1); y <= Math.floor(p.y + P_H - 0.1); y++)
      for (const [ox, oz] of [[-hw, -hw], [hw, -hw], [-hw, hw], [hw, hw]]) {
        const b = w.getBlock(Math.floor(p.x + ox), y, Math.floor(p.z + oz));
        if (b === B.WATER) water = true; else if (b === B.LAVA) lava = true;
      }
    this.inWater = water; this.inLava = lava;
    const eb = w.getBlock(Math.floor(p.x), Math.floor(p.y + P_EYE), Math.floor(p.z));
    this.headInWater = eb === B.WATER;
    this.headInLava = eb === B.LAVA;
  }

  update(dt, input) {
    const g = this.game;
    const creative = g.mode !== 'survival';   // creative and spectator: no hunger, no damage
    const spectator = g.mode === 'spectator';
    if (spectator) this.flying = true;
    this.updateEnv();

    // --- horizontal input ---
    let fwd = 0, str = 0;
    if (input.forward) fwd += 1;
    if (input.back) fwd -= 1;
    if (input.right) str += 1;
    if (input.left) str -= 1;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * fwd + cy * str, wz = -cy * fwd - sy * str;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }

    const canSprint = creative || this.hunger > 6;
    this.sprinting = !!input.sprint && fwd > 0 && canSprint && !(this.inWater && !this.flying);

    let speed = this.flying ? (this.sprinting ? FLY_SPRINT : FLY) : (this.sprinting ? SPRINT : WALK);
    if (this.inWater && !this.flying) speed *= 0.5;
    if (this.inLava && !this.flying) speed *= 0.35;
    const k = this.flying ? 8 : (this.onGround ? 14 : (this.inWater ? 6 : 2.5));
    const a = Math.min(1, k * dt);
    this.vel.x += (wx * speed - this.vel.x) * a;
    this.vel.z += (wz * speed - this.vel.z) * a;

    // --- vertical ---
    if (this.flying) {
      const tv = ((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * (this.sprinting ? 12 : 8);
      this.vel.y += (tv - this.vel.y) * Math.min(1, 10 * dt);
    } else if (this.inWater || this.inLava) {
      const visc = this.inLava ? 0.5 : 1;
      this.vel.y -= 9 * dt * visc;
      if (input.jump) {
        this.vel.y += 22 * dt * visc;
        if (this.collidedH && this.inWater) this.vel.y = Math.max(this.vel.y, 4.5);
      }
      this.vel.y = clamp(this.vel.y, -3.5 * visc, 3.2 * visc);
      if (!this.headInWater && input.jump && this.collidedH) this.vel.y = 5.5;
    } else {
      this.vel.y -= GRAVITY * dt;
      if (this.vel.y < -60) this.vel.y = -60;
      if (input.jump && this.onGround) {
        this.vel.y = JUMP_V;
        this.addExhaustion(this.sprinting ? 0.2 : 0.05);
        if (this.sprinting) { this.vel.x += wx * 1.5; this.vel.z += wz * 1.5; }
      }
    }

    const ox = this.pos.x, oz = this.pos.z;
    const wasGround = this.onGround;
    if (spectator) {
      // flies through blocks
      this.pos.x += this.vel.x * dt; this.pos.y += this.vel.y * dt; this.pos.z += this.vel.z * dt;
      this.pos.y = clamp(this.pos.y, -10, CH + 40);
      this.onGround = false; this.collidedH = false;
    } else this.onGround = this.move(this.vel.x * dt, this.vel.y * dt, this.vel.z * dt);
    if (this.flying && this.onGround && !creative) this.flying = false;
    if (this.flying && this.onGround && input.down && !spectator) this.flying = false;

    // --- footsteps / exhaustion ---
    const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz);
    if (this.onGround) {
      this.walkDist += moved;
      this.stepAcc += moved;
      if (this.stepAcc > 2.1 && !spectator) {
        this.stepAcc = 0;
        const below = g.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y - 0.2), Math.floor(this.pos.z));
        if (below > 0) Sound.step(BLOCKS[below] ? BLOCKS[below].mat : 'stone');
      }
    }
    if (!creative) this.addExhaustion(moved * (this.sprinting ? 0.1 : (this.inWater ? 0.015 : 0.01)));

    // --- fall damage ---
    if (this.flying || this.inWater || creative) this.fallPeak = null;
    else if (!this.onGround) { if (this.fallPeak === null || this.pos.y > this.fallPeak) this.fallPeak = this.pos.y; }
    if (this.onGround && !wasGround) {
      if (this.fallPeak !== null) {
        const d = this.fallPeak - this.pos.y;
        if (d > 3.4) this.damage(Math.floor(d - 3), '높은 곳에서 떨어졌습니다', null, 0, RAW);
        if (d > 1.2) Sound.step('stone', 1.4);
      }
      this.fallPeak = null;
    }
    if (this.pos.y < -20) this.damage(100, '세계 밖으로 떨어졌습니다', null, 0, RAW);

    this.updateStats(dt);
  }

  addExhaustion(v) { if (this.game.mode === 'survival') this.exhaustion += v; }

  updateStats(dt) {
    if (this.hurtTime > 0) this.hurtTime -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.game.mode !== 'survival') { this.health = 20; this.hunger = 20; this.air = 15; this.effects = {}; return; }
    const T = this.timers, E = this.effects;
    const diff = this.game.difficulty;
    // status effects
    if (E.poison > 0) {
      E.poison -= dt; T.poison += dt;
      if (T.poison >= 1.25) { T.poison = 0; if (this.health > 1) { this.health = Math.max(1, this.health - 1); this.hurtTime = 0.3; Sound.hurt(); } }
      if (E.poison <= 0) delete E.poison;
    }
    if (E.hunger > 0) { E.hunger -= dt; this.exhaustion += 0.1 * dt; if (E.hunger <= 0) delete E.hunger; }
    // peaceful: health and hunger refill on their own
    if (diff === 0) {
      T.peace += dt;
      if (T.peace >= 1) { T.peace = 0; if (this.health < 20) this.health = Math.min(20, this.health + 1); if (this.hunger < 20) this.hunger++; }
    }
    this.exhaustion += dt * 0.02;
    while (this.exhaustion >= 4) {
      this.exhaustion -= 4;
      if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1);
      else this.hunger = Math.max(0, this.hunger - 1);
    }
    if (this.hunger >= 18 && this.health < 20) {
      T.regen += dt;
      if (T.regen >= 3) { T.regen = 0; this.health = Math.min(20, this.health + 1); this.exhaustion += 4; }
    } else T.regen = 0;
    if (this.hunger <= 0) {
      T.starve += dt;
      // starvation stops at 10 HP on easy, 1 HP on normal, and can kill on hard
      const floor = diff === 1 ? 10 : diff === 2 ? 1 : 0;
      if (T.starve >= 4) { T.starve = 0; if (this.health > floor) this.damage(1, '굶주렸습니다', null, 0, RAW); }
    } else T.starve = 0;
    if (this.headInWater) {
      this.air -= dt;
      if (this.air <= 0) {
        this.air = 0;
        T.drown += dt;
        if (T.drown >= 1) { T.drown = 0; this.damage(2, '익사했습니다', null, 0, RAW); }
      }
    } else { this.air = Math.min(15, this.air + dt * 6); T.drown = 0; }
    if (this.inLava) {
      T.lava += dt;
      if (T.lava >= 0.5) { T.lava = 0; this.damage(4, '용암에 빠졌습니다'); }
    } else T.lava = 0.5;
  }

  // src: {x,z} of the attacker for knockback, kb: knockback speed
  // opt.raw: armour doesn't help (falling, drowning, starving, the void)
  damage(n, cause, src, kb, opt) {
    if (this.game.mode !== 'survival' || n <= 0 || this.health <= 0) return false;
    if (this.invuln > 0 && n < 100) return false;
    if (!(opt && opt.raw)) {
      const inv = this.game.inventory, broke = inv.damageArmor(n);
      n = armorReduce(n, inv.armorPoints(), inv.armorToughness());
      if (broke.length) { Sound.break('metal'); this.game.ui.toast(`${broke.join(', ')}이(가) 부서졌습니다!`); }
    }
    this.health = Math.max(0, this.health - n);
    if (this.health > 0 && this.health < 0.5) this.health = 0.5;
    if (src) {
      let dx = this.pos.x - src.x, dz = this.pos.z - src.z;
      const d = Math.hypot(dx, dz) || 1;
      const k = kb === undefined ? 4 : kb;
      this.vel.x = dx / d * k; this.vel.z = dz / d * k;
      if (this.onGround || this.inWater) this.vel.y = Math.max(this.vel.y, 5);
      this.onGround = false;
    }
    this.hurtTime = 0.4;
    this.invuln = 0.45;
    this.addExhaustion(0.1);
    Sound.hurt();
    if (this.health <= 0) this.game.onDeath(cause || '사망했습니다');
    return true;
  }

  eat(food) {
    this.hunger = Math.min(20, this.hunger + food.hunger);
    this.saturation = Math.min(this.hunger, this.saturation + food.sat);
    if (food.heal) this.health = Math.min(20, this.health + food.heal);
    if (food.effect && Math.random() < food.chance) this.effects[food.effect] = food.time;
  }

  respawn() {
    this.pos.copy(this.spawn);
    this.vel.set(0, 0, 0);
    this.health = 20; this.hunger = 20; this.saturation = 5; this.exhaustion = 0; this.air = 15;
    this.fallPeak = null; this.flying = false; this.effects = {};
  }

  toJSON() {
    return {
      x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch,
      health: this.health, hunger: this.hunger, saturation: this.saturation, exhaustion: this.exhaustion,
      air: this.air, flying: this.flying, spawn: [this.spawn.x, this.spawn.y, this.spawn.z], effects: this.effects,
    };
  }

  fromJSON(o) {
    this.pos.set(o.x, o.y, o.z);
    this.yaw = o.yaw || 0; this.pitch = o.pitch || 0;
    this.health = o.health ?? 20; this.hunger = o.hunger ?? 20; this.saturation = o.saturation ?? 5;
    this.exhaustion = o.exhaustion || 0; this.air = o.air ?? 15; this.flying = !!o.flying;
    if (o.spawn) this.spawn.set(o.spawn[0], o.spawn[1], o.spawn[2]);
    this.effects = Object.assign({}, o.effects || {});
  }
}
