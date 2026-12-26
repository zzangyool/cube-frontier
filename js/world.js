'use strict';
// ===== World: chunk storage + procedural terrain =====

const CS = 16;          // chunk size (x,z)
const CH = 128;         // world height
const SEA = 54;         // sea level
const CHUNK_VOL = CS * CS * CH;
// world generation version, saved with each world: 1 = the first terrain; 2 = deserts, abandoned mines and bigger caves.
// A world keeps the version it was made with, so land already explored never changes under the player.
const GEN_VERSION = 2;

function bidx(x, y, z) { return x | (z << 4) | (y << 8); }
function ckey(cx, cz) { return ((cx + 32768) << 16) | ((cz + 32768) & 0xffff); }

class Chunk {
  constructor(cx, cz) {
    this.cx = cx; this.cz = cz;
    this.key = ckey(cx, cz);
    this.blocks = new Uint8Array(CHUNK_VOL);
    this.light = null;      // (sky<<4)|blk, filled by mesher
    this.maxY = 0;          // highest non-air y
    this.dirty = true;
    this.meshed = false;
    this.meshOpaque = null;
    this.meshTrans = null;
    this.ticks = new Set();   // block indices of blocks that act over time (crops, sugar cane, spawners, enchanting tables)
  }
}

class World {
  constructor(seed, mods, gen) {
    this.seed = seed >>> 0;
    this.gen = gen || 1;
    this.template = null;   // a made map instead of generated land (js/bedwars.js): { generate(chunk) }
    const s = this.seed;
    this.nCont = new SimplexNoise(s);
    this.nDetail = new SimplexNoise(s + 1);
    this.nEro = new SimplexNoise(s + 2);
    this.nRiver = new SimplexNoise(s + 3);
    this.nForest = new SimplexNoise(s + 4);
    this.nCave1 = new SimplexNoise(s + 5);
    this.nCave2 = new SimplexNoise(s + 6);
    this.nCave3 = new SimplexNoise(s + 7);
    this.nMisc = new SimplexNoise(s + 8);
    this.nHeat = new SimplexNoise(s + 9);    // gen 2: hot and dry where high (deserts)
    this.nDune = new SimplexNoise(s + 10);   // gen 2: dune ridges
    this.nCave4 = new SimplexNoise(s + 11);  // gen 2: a second, finer tunnel network
    this.nCave5 = new SimplexNoise(s + 12);
    this.nPillar = new SimplexNoise(s + 13); // gen 2: stone pillars left standing in big caverns
    this.chunks = new Map();
    this.mods = mods || new Map();   // "cx,cz" -> Map(idx -> id)
    this.urgent = new Set();         // chunks to remesh ASAP
    this._last = null;
    this.villages = new VillageGen(this);
    this.nether = new NetherGen(this);
    this.end = new EndGen(this);
    this.strongholds = new StrongholdGen(this);
    this.caves = new CaveCarver(this);
    this.mineshafts = new MineshaftGen(this);
    this.deserts = new DesertGen(this);
  }

  getChunk(cx, cz) {
    const l = this._last;
    if (l && l.cx === cx && l.cz === cz) return l;
    const c = this.chunks.get(ckey(cx, cz));
    if (c) this._last = c;
    return c;
  }

  getBlock(x, y, z) {
    if (y < 0) return x <= END_EDGE || this.template ? B.AIR : B.BEDROCK;   // under the End (and a made map) there's only the void
    if (y >= CH) return B.AIR;
    const c = this.getChunk(x >> 4, z >> 4);
    if (!c) return -1;
    return c.blocks[(x & 15) | ((z & 15) << 4) | (y << 8)];
  }

  // Missing chunks count as solid so the player never falls into unloaded space
  isSolid(x, y, z) {
    const b = this.getBlock(x, y, z);
    return b < 0 ? true : B_SOLID[b] === 1;
  }

  getLight(x, y, z) {
    if (y >= CH) return 0xf0;
    if (y < 0) return 0;
    const c = this.getChunk(x >> 4, z >> 4);
    if (!c || !c.light) return 0xf0;
    return c.light[(x & 15) | ((z & 15) << 4) | (y << 8)];
  }

  setBlock(x, y, z, id) {
    if (y < 0 || y >= CH) return false;
    const cx = x >> 4, cz = z >> 4;
    const c = this.getChunk(cx, cz);
    if (!c) return false;
    const lx = x & 15, lz = z & 15, i = bidx(lx, y, lz);
    if (c.blocks[i] === id) return false;
    c.blocks[i] = id;
    const sk = cx + ',' + cz;
    let m = this.mods.get(sk);
    if (!m) { m = new Map(); this.mods.set(sk, m); }
    m.set(i, id);
    if (id !== B.AIR && y > c.maxY) c.maxY = y;
    if (id > 0 && BLOCKS[id].tick) c.ticks.add(i);
    c.dirty = true; c.lightStale = true;
    this.urgent.add(c);
    // neighbours: faces on borders need a fast update, light changes a lazy one
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const n = this.getChunk(cx + dx, cz + dz);
      if (!n) continue;
      n.dirty = true; n.lightStale = true;
      const nearX = dx === 0 || (dx < 0 ? lx <= 1 : lx >= 14);
      const nearZ = dz === 0 || (dz < 0 ? lz <= 1 : lz >= 14);
      if (nearX && nearZ) this.urgent.add(n);
    }
    if (this.onSet) this.onSet(x, y, z, id);   // LAN: share the change
    if (this.onChange) this.onChange(x, y, z, id);   // fluids nearby may flow
    return true;
  }

  // was this block made by world generation (not placed or changed by a player)?
  isNatural(x, y, z) {
    const m = this.mods.get((x >> 4) + ',' + (z >> 4));
    return !m || !m.has(bidx(x & 15, y, z & 15));
  }

  // apply a change that came from another player: chunks that aren't loaded here only record it
  setBlockAnywhere(x, y, z, id) {
    if (y < 0 || y >= CH) return false;
    if (this.getChunk(x >> 4, z >> 4)) return this.setBlock(x, y, z, id);
    const sk = (x >> 4) + ',' + (z >> 4);
    let m = this.mods.get(sk);
    if (!m) { m = new Map(); this.mods.set(sk, m); }
    m.set(bidx(x & 15, y, z & 15), id);
    return true;
  }

  // open or close the door at (x,y,z) (either half). Returns false if there is no door there.
  setDoor(x, y, z, open) {
    let b = this.getBlock(x, y, z);
    if (b <= 0 || !B_DOOR[b]) return false;
    if (BLOCKS[b].door.top) { y--; b = this.getBlock(x, y, z); if (b <= 0 || !B_DOOR[b]) return false; }
    const d = BLOCKS[b], f = d.facing;
    if (open === undefined) open = !d.door.open;
    if (!!d.door.open === !!open) return true;
    this.setBlock(x, y, z, doorId(f, open, false));
    if (B_DOOR[this.getBlock(x, y + 1, z)]) this.setBlock(x, y + 1, z, doorId(f, open, true));
    return true;
  }

  // collision: is the cell solid, and how high is its top (1 for full blocks, 0.5 for slabs)?
  // Unloaded space counts as solid. `doors`: closed doors count as open (villagers walk through them).
  solidTop(x, y, z, doors) {
    const b = this.getBlock(x, y, z);
    if (b < 0) return y + 1;
    if (!B_SOLID[b] || (doors && B_DOOR[b])) return -1;
    return y + B_COLH[b] / 16;
  }

  // ----- terrain -----
  columnInfo(x, z) {
    const cont = fbm2(this.nCont, x / 720, z / 720, 4);
    const detail = fbm2(this.nDetail, x / 90, z / 90, 4);
    const ero = fbm2(this.nEro, x / 400, z / 400, 3);
    const ridgeN = 1 - Math.abs(fbm2(this.nEro, x / 150 + 31.7, z / 150 - 12.3, 4));
    const riv = Math.abs(fbm2(this.nRiver, x / 540, z / 540, 3));
    const land = smoothstep(-0.3, -0.06, cont);
    const oceanH = SEA - 9 - clamp((-cont - 0.3) * 45, 0, 18) + detail * 3;
    let mount = smoothstep(0.08, 0.55, ero);
    // deserts: the mountains sink into wide sandy plains with long low dunes
    const desert = this.desertAt(x, z);
    let dune = 0;
    if (desert > 0) {
      mount *= 1 - 0.8 * desert;
      const d = 1 - Math.abs(this.nDune.noise2D(x / 64, z / 26));
      dune = desert * d * d * 5;
    }
    const landH = SEA + 3 + Math.max(0, cont + 0.06) * 20 + detail * (5 + mount * 7) + mount * (12 + ridgeN * ridgeN * 40) + dune;
    let h = oceanH + (landH - oceanH) * land;
    const rv = (1 - smoothstep(0.014, 0.065, riv)) * smoothstep(0.2, 0.6, land);
    if (rv > 0) {
      const target = SEA - 2 - rv * 3;
      if (h > target) h = h + (target - h) * Math.min(1, rv * 1.3);
    }
    const forest = fbm2(this.nForest, x / 220, z / 220, 2);
    return { h: Math.floor(h), river: rv, forest, mount, land, desert };
  }

  // how much of a desert column (x, z) is: 0 none, 1 deep in a desert (gen 2 worlds only)
  desertAt(x, z) {
    if (this.gen < 2) return 0;
    const heat = fbm2(this.nHeat, x / 1100, z / 1100, 3);
    return smoothstep(0.25, 0.35, heat);   // (about a sixth of the land)
  }

  // no rain or snow falls here
  isDry(x, z) { return this.gen >= 2 && hasWeather(x) && this.desertAt(x, z) > 0.5; }

  // does a body (feet at y, half width hw, height h) touch a cactus? (a cactus is a little narrower than its cell)
  touchesCactus(x, y, z, hw, h) {
    const e = hw + 0.07;
    for (let by = Math.floor(y - 0.05); by <= Math.floor(y + h - 0.01); by++)
      for (let bz = Math.floor(z - e); bz <= Math.floor(z + e); bz++)
        for (let bx = Math.floor(x - e); bx <= Math.floor(x + e); bx++) {
          const b = this.getBlock(bx, by, bz);
          if (b > 0 && BLOCKS[b].cactus) return true;
        }
    return false;
  }

  biomeName(x, z) {
    if (inNether(x)) return this.nether.biomeName(x, z);
    if (inEnd(x)) return this.end.biomeName(x, z);
    const c = this.columnInfo(x, z);
    if (c.h < SEA - 1) return c.river > 0.3 ? '강' : '바다';
    if (c.h <= SEA + 1) return '해변';
    if (c.desert > 0.5) {
      const extra = this.villages.at(x, z) ? ' (마을)' : this.deserts.templeAt(x, z) ? ' (사막 신전)' : '';
      return '사막' + extra;
    }
    if (c.h > 94) return '설산';
    if (c.mount > 0.45) return '산';
    if (c.forest > 0.12) return '숲';
    return this.villages.at(x, z) ? '평원 (마을)' : '평원';
  }

  generate(chunk) {
    if (this.template) { this.template.generate(chunk); this.applyMods(chunk, chunk.maxY); return; }
    // far to the east lies the Nether
    if (inNether(chunk.cx * CS)) { this.nether.generate(chunk); this.applyMods(chunk, chunk.maxY); return; }
    // far to the west lies the End
    if (inEnd(chunk.cx * CS)) { this.end.generate(chunk); this.applyMods(chunk, chunk.maxY); return; }
    const b = chunk.blocks;
    const bx = chunk.cx * CS, bz = chunk.cz * CS;
    const rng = mulberry32(hash3i(this.seed, chunk.cx, 77, chunk.cz));
    const heights = new Int16Array(256);
    const infos = new Array(256);
    let maxY = SEA;

    // --- base terrain columns ---
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const wx = bx + x, wz = bz + z;
      const info = this.columnInfo(wx, wz);
      const h = clamp(info.h, 4, CH - 12);
      heights[z * 16 + x] = h; infos[z * 16 + x] = info;
      if (h > maxY) maxY = h;
      const misc = this.nMisc.noise2D(wx / 24, wz / 24);
      // a desert's sand lies deeper, on a thicker bed of sandstone (its edge frays a little)
      const desert = info.desert > 0.5 + misc * 0.06;
      const dirtDepth = 3 + ((hash3i(this.seed, wx, 1, wz) & 3) === 0 ? 1 : 0) + (desert ? 2 : 0);
      const stoneBed = desert ? 4 : 2;
      let top, filler;
      if (h < SEA - 1) {
        top = misc > 0.45 ? B.GRAVEL : (misc < -0.55 && h > SEA - 8 ? B.CLAY : B.SAND);
        filler = top === B.CLAY ? B.CLAY : B.SAND;
      } else if (h <= SEA + 1) { top = B.SAND; filler = B.SAND; }
      else if (desert) { top = B.SAND; filler = B.SAND; }
      else if (h > 93 + misc * 4) { top = B.SNOW; filler = B.STONE; }
      else if (h > 82 && misc > 0.15 && info.mount > 0.5) { top = B.STONE; filler = B.STONE; }
      else if (info.river > 0.5 && h <= SEA + 3) { top = B.SAND; filler = B.SAND; }
      else { top = B.GRASS; filler = B.DIRT; }

      for (let y = 0; y <= h; y++) {
        let id;
        if (y === 0) id = B.BEDROCK;
        else if (y <= 2 && rng() < (y === 1 ? 0.6 : 0.3)) id = B.BEDROCK;
        else if (y === h) id = top;
        else if (y > h - dirtDepth) id = filler;
        else if (filler === B.SAND && y > h - dirtDepth - stoneBed) id = B.SANDSTONE;
        else id = B.STONE;
        b[bidx(x, y, z)] = id;
      }
      for (let y = h + 1; y <= SEA; y++) b[bidx(x, y, z)] = B.WATER;
    }

    // --- caves (noise sampled on a coarse grid, trilinear interpolated; gen 2 adds winding tunnels and canyons) ---
    this.carveCaves(chunk, heights, infos);
    if (this.gen >= 2) this.caves.carve(chunk, heights, infos);

    // --- ores & underground blobs ---
    const vein = (id, count, size, ymin, ymax, replace) => {
      for (let i = 0; i < count; i++) {
        let x = rng() * 16 | 0, y = ymin + (rng() * (ymax - ymin) | 0), z = rng() * 16 | 0;
        for (let j = 0; j < size; j++) {
          if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < CH) {
            const k = bidx(x, y, z);
            if (b[k] === (replace || B.STONE)) b[k] = id;
          }
          const r = rng() * 3 | 0, s = rng() < 0.5 ? -1 : 1;
          if (r === 0) x += s; else if (r === 1) y += s; else z += s;
        }
      }
    };
    vein(B.DIRT, 3, 24, 5, 80);
    vein(B.GRAVEL, 3, 22, 5, 70);
    vein(B.COAL_ORE, 18, 12, 5, 100);
    vein(B.IRON_ORE, 11, 7, 3, 64);
    vein(B.GOLD_ORE, 3, 6, 3, 32);
    vein(B.DIAMOND_ORE, 2, 5, 2, 16);
    // newer features draw from their own random stream, so worlds made before them keep their trees and ores
    const rng2 = mulberry32(hash3i(this.seed, chunk.cx, 9173, chunk.cz));
    this.extraOres(chunk, infos, rng2);
    this.placeDungeon(chunk, heights, rng2);
    // --- abandoned mines (gen 2) ---
    if (this.gen >= 2) this.mineshafts.build(chunk, heights);

    // --- trees (none where a village stands) ---
    const villages = this.villages.near(chunk.cx, chunk.cz);
    const ci = infos[8 * 16 + 8];
    const density = ci.forest > 0.12 ? 7 + ci.forest * 8 : ci.forest > -0.08 ? 1.2 : 0.25;
    const attempts = villages.length ? 0 : Math.floor(density) + (rng() < density % 1 ? 1 : 0);
    for (let t = 0; t < attempts; t++) {
      const x = 2 + (rng() * 12 | 0), z = 2 + (rng() * 12 | 0);
      const h = heights[z * 16 + x];
      if (b[bidx(x, h, z)] !== B.GRASS || h <= SEA + 1 || h > 88) continue;
      const big = rng() < 0.1;
      const trunk = 4 + (rng() * 3 | 0) + (big ? 2 : 0);
      const top = h + trunk;
      if (top + 2 >= CH) continue;
      if (b[bidx(x, h + 1, z)] === B.LOG) continue;
      b[bidx(x, h, z)] = B.DIRT;
      for (let y = 1; y <= trunk; y++) b[bidx(x, h + y, z)] = B.LOG;
      for (let ly = top - (big ? 3 : 2); ly <= top + 1; ly++) {
        const r = ly <= top - 1 ? 2 : 1;
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && (ly === top + 1 || rng() < 0.5)) continue;
          if (ly === top + 1 && r === 1 && dx !== 0 && dz !== 0) continue;
          const k = bidx(x + dx, ly, z + dz);
          if (b[k] === B.AIR) b[k] = B.LEAVES;
        }
      }
      if (top + 1 > maxY) maxY = top + 1;
    }

    // --- plants ---
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const h = heights[z * 16 + x];
      if (h + 1 >= CH) continue;
      if (b[bidx(x, h, z)] !== B.GRASS || b[bidx(x, h + 1, z)] !== B.AIR) continue;
      const info = infos[z * 16 + x];
      const r = (hash3i(this.seed, bx + x, h, bz + z) % 10000) / 10000;
      const grassP = info.forest > 0.12 ? 0.1 : 0.2;
      let id = 0;
      if (r < grassP) id = B.TALL_GRASS;
      else if (r < grassP + 0.012) id = B.FLOWER_RED;
      else if (r < grassP + 0.024) id = B.FLOWER_YELLOW;
      else if (info.forest > 0.12 && r < grassP + 0.034) id = r < grassP + 0.029 ? B.MUSHROOM_BROWN : B.MUSHROOM_RED;
      if (id) b[bidx(x, h + 1, z)] = id;
    }
    this.placeSugarCane(chunk, heights, rng2);
    // --- cacti, dead bushes, desert wells and temples (gen 2) ---
    if (this.gen >= 2) {
      const top = this.deserts.decorate(chunk, heights, infos, villages.length > 0);
      if (top > maxY) maxY = top;
    }

    // --- villages ---
    if (villages.length) {
      const top = this.villages.build(chunk, villages);
      if (top > maxY) maxY = top;
    }
    // --- strongholds, deep underground ---
    this.strongholds.build(chunk);

    this.applyMods(chunk, maxY);
  }

  // player modifications on top of the generated land
  applyMods(chunk, maxY) {
    const b = chunk.blocks, m = this.mods.get(chunk.cx + ',' + chunk.cz);
    if (m) for (const [i, id] of m) {
      b[i] = id;
      const y = i >> 8;
      if (id && y > maxY) maxY = y;
      if (id > 0 && BLOCKS[id] && BLOCKS[id].tick) chunk.ticks.add(i);
    }
    chunk.maxY = Math.min(CH - 1, maxY + 1);
  }

  // lapis lazuli deep down everywhere; emerald, one block at a time, only under mountains
  extraOres(chunk, infos, rng) {
    const b = chunk.blocks;
    {
      let x = rng() * 16 | 0, y = 4 + (rng() * 28 | 0), z = rng() * 16 | 0;
      for (let j = 0; j < 7; j++) {
        if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && b[bidx(x, y, z)] === B.STONE) b[bidx(x, y, z)] = B.LAPIS_ORE;
        const r = rng() * 3 | 0, s = rng() < 0.5 ? -1 : 1;
        if (r === 0) x += s; else if (r === 1) y += s; else z += s;
      }
    }
    if (infos[8 * 16 + 8].mount > 0.4) {
      const n = 3 + (rng() * 6 | 0);
      for (let i = 0; i < n; i++) {
        const k = bidx(rng() * 16 | 0, 4 + (rng() * 28 | 0), rng() * 16 | 0);
        if (b[k] === B.STONE) b[k] = B.EMERALD_ORE;
      }
    }
  }

  // a dungeon like the original's: a mossy cobblestone room with a monster spawner and up to two chests,
  // only where a cave opens into it (1 to 5 holes in its walls); at most one per chunk
  placeDungeon(chunk, heights, rng) {
    const b = chunk.blocks;
    for (let a = 0; a < 24; a++) {
      const hx = rng() < 0.5 ? 2 : 3, hz = rng() < 0.5 ? 2 : 3;
      const cx = hx + 1 + Math.floor(rng() * (14 - 2 * hx)), cz = hz + 1 + Math.floor(rng() * (14 - 2 * hz));
      const y0 = 8 + Math.floor(rng() * 40);   // floor
      if (y0 + 10 > heights[cz * 16 + cx]) continue;
      let ok = true, open = 0;
      for (let dx = -hx - 1; dx <= hx + 1 && ok; dx++) for (let dz = -hz - 1; dz <= hz + 1 && ok; dz++) {
        const x = cx + dx, z = cz + dz;
        if (!B_SOLID[b[bidx(x, y0, z)]] || !B_SOLID[b[bidx(x, y0 + 4, z)]]) ok = false;
        for (let y = y0; y <= y0 + 4; y++) if (B_LIQ[b[bidx(x, y, z)]]) ok = false;
        const wall = Math.abs(dx) === hx + 1 || Math.abs(dz) === hz + 1;
        if (wall && b[bidx(x, y0 + 1, z)] === B.AIR && b[bidx(x, y0 + 2, z)] === B.AIR) open++;
      }
      if (!ok || open < 1 || open > 5) continue;
      for (let dx = -hx - 1; dx <= hx + 1; dx++) for (let dz = -hz - 1; dz <= hz + 1; dz++) {
        const wall = Math.abs(dx) === hx + 1 || Math.abs(dz) === hz + 1;
        for (let y = y0; y <= y0 + 4; y++) {
          const k = bidx(cx + dx, y, cz + dz);
          if (y === y0) b[k] = rng() < 0.75 ? B.MOSSY_COBBLE : B.COBBLE;
          else if (y === y0 + 4) b[k] = B.COBBLE;
          else if (wall) { if (B_SOLID[b[k]]) b[k] = B.COBBLE; }   // the cave openings stay open
          else b[k] = B.AIR;
        }
      }
      const sk = bidx(cx, y0 + 1, cz);
      b[sk] = B.SPAWNER + (rng() < 0.5 ? 0 : rng() < 0.5 ? 1 : 2);
      chunk.ticks.add(sk);
      // chests stand against a wall, their fronts facing into the room
      for (let c = 0; c < 2; c++) for (let t = 0; t < 3; t++) {
        const x = cx + Math.floor(rng() * (2 * hx + 1)) - hx, z = cz + Math.floor(rng() * (2 * hz + 1)) - hz, k = bidx(x, y0 + 1, z);
        if (b[k] !== B.AIR) continue;
        let walls = 0, face = 0;
        for (let f = 0; f < 4; f++) {
          const nb = b[bidx(x + FACE_DIRS[f][0], y0 + 1, z + FACE_DIRS[f][1])];
          if (B_SOLID[nb] && !BLOCKS[nb].spawner && !BLOCKS[nb].container) { walls++; face = f; }
        }
        if (walls !== 1) continue;
        b[k] = B.CHEST + ((face + 2) & 3);
        break;
      }
      return;
    }
  }

  // sugar cane at the water's edge, one to three blocks tall
  placeSugarCane(chunk, heights, rng) {
    const b = chunk.blocks;
    for (let n = 0; n < 24; n++) {
      const x = 1 + (rng() * 14 | 0), z = 1 + (rng() * 14 | 0), h = heights[z * 16 + x];
      const g = b[bidx(x, h, z)];
      if ((g !== B.GRASS && g !== B.SAND && g !== B.DIRT) || h < SEA || h > SEA + 3 || h + 4 >= CH) continue;
      if (b[bidx(x, h + 1, z)] !== B.AIR && b[bidx(x, h + 1, z)] !== B.TALL_GRASS) continue;
      if (!DIRS4.some(([dx, dz]) => isWater(b[bidx(x + dx, h, z + dz)]))) continue;
      const tall = 1 + (rng() * 3 | 0);
      for (let y = h + 1; y <= h + tall; y++) { b[bidx(x, y, z)] = B.SUGAR_CANE; chunk.ticks.add(bidx(x, y, z)); }
    }
  }

  // gen 2: wider tunnels, a second network of thin twisting ones, and bigger caverns (reaching higher up) with
  // pillars of stone left standing in them
  carveCaves(chunk, heights, infos) {
    const b = chunk.blocks, g2 = this.gen >= 2;
    const bx = chunk.cx * CS, bz = chunk.cz * CS;
    const GX = 5, GY = 33; // samples at x,z = 0,4,8,12,16 ; y = 0,4,...,128
    const n1 = new Float32Array(GX * GX * GY), n2 = new Float32Array(GX * GX * GY), n3 = new Float32Array(GX * GX * GY);
    const n4 = g2 ? new Float32Array(GX * GX * GY) : null, n5 = g2 ? new Float32Array(GX * GX * GY) : null;
    let maxH = 0;
    for (let i = 0; i < 256; i++) if (heights[i] > maxH) maxH = heights[i];
    const gyMax = Math.min(GY - 1, Math.ceil(maxH / 4) + 1);
    for (let gy = 0; gy <= gyMax; gy++) for (let gz = 0; gz < GX; gz++) for (let gx = 0; gx < GX; gx++) {
      const wx = bx + gx * 4, wy = gy * 4, wz = bz + gz * 4;
      const k = (gy * GX + gz) * GX + gx;
      n1[k] = this.nCave1.noise3D(wx / 48, wy / 30, wz / 48);
      n2[k] = this.nCave2.noise3D(wx / 48, wy / 30, wz / 48);
      n3[k] = this.nCave3.noise3D(wx / 80, wy / 44, wz / 80);
      if (g2) {
        n4[k] = this.nCave4.noise3D(wx / 30, wy / 20, wz / 30);
        n5[k] = this.nCave5.noise3D(wx / 30, wy / 20, wz / 30);
      }
    }
    const sample = (arr, x, y, z) => {
      const gx = x >> 2, gy = y >> 2, gz = z >> 2;
      const tx = (x & 3) / 4, ty = (y & 3) / 4, tz = (z & 3) / 4;
      const i000 = (gy * GX + gz) * GX + gx;
      const i100 = i000 + 1, i010 = i000 + GX * GX, i001 = i000 + GX;
      const i110 = i010 + 1, i011 = i010 + GX, i101 = i001 + 1, i111 = i011 + 1;
      const a = arr[i000] + (arr[i100] - arr[i000]) * tx;
      const bb = arr[i001] + (arr[i101] - arr[i001]) * tx;
      const c = arr[i010] + (arr[i110] - arr[i010]) * tx;
      const d = arr[i011] + (arr[i111] - arr[i011]) * tx;
      const e = a + (bb - a) * tz, f = c + (d - c) * tz;
      return e + (f - e) * ty;
    };
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const h = heights[z * 16 + x];
      const info = infos[z * 16 + x];
      const wet = h <= SEA + 2 || info.river > 0.05;
      const yTop = wet ? h - 6 : h;
      for (let y = 1; y <= yTop; y++) {
        const k = bidx(x, y, z);
        const cur = b[k];
        if (cur === B.BEDROCK || cur === B.WATER) continue;
        const a = sample(n1, x, y, z), c = sample(n2, x, y, z);
        let carve = a * a + c * c < (g2 ? 0.0048 : 0.0045) * (y < 20 ? 1.6 : 1);
        if (g2) {
          if (!carve && y < h - 5) {
            const e = sample(n4, x, y, z), f = sample(n5, x, y, z);
            carve = e * e + f * f < 0.0016;
          }
          if (!carve && y < 52) {
            const d = sample(n3, x, y, z);
            carve = d > 0.59 - (52 - y) * 0.0024 && this.nPillar.noise3D((bx + x) / 10, y / 40, (bz + z) / 10) < 0.52;
          }
        } else if (!carve && y < 44) {
          const d = sample(n3, x, y, z);
          carve = d > 0.6 - (44 - y) * 0.002;
        }
        if (carve) {
          // don't open the surface right under the ocean / rivers
          b[k] = y <= 10 ? B.LAVA : B.AIR;
        }
      }
      // don't leave floating grass plants / exposed dirt-top issues: if surface carved, nothing to do
    }
  }

  // Find a safe surface position near (x,z) using only noise (before chunks exist)
  findSpawn() {
    // Prefer a spot in the middle of a landmass: gentle ground here, and every sample point on
    // rings around it (out to 64 blocks) is dry land with small height changes (no coast, river or cliff).
    const okCol = (c) => c.h > SEA + 2 && c.h < 84 && c.river < 0.05;
    const score = (x, z) => {            // lower is better; Infinity = unusable
      const c = this.columnInfo(x, z);
      if (!okCol(c) || c.mount > 0.25 || c.h > SEA + 24) return Infinity;
      let lo = c.h, hi = c.h;
      for (const rad of [16, 32, 48, 64]) {
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + rad;
          const s = this.columnInfo(Math.round(x + Math.cos(ang) * rad), Math.round(z + Math.sin(ang) * rad));
          if (s.h <= SEA + 1 || s.river > 0.02) return Infinity;
          lo = Math.min(lo, s.h); hi = Math.max(hi, s.h);
        }
      }
      return hi - lo;
    };
    let best = null, bestS = Infinity;
    for (let r = 0; r < 600; r += 8) {
      const n = Math.max(1, Math.round(r / 4));
      for (let a = 0; a < n; a++) {
        const ang = (a / n) * Math.PI * 2;
        const x = Math.round(Math.cos(ang) * r), z = Math.round(Math.sin(ang) * r);
        const s = score(x, z);
        if (s <= 10) return { x, z };    // flat, inland: take the closest such spot
        if (s < bestS) { bestS = s; best = { x, z }; }
      }
    }
    if (best) return best;
    for (let r = 0; r < 400; r += 4) {   // tiny islands only: any dry land will do
      for (let a = 0; a < Math.max(1, r * 1.5); a++) {
        const ang = (a / Math.max(1, r * 1.5)) * Math.PI * 2;
        const x = Math.round(Math.cos(ang) * r), z = Math.round(Math.sin(ang) * r);
        if (okCol(this.columnInfo(x, z))) return { x, z };
      }
    }
    return { x: 0, z: 0 };
  }

  topSolidY(x, z) {
    for (let y = CH - 1; y > 0; y--) {
      const b = this.getBlock(x, y, z);
      if (b > 0 && (B_SOLID[b] || B_RENDER[b] === R_FLUID)) return y;
    }
    return SEA;
  }

  serializeMods() {
    const out = {};
    for (const [k, m] of this.mods) {
      if (!m.size) continue;
      const arr = [];
      for (const [i, id] of m) arr.push(i, id);
      out[k] = arr;
    }
    return out;
  }

  static deserializeMods(obj) {
    const mods = new Map();
    if (!obj) return mods;
    for (const k in obj) {
      const arr = obj[k], m = new Map();
      for (let i = 0; i + 1 < arr.length; i += 2) m.set(arr[i], arr[i + 1]);
      mods.set(k, m);
    }
    return mods;
  }
}
