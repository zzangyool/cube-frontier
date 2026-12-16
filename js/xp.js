'use strict';
// ===== Experience orbs and thrown items (eggs, bottles o' enchanting) =====
// Both live in the world's owner's game (a single player or the LAN host) like dropped items do; friends see
// copies from its snapshots. An orb drifts to the nearest player within 8 blocks and gives them its experience.

let ORB_TEX = null;
function orbTexture() {
  if (ORB_TEX) return ORB_TEX;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d'), img = ctx.createImageData(16, 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 5.6) continue;
    const i = (y * 16 + x) * 4, k = d < 2.2 ? 1 : d < 4 ? 0.8 : 0.55;
    img.data[i] = 200 * k + 40; img.data[i + 1] = 255 * k; img.data[i + 2] = 60 * k; img.data[i + 3] = 255;
    if (d >= 4.6) { img.data[i] = 60; img.data[i + 1] = 90; img.data[i + 2] = 10; }
  }
  ctx.putImageData(img, 0, 0);
  ORB_TEX = new THREE.CanvasTexture(c);
  ORB_TEX.magFilter = THREE.NearestFilter; ORB_TEX.minFilter = THREE.NearestFilter;
  return ORB_TEX;
}
const orbScale = v => 0.18 + Math.min(0.32, Math.log2(v + 1) * 0.045);

class XPOrb {
  constructor(game, x, y, z, value) {
    this.game = game; this.isOrb = true; this.value = value;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3((Math.random() - 0.5) * 2.4, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 2.4);
    this.age = Math.random() * 0.2;
    this.mat = new THREE.SpriteMaterial({ map: orbTexture(), transparent: true, alphaTest: 0.3, depthWrite: false });
    this.mesh = new THREE.Sprite(this.mat);
    const s = orbScale(value);
    this.mesh.scale.set(s, s, 1);
    game.scene.add(this.mesh);
  }

  // the nearest player within 8 blocks who can pick it up
  target() {
    const g = this.game, p = this.pos;
    let best = null, bd = 8;
    const consider = q => { const d = Math.hypot(q.pos.x - p.x, q.pos.y + 0.8 - p.y, q.pos.z - p.z); if (d < bd) { bd = d; best = q; } };
    if (g.state !== 'dead' && g.mode !== 'spectator' && g.player.health > 0) consider(g.player);
    if (g.net && g.net.isHost) for (const rp of g.net.remotes.values()) if (rp.alivePlayer && rp.mode !== 'spectator') consider(rp);
    return best;
  }

  update(dt) {
    if (this.removed) return false;
    const g = this.game, w = g.world, p = this.pos, v = this.vel;
    this.age += dt;
    if (!w.getChunk(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4)) return this.age < 300;
    if (p.y < -40) return false;   // fell into the End's void
    const t = this.target();
    if (t) {
      const dx = t.pos.x - p.x, dy = t.pos.y + 0.8 - p.y, dz = t.pos.z - p.z, d = Math.hypot(dx, dy, dz) || 0.01;
      if (d < 0.9 && this.age > 0.4) {
        if (t === g.player) g.gainXP(this.value); else g.net.send({ t: 'xp', to: t.id, n: this.value });
        return false;
      }
      const k = (1 - d / 8) ** 2 * 40 * dt;
      v.x += dx / d * k; v.y += dy / d * k; v.z += dz / d * k;
    }
    const inWater = isWater(w.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)));
    v.y += (inWater ? 6 : -12) * dt;
    const nx = p.x + v.x * dt;
    if (w.isSolid(Math.floor(nx), Math.floor(p.y), Math.floor(p.z))) v.x *= -0.3; else p.x = nx;
    const nz = p.z + v.z * dt;
    if (w.isSolid(Math.floor(p.x), Math.floor(p.y), Math.floor(nz))) v.z *= -0.3; else p.z = nz;
    const ny = p.y + v.y * dt;
    if (v.y < 0 && w.isSolid(Math.floor(p.x), Math.floor(ny - 0.05), Math.floor(p.z))) { p.y = Math.floor(ny - 0.05) + 1.05; v.y *= -0.4; v.x *= 0.7; v.z *= 0.7; }
    else if (v.y > 0 && w.isSolid(Math.floor(p.x), Math.floor(ny + 0.15), Math.floor(p.z))) v.y = 0;
    else p.y = ny;
    const f = Math.pow(0.5, dt);
    v.x *= f; v.z *= f;
    this.sync();
    return this.age < 300;
  }

  sync() {
    this.mesh.position.set(this.pos.x, this.pos.y + 0.12, this.pos.z);
    const pulse = 0.75 + Math.sin(this.age * 6) * 0.25;
    const br = lightBrightness(this.game.world, this.pos.x, this.pos.y + 0.2, this.pos.z, this.game.sky.daylight);
    const l = Math.max(br, 0.6);
    this.mat.color.setRGB(l * (0.85 + pulse * 0.15), l, l * pulse * 0.5);
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// a friend's copy of the host's orb
class OrbProxy {
  constructor(game, x, y, z, value) {
    this.game = game; this.age = Math.random() * 3;
    this.pos = new THREE.Vector3(x, y, z); this.target = this.pos.clone();
    this.mat = new THREE.SpriteMaterial({ map: orbTexture(), transparent: true, alphaTest: 0.3, depthWrite: false });
    this.mesh = new THREE.Sprite(this.mat);
    const s = orbScale(value || 1);
    this.mesh.scale.set(s, s, 1);
    game.scene.add(this.mesh);
  }
  update(dt) {
    this.age += dt;
    this.pos.lerp(this.target, Math.min(1, dt * 14));
    XPOrb.prototype.sync.call(this);
  }
  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// ======================================================================
// A thrown egg, bottle o' enchanting or X더 진주: flies in an arc and breaks on whatever it hits (a pearl takes its
// thrower there; one that flies into an X드 관문 takes them through it)
class Thrown {
  constructor(game, id, x, y, z, vx, vy, vz, owner) {
    this.game = game; this.iconId = id; this.owner = owner || null;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3(vx, vy, vz);
    this.age = 0;
    this.mat = new THREE.SpriteMaterial({ map: iconTexture(id), transparent: true, alphaTest: 0.5 });
    this.mesh = new THREE.Sprite(this.mat);
    this.mesh.scale.set(0.32, 0.32, 1);
    this.mesh.position.copy(this.pos);
    game.scene.add(this.mesh);
  }

  update(dt) {
    const g = this.game, w = g.world;
    if (this.removed) return false;
    this.age += dt;
    if (this.age > 20 || this.pos.y < -40 || !w.getChunk(Math.floor(this.pos.x) >> 4, Math.floor(this.pos.z) >> 4)) return false;
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.25)), h = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.vel.y -= 12 * h;
      this.vel.multiplyScalar(Math.pow(0.99, h * 20));
      const nx = this.pos.x + this.vel.x * h, ny = this.pos.y + this.vel.y * h, nz = this.pos.z + this.vel.z * h;
      // mobs and players (not the thrower, right after throwing)
      for (const m of g.mobs.mobs) {
        if (!m.alive || m.def.crystal) continue;
        if (mobHit(m, nx, ny, nz, 0.1)) {
          if (m.def.enderman) { m.dodge(); continue; }
          m.hurt(0.001, { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, 2, this.owner || true);
          this.hit(nx, ny, nz);
          return false;
        }
      }
      for (const pl of g.allPlayers()) {
        if ((pl === this.owner || (!this.owner && pl === g.player)) && this.age < 0.4) continue;
        if (!pl.targetable) continue;
        if (Math.abs(nx - pl.pos.x) < 0.38 && Math.abs(nz - pl.pos.z) < 0.38 && ny > pl.pos.y && ny < pl.pos.y + P_H) { this.hit(nx, ny, nz); return false; }
      }
      const b = w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
      if (b > 0 && BLOCKS[b].gateway && this.iconId === I.ENDER_PEARL) { g.pearlGateway(this.owner, nx, ny, nz); return false; }
      if (b > 0 && B_SOLID[b]) { this.hit(this.pos.x, this.pos.y, this.pos.z); return false; }
      this.pos.set(nx, ny, nz);
    }
    this.mesh.position.copy(this.pos);
    const br = lightBrightness(w, this.pos.x, this.pos.y, this.pos.z, g.sky.daylight);
    this.mat.color.setRGB(br, br, br);
    return true;
  }

  hit(x, y, z) {
    const g = this.game;
    if (this.iconId === I.ENDER_PEARL) g.pearlLand(this.owner, x, y, z);
    else if (this.iconId === I.EXP_BOTTLE) {
      g.worldFx('xpsplash', x, y, z);
      g.spawnOrbs(x, y, z, 3 + rnd(0, 4) + rnd(0, 4));
    } else {
      g.worldFx('egg', x, y, z);
      // 1 in 8 eggs hatches a chick (and 1 in 32 of those four of them)
      if (Math.random() < 1 / 8) {
        const n = Math.random() < 1 / 32 ? 4 : 1;
        for (let i = 0; i < n; i++) {
          const m = g.mobs.spawnMob('chicken', x, Math.floor(y + 0.01), z);
          if (m) m.setBaby(true);
        }
      }
    }
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}
