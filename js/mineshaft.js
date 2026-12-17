'use strict';
// ===== Abandoned mines (gen 2 worlds) =====
// Deep underground, a dirt-floored hall with tunnels leading off it in every direction: three-wide corridors held up
// by wooden frames, crossings where they split, sloping stretches that climb or drop, plank bridges where a corridor
// crosses a cave, old rails, torches left on the walls, cobwebs, now and then a chest, and here and there a spider
// nest. The plan depends only on the world seed, so each chunk builds its own part of a mine.

const MS_REGION = 128;   // at most one mine per 128 x 128 block region
const MS_CHANCE = 0.42;
const MS_RADIUS = 76;    // nothing of a mine is further than this from its hall (Chebyshev)
const MS_MAX_PIECES = 90;

class MineshaftGen {
  constructor(world) {
    this.world = world;
    this.seed = world.seed;
    this.cache = new Map();   // region -> plan or null
  }

  region(rx, rz) {
    const k = rx + ',' + rz;
    if (!this.cache.has(k)) {
      if (this.cache.size > 4000) this.cache.clear();
      this.cache.set(k, this.plan(rx, rz));
    }
    return this.cache.get(k);
  }

  // mines with something inside the box
  near(x0, z0, x1, z1) {
    const out = [];
    const rx0 = Math.floor((x0 - MS_RADIUS) / MS_REGION), rx1 = Math.floor((x1 + MS_RADIUS) / MS_REGION);
    const rz0 = Math.floor((z0 - MS_RADIUS) / MS_REGION), rz1 = Math.floor((z1 + MS_RADIUS) / MS_REGION);
    for (let rz = rz0; rz <= rz1; rz++) for (let rx = rx0; rx <= rx1; rx++) {
      const m = this.region(rx, rz);
      if (m && m.bx0 <= x1 && m.bx1 >= x0 && m.bz0 <= z1 && m.bz1 >= z0) out.push(m);
    }
    return out;
  }

  // the corridor, crossing, slope or hall of a mine holding (x, y, z), if any (its chests hold mine loot)
  pieceAt(x, y, z) {
    if (this.world.gen < 2) return null;
    for (const m of this.near(x, z, x, z)) {
      for (const p of m.pieces) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && y >= p.y0 - 1 && y <= p.y1) return p;
    }
    return null;
  }

  // the nearest mine's hall: { x, y, z, dist }
  locate(x, z, rings = 6) {
    if (this.world.gen < 2) return null;
    const rx = Math.floor(x / MS_REGION), rz = Math.floor(z / MS_REGION);
    let best = null, bd = Infinity;
    for (let r = 0; r <= rings; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const m = this.region(rx + dx, rz + dz);
        if (!m) continue;
        const d = Math.hypot(m.x - x, m.z - z);
        if (d < bd) { bd = d; best = m; }
      }
      if (best && bd < r * MS_REGION) break;
    }
    return best ? { x: best.x, y: best.y, z: best.z, dist: Math.round(bd) } : null;
  }

  // ---------- planning ----------
  plan(rx, rz) {
    const rng = mulberry32(hash3i(this.seed, rx, 5501, rz));
    if (rng() >= MS_CHANCE) return null;
    const x = rx * MS_REGION + 24 + Math.floor(rng() * (MS_REGION - 48));
    const z = rz * MS_REGION + 24 + Math.floor(rng() * (MS_REGION - 48));
    const y = 16 + Math.floor(rng() * 22);   // the hall's floor
    if (this.surface(x, z) < y + 16) return null;
    const M = { x, y, z, pieces: [] };
    // the hall
    const w = 7 + Math.floor(rng() * 9), d = 7 + Math.floor(rng() * 9), H = 4 + Math.floor(rng() * 3);
    const hall = { kind: 'hall', x0: x - (w >> 1), z0: z - (d >> 1), y0: y, y1: y + H - 1 };
    hall.x1 = hall.x0 + w - 1; hall.z1 = hall.z0 + d - 1;
    M.pieces.push(hall);
    const queue = [];
    for (let f = 0; f < 4; f++) {
      const n = 1 + Math.floor(rng() * 3), len = f & 1 ? d : w;
      for (let i = 0; i < n; i++) {
        const t = 2 + Math.floor(rng() * Math.max(1, len - 4));
        // the first cell outside the side, a corridor's middle row in line with it
        const ex = f === 1 ? hall.x1 + 1 : f === 3 ? hall.x0 - 1 : hall.x0 + t;
        const ez = f === 2 ? hall.z1 + 1 : f === 0 ? hall.z0 - 1 : hall.z0 + t;
        queue.push({ x: ex, y: y + (rng() < 0.3 ? 1 : 0), z: ez, dir: f, depth: 1, parent: hall });
      }
    }
    while (queue.length && M.pieces.length < MS_MAX_PIECES) this.grow(M, queue.shift(), rng, queue);
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const p of M.pieces) { bx0 = Math.min(bx0, p.x0); bz0 = Math.min(bz0, p.z0); bx1 = Math.max(bx1, p.x1); bz1 = Math.max(bz1, p.z1); }
    // (+1: torches and bridges sit on the cells just outside)
    M.bx0 = bx0 - 1; M.bz0 = bz0 - 1; M.bx1 = bx1 + 1; M.bz1 = bz1 + 1;
    return M;
  }

  surface(x, z) { return this.world.columnInfo(x, z).h; }

  // a piece fits: inside the mine's reach, deep enough under the surface, clear of every other piece
  fits(M, p, parent) {
    if (Math.max(Math.abs(p.x0 - M.x), Math.abs(p.x1 - M.x), Math.abs(p.z0 - M.z), Math.abs(p.z1 - M.z)) > MS_RADIUS) return false;
    if (p.y0 < 12 || p.y1 > CH - 20) return false;
    const mx = (p.x0 + p.x1) >> 1, mz = (p.z0 + p.z1) >> 1;
    for (const [sx, sz] of [[p.x0, p.z0], [p.x1, p.z1], [mx, mz]]) if (this.surface(sx, sz) < p.y1 + 6) return false;
    for (const q of M.pieces) {
      if (q === parent) continue;
      if (p.x0 <= q.x1 && p.x1 >= q.x0 && p.z0 <= q.z1 && p.z1 >= q.z0 && p.y0 <= q.y1 + 1 && p.y1 + 1 >= q.y0) return false;
    }
    return true;
  }

  grow(M, e, rng, queue) {
    if (e.depth > 10) return;
    const r = rng();
    const kind = e.depth <= 1 || r < 0.62 ? 'corridor' : r < 0.86 ? 'cross' : 'slope';
    if (kind === 'cross') this.cross(M, e, rng, queue);
    else if (kind === 'slope') this.slope(M, e, rng, queue);
    else this.corridor(M, e, rng, queue);
  }

  // box of a straight run of cells from the exit (length L, half width hw, rising from y0 to y1)
  run(e, L, hw, y0, y1) {
    const [dx, dz] = FACE_DIRS[e.dir], ax = e.x + dx * (L - 1), az = e.z + dz * (L - 1);
    return dx ? { x0: Math.min(e.x, ax), x1: Math.max(e.x, ax), z0: e.z - hw, z1: e.z + hw, y0, y1 }
      : { x0: e.x - hw, x1: e.x + hw, z0: Math.min(e.z, az), z1: Math.max(e.z, az), y0, y1 };
  }

  corridor(M, e, rng, queue) {
    let L = 4 * (2 + Math.floor(rng() * 6)), p = null;
    for (; L >= 4; L -= 4) {
      const q = this.run(e, L, 1, e.y, e.y + 2);
      if (this.fits(M, q, e.parent)) { p = q; break; }
    }
    if (!p) return;
    const [dx, dz] = FACE_DIRS[e.dir];
    Object.assign(p, { kind: 'corridor', dir: e.dir, ex: e.x, ez: e.z, L, rails: rng() < 0.6, cobwebs: rng() < 0.5 });
    // a chest by the wall (not on a frame), a spider nest, or neither
    const c = rng();
    if (c < 0.28) p.chest = { t: 1 + 4 * Math.floor(rng() * (L / 4)) + (rng() < 0.5 ? 0 : 2), side: rng() < 0.5 ? -1 : 1 };
    else if (c < 0.36 && e.depth >= 2) p.nest = 1 + Math.floor(rng() * (L - 2));
    p.torches = rng() < 0.6;
    M.pieces.push(p);
    // on ahead, and now and then off to a side between two frames
    const ahead = { x: e.x + dx * L, y: e.y, z: e.z + dz * L, dir: e.dir, depth: e.depth + 1, parent: p };
    if (rng() < 0.88) queue.push(ahead);
    if (L >= 12 && rng() < 0.35) {
      const t = 4 * (1 + Math.floor(rng() * (L / 4 - 1)));
      const sd = rng() < 0.5 ? (e.dir + 1) & 3 : (e.dir + 3) & 3, [sx, sz] = FACE_DIRS[sd];
      queue.push({ x: e.x + dx * t + sx * 2, y: e.y, z: e.z + dz * t + sz * 2, dir: sd, depth: e.depth + 1, parent: p });
    }
  }

  // a crossing: 3 x 3 or 5 x 5, ways on ahead and to both sides
  cross(M, e, rng, queue) {
    const hw = rng() < 0.3 ? 2 : 1, [dx, dz] = FACE_DIRS[e.dir];
    const cx = e.x + dx * hw, cz = e.z + dz * hw;
    const p = { kind: 'cross', x0: cx - hw, x1: cx + hw, z0: cz - hw, z1: cz + hw, y0: e.y, y1: e.y + 2 + (hw === 2 ? 1 : 0), hw };
    if (!this.fits(M, p, e.parent)) return;
    M.pieces.push(p);
    for (const d of [e.dir, (e.dir + 1) & 3, (e.dir + 3) & 3]) {
      if (rng() >= 0.75) continue;
      const [fx, fz] = FACE_DIRS[d];
      queue.push({ x: cx + fx * (hw + 1), y: e.y, z: cz + fz * (hw + 1), dir: d, depth: e.depth + 1, parent: p });
    }
  }

  // a sloping stretch: one block up or down for every block along
  slope(M, e, rng, queue) {
    const L = 4 + Math.floor(rng() * 5);
    let s = rng() < 0.5 ? 1 : -1;
    if (e.y - L < 14) s = 1;
    const yE = e.y + s * (L - 1);
    const p = this.run(e, L, 1, Math.min(e.y, yE), Math.max(e.y, yE) + 3);
    if (!this.fits(M, p, e.parent)) return;
    Object.assign(p, { kind: 'slope', dir: e.dir, ex: e.x, ez: e.z, L, s, ys: e.y });
    M.pieces.push(p);
    const [dx, dz] = FACE_DIRS[e.dir];
    queue.push({ x: e.x + dx * L, y: yE, z: e.z + dz * L, dir: e.dir, depth: e.depth + 1, parent: p });
  }

  // ---------- building into a chunk ----------
  build(chunk, heights) {
    const X0 = chunk.cx * CS, Z0 = chunk.cz * CS;
    for (const M of this.near(X0, Z0, X0 + 15, Z0 + 15)) {
      for (const p of M.pieces) {
        if (p.x1 + 1 < X0 || p.x0 - 1 > X0 + 15 || p.z1 + 1 < Z0 || p.z0 - 1 > Z0 + 15) continue;
        this.buildPiece(chunk, heights, p, M);
      }
    }
  }

  buildPiece(chunk, heights, p, M) {
    const b = chunk.blocks, X0 = chunk.cx * CS, Z0 = chunk.cz * CS, seed = this.seed;
    const inC = (x, z) => x >= X0 && x < X0 + 16 && z >= Z0 && z < Z0 + 16;
    const get = (x, y, z) => (inC(x, z) && y >= 0 && y < CH ? b[bidx(x - X0, y, z - Z0)] : -1);
    const put = (x, y, z, id) => {
      if (!inC(x, z) || y < 1 || y >= CH - 1) return;
      const k = bidx(x - X0, y, z - Z0);
      if (b[k] === B.BEDROCK) return;
      b[k] = id;
      if (id && BLOCKS[id].tick) chunk.ticks.add(k);
    };
    // hollow a cell (never within 3 blocks of the surface, never into water)
    const air = (x, y, z) => {
      if (!inC(x, z)) return;
      const k = bidx(x - X0, y, z - Z0), cur = b[k];
      if (cur === B.BEDROCK || B_LIQ[cur] === 1 || y > heights[(z - Z0) * 16 + (x - X0)] - 3) return;
      b[k] = B.AIR;
    };
    // a floor to walk on: planks where it would be open (a cave below) or lava
    const floor = (x, y, z) => {
      const f = get(x, y, z);
      if (f >= 0 && (!B_SOLID[f] || B_LIQ[f]) && f !== B.BEDROCK) put(x, y, z, B.PLANKS);
    };
    const hr = (x, y, z, salt) => (hash3i(seed, x * 7 + salt, y, z) % 1000) / 1000;
    // a torch at (x, y, z) on the wall cell (wx, y, wz) behind it, facing f (towards the wall). Where that wall isn't
    // solid (a cave), a board is nailed up for it; never where another part of the mine runs. (Each cell is decided by
    // the chunk it's in, from the plan alone, so a torch and its wall agree across chunk borders.)
    const wallTorch = (x, y, z, wx, wz, f) => {
      if (M.pieces.some(q => q !== p && wx >= q.x0 && wx <= q.x1 && wz >= q.z0 && wz <= q.z1 && y >= q.y0 - 1 && y <= q.y1 + 1)) return;
      const wb = get(wx, y, wz);
      if (wb >= 0 && !(wb > 0 && B_OPAQUE[wb])) put(wx, y, wz, B.PLANKS);
      if (get(x, y, z) === B.AIR) put(x, y, z, B.WALL_TORCH + f);
    };

    if (p.kind === 'hall') {
      for (let z = p.z0; z <= p.z1; z++) for (let x = p.x0; x <= p.x1; x++) {
        if (!inC(x, z)) continue;
        const edge = x === p.x0 || x === p.x1 || z === p.z0 || z === p.z1;
        for (let y = p.y0; y <= p.y1 - (edge ? 1 : 0); y++) air(x, y, z);
        const f = get(x, p.y0 - 1, z);
        if (f !== B.BEDROCK) put(x, p.y0 - 1, z, B.DIRT);
      }
      // torches in the middle of some of its walls
      const mx = (p.x0 + p.x1) >> 1, mz = (p.z0 + p.z1) >> 1;
      for (let f = 0; f < 4; f++) {
        if (hr(p.x0 + f, p.y0, p.z0, 11) >= 0.65) continue;
        const x = f === 1 ? p.x1 : f === 3 ? p.x0 : mx, z = f === 2 ? p.z1 : f === 0 ? p.z0 : mz;
        wallTorch(x, p.y0 + 1, z, x + FACE_DIRS[f][0], z + FACE_DIRS[f][1], f);
      }
      return;
    }
    if (p.kind === 'cross') {
      for (let z = p.z0; z <= p.z1; z++) for (let x = p.x0; x <= p.x1; x++) {
        if (!inC(x, z)) continue;
        for (let y = p.y0; y <= p.y1; y++) air(x, y, z);
        floor(x, p.y0 - 1, z);
      }
      // a big crossing stands on four wooden posts
      if (p.hw === 2) for (const [x, z] of [[p.x0 + 1, p.z0 + 1], [p.x1 - 1, p.z0 + 1], [p.x0 + 1, p.z1 - 1], [p.x1 - 1, p.z1 - 1]]) {
        for (let y = p.y0; y < p.y1; y++) put(x, y, z, B.FENCE);
        put(x, p.y1, z, B.PLANKS);
      }
      return;
    }
    const [dx, dz] = FACE_DIRS[p.dir], [sx, sz] = FACE_DIRS[(p.dir + 1) & 3];
    const at = (t, w) => [p.ex + dx * t + sx * w, p.ez + dz * t + sz * w];
    if (p.kind === 'slope') {
      for (let t = 0; t < p.L; t++) {
        const fy = p.ys + p.s * t;
        for (let w = -1; w <= 1; w++) {
          const [x, z] = at(t, w);
          if (!inC(x, z)) continue;
          for (let y = fy; y <= fy + 3; y++) air(x, y, z);
          floor(x, fy - 1, z);
        }
      }
      return;
    }
    // a corridor
    const y0 = p.y0;
    for (let t = 0; t < p.L; t++) {
      for (let w = -1; w <= 1; w++) {
        const [x, z] = at(t, w);
        if (!inC(x, z)) continue;
        for (let y = y0; y <= y0 + 2; y++) air(x, y, z);
        floor(x, y0 - 1, z);
      }
      // a wooden frame every 4 blocks
      if (t % 4 === 2) {
        for (const w of [-1, 1]) {
          const [x, z] = at(t, w);
          put(x, y0, z, B.FENCE); put(x, y0 + 1, z, B.FENCE);
        }
        for (let w = -1; w <= 1; w++) { const [x, z] = at(t, w); put(x, y0 + 2, z, B.PLANKS); }
      }
    }
    // now and then a torch on the wall just past a frame (not where spiders nest: they like it dark)
    if (p.torches && p.nest === undefined) for (let t = 2; t + 1 < p.L; t += 4) {
      const [mx, mz] = at(t, 0);
      if (hr(mx, y0, mz, 3) >= 0.4) continue;
      const side = hr(mx, y0, mz, 4) < 0.5 ? -1 : 1, [x, z] = at(t + 1, side), [wx, wz] = at(t + 1, side * 2);
      wallTorch(x, y0 + 1, z, wx, wz, side > 0 ? (p.dir + 1) & 3 : (p.dir + 3) & 3);
    }
    // rails down the middle, with gaps where they've rotted away or been taken
    if (p.rails) for (let t = 0; t < p.L; t++) {
      const [x, z] = at(t, 0);
      if (!inC(x, z) || hr(x, y0, z, 5) < 0.18 || get(x, y0, z) !== B.AIR) continue;
      const f = get(x, y0 - 1, z);
      if (f > 0 && B_OPAQUE[f]) put(x, y0, z, B.RAIL + (dx ? 1 : 0));
    }
    // cobwebs under the roof
    if (p.cobwebs) for (let t = 0; t < p.L; t++) for (let w = -1; w <= 1; w++) {
      const [x, z] = at(t, w);
      if (hr(x, y0, z, 7) < 0.06 && get(x, y0 + 2, z) === B.AIR) put(x, y0 + 2, z, B.COBWEB);
    }
    // a spider nest: a spawner wrapped in cobwebs
    if (p.nest !== undefined) {
      const [nx, nz] = at(p.nest, 0);
      for (let t = p.nest - 3; t <= p.nest + 3; t++) for (let w = -1; w <= 1; w++) for (let y = y0; y <= y0 + 2; y++) {
        if (t < 0 || t >= p.L) continue;
        const [x, z] = at(t, w);
        if (get(x, y, z) === B.AIR && hr(x, y, z, 9) < 0.55) put(x, y, z, B.COBWEB);
      }
      if (inC(nx, nz)) put(nx, y0, nz, B.SPAWNER + 2);
    }
    // a chest against the wall, its front facing into the corridor
    if (p.chest) {
      const { t, side } = p.chest, [x, z] = at(Math.min(t, p.L - 1), side);
      const f = get(x, y0 - 1, z);
      if (inC(x, z) && f > 0 && B_SOLID[f]) put(x, y0, z, B.CHEST + ((side > 0 ? (p.dir + 3) : (p.dir + 1)) & 3));
    }
  }
}
