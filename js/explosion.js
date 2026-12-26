'use strict';
// ===== TNT and explosions =====
// Ray-based block destruction with blast resistance (as in the original), exposure-weighted entity
// damage and knockback, chain reactions, smoke and flash effects.

// 16x16x16 grid surface directions (1352 rays)
const EXPLOSION_RAYS = (() => {
  const out = [];
  for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    if (x !== 0 && x !== 15 && y !== 0 && y !== 15 && z !== 0 && z !== 15) continue;
    let dx = x / 15 * 2 - 1, dy = y / 15 * 2 - 1, dz = z / 15 * 2 - 1;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    out.push([dx / l, dy / l, dz / l]);
  }
  return out;
})();

// axis-separated AABB movement against solid blocks; returns {ground, hx, hz}
function aabbMove(world, pos, hw, h, dx, dy, dz) {
  const axisMove = (axis, d) => {
    if (d === 0) return false;
    pos[axis] += d;
    const minX = Math.floor(pos.x - hw), maxX = Math.floor(pos.x + hw - 1e-7);
    const minY = Math.floor(pos.y), maxY = Math.floor(pos.y + h - 1e-7);
    const minZ = Math.floor(pos.z - hw), maxZ = Math.floor(pos.z + hw - 1e-7);
    let hit = false;
    for (let y = minY; y <= maxY; y++) for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
      if (!world.isSolid(x, y, z)) continue;
      hit = true;
      if (axis === 'x') pos.x = d > 0 ? Math.min(pos.x, x - hw - 1e-4) : Math.max(pos.x, x + 1 + hw + 1e-4);
      else if (axis === 'y') pos.y = d > 0 ? Math.min(pos.y, y - h - 1e-4) : Math.max(pos.y, y + 1 + 1e-4);
      else pos.z = d > 0 ? Math.min(pos.z, z - hw - 1e-4) : Math.max(pos.z, z + 1 + hw + 1e-4);
    }
    return hit;
  };
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4));
  let ground = false, hx = false, hz = false, ceil = false;
  for (let s = 0; s < steps; s++) {
    if (axisMove('y', dy / steps)) { if (dy < 0) ground = true; else ceil = true; dy = 0; }
    if (axisMove('x', dx / steps)) { hx = true; dx = 0; }
    if (axisMove('z', dz / steps)) { hz = true; dz = 0; }
  }
  return { ground, ceil, hx, hz };
}

const isTNTBlock = id => id > 0 && !!BLOCKS[id].tnt;

class PrimedTNT {
  // id: the block that was lit (TNT or mega TNT)
  constructor(game, x, y, z, fuse, id) {
    this.game = game;
    this.isTNT = true;
    this.id = isTNTBlock(id) ? id : B.TNT;
    this.pos = new THREE.Vector3(x, y, z);   // bottom centre
    const a = Math.random() * Math.PI * 2;
    this.vel = new THREE.Vector3(Math.sin(a) * 0.4, 4, Math.cos(a) * 0.4);
    this.fuse = fuse;
    this.age = 0;
    this.mesh = makeItemMesh(this.id, game.atlasTex);
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    this.flash = new THREE.Mesh(this.mesh.geometry, this.flashMat);
    this.flash.scale.setScalar(1.01);
    this.mesh.add(this.flash);
    game.scene.add(this.mesh);
    Sound.fuse(x, y, z);
    this.sync();
  }

  sync() {
    // swell slightly during the last moments, flash white every 0.25 s
    let s = 0.98;
    if (this.fuse < 0.5) { const k = 1 - this.fuse / 0.5; s *= 1 + k * k * 0.25; }
    this.mesh.scale.setScalar(s);
    this.mesh.position.set(this.pos.x, this.pos.y + 0.49, this.pos.z);
    const br = lightBrightness(this.game.world, this.pos.x, this.pos.y + 0.5, this.pos.z, this.game.sky.daylight);
    this.mesh.material.color.setRGB(br, br, br);
    this.flashMat.opacity = Math.floor(this.fuse / 0.25) % 2 === 0 ? 0.75 : 0;
  }

  update(dt) {
    const g = this.game, w = g.world;
    this.age += dt;
    this.fuse -= dt;
    if (this.fuse <= 0) {
      explode(g, this.pos.x, this.pos.y + 0.06, this.pos.z, BLOCKS[this.id].tnt, this.id === B.MEGA_TNT ? 'mega_tnt' : 'tnt', { by: this.by });
      return false;
    }
    if (w.getChunk(Math.floor(this.pos.x) >> 4, Math.floor(this.pos.z) >> 4)) {
      const inWater = isWater(w.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.3), Math.floor(this.pos.z)));
      this.vel.y -= (inWater ? 6 : 16) * dt;
      if (inWater) this.vel.y = Math.max(this.vel.y, -2);
      const r = aabbMove(w, this.pos, 0.49, 0.98, this.vel.x * dt, this.vel.y * dt, this.vel.z * dt);
      if (r.ground || r.ceil) this.vel.y = 0;
      if (r.hx) this.vel.x = 0;
      if (r.hz) this.vel.z = 0;
      const f = Math.pow(r.ground ? 0.0002 : 0.67, dt);   // ground friction 0.7/tick, air drag 0.98/tick
      this.vel.x *= f; this.vel.z *= f;
      if (Math.random() < dt * 20) g.particles.emit(this.pos.x, this.pos.y + 1.05, this.pos.z, 0.55, 0.55, 0.55, 0, 0.8, 0, 0.6, -0.5);
    }
    this.sync();
    return true;
  }

  dispose() {
    this.game.scene.remove(this.mesh);
    this.mesh.material.dispose();
    this.flashMat.dispose();
  }
}

// fraction of an entity box visible from the explosion centre (blocks with collision occlude)
function exposure(world, cx, cy, cz, x0, y0, z0, x1, y1, z1) {
  let seen = 0, total = 0;
  for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) for (let k = 0; k <= 2; k++) {
    const px = x0 + (x1 - x0) * i / 2, py = y0 + (y1 - y0) * j / 2, pz = z0 + (z1 - z0) * k / 2;
    total++;
    const dx = cx - px, dy = cy - py, dz = cz - pz;
    const n = Math.ceil(Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.3);
    let clear = true;
    for (let s = 1; s < n; s++) {
      const t = s / n;
      if (world.isSolid(Math.floor(px + dx * t), Math.floor(py + dy * t), Math.floor(pz + dz * t))) { clear = false; break; }
    }
    if (clear) seen++;
  }
  return seen / total;
}

// opts.fire: sets fires around (a ghast's fireball, a bed in the Nether); opts.byPlayer: the player who sent it (a
// fireball hit back at its ghast), credited with the kills; opts.by: in Bed Wars, the name of the player whose blast it is
function explode(game, x, y, z, power, source, opts) {
  opts = opts || {};
  const w = game.world;
  // ---------- blocks ----------
  const hit = new Map();
  for (const [dx, dy, dz] of EXPLOSION_RAYS) {
    let f = power * (0.7 + Math.random() * 0.6);
    let px = x, py = y, pz = z;
    while (f > 0) {
      const bx = Math.floor(px), by = Math.floor(py), bz = Math.floor(pz);
      const b = w.getBlock(bx, by, bz);
      if (b < 0 || by < 0 || by >= CH) break;
      if (b > 0) {
        f -= (BLOCKS[b].blast + 0.3) * 0.3;
        if (f > 0 && BLOCKS[b].hardness >= 0 && (!game.bw || game.bw.blastable(bx, by, bz, b, source))) hit.set(bx + ',' + by + ',' + bz, [bx, by, bz, b]);
      }
      px += dx * 0.3; py += dy * 0.3; pz += dz * 0.3;
      f -= 0.22500001;
    }
  }

  // ---------- entities ----------
  const R = power * 2;
  const diff = game.mobs ? game.mobs.difficulty : 2;
  const impactOf = (ex, ey, ez, box) => {
    const dx = ex - x, dy = ey - y, dz = ez - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d / R > 1) return null;
    const expo = exposure(w, x, y, z, box[0], box[1], box[2], box[3], box[4], box[5]);
    const impact = (1 - d / R) * expo;
    const l = d || 1;
    return { impact, nx: dx / l, ny: dy / l, nz: dz / l, dmg: Math.floor((impact * impact + impact) / 2 * 7 * R + 1) };
  };
  const cause = { tnt: 'TNT에 날아갔습니다', mega_tnt: '메가 TNT에 날아갔습니다', creeper: 'X리퍼에게 폭파당했습니다', ghast: 'X스트의 화염구에 맞았습니다', bed: '침대가 폭발했습니다', crystal: 'X드 수정 폭발에 휘말렸습니다', fireball: '화염구에 날아갔습니다' }[source] || '폭발에 휘말렸습니다';
  // players: this one and LAN friends (their own game applies the push and the damage)
  for (const p of game.allPlayers()) {
    const local = p === game.player;
    if (local ? (game.state === 'dead' || p.health <= 0) : !p.alivePlayer) continue;
    const r = impactOf(p.pos.x, p.pos.y + P_EYE, p.pos.z, [p.pos.x - 0.3, p.pos.y, p.pos.z - 0.3, p.pos.x + 0.3, p.pos.y + P_H, p.pos.z + 0.3]);
    if (!r || r.impact <= 0) continue;
    let dmg = r.dmg;
    if (diff === 0) dmg = 0; else if (diff === 1) dmg = Math.min(dmg / 2 + 1, dmg); else if (diff === 3) dmg *= 1.5;
    let k = r.impact * 16;
    if (game.bw) {
      // Bed Wars: more of a push than a wound, least of all to whoever set it off; none of it hurts the team
      const who = game.bw.nameOf(p), own = who === opts.by, ball = source === 'fireball';
      dmg = own ? Math.min(dmg, ball ? 2 : 4) : game.bw.sameTeam(who, opts.by) ? 0 : Math.min(dmg, ball ? 5 : 9);
      if (ball) k *= 1.35;
      if (!own && dmg > 0) game.bw.noteHit(who, opts.by);
    }
    const push = [r.nx * k, r.ny * k + r.impact * 4, r.nz * k];
    if (local) applyBlast(game, dmg, push, cause, { x, z });
    else p.blast(dmg, push, cause, { x: r2(x), z: r2(z) });
  }
  if (game.mobs) for (const m of game.mobs.mobs) {
    if (!m.alive) continue;
    const hw = m.bw / 2;
    const r = impactOf(m.pos.x, m.pos.y + m.beye, m.pos.z, [m.pos.x - hw, m.pos.y, m.pos.z - hw, m.pos.x + hw, m.pos.y + m.bh, m.pos.z + hw]);
    if (!r || r.impact <= 0) continue;
    m.invuln = 0;
    m.hurt(r.dmg, null, 0, opts.byPlayer || false);
    const k = r.impact * 16;
    m.vel.x += r.nx * k; m.vel.y += r.ny * k + r.impact * 4; m.vel.z += r.nz * k;
    m.onGround = false;
  }
  for (const e of game.entities) {
    if (e.removed) continue;
    const r = impactOf(e.pos.x, e.pos.y + 0.2, e.pos.z, [e.pos.x - 0.2, e.pos.y, e.pos.z - 0.2, e.pos.x + 0.2, e.pos.y + 0.4, e.pos.z + 0.2]);
    if (!r || r.impact <= 0) continue;
    if (e.isTNT) { const k = r.impact * 16; e.vel.x += r.nx * k; e.vel.y += r.ny * k + 2; e.vel.z += r.nz * k; }
    else if (!game.bw) e.removed = true;   // dropped items are destroyed by the blast
  }

  // ---------- apply block changes ----------
  const drops = new Map();
  const removed = [];
  for (const [bx, by, bz, id] of hit.values()) {
    if (isTNTBlock(id)) {
      w.setBlock(bx, by, bz, B.AIR);
      game.entities.push(new PrimedTNT(game, bx + 0.5, by, bz + 0.5, 0.5 + Math.random(), id));
      continue;
    }
    game.removeContainer(bx, by, bz, id);
    w.setBlock(bx, by, bz, B.AIR);
    removed.push([bx, by, bz]);
    if (game.bw) continue;   // (no drops in Bed Wars)
    // TNT drops every block (like the original's modern rules); other blasts drop 1 / power
    if (source === 'tnt' || source === 'mega_tnt' || Math.random() < 1 / power) {
      for (const [did, n] of game.dropsFor(id, true)) {
        if (!drops.has(did)) drops.set(did, { n: 0, at: [] });
        const e = drops.get(did); e.n += n; e.at.push([bx, by, bz]);
      }
    }
  }
  for (const [bx, by, bz] of removed) game.onBlockRemoved(bx, by, bz, game.mode === 'survival');
  // an incendiary blast lights a third of the open cells around that have ground under them
  if (opts.fire) {
    const R2 = Math.ceil(power) + 1;
    for (let dy = -R2; dy <= R2; dy++) for (let dz = -R2; dz <= R2; dz++) for (let dx = -R2; dx <= R2; dx++) {
      if (dx * dx + dy * dy + dz * dz > R2 * R2 || Math.random() >= 1 / 3) continue;
      const bx = Math.floor(x) + dx, by = Math.floor(y) + dy, bz = Math.floor(z) + dz;
      if (w.getBlock(bx, by, bz) !== B.AIR) continue;
      const below = w.getBlock(bx, by - 1, bz);
      if (below > 0 && B_SOLID[below] && B_OPAQUE[below]) w.setBlock(bx, by, bz, below === B.SOUL_SAND || below === B.SOUL_SOIL ? B.SOUL_FIRE : B.FIRE);
    }
  }
  // merge drops into a few stacks so a big crater doesn't flood the world with item entities
  for (const [id, e] of drops) {
    let n = e.n;
    const ms = maxStack(id);
    let pieces = Math.min(e.at.length, Math.max(1, Math.ceil(n / 8)), 6);
    while (n > 0) {
      const c = Math.min(ms, Math.ceil(n / pieces));
      const [bx, by, bz] = e.at[Math.floor(Math.random() * e.at.length)];
      game.spawnItem({ id, count: c }, bx + 0.5, by + 0.5, bz + 0.5, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4);
      n -= c; pieces = Math.max(1, pieces - 1);
    }
  }

  explosionFx(game, x, y, z, power);
  if (game.net && game.net.isHost) game.net.fx(['boom', x, y, z, power]);
}

// knockback + damage from a blast to the player of this game; from: {x, z} of the blast (a shield towards it stops the damage)
function applyBlast(game, dmg, push, cause, from) {
  const p = game.player;
  if (game.mode !== 'spectator' && (!p.flying || game.mode !== 'creative')) {
    p.vel.x += push[0]; p.vel.y += push[1]; p.vel.z += push[2];
    p.onGround = false;
  }
  p.invuln = 0;
  if (dmg > 0) p.damage(dmg, cause, null, 0, { type: 'explosion', from });
}

// sound, smoke, flash and screen shake (also played by LAN friends for the host's explosions)
function explosionFx(game, x, y, z, power) {
  const R = power * 2;
  const d = game.player.pos.distanceTo(new THREE.Vector3(x, y, z));
  game.shake = Math.max(game.shake || 0, Math.max(0, 1 - d / (R * 3)) * 0.6);
  Sound.explode(x, y, z);
  const bp = game.bigParticles;
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.acos(Math.random() * 2 - 1), sp = Math.random() * power * 1.6;
    const c = 0.55 + Math.random() * 0.4;
    bp.emit(x + (Math.random() - 0.5) * 1.5, y + (Math.random() - 0.5) * 1.5, z + (Math.random() - 0.5) * 1.5, c, c, c,
      Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp * 0.7 + 1, Math.sin(b) * Math.sin(a) * sp, 0.6 + Math.random() * 1.2, -0.8);
  }
  for (let i = 0; i < 30; i++) {
    bp.emit(x + (Math.random() - 0.5) * power, y + (Math.random() - 0.5) * power * 0.7, z + (Math.random() - 0.5) * power,
      1, 0.7 + Math.random() * 0.3, 0.3, 0, 0.5, 0, 0.15 + Math.random() * 0.2, 0);
  }
  game.addFlash(x, y, z, power);
}
