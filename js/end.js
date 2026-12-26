'use strict';
// ===== The End (X드) and strongholds =====
// The End lives in the same world as the overworld and the Nether, far to the west (block x from END_EDGE down),
// so saving, chunk streaming and LAN play work there unchanged, like the Nether's.
// - Strongholds (유적): stone brick rooms and corridors deep under the overworld, in rings round the world's
//   centre like the original's. One room of each holds an X더 포탈: twelve frames round a lava pool; put an
//   X더의 눈 in every frame and the portal opens. Thrown, an X더의 눈 flies towards the nearest stronghold.
// - The End: a pale island of X드 돌 floating over the void, ten obsidian towers with X드 수정 on top, the exit
//   portal in the middle, and beyond 1000 blocks of void the outer islands with chorus plants.
// - The fight: the X더 드래곤 circles the towers (healed by the crystals), strafes and charges players, spits
//   breath and lands on the exit portal. Killed, it opens the exit portal home, leaves its egg (the first time)
//   and opens an X드 관문 to the outer islands. Four crystals on the exit portal bring it back.

const END_X = -100000;       // the End's origin (its x 0) in world blocks
const END_EDGE = -50000;     // from this world x down, the land is the End
const END_R = 30000;         // how far the End reaches from its origin
const END_LIGHT = 0.5;       // the End has no day or night: its light is a fixed dim glow
const END_FOG = [0.075, 0.06, 0.09];
const END_PORTAL_Y = 62;     // the exit portal's level (the island's surface round it is the block below)
const END_PLATFORM = [100, 48, 0];   // the obsidian platform where travellers from the overworld arrive
const PILLAR_RING = 42, GATEWAY_RING = 96, GATEWAY_Y = 75, GATEWAY_N = 20;
const DRAGON_HP = 200;

function inEnd(x) { return x <= END_EDGE; }
// 'overworld' | 'nether' | 'end'
function dimOf(x) { return inNether(x) ? 'nether' : inEnd(x) ? 'end' : 'overworld'; }
// where a dimension's own x 0 lies in the world (the coordinates players see count from there)
function dimOrigin(x) { return inNether(x) ? NETHER_X : inEnd(x) ? END_X : 0; }
// how far /tp may go in the dimension of x
function dimRange(x) { return inNether(x) ? [NETHER_EDGE + 1000, NETHER_X * 2] : inEnd(x) ? [END_X - END_R, END_X + END_R] : [-WORLD_EDGE, WORLD_EDGE]; }
// rain, snow and thunder only fall in the overworld
function hasWeather(x) { return !inNether(x) && !inEnd(x); }

// the ten obsidian towers round the exit portal: radius 2..5 and height 76..103 (bigger ones taller), shuffled
// round the ring by the seed; the two shortest but one keep their crystals in an iron cage, like the original
function endPillars(seed) {
  const rng = mulberry32(hash3i(seed, 51, 7, 3)), idx = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = idx.length - 1; i > 0; i--) { const j = rng() * (i + 1) | 0; [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.map((i, k) => {
    const a = Math.PI * 2 * k / 10;
    return { x: Math.round(Math.cos(a) * PILLAR_RING), z: Math.round(Math.sin(a) * PILLAR_RING), r: 2 + Math.floor(i / 3), h: 76 + i * 3, cage: i === 1 || i === 2 };
  });
}

function gatewaySpot(i) {
  const a = Math.PI * 2 * i / GATEWAY_N;
  return { x: END_X + Math.round(Math.cos(a) * GATEWAY_RING), y: GATEWAY_Y, z: Math.round(Math.sin(a) * GATEWAY_RING), dx: Math.cos(a), dz: Math.sin(a) };
}

// a chorus plant growing from (x, y, z): stems that rise and branch, flowers at their ends (like the original's)
function growChorus(get, set, x, y, z, rng) {
  set(x, y, z, B.CHORUS_PLANT);
  const branch = (x, y, z, depth) => {
    const h = 1 + (rng() * 4 | 0) + (depth === 0 ? 1 : 0);
    for (let i = 0; i < h; i++) {
      if (get(x, y + 1, z) !== B.AIR) { set(x, y, z, B.CHORUS_FLOWER); return; }
      y++; set(x, y, z, B.CHORUS_PLANT);
    }
    let grew = false;
    if (depth < 4) {
      const n = (rng() * 4 | 0) + (depth === 0 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const [dx, dz] = FACE_DIRS[rng() * 4 | 0], nx = x + dx, nz = z + dz;
        if (get(nx, y, nz) !== B.AIR || get(nx, y - 1, nz) !== B.AIR || get(nx, y + 1, nz) !== B.AIR) continue;
        set(nx, y, nz, B.CHORUS_PLANT);
        branch(nx, y, nz, depth + 1);
        grew = true;
      }
    }
    if (!grew && get(x, y + 1, z) === B.AIR) set(x, y + 1, z, B.CHORUS_FLOWER);
  };
  branch(x, y, z, 0);
}

// ======================================================================
class EndGen {
  constructor(world) {
    const s = world.seed;
    this.seed = s;
    this.nEdge = new SimplexNoise(s + 201); this.nTop = new SimplexNoise(s + 202);
    this.nIsl = new SimplexNoise(s + 203); this.nIsl2 = new SimplexNoise(s + 204);
    this.pillars = endPillars(s);
  }

  // the land in the column (lx, lz) of the End (its own coordinates): { top, bot } or null over the void
  column(lx, lz) {
    const d = Math.hypot(lx, lz);
    if (d < 140) return this.mainColumn(lx, lz, d);
    if (d < 990) return null;
    return this.outerColumn(lx, lz, d);
  }

  // the main island: a ragged disc about 190 blocks across, flat round the exit portal, its underside a deep cone
  mainColumn(lx, lz, d) {
    const a = Math.atan2(lz, lx), c = Math.cos(a), s = Math.sin(a);
    const R = 96 + 13 * this.nEdge.noise2D(c * 1.4, s * 1.4) + 6 * this.nEdge.noise2D(c * 3.3 + 9, s * 3.3 - 4);
    if (d > R) return null;
    const t = d / R, flat = END_PORTAL_Y - 1;
    let top = flat + 2.4 * this.nTop.noise2D(lx / 30, lz / 30) + 1.1 * this.nTop.noise2D(lx / 11 + 40, lz / 11 - 17) - 3.5 * t * t * t;
    top = Math.round(flat + (top - flat) * smoothstep(7, 15, d));
    const depth = 3 + 46 * Math.pow(1 - t, 1.3) * (0.85 + 0.15 * this.nEdge.noise2D(lx / 17, lz / 17)) + (1 - t) * 4;
    return { top, bot: Math.round(top - depth) };
  }

  // the outer islands, from 1000 blocks out: scattered, with thin crusts at their edges
  outerColumn(lx, lz, d) {
    let v = fbm2(this.nIsl, lx / 120, lz / 120, 3) + this.nIsl2.noise2D(lx / 36, lz / 36) * 0.16 - 0.36;
    if (v <= 0) return null;
    v *= smoothstep(990, 1120, d);
    if (v <= 0.005) return null;
    const top = Math.round(56 + Math.min(v, 0.5) * 26 + this.nTop.noise2D(lx / 22, lz / 22) * 2);
    return { top, bot: Math.round(top - 2 - v * 60) };
  }

  biomeName(x, z) {
    const lx = x - END_X, d = Math.hypot(lx, z);
    if (d < 140) return this.column(lx, z) ? 'X드 중앙 섬' : 'X드 공허';
    return this.column(lx, z) ? 'X드 바깥 섬' : 'X드 공허';
  }

  generate(chunk) {
    const b = chunk.blocks, bx = chunk.cx * CS, bz = chunk.cz * CS, lx0 = bx - END_X;
    let maxY = 0;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const c = this.column(lx0 + x, bz + z);
      if (!c) continue;
      const top = clamp(c.top, 2, CH - 2), bot = clamp(c.bot, 1, top);
      for (let y = bot; y <= top; y++) b[bidx(x, y, z)] = B.END_STONE;
      if (top > maxY) maxY = top;
    }
    if (Math.abs(lx0 + 8) < 150 && Math.abs(bz + 8) < 150) {
      maxY = Math.max(maxY, this.buildPillars(chunk, lx0, bz), this.buildExitPortal(chunk, lx0, bz));
    } else if (Math.hypot(lx0 + 8, bz + 8) > 1000 && maxY) maxY = Math.max(maxY, this.plantChorus(chunk, lx0, bz));
    chunk.maxY = maxY;
  }

  // put a block at End coordinates if it's in this chunk
  putter(chunk, lx0, lz0) {
    const b = chunk.blocks;
    return (lx, y, lz, id) => {
      const x = lx - lx0, z = lz - lz0;
      if (x < 0 || x > 15 || z < 0 || z > 15 || y < 1 || y >= CH) return;
      b[bidx(x, y, z)] = id;
    };
  }

  buildPillars(chunk, lx0, lz0) {
    const put = this.putter(chunk, lx0, lz0);
    let top = 0;
    for (const p of this.pillars) {
      if (p.x + p.r + 2 < lx0 || p.x - p.r - 2 > lx0 + 15 || p.z + p.r + 2 < lz0 || p.z - p.r - 2 > lz0 + 15) continue;
      const base = Math.min(END_PORTAL_Y - 12, (this.column(p.x, p.z) || { top: END_PORTAL_Y }).top - 8);
      for (let dz = -p.r; dz <= p.r; dz++) for (let dx = -p.r; dx <= p.r; dx++) {
        if (dx * dx + dz * dz > p.r * p.r + 1) continue;
        for (let y = base; y <= p.h; y++) put(p.x + dx, y, p.z + dz, B.OBSIDIAN);
      }
      put(p.x, p.h + 1, p.z, B.BEDROCK);
      if (p.cage) {
        for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (let y = p.h + 1; y <= p.h + 5; y++) {
          if (y === p.h + 5 || Math.abs(dx) === 2 || Math.abs(dz) === 2) put(p.x + dx, y, p.z + dz, B.IRON_BARS);
        }
      }
      top = Math.max(top, p.h + 5);
    }
    return top;
  }

  // the exit portal: a bowl of bedrock with a pillar in the middle (torches on its sides). The dragon's death
  // fills the bowl with an X더 포탈 and puts its egg on the pillar (as block changes, so it's saved).
  buildExitPortal(chunk, lx0, lz0) {
    if (lx0 > 4 || lx0 + 15 < -4 || lz0 > 4 || lz0 + 15 < -4) return 0;
    const put = this.putter(chunk, lx0, lz0), y0 = END_PORTAL_Y;
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.hypot(dx, dz);
      if (d > 3.5) continue;
      put(dx, y0 - 1, dz, B.BEDROCK);
      put(dx, y0, dz, d > 2.5 ? B.BEDROCK : B.AIR);
      for (let y = y0 + 1; y <= y0 + 4; y++) put(dx, y, dz, B.AIR);
    }
    for (let y = y0; y <= y0 + 3; y++) put(0, y, 0, B.BEDROCK);
    put(1, y0 + 2, 0, B.WALL_TORCH + 3); put(-1, y0 + 2, 0, B.WALL_TORCH + 1);
    put(0, y0 + 2, 1, B.WALL_TORCH + 0); put(0, y0 + 2, -1, B.WALL_TORCH + 2);
    return y0 + 4;
  }

  plantChorus(chunk, lx0, lz0) {
    const b = chunk.blocks, rng = mulberry32(hash3i(this.seed, chunk.cx, 6611, chunk.cz));
    const get = (x, y, z) => (x < 0 || x > 15 || z < 0 || z > 15 || y < 1 || y >= CH - 1 ? -1 : b[bidx(x, y, z)]);
    let top = 0;
    const set = (x, y, z, id) => { if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < CH - 1) { b[bidx(x, y, z)] = id; top = Math.max(top, y); } };
    const n = 1 + (rng() * 3 | 0);
    for (let t = 0; t < n; t++) {
      const x = 4 + (rng() * 8 | 0), z = 4 + (rng() * 8 | 0);
      const c = this.column(lx0 + x, lz0 + z);
      if (!c || c.top >= CH - 30 || get(x, c.top, z) !== B.END_STONE) continue;
      growChorus(get, set, x, c.top + 1, z, rng);
    }
    return top;
  }
}

// ======================================================================
// Strongholds: deep under the overworld, in rings round the world's centre (3 at 1400–2700 blocks out,
// then 6, 10 and 15 further out). Each is a tree of rooms joined by corridors, planned from the seed alone so every
// chunk builds its own part; one room is the X더 포탈 room.
const SH_RINGS = [[3, 1408, 2688], [6, 4480, 5760], [10, 7552, 8832], [15, 10624, 11904]];
const SH_RADIUS = 90;
const SH_ROOM = { start: 11, cross: 11, library: 15, store: 7, prison: 11, fountain: 11 };
const SH_H = { start: 9, cross: 7, library: 9, store: 5, prison: 6, fountain: 7, corridor: 5, portal: 8 };

class StrongholdGen {
  constructor(world) {
    this.seed = world.seed;
    this.list = [];
    const rng = mulberry32(hash3i(this.seed, 7777, 1, 3));
    for (const [n, r0, r1] of SH_RINGS) {
      const a0 = rng() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i + (rng() - 0.5) * 0.5) * Math.PI * 2 / n, d = r0 + rng() * (r1 - r0);
        this.list.push({ i: this.list.length, x: Math.round(Math.cos(a) * d), z: Math.round(Math.sin(a) * d), y: 18 + Math.floor(rng() * 10), plan: null });
      }
    }
  }

  plan(s) { if (!s.plan) s.plan = this.makePlan(s); return s.plan; }

  near(x0, z0, x1, z1) { return this.list.filter(s => s.x + SH_RADIUS >= x0 && s.x - SH_RADIUS <= x1 && s.z + SH_RADIUS >= z0 && s.z - SH_RADIUS <= z1); }

  // the nearest stronghold's X더 포탈 room: { x, y, z, dist, entry } (entry: a spot to stand inside its door)
  locate(x, z) {
    let best = null, bd = Infinity, plan = null;
    for (const s of this.list) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd + SH_RADIUS) {
        const p = this.plan(s), c = p.portalAt || { x: s.x, y: s.y + 1, z: s.z }, dd = Math.hypot(c.x - x, c.z - z);
        if (dd < bd) { bd = dd; best = c; plan = p; }
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z, dist: Math.round(bd), entry: plan.portalEntry || { x: best.x, y: best.y, z: best.z } } : null;
  }

  // the stronghold room or corridor containing (x, y, z), if any (its chests hold stronghold loot)
  pieceAt(x, y, z) {
    for (const s of this.near(x, z, x, z)) {
      const p = this.plan(s);
      if (y < p.y || y > p.y + 9) continue;
      for (const q of p.pieces) if (x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1) return q;
    }
    return null;
  }

  makePlan(s) {
    let plan = null;
    for (let attempt = 0; attempt < 16; attempt++) {
      plan = this.tryPlan(s, mulberry32(hash3i(this.seed, s.i * 31 + attempt, 4243, 17)));
      if (plan.portal) break;
    }
    return plan;
  }

  tryPlan(s, rng) {
    const P = { pieces: [], portal: null, portalAt: null, y: s.y };
    const add = p => { P.pieces.push(p); return p; };
    const hits = (x0, z0, x1, z1, skip) => P.pieces.some(p => p !== skip && x0 <= p.x1 && x1 >= p.x0 && z0 <= p.z1 && z1 >= p.z0);
    const room = (kind, x, z) => { const h = (SH_ROOM[kind] - 1) / 2; return { kind, x, z, h, x0: x - h, x1: x + h, z0: z - h, z1: z + h, links: [] }; };
    const root = add(room('start', s.x, s.z));
    const queue = [[root, 0]];
    const leaves = ['library', 'store', 'prison', 'fountain', 'store'];
    while (queue.length) {
      const [n, depth] = queue.shift();
      // (a Fisher-Yates shuffle: Array.sort with a random comparator differs between browsers, and every player's
      // game must build the same stronghold)
      const dirs = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) { const j = rng() * (i + 1) | 0; [dirs[i], dirs[j]] = [dirs[j], dirs[i]]; }
      for (const dir of dirs) {
        if (n.links.includes(dir) || (depth > 0 && rng() < 0.3)) continue;
        let kind;
        if (!P.portal && depth >= 1 && rng() < 0.55) kind = 'portal';
        else if (depth < 3 && rng() < 0.5) kind = 'cross';
        else kind = leaves[rng() * leaves.length | 0];
        const L = 5 + (rng() * 9 | 0), [dx, dz] = FACE_DIRS[dir];
        const hn = n.h;
        const sx = n.x + dx * (hn + 1), sz = n.z + dz * (hn + 1), ex = n.x + dx * (hn + L), ez = n.z + dz * (hn + L);
        const c = dx ? { x0: Math.min(sx, ex), x1: Math.max(sx, ex), z0: sz - 2, z1: sz + 2 } : { x0: sx - 2, x1: sx + 2, z0: Math.min(sz, ez), z1: Math.max(sz, ez) };
        let m;
        if (kind === 'portal') {
          // 11 wide, 15 long, its way in in the middle of the near wall
          const ox = n.x + dx * (hn + L + 1), oz = n.z + dz * (hn + L + 1), [sdx, sdz] = FACE_DIRS[(dir + 1) & 3];
          const xs = [ox + sdx * 5, ox - sdx * 5, ox + dx * 14 + sdx * 5, ox + dx * 14 - sdx * 5], zs = [oz + sdz * 5, oz - sdz * 5, oz + dz * 14 + sdz * 5, oz + dz * 14 - sdz * 5];
          m = { kind, ox, oz, dir, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), links: [(dir + 2) & 3], h: 0 };
        } else m = room(kind, n.x + dx * (hn + L + 1 + (SH_ROOM[kind] - 1) / 2), n.z + dz * (hn + L + 1 + (SH_ROOM[kind] - 1) / 2));
        if (Math.max(Math.abs(m.x0 - s.x), Math.abs(m.x1 - s.x), Math.abs(m.z0 - s.z), Math.abs(m.z1 - s.z)) > SH_RADIUS - 2) continue;
        if (hits(c.x0, c.z0, c.x1, c.z1, n) || hits(m.x0 - 1, m.z0 - 1, m.x1 + 1, m.z1 + 1, null)) continue;
        add(Object.assign(c, { kind: 'corridor', axis: dx ? 'x' : 'z' }));
        n.links.push(dir);
        if (kind !== 'portal') m.links.push((dir + 2) & 3);
        add(m);
        if (kind === 'portal') {
          P.portal = m;
          const [fx, fz] = FACE_DIRS[dir];
          P.portalAt = { x: m.ox + fx * 10, y: s.y + 3, z: m.oz + fz * 10 };
          P.portalEntry = { x: m.ox + fx * 2, y: s.y + 1, z: m.oz + fz * 2 };   // the floor just inside its door
        }
        if (kind === 'cross') queue.push([m, depth + 1]);
      }
    }
    return P;
  }

  build(chunk) {
    const X0 = chunk.cx * CS, Z0 = chunk.cz * CS;
    for (const s of this.near(X0 - 1, Z0 - 1, X0 + 16, Z0 + 16)) {
      const plan = this.plan(s);
      for (const p of plan.pieces) {
        if (p.x1 < X0 || p.x0 > X0 + 15 || p.z1 < Z0 || p.z0 > Z0 + 15) continue;
        this.buildPiece(chunk, plan, p);
      }
    }
  }

  buildPiece(chunk, plan, p) {
    const b = chunk.blocks, X0 = chunk.cx * CS, Z0 = chunk.cz * CS, y0 = plan.y, seed = this.seed;
    const inC = (x, z) => x >= X0 && x < X0 + 16 && z >= Z0 && z < Z0 + 16;
    const put = (x, y, z, id) => {
      if (!inC(x, z) || y < 1 || y >= CH - 1) return;
      const k = bidx(x - X0, y, z - Z0);
      b[k] = id;
      if (id && BLOCKS[id].tick) chunk.ticks.add(k);
    };
    const hr = (x, y, z, salt) => (hash3i(seed, x * 3 + salt, y, z) % 1000) / 1000;
    const brick = (x, y, z) => { const h = hr(x, y, z, 1); return h < 0.17 ? B.MOSSY_STONE_BRICKS : h < 0.3 ? B.CRACKED_STONE_BRICKS : B.STONE_BRICKS; };
    // a torch on the wall at (x, y, z), its wall in direction f
    const torch = (x, y, z, f) => put(x, y, z, B.WALL_TORCH + f);
    if (p.kind === 'corridor') {
      const along = p.axis === 'x', a0 = along ? p.x0 : p.z0, a1 = along ? p.x1 : p.z1, c = along ? (p.z0 + p.z1) / 2 : (p.x0 + p.x1) / 2;
      for (let a = a0; a <= a1; a++) for (let w = -2; w <= 2; w++) for (let y = y0; y <= y0 + 4; y++) {
        const x = along ? a : c + w, z = along ? c + w : a;
        if (!inC(x, z)) continue;
        const wall = Math.abs(w) === 2 || y === y0 || y === y0 + 4;
        let id = wall ? brick(x, y, z) : B.AIR;
        if (!wall && y === y0 + 3 && Math.abs(w) === 1 && hr(x, y, z, 7) < 0.06) id = B.COBWEB;
        put(x, y, z, id);
      }
      // a torch now and then on the side walls
      for (let a = a0 + 2; a <= a1 - 1; a += 6) {
        const side = hr(a, y0, c, 3) < 0.5 ? -1 : 1;
        if (hr(a, y0, c, 5) < 0.55) {
          const x = along ? a : c + side, z = along ? c + side : a;
          torch(x, y0 + 2, z, along ? (side > 0 ? 2 : 0) : (side > 0 ? 1 : 3));
        }
      }
      return;
    }
    if (p.kind === 'portal') { this.buildPortalRoom(put, brick, hr, p, y0); return; }
    // rooms: a box of stone bricks with a 3 x 3 opening in the middle of each side that leads somewhere
    const H = SH_H[p.kind], h = p.h, cx = p.x, cz = p.z;
    const sideOf = (dx, dz) => (dz === -h ? 0 : dx === h ? 1 : dz === h ? 2 : dx === -h ? 3 : -1);
    for (let dz = -h; dz <= h; dz++) for (let dx = -h; dx <= h; dx++) {
      const x = cx + dx, z = cz + dz;
      if (!inC(x, z)) continue;
      const s = sideOf(dx, dz), along = s === 0 || s === 2 ? dx : dz;
      for (let y = y0; y < y0 + H; y++) {
        const shell = s >= 0 || y === y0 || y === y0 + H - 1;
        const door = s >= 0 && p.links.includes(s) && Math.abs(along) <= 1 && y >= y0 + 1 && y <= y0 + 3;
        put(x, y, z, shell && !door ? brick(x, y, z) : B.AIR);
      }
    }
    const P = (dx, y, dz, id) => put(cx + dx, y, cz + dz, id);
    // a torch on each wall, beside the middle (where a doorway may be)
    const wallTorches = y => { for (let k = 0; k < 4; k++) { const [fx, fz] = FACE_DIRS[k], [sx, sz] = FACE_DIRS[(k + 1) & 3]; P(fx * (h - 1) + sx * 3, y, fz * (h - 1) + sz * 3, B.WALL_TORCH + k); } };
    if (p.kind === 'start' || p.kind === 'cross') {
      // a pillar in the middle with a torch on each side
      for (let y = y0 + 1; y < y0 + H - 1; y++) P(0, y, 0, B.STONE_BRICKS);
      P(1, y0 + 3, 0, B.WALL_TORCH + 3); P(-1, y0 + 3, 0, B.WALL_TORCH + 1); P(0, y0 + 3, 1, B.WALL_TORCH + 0); P(0, y0 + 3, -1, B.WALL_TORCH + 2);
    } else if (p.kind === 'library') {
      // shelves along the walls and two rows across the room, cobwebs under the ceiling, a chest in a corner
      for (let dz = -h + 1; dz <= h - 1; dz++) for (let dx = -h + 1; dx <= h - 1; dx++) {
        const wallRow = Math.abs(dx) === h - 1 || Math.abs(dz) === h - 1;
        const nearDoor = [0, 1, 2, 3].some(s => p.links.includes(s) && (s === 0 || s === 2 ? Math.abs(dx) <= 1 && dz === (s === 0 ? -h + 1 : h - 1) : Math.abs(dz) <= 1 && dx === (s === 3 ? -h + 1 : h - 1)));
        const midRow = (dz === -3 || dz === 3) && Math.abs(dx) <= h - 3 && Math.abs(dx) >= 2;
        if ((wallRow && !nearDoor) || midRow) for (let y = y0 + 1; y <= y0 + (midRow ? 3 : 4); y++) P(dx, y, dz, B.BOOKSHELF);
        if (hr(cx + dx, y0, cz + dz, 9) < 0.05) P(dx, y0 + H - 2, dz, B.COBWEB);
      }
      for (const [dx, dz] of [[h - 2, h - 2], [-h + 2, -h + 2]]) if (hr(cx + dx, y0, cz + dz, 11) < 0.8) P(dx, y0 + 1, dz, B.CHEST + (dx > 0 ? 3 : 1));
      P(0, y0 + 6, h - 1, B.WALL_TORCH + 2); P(0, y0 + 6, -h + 1, B.WALL_TORCH + 0);
    } else if (p.kind === 'store') {
      // a chest against the wall across from the way in
      const back = p.links[0] !== undefined ? p.links[0] : 0, far = (back + 2) & 3, [fx, fz] = FACE_DIRS[far];
      P(fx * (h - 1), y0 + 1, fz * (h - 1), B.CHEST + back);
      const [sx, sz] = FACE_DIRS[(far + 1) & 3];
      P(fx * (h - 1) + sx * 2, y0 + 2, fz * (h - 1) + sz * 2, B.WALL_TORCH + far);
    } else if (p.kind === 'prison') {
      // four cells behind iron bars round a cross-shaped hall
      for (let dz = -h + 1; dz <= h - 1; dz++) for (let dx = -h + 1; dx <= h - 1; dx++) {
        const ax = Math.abs(dx), az = Math.abs(dz);
        if (ax < 2 || az < 2) continue;
        if (ax === 2 || az === 2) for (let y = y0 + 1; y <= y0 + 3; y++) P(dx, y, dz, B.IRON_BARS);
        else if (hr(cx + dx, y0, cz + dz, 13) < 0.08) P(dx, y0 + 1, dz, B.COBWEB);
      }
      wallTorches(y0 + 3);
    } else if (p.kind === 'fountain') {
      // a basin of water round a pillar
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const m = Math.max(Math.abs(dx), Math.abs(dz));
        P(dx, y0 + 1, dz, m === 2 ? B.STONE_BRICKS : m === 0 ? B.STONE_BRICKS : B.WATER);
      }
      for (let y = y0 + 2; y < y0 + H - 1; y++) P(0, y, 0, B.STONE_BRICKS);
      wallTorches(y0 + 3);
    }
  }

  // the X더 포탈 room: stairs up to a platform over a lava pool, the twelve frames round the pool (each with a 1 in 10
  // chance of an eye already in it), a silverfish spawner, iron-barred windows and torches
  buildPortalRoom(put, brick, hr, p, y0) {
    const f = FACE_DIRS[p.dir], sd = FACE_DIRS[(p.dir + 1) & 3];
    const at = (a, w, y, id) => put(p.ox + f[0] * a + sd[0] * w, y, p.oz + f[1] * a + sd[1] * w, id);
    const pos = (a, w) => [p.ox + f[0] * a + sd[0] * w, p.oz + f[1] * a + sd[1] * w];
    const H = SH_H.portal;
    for (let a = 0; a <= 14; a++) for (let w = -5; w <= 5; w++) for (let y = y0; y < y0 + H; y++) {
      const wall = a === 0 || a === 14 || Math.abs(w) === 5 || y === y0 || y === y0 + H - 1;
      const door = a === 0 && Math.abs(w) <= 1 && y >= y0 + 1 && y <= y0 + 3;
      const [x, z] = pos(a, w);
      at(a, w, y, wall && !door ? brick(x, y, z) : B.AIR);
    }
    // the platform, the lava under the portal, and the stairs up
    for (let a = 6; a <= 13; a++) for (let w = -3; w <= 3; w++) for (let y = y0 + 1; y <= y0 + 2; y++) {
      const lava = a >= 9 && a <= 11 && Math.abs(w) <= 1;
      const [x, z] = pos(a, w);
      at(a, w, y, lava ? B.LAVA : brick(x, y, z));
    }
    for (let w = -1; w <= 1; w++) {
      at(4, w, y0 + 1, B.STONE_BRICK_STAIRS + p.dir);
      at(5, w, y0 + 1, B.STONE_BRICKS); at(5, w, y0 + 2, B.STONE_BRICK_STAIRS + p.dir);
    }
    // the frames, facing the pool
    const frame = (a, w, facing) => { const [x, z] = pos(a, w); at(a, w, y0 + 3, B.END_FRAME + facing + (hr(x, y0, z, 17) < 0.1 ? 4 : 0)); };
    for (let k = -1; k <= 1; k++) {
      frame(8, k, p.dir); frame(12, k, (p.dir + 2) & 3);
      frame(9 + k + 1, -2, (p.dir + 1) & 3); frame(9 + k + 1, 2, (p.dir + 3) & 3);
    }
    at(6, 3, y0 + 3, B.SILVERFISH_SPAWNER);
    for (const a of [3, 7, 11]) for (const w of [-5, 5]) for (let y = y0 + 3; y <= y0 + 4; y++) at(a, w, y, B.IRON_BARS);
    for (const a of [2, 9, 13]) {
      at(a, 4, y0 + 4, B.WALL_TORCH + ((p.dir + 1) & 3));
      at(a, -4, y0 + 4, B.WALL_TORCH + ((p.dir + 3) & 3));
    }
  }
}

// ======================================================================
// X더 포탈 frames: an eye goes in; when all twelve round a 3 x 3 hole hold eyes (and face it), the portal opens.
// Works for the stronghold's portal and for one a player builds.
function endPortalRingAt(world, cx, y, cz) {
  for (let t = 0; t < 4; t++) {
    const [dx, dz] = FACE_DIRS[t], [px, pz] = FACE_DIRS[(t + 1) & 3];
    for (let k = -1; k <= 1; k++) {
      const b = world.getBlock(cx + dx * 2 + px * k, y, cz + dz * 2 + pz * k), d = BLOCKS[b];
      if (!(b > 0 && d.frame && d.frame.eye && d.frame.facing === ((t + 2) & 3))) return false;
    }
  }
  return true;
}

// a frame at (x, y, z) just got its eye: is its portal complete? Then fill the hole and return true.
function tryOpenEndPortal(game, x, y, z) {
  const w = game.world, d = BLOCKS[w.getBlock(x, y, z)];
  if (!d || !d.frame) return false;
  const [fx, fz] = FACE_DIRS[d.frame.facing], [sx, sz] = FACE_DIRS[(d.frame.facing + 1) & 3];
  for (let k = -1; k <= 1; k++) {
    const cx = x + fx * 2 + sx * k, cz = z + fz * 2 + sz * k;
    if (!endPortalRingAt(w, cx, y, cz)) continue;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (w.getBlock(cx + dx, y, cz + dz) !== B.BEDROCK) w.setBlock(cx + dx, y, cz + dz, B.END_PORTAL);
    Sound.endPortalOpen();
    if (game.net && game.net.isHost) game.net.fx(['endportal', cx, y, cz]);
    return true;
  }
  return false;
}

// ======================================================================
// The dragon fight, the exit portal and the gateways. The world's owner (a single player, or the LAN host) runs it;
// its state is saved with the world. Everyone draws the crystals' healing beams and the boss bar.
class EndFight {
  constructor(game) {
    this.game = game;
    this.state = EndFight.fresh();
    this.ritual = null;
    this.beams = [];
  }

  static fresh() { return { dragon: 'alive', kills: 0, hp: DRAGON_HP, gateways: [], exits: {} }; }

  load(o) {
    this.state = Object.assign(EndFight.fresh(), o && typeof o === 'object' ? o : {});
    if (!Array.isArray(this.state.gateways)) this.state.gateways = [];
    if (!this.state.exits || typeof this.state.exits !== 'object') this.state.exits = {};
    this.ritual = null;
  }

  toJSON() {
    const d = this.dragon();
    if (d && d.alive && d.fight) this.state.hp = Math.max(1, Math.round(d.health));
    return this.state;
  }

  clear() {
    for (const b of this.beams) { this.game.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    this.beams = [];
    this.ritual = null;
  }

  // the fight's dragon (alive or dying), if it's here
  dragon() {
    const g = this.game;
    if (!g.mobs) return null;
    for (const m of g.mobs.mobs) if (m.def.boss && inEnd(m.pos.x)) return m;
    return null;
  }

  // ----- the world's owner, every frame -----
  tick(dt) {
    const g = this.game, st = this.state;
    if (!g.world || (g.net && g.net.isClient)) return;
    const near = g.allPlayers().some(pl => inEnd(pl.pos.x) && Math.hypot(pl.pos.x - END_X, pl.pos.z) < 260);
    const d = this.dragon();
    if (st.dragon === 'alive' && !this.ritual && !d && near && g.world.getChunk(END_X >> 4, 0)) {
      const m = g.mobs.add('ender_dragon', END_X + 0.5, 100, 0.5, { hp: clamp(st.hp || DRAGON_HP, 1, DRAGON_HP) });
      m.fight = true;
      m.home = { x: END_X + 0.5, y: END_PORTAL_Y, z: 0.5 };
      Sound.mob('ender_dragon', 'growl', m.pos.x, m.pos.y, m.pos.z);
    }
    if (d && d.alive && d.fight) st.hp = d.health;
    if (this.ritual) this.tickRitual(dt);
  }

  // the dragon's death animation is over
  dragonKilled() {
    const g = this.game, st = this.state, w = g.world, y0 = END_PORTAL_Y;
    const first = !st.kills;
    st.dragon = 'dead'; st.kills++; st.hp = DRAGON_HP;
    g.ensureChunks(END_X, 0, 1);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if ((dx || dz) && Math.hypot(dx, dz) <= 2.5) w.setBlock(END_X + dx, y0, dz, B.END_PORTAL);
    }
    if (first) w.setBlock(END_X, y0 + 4, 0, B.DRAGON_EGG);
    this.openGateway();
    Sound.endPortalOpen();
    if (g.net && g.net.isHost) { g.net.fx(['endportal', END_X, y0, 0]); g.net.system('X더 드래곤을 물리쳤습니다! 가운데의 X더 포탈로 집에 돌아갈 수 있습니다.'); }
    else g.ui.chatLine('X더 드래곤을 물리쳤습니다! 가운데의 X더 포탈로 집에 돌아갈 수 있습니다.', 'sys');
  }

  // a new gateway on the ring round the island (up to twenty, in an order the seed decides)
  openGateway() {
    const g = this.game, st = this.state;
    const order = [...Array(GATEWAY_N).keys()], rng = mulberry32(hash3i(g.world.seed, 99, 3, 1));
    for (let i = order.length - 1; i > 0; i--) { const j = rng() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    const i = order.find(k => !st.gateways.includes(k));
    if (i === undefined) return;
    st.gateways.push(i);
    const s = gatewaySpot(i);
    g.ensureChunks(s.x, s.z, 0);
    buildGateway(g.world, s.x, s.y, s.z);
  }

  // where stepping into the gateway at (x, y, z) leads: from the ring out to the far islands (making the way back
  // there the first time), or from there back to the ring
  gatewayDest(x, y, z) {
    const g = this.game, st = this.state;
    for (const i of st.gateways) {
      const s = gatewaySpot(i);
      if (Math.abs(s.x - x) <= 2 && Math.abs(s.z - z) <= 2 && Math.abs(s.y - y) <= 3) {
        if (!st.exits[i]) st.exits[i] = this.makeExit(s);
        const e = st.exits[i];
        return this.landNear(e[0], e[1], e[2], true);
      }
    }
    for (const k in st.exits) {
      const e = st.exits[k];
      if (Math.abs(e[0] - x) <= 2 && Math.abs(e[2] - z) <= 2 && Math.abs(e[1] - y) <= 3) {
        const s = gatewaySpot(+k);
        return this.landNear(s.x, s.y, s.z, false);
      }
    }
    return null;
  }

  // the exit gateway out on the islands, about 1050 blocks out in the ring gateway's direction (on a small new
  // island when there's no land there)
  makeExit(s) {
    const g = this.game, gen = g.world.end;
    let spot = null;
    for (let r = 1024; r <= 1400 && !spot; r += 4) {
      const lx = Math.round(s.dx * r), lz = Math.round(s.dz * r), c = gen.column(lx, lz);
      if (c && c.top > 40 && c.top - c.bot >= 3) spot = { x: END_X + lx, y: c.top, z: lz };
    }
    if (!spot) {
      spot = { x: END_X + Math.round(s.dx * 1050), y: 60, z: Math.round(s.dz * 1050) };
      g.ensureChunks(spot.x, spot.z, 1);
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > 4.3) continue;
        for (let y = 60 - Math.round((4.3 - d) * 1.2); y <= 60; y++) g.world.setBlock(spot.x + dx, y, spot.z + dz, B.END_STONE);
      }
    }
    g.ensureChunks(spot.x, spot.z, 1);
    const gy = spot.y + 4;
    buildGateway(g.world, spot.x, gy, spot.z);
    return [spot.x, gy, spot.z];
  }

  // somewhere to stand next to a gateway at (x, y, z): the highest ground within a few blocks, else on top of it
  landNear(x, y, z, far) {
    const g = this.game, w = g.world;
    g.ensureChunks(x, z, 1);
    let best = null;
    for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) continue;
      for (let yy = Math.min(CH - 3, y + 6); yy > 2; yy--) {
        const b = w.getBlock(x + dx, yy, z + dz);
        if (b <= 0) continue;
        if (B_SOLID[b] && B_OPAQUE[b] && w.getBlock(x + dx, yy + 1, z + dz) === B.AIR && w.getBlock(x + dx, yy + 2, z + dz) === B.AIR &&
          (!best || yy > best.y - 1 || (yy === best.y - 1 && Math.hypot(dx, dz) < best.d))) best = { x: x + dx + 0.5, y: yy + 1, z: z + dz + 0.5, d: Math.hypot(dx, dz) };
        break;
      }
    }
    const to = best || { x: x + 0.5, y: y + 3, z: z + 0.5 };
    return { x: to.x, y: to.y, z: to.z, yaw: Math.atan2(-(x + 0.5 - to.x), -(z + 0.5 - to.z)), far };
  }

  // someone arrives from the overworld: onto the obsidian platform (made again each time, like the original)
  arrival() {
    const g = this.game, w = g.world, [px, py, pz] = END_PLATFORM, x = END_X + px;
    g.ensureChunks(x, pz, 1);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      w.setBlock(x + dx, py, pz + dz, B.OBSIDIAN);
      for (let y = py + 1; y <= py + 3; y++) w.setBlock(x + dx, y, pz + dz, B.AIR);
    }
    return { x: x + 0.5, y: py + 1, z: pz + 0.5, yaw: Math.PI / 2 };
  }

  // ----- bringing the dragon back: four crystals on the exit portal's sides -----
  checkRitual() {
    const g = this.game, st = this.state;
    if (st.dragon !== 'dead' || this.ritual || this.dragon()) return;
    const y = END_PORTAL_Y + 1, found = [];
    for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
      const c = g.mobs.mobs.find(m => m.def.crystal && m.alive && !m.gone && Math.abs(m.pos.x - (END_X + dx + 0.5)) < 1.2 && Math.abs(m.pos.z - (dz + 0.5)) < 1.2 && Math.abs(m.pos.y - y) < 1.5);
      if (!c) return;
      found.push(c);
    }
    this.ritual = { t: 0, crystals: found, next: 0 };
    Sound.mob('ender_dragon', 'growl', END_X, END_PORTAL_Y + 20, 0);
    const msg = 'X드 수정이 공명합니다... X더 드래곤이 돌아옵니다!';
    if (g.net && g.net.isHost) g.net.system(msg); else g.ui.chatLine(msg, 'sys');
  }

  tickRitual(dt) {
    const g = this.game, r = this.ritual, w = g.world, gen = w.end;
    r.t += dt;
    // the towers light up one by one: their tops are mended and given new crystals
    while (r.t > 3 + r.next * 0.5 && r.next < gen.pillars.length) {
      const p = gen.pillars[r.next++], x = END_X + p.x, z = p.z;
      g.ensureChunks(x, z, 0);
      w.setBlock(x, p.h + 1, z, B.BEDROCK);
      if (p.cage) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (let y = p.h + 1; y <= p.h + 5; y++) {
        if (y === p.h + 5 || Math.abs(dx) === 2 || Math.abs(dz) === 2) w.setBlock(x + dx, y, z + dz, B.IRON_BARS);
      }
      for (let y = p.h + 2; y <= p.h + 4; y++) if (w.getBlock(x, y, z) > 0) w.setBlock(x, y, z, B.AIR);
      if (!g.mobs.mobs.some(m => m.def.crystal && m.alive && Math.abs(m.pos.x - x - 0.5) < 1 && Math.abs(m.pos.z - z - 0.5) < 1)) g.mobs.add('end_crystal', x + 0.5, p.h + 2, z + 0.5);
      explosionFx(g, x + 0.5, p.h + 3, z + 0.5, 2);
      if (g.net && g.net.isHost) g.net.fx(['boom', x + 0.5, p.h + 3, z + 0.5, 2]);
    }
    if (r.t < 3 + gen.pillars.length * 0.5 + 2) return;
    // the four crystals are used up, the exit portal closes, and the dragon comes
    for (const c of r.crystals) if (!c.gone) { c.gone = true; c.health = 0; c.deathT = 0; explosionFx(g, c.pos.x, c.pos.y + 1, c.pos.z, 1.5); if (g.net && g.net.isHost) g.net.fx(['boom', c.pos.x, c.pos.y + 1, c.pos.z, 1.5]); }
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (w.getBlock(END_X + dx, END_PORTAL_Y, dz) === B.END_PORTAL) w.setBlock(END_X + dx, END_PORTAL_Y, dz, B.AIR);
    this.state.dragon = 'alive'; this.state.hp = DRAGON_HP;
    this.ritual = null;
  }

  // ----- everyone, every frame: healing beams and the boss bar -----
  visuals(dt) {
    const g = this.game;
    if (!g.mobs || !g.player) return;
    const d = this.dragon(), lines = [];
    if (d && d.alive) {
      const c = g.mobs.nearest(d.pos, m => m.def.crystal && !m.gone, 32);
      if (c) lines.push([c.pos.x, c.pos.y + 1, c.pos.z, d.pos.x, d.pos.y + 2, d.pos.z]);
    }
    if (this.ritual) for (const c of this.ritual.crystals) lines.push([c.pos.x, c.pos.y + 1, c.pos.z, c.pos.x, c.pos.y + 40, c.pos.z]);
    while (this.beams.length < lines.length) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf0c8ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1), mat);
      g.scene.add(mesh);
      this.beams.push({ mesh });
    }
    this.beams.forEach((b, i) => {
      const l = lines[i];
      b.mesh.visible = !!l;
      if (!l) return;
      const len = Math.hypot(l[3] - l[0], l[4] - l[1], l[5] - l[2]);
      b.mesh.position.set((l[0] + l[3]) / 2, (l[1] + l[4]) / 2, (l[2] + l[5]) / 2);
      b.mesh.scale.set(1 + Math.sin(performance.now() / 90) * 0.25, 1 + Math.sin(performance.now() / 90) * 0.25, len);
      b.mesh.lookAt(l[3], l[4], l[5]);
    });
    // the boss bar: the dragon's health while it's near
    const show = d && d.pos.distanceTo(g.player.pos) < 220;
    g.ui.setBoss(show ? 'X더 드래곤' : null, show ? clamp(d.health / DRAGON_HP, 0, 1) : 0);
  }
}

// a gateway: the glowing block with bedrock above and below it in a cross, like the original's
function buildGateway(w, x, y, z) {
  for (let dy = -2; dy <= 2; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const c = !dx && !dz, ay = Math.abs(dy);
    let id = B.AIR;
    if (c && !dy) id = B.END_GATEWAY;
    else if (!dy) id = B.AIR;
    else if (ay === 2) id = c ? B.BEDROCK : -1;
    else id = (!dx || !dz) ? B.BEDROCK : -1;
    if (id >= 0) w.setBlock(x + dx, y + dy, z + dz, id);
  }
}

// ======================================================================
// An X더의 눈 thrown in the overworld: it rises and flies about 12 blocks towards the nearest stronghold's portal
// room, hangs there a moment, then drops (or, 1 time in 5, shatters)
class EyeOfEnder {
  constructor(game, x, y, z, target) {
    this.game = game; this.iconId = I.ENDER_EYE; this.netScale = 0.42;
    this.pos = new THREE.Vector3(x, y, z); this.start = this.pos.clone();
    const dx = target.x + 0.5 - x, dz = target.z + 0.5 - z, d = Math.hypot(dx, dz) || 1, go = Math.min(12, d);
    this.goal = new THREE.Vector3(x + dx / d * go, d < 12 ? Math.max(target.y, y - 6) : y + 8, z + dz / d * go);
    this.age = 0;
    this.mat = new THREE.SpriteMaterial({ map: iconTexture(I.ENDER_EYE), transparent: true, alphaTest: 0.4 });
    this.mesh = new THREE.Sprite(this.mat);
    this.mesh.scale.set(0.42, 0.42, 1);
    this.mesh.position.copy(this.pos);
    game.scene.add(this.mesh);
  }

  update(dt) {
    const g = this.game;
    if (this.removed) return false;
    this.age += dt;
    const k = Math.min(1, this.age / 2.2), e = 1 - (1 - k) * (1 - k);
    this.pos.lerpVectors(this.start, this.goal, e);
    if (k >= 1) this.pos.y = this.goal.y + Math.sin(this.age * 6) * 0.08;
    this.mesh.position.copy(this.pos);
    if (Math.random() < dt * 30) g.particles.emit(this.pos.x + (Math.random() - 0.5) * 0.3, this.pos.y + (Math.random() - 0.5) * 0.3, this.pos.z + (Math.random() - 0.5) * 0.3,
      0.55 + Math.random() * 0.3, 0.3, 0.85, 0, -0.3, 0, 0.6, 0);
    if (this.age < 3) return true;
    if (Math.random() < 0.2) g.worldFx('eyebreak', this.pos.x, this.pos.y, this.pos.z);
    else g.spawnItem({ id: I.ENDER_EYE, count: 1 }, this.pos.x, this.pos.y, this.pos.z, 0, 0.5, 0);
    return false;
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// ======================================================================
// The dragon's breath: a purple fireball that bursts into a lingering cloud
class DragonFireball {
  constructor(game, x, y, z, dx, dy, dz, owner) {
    this.game = game; this.owner = owner; this.iconId = I.DRAGON_BREATH; this.netScale = 1;
    this.pos = new THREE.Vector3(x, y, z);
    const l = Math.hypot(dx, dy, dz) || 1;
    this.vel = new THREE.Vector3(dx / l * 16, dy / l * 16, dz / l * 16);
    this.age = 0;
    this.mat = new THREE.SpriteMaterial({ map: iconTexture(I.DRAGON_BREATH), transparent: true, alphaTest: 0.4 });
    this.mesh = new THREE.Sprite(this.mat);
    this.mesh.scale.set(1, 1, 1);
    this.mesh.position.copy(this.pos);
    game.scene.add(this.mesh);
  }

  update(dt) {
    const g = this.game, w = g.world;
    if (this.removed) return false;
    this.age += dt;
    if (this.age > 10) return false;
    if (Math.random() < dt * 40) g.particles.emit(this.pos.x + (Math.random() - 0.5) * 0.5, this.pos.y + (Math.random() - 0.5) * 0.5, this.pos.z + (Math.random() - 0.5) * 0.5,
      0.75, 0.25 + Math.random() * 0.2, 0.9, 0, 0.2, 0, 0.6, -0.2);
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.3)), h = dt / steps;
    for (let s = 0; s < steps; s++) {
      const nx = this.pos.x + this.vel.x * h, ny = this.pos.y + this.vel.y * h, nz = this.pos.z + this.vel.z * h;
      for (const pl of g.allPlayers()) {
        if (!pl.targetable) continue;
        if (Math.abs(nx - pl.pos.x) < 0.8 && Math.abs(nz - pl.pos.z) < 0.8 && ny > pl.pos.y - 0.5 && ny < pl.pos.y + P_H + 0.5) { this.burst(nx, ny, nz); return false; }
      }
      const b = w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
      if (b > 0 && (B_SOLID[b] || B_LIQ[b])) { this.burst(this.pos.x, this.pos.y, this.pos.z); return false; }
      if (ny < -10) return false;
      this.pos.set(nx, ny, nz);
    }
    this.mesh.position.copy(this.pos);
    return true;
  }

  burst(x, y, z) {
    const g = this.game, w = g.world;
    let gy = Math.floor(y);
    for (let k = 0; k < 6 && gy > 0; k++, gy--) { const b = w.getBlock(Math.floor(x), gy - 1, Math.floor(z)); if (b > 0 && B_SOLID[b]) break; }
    g.entities.push(new BreathCloud(g, x, gy, z, 3, 12, this.owner));
    g.worldFx('breath', x, y, z);
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// a purple cloud on the ground that slowly spreads; it hurts everything in it (but the dragon) every second
class BreathCloud {
  constructor(game, x, y, z, r, life, owner) {
    this.game = game; this.owner = owner || null; this.iconId = I.DRAGON_BREATH;
    this.pos = new THREE.Vector3(x, y, z);
    this.r0 = r; this.life = life; this.age = 0; this.hitT = new Map();
    this.mesh = new THREE.Object3D();
    game.scene.add(this.mesh);
  }

  get radius() { return this.r0 + (this.age / this.life) * 2.5; }
  get netScale() { return Math.max(2, Math.round(this.radius * 10) / 10); }

  update(dt) {
    const g = this.game;
    if (this.removed) return false;
    this.age += dt;
    if (this.age > this.life) return false;
    const r = this.radius, p = this.pos;
    breathParticles(g, p, r, dt);
    const now = this.age, inside = (x, y, z) => Math.hypot(x - p.x, z - p.z) < r && y > p.y - 1 && y < p.y + 2;
    for (const pl of g.allPlayers()) {
      if (!pl.targetable || !inside(pl.pos.x, pl.pos.y, pl.pos.z) || dragonSpares(g, this.owner, pl)) continue;
      if ((this.hitT.get(pl) || -1) > now) continue;
      this.hitT.set(pl, now + 1);
      pl.damage(4, '드래곤의 숨결에 휩싸였습니다', null, 0, { raw: true, type: 'magic', by: this.owner && this.owner.alive ? this.owner : null });
    }
    for (const m of g.mobs.mobs) {
      if (!m.alive || m.def.boss || m.def.crystal || !inside(m.pos.x, m.pos.y, m.pos.z)) continue;
      if ((this.hitT.get(m) || -1) > now) continue;
      this.hitT.set(m, now + 1);
      m.hurt(4, null, 0, false, this.owner && this.owner.alive ? this.owner : null);
    }
    return true;
  }

  dispose() { this.game.scene.remove(this.mesh); }
}

function breathParticles(g, p, r, dt) {
  const f = r * r * dt * 3.5, n = Math.min(5, Math.floor(f) + (Math.random() < f % 1 ? 1 : 0));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r, k = 0.45 + Math.random() * 0.25;
    g.particles.emit(p.x + Math.cos(a) * d, p.y + 0.05 + Math.random() * 0.25, p.z + Math.sin(a) * d, k * 1.1, k * 0.35, k * 1.25, 0, 0.25 + Math.random() * 0.3, 0, 0.7, -0.05);
  }
}
