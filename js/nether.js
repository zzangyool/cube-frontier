'use strict';
// ===== The Nether =====
// A second dimension reached through obsidian portals. It lives in the same world as the overworld, far to the
// east (block x from NETHER_EDGE on), so saving, chunk streaming and LAN play work there unchanged. One block
// in the Nether is eight in the overworld, like the original.
// Terrain: a cavern world between bedrock floor and roof with a lava sea, in four biomes (nether wastes,
// crimson forest, warped forest, soul sand valley), glowstone, quartz and gold ore, lava falls, and nether
// fortresses with blaze spawners, nether wart and loot chests.

const NETHER_X = 100000;     // the Nether's origin (its x 0) in world blocks
const NETHER_EDGE = 50000;   // from this world x on, the land is the Nether
const WORLD_EDGE = 48000;    // the overworld ends here (an invisible wall), well before the Nether
const NETHER_SEA = 31;       // lava sea level
const NB_WASTES = 0, NB_CRIMSON = 1, NB_WARPED = 2, NB_SOUL = 3;
const NETHER_BIOMES = ['X더 황무지', '진홍빛 숲', '뒤틀린 숲', 'X혼 모래 골짜기'];
const NETHER_FOG = [[0.2, 0.035, 0.03], [0.2, 0.02, 0.016], [0.09, 0.03, 0.1], [0.09, 0.22, 0.21]];

function inNether(x) { return x >= NETHER_EDGE; }
// the x coordinate a player sees (the Nether and the End count from their own origins)
function shownX(x) { return x - dimOrigin(x); }

// a huge crimson or warped fungus growing from (x, y, z) up: a stem and a hat of wart blocks with shroomlights.
// get/set read and write blocks (world generation clips them to its chunk). Returns false when there's no room.
function growHugeFungus(get, set, x, y, z, warped, rng) {
  const stem = warped ? B.WARPED_STEM : B.CRIMSON_STEM, wart = warped ? B.WARPED_WART : B.WART_BLOCK;
  let h = 4 + Math.floor(rng() * 8);
  if (rng() < 0.08) h += 5;   // a few giants
  for (let k = 1; k <= h + 2; k++) {
    if (get(x, y + k, z) === B.AIR) continue;
    if (k < 6) return false;
    h = k - 2; break;
  }
  for (let k = 0; k < h; k++) set(x, y + k, z, stem);
  const top = y + h - 1, r = h >= 8 ? 3 : 2, capH = Math.min(h - 1, r + 1);
  for (let ly = top - capH + 1; ly <= top + 1; ly++) {
    const rad = ly === top + 1 ? r - 1 : r;
    for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
      if (Math.abs(dx) === rad && Math.abs(dz) === rad) continue;
      const edge = Math.abs(dx) === rad || Math.abs(dz) === rad;
      if (ly < top && !edge) continue;   // hollow under the hat
      if (get(x + dx, ly, z + dz) !== B.AIR) continue;
      set(x + dx, ly, z + dz, rng() < 0.08 ? B.SHROOMLIGHT : wart);
      // a ragged fringe hanging from the rim
      if (ly === top - capH + 1 && edge && rng() < 0.35) {
        for (let k = 1; k <= 1 + Math.floor(rng() * 2); k++) if (get(x + dx, ly - k, z + dz) === B.AIR) set(x + dx, ly - k, z + dz, wart);
      }
    }
  }
  return true;
}

// ======================================================================
const FREGION = 320;        // at most one fortress per 320 x 320 block region
const F_RADIUS = 100;       // nothing of a fortress is further than this from its centre
const F_NODE = { cross: 7, blaze: 7, chest: 7, wart: 11 };

class NetherGen {
  constructor(world) {
    const s = world.seed;
    this.world = world; this.seed = s;
    this.nA = new SimplexNoise(s + 101); this.nB = new SimplexNoise(s + 102); this.nC = new SimplexNoise(s + 103);
    this.nVeg = new SimplexNoise(s + 104); this.nSoul = new SimplexNoise(s + 105); this.nPatch = new SimplexNoise(s + 106);
    this.forts = new Map();
  }

  biome(x, z) {
    const lx = x - NETHER_X;
    if (fbm2(this.nSoul, lx / 210, z / 210, 2) > 0.3) return NB_SOUL;
    const v = fbm2(this.nVeg, lx / 230, z / 230, 2);
    return v > 0.26 ? NB_CRIMSON : v < -0.3 ? NB_WARPED : NB_WASTES;
  }

  biomeName(x, z) { return NETHER_BIOMES[this.biome(x, z)] + (this.fortressAt(x, null, z) ? ' (X더 요새)' : ''); }

  // fog colour around (x, z): the biomes' colours blended over a few blocks
  fogColor(x, z) {
    const out = [0, 0, 0];
    for (const [dx, dz] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) {
      const c = NETHER_FOG[this.biome(x + dx, z + dz)];
      out[0] += c[0] / 5; out[1] += c[1] / 5; out[2] += c[2] / 5;
    }
    return out;
  }

  generate(chunk) {
    const bx = chunk.cx * CS, bz = chunk.cz * CS;
    const rng = mulberry32(hash3i(this.seed, chunk.cx, 4441, chunk.cz));
    const biomes = new Uint8Array(256);
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) biomes[z * 16 + x] = this.biome(bx + x, bz + z);
    this.terrain(chunk, bx, bz, rng);
    this.surface(chunk, bx, bz, biomes);
    this.ores(chunk, rng);
    this.glowstone(chunk, rng, biomes);
    this.springs(chunk, rng);
    this.plants(chunk, bx, bz, biomes, rng);
    this.buildFortresses(chunk);
    chunk.maxY = CH - 1;
  }

  // caverns: 3D noise (sampled on a coarse grid, trilinear interpolated) that turns solid towards the floor and the roof;
  // open space below the sea level is lava
  terrain(chunk, bx, bz, rng) {
    const b = chunk.blocks, GX = 5, GY = 33, N = new Float32Array(GX * GX * GY);
    for (let gy = 0; gy < GY; gy++) {
      const wy = gy * 4;
      let bias = -0.25;
      if (wy < 36) bias += Math.pow((36 - wy) / 36, 1.5) * 1.6;
      if (wy > 96) bias += Math.pow(Math.min(1, (wy - 96) / 31), 1.5) * 2.2;
      for (let gz = 0; gz < GX; gz++) for (let gx = 0; gx < GX; gx++) {
        const wx = bx + gx * 4 - NETHER_X, wz = bz + gz * 4;
        N[(gy * GX + gz) * GX + gx] = this.nA.noise3D(wx / 84, wy / 46, wz / 84) * 0.95 + this.nB.noise3D(wx / 30, wy / 20, wz / 30) * 0.42 +
          this.nC.noise3D(wx / 12, wy / 9, wz / 12) * 0.12 + bias;
      }
    }
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const gx = x >> 2, gz = z >> 2, tx = (x & 3) / 4, tz = (z & 3) / 4;
      for (let y = 0; y < CH; y++) {
        let id;
        if (y === 0 || y === CH - 1) id = B.BEDROCK;
        else if (y <= 4 && rng() < (5 - y) * 0.2) id = B.BEDROCK;
        else if (y >= CH - 5 && rng() < (y - (CH - 6)) * 0.2) id = B.BEDROCK;
        else {
          const gy = y >> 2, ty = (y & 3) / 4;
          const i000 = (gy * GX + gz) * GX + gx, i100 = i000 + 1, i001 = i000 + GX, i101 = i001 + 1;
          const i010 = i000 + GX * GX, i110 = i010 + 1, i011 = i010 + GX, i111 = i011 + 1;
          const a = N[i000] + (N[i100] - N[i000]) * tx, c = N[i001] + (N[i101] - N[i001]) * tx;
          const d = N[i010] + (N[i110] - N[i010]) * tx, e = N[i011] + (N[i111] - N[i011]) * tx;
          const lo = a + (c - a) * tz, hi = d + (e - d) * tz;
          id = lo + (hi - lo) * ty > 0 ? B.NETHERRACK : y <= NETHER_SEA ? B.LAVA : B.AIR;
        }
        b[bidx(x, y, z)] = id;
      }
    }
  }

  // the top of every floor: nylium in the forests, soul sand and soul soil in the valleys, soul sand and gravel
  // beaches by the lava sea in the wastes
  surface(chunk, bx, bz, biomes) {
    const b = chunk.blocks;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const bi = biomes[z * 16 + x], wx = bx + x - NETHER_X, wz = bz + z;
      const patch = this.nPatch.noise2D(wx / 11, wz / 11);
      for (let y = CH - 6; y > 1; y--) {
        const k = bidx(x, y, z);
        if (b[k] !== B.NETHERRACK || b[k + 256] !== B.AIR) continue;
        if (bi === NB_CRIMSON) b[k] = B.CRIMSON_NYLIUM;
        else if (bi === NB_WARPED) b[k] = B.WARPED_NYLIUM;
        else if (bi === NB_SOUL) {
          const top = patch > -0.1 ? B.SOUL_SAND : B.SOUL_SOIL, depth = 1 + (hash3i(this.seed, wx, y, wz) & 1) + (Math.abs(patch) > 0.45 ? 1 : 0);
          for (let d = 0; d < depth && y - d > 1; d++) if (b[k - d * 256] === B.NETHERRACK) b[k - d * 256] = top;
        } else if (y >= NETHER_SEA - 2 && y <= NETHER_SEA + 4) {
          const id = patch > 0.3 ? B.SOUL_SAND : patch < -0.38 ? B.GRAVEL : 0;
          if (id) for (let d = 0; d < 2; d++) if (b[k - d * 256] === B.NETHERRACK) b[k - d * 256] = id;
        }
      }
    }
  }

  ores(chunk, rng) {
    const b = chunk.blocks;
    const vein = (id, count, size, ymin, ymax) => {
      for (let i = 0; i < count; i++) {
        let x = rng() * 16 | 0, y = ymin + (rng() * (ymax - ymin) | 0), z = rng() * 16 | 0;
        for (let j = 0; j < size; j++) {
          if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < CH) {
            const k = bidx(x, y, z);
            if (b[k] === B.NETHERRACK) b[k] = id;
          }
          const r = rng() * 3 | 0, s = rng() < 0.5 ? -1 : 1;
          if (r === 0) x += s; else if (r === 1) y += s; else z += s;
        }
      }
    };
    vein(B.QUARTZ_ORE, 12, 9, 10, 117);
    vein(B.NETHER_GOLD_ORE, 7, 6, 10, 117);
    vein(B.MAGMA, 3, 12, NETHER_SEA - 5, NETHER_SEA + 4);
  }

  // glowstone grows down from the roof in branching clusters (a new block touches exactly one other)
  glowstone(chunk, rng, biomes) {
    const b = chunk.blocks, warm = biomes[136] === NB_WASTES || biomes[136] === NB_SOUL;
    const n = (warm ? 5 : 2) + (rng() * 5 | 0);
    for (let a = 0; a < n; a++) {
      const x = 2 + (rng() * 12 | 0), z = 2 + (rng() * 12 | 0);
      let y = 40 + (rng() * 70 | 0);
      while (y < CH - 6 && !(b[bidx(x, y, z)] === B.AIR && b[bidx(x, y + 1, z)] === B.NETHERRACK)) y++;
      if (y >= CH - 6) continue;
      b[bidx(x, y, z)] = B.GLOWSTONE;
      const tries = 40 + (rng() * 90 | 0);
      for (let t = 0; t < tries; t++) {
        const px = x + (rng() * 7 | 0) - 3, py = y - (rng() * 8 | 0), pz = z + (rng() * 7 | 0) - 3;
        if (px < 0 || px > 15 || pz < 0 || pz > 15 || py < 2) continue;
        const k = bidx(px, py, pz);
        if (b[k] !== B.AIR) continue;
        let nb = 0;
        if (px < 15 && b[k + 1] === B.GLOWSTONE) nb++;
        if (px > 0 && b[k - 1] === B.GLOWSTONE) nb++;
        if (pz < 15 && b[k + 16] === B.GLOWSTONE) nb++;
        if (pz > 0 && b[k - 16] === B.GLOWSTONE) nb++;
        if (b[k + 256] === B.GLOWSTONE) nb++;
        if (b[k - 256] === B.GLOWSTONE) nb++;
        if (nb === 1) b[k] = B.GLOWSTONE;
      }
    }
  }

  // lava falls: a source in a wall, already pouring down (as the fluid rules would make it) and spreading at the bottom
  springs(chunk, rng) {
    const b = chunk.blocks;
    for (let a = 0; a < 8; a++) {
      const x = 2 + (rng() * 12 | 0), y = 36 + (rng() * 80 | 0), z = 2 + (rng() * 12 | 0);
      if (b[bidx(x, y, z)] !== B.NETHERRACK || b[bidx(x, y + 1, z)] !== B.NETHERRACK || b[bidx(x, y - 1, z)] !== B.NETHERRACK) continue;
      let open = -1, n = 0;
      for (let f = 0; f < 4; f++) if (b[bidx(x + FACE_DIRS[f][0], y, z + FACE_DIRS[f][1])] === B.AIR) { open = f; n++; }
      if (n !== 1) continue;
      b[bidx(x, y, z)] = B.LAVA;
      const fx = x + FACE_DIRS[open][0], fz = z + FACE_DIRS[open][1];
      b[bidx(fx, y, fz)] = B.LAVA_FLOW;
      let fy = y - 1;
      while (fy > 1 && b[bidx(fx, fy, fz)] === B.AIR) { b[bidx(fx, fy, fz)] = B.LAVA_FALL; fy--; }
      if (fy === y - 1 || !B_OPAQUE[b[bidx(fx, fy, fz)]]) continue;
      const ly = fy + 1;
      for (let r = 1; r <= 3; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) + Math.abs(dz) !== r) continue;
        const cx = fx + dx, cz = fz + dz;
        if (cx < 0 || cx > 15 || cz < 0 || cz > 15) continue;
        if (b[bidx(cx, ly, cz)] === B.AIR && B_OPAQUE[b[bidx(cx, ly - 1, cz)]]) b[bidx(cx, ly, cz)] = B.LAVA_FLOW + r - 1;
      }
    }
  }

  // fires and mushrooms in the wastes, soul fire in the valleys, roots, fungi and huge fungi in the forests
  plants(chunk, bx, bz, biomes, rng) {
    const b = chunk.blocks;
    const get = (x, y, z) => (x < 0 || x > 15 || z < 0 || z > 15 || y < 1 || y >= CH - 1 ? -1 : b[bidx(x, y, z)]);
    const set = (x, y, z, id) => { if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < CH - 1) b[bidx(x, y, z)] = id; };
    // huge fungi, kept inside the chunk
    const ci = biomes[136];
    if (ci === NB_CRIMSON || ci === NB_WARPED) {
      const nylium = ci === NB_CRIMSON ? B.CRIMSON_NYLIUM : B.WARPED_NYLIUM;
      for (let t = 0; t < 8; t++) {
        const x = 3 + (rng() * 10 | 0), z = 3 + (rng() * 10 | 0), floors = [];
        for (let y = CH - 8; y > NETHER_SEA; y--) if (b[bidx(x, y, z)] === nylium && b[bidx(x, y + 1, z)] === B.AIR) floors.push(y);
        if (!floors.length) continue;
        growHugeFungus(get, set, x, floors[rng() * floors.length | 0] + 1, z, ci === NB_WARPED, rng);
      }
    }
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const bi = biomes[z * 16 + x];
      for (let y = CH - 6; y > NETHER_SEA; y--) {
        const k = bidx(x, y, z), g = b[k];
        if (!B_OPAQUE[g] || g === B.BEDROCK || b[k + 256] !== B.AIR) continue;
        const r = (hash3i(this.seed, bx + x, y * 7 + 3, bz + z) % 10000) / 10000;
        let id = 0;
        if (g === B.NETHERRACK && bi === NB_WASTES) id = r < 0.009 ? B.FIRE : r < 0.015 ? (r < 0.012 ? B.MUSHROOM_BROWN : B.MUSHROOM_RED) : 0;
        else if (g === B.SOUL_SAND || g === B.SOUL_SOIL) id = bi === NB_SOUL && r < 0.012 ? B.SOUL_FIRE : 0;
        else if (g === B.CRIMSON_NYLIUM) id = r < 0.11 ? B.CRIMSON_ROOTS : r < 0.125 ? B.CRIMSON_FUNGUS : 0;
        else if (g === B.WARPED_NYLIUM) id = r < 0.13 ? B.WARPED_ROOTS : r < 0.145 ? B.WARPED_FUNGUS : 0;
        if (!id) continue;
        b[k + 256] = id;
        if (BLOCKS[id].tick) chunk.ticks.add(k + 256);
      }
    }
  }

  // ---------- nether fortresses ----------
  fortress(rx, rz) {
    const k = rx + ',' + rz;
    if (!this.forts.has(k)) this.forts.set(k, this.planFortress(rx, rz));
    return this.forts.get(k);
  }

  fortressesNear(x0, z0, x1, z1) {
    const out = [];
    for (let rz = Math.floor((z0 - F_RADIUS) / FREGION); rz <= Math.floor((z1 + F_RADIUS) / FREGION); rz++)
      for (let rx = Math.floor((x0 - F_RADIUS) / FREGION); rx <= Math.floor((x1 + F_RADIUS) / FREGION); rx++) {
        const f = this.fortress(rx, rz);
        if (f && f.x0 <= x1 && f.x1 >= x0 && f.z0 <= z1 && f.z1 >= z0) out.push(f);
      }
    return out;
  }

  // the fortress piece at (x, y, z) (y null: any height), if any — monsters of the fortress spawn there
  fortressAt(x, y, z) {
    for (const f of this.fortressesNear(x, z, x, z)) for (const p of f.pieces) {
      if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
      if (y === null || y === undefined || (y >= f.y - 8 && y <= f.y + 9)) return f;
    }
    return null;
  }

  locateFortress(x, z, rings = 6) {
    const rx = Math.floor(x / FREGION), rz = Math.floor(z / FREGION);
    let best = null, bd = Infinity;
    for (let r = 0; r <= rings; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const f = this.fortress(rx + dx, rz + dz);
        if (!f) continue;
        const d = Math.hypot(f.x - x, f.z - z);
        if (d < bd) { bd = d; best = f; }
      }
      if (best && bd < r * FREGION) break;
    }
    return best ? { x: best.x, y: best.y + 1, z: best.z, dist: Math.round(bd) } : null;
  }

  // crossings joined by open bridges and closed corridors, with blaze platforms, a nether wart garden and
  // chest rooms at the ends. Depends only on the seed, so every chunk builds its own part.
  planFortress(rx, rz) {
    const rng = mulberry32(hash3i(this.seed, rx, 9907, rz));
    if (rng() < 0.3) return null;
    const cx = rx * FREGION + 100 + Math.floor(rng() * (FREGION - 200)), cz = rz * FREGION + 100 + Math.floor(rng() * (FREGION - 200));
    if (!inNether(cx - F_RADIUS)) return null;
    const f = { x: cx, z: cz, y: 46 + Math.floor(rng() * 16), pieces: [], x0: cx, x1: cx, z0: cz, z1: cz };
    const add = p => {
      f.pieces.push(p);
      f.x0 = Math.min(f.x0, p.x0); f.x1 = Math.max(f.x1, p.x1); f.z0 = Math.min(f.z0, p.z0); f.z1 = Math.max(f.z1, p.z1);
      return p;
    };
    const hits = (x0, z0, x1, z1, skip) => f.pieces.some(p => p !== skip && x0 <= p.x1 && x1 >= p.x0 && z0 <= p.z1 && z1 >= p.z0);
    const node = (kind, x, z) => { const h = (F_NODE[kind] - 1) / 2; return { kind, x, z, x0: x - h, x1: x + h, z0: z - h, z1: z + h, links: [] }; };
    const root = add(node('cross', cx, cz));
    const queue = [[root, 0]];
    let blazes = 0, warts = 0;
    while (queue.length) {
      const [n, depth] = queue.shift();
      for (let dir = 0; dir < 4; dir++) {
        if (n.links.includes(dir) || (depth > 0 && rng() < 0.3)) continue;
        let nk;
        const r = rng();
        if (depth >= 3) nk = blazes < 2 || r < 0.5 ? 'blaze' : 'chest';
        else nk = r < 0.45 ? 'cross' : r < 0.65 ? 'blaze' : r < 0.8 && !warts ? 'wart' : 'chest';
        const L = 9 + Math.floor(rng() * 14), [dx, dz] = FACE_DIRS[dir];
        const hn = (F_NODE[n.kind] - 1) / 2, hm = (F_NODE[nk] - 1) / 2;
        const sx = n.x + dx * (hn + 1), sz = n.z + dz * (hn + 1), ex = n.x + dx * (hn + L), ez = n.z + dz * (hn + L);
        const mx = n.x + dx * (hn + L + 1 + hm), mz = n.z + dz * (hn + L + 1 + hm);
        const c = dx ? { x0: Math.min(sx, ex), x1: Math.max(sx, ex), z0: sz - 2, z1: sz + 2 } : { x0: sx - 2, x1: sx + 2, z0: Math.min(sz, ez), z1: Math.max(sz, ez) };
        const m = node(nk, mx, mz);
        if (Math.max(Math.abs(m.x0 - cx), Math.abs(m.x1 - cx), Math.abs(m.z0 - cz), Math.abs(m.z1 - cz)) > F_RADIUS - 4) continue;
        if (hits(c.x0, c.z0, c.x1, c.z1, n) || hits(m.x0 - 1, m.z0 - 1, m.x1 + 1, m.z1 + 1, null)) continue;
        add(Object.assign(c, { kind: rng() < 0.55 ? 'bridge' : 'hall', axis: dx ? 'x' : 'z' }));
        n.links.push(dir); m.links.push((dir + 2) & 3);
        add(m);
        if (nk === 'blaze') blazes++;
        if (nk === 'wart') warts++;
        if (nk === 'cross') queue.push([m, depth + 1]);
      }
    }
    // every fortress has a blaze spawner somewhere
    if (!blazes) { const c = f.pieces.find(p => p.kind === 'chest' || (p.kind === 'cross' && p !== root)); if (c) c.kind = 'blaze'; }
    return f;
  }

  buildFortresses(chunk) {
    const x0 = chunk.cx * CS, z0 = chunk.cz * CS;
    for (const f of this.fortressesNear(x0, z0, x0 + 15, z0 + 15)) {
      for (const p of f.pieces) {
        if (p.x1 < x0 - 1 || p.x0 > x0 + 16 || p.z1 < z0 - 1 || p.z0 > z0 + 16) continue;
        this.buildPiece(chunk, f, p);
      }
    }
  }

  buildPiece(chunk, f, p) {
    const b = chunk.blocks, X0 = chunk.cx * CS, Z0 = chunk.cz * CS, y0 = f.y;
    const inC = (x, z) => x >= X0 && x < X0 + 16 && z >= Z0 && z < Z0 + 16;
    const put = (x, y, z, id) => {
      if (!inC(x, z) || y < 1 || y >= CH - 1) return;
      const k = bidx(x - X0, y, z - Z0);
      b[k] = id;
      if (id && BLOCKS[id].tick) chunk.ticks.add(k);
    };
    const get = (x, y, z) => (inC(x, z) ? b[bidx(x - X0, y, z - Z0)] : -1);
    // a support column from below the deck down to the ground (through lava)
    const pillar = (x, z, top) => {
      if (!inC(x, z)) return;
      for (let y = top; y > 1; y--) {
        const g = get(x, y, z);
        if (g !== B.AIR && !B_LIQ[g] && !(BLOCKS[g] && BLOCKS[g].replaceable) && g !== B.FIRE) break;
        put(x, y, z, B.NETHER_BRICKS);
      }
    };
    const NB = B.NETHER_BRICKS, FN = B.NETHER_FENCE, A = B.AIR;
    const hr = (x, z) => (hash3i(this.seed, x, y0, z) % 1000) / 1000;
    if (p.kind === 'bridge' || p.kind === 'hall') {
      const along = p.axis === 'x';
      const a0 = along ? p.x0 : p.z0, a1 = along ? p.x1 : p.z1, c = along ? (p.z0 + p.z1) / 2 : (p.x0 + p.x1) / 2;
      for (let a = a0; a <= a1; a++) for (let w = -2; w <= 2; w++) {
        const x = along ? a : c + w, z = along ? c + w : a;
        if (!inC(x, z)) continue;
        const edge = Math.abs(w) === 2;
        put(x, y0, z, NB);
        if (p.kind === 'bridge') {
          if (edge || w === 0) put(x, y0 - 1, z, NB);
          for (let h = 1; h <= 4; h++) put(x, y0 + h, z, h === 1 && edge ? FN : A);
          if (edge && (a - a0) % 6 === 3) pillar(x, z, y0 - 2);
        } else {
          put(x, y0 - 1, z, NB);
          for (let h = 1; h <= 4; h++) put(x, y0 + h, z, h === 4 || edge ? (edge && h === 2 && (a - a0) % 3 === 1 ? FN : NB) : A);
          if (edge && (a - a0) % 6 === 3) pillar(x, z, y0 - 2);
        }
      }
      return;
    }
    // nodes: a square deck; the sides that lead somewhere are open in the middle (the corridors are 5 wide)
    const h = (F_NODE[p.kind] - 1) / 2, cx = p.x, cz = p.z;
    const sideOf = (dx, dz) => (dz === -h ? 0 : dx === h ? 1 : dz === h ? 2 : dx === -h ? 3 : -1);
    const open = (dx, dz) => {
      const s = sideOf(dx, dz);
      if (s < 0) return false;
      const along = s === 0 || s === 2 ? dx : dz;
      return p.links.includes(s) && Math.abs(along) <= 2;
    };
    const enclosed = p.kind === 'wart' || p.kind === 'chest';
    const H = p.kind === 'wart' ? 6 : enclosed ? 5 : 6;
    for (let dz = -h; dz <= h; dz++) for (let dx = -h; dx <= h; dx++) {
      const x = cx + dx, z = cz + dz;
      if (!inC(x, z)) continue;
      const rim = Math.abs(dx) === h || Math.abs(dz) === h, corner = Math.abs(dx) === h && Math.abs(dz) === h;
      put(x, y0, z, NB);
      put(x, y0 - 1, z, NB);
      for (let k = 1; k <= H; k++) {
        let id = A;
        if (enclosed) {
          if (k === H) id = NB;
          else if (rim) id = open(dx, dz) && k <= 3 ? A : (k === 3 && !corner && (dx + dz) % 2 === 0 ? FN : NB);
        } else if (rim && k === 1 && !open(dx, dz)) id = FN;
        put(x, y0 + k, z, id);
      }
      if (corner) pillar(x, z, y0 - 2);
    }
    if (!enclosed) { pillar(cx, cz, y0 - 2); }
    if (p.kind === 'blaze') {
      // a raised step in the middle with the spawner on top, stairs up on every side
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) put(cx + dx, y0 + 1, cz + dz, NB);
      put(cx, y0 + 2, cz, B.BLAZE_SPAWNER);
      for (let s = 0; s < 4; s++) put(cx + FACE_DIRS[s][0] * 2, y0 + 1, cz + FACE_DIRS[s][1] * 2, B.NETHER_STAIRS + ((s + 2) & 3));
    } else if (p.kind === 'wart') {
      // two beds of soul sand with nether wart, and a glowing lamp hanging in the middle
      for (let dz = -3; dz <= 3; dz++) for (const dx of [-3, -2, 2, 3]) {
        put(cx + dx, y0, cz + dz, B.SOUL_SAND);
        put(cx + dx, y0 + 1, cz + dz, B.NETHER_WART0 + Math.floor(hr(cx + dx, cz + dz) * 4));
      }
      put(cx, y0 + H - 1, cz, B.GLOWSTONE);
    } else if (p.kind === 'chest') {
      // chests against the far wall, fronts towards the way in
      const back = p.links[0] !== undefined ? p.links[0] : 0, far = (back + 2) & 3;
      const [fx, fz] = FACE_DIRS[far], [sx, sz] = FACE_DIRS[(far + 1) & 3];
      const n = hr(cx, cz) < 0.5 ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const o = n === 1 ? 0 : i === 0 ? -1 : 1;
        put(cx + fx * (h - 1) + sx * o, y0 + 1, cz + fz * (h - 1) + sz * o, B.CHEST + back);
      }
      put(cx - fx * 0, y0 + H - 1, cz, B.GLOWSTONE);
    }
  }
}

// ======================================================================
// Nether portals: lighting them, breaking them, and travelling through them
class Portals {
  constructor(game) {
    this.game = game;
    this.list = new Map();   // "x,y,z" of a portal's lowest corner -> { x, y, z, a }: where travellers can come out
    this.checks = [];        // blocks that changed next to portals: are they still whole?
    this.building = false;
  }

  load(arr) {
    this.list.clear(); this.checks = [];
    if (Array.isArray(arr)) for (const p of arr) if (Array.isArray(p)) this.list.set(p[0] + ',' + p[1] + ',' + p[2], { x: p[0], y: p[1], z: p[2], a: p[3] | 0 });
  }
  toJSON() { return [...this.list.values()].map(p => [p.x, p.y, p.z, p.a]); }

  isPortal(x, y, z, a) { const b = this.game.world.getBlock(x, y, z); return b > 0 && !!BLOCKS[b].portal && BLOCKS[b].axis === a; }

  // a block changed (in the world's owner's game): portal blocks are remembered; next to anything else the portal
  // may be broken (checked on the next tick, not while a friend's changes are being applied)
  onChange(x, y, z, id) {
    if (id > 0 && BLOCKS[id].portal) { this.register(x, y, z, BLOCKS[id].axis); return; }
    if (!this.building) this.checks.push(x, y, z);
  }

  register(x, y, z, a) {
    const dx = a ? 0 : 1, dz = a ? 1 : 0;
    for (let k = 0; k < 24 && this.isPortal(x - dx, y, z - dz, a); k++) { x -= dx; z -= dz; }
    for (let k = 0; k < 24 && this.isPortal(x, y - 1, z, a); k++) y--;
    this.list.set(x + ',' + y + ',' + z, { x, y, z, a });
  }

  tick() {
    if (!this.checks.length) return;
    const c = this.checks, w = this.game.world;
    this.checks = [];
    for (let i = 0; i < c.length; i += 3) for (const [dx, dy, dz] of NB7) {
      if (!dx && !dy && !dz) continue;
      const x = c[i] + dx, y = c[i + 1] + dy, z = c[i + 2] + dz, b = w.getBlock(x, y, z);
      if (b > 0 && BLOCKS[b].portal && !this.whole(x, y, z, BLOCKS[b].axis)) this.collapse(x, y, z, BLOCKS[b].axis);
    }
  }

  // a portal block stays while the blocks around it in its plane are portal or obsidian
  whole(x, y, z, a) {
    const w = this.game.world, dx = a ? 0 : 1, dz = a ? 1 : 0;
    for (const [ox, oy, oz] of [[dx, 0, dz], [-dx, 0, -dz], [0, 1, 0], [0, -1, 0]]) {
      const b = w.getBlock(x + ox, y + oy, z + oz);
      if (b < 0) continue;   // not loaded: leave it
      if (b !== B.OBSIDIAN && !(BLOCKS[b] && BLOCKS[b].portal && BLOCKS[b].axis === a)) return false;
    }
    return true;
  }

  collapse(x, y, z, a) {
    const w = this.game.world, dx = a ? 0 : 1, dz = a ? 1 : 0, stack = [[x, y, z]], seen = new Set();
    let n = 0;
    while (stack.length && n < 600) {
      const [px, py, pz] = stack.pop(), k = px + ',' + py + ',' + pz;
      if (seen.has(k) || !this.isPortal(px, py, pz, a)) continue;
      seen.add(k); n++;
      w.setBlock(px, py, pz, B.AIR);
      stack.push([px + dx, py, pz + dz], [px - dx, py, pz - dz], [px, py + 1, pz], [px, py - 1, pz]);
    }
    if (n) Sound.glass(x + 0.5, y + 0.5, z + 0.5);
  }

  // fire lit at (x, y, z) inside an obsidian frame (2 to 21 wide, 3 to 21 tall) fills the frame with a portal
  tryLight(x, y, z) {
    for (const a of [0, 1]) {
      const f = this.frame(x, y, z, a);
      if (!f) continue;
      const w = this.game.world, dx = a ? 0 : 1, dz = a ? 1 : 0;
      this.building = true;
      try {
        for (let i = 0; i < f.w; i++) for (let j = 0; j < f.h; j++) w.setBlock(f.x + i * dx, f.y + j, f.z + i * dz, B.NETHER_PORTAL + a);
      } finally { this.building = false; }
      this.register(f.x, f.y, f.z, a);
      Sound.portalOpen(x + 0.5, y + 0.5, z + 0.5);
      return true;
    }
    return false;
  }

  frame(x, y, z, a) {
    const w = this.game.world, dx = a ? 0 : 1, dz = a ? 1 : 0, O = B.OBSIDIAN;
    const free = b => b === B.AIR || b === B.FIRE || b === B.SOUL_FIRE;
    const g = (x, y, z) => w.getBlock(x, y, z);
    if (!free(g(x, y, z))) return null;
    let by = y;
    while (by > y - 22 && free(g(x, by - 1, z))) by--;
    if (g(x, by - 1, z) !== O) return null;
    let lx = x, lz = z;
    for (let n = 0; n < 22 && free(g(lx - dx, by, lz - dz)); n++) { lx -= dx; lz -= dz; }
    if (g(lx - dx, by, lz - dz) !== O) return null;
    let W = 0;
    while (W < 22 && free(g(lx + W * dx, by, lz + W * dz))) W++;
    if (W < 2 || W > 21 || g(lx + W * dx, by, lz + W * dz) !== O) return null;
    let H = 0;
    while (H < 22 && free(g(lx, by + H, lz))) H++;
    if (H < 3 || H > 21) return null;
    for (let i = 0; i < W; i++) {
      const cx = lx + i * dx, cz = lz + i * dz;
      if (g(cx, by - 1, cz) !== O || g(cx, by + H, cz) !== O) return null;
      for (let j = 0; j < H; j++) if (!free(g(cx, by + j, cz))) return null;
    }
    for (let j = 0; j < H; j++) if (g(lx - dx, by + j, lz - dz) !== O || g(lx + W * dx, by + j, lz + W * dz) !== O) return null;
    return { x: lx, y: by, z: lz, w: W, h: H, a };
  }

  // where someone stepping into a portal at (x, y, z) comes out: the nearest known portal around the matching spot
  // of the other dimension (128 blocks in the overworld, 16 in the Nether, like the original), or a new one
  destination(x, y, z) {
    const g = this.game, toNether = !inNether(x);
    const tx = Math.floor(toNether ? NETHER_X + x / 8 : (x - NETHER_X) * 8), tz = Math.floor(toNether ? z / 8 : z * 8);
    const ty = Math.floor(toNether ? clamp(y, NETHER_SEA + 5, 100) : clamp(y, 4, CH - 10));
    const R = toNether ? 16 : 128;
    let best = null, bd = Infinity;
    for (const [k, p] of this.list) {
      if (inNether(p.x) !== toNether || Math.abs(p.x - tx) > R || Math.abs(p.z - tz) > R) continue;
      const d = (p.x - tx) ** 2 + (p.z - tz) ** 2 + (p.y - ty) ** 2;
      if (d >= bd) continue;
      g.ensureChunks(p.x, p.z, 0);
      const b = g.world.getBlock(p.x, p.y, p.z);
      if (!(b > 0 && BLOCKS[b].portal)) { this.list.delete(k); continue; }
      best = p; bd = d;
    }
    if (!best) best = this.build(tx, ty, tz, toNether);
    return this.arrival(best);
  }

  // the middle of the bottom of a portal, facing out of it (towards the side with room)
  arrival(p) {
    const w = this.game.world, dx = p.a ? 0 : 1, dz = p.a ? 1 : 0;
    let W = 1;
    while (W < 21 && this.isPortal(p.x + W * dx, p.y, p.z + W * dz, p.a)) W++;
    const x = p.x + (p.a ? 0.5 : W / 2), z = p.z + (p.a ? W / 2 : 0.5);
    // the side of the pane with more room
    const nx = dz, nz = dx;
    const room = s => { let n = 0; for (let j = 0; j < 2; j++) { const b = w.getBlock(Math.floor(x + nx * s), p.y + j, Math.floor(z + nz * s)); if (b === B.AIR) n++; } return n; };
    const s = room(1) >= room(-1) ? 1 : -1;
    return { x, y: p.y, z, yaw: Math.atan2(-nx * s, -nz * s) };
  }

  // a new 4 x 5 portal near (tx, ty, tz): on firm ground with room around if there is any within 16 blocks,
  // otherwise right there, with an obsidian ledge to stand on and the space around it cleared
  build(tx, ty, tz, nether) {
    const g = this.game, w = g.world;
    g.ensureChunks(tx, tz, 2);
    const yTop = nether ? CH - 8 : CH - 6, yBot = nether ? NETHER_SEA + 1 : 2;
    let found = null, fd = Infinity;
    for (let dz = -16; dz <= 16; dz++) for (let dx = -16; dx <= 16; dx++) {
      if (dx * dx + dz * dz >= fd) continue;
      const x = tx + dx, z = tz + dz;
      let air = 0;
      for (let y = yTop; y >= yBot; y--) {
        const b = w.getBlock(x, y, z);
        if (b === B.AIR) { air++; continue; }
        if (air >= 5 && b > 0 && B_SOLID[b] && B_OPAQUE[b] && !BLOCKS[b].hot) {
          const d = dx * dx + dz * dz + (y + 1 - ty) * (y + 1 - ty) * 0.25;
          if (d < fd) for (const a of [0, 1]) if (this.fits(x, y + 1, z, a)) { fd = d; found = { x, y: y + 1, z, a }; break; }
        }
        air = 0;
      }
    }
    if (!found) {
      const y = clamp(ty, nether ? NETHER_SEA + 6 : SEA + 2, nether ? 100 : CH - 12), a = 0;
      this.building = true;
      try {
        for (let n = -1; n <= 1; n++) for (let i = -1; i <= 4; i++) {
          for (let j = 0; j <= 4; j++) w.setBlock(tx + i, y + j, tz + n, B.AIR);
          if (i >= 0 && i <= 3) w.setBlock(tx + i, y - 1, tz + n, B.OBSIDIAN);
        }
      } finally { this.building = false; }
      found = { x: tx, y, z: tz, a };
    }
    return this.buildFrame(found.x, found.y, found.z, found.a);
  }

  // room for a frame standing on the ground at (x, y, z) along axis a, with a free cell in front or behind
  fits(x, y, z, a) {
    const w = this.game.world, dx = a ? 0 : 1, dz = a ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      const cx = x + i * dx, cz = z + i * dz, below = w.getBlock(cx, y - 1, cz);
      if (!(below > 0 && B_SOLID[below] && B_OPAQUE[below])) return false;
      for (let j = 0; j < 5; j++) if (w.getBlock(cx, y + j, cz) !== B.AIR) return false;
    }
    for (const s of [1, -1]) {
      let ok = true;
      for (let i = 1; i <= 2 && ok; i++) for (let j = 0; j < 2; j++) if (w.getBlock(x + i * dx + dz * s, y + j, z + i * dz + dx * s) !== B.AIR) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }

  buildFrame(x, y, z, a) {
    const w = this.game.world, dx = a ? 0 : 1, dz = a ? 1 : 0;
    this.building = true;
    try {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
        const edge = i === 0 || i === 3 || j === 0 || j === 4;
        w.setBlock(x + i * dx, y + j, z + i * dz, edge ? B.OBSIDIAN : B.NETHER_PORTAL + a);
      }
    } finally { this.building = false; }
    const p = { x: x + dx, y: y + 1, z: z + dz, a };
    this.list.set(p.x + ',' + p.y + ',' + p.z, p);
    return p;
  }
}

// ======================================================================
// Fireballs: a ghast's big one explodes and sets fires; a blaze's small one burns whatever it hits.
// A player can punch a big one back at the ghast.
class Fireball {
  constructor(game, x, y, z, dx, dy, dz, small, owner) {
    this.game = game; this.small = !!small; this.owner = owner || null;
    this.isFireball = true; this.iconId = I.FIRE_CHARGE; this.netScale = small ? 0.35 : 1;
    this.pos = new THREE.Vector3(x, y, z);
    const l = Math.hypot(dx, dy, dz) || 1, sp = small ? 18 : 14;
    this.vel = new THREE.Vector3(dx / l * sp, dy / l * sp, dz / l * sp);
    this.age = 0;
    this.mat = new THREE.SpriteMaterial({ map: iconTexture(I.FIRE_CHARGE), transparent: true, alphaTest: 0.4 });
    this.mesh = new THREE.Sprite(this.mat);
    const s = small ? 0.35 : 1;
    this.mesh.scale.set(s, s, 1);
    this.mesh.position.copy(this.pos);
    game.scene.add(this.mesh);
  }

  // a player hit it: it flies off where they look, and now it's theirs
  deflect(dir, by) {
    const sp = Math.max(16, this.vel.length() * 1.2);
    this.vel.set(dir.x * sp, dir.y * sp, dir.z * sp);
    this.owner = by; this.byPlayer = by; this.age = 0;
    Sound.hit(false);
  }

  update(dt) {
    const g = this.game, w = g.world;
    if (this.removed) return false;
    this.age += dt;
    if (this.age > 10 || !w.getChunk(Math.floor(this.pos.x) >> 4, Math.floor(this.pos.z) >> 4)) return false;
    // a trail of flame and smoke
    if (Math.random() < dt * (this.small ? 30 : 50)) {
      const r = this.small ? 0.15 : 0.4;
      g.particles.emit(this.pos.x + (Math.random() - 0.5) * r, this.pos.y + (Math.random() - 0.5) * r, this.pos.z + (Math.random() - 0.5) * r, 1, 0.5 + Math.random() * 0.4, 0.1, 0, 0.3, 0, 0.35, -1);
      if (Math.random() < 0.5) g.particles.emit(this.pos.x, this.pos.y, this.pos.z, 0.3, 0.3, 0.3, 0, 0.6, 0, 0.6, -0.4);
    }
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.25)), h = dt / steps, rad = this.small ? 0.2 : 0.5;
    for (let s = 0; s < steps; s++) {
      const nx = this.pos.x + this.vel.x * h, ny = this.pos.y + this.vel.y * h, nz = this.pos.z + this.vel.z * h;
      for (const m of g.mobs.mobs) {
        if (!m.alive || m === this.owner || (this.small && m.type === 'blaze')) continue;
        if (mobHit(m, nx, ny, nz, rad)) {
          if (m.def.enderman) { m.dodge(); continue; }
          this.impact(nx, ny, nz, m); return false;
        }
      }
      for (const pl of g.allPlayers()) {
        if (pl === this.owner || !pl.targetable || (g.bw && g.bw.sameTeam(g.bw.nameOf(pl), g.bw.nameOf(this.owner)))) continue;
        if (Math.abs(nx - pl.pos.x) < 0.3 + rad && Math.abs(nz - pl.pos.z) < 0.3 + rad && ny > pl.pos.y - rad && ny < pl.pos.y + P_H + rad) { this.impact(nx, ny, nz, pl); return false; }
      }
      const b = w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
      if (b > 0 && (B_SOLID[b] || B_LIQ[b])) { this.impact(this.pos.x, this.pos.y, this.pos.z, null); return false; }
      this.pos.set(nx, ny, nz);
    }
    this.mesh.position.copy(this.pos);
    return true;
  }

  impact(x, y, z, hit) {
    const g = this.game, owner = this.owner;
    const byMob = owner && owner.def ? owner : null;
    const byPlayer = this.byPlayer ? (this.byPlayer === g.player ? true : this.byPlayer) : false;
    const cause = this.small ? 'X레이즈의 화염구에 맞았습니다' : 'X스트의 화염구에 맞았습니다';
    if (hit) {
      const src = { x: x - this.vel.x, z: z - this.vel.z };
      if (hit.def) {
        // a ghast's own fireball, sent back by a player, kills it outright (like the original)
        const dmg = !this.small && byPlayer && hit.def.ghast ? 1000 : this.small ? 5 : 6;
        if (!(this.small && hit.def.fireImmune)) hit.hurt(dmg, src, 2, byPlayer, byMob);
        if (this.small && !hit.def.fireImmune) hit.fire = Math.max(hit.fire, 5);
      } else hit.damage(this.small ? 5 : 6, cause, src, 2, { type: 'projectile', by: byMob, fire: this.small ? 5 : 0 });
    }
    if (this.small) {
      // sets the block it touched alight
      if (!hit) g.placeFire(Math.floor(x), Math.floor(y), Math.floor(z));
      g.worldFx('smoke', x, y, z);
    } else explode(g, x, y, z, 1, 'ghast', { fire: true, byPlayer });
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// ======================================================================
// Bartering: a piglin given a gold ingot looks at it for a while, then throws one of these back
// [item, min, max, weight] (the original's table, with the items this game has)
const BARTER = [
  [B.SOUL_SAND, 2, 8, 40], [I.NETHER_BRICK, 2, 8, 40], [B.GRAVEL, 8, 16, 40], [I.LEATHER, 2, 4, 40], [B.OBSIDIAN, 1, 1, 40],
  [I.FIRE_CHARGE, 1, 1, 40], [I.STRING, 3, 9, 20], [I.QUARTZ, 5, 12, 20], [I.GLOWSTONE_DUST, 2, 5, 20], [I.MAGMA_CREAM, 1, 3, 10],
  ['book', 1, 1, 5], ['boots', 1, 1, 8],
];
function barterLoot() {
  let tot = 0;
  for (const e of BARTER) tot += e[3];
  let r = Math.random() * tot, e = BARTER[0];
  for (const it of BARTER) { r -= it[3]; if (r <= 0) { e = it; break; } }
  if (e[0] === 'book') return enchantedStack(I.BOOK, 30, true);
  if (e[0] === 'boots') return enchantedStack(I.ARMOR + 3 * 4 + 3, 10, false);
  return { id: e[0], count: rnd(e[1], e[2]) };
}
