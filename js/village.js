'use strict';
// ===== Villages =====
// Plains villages in the style of the original's classic villages: a well on a gravel square, gravel roads
// with side roads, small houses, huts, large houses, a library, a church, a blacksmith, a butcher's shop,
// crop farms and lamp posts, plus villagers and an iron golem. The plan depends only on the world seed,
// so each chunk builds its own part of a village when it is generated.

const VREGION = 384;     // at most one village per 384 x 384 block region
const V_RADIUS = 60;     // nothing of a village is further than this from its well (Chebyshev)

// footprint W (along the road) x D (depth), H: height to clear above the floor
const BUILDINGS = {
  house: { W: 5, D: 5, H: 6, door: 2, people: 1, weight: 4 },
  hut: { W: 5, D: 5, H: 6, door: 2, people: 1, weight: 4 },
  bighouse: { W: 9, D: 7, H: 8, door: 4, people: 2, weight: 2 },
  library: { W: 9, D: 6, H: 7, door: 4, people: 1, job: 1, weight: 1.2, max: 1 },
  church: { W: 5, D: 9, H: 13, door: 2, people: 1, job: 2, weight: 1.2, max: 1 },
  smithy: { W: 10, D: 6, H: 5, door: 2, people: 1, job: 3, weight: 1.2, max: 1 },
  butcher: { W: 9, D: 7, H: 6, door: 2, people: 1, job: 4, weight: 1.2, max: 1 },
  farm: { W: 7, D: 9, H: 3, door: -1, people: 0, weight: 3 },
  bigfarm: { W: 13, D: 9, H: 3, door: -1, people: 0, weight: 2, max: 3 },
};
const VILLAGER_JOBS = [
  { name: '농부', rgb: [150, 104, 62] }, { name: '사서', rgb: [236, 236, 230] }, { name: '성직자', rgb: [146, 66, 166] },
  { name: '대장장이', rgb: [64, 64, 70] }, { name: '도살업자', rgb: [226, 220, 204] },
];
const CROP_BASES = [B.WHEAT0, B.WHEAT0, B.CARROTS0, B.POTATOES0];
// a desert village (gen 2) is the same village built of sandstone: paved roads, cut sandstone walls, carved corners
function desertBlock(id) {
  if (id === B.COBBLE) return B.SANDSTONE;
  if (id === B.PLANKS || id === B.GRAVEL) return B.CUT_SANDSTONE;
  if (id === B.LOG) return B.CHISELED_SANDSTONE;
  if (id === B.GRASS) return B.SAND;
  if (id >= B.OAK_STAIRS && id < B.OAK_STAIRS + 4) return B.SANDSTONE_STAIRS + id - B.OAK_STAIRS;
  if (id >= B.COBBLE_STAIRS && id < B.COBBLE_STAIRS + 4) return B.SANDSTONE_STAIRS + id - B.COBBLE_STAIRS;
  return id;
}

class VillageGen {
  constructor(world) {
    this.world = world;
    this.cache = new Map();    // region -> village plan or null
    this.hcache = new Map();   // column -> terrain height
  }

  colH(x, z) {
    const k = x + ',' + z;
    let h = this.hcache.get(k);
    if (h === undefined) {
      h = clamp(this.world.columnInfo(x, z).h, 4, CH - 12);
      if (this.hcache.size > 60000) this.hcache.clear();
      this.hcache.set(k, h);
    }
    return h;
  }

  region(rx, rz) {
    const k = rx + ',' + rz;
    if (!this.cache.has(k)) this.cache.set(k, this.plan(rx, rz));
    return this.cache.get(k);
  }

  // villages with something inside chunk (cx, cz)
  near(cx, cz) {
    const x0 = cx * 16, z0 = cz * 16, out = [];
    const rx0 = Math.floor((x0 - V_RADIUS - 4) / VREGION), rx1 = Math.floor((x0 + 19 + V_RADIUS) / VREGION);
    const rz0 = Math.floor((z0 - V_RADIUS - 4) / VREGION), rz1 = Math.floor((z0 + 19 + V_RADIUS) / VREGION);
    for (let rz = rz0; rz <= rz1; rz++) for (let rx = rx0; rx <= rx1; rx++) {
      const v = this.region(rx, rz);
      if (v && v.bx0 <= x0 + 15 && v.bx1 >= x0 && v.bz0 <= z0 + 15 && v.bz1 >= z0) out.push(v);
    }
    return out;
  }

  // the village covering block column (x, z), if any
  at(x, z) {
    const rx = Math.floor(x / VREGION), rz = Math.floor(z / VREGION);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const v = this.region(rx + dx, rz + dz);
      if (v && x >= v.bx0 && x <= v.bx1 && z >= v.bz0 && z <= v.bz1) return v;
    }
    return null;
  }

  // the nearest village well to (x, z), searching `rings` regions around
  locate(x, z, rings = 8) {
    const rx = Math.floor(x / VREGION), rz = Math.floor(z / VREGION);
    let best = null, bd = Infinity;
    for (let r = 0; r <= rings; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const v = this.region(rx + dx, rz + dz);
        if (!v) continue;
        const d = Math.hypot(v.x - x, v.z - z);
        if (d < bd) { bd = d; best = v; }
      }
      // anything in a further ring is at least (r * VREGION) away
      if (best && bd < r * VREGION) break;
    }
    return best ? { x: best.x, z: best.z, y: best.G + 1, dist: Math.round(bd) } : null;
  }

  // mobs that start in chunk (cx, cz): villagers in their homes, the iron golem by the well
  spawnsIn(cx, cz) {
    const out = [];
    for (const v of this.near(cx, cz)) for (const s of v.spawns) if ((Math.floor(s.x) >> 4) === cx && (Math.floor(s.z) >> 4) === cz) out.push(s);
    return out;
  }

  // ---------- planning ----------
  plan(rx, rz) {
    const seed = this.world.seed;
    const rng = mulberry32(hash3i(seed, rx, 7717, rz));
    if (rng() < 0.1) return null;
    for (let t = 0; t < 12; t++) {
      const x = rx * VREGION + 64 + Math.floor(rng() * (VREGION - 128));
      const z = rz * VREGION + 64 + Math.floor(rng() * (VREGION - 128));
      // (flat desert suits a village too well: only some of the spots found there are taken)
      if (this.goodCenter(x, z) && (this.world.columnInfo(x, z).desert <= 0.5 || hash3i(seed, x, 991, z) % 100 < 30)) return this.layout(x, z, mulberry32(hash3i(seed, x, 31, z)));
    }
    return null;
  }

  // dry, gently rolling plains (or desert) all around
  goodCenter(x, z) {
    const w = this.world, c = w.columnInfo(x, z), desert = c.desert > 0.5;
    if (c.h <= SEA + 2 || c.h > SEA + 20 || c.mount > 0.25 || (c.forest > 0.1 && !desert) || c.river > 0.02) return false;
    for (const r of [14, 28, 42]) for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + r;
      const s = w.columnInfo(Math.round(x + Math.cos(a) * r), Math.round(z + Math.sin(a) * r));
      if (s.h <= SEA + 1 || s.river > 0.04 || Math.abs(s.h - c.h) > 7 || (s.forest > 0.3 && !desert) || s.mount > 0.4) return false;
    }
    return true;
  }

  layout(cx, cz, rng) {
    const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
    const G0 = this.colH(cx, cz);
    const v = { x: cx, z: cz, G: G0, pieces: [], spawns: [], rects: [], brects: [], paths: new Set(), desert: this.world.columnInfo(cx, cz).desert > 0.5 };
    const inside = (x0, z0, x1, z1) => x0 >= cx - V_RADIUS && x1 <= cx + V_RADIUS && z0 >= cz - V_RADIUS && z1 <= cz + V_RADIUS;
    const overlap = list => (x0, z0, x1, z1) => list.some(r => x0 <= r[2] && x1 >= r[0] && z0 <= r[3] && z1 >= r[1]);
    const hits = overlap(v.rects), hitsBuilding = overlap(v.brects);
    const wet = (x, z) => this.colH(x, z) <= SEA;

    // the well on a gravel square
    v.rects.push([cx - 3, cz - 3, cx + 2, cz + 2]);
    v.pieces.push({ kind: 'road', x0: cx - 3, z0: cz - 3, x1: cx + 2, z1: cz + 2 });
    v.pieces.push({ kind: 'well', x0: cx - 2, z0: cz - 2, x1: cx + 1, z1: cz + 1, G: G0 });

    // roads: axis 'x' runs east-west (band across z), 'z' north-south (band across x)
    const roads = [];
    const addRoad = (axis, start, dir, b0, maxLen) => {
      let len = 0, prev = null;
      for (let s = 0; s < maxLen; s++) {
        const a = start + s * dir, mid = b0 + 1;
        const x = axis === 'x' ? a : mid, z = axis === 'x' ? mid : a;
        const h = this.colH(x, z);
        if (wet(x, z) || (prev !== null && Math.abs(h - prev) > 2)) break;
        const r = axis === 'x' ? [Math.min(a, start), b0, Math.max(a, start), b0 + 2] : [b0, Math.min(a, start), b0 + 2, Math.max(a, start)];
        if (!inside(r[0], r[1], r[2], r[3])) break;
        if (s > 0 || prev === null) {
          // the newest cell row must not run into anything already planned
          const c = axis === 'x' ? [a, b0, a, b0 + 2] : [b0, a, b0 + 2, a];
          if (hits(c[0], c[1], c[2], c[3])) break;
        }
        prev = h; len = s + 1;
      }
      if (len < 6) return null;
      const a0 = Math.min(start, start + (len - 1) * dir), a1 = Math.max(start, start + (len - 1) * dir);
      const road = axis === 'x' ? { axis, a0, a1, b0, x0: a0, z0: b0, x1: a1, z1: b0 + 2 } : { axis, a0, a1, b0, x0: b0, z0: a0, x1: b0 + 2, z1: a1 };
      v.rects.push([road.x0, road.z0, road.x1, road.z1]);
      v.pieces.push({ kind: 'road', x0: road.x0, z0: road.z0, x1: road.x1, z1: road.z1 });
      roads.push(road);
      return road;
    };
    const mains = [
      addRoad('z', cz - 4, -1, cx - 1, ri(14, 34)), addRoad('z', cz + 3, 1, cx - 1, ri(14, 34)),
      addRoad('x', cx + 3, 1, cz - 1, ri(14, 34)), addRoad('x', cx - 4, -1, cz - 1, ri(14, 34)),
    ].filter(Boolean);
    for (const m of mains) {
      const n = rng() < 0.75 ? (rng() < 0.4 ? 2 : 1) : 0;
      for (let k = 0; k < n; k++) {
        if (m.a1 - m.a0 < 14) break;
        const t = ri(m.a0 + 6, m.a1 - 6), side = rng() < 0.5 ? -1 : 1;
        if (m.axis === 'z') addRoad('x', side > 0 ? m.b0 + 3 : m.b0 - 1, side, t - 1, ri(10, 22));
        else addRoad('z', side > 0 ? m.b0 + 3 : m.b0 - 1, side, t - 1, ri(10, 22));
      }
    }

    // buildings along both sides of every road
    const count = {};
    const kinds = Object.keys(BUILDINGS);
    const pick = () => {
      let tot = 0;
      for (const k of kinds) if (!BUILDINGS[k].max || (count[k] || 0) < BUILDINGS[k].max) tot += BUILDINGS[k].weight;
      let r = rng() * tot;
      for (const k of kinds) {
        if (BUILDINGS[k].max && (count[k] || 0) >= BUILDINGS[k].max) continue;
        r -= BUILDINGS[k].weight;
        if (r <= 0) return k;
      }
      return 'house';
    };
    const tryBuild = (road, side, t, kind) => {
      const d = BUILDINGS[kind], W = d.W, D = d.D;
      let o, x0, z0, ew, ed;
      // one free cell (the path to the door) between the road and the front
      if (road.axis === 'z') {
        o = side > 0 ? 3 : 1; ew = D; ed = W; z0 = t;
        x0 = side > 0 ? road.b0 + 4 : road.b0 - 1 - D;
      } else {
        o = side > 0 ? 0 : 2; ew = W; ed = D; x0 = t;
        z0 = side > 0 ? road.b0 + 4 : road.b0 - 1 - D;
      }
      const x1 = x0 + ew - 1, z1 = z0 + ed - 1;
      if (!inside(x0, z0, x1, z1) || hits(x0 - 1, z0 - 1, x1 + 1, z1 + 1)) return 0;
      const hs = [this.colH(x0, z0), this.colH(x1, z0), this.colH(x0, z1), this.colH(x1, z1), this.colH((x0 + x1) >> 1, (z0 + z1) >> 1)];
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (lo <= SEA + 1 || hi - lo > 3) return 0;
      const G = Math.round(hs.reduce((a, b) => a + b, 0) / hs.length);
      const p = { kind, x0, z0, x1, z1, W, D, o, G, var1: rng(), var2: rng(), crops: [CROP_BASES[ri(0, 3)], CROP_BASES[ri(0, 3)], CROP_BASES[ri(0, 3)], CROP_BASES[ri(0, 3)]] };
      v.rects.push([x0, z0, x1, z1]);
      v.brects.push([x0, z0, x1, z1]);
      v.pieces.push(p);
      count[kind] = (count[kind] || 0) + 1;
      const L = this.localToWorld(p);
      if (d.door >= 0) {
        const [px, pz] = L(d.door, -1);
        v.paths.add(px + ',' + pz);
        v.pieces.push({ kind: 'path', x0: px, z0: pz, x1: px, z1: pz, G });
      }
      // the people living here, at home inside
      const home = kind === 'smithy' ? [2, 2] : kind === 'butcher' ? [2, 3] : kind === 'church' ? [2, 6] : [W >> 1, (D >> 1)];
      for (let i = 0; i < d.people; i++) {
        const [hx, hz] = L(home[0] + (i ? 1 : 0), home[1]);
        const job = d.job !== undefined ? d.job : (rng() < 0.6 ? 0 : ri(0, 4));
        v.spawns.push({ type: 'villager', x: hx + 0.5, y: G + 1, z: hz + 0.5, o: { color: job, home: [hx, G + 1, hz], vc: [cx, cz] } });
      }
      return ew;
    };
    for (const road of roads) {
      for (const side of [-1, 1]) {
        for (let t = road.a0 + 1; t <= road.a1 - 2;) {
          const w = tryBuild(road, side, t, pick());
          t += w ? w + 1 + ri(0, 2) : 2;
        }
      }
    }

    // lamp posts beside the roads
    for (const road of roads) {
      for (let t = road.a0 + ri(2, 6); t <= road.a1; t += ri(9, 14)) {
        const side = rng() < 0.5 ? -1 : 1, b = side > 0 ? road.b0 + 3 : road.b0 - 1;
        const x = road.axis === 'x' ? t : b, z = road.axis === 'x' ? b : t;
        // on the free row beside the road: not on a door path, not touching a building
        const nearPath = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => v.paths.has((x + dx) + ',' + (z + dz)));
        if (hits(x, z, x, z) || hitsBuilding(x - 1, z - 1, x + 1, z + 1) || nearPath || wet(x, z) || !inside(x - 1, z - 1, x + 1, z + 1)) continue;
        v.rects.push([x, z, x, z]);
        v.pieces.push({ kind: 'lamp', x0: x, z0: z, x1: x, z1: z, G: this.colH(x, z) });
      }
    }

    // the iron golem keeps watch by the well
    const gx = cx + 0.5, gz = cz - 4.5;
    v.spawns.push({ type: 'iron_golem', x: gx, y: this.colH(Math.floor(gx), Math.floor(gz)) + 1, z: gz, o: { vc: [cx, cz] } });

    // bounds of everything (+2 for torches and overhangs)
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const r of v.rects) { bx0 = Math.min(bx0, r[0]); bz0 = Math.min(bz0, r[1]); bx1 = Math.max(bx1, r[2]); bz1 = Math.max(bz1, r[3]); }
    v.bx0 = bx0 - 2; v.bz0 = bz0 - 2; v.bx1 = bx1 + 2; v.bz1 = bz1 + 2;
    v.houses = Object.entries(count).filter(([k]) => BUILDINGS[k].people).reduce((a, [, n]) => a + n, 0);
    delete v.rects; delete v.brects;
    return v;
  }

  // building-local (lx along the front, lz depth; the front at lz = 0 faces the road) to world x, z
  localToWorld(p) {
    const { x0, z0, W, D, o } = p;
    return (lx, lz) => (o === 0 ? [x0 + lx, z0 + lz] : o === 1 ? [x0 + (D - 1 - lz), z0 + lx]
      : o === 2 ? [x0 + (W - 1 - lx), z0 + (D - 1 - lz)] : [x0 + lz, z0 + (W - 1 - lx)]);
  }

  // ---------- building into a chunk ----------
  // writes the parts of `villages` inside the chunk; returns the highest block y written
  build(chunk, villages) {
    const b = chunk.blocks, cx0 = chunk.cx * 16, cz0 = chunk.cz * 16, seed = this.world.seed;
    let maxY = 0;
    let set = (x, y, z, id) => {
      const lx = x - cx0, lz = z - cz0;
      if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || y < 1 || y >= CH) return;
      const i = bidx(lx, y, lz);
      b[i] = id;
      if (id) {
        if (y > maxY) maxY = y;
        if (BLOCKS[id].tick) chunk.ticks.add(i);
      }
    };
    const mine = (x, z) => x >= cx0 && x < cx0 + 16 && z >= cz0 && z < cz0 + 16;
    const plain = set;
    for (const v of villages) {
      set = v.desert ? (x, y, z, id) => plain(x, y, z, desertBlock(id)) : plain;
      for (const p of v.pieces) {
        if (p.x1 + 2 < cx0 || p.x0 - 2 > cx0 + 15 || p.z1 + 2 < cz0 || p.z0 - 2 > cz0 + 15) continue;
        switch (p.kind) {
          case 'road':
            for (let z = Math.max(p.z0, cz0); z <= Math.min(p.z1, cz0 + 15); z++) for (let x = Math.max(p.x0, cx0); x <= Math.min(p.x1, cx0 + 15); x++) {
              const h = this.colH(x, z);
              if (h <= SEA) { set(x, SEA, z, B.PLANKS); for (let y = SEA + 1; y <= SEA + 3; y++) set(x, y, z, B.AIR); continue; }
              set(x, h, z, B.GRAVEL);
              if (b[bidx(x - cx0, h - 1, z - cz0)] === B.AIR) set(x, h - 1, z, B.COBBLE);
              for (let y = h + 1; y <= h + 4; y++) set(x, y, z, B.AIR);
            }
            break;
          case 'path':
            if (!mine(p.x0, p.z0)) break;
            for (let y = this.colH(p.x0, p.z0) + 1; y < p.G; y++) set(p.x0, y, p.z0, B.COBBLE);
            set(p.x0, p.G, p.z0, B.GRAVEL);
            for (let y = p.G + 1; y <= p.G + 4; y++) set(p.x0, y, p.z0, B.AIR);
            break;
          case 'well': this.buildWell(p, set); break;
          case 'lamp': {
            const { x0: x, z0: z, G } = p;
            for (let y = G + 1; y <= G + 3; y++) set(x, y, z, B.FENCE);
            set(x, G + 4, z, B.WOOL_BLACK);
            set(x, G + 5, z, B.AIR);
            set(x + 1, G + 4, z, B.WALL_TORCH + 3); set(x - 1, G + 4, z, B.WALL_TORCH + 1);
            set(x, G + 4, z + 1, B.WALL_TORCH + 0); set(x, G + 4, z - 1, B.WALL_TORCH + 2);
            break;
          }
          default: this.buildBuilding(p, set, mine, seed);
        }
      }
    }
    return maxY;
  }

  buildWell(p, set) {
    const { x0, z0, G } = p;
    for (let dz = 0; dz < 4; dz++) for (let dx = 0; dx < 4; dx++) {
      const x = x0 + dx, z = z0 + dz;
      const inner = dx >= 1 && dx <= 2 && dz >= 1 && dz <= 2, corner = (dx === 0 || dx === 3) && (dz === 0 || dz === 3);
      for (let y = G - 4; y <= G; y++) set(x, y, z, inner && y > G - 4 ? B.WATER : B.COBBLE);
      set(x, G + 1, z, inner ? B.AIR : B.COBBLE);
      for (let y = G + 2; y <= G + 3; y++) set(x, y, z, corner ? B.FENCE : B.AIR);
      set(x, G + 4, z, B.COBBLE);
      for (let y = G + 5; y <= G + 6; y++) set(x, y, z, B.AIR);
    }
  }

  buildBuilding(p, set, mine, seed) {
    const d = BUILDINGS[p.kind], o = p.o, G = p.G, L = this.localToWorld(p);
    const S = {
      set: (lx, ly, lz, id) => { const [x, z] = L(lx, lz); set(x, G + ly, z, id); },
      fill(ax, ay, az, bx, by, bz, id) { for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) S.set(x, y, z, id); },
      // walls around the rectangle, logs at the corners
      walls(ax, az, bx, bz, y0, y1, id, corner) {
        for (let y = y0; y <= y1; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) {
          const ex = x === ax || x === bx, ez = z === az || z === bz;
          if (ex || ez) S.set(x, y, z, ex && ez && corner ? corner : id);
        }
      },
      stairs: (lx, ly, lz, lf, base) => S.set(lx, ly, lz, base + ((lf + o) & 3)),
      // a bed from (lx, lz) towards the back of the building (local +z)
      bed(lx, lz) { S.stairs(lx, 1, lz, 2, B.BED); S.stairs(lx, 1, lz + 1, 2, B.BED + 4); },
      door(lx, ly, lz, lf) { const f = (lf + o) & 3; S.set(lx, ly, lz, doorId(f, false, false)); S.set(lx, ly + 1, lz, doorId(f, false, true)); },
      torch: (lx, ly, lz, lf) => S.set(lx, ly, lz, B.WALL_TORCH + ((lf + o) & 3)),
      // gable roof along x: rows of stairs rising from the front and the back to a ridge
      gable(W, D, y0, base) {
        for (let k = 0; k * 2 < D; k++) {
          const zf = k, zb = D - 1 - k, y = y0 + k;
          for (let x = 0; x < W; x++) {
            if (zf === zb) { S.set(x, y, zf, B.PLANKS); continue; }
            S.stairs(x, y, zf, 2, base); S.stairs(x, y, zb, 0, base);
            for (let z = zf + 1; z < zb; z++) S.set(x, y, z, B.PLANKS);
          }
        }
      },
    };
    // clear the space above and lay a foundation down to the ground
    const farm = p.kind === 'farm' || p.kind === 'bigfarm';
    for (let lz = 0; lz < p.D; lz++) for (let lx = 0; lx < p.W; lx++) {
      const [x, z] = L(lx, lz);
      if (!mine(x, z)) continue;
      const h = this.colH(x, z);
      for (let y = G + 1; y <= G + Math.max(d.H, 5); y++) set(x, y, z, B.AIR);
      for (let y = h + 1; y < G; y++) set(x, y, z, farm ? B.DIRT : B.COBBLE);
    }
    const crop = (lx, lz, base) => {
      const [x, z] = L(lx, lz);
      const r = hash3i(seed, x, G, z) % 100;
      S.set(lx, 1, lz, base + (r < 65 ? 3 : r % 3));
    };
    switch (p.kind) {
      case 'house':
        S.fill(0, 0, 0, 4, 0, 4, B.COBBLE);
        S.walls(0, 0, 4, 4, 1, 3, B.PLANKS, B.LOG);
        S.set(0, 2, 2, B.GLASS); S.set(4, 2, 2, B.GLASS); S.set(2, 2, 4, B.GLASS);
        S.door(2, 1, 0, 0);
        S.fill(0, 4, 0, 4, 4, 4, B.PLANKS);
        if (p.var1 < 0.5) S.walls(0, 0, 4, 4, 5, 5, B.FENCE);   // roof terrace with a railing
        if (p.var2 < 0.6) S.set(1, 1, 3, B.CRAFTING_TABLE);
        S.bed(3, 2);
        S.torch(2, 3, 3, 2); S.torch(2, 3, -1, 2);
        break;
      case 'hut':
        S.fill(0, 0, 0, 4, 0, 4, B.COBBLE);
        S.fill(1, 0, 1, 3, 0, 3, B.DIRT);
        S.walls(0, 0, 4, 4, 1, 2, B.PLANKS, B.LOG);
        S.set(0, 2, 2, B.GLASS); S.set(4, 2, 2, B.GLASS);
        S.door(2, 1, 0, 0);
        S.gable(5, 5, 3, B.OAK_STAIRS);
        S.bed(1, 2);
        S.torch(2, 2, 3, 2); S.torch(1, 2, -1, 2);
        break;
      case 'bighouse':
        S.fill(0, 0, 0, 8, 0, 6, B.COBBLE);
        S.walls(0, 0, 8, 6, 1, 3, B.PLANKS, B.LOG);
        for (const [x, z] of [[1, 0], [2, 0], [6, 0], [7, 0], [2, 6], [6, 6], [0, 3], [8, 3]]) S.set(x, 2, z, B.GLASS);
        S.door(4, 1, 0, 0);
        S.gable(9, 7, 4, B.OAK_STAIRS);
        S.set(1, 1, 5, B.CRAFTING_TABLE); S.set(7, 1, 5, B.FURNACE);
        if (p.var1 < 0.5) S.set(1, 1, 1, B.BOOKSHELF);
        S.bed(3, 4); S.bed(5, 4);
        S.torch(4, 3, 5, 2); S.torch(4, 3, -1, 2);
        break;
      case 'library':
        S.fill(0, 0, 0, 8, 0, 5, B.COBBLE);
        S.walls(0, 0, 8, 5, 1, 1, B.COBBLE, B.LOG);
        S.walls(0, 0, 8, 5, 2, 3, B.PLANKS, B.LOG);
        for (const x of [1, 2, 3, 5, 6, 7]) S.set(x, 2, 0, B.GLASS);
        for (const z of [2, 3]) { S.set(0, 2, z, B.GLASS); S.set(8, 2, z, B.GLASS); }
        S.door(4, 1, 0, 0);
        S.fill(1, 1, 4, 7, 2, 4, B.BOOKSHELF);
        S.set(7, 1, 1, B.CRAFTING_TABLE);
        S.gable(9, 6, 4, B.COBBLE_STAIRS);
        S.torch(1, 3, 1, 3); S.torch(7, 3, 1, 1); S.torch(4, 3, -1, 2);
        break;
      case 'church':
        S.fill(0, 0, 0, 4, 0, 8, B.COBBLE);
        S.walls(0, 0, 4, 8, 1, 4, B.COBBLE);
        S.fill(0, 5, 0, 4, 5, 3, B.COBBLE);
        S.walls(0, 4, 4, 8, 5, 11, B.COBBLE);
        S.fill(0, 12, 4, 4, 12, 8, B.COBBLE);
        S.door(2, 1, 0, 0);
        for (const [x, y, z] of [[0, 2, 2], [4, 2, 2], [2, 7, 4], [0, 7, 6], [4, 7, 6], [2, 7, 8], [0, 9, 6], [4, 9, 6], [2, 9, 8], [2, 9, 4]]) S.set(x, y, z, B.GLASS);
        S.stairs(2, 1, 7, 2, B.COBBLE_STAIRS);
        S.torch(2, 3, 7, 2); S.torch(1, 3, -1, 2); S.torch(3, 3, -1, 2); S.torch(2, 10, 7, 2);
        break;
      case 'smithy':
        S.fill(0, 0, 0, 9, 0, 5, B.COBBLE);
        S.walls(0, 0, 4, 5, 1, 3, B.COBBLE, B.LOG);
        S.door(2, 1, 0, 0);
        S.set(0, 2, 3, B.GLASS); S.set(2, 2, 5, B.GLASS);
        S.set(1, 1, 4, B.CRAFTING_TABLE); S.set(3, 1, 4, B.FURNACE);
        S.stairs(3, 1, 1, 3, B.CHEST);   // the blacksmith's chest, its front facing into the room
        for (const [x, z] of [[9, 0], [9, 5]]) S.fill(x, 1, z, x, 3, z, B.FENCE);
        S.set(8, 0, 2, B.LAVA); S.set(8, 0, 3, B.LAVA);
        for (const [x, z] of [[7, 2], [7, 3], [8, 1], [8, 4], [9, 2], [9, 3]]) S.set(x, 1, z, B.STONE_SLAB);
        S.set(6, 1, 5, B.FURNACE); S.set(7, 1, 5, B.FURNACE);
        S.fill(0, 4, 0, 9, 4, 5, B.STONE_SLAB);
        S.torch(2, 3, 4, 2); S.torch(2, 3, -1, 2);
        break;
      case 'butcher':
        S.fill(0, 0, 0, 4, 0, 6, B.COBBLE);
        S.walls(0, 0, 4, 6, 1, 3, B.PLANKS, B.LOG);
        S.door(2, 1, 0, 0);
        S.set(0, 2, 3, B.GLASS); S.set(4, 2, 3, B.GLASS); S.set(2, 2, 6, B.GLASS);
        S.set(1, 1, 5, B.CRAFTING_TABLE); S.set(3, 1, 5, B.FURNACE);
        // roof with its ridge running back from the road
        for (let z = 0; z < 7; z++) {
          S.stairs(0, 4, z, 1, B.OAK_STAIRS); S.stairs(4, 4, z, 3, B.OAK_STAIRS); S.fill(1, 4, z, 3, 4, z, B.PLANKS);
          S.stairs(1, 5, z, 1, B.OAK_STAIRS); S.stairs(3, 5, z, 3, B.OAK_STAIRS); S.set(2, 5, z, B.PLANKS);
        }
        // fenced yard
        S.fill(5, 0, 0, 8, 0, 6, B.GRASS);
        for (let x = 5; x <= 8; x++) { if (x !== 6) S.set(x, 1, 0, B.FENCE); S.set(x, 1, 6, B.FENCE); }
        for (let z = 0; z <= 6; z++) S.set(8, 1, z, B.FENCE);
        S.torch(2, 3, 5, 2); S.torch(2, 3, -1, 2);
        break;
      case 'farm': case 'bigfarm': {
        const W = p.W;
        S.walls(0, 0, W - 1, p.D - 1, 0, 0, B.LOG);
        for (let x = 1; x < W - 1; x++) {
          const k = x % 6;   // 1,2 crops, 3 water, 4,5 crops, 0 log
          for (let z = 1; z < p.D - 1; z++) {
            if (k === 0) S.set(x, 0, z, B.LOG);
            else if (k === 3) S.set(x, 0, z, B.WATER);
            else { S.set(x, 0, z, B.FARMLAND); crop(x, z, p.crops[(Math.floor(x / 6) * 2 + (k > 3 ? 1 : 0)) & 3]); }
          }
        }
        break;
      }
    }
  }
}
