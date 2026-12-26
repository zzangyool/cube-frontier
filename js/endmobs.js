'use strict';
// ===== Mobs of the End and strongholds: X더맨, 좀벌레 (silverfish), X더 드래곤, X드 수정 (end crystal) =====
// Loaded after mobs.js: adds to MOB_DEFS / MOB_TYPES and gives Mob their behaviours.

// Bed Wars: a team's dragon leaves its own players alone
const dragonSpares = (g, dragon, pl) => !!g.bw && !!dragon && dragon.team !== undefined && g.bw.teamOf(g.bw.nameOf(pl)) === dragon.team;

const EM_BLACK = [24, 22, 28], EM_GREY = [40, 38, 46], EM_EYE = [204, 0, 250];
const enderSkin = P(EM_BLACK, 0.12, { all: (x, y, w, h, rng) => (rng() < 0.08 ? noisy(EM_GREY, 0.1, rng) : undefined) });
const SF_GREY = [124, 124, 130], SF_DARK = [86, 86, 92];
const sfSkin = P(SF_GREY, 0.1, { all: (x, y, w, h, rng) => (y === 0 || rng() < 0.2 ? noisy(SF_DARK, 0.08, rng) : undefined) });
const DR_BODY = [30, 26, 34], DR_SCALE = [52, 46, 58], DR_PLATE = [96, 90, 104], DR_WING = [20, 18, 24], DR_BONE = [66, 60, 72];
const dragonSkin = P(DR_BODY, 0.12, { all: (x, y, w, h, rng) => ((x + y * 2) % 5 === 0 && rng() < 0.6 ? noisy(DR_SCALE, 0.1, rng) : undefined) });
const dragonBelly = P(DR_BODY, 0.12, { ny: (x, y, w, h, rng) => noisy([44, 40, 50], 0.1, rng), all: (x, y, w, h, rng) => ((x + y * 2) % 5 === 0 && rng() < 0.6 ? noisy(DR_SCALE, 0.1, rng) : undefined) });
const dragonWing = P(DR_WING, 0.15, { all: (x, y, w, h, rng) => ((x % 7 === 0) ? noisy(DR_BONE, 0.1, rng) : undefined) });
const glassEdge = c => P(c, 0.05, { all: (x, y, w, h) => (x === 0 || y === 0 || x === w - 1 || y === h - 1 ? undefined : null) });

// blocks an X더맨 picks up and carries about (like the original's)
const ENDER_HOLDABLE = new Set();
// blocks the dragon can't break as it flies through
const DRAGON_IMMUNE = new Set();

function dragonParts() {
  const out = [
    { n: 'body', s: [12, 10, 30], p: [0, 16, 0], paint: dragonBelly },
    { n: 'plate0', s: [2, 3, 4], p: [0, 22.5, -9], paint: P(DR_PLATE, 0.1) },
    { n: 'plate1', s: [2, 3, 4], p: [0, 22.5, -1], paint: P(DR_PLATE, 0.1) },
    { n: 'plate2', s: [2, 3, 4], p: [0, 22.5, 7], paint: P(DR_PLATE, 0.1) },
    // the neck: four segments, each a joint further on, bending together
    { n: 'neck0', s: [6, 6, 6], p: [0, 18, 15], o: [0, 0, 3], anim: 'dneck', i: 0, paint: dragonSkin },
    { n: 'neck1', parent: 'neck0', s: [6, 6, 6], p: [0, 18, 21], o: [0, 0, 3], anim: 'dneck', i: 1, paint: dragonSkin },
    { n: 'neck2', parent: 'neck1', s: [6, 6, 6], p: [0, 18, 27], o: [0, 0, 3], anim: 'dneck', i: 2, paint: dragonSkin },
    { n: 'neck3', parent: 'neck2', s: [6, 6, 6], p: [0, 18, 33], o: [0, 0, 3], anim: 'dneck', i: 3, paint: dragonSkin },
    { n: 'nplate', parent: 'neck1', s: [1.5, 2, 3], p: [0, 22, 24], paint: P(DR_PLATE, 0.1) },
    {
      n: 'head', parent: 'neck3', s: [10, 8, 10], p: [0, 18, 39], o: [0, 0, 5], paint: P(DR_BODY, 0.1, {
        pz: (x, y) => (y >= 5 ? [18, 16, 20] : undefined),
      }),
    },
    { n: 'snout', parent: 'head', s: [6, 3, 8], p: [0, 19.5, 49], o: [0, 0, 4], paint: P(DR_BODY, 0.1, { py: (x, y) => ((x === 1 || x === 4) && y === 6 ? [10, 8, 12] : undefined) }) },
    { n: 'jaw', parent: 'head', s: [6, 2, 10], p: [0, 16, 47], o: [0, -1, 5], anim: 'djaw', paint: P([36, 30, 40], 0.1) },
    { n: 'hornL', parent: 'head', s: [1.5, 2, 5], p: [-3, 23, 41], r: [0.35, 0, 0], paint: P(DR_PLATE, 0.1) },
    { n: 'hornR', parent: 'head', s: [1.5, 2, 5], p: [3, 23, 41], r: [0.35, 0, 0], paint: P(DR_PLATE, 0.1) },
    { n: 'eyeL', parent: 'head', s: [2.4, 1, 0.3], p: [-3, 20, 49.2], mat: 'glowP', paint: P([255, 255, 255], 0) },
    { n: 'eyeR', parent: 'head', s: [2.4, 1, 0.3], p: [3, 20, 49.2], mat: 'glowP', paint: P([255, 255, 255], 0) },
    // legs, tucked up in flight
    { n: 'legFL', s: [3, 8, 3], p: [-5, 12, 9], o: [0, -4, 0], anim: 'dleg', paint: dragonSkin },
    { n: 'legFR', s: [3, 8, 3], p: [5, 12, 9], o: [0, -4, 0], anim: 'dleg', paint: dragonSkin },
    { n: 'legBL', s: [4, 10, 5], p: [-5, 13, -10], o: [0, -5, 0], anim: 'dleg', paint: dragonSkin },
    { n: 'legBR', s: [4, 10, 5], p: [5, 13, -10], o: [0, -5, 0], anim: 'dleg', paint: dragonSkin },
  ];
  // the wings: a bone with a membrane behind it, and an outer half hinged at its end
  for (const side of [1, -1]) {
    const k = side > 0 ? 'L' : 'R';
    out.push(
      { n: 'wing' + k, s: [28, 2, 2], p: [side * 6, 20, 6], o: [side * 14, 0, 0], anim: 'dwing', side, paint: P(DR_BONE, 0.1) },
      { n: 'memb' + k, parent: 'wing' + k, s: [28, 0.5, 22], p: [side * 6, 20, 6], o: [side * 14, -0.6, -11], paint: dragonWing },
      { n: 'wtip' + k, parent: 'wing' + k, s: [28, 2, 2], p: [side * 34, 20, 6], o: [side * 14, 0, 0], anim: 'dwing2', side, paint: P(DR_BONE, 0.1) },
      { n: 'mtip' + k, parent: 'wtip' + k, s: [28, 0.5, 20], p: [side * 34, 20, 6], o: [side * 14, -0.6, -10], paint: dragonWing },
    );
  }
  // the tail: eight segments getting smaller
  let parent = null;
  for (let i = 0; i < 8; i++) {
    const sz = i < 5 ? 5 : i < 7 ? 4 : 3, z = -15 - i * 6;
    out.push({ n: 'tail' + i, parent, s: [sz, sz, 6], p: [0, 16, z], o: [0, 0, -3], anim: 'dtail', i, paint: dragonSkin });
    if (i % 2 === 0) out.push({ n: 'tplate' + i, parent: 'tail' + i, s: [1.5, 2, 3], p: [0, 16 + sz / 2 + 1, z - 3], paint: P(DR_PLATE, 0.1) });
    parent = 'tail' + i;
  }
  return out;
}

Object.assign(MOB_DEFS, {
  enderman: {
    name: 'X더맨', hostile: true, enderman: true, w: 0.6, h: 2.9, eye: 2.55, hp: 40, speed: 1.0, chase: 4.2, follow: 64, stride: 2.4,
    damage: [0, 4.5, 7, 10.5], cause: 'X더맨에게 살해당했습니다', xp: 5, think: 'thinkEnderman', sync: 'syncEnderman',
    parts: [
      { n: 'legL', s: [2, 30, 2], p: [-2, 30, 0], o: [0, -15, 0], anim: 'legA', paint: enderSkin },
      { n: 'legR', s: [2, 30, 2], p: [2, 30, 0], o: [0, -15, 0], anim: 'legB', paint: enderSkin },
      { n: 'body', s: [8, 12, 4], p: [0, 36, 0], paint: enderSkin },
      { n: 'mouth', s: [7, 3, 7], p: [0, 43, 0], paint: P([8, 6, 10], 0.05) },
      {
        n: 'head', s: [8, 8, 8], p: [0, 42, 0], o: [0, 4, 0], anim: 'head', paint: P(EM_BLACK, 0.1, {
          pz: (x, y) => (y === 4 && x !== 3 && x !== 4 ? (x === 0 || x === 7 ? [120, 30, 150] : EM_EYE) : undefined),
        }),
      },
      { n: 'eyeL', parent: 'head', s: [3, 1, 0.3], p: [-2.5, 46.5, 4.15], mat: 'glowP', paint: P([255, 255, 255], 0) },
      { n: 'eyeR', parent: 'head', s: [3, 1, 0.3], p: [2.5, 46.5, 4.15], mat: 'glowP', paint: P([255, 255, 255], 0) },
      { n: 'armL', s: [2, 30, 2], p: [-5, 41, 0], o: [0, -14, 0], anim: 'armL', paint: enderSkin },
      { n: 'armR', s: [2, 30, 2], p: [5, 41, 0], o: [0, -14, 0], anim: 'armR', paint: enderSkin },
    ],
    drops: (m) => { const d = [], n = rnd(0, 1); if (n) d.push([I.ENDER_PEARL, n]); if (m.carried) d.push([m.carried, 1]); return d; },
  },
  silverfish: {
    name: '좀벌레', hostile: true, w: 0.4, h: 0.3, eye: 0.2, hp: 8, speed: 1.0, chase: 3.2, follow: 16, stride: 6,
    damage: [0, 1, 1, 1.5], cause: '좀벌레에게 살해당했습니다',
    parts: [
      { n: 'seg0', s: [3, 2, 2], p: [0, 1, 4.5], anim: 'sfseg', i: 0, paint: sfSkin },
      { n: 'seg1', s: [4, 3, 2], p: [0, 1.5, 2.5], anim: 'sfseg', i: 1, paint: sfSkin },
      { n: 'seg2', s: [6, 4, 3], p: [0, 2, 0], anim: 'sfseg', i: 2, paint: sfSkin },
      { n: 'fuzz', parent: 'seg2', s: [8, 2, 3], p: [0, 4.6, 0], paint: P([150, 150, 156], 0.12) },
      { n: 'seg3', s: [3, 3, 3], p: [0, 1.5, -3], anim: 'sfseg', i: 3, paint: sfSkin },
      { n: 'seg4', s: [2, 2, 2], p: [0, 1, -5.5], anim: 'sfseg', i: 4, paint: sfSkin },
    ],
    drops: () => [],
  },
  ender_dragon: {
    name: 'X더 드래곤', hostile: true, boss: true, noclip: true, noPush: true, heavy: true, fireImmune: true, noFall: true,
    w: 6, h: 4, eye: 2.4, hp: DRAGON_HP, speed: 12, follow: 160, scale: 2, stride: 1, cause: 'X더 드래곤에게 살해당했습니다',
    think: 'thinkDragon', init: 'initDragon', sync: 'syncDragon',
    parts: dragonParts(),
    drops: () => [],
  },
  end_crystal: {
    name: 'X드 수정', crystal: true, static: true, noPush: true, fireImmune: true, noFall: true, bright: true, w: 2, h: 2, eye: 1, hp: 1, speed: 0,
    sync: 'syncCrystal',
    parts: [
      { n: 'base', s: [12, 3, 12], p: [0, 1.5, 0], paint: P([70, 70, 74], 0.4) },
      { n: 'outer', s: [11, 11, 11], p: [0, 17, 0], anim: 'crys', i: 0, paint: glassEdge([236, 226, 255]) },
      { n: 'inner', parent: 'outer', s: [8, 8, 8], p: [0, 17, 0], anim: 'crys', i: 1, paint: glassEdge([220, 200, 250]) },
      { n: 'core', parent: 'inner', s: [5, 5, 5], p: [0, 17, 0], anim: 'crys', i: 2, paint: P([214, 84, 190], 0.15, { all: (x, y, w, h, rng) => (rng() < 0.3 ? [250, 160, 236] : undefined) }) },
    ],
    drops: () => [],
  },
});
for (const t of ['enderman', 'silverfish', 'ender_dragon', 'end_crystal']) if (!MOB_TYPES.includes(t)) MOB_TYPES.push(t);

// ======================================================================
Object.assign(Mob.prototype, {
  // ---------- X더맨 ----------
  // neutral until a player looks it in the eyes or hits it; then it screams, chases and hits hard, teleporting
  // closer when the target gets away. Water and rain hurt it and make it teleport; it dodges arrows.
  thinkEnderman(dt) {
    const g = this.game, mgr = this.mgr, def = this.def, w = g.world;
    this.wetT = (this.wetT || 0) - dt;
    if (this.wetT <= 0) {
      const wet = this.inWater || (hasWeather(this.pos.x) && g.weather.rain > 0.3 && !w.isDry(Math.floor(this.pos.x), Math.floor(this.pos.z)) && (w.getLight(Math.floor(this.pos.x), Math.floor(this.eyeY), Math.floor(this.pos.z)) >> 4) >= 15);
      if (wet) {
        this.wetT = 0.5;
        this.hurt(1, null, 0, false);
        if (!this.alive) return;
        this.teleportAway();
      }
    }
    // a player looking at its head makes it angry
    this.stareT = (this.stareT || 0) - dt;
    if (this.stareT <= 0) {
      this.stareT = 0.25;
      const pl = this.starer();
      if (pl) {
        if (this.target !== pl) Sound.mob('enderman', 'scream', this.pos.x, this.eyeY, this.pos.z);
        this.target = pl; this.angryT = 30; this.provoked = true;
      }
    }
    let tg = this.target;
    if (tg && (!tg.targetable || tg.pos.distanceTo(this.pos) > def.follow || mgr.difficulty === 0 || !(this.angryT > 0))) tg = this.target = null;
    if (!tg) {
      this.carryBlocks(dt);
      this.wander(dt, def.speed);
      this.idleLookAround(dt);
      return;
    }
    this.lookAt(tg.pos.x, tg.eyeY, tg.pos.z);
    const dx = tg.pos.x - this.pos.x, dy = tg.pos.y - this.pos.y, dz = tg.pos.z - this.pos.z, hd = Math.hypot(dx, dz);
    // far away, or stuck: teleport closer
    this.tpT = (this.tpT || 1) - dt;
    if (this.tpT <= 0 && (hd > 14 || this.stuckT > 1 || (!this.path && hd > 4))) {
      this.tpT = 2 + Math.random() * 3;
      if (Math.random() < 0.6 && this.teleportToward(tg)) return;
    }
    this.repathT -= dt;
    const close = hd < 2 && Math.abs(dy) < 1.5;
    if (close) this.path = null;
    else if (this.repathT <= 0 || !this.path) {
      this.repathT = 0.5 + Math.random() * 0.4;
      this.computePath(Math.floor(tg.pos.x), Math.floor(tg.pos.y + 0.01), Math.floor(tg.pos.z), 500);
    }
    if (this.path) this.followPath(dt, def.chase); else this.steer(dx, dz, def.chase);
    if (this.attackCD <= 0 && hd < 1.7 && dy > -1.5 && dy < def.h) {
      this.attackCD = 1; this.swingT = 0.35;
      tg.damage(def.damage[mgr.difficulty], def.cause, this.pos, 5.5, { by: this });
    }
  },

  // the player (survival) looking it in the eyes from up to 64 blocks, if any
  starer() {
    const g = this.game;
    for (const pl of g.allPlayers()) {
      if (!pl.targetable) continue;
      const ex = pl.pos.x, ey = pl.eyeY, ez = pl.pos.z;
      const vx = this.pos.x - ex, vy = this.eyeY - ey, vz = this.pos.z - ez, d = Math.hypot(vx, vy, vz);
      if (d > 64 || d < 0.5) continue;
      const cp = Math.cos(pl.pitch), lx = -Math.sin(pl.yaw) * cp, ly = Math.sin(pl.pitch), lz = -Math.cos(pl.yaw) * cp;
      if ((lx * vx + ly * vy + lz * vz) / d > 1 - 0.025 / d && lineOfSight(g.world, ex, ey, ez, this.pos.x, this.eyeY, this.pos.z)) return pl;
    }
    return null;
  },

  // hurt by something: angry at whoever did it, and often gone in a flash
  enderHurt(byPlayer, byMob) {
    const att = byPlayer ? (byPlayer === true ? this.game.player : byPlayer) : (byMob && byMob !== this && byMob.alive ? byMob : null);
    if (att && att.targetable) { this.target = att; this.angryT = 30; this.provoked = true; }
    if (!byPlayer || Math.random() < 0.3) this.teleportAway();
  },

  // an arrow or something thrown at it: it teleports out of the way (and takes no harm)
  dodge() {
    if (this.mgr.remote || !this.alive) return;
    this.teleportAway();
  },

  // somewhere random within 32 blocks with room to stand (not in water)
  teleportAway() {
    for (let t = 0; t < 48; t++) {
      if (this.tryTeleport(this.pos.x + (Math.random() - 0.5) * 64, this.pos.y + rnd(-16, 16), this.pos.z + (Math.random() - 0.5) * 64)) return true;
    }
    return false;
  },

  // about 16 blocks nearer to its target (like the original)
  teleportToward(tg) {
    const dx = tg.pos.x - this.pos.x, dy = tg.eyeY - this.eyeY, dz = tg.pos.z - this.pos.z, d = Math.hypot(dx, dy, dz) || 1;
    for (let t = 0; t < 24; t++) {
      const k = Math.min(16, d - 2);
      if (this.tryTeleport(this.pos.x + dx / d * k + (Math.random() - 0.5) * 8, this.pos.y + dy / d * k + rnd(-4, 4), this.pos.z + dz / d * k + (Math.random() - 0.5) * 8)) return true;
    }
    return false;
  },

  tryTeleport(x, y, z) {
    const w = this.game.world, bx = Math.floor(x), bz = Math.floor(z);
    let by = Math.floor(y);
    if (!w.getChunk(bx >> 4, bz >> 4)) return false;
    for (let k = 0; k < 24 && by > 1; k++, by--) {
      const below = w.getBlock(bx, by - 1, bz);
      if (below < 0) return false;
      if (!(below > 0 && B_SOLID[below])) continue;
      if (!PF.clear(w, bx, by, bz, this.H) || B_LIQ[w.getBlock(bx, by, bz)] || B_LIQ[below]) return false;
      if (!this.mgr.fits(this.type, bx + 0.5, by, bz + 0.5)) return false;
      const g = this.game;
      g.worldFx('ender', this.pos.x, this.pos.y + 1.4, this.pos.z);
      this.pos.set(bx + 0.5, by, bz + 0.5); this.vel.set(0, 0, 0);
      this.path = null; this.fallPeak = null; this.stuckT = 0;
      g.worldFx('ender', this.pos.x, this.pos.y + 1.4, this.pos.z);
      return true;
    }
    return false;
  },

  // calm, it now and then picks up a grass block, some dirt, a flower... and later puts it down somewhere else
  carryBlocks(dt) {
    this.carryT = (this.carryT === undefined ? 2 + Math.random() * 4 : this.carryT) - dt;
    if (this.carryT > 0) return;
    this.carryT = 1 + Math.random() * 2;
    const g = this.game, w = g.world, bx = Math.floor(this.pos.x), by = Math.floor(this.pos.y + 0.01), bz = Math.floor(this.pos.z);
    if (!this.carried) {
      if (Math.random() > 0.3) return;
      const x = bx + rnd(-2, 2), y = by + rnd(-1, 2), z = bz + rnd(-2, 2), b = w.getBlock(x, y, z);
      if (!ENDER_HOLDABLE.has(b) || !lineOfSight(w, this.pos.x, this.eyeY, this.pos.z, x + 0.5, y + 1.05, z + 0.5)) return;
      w.setBlock(x, y, z, B.AIR);
      g.onBlockRemoved(x, y, z, false);
      this.setCarried(b);
    } else if (Math.random() < 0.15) {
      const x = bx + rnd(-1, 1), y = by + rnd(0, 2), z = bz + rnd(-1, 1), below = w.getBlock(x, y - 1, z);
      if (w.getBlock(x, y, z) !== B.AIR || !(below > 0 && B_SOLID[below] && B_OPAQUE[below]) || below === B.BEDROCK) return;
      const d = BLOCKS[this.carried];
      if (d.needsSupport && ![B.GRASS, B.DIRT, B.CRIMSON_NYLIUM, B.WARPED_NYLIUM, B.SOUL_SOIL].includes(below)) return;
      if (g.player.intersectsBlock(x, y, z) || this.mgr.intersectsBlock(x, y, z) || (g.net && g.net.playerAt(x, y, z))) return;
      w.setBlock(x, y, z, this.carried);
      this.setCarried(0);
    }
  },

  setCarried(id) { this.carried = id || 0; },

  // the carried block between its hands, its arms reaching forward; an angry one opens its jaw and trembles
  syncEnderman(dt) {
    const id = this.carried || 0;
    if (id !== (this.carryMeshId || 0)) {
      if (this.carryMesh) { this.body.remove(this.carryMesh); this.carryMesh.material.dispose(); if (this.carryMesh.userData.flat) this.carryMesh.geometry.dispose(); this.carryMesh = null; }
      this.carryMeshId = id;
      if (id && ITEMS[id]) {
        const m = makeItemMesh(id, this.game.atlasTex);
        m.scale.setScalar(m.userData.flat ? 0.6 : 0.5);
        m.position.set(0, 1.55, 0.9);
        this.body.add(m);
        this.carryMesh = m;
      }
    }
    if (id && this.alive) for (const k of ['armL', 'armR']) { this.parts[k].rotation.x = -0.85; this.parts[k].rotation.z = k === 'armL' ? 0.1 : -0.1; }
    const angry = this.alive && (this.angryT > 0 || !!this.target);
    this.parts.head.position.y = 42 / 16 + (angry ? 0.16 : 0);
    if (angry) { this.root.position.x += (Math.random() - 0.5) * 0.035; this.root.position.z += (Math.random() - 0.5) * 0.035; }
    if (this.carryMesh) { const b = this.brightness; this.carryMesh.material.color.setRGB(b, b, b); }
    // a few purple specks drift off it
    if (this.alive && Math.random() < dt * 3) this.game.particles.emit(this.pos.x + (Math.random() - 0.5) * 0.8, this.pos.y + Math.random() * 2.9, this.pos.z + (Math.random() - 0.5) * 0.8, 0.6, 0.2, 0.85, (Math.random() - 0.5) * 0.6, -0.3, (Math.random() - 0.5) * 0.6, 0.9, 0);
  },

  // ---------- X드 수정 ----------
  // a hit (of any kind) blows it up; the one healing the dragon hurts the dragon as it goes
  shatterCrystal(byPlayer) {
    if (this.gone) return;
    this.gone = true; this.health = 0; this.deathT = 0;
    const g = this.game, d = this.mgr.mobs.find(m => m.def.boss && m.alive && m.healer === this);
    if (d) d.hurt(10, null, 0, byPlayer || false, null);
    explode(g, this.pos.x, this.pos.y + 0.5, this.pos.z, 6, 'crystal', { byPlayer: byPlayer || false });
  },

  syncCrystal(dt, t) {
    // bobbing up and down
    const ph = (this.pos.x * 0.37 + this.pos.z * 0.71) % 6.28;
    this.parts.outer.position.y = 17 / 16 + Math.sin(t * 2 + ph) * 0.22;
  },

  // ---------- X더 드래곤 ----------
  initDragon(o) {
    this.phase = 'circle'; this.phaseT = 0; this.wp = null; this.wpA = Math.random() * Math.PI * 2; this.circleDir = Math.random() < 0.5 ? 1 : -1;
    const center = inEnd(this.pos.x) && Math.hypot(this.pos.x - END_X, this.pos.z) < 200;
    this.home = center ? { x: END_X + 0.5, y: END_PORTAL_Y, z: 0.5 } : { x: this.pos.x, y: this.pos.y - 25, z: this.pos.z };
    this.healT = 0; this.breathT = 0; this.breakT = 0; this.flapT = 0; this.perchHurt = 0; this.legs = 0; this.shot = false;
  },

  // the dragon's parts as boxes [x0, y0, z0, x1, y1, z1] (for hits): body, neck, head, tail and wings
  hitBoxes() {
    const p = this.pos, yaw = this.bodyYaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const up = -Math.sin(this.lookPitch || 0);
    const box = (cx, cy, cz, hx, hy, hz) => [cx - hx, cy - hy, cz - hz, cx + hx, cy + hy, cz + hz];
    const at = (f, dy, r, hx, hy) => box(p.x + fx * f + rx * r, p.y + 2 + up * f + dy, p.z + fz * f + rz * r, hx, hy, hx);
    return [
      at(0, 0, 0, 1.6, 0.9), at(3.4, 0.25, 0, 0.6, 0.55), at(5.8, 0.3, 0, 0.9, 0.7),
      at(-3, 0, 0, 0.5, 0.5), at(-5.2, 0, 0, 0.45, 0.45), at(-7.2, 0, 0, 0.4, 0.4),
      at(0.5, 0.5, 4, 2.2, 0.35), at(0.5, 0.5, -4, 2.2, 0.35),
    ];
  },

  thinkDragon(dt) {
    const g = this.game, mgr = this.mgr, H = this.home;
    this.phaseT += dt;
    this.target = null;
    // the nearest crystal within 32 blocks heals it
    this.healT -= dt;
    if (this.healT <= 0) {
      this.healT = 0.5;
      this.healer = mgr.nearest(this.pos, m => m.def.crystal && !m.gone, 32);
      if (this.healer && this.health < this.maxHp) this.health = Math.min(this.maxHp, this.health + 1);
    }
    const players = g.allPlayers().filter(pl => pl.targetable && Math.hypot(pl.pos.x - H.x, pl.pos.z - H.z) < 180 && !dragonSpares(g, this, pl));
    const nearestPl = () => { let b = null, bd = Infinity; for (const pl of players) { const d = pl.pos.distanceTo(this.pos); if (d < bd) { bd = d; b = pl; } } return b; };
    let goal = null, speed = 12, turn = 0.9;
    const setPhase = ph => { this.phase = ph; this.phaseT = 0; this.wp = null; this.shot = false; this.perchHurt = 0; this.aiming = false; };
    switch (this.phase) {
      case 'circle': {
        if (!this.wp || this.pos.distanceTo(this.wp) < 7) {
          this.wpA += this.circleDir * (0.5 + Math.random() * 0.35);
          const r = 46 + Math.random() * 26;
          this.wp = new THREE.Vector3(H.x + Math.cos(this.wpA) * r, H.y + 22 + Math.random() * 22, H.z + Math.sin(this.wpA) * r);
          this.legs++;
          if (this.legs > 2 && Math.random() < 0.55) {
            // the fewer crystals left, the more often it lands
            const crystals = mgr.mobs.filter(m => m.def.crystal && !m.gone && m.pos.distanceTo(this.pos) < 150).length;
            const r2 = Math.random();
            if (r2 < 1 / (2.5 + crystals)) { setPhase('land'); this.legs = 0; break; }
            if (players.length && r2 < 0.75) { setPhase(Math.random() < 0.55 ? 'strafe' : 'charge'); this.legs = 0; this.victim = nearestPl(); break; }
            if (Math.random() < 0.15) this.circleDir *= -1;
          }
        }
        goal = this.wp;
        break;
      }
      case 'strafe': {
        // fly at a player from above and spit a fireball at them
        const v = this.victim;
        if (!v || !v.targetable || this.phaseT > 12) { setPhase('circle'); break; }
        goal = new THREE.Vector3(v.pos.x, v.pos.y + 14, v.pos.z);
        const d = this.pos.distanceTo(v.pos);
        this.aiming = d < 60;
        if (!this.shot && d < 48 && this.phaseT > 1.5 && lineOfSight(g.world, this.pos.x, this.pos.y + 2, this.pos.z, v.pos.x, v.eyeY, v.pos.z)) {
          this.shot = true;
          this.spitAt(v);
          setPhase('circle');
        }
        break;
      }
      case 'charge': {
        // dive straight at a player
        const v = this.victim;
        if (!v || !v.targetable || this.phaseT > 7) { setPhase('circle'); break; }
        goal = new THREE.Vector3(v.pos.x, v.pos.y + 1, v.pos.z);
        speed = 19; turn = 1.4;
        if (this.pos.distanceTo(goal) < 3) setPhase('circle');
        break;
      }
      case 'land': {
        // down onto the exit portal's pillar
        const perch = new THREE.Vector3(H.x, H.y + 4, H.z), hd = Math.hypot(this.pos.x - H.x, this.pos.z - H.z);
        goal = hd > 10 ? new THREE.Vector3(H.x, H.y + 18, H.z) : perch;
        speed = hd > 10 ? 12 : 6;
        if (this.pos.distanceTo(perch) < 1.2) { setPhase('perch'); this.vel.set(0, 0, 0); Sound.mob('ender_dragon', 'growl', this.pos.x, this.pos.y + 2, this.pos.z); }
        if (this.phaseT > 25) setPhase('circle');
        break;
      }
      case 'perch': {
        // sits on the portal facing the nearest player, breathing purple clouds at them
        this.pos.lerp(new THREE.Vector3(H.x, H.y + 4, H.z), Math.min(1, dt * 3));
        this.vel.set(0, 0, 0);
        const v = nearestPl();
        if (v) this.bodyYaw += angleDiff(this.bodyYaw, Math.atan2(v.pos.x - this.pos.x, v.pos.z - this.pos.z)) * Math.min(1, dt * 2);
        this.breathT -= dt;
        this.aiming = this.breathT < 0.8;
        if (this.breathT <= 0) { this.breathT = 3.5 + Math.random() * 1.5; if (v) this.breathe(); }
        if (this.phaseT > 14 || this.perchHurt > 50 || !players.length) { setPhase('takeoff'); Sound.mob('ender_dragon', 'growl', this.pos.x, this.pos.y + 2, this.pos.z); }
        break;
      }
      case 'takeoff':
        goal = new THREE.Vector3(H.x + Math.cos(this.wpA) * 30, H.y + 32, H.z + Math.sin(this.wpA) * 30);
        speed = 9;
        if (this.pos.y > H.y + 24) setPhase('circle');
        break;
      default: setPhase('circle');
    }
    // fly towards the goal, turning with momentum
    if (goal && this.phase !== 'perch') {
      const dx = goal.x - this.pos.x, dy = goal.y - this.pos.y, dz = goal.z - this.pos.z, d = Math.hypot(dx, dy, dz) || 1;
      const sp = Math.min(speed, d * 1.5 + 2), k = Math.min(1, dt * turn);
      this.vel.x += (dx / d * sp - this.vel.x) * k; this.vel.y += (dy / d * sp - this.vel.y) * k; this.vel.z += (dz / d * sp - this.vel.z) * k;
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (hs > 0.5) this.bodyYaw += angleDiff(this.bodyYaw, Math.atan2(this.vel.x, this.vel.z)) * Math.min(1, dt * 2.5);
      this.lookPitch = clamp(-Math.atan2(this.vel.y, Math.max(1, hs)), -0.7, 0.7);
    } else this.lookPitch *= Math.max(0, 1 - dt * 3);
    this.lookYaw = this.bodyYaw;
    // breaks what it flies through (not end stone, obsidian, bedrock, iron bars or portals)
    this.breakT -= dt;
    if (this.breakT <= 0) { this.breakT = 0.15; this.smashBlocks(); }
    this.ramPlayers();
    this.flapT -= dt;
    if (this.flapT <= 0 && this.phase !== 'perch') { this.flapT = 1.1; Sound.mob('ender_dragon', 'flap', this.pos.x, this.pos.y + 2, this.pos.z); }
  },

  smashBlocks() {
    const g = this.game, w = g.world;
    let n = 0;
    for (const bx of this.hitBoxes().slice(0, 3)) {
      for (let y = Math.floor(bx[1]); y <= Math.floor(bx[4]); y++) for (let z = Math.floor(bx[2]); z <= Math.floor(bx[5]); z++) for (let x = Math.floor(bx[0]); x <= Math.floor(bx[3]); x++) {
        const b = w.getBlock(x, y, z);
        if (b <= 0 || DRAGON_IMMUNE.has(b) || BLOCKS[b].fluid || n > 24) continue;
        g.removeContainer(x, y, z, b);
        w.setBlock(x, y, z, B.AIR);
        g.onBlockRemoved(x, y, z, false);
        if (n++ < 6) g.particles.burst(b, x, y, z, 8, 1);
      }
    }
  },

  // players it flies into are hit and thrown aside (harder by the head)
  ramPlayers() {
    const boxes = this.hitBoxes();
    for (const pl of this.game.allPlayers()) {
      if (!pl.targetable || (pl.dragonHitT || 0) > performance.now() || dragonSpares(this.game, this, pl)) continue;
      const px = pl.pos.x, py = pl.pos.y + 0.9, pz = pl.pos.z;
      const i = boxes.findIndex(b => px > b[0] - 0.4 && px < b[3] + 0.4 && pz > b[2] - 0.4 && pz < b[5] + 0.4 && py > b[1] - 0.9 && py < b[4] + 0.9);
      if (i < 0) continue;
      pl.dragonHitT = performance.now() + 700;
      const head = i === 1 || i === 2;
      pl.damage(head ? 10 : 5, this.def.cause, this.pos, head ? 6 : 12, { by: this });
    }
  },

  // a fireball from its mouth
  spitAt(v) {
    const g = this.game, b = this.hitBoxes()[2], x = (b[0] + b[3]) / 2, y = (b[1] + b[4]) / 2, z = (b[2] + b[5]) / 2;
    g.entities.push(new DragonFireball(g, x, y, z, v.pos.x - x, v.pos.y + 1 - y, v.pos.z - z, this));
    Sound.mob('ender_dragon', 'shoot', x, y, z);
  },

  // perched: purple clouds on the ground in front of its head
  breathe() {
    const g = this.game, w = g.world, fx = Math.sin(this.bodyYaw), fz = Math.cos(this.bodyYaw);
    for (const k of [4, 7, 10]) {
      const x = this.pos.x + fx * k, z = this.pos.z + fz * k;
      let y = Math.floor(this.pos.y + 1);
      for (let t = 0; t < 10 && y > 1; t++, y--) { const b = w.getBlock(Math.floor(x), y - 1, Math.floor(z)); if (b > 0 && B_SOLID[b]) break; }
      g.entities.push(new BreathCloud(g, x, y, z, 2.2, 6, this));
    }
    Sound.mob('ender_dragon', 'roar', this.pos.x, this.pos.y + 2, this.pos.z);
  },

  // ten seconds of dying: it rises, bursting with light, sheds its experience, and is gone; the fight is won
  dyingBoss(dt) {
    const g = this.game;
    this.pos.y += 1.2 * dt;
    this.vel.set(0, 1.2, 0);
    if (this.xpLeft === undefined) {
      this.xpLeft = this.fight && !g.endFight.state.kills ? 12000 : 500;
      this.xpStep = this.xpLeft / 16; this.xpT = 0;
    }
    this.xpT -= dt;
    if (this.xpT <= 0 && this.xpLeft > 0) {
      this.xpT = 0.5;
      const n = Math.min(this.xpLeft, this.xpStep);
      this.xpLeft -= n;
      g.spawnOrbs(this.pos.x, this.pos.y + 2, this.pos.z, n);
    }
    if (this.deathT < 8) return true;
    if (this.xpLeft > 0) g.spawnOrbs(this.pos.x, this.pos.y + 2, this.pos.z, this.xpLeft);
    explosionFx(g, this.pos.x, this.pos.y + 2, this.pos.z, 4);
    if (g.net && g.net.isHost) g.net.fx(['boom', this.pos.x, this.pos.y + 2, this.pos.z, 4]);
    if (this.fight) g.endFight.dragonKilled();
    return false;
  },

  syncDragon(dt, t) {
    const pt = this.parts, alive = this.alive;
    const perched = alive && Math.hypot(this.vel.x, this.vel.z) < 0.6;
    const fl = 3.2 + Math.max(0, this.vel.y) * 0.25;
    for (const k of ['L', 'R']) {
      const side = k === 'L' ? 1 : -1;
      if (perched) { pt['wing' + k].rotation.z = side * 0.95; pt['wtip' + k].rotation.z = side * -1.9; }
      else { pt['wing' + k].rotation.z = side * (Math.sin(t * fl) * 0.6 + 0.08); pt['wtip' + k].rotation.z = side * (Math.sin(t * fl - 0.7) * 0.55); }
    }
    this.body.rotation.x = (this.lookPitch || 0) * 0.8;
    if (!alive) {
      // dying: beams of light and bursts all over it
      const g = this.game, p = this.pos;
      if (Math.random() < dt * 14) g.bigParticles.emit(p.x + (Math.random() - 0.5) * 6, p.y + 1 + Math.random() * 3, p.z + (Math.random() - 0.5) * 6, 1, 0.85 + Math.random() * 0.15, 1, 0, 1.5, 0, 0.5, 0);
      if (Math.random() < dt * 3) g.addFlash(p.x + (Math.random() - 0.5) * 4, p.y + 2, p.z + (Math.random() - 0.5) * 4, 1.5);
    }
  },
});

// the block sets
(function () {
  for (const id of [B.GRASS, B.DIRT, B.SAND, B.GRAVEL, B.CLAY, B.FLOWER_RED, B.FLOWER_YELLOW, B.MUSHROOM_RED, B.MUSHROOM_BROWN, B.TNT, B.MEGA_TNT,
    B.CRIMSON_NYLIUM, B.WARPED_NYLIUM, B.CRIMSON_FUNGUS, B.WARPED_FUNGUS, B.CRIMSON_ROOTS, B.WARPED_ROOTS]) ENDER_HOLDABLE.add(id);
  for (const id of [B.BEDROCK, B.END_STONE, B.OBSIDIAN, B.IRON_BARS, B.END_PORTAL, B.END_GATEWAY, B.DRAGON_EGG, B.NETHER_PORTAL, B.NETHER_PORTAL + 1]) DRAGON_IMMUNE.add(id);
  for (let k = 0; k < 8; k++) DRAGON_IMMUNE.add(B.END_FRAME + k);
})();
