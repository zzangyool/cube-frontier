'use strict';
// ===== The pistol: its model, its bullets and what a shot looks and sounds like =====
// Every click fires one bullet. The magazine holds four (a pistol's stack keeps how many are left in it, as ammo); a click
// with it empty swaps in a new one, filled from the inventory. A bullet flies in a straight line.
// The game that runs the world (a single player's, or the host's) decides what it hits; on every other screen the same
// shot is shown as a copy that hurts nobody.

const GUN_DAMAGE = 7;
const GUN_GAP = 0.3;         // seconds between two shots
const GUN_MAG = 4;           // bullets in a full magazine
const GUN_RELOAD = 1.3;      // seconds to reload
// a reload goes from 0 to 1: the old magazine drops out, the new one clicks in (from then on it's loaded), the slide snaps shut
const GUN_OUT = 0.12, GUN_LOADED = 0.6, GUN_RACK = 0.78;
const GUN_SPREAD = 0.02;     // radians a shot from the hip may stray; none down the sights
const GUN_ZOOM = 0.7;        // the field of view (and how fast the view turns) down the sights
const BULLET_SPEED = 160, BULLET_RANGE = 100;
const BULLET_WATER = 8;      // water wears a bullet out this many times faster

// the enchantment adds 2, 3 and 4 at levels 1 to 3
function bulletDamage(level) { return GUN_DAMAGE + (level > 0 ? level + 1 : 0); }

// ---------- models ----------
let GUN_PARTS = null, GUN_FLASH_GEO = null, GUN_FLASH_MAT = null, BULLET_GEO = null;
const GUN_SIGHT = 0.235;     // the top of the sights above the middle of the model
const GUN_MUZZLE = [0, 0.1, -0.66];

// boxes [w, h, d, x, y, z, colour] as one geometry, shaded per face
function gunBoxes(parts) {
  const shade = [0.72, 0.72, 1, 0.5, 0.88, 0.88], pos = [], col = [], idx = [];
  for (const [w, h, d, x, y, z, c] of parts) {
    const b = new THREE.BoxGeometry(w, h, d), p = b.attributes.position, base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const s = shade[i >> 2];
      pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z);
      col.push(c[0] * s, c[1] * s, c[2] * s);
    }
    for (const i of b.index.array) idx.push(base + i);
    b.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// the pistol about 1 long, its barrel towards -Z and its top towards +Y, in three pieces: the frame with the barrel and
// the grip, the slide that runs along its top, and the magazine inside the grip
function gunParts() {
  if (GUN_PARTS) return GUN_PARTS;
  const steel = [0.5, 0.52, 0.56], dark = [0.2, 0.21, 0.24], black = [0.07, 0.07, 0.08], wood = [0.46, 0.29, 0.16], brass = [0.87, 0.66, 0.24];
  const sy = (GUN_SIGHT + 0.185) / 2, sh = GUN_SIGHT - 0.185;
  GUN_PARTS = {
    frame: gunBoxes([
      [0.08, 0.08, 0.9, 0, 0.1, -0.18, black],
      [0.14, 0.09, 0.78, 0, -0.03, -0.06, dark],
      [0.135, 0.16, 0.24, 0, -0.14, 0.23, wood], [0.135, 0.16, 0.24, 0, -0.29, 0.27, wood],
      [0.05, 0.13, 0.03, 0, -0.13, -0.14, dark], [0.05, 0.03, 0.26, 0, -0.2, -0.02, dark], [0.03, 0.1, 0.03, 0, -0.12, 0, black],
    ]),
    slide: gunBoxes([
      [0.16, 0.17, 0.95, 0, 0.1, -0.1, steel],
      // slots to rack it by, and the diamond set in it
      [0.165, 0.11, 0.02, 0, 0.1, 0.2, dark], [0.165, 0.11, 0.02, 0, 0.1, 0.25, dark], [0.165, 0.11, 0.02, 0, 0.1, 0.3, dark],
      [0.168, 0.06, 0.1, 0, 0.11, -0.12, [0.33, 0.9, 0.86]],
      // sights: a bright bead between two dark posts
      [0.03, sh, 0.04, 0, sy, -0.53, [1, 0.36, 0.12]], [0.035, sh, 0.04, 0.05, sy, 0.34, black], [0.035, sh, 0.04, -0.05, sy, 0.34, black],
    ]),
    mag: gunBoxes([
      [0.1, 0.34, 0.16, 0, -0.2, 0.25, [0.3, 0.31, 0.35]], [0.15, 0.06, 0.26, 0, -0.39, 0.29, dark],
      [0.06, 0.04, 0.13, 0, -0.02, 0.24, brass],
    ]),
  };
  return GUN_PARTS;
}

// the pistol in a hand (the geometry is shared, and one material colours all three pieces)
function makeGunMesh() {
  const parts = gunParts(), mat = new THREE.MeshBasicMaterial({ vertexColors: true }), m = new THREE.Mesh(parts.frame, mat);
  m.add(m.userData.slide = new THREE.Mesh(parts.slide, mat));
  m.add(m.userData.mag = new THREE.Mesh(parts.mag, mat));
  return m;
}

// where the moving pieces are. kick: the recoil, 1 at a shot .. 0; empty: no bullets left; p: how far a reload is (-1: none)
function poseGun(gun, kick, empty, p) {
  const { slide, mag } = gun.userData;
  // the slide: thrown back by a shot, held back while the magazine is empty, let go at the end of a reload
  slide.position.z = (p < 0 ? empty : p < GUN_RACK) ? 0.15 : 0.15 * kick;
  // the magazine: falls out of the grip; a new one comes up into it
  const out = p < GUN_OUT ? 0 : p < 0.32 ? Math.pow((p - GUN_OUT) / (0.32 - GUN_OUT), 2) : 1 - smoothstep(0.38, GUN_LOADED, p);
  mag.position.set(0, -1.1 * out, 0.3 * out);
  mag.visible = p < 0.32 || p > 0.38;
}

// how far the pistol is turned aside for a reload (0..1), and how far the other hand has reached over to it: it pulls the
// old magazine, gets a new one from the belt and pushes it in
function reloadTurn(p) { return p < 0 ? 0 : smoothstep(0, 0.14, p) * (1 - smoothstep(0.86, 1, p)); }
function reloadReach(p) { return reloadTurn(p) * (1 - 0.8 * (smoothstep(0.18, 0.32, p) - smoothstep(0.4, GUN_LOADED, p))); }

// the clicks of a reload that went from p0 to p1 (at a place, or in the player's own hand)
function reloadSounds(p0, p1, x, y, z) { [GUN_OUT, GUN_LOADED, GUN_RACK].forEach((t, i) => { if (p0 < t && p1 >= t) Sound.gunClack(i, x, y, z); }); }

// the flash at the muzzle, as a child of the pistol in the player's own hand; hidden until a shot
function makeMuzzleFlash() {
  if (!GUN_FLASH_GEO) {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ff9a1e'; ctx.fillRect(1, 7, 14, 2); ctx.fillRect(7, 1, 2, 14); ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = '#ffe27a'; ctx.fillRect(3, 7, 10, 2); ctx.fillRect(7, 3, 2, 10); ctx.fillRect(5, 5, 6, 6);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(6, 6, 4, 4);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    GUN_FLASH_GEO = new THREE.PlaneGeometry(0.6, 0.6);
    GUN_FLASH_MAT = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  }
  const m = new THREE.Mesh(GUN_FLASH_GEO, GUN_FLASH_MAT);
  m.position.set(GUN_MUZZLE[0], GUN_MUZZLE[1], GUN_MUZZLE[2]);
  m.visible = false;
  return m;
}

// ---------- bullets ----------
// is the point inside a solid block? (slabs, stairs, doors and the like only where they really are)
function bulletBlocked(w, x, y, z) {
  const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z), b = w.getBlock(bx, by, bz);
  if (b <= 0 || !B_SOLID[b]) return 0;
  const boxes = shapeBoxes(b), lx = x - bx, ly = y - by, lz = z - bz;
  return !boxes || boxes.some(q => lx >= q[0] && ly >= q[1] && lz >= q[2] && lx <= q[3] && ly <= q[4] && lz <= q[5]) ? b : 0;
}

class Bullet {
  // from the shooter's eye (x, y, z) along (dx, dy, dz), a unit vector. dmg: 0 for a copy that is only seen.
  // owner: the LAN friend who fired it (on the host; null: this game's player). aim: 0 from the hip .. 1 down the sights
  constructor(game, x, y, z, dx, dy, dz, dmg, owner, aim) {
    this.game = game; this.dmg = dmg; this.owner = owner || null;
    this.pos = new THREE.Vector3(x, y, z);
    this.dir = new THREE.Vector3(dx, dy, dz);
    this.left = BULLET_RANGE; this.flown = 0;
    if (!BULLET_GEO) BULLET_GEO = new THREE.BoxGeometry(0.035, 0.035, 1.4);
    this.mesh = new THREE.Mesh(BULLET_GEO, new THREE.MeshBasicMaterial({ color: 0xffd86a }));
    this.mesh.lookAt(dx, dy, dz);
    this.mesh.visible = false;
    // it leaves the muzzle, not the eye: the streak starts beside and below the line of fire and closes in on it
    const side = new THREE.Vector3(-dz, 0, dx);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    this.off = side.normalize().multiplyScalar(0.24 * (1 - (aim || 0)));
    this.off.y -= 0.16;
    game.scene.add(this.mesh);
  }

  dispose() { this.game.scene.remove(this.mesh); this.mesh.material.dispose(); }

  update(dt) {
    const g = this.game, w = g.world, p = this.pos, d = this.dir, STEP = 0.2;
    if (!w.getChunk(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4)) return false;
    for (let go = BULLET_SPEED * dt; go > 0; go -= STEP) {
      const s = Math.min(STEP, go), nx = p.x + d.x * s, ny = p.y + d.y * s, nz = p.z + d.z * s;
      if (this.hitBody(nx, ny, nz)) return false;
      const b = bulletBlocked(w, nx, ny, nz);
      if (b) {
        // chips of the block and a few sparks
        g.particles.burst(b, p.x - 0.5, p.y - 0.5, p.z - 0.5, 6, lightBrightness(w, p.x, p.y, p.z, g.sky.daylight), 0.15);
        for (let i = 0; i < 4; i++) g.particles.emit(p.x, p.y, p.z, 1, 0.8, 0.35, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.12 + Math.random() * 0.15, 10);
        Sound.bulletHit(p.x, p.y, p.z);
        return false;
      }
      p.set(nx, ny, nz);
      this.flown += s;
      this.left -= s * (isWater(w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz))) ? BULLET_WATER : 1);
      if (this.left <= 0) return false;
    }
    this.mesh.visible = this.flown > 1.5;
    this.mesh.position.copy(p).addScaledVector(this.off, Math.max(0, 1 - this.flown / 16));
    return true;
  }

  // a player or a mob in the way; true: the bullet stops there
  hitBody(x, y, z) {
    const g = this.game, real = this.dmg > 0, src = { x: x - this.dir.x, z: z - this.dir.z };
    // PvP: like an arrow, it hurts the other players (only those in survival mode)
    if (real && g.net && g.net.isHost) {
      const shooter = this.owner || g.player, name = this.owner ? this.owner.name : g.net.name;
      for (const pl of g.allPlayers()) {
        if (pl === shooter || !pl.targetable) continue;
        if (Math.abs(x - pl.pos.x) < 0.38 && Math.abs(z - pl.pos.z) < 0.38 && y > pl.pos.y - 0.05 && y < pl.pos.y + 1.85) {
          const stopped = pl.shields(src);
          pl.damage(this.dmg, `${name}의 총에 맞았습니다`, src, 3, { type: 'projectile', bullet: 1 });
          if (!stopped) this.blood(x, y, z);
          return true;
        }
      }
    }
    for (const m of g.mobs.mobs) {
      if (!m.alive || !mobHit(m, x, y, z, 0.08)) continue;
      if (m.def.enderman) { if (real) m.dodge(); continue; }   // X더맨 teleport out of its way, as with arrows
      if (real) {
        m.invuln = 0;   // every bullet counts, however quickly they come
        m.hurt(this.dmg, src, 3, this.owner || true);
      }
      if (!m.def.crystal) this.blood(x, y, z);
      return true;
    }
    return false;
  }

  blood(x, y, z) {
    for (let i = 0; i < 6; i++) this.game.particles.emit(x, y, z, 0.6, 0.1, 0.1, (Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3, 0.3 + Math.random() * 0.3, 8);
  }
}

// ---------- shots ----------
// this game's player fires: (p) the eye, (d) the direction, both Vector3; level: of the enchantment
function fireBullet(game, p, d, level, aim) {
  const net = game.net, client = !!(net && net.isClient);
  game.entities.push(new Bullet(game, p.x, p.y, p.z, d.x, d.y, d.z, client ? 0 : bulletDamage(level), null, aim));
  Sound.gunshot();
  const at = [r2(p.x), r2(p.y), r2(p.z)], to = [d.x, d.y, d.z].map(v => Math.round(v * 1e4) / 1e4);
  if (client) net.send({ t: 'shot', p: at, d: to, l: level });
  else if (net) net.fx(['shot', 0, ...at, ...to]);
}

// someone else's shot, seen and heard here: dmg 0 on a friend's screen, the real thing on the host (with its owner)
function othersShot(game, avatar, x, y, z, dx, dy, dz, dmg, owner) {
  const l = Math.hypot(dx, dy, dz);
  if (!(l > 0.5)) return;
  dx /= l; dy /= l; dz /= l;
  const b = new Bullet(game, x, y, z, dx, dy, dz, dmg, owner, 0);
  game.entities.push(b);
  Sound.gunshot(x, y, z);
  if (avatar) avatar.kick = 1;
  const P = game.particles, mx = x + dx * 0.9 + b.off.x, my = y + dy * 0.9 + b.off.y, mz = z + dz * 0.9 + b.off.z;
  for (let i = 0; i < 6; i++) P.emit(mx, my, mz, 1, 0.6 + Math.random() * 0.4, 0.2, dx * 2 + (Math.random() - 0.5), dy * 2 + (Math.random() - 0.5), dz * 2 + (Math.random() - 0.5), 0.07 + Math.random() * 0.06, 0);
  for (let i = 0; i < 3; i++) P.emit(mx, my, mz, 0.6, 0.6, 0.6, dx + (Math.random() - 0.5) * 0.5, 0.4, dz + (Math.random() - 0.5) * 0.5, 0.4 + Math.random() * 0.3, -0.5);
}
