'use strict';
// ===== Deserts (gen 2 worlds) =====
// Cacti and dead bushes on the sand, now and then a little well, and the desert temple: a stepped sandstone pyramid
// with a pillared hall inside. In the middle of the hall's floor a carved seal hides a shaft down to a treasure room
// with four chests, a pool to land in, and a mummy spawner in a corner. Temples are planned from the seed alone, so
// each chunk builds its own part.

const DT_REGION = 320;   // at most one temple per 320 x 320 block region
const DT_R = 10;         // the pyramid's base reaches 10 blocks out from its middle (21 x 21)

class DesertGen {
  constructor(world) {
    this.world = world;
    this.seed = world.seed;
    this.cache = new Map();
  }

  region(rx, rz) {
    const k = rx + ',' + rz;
    if (!this.cache.has(k)) {
      if (this.cache.size > 2000) this.cache.clear();
      this.cache.set(k, this.plan(rx, rz));
    }
    return this.cache.get(k);
  }

  plan(rx, rz) {
    const w = this.world, rng = mulberry32(hash3i(this.seed, rx, 8803, rz));
    if (rng() >= 0.75) return null;
    for (let t = 0; t < 10; t++) {
      const x = rx * DT_REGION + 40 + Math.floor(rng() * (DT_REGION - 80));
      const z = rz * DT_REGION + 40 + Math.floor(rng() * (DT_REGION - 80));
      const c = w.columnInfo(x, z);
      if (c.desert < 0.8 || c.h <= SEA + 3 || c.h > CH - 30 || c.river > 0.01) continue;
      // fairly level all round, dry, and no village in the way
      let ok = true;
      for (const [dx, dz] of [[-DT_R, -DT_R], [DT_R, -DT_R], [-DT_R, DT_R], [DT_R, DT_R], [0, -DT_R], [0, DT_R], [-DT_R, 0], [DT_R, 0]]) {
        const s = w.columnInfo(x + dx, z + dz);
        if (s.desert < 0.6 || s.h <= SEA + 1 || s.river > 0.02 || Math.abs(s.h - c.h) > 5 || w.villages.at(x + dx, z + dz)) { ok = false; break; }
      }
      if (!ok || w.villages.at(x, z)) continue;
      return { x, z, G: c.h, dir: Math.floor(rng() * 4), nest: Math.floor(rng() * 4) };
    }
    return null;
  }

  // temples with something inside the box
  near(x0, z0, x1, z1) {
    const out = [];
    const rx0 = Math.floor((x0 - DT_R - 2) / DT_REGION), rx1 = Math.floor((x1 + DT_R + 2) / DT_REGION);
    const rz0 = Math.floor((z0 - DT_R - 2) / DT_REGION), rz1 = Math.floor((z1 + DT_R + 2) / DT_REGION);
    for (let rz = rz0; rz <= rz1; rz++) for (let rx = rx0; rx <= rx1; rx++) {
      const t = this.region(rx, rz);
      if (t && t.x + DT_R >= x0 && t.x - DT_R <= x1 && t.z + DT_R >= z0 && t.z - DT_R <= z1) out.push(t);
    }
    return out;
  }

  // the temple standing on column (x, z), if any
  templeAt(x, z) {
    if (this.world.gen < 2) return null;
    return this.near(x, z, x, z)[0] || null;
  }

  // the nearest temple: { x, y, z, dist, entry } (entry: in front of its door)
  locate(x, z, rings = 5) {
    if (this.world.gen < 2) return null;
    const rx = Math.floor(x / DT_REGION), rz = Math.floor(z / DT_REGION);
    let best = null, bd = Infinity;
    for (let r = 0; r <= rings; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const t = this.region(rx + dx, rz + dz);
        if (!t) continue;
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < bd) { bd = d; best = t; }
      }
      if (best && bd < r * DT_REGION) break;
    }
    if (!best) return null;
    const [fx, fz] = FACE_DIRS[best.dir];
    return { x: best.x, y: best.G + 1, z: best.z, dist: Math.round(bd), entry: { x: best.x + fx * (DT_R + 2), y: best.G + 1, z: best.z + fz * (DT_R + 2) } };
  }

  // ---------- into a chunk ----------
  // returns the highest block y written
  decorate(chunk, heights, infos, village) {
    let top = 0;
    if (!village) top = Math.max(top, this.plants(chunk, heights, infos), this.well(chunk, heights, infos));
    for (const t of this.near(chunk.cx * CS, chunk.cz * CS, chunk.cx * CS + 15, chunk.cz * CS + 15)) top = Math.max(top, this.buildTemple(chunk, heights, t));
    return top;
  }

  plants(chunk, heights, infos) {
    const b = chunk.blocks, rng = mulberry32(hash3i(this.seed, chunk.cx, 8111, chunk.cz));
    const free = (x, y, z) => DIRS4.every(([dx, dz]) => !B_SOLID[b[bidx(x + dx, y, z + dz)]]);
    let top = 0;
    for (let n = 0; n < 4; n++) {
      const x = 1 + (rng() * 14 | 0), z = 1 + (rng() * 14 | 0), tall = rng() < 0.3 ? 1 : rng() < 0.6 ? 2 : 3;
      const h = heights[z * 16 + x];
      if (infos[z * 16 + x].desert <= 0.55 || h + 4 >= CH || b[bidx(x, h, z)] !== B.SAND) continue;
      for (let y = h + 1; y <= h + tall; y++) {
        if (b[bidx(x, y, z)] !== B.AIR || !free(x, y, z)) break;
        b[bidx(x, y, z)] = B.CACTUS; chunk.ticks.add(bidx(x, y, z));
        top = Math.max(top, y);
      }
    }
    for (let n = 0; n < 3; n++) {
      const x = rng() * 16 | 0, z = rng() * 16 | 0, h = heights[z * 16 + x];
      if (infos[z * 16 + x].desert <= 0.55 || h + 2 >= CH || b[bidx(x, h, z)] !== B.SAND || b[bidx(x, h + 1, z)] !== B.AIR) continue;
      b[bidx(x, h + 1, z)] = B.DEAD_BUSH;
      top = Math.max(top, h + 1);
    }
    return top;
  }

  // a little well: a sandstone platform, a pool two blocks deep with a rim, four posts and a roof
  well(chunk, heights, infos) {
    const b = chunk.blocks, rng = mulberry32(hash3i(this.seed, chunk.cx, 8117, chunk.cz));
    if (rng() >= 1 / 70 || infos[8 * 16 + 8].desert < 0.7) return 0;
    let G = 0, lo = CH;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const h = heights[(8 + dz) * 16 + 8 + dx];
      if (b[bidx(8 + dx, h, 8 + dz)] !== B.SAND || h <= SEA + 1) return 0;
      G = Math.max(G, h); lo = Math.min(lo, h);
    }
    if (G + 6 >= CH || G - lo > 2) return 0;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const x = 8 + dx, z = 8 + dz, ax = Math.abs(dx), az = Math.abs(dz), inner = ax <= 1 && az <= 1, mid = !dx && !dz;
      for (let y = heights[z * 16 + x] + 1; y < G; y++) b[bidx(x, y, z)] = B.SANDSTONE;
      b[bidx(x, G - 2, z)] = B.SANDSTONE;
      b[bidx(x, G - 1, z)] = mid ? B.WATER : B.SANDSTONE;
      b[bidx(x, G, z)] = mid ? B.WATER : B.SANDSTONE;
      b[bidx(x, G + 1, z)] = inner && !mid ? B.CUT_SANDSTONE : B.AIR;
      for (let y = G + 2; y <= G + 3; y++) b[bidx(x, y, z)] = ax === 1 && az === 1 ? B.CUT_SANDSTONE : B.AIR;
      b[bidx(x, G + 4, z)] = inner ? (mid ? B.CHISELED_SANDSTONE : B.SANDSTONE) : B.AIR;
      b[bidx(x, G + 5, z)] = B.AIR;
    }
    return G + 4;
  }

  buildTemple(chunk, heights, t) {
    const b = chunk.blocks, X0 = chunk.cx * CS, Z0 = chunk.cz * CS, G = t.G, dir = t.dir;
    let top = 0;
    // local (lx, lz) -> world: the entrance (local -Z) faces t.dir
    const rot = (lx, lz) => { for (let i = 0; i < dir; i++) [lx, lz] = [-lz, lx]; return [t.x + lx, t.z + lz]; };
    const face = f => (f + dir) & 3;
    const put = (lx, y, lz, id) => {
      const [x, z] = rot(lx, lz);
      if (x < X0 || x >= X0 + 16 || z < Z0 || z >= Z0 + 16 || y < 1 || y >= CH - 1) return;
      const k = bidx(x - X0, y, z - Z0);
      b[k] = id;
      if (id && BLOCKS[id].tick) chunk.ticks.add(k);
      if (id && y > top) top = y;
    };
    const mine = (lx, lz) => { const [x, z] = rot(lx, lz); return x >= X0 && x < X0 + 16 && z >= Z0 && z < Z0 + 16; };
    for (let lz = -DT_R; lz <= DT_R; lz++) for (let lx = -DT_R; lx <= DT_R; lx++) {
      if (!mine(lx, lz)) continue;
      const [x, z] = rot(lx, lz), h = heights[(z - Z0) * 16 + (x - X0)];
      const m = Math.max(Math.abs(lx), Math.abs(lz));
      // a foundation down to the ground, and the dunes cleared away
      for (let y = Math.min(h, G) - 3; y <= G; y++) put(lx, y, lz, y === G ? B.CUT_SANDSTONE : B.SANDSTONE);
      for (let y = G + 1; y <= G + DT_R + 3; y++) {
        const k = y - G - 1, r = DT_R - k;   // layer k is r blocks out from the middle
        let id = B.AIR;
        if (m < r) id = k % 3 === 2 ? B.CUT_SANDSTONE : B.SANDSTONE;
        else if (m === r) {
          // the outer ring of each layer: stairs climbing towards the middle (plain blocks at the corners)
          if (Math.abs(lx) === Math.abs(lz)) id = r === 0 ? B.CHISELED_SANDSTONE : B.SANDSTONE;
          else id = B.SANDSTONE_STAIRS + face(Math.abs(lx) > Math.abs(lz) ? (lx > 0 ? 3 : 1) : (lz > 0 ? 0 : 2));
        }
        put(lx, y, lz, id);
      }
      // the hall: 9 x 9, five high, on a floor of cut sandstone with the carved seal in the middle
      if (m <= 4) {
        for (let y = G + 1; y <= G + 5; y++) put(lx, y, lz, B.AIR);
        put(lx, G, lz, m <= 1 ? B.CHISELED_SANDSTONE : (lx + lz) & 1 ? B.CUT_SANDSTONE : B.SANDSTONE);
        if (Math.abs(lx) === 2 && Math.abs(lz) === 2) for (let y = G + 1; y <= G + 5; y++) put(lx, y, lz, B.CUT_SANDSTONE);
      }
      // the way in: three wide and three high through the steps, chiseled blocks either side
      if (lz <= -5 && Math.abs(lx) <= 1) for (let y = G + 1; y <= G + 3; y++) put(lx, y, lz, B.AIR);
      if (lz <= -5 && Math.abs(lx) === 2 && -lz <= DT_R - 1) put(lx, G + 1, lz, B.CHISELED_SANDSTONE);
      // under the seal: a shaft down to the treasure room
      if (lx === 0 && lz === 0) for (let y = G - 6; y <= G - 1; y++) put(0, y, 0, B.AIR);
      // the treasure room: 9 x 9, four high, walls and ceiling of sandstone, a pool in the middle
      if (m <= 5) for (let y = G - 12; y <= G - 6; y++) {
        let id;
        if (m === 5 || y === G - 12) id = B.SANDSTONE;
        else if (y === G - 6) id = lx === 0 && lz === 0 ? B.AIR : B.CUT_SANDSTONE;
        else if (y === G - 11) id = lx === 0 && lz === 0 ? B.WATER : m === 3 ? B.CHISELED_SANDSTONE : B.CUT_SANDSTONE;
        else id = B.AIR;
        put(lx, y, lz, id);
      }
    }
    // treasure: a chest against the middle of each wall, facing in
    for (let f = 0; f < 4; f++) {
      const [fx, fz] = FACE_DIRS[f];
      put(fx * 4, G - 10, fz * 4, B.CHEST + face((f + 2) & 3));
    }
    // the guardian: a mummy spawner in one corner; torches by the door of the hall
    const [nx, nz] = [[-3, -3], [3, -3], [3, 3], [-3, 3]][t.nest];
    put(nx, G - 10, nz, B.MUMMY_SPAWNER);
    put(-3, G + 3, -4, B.WALL_TORCH + face(0)); put(3, G + 3, -4, B.WALL_TORCH + face(0));
    return top;
  }
}
