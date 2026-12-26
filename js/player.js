'use strict';
// ===== Player: movement, collision, survival stats =====

const P_W = 0.6, P_H = 1.8, P_EYE = 1.62;
const GRAVITY = 28, JUMP_V = 8.6;
const WALK = 4.3, SPRINT = 5.9, FLY = 10.9, FLY_SPRINT = 21;
const RAW = { raw: true };
const FALL = { raw: true, type: 'fall' };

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
    this.fire = 0;                       // seconds left burning
    this.xpLevel = 0; this.xpProgress = 0; this.xpTotal = 0;
    this.enchSeed = (Math.random() * 2 ** 31) | 0;   // what the enchanting table offers (changes after each enchant)
    this.bed = null;                     // [x, y, z] of the bed (head half) this player respawns at
    this.sleep = null;                   // { x, y, z, t } while lying in a bed
    this.inPortal = false; this.portalT = 0; this.portalCool = false;   // standing in a nether portal (and for how long)
    this.inEndPortal = false; this.inGateway = false;                     // in an X더 포탈 / an X드 관문
    this.inWeb = false;                                                   // caught in a cobweb
    this.inFire = 0;                     // 1: touching fire, 2: soul fire
    this.under = 0;                      // the block underfoot
  }

  // ---- experience ----
  addXP(n) {
    if (n <= 0) return false;
    this.xpTotal += n;
    this.xpProgress += n / xpToNext(this.xpLevel);
    let up = false;
    while (this.xpProgress >= 1) { this.xpProgress = (this.xpProgress - 1) * xpToNext(this.xpLevel) / xpToNext(this.xpLevel + 1); this.xpLevel++; up = true; }
    return up;
  }
  spendLevels(n) {
    this.xpLevel = Math.max(0, this.xpLevel - n);
    if (this.xpLevel === 0 && this.xpProgress < 0) this.xpProgress = 0;
  }
  // the experience dropped on death (the original: 7 per level, up to 100)
  get deathXP() { return Math.min(100, this.xpLevel * 7); }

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
        if (isWater(b)) water = true; else if (isLava(b)) lava = true;
      }
    this.inWater = water; this.inLava = lava;
    const eb = w.getBlock(Math.floor(p.x), Math.floor(p.y + P_EYE), Math.floor(p.z));
    this.headInWater = isWater(eb);
    this.headInLava = isLava(eb);
    // flowing water carries the player along
    this.flow = water ? fluidFlow(w, Math.floor(p.x), Math.floor(p.y + 0.1), Math.floor(p.z)) || fluidFlow(w, Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z)) : null;
    // portals, fire and cobwebs the body touches, and the block underfoot (soul sand, magma)
    let portal = false, fire = 0, endPortal = false, gateway = false, web = false, ladder = false;
    const h2 = P_W / 2;
    for (let y = Math.floor(p.y); y <= Math.floor(p.y + P_H - 0.01); y++)
      for (let z = Math.floor(p.z - h2); z <= Math.floor(p.z + h2 - 1e-7); z++)
        for (let x = Math.floor(p.x - h2); x <= Math.floor(p.x + h2 - 1e-7); x++) {
          const b = w.getBlock(x, y, z);
          if (b <= 0) continue;
          const d = BLOCKS[b];
          if (d.portal) portal = true;
          else if (d.fire) fire = Math.max(fire, d.fire);
          else if (d.endPortal) { if (p.y < y + 0.75) endPortal = true; }   // (the sheet lies three quarters up its cell)
          else if (d.gateway) gateway = true;
          else if (d.web) web = true;
          else if (d.ladder) ladder = true;
        }
    // a gateway's opening is only one block high: walking up against it is enough
    if (!gateway) for (const [ox, oz] of [[h2 + 0.08, 0], [-h2 - 0.08, 0], [0, h2 + 0.08], [0, -h2 - 0.08]]) {
      const b = w.getBlock(Math.floor(p.x + ox), Math.floor(p.y + 0.1), Math.floor(p.z + oz));
      if (b > 0 && BLOCKS[b].gateway) gateway = true;
    }
    this.inPortal = portal; this.inFire = fire; this.inEndPortal = endPortal; this.inGateway = gateway; this.inWeb = web; this.onLadder = ladder;
    this.onCactus = w.touchesCactus(p.x, p.y, p.z, h2, P_H);
    this.under = w.getBlock(Math.floor(p.x), Math.floor(p.y - 0.2), Math.floor(p.z));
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
    if (input.stick) { fwd = input.stick.y; str = input.stick.x; }   // the touch joystick: any direction, and any speed up to walking
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * fwd + cy * str, wz = -cy * fwd - sy * str;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }

    const canSprint = creative || this.hunger > 6;
    this.sprinting = !!input.sprint && fwd > 0 && canSprint && !(this.inWater && !this.flying) && !g.shieldUp;

    let speed = this.flying ? (this.sprinting ? FLY_SPRINT : FLY) : (this.sprinting ? SPRINT : WALK);
    if (this.inWater && !this.flying) speed *= 0.5;
    if (this.inLava && !this.flying) speed *= 0.35;
    if (this.onGround && !this.flying && this.under === B.SOUL_SAND) speed *= 0.45;   // soul sand drags at the feet
    if (g.shieldUp) speed *= SHIELD_SLOW;
    if (this.inWeb && !spectator) speed *= 0.2;                                         // a cobweb holds on
    if (g.bw && !this.flying) speed *= g.bw.speedFactor;                                 // potions and traps
    const k = this.flying ? 8 : (this.onGround ? 14 : (this.inWater ? 6 : 2.5));
    const a = Math.min(1, k * dt);
    const cur = this.flow && !this.flying ? 2.4 : 0;
    this.vel.x += (wx * speed + (cur ? this.flow[0] * cur : 0) - this.vel.x) * a;
    this.vel.z += (wz * speed + (cur ? this.flow[1] * cur : 0) - this.vel.z) * a;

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
      if (this.inWeb) { this.vel.y = clamp(this.vel.y, -1.2, 1.5); this.fallPeak = null; }
      // a ladder: up by walking against it or by jumping, slowly down otherwise (Shift: hold on)
      if (this.onLadder) {
        const up = input.jump || (this.collidedH && len > 0.1);
        this.vel.y = up ? 3.2 : Math.max(this.vel.y, input.down ? 0 : -3);
        this.fallPeak = null;
      } else if (input.jump && this.onGround) {
        this.vel.y = g.bw ? g.bw.jumpSpeed : JUMP_V;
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
    // the edge of the world: the overworld stops long before the Nether (east) or the End (west) begins
    const xmin = inNether(this.pos.x) ? NETHER_EDGE + 100 : inEnd(this.pos.x) ? END_X - END_R : -WORLD_EDGE;
    const xmax = inNether(this.pos.x) ? NETHER_X + WORLD_EDGE : inEnd(this.pos.x) ? END_X + END_R : WORLD_EDGE;
    if (this.pos.x < xmin || this.pos.x > xmax) { this.pos.x = clamp(this.pos.x, xmin, xmax); this.vel.x = 0; }
    if (Math.abs(this.pos.z) > WORLD_EDGE) { this.pos.z = clamp(this.pos.z, -WORLD_EDGE, WORLD_EDGE); this.vel.z = 0; }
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
      // landing in water (even a single block of it) breaks the fall: a fast fall can reach the bottom of a shallow
      // pool in the same step it enters the water
      if (isWater(g.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.05), Math.floor(this.pos.z)))) this.fallPeak = null;
      if (this.fallPeak !== null) {
        const d = this.fallPeak - this.pos.y - (g.bw ? g.bw.softLanding : 0);
        if (d > 3.4) this.damage(Math.floor(d - 3), '높은 곳에서 떨어졌습니다', null, 0, FALL);
        if (d > 1.2) Sound.step('stone', 1.4);
      }
      this.fallPeak = null;
    }
    if (this.pos.y < -20) this.damage(100, '세계 밖으로 떨어졌습니다', null, 0, { raw: true, type: 'void' });

    this.updateStats(dt);
  }

  // sitting in a minecart or a boat: the vehicle carries the body (no walking, no falling); health, hunger, air and
  // burning go on as usual
  ride(dt) {
    this.updateEnv();
    this.flying = false; this.sprinting = false; this.onGround = false; this.collidedH = false; this.fallPeak = null;
    this.updateStats(dt);
  }

  addExhaustion(v) { if (this.game.mode === 'survival') this.exhaustion += v; }

  updateStats(dt) {
    if (this.hurtTime > 0) this.hurtTime -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.game.mode !== 'survival') { this.health = 20; this.hunger = 20; this.air = 15; this.effects = {}; this.fire = 0; return; }
    const T = this.timers, E = this.effects;
    const diff = this.game.difficulty;
    // status effects
    if (E.poison > 0) {
      E.poison -= dt; T.poison += dt;
      if (T.poison >= 1.25) { T.poison = 0; if (this.health > 1) { this.health = Math.max(1, this.health - 1); this.hurtTime = 0.3; Sound.hurt(); } }
      if (E.poison <= 0) delete E.poison;
    }
    if (E.hunger > 0) { E.hunger -= dt; this.exhaustion += 0.1 * dt; if (E.hunger <= 0) delete E.hunger; }
    // wither (a wither skeleton's hit): 1 damage every 2 seconds, and it can kill
    if (E.wither > 0) {
      E.wither -= dt; T.wither = (T.wither || 0) + dt;
      if (T.wither >= 2) { T.wither = 0; this.damage(1, '말라 죽었습니다', null, 0, { raw: true, type: 'wither' }); }
      if (E.wither <= 0) delete E.wither;
    }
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
      if (T.starve >= 4) { T.starve = 0; if (this.health > floor) this.damage(1, '굶주렸습니다', null, 0, { raw: true, type: 'starve' }); }
    } else T.starve = 0;
    if (this.headInWater) {
      // respiration: air lasts (level + 1) times as long
      this.air -= dt / (1 + enchLevel(this.game.inventory.armor[0], 'respiration'));
      if (this.air <= 0) {
        this.air = 0;
        T.drown += dt;
        if (T.drown >= 1) { T.drown = 0; this.damage(2, '익사했습니다', null, 0, RAW); }
      }
    } else { this.air = Math.min(15, this.air + dt * 6); T.drown = 0; }
    if (this.inLava) {
      T.lava += dt;
      if (T.lava >= 0.5) { T.lava = 0; this.damage(4, '용암에 빠졌습니다', null, 0, { type: 'fire' }); }
      this.setFire(15);
    } else T.lava = 0.5;
    // standing in fire (soul fire burns hotter); magma blocks burn the feet
    if (this.inFire) {
      this.setFire(8);
      T.infire = (T.infire || 0) + dt;
      if (T.infire >= 0.5) { T.infire = 0; this.damage(this.inFire, '불에 타 죽었습니다', null, 0, { type: 'fire' }); }
    } else T.infire = 0.5;
    if (this.onGround && this.under === B.MAGMA) {
      T.magma = (T.magma || 0) + dt;
      if (T.magma >= 1) { T.magma = 0; this.damage(1, 'X그마 블록 위에서 화상을 입었습니다', null, 0, { type: 'fire' }); }
    } else T.magma = 0;
    if (this.onCactus) {
      T.cactus = (T.cactus || 0) + dt;
      if (T.cactus >= 0.5) { T.cactus = 0; this.damage(1, '선인장에 찔려 죽었습니다'); }
    } else T.cactus = 0.5;
    // burning: lava sets players on fire like the original; water and rain put it out
    if (this.fire > 0) {
      this.fire -= dt;
      if (this.inWater || (this.game.weather.rain > 0.3 && this.game.weather.exposure >= 1 && hasWeather(this.pos.x))) this.fire = 0;
      T.burn = (T.burn || 0) + dt;
      if (T.burn >= 1) { T.burn = 0; if (!this.inLava) this.damage(1, '불에 타 죽었습니다', null, 0, { raw: true, type: 'fire' }); }
    }
  }

  // fire protection makes burning shorter
  setFire(sec) {
    let fp = 0;
    for (const s of this.game.inventory.armor) fp = Math.max(fp, enchLevel(s, 'fire_protection'));
    this.fire = Math.max(this.fire, sec * (1 - 0.15 * fp));
  }

  // is a raised shield between this player and something at (at.x, at.z)? (a LAN friend has the same, in net.js)
  shields(at) { return this.game.blocking && inFront(this.pos, this.yaw, at); }

  // src: {x,z} of the attacker for knockback, kb: knockback speed
  // opt.raw: armour doesn't help (falling, drowning, starving, the void)
  // opt.type: what hurt (melee, projectile, explosion, fire, fall, void, starve) for protection enchantments;
  // opt.by: the mob that did it (the player's tamed wolves go for it); opt.fire: seconds to burn;
  // opt.bullet: it counts however soon after the last hit it comes; opt.from: {x,z} it comes from when that isn't src (a
  // blast: its push is worked out elsewhere); opt.axe: a blow with an axe, which knocks a shield aside
  damage(n, cause, src, kb, opt) {
    if (this.game.mode !== 'survival' || n <= 0 || this.health <= 0) return false;
    if (this.game.bw && !this.game.bw.mortal) return false;   // (in the waiting room, or once it's over)
    // (a raised shield stops what has a place it comes from, unless armour is no help against it either)
    const at = (opt && opt.from) || src;
    if (at && !(opt && opt.raw) && this.game.blockHit(n, at, opt)) return false;
    if (this.invuln > 0 && n < 100 && !(opt && opt.bullet)) return false;
    const inv = this.game.inventory;
    if (!(opt && opt.raw)) {
      const broke = inv.damageArmor(n);
      n = armorReduce(n, inv.armorPoints(), inv.armorToughness());
      if (broke.length) { Sound.break('metal'); this.game.ui.toast(`${broke.join(', ')}이(가) 부서졌습니다!`); }
    }
    n *= protectionFactor(inv.armor, (opt && opt.type) || 'melee');
    if (opt && opt.by && this.game.mobs) this.game.mobs.ownerHurt(this, opt.by);
    if (opt && opt.fire) this.setFire(opt.fire);
    if (opt && opt.effect) this.effects[opt.effect[0]] = Math.max(this.effects[opt.effect[0]] || 0, opt.effect[1]);
    if (this.sleep) this.game.wake();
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
    if (this.game.bw) this.game.bw.gotHurt();
    this.hurtTime = 0.4;
    this.invuln = 0.45;
    this.addExhaustion(0.1);
    Sound.hurt();
    if (this.health <= 0) this.game.onDeath(cause || '사망했습니다');
    return true;
  }

  eat(food) {
    if (food.milk) { this.effects = {}; return; }   // milk clears every effect
    this.hunger = Math.min(20, this.hunger + food.hunger);
    this.saturation = Math.min(this.hunger, this.saturation + food.sat);
    if (food.heal) this.health = Math.min(20, this.health + food.heal);
    if (food.effect && Math.random() < food.chance) this.effects[food.effect] = food.time;
    if (food.effects) for (const [e, t] of food.effects) this.effects[e] = Math.max(this.effects[e] || 0, t);
    if (food.chorus) this.game.chorusTeleport();
  }

  respawn() {
    this.pos.copy(this.spawn);
    this.vel.set(0, 0, 0);
    this.health = 20; this.hunger = 20; this.saturation = 5; this.exhaustion = 0; this.air = 15;
    this.fallPeak = null; this.flying = false; this.effects = {}; this.fire = 0; this.sleep = null; this.portalT = 0; this.portalCool = false;
    this.xpLevel = 0; this.xpProgress = 0; this.xpTotal = 0;
  }

  toJSON() {
    // (saved while riding: where they'd get off, so they don't come back inside the floor under the seat)
    const g = this.game, at = g.riding && g.vehicles ? g.vehicles.dismountSpot(g.riding) : this.pos;
    return {
      x: at.x, y: at.y, z: at.z, yaw: this.yaw, pitch: this.pitch,
      health: this.health, hunger: this.hunger, saturation: this.saturation, exhaustion: this.exhaustion,
      air: this.air, flying: this.flying, spawn: [this.spawn.x, this.spawn.y, this.spawn.z], effects: this.effects,
      xp: [this.xpLevel, Math.round(this.xpProgress * 1000) / 1000, this.xpTotal], eseed: this.enchSeed, bed: this.bed, fire: this.fire > 0 ? this.fire : undefined,
    };
  }

  fromJSON(o) {
    this.pos.set(o.x, o.y, o.z);
    this.yaw = o.yaw || 0; this.pitch = o.pitch || 0;
    this.health = o.health ?? 20; this.hunger = o.hunger ?? 20; this.saturation = o.saturation ?? 5;
    this.exhaustion = o.exhaustion || 0; this.air = o.air ?? 15; this.flying = !!o.flying;
    if (o.spawn) this.spawn.set(o.spawn[0], o.spawn[1], o.spawn[2]);
    this.effects = Object.assign({}, o.effects || {});
    if (Array.isArray(o.xp)) { this.xpLevel = o.xp[0] | 0; this.xpProgress = +o.xp[1] || 0; this.xpTotal = o.xp[2] | 0; }
    if (o.eseed !== undefined) this.enchSeed = o.eseed | 0;
    this.bed = Array.isArray(o.bed) ? o.bed : null;
    this.fire = o.fire || 0;
  }
}
