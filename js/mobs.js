'use strict';
// ===== Mobs: animals (pig, cow, sheep, chicken, wolf) + night monsters (zombie, skeleton, spider, creeper) =====
// Blocky box models with procedurally painted skins, simple A* pathfinding, light-based spawning,
// daylight burning for the undead, melee/ranged combat, knockback, drops and persistence.
// Animals follow a player holding their food and breed when fed; babies grow up in a game day.
// Wolves can be tamed with bones. Creepers creep up silently, hiss and explode.

const DIFF_NAMES = ['평화로움', '쉬움', '보통', '어려움'];
const HOSTILE_CAP = 24, PASSIVE_CAP = 10;
const SIM_DIST = 80;           // mobs further than this are frozen
const DESPAWN_FAR = 96, DESPAWN_NEAR = 40;

function rnd(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) * 1.15; }
function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ray vs axis-aligned box; returns entry distance or -1
function rayAABB(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, maxDist) {
  let tmin = 0, tmax = maxDist;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) return -1; continue; }
    let t1 = (lo[a] - o[a]) / d[a], t2 = (hi[a] - o[a]) / d[a];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}

// line of sight through non-opaque blocks only
function lineOfSight(world, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const n = Math.ceil(Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.3);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const b = world.getBlock(Math.floor(ax + dx * t), Math.floor(ay + dy * t), Math.floor(az + dz * t));
    if (b < 0 || B_OPAQUE[b]) return false;
  }
  return true;
}

// ---------- pathfinding ----------
const PF = {
  doors: false,   // villagers path through closed doors (they open them on the way)
  passable(w, x, y, z) { const b = w.getBlock(x, y, z); return b >= 0 && (!B_SOLID[b] || (this.doors && B_DOOR[b] === 1)) && !isLava(b); },
  clear(w, x, y, z, H) { for (let i = 0; i < H; i++) if (!this.passable(w, x, y + i, z)) return false; return true; },
  standable(w, x, y, z, H) {
    if (!this.clear(w, x, y, z, H)) return false;
    const below = w.getBlock(x, y - 1, z);
    return (below > 0 && B_SOLID[below] === 1) || isWater(below) || isWater(w.getBlock(x, y, z));
  },
};

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(n) {
    const a = this.a; a.push(n);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; }
    a[i] = n;
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      let i = 0; const n = a.length;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i, mf = last.f;
        if (l < n && a[l].f < mf) { m = l; mf = a[l].f; }
        if (r < n && a[r].f < mf) m = r;
        if (m === i) break;
        a[i] = a[m]; i = m;
      }
      a[i] = last;
    }
    return top;
  }
}

const PF_DX = [1, -1, 0, 0, 1, 1, -1, -1], PF_DZ = [0, 0, 1, -1, 1, -1, 1, -1];

// A* over walkable cells; returns array of {x,y,z} (block coords of feet) or null.
// When the goal is unreachable within maxNodes, the path to the closest explored node is returned.
function findPath(w, sx, sy, sz, tx, ty, tz, H, maxNodes) {
  const key = (x, y, z) => ((x - sx + 512) * 1024 + (z - sz + 512)) * 256 + y;
  const hf = (x, y, z) => Math.abs(x - tx) + Math.abs(z - tz) + Math.abs(y - ty) * 1.2;
  const open = new MinHeap(), nodes = new Map();
  const start = { x: sx, y: sy, z: sz, g: 0, f: hf(sx, sy, sz), parent: null, closed: false };
  nodes.set(key(sx, sy, sz), start);
  open.push(start);
  let best = start, bestH = start.f, count = 0;
  while (open.size && count < maxNodes) {
    const cur = open.pop();
    if (cur.closed) continue;
    cur.closed = true; count++;
    const h = cur.f - cur.g;
    if (h < bestH) { best = cur; bestH = h; }
    if (cur.x === tx && cur.z === tz && Math.abs(cur.y - ty) <= 1) { best = cur; break; }
    for (let i = 0; i < 8; i++) {
      const dx = PF_DX[i], dz = PF_DZ[i], nx = cur.x + dx, nz = cur.z + dz;
      const diag = dx !== 0 && dz !== 0;
      if (diag && (!PF.clear(w, cur.x + dx, cur.y, cur.z, H) || !PF.clear(w, cur.x, cur.y, cur.z + dz, H))) continue;
      let ny = null;
      if (PF.standable(w, nx, cur.y, nz, H)) ny = cur.y;
      else if (!diag && PF.passable(w, cur.x, cur.y + H, cur.z) && PF.standable(w, nx, cur.y + 1, nz, H)) ny = cur.y + 1;
      else if (PF.clear(w, nx, cur.y, nz, H)) {
        for (let d = 1; d <= 3; d++) {
          if (!PF.passable(w, nx, cur.y - d, nz)) break;
          if (PF.standable(w, nx, cur.y - d, nz, H)) { ny = cur.y - d; break; }
        }
      }
      if (ny === null) continue;
      const cost = (diag ? 1.414 : 1) + (ny > cur.y ? 0.6 : 0) + (ny < cur.y ? 0.3 * (cur.y - ny) : 0) +
        (isWater(w.getBlock(nx, ny, nz)) ? 2 : 0);
      const k = key(nx, ny, nz), g = cur.g + cost;
      let n = nodes.get(k);
      if (n) {
        if (n.closed || g >= n.g) continue;
        n.g = g; n.f = g + hf(nx, ny, nz); n.parent = cur; open.push(n);
      } else {
        n = { x: nx, y: ny, z: nz, g, f: g + hf(nx, ny, nz), parent: cur, closed: false };
        nodes.set(k, n); open.push(n);
      }
    }
  }
  if (best === start) return null;
  const path = [];
  for (let n = best; n && n !== start; n = n.parent) path.push({ x: n.x, y: n.y, z: n.z });
  path.reverse();
  return path;
}

// ---------- skin atlas ----------
const MobAtlas = {
  S: 512, canvas: null, ctx: null, img: null, x: 1, y: 1, rowH: 0, tex: null,
  init() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = this.S;
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(this.S, this.S);
  },
  alloc(w, h) {
    if (this.x + w + 1 > this.S) { this.x = 1; this.y += this.rowH + 1; this.rowH = 0; }
    const r = { x: this.x, y: this.y };
    this.x += w + 1; this.rowH = Math.max(this.rowH, h);
    return r;
  },
  set(x, y, c) {
    const i = (y * this.S + x) * 4, d = this.img.data;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] === undefined ? 255 : c[3];
  },
  finish() {
    this.ctx.putImageData(this.img, 0, 0);
    const t = this.tex = new THREE.CanvasTexture(this.canvas);
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  },
};

const FACE_NAMES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const FACE_IDX = { px: 0, nx: 1, py: 2, ny: 3, pz: 4, nz: 5 };

// Box geometry (size in 1/16 block pixels) with every face painted into the atlas, faces shaded by vertex colour
function mobBoxGeometry(size, paint, rng) {
  const [w, h, d] = size;
  const g = new THREE.BoxGeometry(w / 16, h / 16, d / 16);
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const shades = [0.72, 0.72, 1, 0.5, 0.86, 0.86];
  const uv = g.attributes.uv, colors = [], S = MobAtlas.S, e = 0.02;
  for (let f = 0; f < 6; f++) {
    const fw = Math.max(1, Math.round(dims[f][0])), fh = Math.max(1, Math.round(dims[f][1]));
    const r = MobAtlas.alloc(fw, fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const c = paint(FACE_NAMES[f], x, y, fw, fh, rng);
      if (c) MobAtlas.set(r.x + x, r.y + y, c);
    }
    for (let v = 0; v < 4; v++) {
      const k = f * 4 + v, ux = uv.getX(k), uy = uv.getY(k);
      uv.setXY(k, (r.x + (ux > 0.5 ? fw - e : e)) / S, 1 - (r.y + (uy > 0.5 ? e : fh - e)) / S);
      colors.push(shades[f], shades[f], shades[f]);
    }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

function noisy(c, v, rng) { const f = 1 + (rng() - 0.5) * v; return [c[0] * f, c[1] * f, c[2] * f, 255]; }
// painter: base colour with noise, optional per-face overrides returning a colour, null (transparent) or undefined (use base)
function P(base, v, faces) {
  return (face, x, y, w, h, rng) => {
    if (faces) {
      const fn = faces[face] || faces.all;
      if (fn) { const r = fn(x, y, w, h, rng, face); if (r !== undefined) return r; }
    }
    return noisy(base, v === undefined ? 0.12 : v, rng);
  };
}
const px = map => (x, y) => map[x + ',' + y];

// colours
const K = [18, 18, 18], WH = [240, 240, 240];
const PINK = [238, 160, 158], PINK_D = [218, 128, 130];
const COW_B = [72, 52, 38], COW_W = [232, 230, 224], MUZZLE = [206, 176, 156];
const SHEEP_SKIN = [226, 204, 184], SHEEP_FACE = [218, 200, 178], WOOL_BASE = [246, 246, 246];
const Z_SKIN = [92, 142, 78], Z_HAIR = [54, 90, 46], Z_SHIRT = [42, 118, 126], Z_PANTS = [58, 54, 124], Z_SHOE = [70, 70, 70];
// a mummy's bandages: strips wound round at a slant, here and there a dark gap
const MU_WRAP = [214, 198, 150], MU_WRAP_D = [180, 162, 116], MU_GAP = [72, 58, 40];
const mummyWrap = (x, y, w, h, rng) => (rng() < 0.07 ? noisy(MU_GAP, 0.2, rng) : noisy((y + (x >> 1)) % 3 === 0 ? MU_WRAP_D : MU_WRAP, 0.08, rng));
const BONE_C = [204, 204, 198], BONE_D = [150, 150, 144];
const SP = [52, 44, 38], SP_L = [86, 72, 60];
const V_SKIN = [186, 134, 104], V_SKIN_D = [160, 112, 86], V_BROW = [66, 46, 34];
const ROBE = [226, 226, 226];   // painted light grey, tinted per profession
const IRON = [216, 208, 196], IRON_D = [176, 166, 154], VINE = [72, 122, 44];

// creeper: green camouflage, the famous face
const CREEP = [94, 178, 62], CREEP_D = [56, 118, 40], CREEP_L = [152, 212, 120];
const creeperSpots = (x, y, w, h, rng) => { const r = rng(); return r < 0.15 ? noisy(CREEP_D, 0.1, rng) : r < 0.26 ? noisy(CREEP_L, 0.1, rng) : undefined; };
const creeperPaint = P(CREEP, 0.1, { all: creeperSpots });
const creeperFace = P(CREEP, 0.1, {
  all: creeperSpots,
  pz: (x, y) => (((y === 2 || y === 3) && (x === 1 || x === 2 || x === 5 || x === 6)) || (y === 4 && (x === 3 || x === 4)) ||
    ((y === 5 || y === 6) && x >= 2 && x <= 5) || (y === 7 && (x === 2 || x === 5)) ? [22, 28, 20] : undefined),
});
const CHICK_W = [242, 242, 238], BEAK = [236, 168, 40], WATTLE = [204, 30, 30];
const WOLF = [214, 210, 204], WOLF_D = [170, 164, 156];
const wolfFur = P(WOLF, 0.08, { all: (x, y, w, h, rng, face) => (face === 'py' && rng() < 0.45 ? noisy(WOLF_D, 0.08, rng) : undefined) });
// food that makes an animal follow a player, breed and grow up (and heals a tamed wolf)
const MEATS = [282, 283, 284, 285, 286, 287, 288, 367, 368];   // the raw and cooked meats and rotten flesh

const robePaint = P(ROBE, 0.08, { all: (x, y, w, h, rng) => (y >= h - 1 ? [178, 178, 178] : rng() < 0.05 ? [200, 200, 200] : undefined) });
// iron golem: cracked iron plates with vines growing over them
const ironPaint = vines => P(IRON, 0.07, {
  all: (x, y, w, h, rng, face) => {
    if (vines && face !== 'ny' && ((x * 5 + y * 3 + (x >> 2)) % 11 === 0 || (y > h - 4 && (x + y) % 3 === 0 && rng() < 0.6))) return noisy(VINE, 0.2, rng);
    if (rng() < 0.05) return noisy(IRON_D, 0.06, rng);
    return undefined;
  },
});

const cowSpots = (x, y, w, h, rng, face) => {
  const fi = FACE_IDX[face];
  const v = Math.sin(x * 0.75 + fi * 2.1) + Math.cos(y * 0.55 + fi * 1.3 + x * 0.3);
  return v > 0.95 ? noisy(COW_W, 0.05, rng) : undefined;
};
const woolPaint = P(WOOL_BASE, 0.1, { all: (x, y, w, h, rng) => ((x * 3 + y * 5 + ((y >> 1) & 1) * 4) % 7 === 0 ? [214, 214, 214] : undefined) });
const legHoof = (col, hoof, n) => P(col, 0.1, { all: (x, y, w, h) => (y >= h - n ? hoof : undefined), py: () => undefined });

const ribs = (x, y, w, h, rng, face) => {
  if (face === 'py' || face === 'ny') return undefined;
  if (face === 'pz' || face === 'nz') {
    if (y === 0 || x === 3 || x === 4) return noisy(BONE_C, 0.08, rng);
    if ((y === 2 || y === 4 || y === 6) && x >= 1 && x <= 6) return noisy(BONE_C, 0.08, rng);
    if (y >= 10 && x >= 1 && x <= 6) return noisy(BONE_D, 0.08, rng);
    return null;
  }
  return (y === 0 || y === 2 || y === 4 || y === 6 || y >= 10) ? noisy(BONE_C, 0.08, rng) : null;
};

const humanLegs = (shirt, pants, shoe) => P(pants, 0.08, { all: (x, y, w, h) => (y >= h - 2 ? shoe : undefined) });

function spiderLegs() {
  const out = [], zs = [2, 0.7, -0.7, -2], ang = [0.75, 0.25, -0.25, -0.75];
  for (let i = 0; i < 4; i++) for (const side of [1, -1]) {
    out.push({
      n: `leg${i}${side > 0 ? 'r' : 'l'}`, s: [14, 2, 2], p: [side * 3, 9, zs[i]], o: [side * 7, 0, 0],
      r: [0, -side * ang[i], -side * 0.55], anim: 'sleg', i, side,
      paint: P(SP, 0.15, { all: (x, y, w, h, rng) => (rng() < 0.12 ? SP_L : undefined) }),
    });
  }
  return out;
}

const MOB_DEFS = {
  pig: {
    name: '돼지', hostile: false, animal: true, w: 0.9, h: 0.9, eye: 0.6, hp: 10, speed: 1.1, panic: 2.5, stride: 4.2,
    parts: [
      { n: 'body', s: [10, 8, 16], p: [0, 10, 0], paint: P(PINK, 0.1) },
      { n: 'head', s: [8, 8, 8], p: [0, 12, 6], o: [0, 0, 3], anim: 'head', paint: P(PINK, 0.1, { pz: px({ '1,3': WH, '2,3': K, '5,3': K, '6,3': WH }) }) },
      { n: 'snout', parent: 'head', s: [4, 3, 1], p: [0, 11, 13.5], paint: P(PINK_D, 0.06, { pz: px({ '0,1': [120, 60, 62], '3,1': [120, 60, 62] }) }) },
      { n: 'leg0', s: [4, 6, 4], p: [-3, 6, 5], o: [0, -3, 0], anim: 'legA', paint: legHoof(PINK, [160, 100, 100], 1) },
      { n: 'leg1', s: [4, 6, 4], p: [3, 6, 5], o: [0, -3, 0], anim: 'legB', paint: legHoof(PINK, [160, 100, 100], 1) },
      { n: 'leg2', s: [4, 6, 4], p: [-3, 6, -5], o: [0, -3, 0], anim: 'legB', paint: legHoof(PINK, [160, 100, 100], 1) },
      { n: 'leg3', s: [4, 6, 4], p: [3, 6, -5], o: [0, -3, 0], anim: 'legA', paint: legHoof(PINK, [160, 100, 100], 1) },
    ],
    drops: m => [[m.fire > 0 ? I.COOKED_PORK : I.RAW_PORK, rnd(1, 3)]],
  },
  cow: {
    name: '소', hostile: false, animal: true, w: 0.9, h: 1.4, eye: 1.2, hp: 10, speed: 1.0, panic: 2.4, stride: 3.2,
    parts: [
      { n: 'body', s: [12, 10, 18], p: [0, 17, 0], paint: P(COW_B, 0.12, { all: cowSpots }) },
      {
        n: 'head', s: [8, 8, 6], p: [0, 20, 8], o: [0, 0, 3], anim: 'head', paint: P(COW_B, 0.1, {
          pz: (x, y) => (y === 3 && (x === 1 || x === 6) ? K : y === 3 && (x === 2 || x === 5) ? WH : (x === 3 || x === 4) && y < 6 ? COW_W : undefined),
        }),
      },
      { n: 'muzzle', parent: 'head', s: [4, 3, 1], p: [0, 17.5, 14.5], paint: P(MUZZLE, 0.06, { pz: px({ '0,1': [90, 70, 60], '3,1': [90, 70, 60] }) }) },
      { n: 'hornL', parent: 'head', s: [1, 3, 1], p: [-4.5, 24, 10.5], paint: P([222, 220, 206], 0.05, { all: (x, y) => (y === 0 ? [150, 150, 140] : undefined) }) },
      { n: 'hornR', parent: 'head', s: [1, 3, 1], p: [4.5, 24, 10.5], paint: P([222, 220, 206], 0.05, { all: (x, y) => (y === 0 ? [150, 150, 140] : undefined) }) },
      { n: 'leg0', s: [4, 12, 4], p: [-4, 12, 6], o: [0, -6, 0], anim: 'legA', paint: legHoof(COW_B, [56, 48, 44], 2) },
      { n: 'leg1', s: [4, 12, 4], p: [4, 12, 6], o: [0, -6, 0], anim: 'legB', paint: legHoof(COW_B, [56, 48, 44], 2) },
      { n: 'leg2', s: [4, 12, 4], p: [-4, 12, -6], o: [0, -6, 0], anim: 'legB', paint: legHoof(COW_B, [56, 48, 44], 2) },
      { n: 'leg3', s: [4, 12, 4], p: [4, 12, -6], o: [0, -6, 0], anim: 'legA', paint: legHoof(COW_B, [56, 48, 44], 2) },
    ],
    drops: m => {
      const d = [[m.fire > 0 ? I.STEAK : I.RAW_BEEF, rnd(1, 3)]];
      const l = rnd(0, 2); if (l) d.push([I.LEATHER, l]);
      return d;
    },
  },
  sheep: {
    name: '양', hostile: false, animal: true, w: 0.9, h: 1.3, eye: 1.1, hp: 8, speed: 1.0, panic: 2.4, stride: 3.2,
    parts: [
      { n: 'body', s: [8, 6, 16], p: [0, 16, 0], paint: P(SHEEP_SKIN, 0.08) },
      { n: 'wool', s: [12, 10, 18], p: [0, 16, 0], mat: 'wool', paint: woolPaint },
      {
        n: 'head', s: [6, 6, 8], p: [0, 18, 8], o: [0, 0, 3], anim: 'head',
        paint: P(SHEEP_FACE, 0.08, { pz: px({ '0,2': WH, '1,2': K, '4,2': K, '5,2': WH, '2,4': [200, 150, 150], '3,4': [200, 150, 150] }) }),
      },
      { n: 'headwool', parent: 'head', s: [7, 7, 5], p: [0, 18.5, 9.5], mat: 'wool', paint: woolPaint },
      { n: 'leg0', s: [4, 12, 4], p: [-3, 12, 5], o: [0, -6, 0], anim: 'legA', paint: legHoof(SHEEP_SKIN, [90, 80, 70], 1) },
      { n: 'leg1', s: [4, 12, 4], p: [3, 12, 5], o: [0, -6, 0], anim: 'legB', paint: legHoof(SHEEP_SKIN, [90, 80, 70], 1) },
      { n: 'leg2', s: [4, 12, 4], p: [-3, 12, -5], o: [0, -6, 0], anim: 'legB', paint: legHoof(SHEEP_SKIN, [90, 80, 70], 1) },
      { n: 'leg3', s: [4, 12, 4], p: [3, 12, -5], o: [0, -6, 0], anim: 'legA', paint: legHoof(SHEEP_SKIN, [90, 80, 70], 1) },
      { n: 'lw0', parent: 'leg0', s: [5, 6, 5], p: [-3, 12, 5], o: [0, -3, 0], mat: 'wool', paint: woolPaint },
      { n: 'lw1', parent: 'leg1', s: [5, 6, 5], p: [3, 12, 5], o: [0, -3, 0], mat: 'wool', paint: woolPaint },
      { n: 'lw2', parent: 'leg2', s: [5, 6, 5], p: [-3, 12, -5], o: [0, -3, 0], mat: 'wool', paint: woolPaint },
      { n: 'lw3', parent: 'leg3', s: [5, 6, 5], p: [3, 12, -5], o: [0, -3, 0], mat: 'wool', paint: woolPaint },
    ],
    drops: m => {
      const d = [[m.fire > 0 ? I.COOKED_MUTTON : I.RAW_MUTTON, rnd(1, 2)]];
      if (!m.sheared) d.push([WOOL_COLORS[m.color].id, 1]);
      return d;
    },
  },
  zombie: {
    name: '좀비', hostile: true, undead: true, zombieLike: true, w: 0.6, h: 1.95, eye: 1.74, hp: 20, armor: 2, speed: 1.0, chase: 2.6, follow: 35,
    stride: 3.0, damage: [0, 2, 3, 4.5], cause: '좀비에게 살해당했습니다',
    parts: [
      { n: 'legL', s: [4, 12, 4], p: [-2, 12, 0], o: [0, -6, 0], anim: 'legA', paint: humanLegs(Z_SHIRT, Z_PANTS, Z_SHOE) },
      { n: 'legR', s: [4, 12, 4], p: [2, 12, 0], o: [0, -6, 0], anim: 'legB', paint: humanLegs(Z_SHIRT, Z_PANTS, Z_SHOE) },
      { n: 'body', s: [8, 12, 4], p: [0, 24, 0], o: [0, -6, 0], paint: P(Z_SHIRT, 0.1, { all: (x, y, w, h, rng) => (y >= h - 1 ? Z_PANTS : rng() < 0.06 ? Z_SKIN : undefined) }) },
      {
        n: 'head', s: [8, 8, 8], p: [0, 24, 0], o: [0, 4, 0], anim: 'head', paint: P(Z_SKIN, 0.12, {
          pz: (x, y) => (y < 2 ? Z_HAIR : y === 4 && (x === 1 || x === 2 || x === 5 || x === 6) ? [16, 26, 16] :
            y === 5 && (x === 3 || x === 4) ? [66, 104, 56] : y === 6 && x >= 2 && x <= 5 ? [46, 76, 40] : undefined),
          py: () => Z_HAIR, px: (x, y) => (y < 3 ? Z_HAIR : undefined), nx: (x, y) => (y < 3 ? Z_HAIR : undefined), nz: (x, y) => (y < 5 ? Z_HAIR : undefined),
        }),
      },
      { n: 'armL', s: [4, 12, 4], p: [-6, 22, 0], o: [0, -4, 0], anim: 'armL', paint: P(Z_SKIN, 0.12, { all: (x, y) => (y < 4 ? Z_SHIRT : undefined) }) },
      { n: 'armR', s: [4, 12, 4], p: [6, 22, 0], o: [0, -4, 0], anim: 'armR', paint: P(Z_SKIN, 0.12, { all: (x, y) => (y < 4 ? Z_SHIRT : undefined) }) },
    ],
    drops: (m, byPlayer) => {
      const d = [], n = rnd(0, 2);
      if (n) d.push([I.ROTTEN_FLESH, n]);
      if (byPlayer && Math.random() < 0.025) d.push([I.IRON_INGOT, 1]);
      return d;
    },
  },
  // the desert's zombie: wrapped in old bandages, it doesn't burn in the sun, and its touch makes you hungry
  mummy: {
    name: '미라', hostile: true, undead: true, zombieLike: true, sunProof: true, hungerHit: true, w: 0.6, h: 1.95, eye: 1.74, hp: 20, armor: 2,
    speed: 1.0, chase: 2.6, follow: 35, stride: 3.0, damage: [0, 2, 3, 4.5], cause: '미라에게 살해당했습니다',
    parts: [
      { n: 'legL', s: [4, 12, 4], p: [-2, 12, 0], o: [0, -6, 0], anim: 'legA', paint: P(MU_WRAP, 0.08, { all: mummyWrap }) },
      { n: 'legR', s: [4, 12, 4], p: [2, 12, 0], o: [0, -6, 0], anim: 'legB', paint: P(MU_WRAP, 0.08, { all: mummyWrap }) },
      { n: 'body', s: [8, 12, 4], p: [0, 24, 0], o: [0, -6, 0], paint: P(MU_WRAP, 0.08, { all: mummyWrap }) },
      {
        n: 'head', s: [8, 8, 8], p: [0, 24, 0], o: [0, 4, 0], anim: 'head', paint: P(MU_WRAP, 0.08, {
          pz: (x, y, w, h, rng) => (y === 3 && x >= 1 && x <= 6 ? MU_GAP : y === 4 && (x === 2 || x === 5) ? [250, 186, 64] : y === 4 && (x === 1 || x === 6) ? MU_GAP
            : y === 6 && x >= 3 && x <= 4 ? MU_GAP : mummyWrap(x, y, w, h, rng)),
          all: mummyWrap,
        }),
      },
      { n: 'armL', s: [4, 12, 4], p: [-6, 22, 0], o: [0, -4, 0], anim: 'armL', paint: P(MU_WRAP, 0.08, { all: mummyWrap }) },
      { n: 'armR', s: [4, 12, 4], p: [6, 22, 0], o: [0, -4, 0], anim: 'armR', paint: P(MU_WRAP, 0.08, { all: mummyWrap }) },
    ],
    drops: (m, byPlayer) => {
      const d = [], n = rnd(0, 2);
      if (n) d.push([I.ROTTEN_FLESH, n]);
      if (byPlayer && Math.random() < 0.04) d.push([I.GOLD_NUGGET, rnd(1, 3)]);
      return d;
    },
  },
  skeleton: {
    name: '스켈레톤', hostile: true, undead: true, w: 0.6, h: 1.99, eye: 1.74, hp: 20, speed: 1.0, chase: 2.8, follow: 16,
    stride: 3.0, cause: '스켈레톤의 화살에 맞았습니다',
    parts: [
      { n: 'legL', s: [2, 12, 2], p: [-2, 12, 0], o: [0, -6, 0], anim: 'legA', paint: P(BONE_C, 0.08) },
      { n: 'legR', s: [2, 12, 2], p: [2, 12, 0], o: [0, -6, 0], anim: 'legB', paint: P(BONE_C, 0.08) },
      { n: 'body', s: [8, 12, 4], p: [0, 24, 0], o: [0, -6, 0], paint: P(BONE_C, 0.08, { all: ribs }) },
      {
        n: 'head', s: [8, 8, 8], p: [0, 24, 0], o: [0, 4, 0], anim: 'head', paint: P(BONE_C, 0.08, {
          pz: (x, y) => ((y === 3 || y === 4) && (x === 1 || x === 2 || x === 5 || x === 6) ? [36, 36, 36] :
            y === 5 && (x === 3 || x === 4) ? [96, 96, 96] : y === 6 && x >= 1 && x <= 6 ? (x % 2 ? [60, 60, 60] : [226, 226, 220]) : undefined),
        }),
      },
      { n: 'armL', s: [2, 12, 2], p: [-5, 22, 0], o: [0, -4, 0], anim: 'armL', paint: P(BONE_C, 0.08) },
      { n: 'armR', s: [2, 12, 2], p: [5, 22, 0], o: [0, -4, 0], anim: 'armR', paint: P(BONE_C, 0.08) },
    ],
    drops: () => {
      const d = [], b = rnd(0, 2), a = rnd(0, 2);
      if (b) d.push([I.BONE, b]);
      if (a) d.push([I.ARROW, a]);
      return d;
    },
  },
  spider: {
    name: '거미', hostile: true, climbs: true, w: 1.4, h: 0.9, eye: 0.65, hp: 16, speed: 1.2, chase: 3.4, follow: 16,
    stride: 3.4, damage: [0, 2, 2, 3], cause: '거미에게 살해당했습니다',
    parts: [
      { n: 'thorax', s: [6, 6, 6], p: [0, 9, 0], paint: P(SP, 0.15) },
      {
        n: 'abdomen', s: [10, 8, 12], p: [0, 10, -3], o: [0, 0, -6], paint: P(SP, 0.15, {
          all: (x, y, w, h, rng) => (rng() < 0.1 ? SP_L : undefined),
          py: (x, y, w, h, rng) => ((x === 4 || x === 5) && y > 2 && y < 9) || (y === 5 && x > 1 && x < 8) ? [96, 40, 34] : rng() < 0.1 ? SP_L : undefined,
        }),
      },
      {
        n: 'head', s: [8, 8, 8], p: [0, 9, 3], o: [0, 0, 4], anim: 'head', paint: P(SP, 0.15, {
          pz: (x, y) => (y === 3 && (x === 1 || x === 2 || x === 5 || x === 6) ? [190, 20, 20] : y === 2 && (x === 0 || x === 7) ? [190, 20, 20] :
            y === 7 && (x === 2 || x === 5) ? [24, 20, 18] : undefined),
        }),
      },
      { n: 'eyeL', parent: 'head', s: [2, 1, 0.25], p: [-2, 9.5, 11.1], mat: 'glow', paint: P([255, 40, 40], 0) },
      { n: 'eyeR', parent: 'head', s: [2, 1, 0.25], p: [2, 9.5, 11.1], mat: 'glow', paint: P([255, 40, 40], 0) },
      { n: 'eyeL2', parent: 'head', s: [1, 1, 0.25], p: [-3.5, 10.5, 11.1], mat: 'glow', paint: P([255, 40, 40], 0) },
      { n: 'eyeR2', parent: 'head', s: [1, 1, 0.25], p: [3.5, 10.5, 11.1], mat: 'glow', paint: P([255, 40, 40], 0) },
      ...spiderLegs(),
    ],
    drops: (m, byPlayer) => {
      const d = [], s = rnd(0, 2);
      if (s) d.push([I.STRING, s]);
      if (byPlayer && Math.random() < 1 / 3) d.push([I.SPIDER_EYE, 1]);
      return d;
    },
  },
  villager: {
    name: '주민', villager: true, opensDoors: true, w: 0.6, h: 1.95, eye: 1.62, hp: 20, speed: 0.8, panic: 2.7, stride: 3.0,
    parts: [
      { n: 'legL', s: [4, 12, 4], p: [-2, 12, 0], o: [0, -6, 0], anim: 'legA', paint: P([92, 70, 52], 0.08) },
      { n: 'legR', s: [4, 12, 4], p: [2, 12, 0], o: [0, -6, 0], anim: 'legB', paint: P([92, 70, 52], 0.08) },
      { n: 'body', s: [8, 12, 6], p: [0, 24, 0], o: [0, -6, 0], mat: 'robe', paint: robePaint },
      { n: 'robe', s: [8.6, 17, 6.6], p: [0, 24, 0], o: [0, -8.5, 0], mat: 'robe', paint: robePaint },
      {
        n: 'head', s: [8, 10, 8], p: [0, 24, 0], o: [0, 5, 0], anim: 'head', paint: P(V_SKIN, 0.07, {
          pz: (x, y) => (y === 3 && x >= 1 && x <= 6 ? V_BROW : y === 4 && (x === 1 || x === 6) ? WH : y === 4 && (x === 2 || x === 5) ? [46, 140, 60]
            : y === 8 && x >= 3 && x <= 4 ? V_SKIN_D : undefined),
        }),
      },
      { n: 'nose', parent: 'head', s: [2, 4, 2], p: [0, 26, 5], paint: P(V_SKIN_D, 0.06) },
      // folded arms
      { n: 'arms', s: [8, 4, 4], p: [0, 18.5, 4], mat: 'robe', paint: robePaint },
      { n: 'armL', s: [4, 8, 4], p: [-6, 23, 0], o: [0, -4, 0], r: [-0.8, 0, 0], mat: 'robe', paint: robePaint },
      { n: 'armR', s: [4, 8, 4], p: [6, 23, 0], o: [0, -4, 0], r: [-0.8, 0, 0], mat: 'robe', paint: robePaint },
    ],
    drops: () => [],
  },
  iron_golem: {
    name: '철 골렘', golem: true, heavy: true, noFall: true, w: 1.4, h: 2.7, eye: 2.3, hp: 100, speed: 0.6, chase: 1.9, stride: 1.6,
    cause: '철 골렘에게 살해당했습니다',
    parts: [
      { n: 'legL', s: [6, 16, 5], p: [-4, 16, 0], o: [0, -8, 0], anim: 'legA', paint: ironPaint(false) },
      { n: 'legR', s: [6, 16, 5], p: [4, 16, 0], o: [0, -8, 0], anim: 'legB', paint: ironPaint(false) },
      { n: 'waist', s: [9, 5, 6], p: [0, 18.5, 0], paint: ironPaint(false) },
      { n: 'body', s: [18, 12, 11], p: [0, 27, 0], paint: ironPaint(true) },
      {
        n: 'head', s: [8, 10, 8], p: [0, 33, 1.5], o: [0, 5, 0], anim: 'head', paint: P(IRON, 0.07, {
          pz: (x, y) => (y === 3 ? IRON_D : y === 4 && (x === 1 || x === 2 || x === 5 || x === 6) ? (x === 2 || x === 5 ? [120, 24, 16] : [60, 40, 36]) : undefined),
        }),
      },
      { n: 'nose', parent: 'head', s: [2, 4, 2], p: [0, 36, 6.5], paint: P(IRON_D, 0.06) },
      { n: 'armL', s: [4, 30, 6], p: [-11, 31, 0], o: [0, -13, 0], anim: 'garm', side: 1, paint: ironPaint(true) },
      { n: 'armR', s: [4, 30, 6], p: [11, 31, 0], o: [0, -13, 0], anim: 'garm', side: -1, paint: ironPaint(true) },
    ],
    drops: () => { const d = [[I.IRON_INGOT, rnd(3, 5)]], f = rnd(0, 2); if (f) d.push([B.FLOWER_RED, f]); return d; },
  },
  creeper: {
    name: 'X리퍼', hostile: true, creeper: true, w: 0.6, h: 1.7, eye: 1.45, hp: 20, speed: 1.0, chase: 2.6, follow: 16, stride: 3.6,
    cause: 'X리퍼에게 폭파당했습니다',
    parts: [
      { n: 'leg0', s: [4, 6, 4], p: [-2, 6, 4], o: [0, -3, 0], anim: 'legA', paint: creeperPaint },
      { n: 'leg1', s: [4, 6, 4], p: [2, 6, 4], o: [0, -3, 0], anim: 'legB', paint: creeperPaint },
      { n: 'leg2', s: [4, 6, 4], p: [-2, 6, -4], o: [0, -3, 0], anim: 'legB', paint: creeperPaint },
      { n: 'leg3', s: [4, 6, 4], p: [2, 6, -4], o: [0, -3, 0], anim: 'legA', paint: creeperPaint },
      { n: 'body', s: [8, 12, 4], p: [0, 6, 0], o: [0, 6, 0], paint: creeperPaint },
      { n: 'head', s: [8, 8, 8], p: [0, 18, 0], o: [0, 4, 0], anim: 'head', paint: creeperFace },
    ],
    drops: () => { const n = rnd(0, 2); return n ? [[I.GUNPOWDER, n]] : []; },
  },
  chicken: {
    name: '닭', animal: true, w: 0.4, h: 0.7, eye: 0.6, hp: 4, speed: 1.0, panic: 2.6, stride: 6.5, noFall: true, flutter: true,
    parts: [
      { n: 'body', s: [6, 6, 8], p: [0, 8, 0], paint: P(CHICK_W, 0.05) },
      { n: 'head', s: [4, 6, 3], p: [0, 9, 3.5], o: [0, 3, 0.5], anim: 'head', paint: P(CHICK_W, 0.05, { pz: px({ '0,1': K, '3,1': K }) }) },
      { n: 'beak', parent: 'head', s: [4, 2, 2], p: [0, 13, 6], paint: P(BEAK, 0.06) },
      { n: 'wattle', parent: 'head', s: [2, 2, 2], p: [0, 11, 5.5], paint: P(WATTLE, 0.06) },
      { n: 'wingL', s: [1, 4, 6], p: [-3.5, 11, 0], o: [0, -2, 0], anim: 'wing', side: 1, paint: P(CHICK_W, 0.05) },
      { n: 'wingR', s: [1, 4, 6], p: [3.5, 11, 0], o: [0, -2, 0], anim: 'wing', side: -1, paint: P(CHICK_W, 0.05) },
      { n: 'legL', s: [1, 5, 1], p: [-1.5, 5, 0.5], o: [0, -2.5, 0], anim: 'legA', paint: P(BEAK, 0.06) },
      { n: 'legR', s: [1, 5, 1], p: [1.5, 5, 0.5], o: [0, -2.5, 0], anim: 'legB', paint: P(BEAK, 0.06) },
    ],
    drops: m => { const d = [[m.fire > 0 ? I.COOKED_CHICKEN : I.RAW_CHICKEN, 1]], f = rnd(0, 2); if (f) d.push([I.FEATHER, f]); return d; },
  },
  wolf: {
    name: '늑대', wolf: true, w: 0.6, h: 0.85, eye: 0.68, hp: 8, speed: 1.1, chase: 3.6, stride: 4.5,
    cause: '늑대에게 물려 죽었습니다',
    parts: [
      { n: 'body', s: [6, 6, 9], p: [0, 11, -1.5], paint: wolfFur },
      { n: 'mane', s: [8, 7, 6], p: [0, 11.5, 3], paint: wolfFur },
      { n: 'collar', s: [8.6, 1.6, 6.6], p: [0, 13.6, 3], mat: 'collar', paint: P([236, 236, 236], 0) },
      {
        n: 'head', s: [6, 6, 4], p: [0, 12.5, 6], o: [0, 0, 2], anim: 'head',
        paint: P(WOLF, 0.08, { pz: px({ '1,2': K, '4,2': K, '1,1': WOLF_D, '4,1': WOLF_D }) }),
      },
      { n: 'snout', parent: 'head', s: [3, 3, 4], p: [0, 11, 12], paint: P([200, 190, 180], 0.06, { pz: px({ '1,0': [36, 32, 32], '0,0': [70, 64, 60], '2,0': [70, 64, 60] }) }) },
      { n: 'earL', parent: 'head', s: [2, 2, 1], p: [-2, 16.5, 7.5], paint: wolfFur },
      { n: 'earR', parent: 'head', s: [2, 2, 1], p: [2, 16.5, 7.5], paint: wolfFur },
      { n: 'leg0', s: [2, 8, 2], p: [-1.5, 8, 4], o: [0, -4, 0], anim: 'legA', paint: wolfFur },
      { n: 'leg1', s: [2, 8, 2], p: [1.5, 8, 4], o: [0, -4, 0], anim: 'legB', paint: wolfFur },
      { n: 'leg2', s: [2, 8, 2], p: [-1.5, 8, -5], o: [0, -4, 0], anim: 'legB', paint: wolfFur },
      { n: 'leg3', s: [2, 8, 2], p: [1.5, 8, -5], o: [0, -4, 0], anim: 'legA', paint: wolfFur },
      { n: 'tail', s: [2, 8, 2], p: [0, 13, -6], o: [0, -4, 0], r: [0.7, 0, 0], anim: 'tail', paint: wolfFur },
    ],
    drops: () => [],
  },
};
// ---------- the Nether ----------
const GHAST_W = [242, 242, 242], GHAST_D = [206, 206, 210];
const ghastSkin = P(GHAST_W, 0.05, { all: (x, y, w, h, rng, face) => (face === 'ny' ? noisy(GHAST_D, 0.05, rng) : rng() < 0.05 ? noisy(GHAST_D, 0.05, rng) : undefined) });
// the face sits on a thin plate in front of the body: eyes shut, or eyes and mouth wide open (about to shoot)
const ghastFace = open => (face, x, y) => {
  if (face !== 'pz') return null;
  if (!open) return (y === 6 && ((x >= 3 && x <= 5) || (x >= 10 && x <= 12))) || (y === 11 && x >= 6 && x <= 9) ? [92, 92, 96] : null;
  if (y >= 4 && y <= 6 && ((x >= 3 && x <= 5) || (x >= 10 && x <= 12))) return [26, 26, 30];
  if (y === 7 && (x === 4 || x === 11)) return [190, 50, 50];
  return y >= 9 && y <= 12 && x >= 5 && x <= 10 ? [30, 22, 24] : null;
};
const ghastTentacles = () => {
  const out = [], L = [9, 12, 8, 13, 10, 7, 11, 9, 12];
  let i = 0;
  for (const z of [-5, 0, 5]) for (const x of [-5, 0, 5]) { out.push({ n: 'tent' + i, s: [2, L[i], 2], p: [x, 0, z], o: [0, -L[i] / 2, 0], anim: 'tent', i, paint: ghastSkin }); i++; }
  return out;
};
const BLAZE_Y = [252, 204, 48], BLAZE_O = [236, 128, 22], BLAZE_D = [160, 76, 10];
const blazeRods = () => {
  const out = [], R = [9, 7, 5], Y = [16, 10, 4];
  for (let ring = 0; ring < 3; ring++) for (let k = 0; k < 4; k++) {
    out.push({ n: `rod${ring}${k}`, s: [2, 8, 2], p: [R[ring], Y[ring], 0], anim: 'brod', ring, k, rad: R[ring], paint: P(BLAZE_O, 0.15, { all: (x, y, w, h, rng) => (y === 0 ? BLAZE_Y : rng() < 0.2 ? BLAZE_D : undefined) }) });
  }
  return out;
};
const MAGMA_R = [94, 22, 10], MAGMA_O = [244, 124, 24];
const magmaSkin = P(MAGMA_R, 0.15, {
  all: (x, y, w, h, rng) => (y % 3 === 1 && rng() < 0.75 ? noisy(MAGMA_O, 0.2, rng) : rng() < 0.1 ? [40, 10, 6] : undefined),
  pz: (x, y, w, h, rng) => ((y === 2 || y === 3) && (x === 1 || x === 2 || x === 5 || x === 6) ? [255, 210, 60] : y % 3 === 1 && rng() < 0.75 ? noisy(MAGMA_O, 0.2, rng) : undefined),
});
// piglins: wide snouted heads; a zombified piglin's skin is rotting, with bone showing
const PIG_SKIN = [226, 156, 132], PIG_D = [196, 122, 104], PIG_CLOTH = [104, 72, 44], GOLD_C = [250, 210, 64];
const ZP_SKIN = [232, 150, 150], ZP_ROT = [100, 146, 74];
const piglinParts = zombie => {
  const skin = zombie ? ZP_SKIN : PIG_SKIN;
  const flesh = P(skin, 0.1, { all: (x, y, w, h, rng) => (zombie && rng() < 0.22 ? noisy(ZP_ROT, 0.15, rng) : undefined) });
  return [
    { n: 'legL', s: [4, 12, 4], p: [-2, 12, 0], o: [0, -6, 0], anim: 'legA', paint: P(PIG_CLOTH, 0.12, { all: (x, y, w, h) => (y >= h - 3 ? skin : undefined) }) },
    { n: 'legR', s: [4, 12, 4], p: [2, 12, 0], o: [0, -6, 0], anim: 'legB', paint: P(PIG_CLOTH, 0.12, { all: (x, y, w, h) => (y >= h - 3 ? skin : undefined) }) },
    {
      n: 'body', s: [8, 12, 4], p: [0, 24, 0], o: [0, -6, 0], paint: P(skin, 0.1, {
        all: (x, y, w, h, rng, face) => (y >= h - 2 ? (zombie ? PIG_CLOTH : (x % 3 === 0 ? GOLD_C : PIG_CLOTH)) : zombie && face === 'pz' && x >= 4 && y >= 2 && y <= 8 && y % 2 === 0 ? BONE_C
          : zombie && rng() < 0.25 ? noisy(ZP_ROT, 0.15, rng) : undefined),
      }),
    },
    {
      n: 'head', s: [10, 8, 8], p: [0, 24, 0], o: [0, 4, 0], anim: 'head', paint: P(skin, 0.08, {
        pz: (x, y, w, h, rng) => (y === 3 && (x === 2 || x === 7) ? (zombie && x === 7 ? [60, 90, 50] : WH) : y === 3 && (x === 3 || x === 6) ? K
          : y <= 1 ? (zombie ? undefined : PIG_D) : zombie && rng() < 0.2 ? noisy(ZP_ROT, 0.15, rng) : undefined),
        all: (x, y, w, h, rng) => (zombie && rng() < 0.2 ? noisy(ZP_ROT, 0.15, rng) : undefined),
      }),
    },
    { n: 'snout', parent: 'head', s: [4, 4, 1], p: [0, 26, 4.5], paint: P(PIG_D, 0.06, { pz: px({ '1,2': [110, 50, 50], '2,2': [110, 50, 50] }) }) },
    { n: 'tuskL', parent: 'head', s: [1, 2, 1], p: [-2.5, 25, 4.5], paint: P(zombie ? BONE_C : GOLD_C, 0.05) },
    { n: 'tuskR', parent: 'head', s: [1, 2, 1], p: [2.5, 25, 4.5], paint: P(zombie ? BONE_C : GOLD_C, 0.05) },
    { n: 'earL', parent: 'head', s: [1, 5, 4], p: [-5.5, 29, 0], r: [0, 0, 0.5], paint: flesh },
    { n: 'earR', parent: 'head', s: [1, 5, 4], p: [5.5, 29, 0], r: [0, 0, -0.5], paint: flesh },
    { n: 'armL', s: [4, 12, 4], p: [-6, 22, 0], o: [0, -4, 0], anim: 'armL', paint: flesh },
    { n: 'armR', s: [4, 12, 4], p: [6, 22, 0], o: [0, -4, 0], anim: 'armR', paint: flesh },
  ];
};
const WITHER_B = [52, 52, 54], WITHER_D = [28, 28, 30];
const witherRibs = (x, y, w, h, rng, face) => {
  const r = ribs(x, y, w, h, rng, face);
  return r ? noisy(WITHER_B, 0.1, rng) : r;
};

Object.assign(MOB_DEFS, {
  ghast: {
    name: 'X스트', hostile: true, ghast: true, flies: true, fireImmune: true, noFall: true, w: 4, h: 4, eye: 2.6, hp: 10, speed: 1.6, follow: 64, scale: 4, xp: 5,
    cause: 'X스트의 화염구에 맞았습니다',
    parts: [
      { n: 'body', s: [16, 16, 16], p: [0, 8, 0], paint: ghastSkin },
      { n: 'faceA', s: [16, 16, 0.2], p: [0, 8, 8.15], paint: ghastFace(false) },
      { n: 'faceB', s: [16, 16, 0.2], p: [0, 8, 8.15], paint: ghastFace(true) },
      ...ghastTentacles(),
    ],
    drops: () => { const d = [], g = rnd(0, 2), t = rnd(0, 1); if (g) d.push([I.GUNPOWDER, g]); if (t) d.push([I.GHAST_TEAR, t]); return d; },
  },
  zombified_piglin: {
    name: '좀비 X글린', hostile: true, undead: true, neutral: true, piglinLike: true, fireImmune: true, w: 0.6, h: 1.95, eye: 1.79, hp: 20, armor: 2,
    speed: 1.0, chase: 3.0, follow: 35, stride: 3.0, damage: [0, 5, 8, 12], cause: '좀비 X글린에게 살해당했습니다', holds: 'gold_sword',
    parts: piglinParts(true),
    drops: (m, byPlayer) => {
      const d = [], f = rnd(0, 1), n = rnd(0, 1);
      if (f) d.push([I.ROTTEN_FLESH, f]);
      if (n) d.push([I.GOLD_NUGGET, n]);
      if (byPlayer && Math.random() < 0.025) d.push([I.GOLD_INGOT, 1]);
      return d;
    },
  },
  piglin: {
    name: 'X글린', hostile: true, piglin: true, piglinLike: true, w: 0.6, h: 1.95, eye: 1.79, hp: 16, speed: 1.0, chase: 3.1, follow: 16, stride: 3.0,
    damage: [0, 4, 6, 9], cause: 'X글린에게 살해당했습니다', holds: 'gold_sword',
    parts: piglinParts(false),
    drops: () => (Math.random() < 0.1 ? [[I.GOLD_NUGGET, rnd(1, 3)]] : []),
  },
  blaze: {
    name: 'X레이즈', hostile: true, blaze: true, hover: true, fireImmune: true, noFall: true, bright: true, w: 0.6, h: 1.8, eye: 1.5, hp: 20, speed: 1.2, chase: 2.6,
    follow: 48, stride: 2, damage: [0, 4, 6, 9], cause: 'X레이즈에게 불타 죽었습니다', xp: 10,
    parts: [
      {
        n: 'head', s: [8, 8, 8], p: [0, 20, 0], o: [0, 4, 0], anim: 'head', paint: P(BLAZE_Y, 0.1, {
          all: (x, y, w, h, rng) => (rng() < 0.15 ? BLAZE_O : undefined),
          pz: (x, y) => (y === 3 && (x === 1 || x === 2 || x === 5 || x === 6) ? [40, 24, 10] : y === 6 && x >= 2 && x <= 5 ? BLAZE_D : undefined),
        }),
      },
      ...blazeRods(),
    ],
    drops: (m, byPlayer) => { const n = byPlayer ? rnd(0, 1) : 0; return n ? [[I.BLAZE_ROD, n]] : []; },
  },
  magma_cube: {
    name: 'X그마 큐브', hostile: true, cube: true, sized: true, fireImmune: true, noFall: true, w: 0.52, h: 0.52, eye: 0.35, hp: 16, speed: 1.0, follow: 16, stride: 1,
    cause: 'X그마 큐브에게 살해당했습니다',
    parts: [{ n: 'body', s: [8, 8, 8], p: [0, 4, 0], paint: magmaSkin }],
    drops: m => (m.color > 1 && Math.random() < 0.25 ? [[I.MAGMA_CREAM, 1]] : []),
  },
  wither_skeleton: {
    name: 'X더 스켈레톤', hostile: true, undead: true, fireImmune: true, wither: true, w: 0.7, h: 2.4, eye: 2.1, hp: 20, speed: 1.0, chase: 3.0, follow: 16,
    stride: 3.0, damage: [0, 5, 8, 12], cause: 'X더 스켈레톤에게 살해당했습니다', holds: I.STONE_SWORD, scale: 1.2,
    parts: [
      { n: 'legL', s: [2, 12, 2], p: [-2, 12, 0], o: [0, -6, 0], anim: 'legA', paint: P(WITHER_B, 0.1) },
      { n: 'legR', s: [2, 12, 2], p: [2, 12, 0], o: [0, -6, 0], anim: 'legB', paint: P(WITHER_B, 0.1) },
      { n: 'body', s: [8, 12, 4], p: [0, 24, 0], o: [0, -6, 0], paint: P(WITHER_B, 0.1, { all: witherRibs }) },
      {
        n: 'head', s: [8, 8, 8], p: [0, 24, 0], o: [0, 4, 0], anim: 'head', paint: P(WITHER_B, 0.1, {
          pz: (x, y) => ((y === 3 || y === 4) && (x === 1 || x === 2 || x === 5 || x === 6) ? [8, 8, 8] :
            y === 5 && (x === 3 || x === 4) ? WITHER_D : y === 6 && x >= 1 && x <= 6 ? (x % 2 ? [12, 12, 12] : [86, 86, 88]) : undefined),
        }),
      },
      { n: 'armL', s: [2, 12, 2], p: [-5, 22, 0], o: [0, -4, 0], anim: 'armL', paint: P(WITHER_B, 0.1) },
      { n: 'armR', s: [2, 12, 2], p: [5, 22, 0], o: [0, -4, 0], anim: 'armR', paint: P(WITHER_B, 0.1) },
    ],
    drops: () => { const d = [], b = rnd(0, 2); if (Math.random() < 1 / 3) d.push([I.COAL, 1]); if (b) d.push([I.BONE, b]); return d; },
  },
});

// do they wear any gold? (piglins leave players in gold armour alone)
function wearsGold(g, pl) {
  const ids = pl === g.player ? g.inventory.armorIds() : (pl.armor || []);
  return ids.some(id => id >= I.ARMOR + 8 && id < I.ARMOR + 12);
}

MOB_DEFS.pig.food = [I.CARROT, I.POTATO];
MOB_DEFS.cow.food = MOB_DEFS.sheep.food = [I.WHEAT];
MOB_DEFS.chicken.food = [I.SEEDS];
MOB_DEFS.wolf.food = MEATS;
const PASSIVE_KINDS = [['pig', 10], ['cow', 8], ['sheep', 12], ['chicken', 10]];   // weights, as in the original
function pickAnimal() {
  let r = Math.random() * 40;
  for (const [t, w] of PASSIVE_KINDS) { r -= w; if (r < 0) return t; }
  return 'pig';
}

let GLOW_MAT = null, ENDER_GLOW_MAT = null, SHADOW_TEX = null, ARROW_GEO = null;
// what a mob holds: an item's icon, or a golden sword (an item this game doesn't have)
const _heldTex = {};
function heldTexture(k) {
  if (typeof k === 'number') return iconTexture(k);
  if (!_heldTex[k]) {
    const t = _heldTex[k] = new THREE.CanvasTexture(itemIconCanvas({ icon: 'sword', color: [250, 214, 60] }));
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
  }
  return _heldTex[k];
}

function buildMobAssets() {
  if (MobAtlas.tex) return;
  MobAtlas.init();
  for (const type in MOB_DEFS) {
    const rng = mulberry32(hashString(type));
    for (const p of MOB_DEFS[type].parts) p.geo = mobBoxGeometry(p.s, p.paint, rng);
  }
  MobAtlas.finish();
  GLOW_MAT = new THREE.MeshBasicMaterial({ color: 0xff3030 });
  ENDER_GLOW_MAT = new THREE.MeshBasicMaterial({ color: 0xe070ff });
  // soft round shadow
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const gr = ctx.createRadialGradient(16, 16, 2, 16, 16, 16);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, 32, 32);
  SHADOW_TEX = new THREE.CanvasTexture(c);
  // arrow: shaft, head, fletching (vertex coloured)
  const parts = [
    [0.035, 0.035, 0.5, 0, 0, 0, [0.55, 0.42, 0.24]],
    [0.07, 0.07, 0.08, 0, 0, 0.27, [0.45, 0.45, 0.48]],
    [0.1, 0.012, 0.12, 0, 0, -0.2, [0.92, 0.92, 0.92]],
    [0.012, 0.1, 0.12, 0, 0, -0.2, [0.92, 0.92, 0.92]],
  ];
  const pos = [], col = [], idx = [];
  for (const [sx, sy, sz, ox, oy, oz, cc] of parts) {
    const b = new THREE.BoxGeometry(sx, sy, sz);
    b.translate(ox, oy, oz);
    const base = pos.length / 3, pa = b.attributes.position;
    for (let i = 0; i < pa.count; i++) { pos.push(pa.getX(i), pa.getY(i), pa.getZ(i)); col.push(cc[0], cc[1], cc[2]); }
    const ia = b.index.array;
    for (let i = 0; i < ia.length; i++) idx.push(base + ia[i]);
    b.dispose();
  }
  ARROW_GEO = new THREE.BufferGeometry();
  ARROW_GEO.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  ARROW_GEO.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  ARROW_GEO.setIndex(idx);
}

function pickSheepColor() {
  const r = Math.random() * 100;
  if (r < 81.836) return 0;
  if (r < 86.836) return 1;
  if (r < 91.836) return 2;
  if (r < 96.836) return 3;
  if (r < 99.836) return 4;
  return 5;
}

// ======================================================================
class Mob {
  constructor(mgr, type, x, y, z, o) {
    o = o || {};
    this.mgr = mgr; this.game = mgr.game; this.type = type; this.def = MOB_DEFS[type];
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3();
    this.yaw = o.yaw !== undefined ? o.yaw : Math.random() * Math.PI * 2;
    this.bodyYaw = this.yaw; this.lookYaw = this.yaw; this.headYaw = 0; this.headPitch = 0; this.lookPitch = 0;
    this.age = o.age || 0;          // < 0: a baby, seconds until it grows up
    this.owner = o.owner || null;   // a tamed wolf: its owner's name
    this.sitting = !!o.sit;
    if (this.def.sized) this.color = o.color || [1, 2, 4][rnd(0, 2)];   // magma cube: size 1, 2 or 4
    this.health = o.hp !== undefined ? o.hp : this.maxHp;
    this.setSize();
    this.loveT = 0; this.breedT = 0; this.breedCD = o.bcd || 0;   // breeding: in love, close to a mate, cooldown
    this.temptT = Math.random(); this.tempter = null;             // a player holding this animal's food
    this.angryT = 0;                                              // a wild wolf that was attacked
    this.fuse = 0; this.ignited = false;                          // creeper
    this.eggT = 300 + Math.random() * 300;                        // chicken: until the next egg
    this.trade = o.trade || null;                                 // villager: offers, level, experience
    this.busyT = 0;                                               // villager: standing still while someone trades
    this.onGround = false; this.collidedH = false; this.inWater = false; this.submerged = false; this.inLava = false;
    this.hurtT = 0; this.invuln = 0; this.lastDmg = 0; this.deathT = -1; this.fire = 0; this.fireT = 0; this.lavaT = 0; this.sunT = Math.random();
    this.fallPeak = null;
    this.moveDir = { x: 0, z: 0 }; this.moving = false; this.moveSpeed = 0; this.wantJump = false;
    this.walkPhase = 0; this.walkAmt = 0; this.swingT = 0;
    this.path = null; this.pathI = 0; this.repathT = 0; this.stuckT = 0; this.lastPos = this.pos.clone();
    this.idleT = 1 + Math.random() * 4; this.wanderT = 0; this.lookT = 0; this.idleLook = 0;
    this.panicT = 0; this.panicTurn = 0; this.panicDir = { x: 0, z: 0 }; this.panicFrom = null;
    this.target = null; this.canSee = false; this.losT = 0; this.provoked = false;
    this.attackCD = 0; this.leapCD = 0; this.drawT = 0; this.aiming = false; this.strafeT = 0; this.strafeDir = 1;
    this.eatT = 0;
    this.ambientT = 4 + Math.random() * 14;
    this.sheared = !!o.sheared;
    // sheep: fleece colour; villager: profession
    if (!this.def.sized) this.color = o.color !== undefined ? o.color : (type === 'sheep' ? pickSheepColor() : type === 'villager' ? rnd(0, 4) : 0);
    this.fly = new THREE.Vector3();   // ghast: the velocity it wants
    this.flyTo = null; this.flyT = 0;
    this.lift = -1.5;                 // blaze: how fast it wants to rise (or sink)
    this.atkT = 0;                    // ghast / blaze: charging up a shot
    this.jumpT = 1 + Math.random(); this.jumpDir = null;   // magma cube hops
    this.admireT = 0;                 // piglin: looking at the gold it was given
    this.home = o.home || null;   // villager: block inside its house
    this.vc = o.vc || null;       // villager / golem: the village well [x, z]
    this.brightness = 1;
    this.removed = false;
    this.carried = 0;                 // X더맨: the block it carries
    this.buildModel();
    this.setSize();
    if (this.def.init) this[this.def.init](o);
  }

  get baby() { return this.age < 0; }
  get maxHp() { return this.def.sized ? this.color * this.color : this.def.wolf && this.owner ? 20 : this.def.hp; }

  // babies are half size (with big heads, like the original); magma cubes come in three sizes; some models
  // are drawn at a smaller scale than the mob (the ghast's)
  setSize() {
    const s = (this.baby ? 0.5 : 1) * (this.def.sized ? this.color : 1);
    this.bw = this.def.w * s; this.bh = this.def.h * s; this.beye = this.def.eye * s;
    this.H = Math.ceil(this.bh);
    if (this.root) {
      this.root.scale.setScalar(s * (this.def.scale || 1));
      if (this.parts.head) this.parts.head.scale.setScalar(this.baby ? 1.45 : 1);
    }
  }

  setBaby(on) { this.age = on ? -600 : 0; this.setSize(); }

  buildModel() {
    const def = this.def;
    this.mat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    if (this.type === 'sheep') this.woolMat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    if (this.type === 'villager') this.robeMat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    if (this.type === 'wolf') this.collarMat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.parts = {}; this.animParts = []; this.woolMeshes = []; this.collarMeshes = [];
    for (const ps of def.parts) {
      const pivot = new THREE.Group();
      const parent = ps.parent ? this.parts[ps.parent] : null;
      const pp = parent ? parent.userData.p : [0, 0, 0];
      pivot.position.set((ps.p[0] - pp[0]) / 16, (ps.p[1] - pp[1]) / 16, (ps.p[2] - pp[2]) / 16);
      pivot.userData.p = ps.p;
      if (ps.r) pivot.rotation.set(ps.r[0], ps.r[1], ps.r[2]);
      pivot.userData.base = pivot.rotation.clone();
      pivot.userData.spec = ps;
      const mat = ps.mat === 'wool' ? this.woolMat : ps.mat === 'robe' ? this.robeMat : ps.mat === 'glow' ? GLOW_MAT : ps.mat === 'glowP' ? ENDER_GLOW_MAT : ps.mat === 'collar' ? this.collarMat : this.mat;
      const mesh = new THREE.Mesh(ps.geo, mat);
      if (ps.o) mesh.position.set(ps.o[0] / 16, ps.o[1] / 16, ps.o[2] / 16);
      pivot.add(mesh);
      (parent || this.body).add(pivot);
      this.parts[ps.n] = pivot;
      if (ps.anim) this.animParts.push(pivot);
      if (ps.mat === 'wool') this.woolMeshes.push(mesh);
      if (ps.mat === 'collar') this.collarMeshes.push(mesh);
    }
    const holds = this.type === 'skeleton' ? I.BOW : def.holds;
    if (holds) {
      // bow or sword in the right hand
      this.bowMat = new THREE.MeshBasicMaterial({ map: heldTexture(holds), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      this.bowMesh = this.handMesh(this.parts.armR, this.bowMat);
    }
    if (def.piglin) {
      // the gold a piglin was given, held up in its left hand while it looks at it
      this.goldMat = new THREE.MeshBasicMaterial({ map: iconTexture(I.GOLD_INGOT), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      this.goldMesh = this.handMesh(this.parts.armL, this.goldMat);
      this.goldMesh.scale.setScalar(0.7);
      this.goldMesh.visible = false;
    }
    this.updateWool();
    this.updateCollar();
    // blob shadow
    this.shadowMat = new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const s = Math.max(0.7, def.w * 1.25);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(s, s), this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.game.scene.add(this.root);
    this.game.scene.add(this.shadow);
    this.syncModel();
  }

  // an item drawn flat in a hand (the arm's pivot)
  handMesh(arm, mat) {
    const inner = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), mat);
    inner.rotation.z = Math.PI / 4;
    const holder = new THREE.Group();
    holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
    holder.position.set(0, -10 / 16, 0.05);
    holder.add(inner);
    arm.add(holder);
    return inner;
  }

  updateWool() {
    if (this.type !== 'sheep') return;
    for (const m of this.woolMeshes) m.visible = !this.sheared;
  }

  // a tamed wolf wears a red collar
  updateCollar() { for (const m of this.collarMeshes) m.visible = !!this.owner; }

  dispose() {
    const sc = this.game.scene;
    sc.remove(this.root); sc.remove(this.shadow);
    this.removed = true;
    this.mat.dispose();
    if (this.woolMat) this.woolMat.dispose();
    if (this.robeMat) this.robeMat.dispose();
    if (this.collarMat) this.collarMat.dispose();
    if (this.bowMat) { this.bowMat.dispose(); this.bowMesh.geometry.dispose(); }
    if (this.goldMat) { this.goldMat.dispose(); this.goldMesh.geometry.dispose(); }
    if (this.carryMesh) { this.carryMesh.material.dispose(); if (this.carryMesh.userData.flat) this.carryMesh.geometry.dispose(); }
    this.shadowMat.dispose(); this.shadow.geometry.dispose();
  }

  get alive() { return this.deathT < 0; }
  get eyeY() { return this.pos.y + this.beye; }
  // a mob can be the target of another (zombies hunt villagers, the golem hunts monsters)
  get targetable() { return this.alive && !this.removed; }
  damage(n, cause, src, kb, opt) { return this.hurt(n, src, kb, false, opt && opt.by); }

  toJSON() {
    const r = v => Math.round(v * 100) / 100;
    const o = { t: this.type, x: r(this.pos.x), y: r(this.pos.y), z: r(this.pos.z), yaw: r(this.bodyYaw), hp: this.health };
    if (this.type === 'sheep') { o.color = this.color; if (this.sheared) o.sheared = 1; }
    if (this.type === 'villager' || this.def.sized) o.color = this.color;
    if (this.home) o.home = this.home;
    if (this.vc) o.vc = this.vc;
    if (this.age < 0) o.age = Math.round(this.age);
    if (this.breedCD > 0) o.bcd = Math.round(this.breedCD);
    if (this.owner) { o.owner = this.owner; if (this.sitting) o.sit = 1; }
    if (this.trade) o.trade = this.trade;
    return o;
  }

  // ---------- physics ----------
  moveAxis(axis, d) {
    if (d === 0) return false;
    const w = this.game.world, p = this.pos, hw = this.bw / 2, H = this.bh, doors = !!this.def.opensDoors;
    p[axis] += d;
    const minX = Math.floor(p.x - hw), maxX = Math.floor(p.x + hw - 1e-7);
    const minY = Math.floor(p.y), maxY = Math.floor(p.y + H - 1e-7);
    const minZ = Math.floor(p.z - hw), maxZ = Math.floor(p.z + hw - 1e-7);
    let hit = false;
    for (let y = minY; y <= maxY; y++) for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
      const top = w.solidTop(x, y, z, doors);
      if (top < 0 || p.y >= top) continue;
      hit = true;
      if (axis === 'x') p.x = d > 0 ? Math.min(p.x, x - hw - 1e-4) : Math.max(p.x, x + 1 + hw + 1e-4);
      else if (axis === 'y') p.y = d > 0 ? Math.min(p.y, y - H - 1e-4) : Math.max(p.y, top + 1e-4);
      else p.z = d > 0 ? Math.min(p.z, z - hw - 1e-4) : Math.max(p.z, z + 1 + hw + 1e-4);
    }
    return hit;
  }

  moveBox(dx, dy, dz) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4));
    let ground = false, hx = false, hz = false, ceil = false;
    for (let s = 0; s < steps; s++) {
      if (this.moveAxis('y', dy / steps)) { if (dy < 0) ground = true; else ceil = true; dy = 0; }
      if (this.moveAxis('x', dx / steps)) { hx = true; dx = 0; }
      if (this.moveAxis('z', dz / steps)) { hz = true; dz = 0; }
    }
    if (ground || ceil) this.vel.y = 0;
    return { ground, hx, hz };
  }

  updateEnv() {
    const w = this.game.world, p = this.pos;
    const fx = Math.floor(p.x), fz = Math.floor(p.z);
    const fb = w.getBlock(fx, Math.floor(p.y + 0.1), fz);
    const mb = w.getBlock(fx, Math.floor(p.y + Math.min(this.bh * 0.5, 0.7)), fz);
    this.inWater = isWater(fb) || isWater(mb);
    this.submerged = isWater(mb);
    this.inLava = isLava(fb) || isLava(mb);
    // flowing water carries mobs along
    this.flow = this.inWater ? fluidFlow(w, fx, Math.floor(p.y + 0.1), fz) || (isWater(mb) && fluidFlow(w, fx, Math.floor(p.y + 0.6), fz)) : null;
  }

  physics(dt) {
    const def = this.def, v = this.vel;
    if (def.static) return;   // an end crystal stays where it is
    // the dragon flies through everything (breaking what it can)
    if (def.noclip) {
      this.pos.addScaledVector(v, dt);
      this.onGround = false; this.collidedH = false; this.fallPeak = null;
      if (this.pos.y < -30) this.hurt(1000, null, 0, false);
      return;
    }
    // a ghast floats where it likes: no gravity, it eases towards the velocity it wants
    if (def.flies) {
      const a = Math.min(1, 1.6 * dt), f = this.alive ? this.fly : { x: 0, y: -0.5, z: 0 };
      v.x += (f.x - v.x) * a; v.y += (f.y - v.y) * a; v.z += (f.z - v.z) * a;
      const r = this.moveBox(v.x * dt, v.y * dt, v.z * dt);
      if (r.hx) v.x = 0;
      if (r.hz) v.z = 0;
      this.onGround = r.ground; this.collidedH = r.hx || r.hz; this.fallPeak = null;
      if (this.pos.y < -20) this.hurt(100, null, 0, false);
      return;
    }
    let wx = 0, wz = 0;
    if (this.moving && this.alive) { wx = this.moveDir.x * this.moveSpeed; wz = this.moveDir.z * this.moveSpeed; }
    if (this.flow) { wx += this.flow[0] * 2.2; wz += this.flow[1] * 2.2; }
    const k = this.onGround ? 10 : (this.inWater || this.inLava ? 4 : 1.1);
    const a = Math.min(1, k * dt);
    v.x += (wx - v.x) * a; v.z += (wz - v.z) * a;
    if (this.inWater || this.inLava) {
      v.y -= 10 * dt;
      if (this.submerged || (this.inLava && this.alive)) v.y += 22 * dt;
      v.y = clamp(v.y, -3, 2.5);
      if (this.wantJump && this.collidedH) v.y = 5.5;
    } else if (def.hover && this.alive) {
      // a blaze rises and sinks slowly, as it likes
      v.y += (this.lift - v.y) * Math.min(1, 3 * dt);
    } else {
      v.y -= GRAVITY * dt;
      if (v.y < -60) v.y = -60;
      if (def.flutter && v.y < -2.5) v.y = -2.5;   // chickens flap their wings and float down
      if (this.wantJump && this.onGround) v.y = 8.4;
    }
    if (def.climbs && this.collidedH && this.moving && this.alive) v.y = Math.max(v.y, 3);
    const wasGround = this.onGround;
    const r = this.moveBox(v.x * dt, v.y * dt, v.z * dt);
    if (r.hx) v.x = 0;
    if (r.hz) v.z = 0;
    this.onGround = r.ground;
    this.collidedH = r.hx || r.hz;
    // fall damage
    if (this.inWater || (def.climbs && this.collidedH)) this.fallPeak = null;
    else if (!this.onGround) { if (this.fallPeak === null || this.pos.y > this.fallPeak) this.fallPeak = this.pos.y; }
    if (this.onGround && !wasGround) {
      if (this.fallPeak !== null && !def.noFall) {
        const d = this.fallPeak - this.pos.y;
        if (d > 3.4) this.hurt(Math.floor(d - 3), null, 0, false);
      }
      this.fallPeak = null;
    }
    if (this.pos.y < -20) this.hurt(100, null, 0, false);
  }

  // ---------- damage ----------
  // byPlayer: true (this game's player) or a LAN friend; byMob: the mob that hit it; fire: fire aspect seconds
  hurt(dmg, src, kb, byPlayer, byMob, fire) {
    if (!this.alive || dmg <= 0) return false;
    if (this.mgr.remote) return this.game.net.hitMob(this, dmg, src, kb, fire, this.looting);
    if (this.def.crystal) { this.shatterCrystal(byPlayer); return true; }   // any hit blows an end crystal up
    if (this.def.heavy) kb = 0;   // iron golems don't get knocked back
    if (this.invuln > 0) {
      // during the invulnerability window only a stronger hit counts (for the difference)
      if (dmg <= this.lastDmg) return false;
      const extra = dmg - this.lastDmg;
      this.lastDmg = dmg; dmg = extra; kb = 0;
    } else { this.invuln = 0.5; this.lastDmg = dmg; }
    if (this.def.armor) dmg *= 1 - Math.min(20, Math.max(this.def.armor / 5, this.def.armor - dmg / 2)) / 25;
    this.health -= dmg;
    this.hurtT = 0.4;
    if (src && kb > 0) {
      let dx = this.pos.x - src.x, dz = this.pos.z - src.z;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d; dz /= d;
      this.vel.x = dx * kb; this.vel.z = dz * kb;
      if (this.onGround || this.inWater) this.vel.y = 5.5;
      this.onGround = false;
    }
    const timid = this.def.animal || this.def.villager;
    if (this.def.wolf) this.wolfHurt(byPlayer, byMob);
    // zombified piglins (and piglins) all turn on whoever hurt one of them
    if ((this.def.neutral || this.def.piglin) && (byPlayer || (byMob && byMob !== this && byMob.alive))) {
      this.mgr.angerGroup(this, byPlayer ? (byPlayer === true ? this.game.player : byPlayer) : byMob);
    }
    if (byPlayer) {
      this.provoked = true;
      const attacker = byPlayer === true ? this.game.player : byPlayer;   // the local player or a LAN friend
      if ((this.def.hostile || this.def.golem) && attacker.targetable) this.target = attacker;
      this.mgr.ownerAttacked(attacker, this);   // their tamed wolves join in
      if (timid) { this.panicT = 5; this.panicTurn = 0; this.panicFrom = src ? { x: src.x, z: src.z } : null; this.eatT = 0; this.path = null; }
      // hurting a villager makes the village's iron golem angry
      if (this.def.villager && attacker.targetable) this.mgr.alertGolems(this.pos, attacker);
    } else if (byMob && byMob !== this && byMob.alive) {
      if ((this.def.hostile || this.def.golem) && !(this.def.golem && byMob.def.golem)) this.target = byMob;
      if (timid) { this.panicT = 4; this.panicTurn = 0; this.panicFrom = { x: byMob.pos.x, z: byMob.pos.z }; this.path = null; }
    } else if (timid && (this.fire > 0 || this.inLava)) { this.panicT = Math.max(this.panicT, 3); }
    if (this.def.boss) this.perchHurt = (this.perchHurt || 0) + dmg;
    // an X더맨 turns on whoever hurt it, and often teleports away
    if (this.def.enderman && this.health > 0) this.enderHurt(byPlayer, byMob);
    // a kill by a tamed wolf counts as its owner's (drops and experience)
    this.killedByPlayer = !!byPlayer || !!(byMob && byMob.def && byMob.def.wolf && byMob.owner);
    if (this.health <= 0) this.die(this.killedByPlayer);
    else Sound.mob(this.type, 'hurt', this.pos.x, this.pos.y + 1, this.pos.z);
    return true;
  }

  die(byPlayer) {
    this.health = 0;
    this.deathT = 0;
    this.killedByPlayer = !!byPlayer;
    this.path = null; this.moving = false; this.target = null;
    Sound.mob(this.type, 'death', this.pos.x, this.pos.y + 1, this.pos.z);
  }

  poof() {
    const g = this.game, p = this.pos;
    // a magma cube splits into two to four smaller ones
    if (this.def.sized && this.color > 1 && !this.gone) {
      const n = rnd(2, 4), sz = this.color / 2;
      for (let i = 0; i < n; i++) {
        const m = this.mgr.add(this.type, p.x + (Math.random() - 0.5) * this.bw * 0.5, p.y + 0.1, p.z + (Math.random() - 0.5) * this.bw * 0.5, { color: sz });
        m.vel.set((Math.random() - 0.5) * 3, 3, (Math.random() - 0.5) * 3);
      }
    }
    for (let i = 0; i < 14; i++) {
      const c = 0.7 + Math.random() * 0.3;
      g.particles.emit(p.x + (Math.random() - 0.5) * this.bw, p.y + Math.random() * this.bh, p.z + (Math.random() - 0.5) * this.bw,
        c, c, c, (Math.random() - 0.5) * 1.5, Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 0.5, -1.5, 0.16);
    }
    if (this.baby || g.bw) return;   // babies drop nothing (nor does anything in Bed Wars)
    // looting adds up to its level to every drop
    const L = this.killedByPlayer ? this.looting || 0 : 0;
    for (const [id, n] of this.def.drops(this, this.killedByPlayer)) g.spawnItem({ id, count: n + (L && id !== I.IRON_INGOT ? rnd(0, L) : 0) }, p.x, p.y + 0.4, p.z);
    if (this.killedByPlayer) {
      const xp = this.def.sized ? this.color : this.def.xp || (this.def.hostile ? 5 : (this.def.animal || this.def.wolf) ? rnd(1, 3) : 0);
      if (xp) g.spawnOrbs(p.x, p.y + 0.5, p.z, xp);
    }
  }

  // wolves: wild ones (and their pack) turn on whoever hurt them; tamed ones defend themselves, but not against their owner
  wolfHurt(byPlayer, byMob) {
    const att = byPlayer ? (byPlayer === true ? this.game.player : byPlayer) : (byMob && byMob !== this && byMob.alive ? byMob : null);
    if (!att || !att.targetable || (this.owner && !att.def && this.mgr.nameOf(att) === this.owner)) return;
    this.target = att;
    this.sitting = false;
    if (!this.owner) { this.angryT = 25; this.mgr.alertPack(this, att); }
  }

  shear() {
    if (this.type !== 'sheep' || this.sheared || !this.alive) return false;
    if (this.mgr.remote) { this.game.net.send({ t: 'shear', id: this.nid }); return true; }
    this.sheared = true;
    this.updateWool();
    const n = rnd(1, 3);
    for (let i = 0; i < n; i++) this.game.spawnItem({ id: WOOL_COLORS[this.color].id, count: 1 }, this.pos.x, this.pos.y + 1, this.pos.z,
      (Math.random() - 0.5) * 2.5, 4 + Math.random() * 2, (Math.random() - 0.5) * 2.5);
    Sound.shear(this.pos.x, this.pos.y + 1, this.pos.z);
    return true;
  }

  // ---------- AI helpers ----------
  lookAt(x, y, z) {
    this.lookYaw = Math.atan2(x - this.pos.x, z - this.pos.z);
    const hd = Math.hypot(x - this.pos.x, z - this.pos.z);
    this.lookPitch = clamp(-Math.atan2(y - this.eyeY, hd), -0.9, 0.9);
    this.lookT = 1;
  }

  steer(dx, dz, speed) {
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) { this.moving = false; return; }
    this.moveDir.x = dx / d; this.moveDir.z = dz / d;
    this.moveSpeed = speed; this.moving = true;
    if (this.collidedH && this.onGround) this.wantJump = true;
  }

  computePath(tx, ty, tz, maxNodes) {
    const p = this.pos;
    PF.doors = !!this.def.opensDoors;
    try { this.path = findPath(this.game.world, Math.floor(p.x), Math.floor(p.y + 0.01), Math.floor(p.z), tx, ty, tz, this.H, maxNodes); }
    finally { PF.doors = false; }
    this.pathI = 0; this.stuckT = 0;
    return !!this.path;
  }

  followPath(dt, speed) {
    const path = this.path;
    let wp = path[this.pathI];
    const reach = this.bw > 1 ? 0.6 : 0.35;
    while (wp && Math.hypot(wp.x + 0.5 - this.pos.x, wp.z + 0.5 - this.pos.z) < reach && Math.abs(this.pos.y - wp.y) < 1.1) {
      this.pathI++; wp = path[this.pathI];
    }
    if (!wp) { this.path = null; this.moving = false; return; }
    const dx = wp.x + 0.5 - this.pos.x, dz = wp.z + 0.5 - this.pos.z;
    this.steer(dx, dz, speed);
    if (wp.y > this.pos.y + 0.4 && Math.hypot(dx, dz) < 1.7 && this.onGround) this.wantJump = true;
    // stuck detection
    const moved = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z);
    this.lastPos.copy(this.pos);
    if (moved < speed * dt * 0.2) { this.stuckT += dt; if (this.stuckT > 1.5) { this.path = null; this.moving = false; this.wantJump = true; } }
    else this.stuckT = Math.max(0, this.stuckT - dt);
  }

  wander(dt, speed) {
    if (this.path) {
      this.followPath(dt, speed);
      this.wanderT -= dt;
      if (this.wanderT <= 0) this.path = null;
      return;
    }
    this.idleT -= dt;
    if (this.idleT > 0) return;
    this.idleT = 2 + Math.random() * 7;
    if (Math.random() < 0.35) return;
    const w = this.game.world, bx = Math.floor(this.pos.x), by = Math.floor(this.pos.y + 0.01), bz = Math.floor(this.pos.z);
    // villagers and golems stay around their village: when too far out, wander back towards the well
    const vc = this.vc, back = vc && Math.max(Math.abs(vc[0] - bx), Math.abs(vc[1] - bz)) > 30;
    for (let t = 0; t < 6; t++) {
      let tx = bx + rnd(-9, 9), tz = bz + rnd(-9, 9);
      if (back) { const k = 9 / Math.max(1, Math.hypot(vc[0] - bx, vc[1] - bz)); tx = Math.round(bx + (vc[0] - bx) * k) + rnd(-3, 3); tz = Math.round(bz + (vc[1] - bz) * k) + rnd(-3, 3); }
      for (let dy = 3; dy >= -3; dy--) {
        const ty = by + dy;
        if (PF.standable(w, tx, ty, tz, this.H) && !isWater(w.getBlock(tx, ty, tz))) {
          if (this.computePath(tx, ty, tz, 260)) { this.wanderT = 12; return; }
          break;
        }
      }
    }
  }

  idleLookAround(dt) {
    this.lookT -= dt;
    if (this.lookT > 0) return;
    const pl = this.game.nearestPlayer(this.pos, false);
    const d = pl ? this.pos.distanceTo(pl.pos) : 99;
    if (d < 8 && Math.random() < 0.4 && pl.health > 0) { this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z); this.lookT = 2 + Math.random() * 3; }
    else {
      this.lookYaw = this.bodyYaw + (Math.random() - 0.5) * 2.2;
      this.lookPitch = (Math.random() - 0.5) * 0.4;
      this.lookT = 2 + Math.random() * 4;
    }
  }

  // would walking one step in this direction drop more than 3 blocks or into lava?
  dangerAhead(dx, dz) {
    const w = this.game.world;
    const x = Math.floor(this.pos.x + dx * (this.bw / 2 + 0.6)), z = Math.floor(this.pos.z + dz * (this.bw / 2 + 0.6));
    let y = Math.floor(this.pos.y + 0.01);
    for (let i = 0; i < 4; i++) {
      const b = w.getBlock(x, y - 1, z);
      if (isLava(b)) return true;
      if (b < 0) return true;
      if (B_SOLID[b] || isWater(b)) return false;
      y--;
    }
    return true;
  }

  // ---------- AI ----------
  thinkPassive(dt) {
    const def = this.def, w = this.game.world;
    if (this.eatT > 0) {
      this.eatT -= dt;
      this.lookPitch = 1.0 + Math.sin(this.eatT * 18) * 0.15;
      this.lookYaw = this.bodyYaw; this.lookT = 0.5;
      if (this.eatT <= 0) this.finishEating();
      return;
    }
    if (this.panicT > 0) { this.panicStep(dt); return; }
    if (this.loveStep(dt) || this.temptStep(dt)) return;
    if (this.type === 'sheep' && this.onGround && !this.path && Math.random() < dt * (this.sheared ? 1 / 12 : 1 / 50)) {
      const bx = Math.floor(this.pos.x), by = Math.floor(this.pos.y + 0.01), bz = Math.floor(this.pos.z);
      const here = w.getBlock(bx, by, bz), below = w.getBlock(bx, by - 1, bz);
      if (here === B.TALL_GRASS || below === B.GRASS) { this.eatT = 2; this.moving = false; return; }
    }
    this.wander(dt, def.speed);
    this.idleLookAround(dt);
  }

  // in love: walk up to a mate of the same kind and make a baby with it
  loveStep(dt) {
    if (this.loveT <= 0) return false;
    this.loveT -= dt;
    const mate = this.mgr.nearest(this.pos, m => m !== this && m.type === this.type && m.loveT > 0 && !m.baby && (!this.def.wolf || !!m.owner), 8);
    if (!mate) return false;
    const dx = mate.pos.x - this.pos.x, dz = mate.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    this.lookAt(mate.pos.x, mate.eyeY, mate.pos.z);
    this.path = null;
    if (d > 0.9 + this.bw) { this.steer(dx, dz, this.def.speed); this.breedT = 0; return true; }
    this.breedT += dt;
    if (this.breedT >= 2.5) this.mgr.breed(this, mate);
    return true;
  }

  // follow a player who holds this animal's food (babies too)
  temptStep(dt) {
    const g = this.game, food = this.def.food;
    if (!food) return false;
    this.temptT -= dt;
    if (this.temptT <= 0) {
      this.temptT = 0.5;
      this.tempter = null;
      let bd = 10;
      for (const pl of g.allPlayers()) {
        const local = pl === g.player, alive = local ? g.state !== 'dead' && pl.health > 0 : pl.alivePlayer;
        const held = local ? (g.inventory.held ? g.inventory.held.id : 0) : pl.held;
        if (!alive || pl.mode === 'spectator' || !food.includes(held)) continue;
        const d = pl.pos.distanceTo(this.pos);
        if (d < bd) { bd = d; this.tempter = pl; }
      }
    }
    const pl = this.tempter;
    if (!pl) return false;
    const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z);
    if (d < 2 + this.bw) { this.path = null; return true; }   // close enough: stand and stare at the food
    this.repathT -= dt;
    if (!this.path || this.repathT <= 0) { this.repathT = 0.8; this.computePath(Math.floor(pl.pos.x), Math.floor(pl.pos.y + 0.01), Math.floor(pl.pos.z), 300); }
    if (this.path) this.followPath(dt, this.def.speed * 1.2); else this.steer(dx, dz, this.def.speed * 1.2);
    return true;
  }

  // wolves: wild ones roam (and fight back as a pack); tamed ones follow their owner, sit when told to,
  // and fight whatever their owner attacks or is attacked by
  thinkWolf(dt) {
    const mgr = this.mgr, def = this.def;
    const owner = this.owner ? mgr.playerByName(this.owner) : null;
    if (this.angryT > 0) this.angryT -= dt;
    let tg = this.target;
    if (tg && (!tg.targetable || tg.pos.distanceTo(this.pos) > 24 || (!this.owner && this.angryT <= 0))) tg = this.target = null;
    if (this.sitting) { this.path = null; this.idleLookAround(dt); return; }
    if (tg) { this.chaseAndBite(dt, tg); return; }
    if (this.loveStep(dt)) return;
    if (owner && (owner === this.game.player ? this.game.state !== 'dead' : owner.alivePlayer)) {
      const dx = owner.pos.x - this.pos.x, dz = owner.pos.z - this.pos.z, d = Math.hypot(dx, owner.pos.y - this.pos.y, dz);
      if (d > 24 && owner.mode !== 'spectator') { this.teleportNear(owner); return; }
      this.following = d > 7 || (this.following && d > 2.5);
      if (this.following) {
        this.repathT -= dt;
        if (!this.path || this.repathT <= 0) { this.repathT = 0.5; this.computePath(Math.floor(owner.pos.x), Math.floor(owner.pos.y + 0.01), Math.floor(owner.pos.z), 400); }
        if (this.path) this.followPath(dt, def.chase); else this.steer(dx, dz, def.chase);
        this.lookAt(owner.pos.x, owner.eyeY, owner.pos.z);
        return;
      }
      this.path = null;
      this.idleLookAround(dt);
      return;
    }
    this.wander(dt, def.speed * 0.8);
    this.idleLookAround(dt);
  }

  // run at a target and bite it (leaping at it now and then, like the original)
  chaseAndBite(dt, tg) {
    const def = this.def;
    const dx = tg.pos.x - this.pos.x, dy = tg.pos.y - this.pos.y, dz = tg.pos.z - this.pos.z, hd = Math.hypot(dx, dz) || 0.01;
    this.lookAt(tg.pos.x, tg.eyeY, tg.pos.z);
    const reach = this.bw / 2 + (tg.def ? tg.bw : P_W) / 2 + 0.9;
    this.repathT -= dt;
    if (hd < reach - 0.3) this.path = null;
    else if (this.repathT <= 0 || !this.path) {
      this.repathT = 0.5 + Math.random() * 0.3;
      this.computePath(Math.floor(tg.pos.x), Math.floor(tg.pos.y + 0.01), Math.floor(tg.pos.z), 400);
    }
    if (this.path) this.followPath(dt, def.chase);
    else if (hd >= reach - 0.3) this.steer(dx, dz, def.chase);
    if (this.onGround && hd > 1.5 && hd < 4 && this.leapCD <= 0 && Math.random() < dt * 3) {
      this.leapCD = 1.5;
      this.vel.x = dx / hd * 5; this.vel.z = dz / hd * 5; this.vel.y = 5.5;
      this.onGround = false;
    }
    if (this.attackCD <= 0 && hd < reach && dy > -1.5 && dy < this.bh + 0.6) {
      this.attackCD = 1;
      const dmg = this.owner ? 4 : [0, 3, 4, 6][this.mgr.difficulty];
      if (tg.def) tg.hurt(dmg, this.pos, 4, false, this);
      else tg.damage(dmg, def.cause, this.pos, 4.5, { by: this });
      Sound.mob('wolf', 'growl', this.pos.x, this.pos.y + 0.5, this.pos.z);
    }
  }

  // a tamed wolf left far behind appears next to its owner
  teleportNear(pl) {
    const w = this.game.world, bx = Math.floor(pl.pos.x), by = Math.floor(pl.pos.y + 0.01), bz = Math.floor(pl.pos.z);
    for (let t = 0; t < 20; t++) {
      const x = bx + rnd(-3, 3), z = bz + rnd(-3, 3);
      if (Math.abs(x - bx) < 2 && Math.abs(z - bz) < 2) continue;
      for (let dy = 1; dy >= -1; dy--) {
        const y = by + dy;
        if (PF.standable(w, x, y, z, this.H) && !isWater(w.getBlock(x, y, z))) {
          this.pos.set(x + 0.5, y, z + 0.5); this.vel.set(0, 0, 0); this.path = null; this.fallPeak = null;
          return;
        }
      }
    }
  }

  // run about (away from what hurt it, mostly) without walking off cliffs
  panicStep(dt) {
    this.panicT -= dt; this.panicTurn -= dt;
    this.path = null;
    if (this.panicTurn <= 0 || (this.collidedH && Math.random() < dt * 3)) {
      this.panicTurn = 0.5 + Math.random() * 1.2;
      let ang = Math.random() * Math.PI * 2;
      if (this.panicFrom && Math.random() < 0.7) ang = Math.atan2(this.pos.x - this.panicFrom.x, this.pos.z - this.panicFrom.z) + (Math.random() - 0.5) * 1.6;
      this.panicDir.x = Math.sin(ang); this.panicDir.z = Math.cos(ang);
    }
    if (this.dangerAhead(this.panicDir.x, this.panicDir.z)) { this.panicTurn = 0; this.moving = false; return; }
    this.steer(this.panicDir.x, this.panicDir.z, this.def.panic);
    this.lookYaw = this.bodyYaw; this.lookPitch = 0;
  }

  // villagers: wander the village by day, go home at night and in the rain, run from zombies
  thinkVillager(dt) {
    const g = this.game, mgr = this.mgr, def = this.def;
    this.fearT = (this.fearT || 0) - dt;
    if (this.fearT <= 0) {
      this.fearT = 0.5;
      const z = mgr.nearest(this.pos, m => m.def.zombieLike && m.alive, 8);
      if (z) { this.panicT = Math.max(this.panicT, 1.5); this.panicFrom = { x: z.pos.x, z: z.pos.z }; }
    }
    if (this.panicT > 0) { this.panicStep(dt); return; }
    // someone is trading with it: stand still and face them
    if (this.busyT > 0) {
      this.busyT -= dt; this.path = null;
      if (this.trader) this.lookAt(this.trader.pos.x, this.trader.eyeY, this.trader.pos.z);
      return;
    }
    const h = this.home;
    if (h && (mgr.dayFactor < 0.35 || (g.weather.rain > 0.5 && !g.world.isDry(Math.floor(this.pos.x), Math.floor(this.pos.z))))) {
      const dx = h[0] + 0.5 - this.pos.x, dz = h[2] + 0.5 - this.pos.z, d = Math.hypot(dx, dz);
      if (d < 1.2 && Math.abs(this.pos.y - h[1]) < 1.5) { this.path = null; this.idleLookAround(dt); return; }
      if (d < 72) {
        this.repathT -= dt;
        if (!this.path && this.repathT <= 0) { this.repathT = 1.5 + Math.random() * 2; this.computePath(h[0], h[1], h[2], 1200); }
        if (this.path) { this.followPath(dt, def.speed * 1.35); return; }
      }
    }
    this.wander(dt, def.speed);
    this.idleLookAround(dt);
  }

  // iron golems: guard the village, fight monsters and anyone who attacks them or a villager
  thinkGolem(dt) {
    const g = this.game, mgr = this.mgr, def = this.def;
    let tg = this.target;
    // (one that a Bed Wars team called goes for the other team, and for nobody else)
    if (this.team !== undefined && g.bw) { tg = this.target = g.bw.enemyNear(this.team, this.pos, 14); this.scanT = 1; }
    if (tg && (!tg.targetable || tg.pos.distanceTo(this.pos) > 28)) tg = this.target = null;
    this.scanT = (this.scanT || 0) - dt;
    if (!tg && this.scanT <= 0) {
      this.scanT = 0.6;
      tg = this.target = mgr.nearest(this.pos, m => m.def.hostile && !m.def.creeper && m.alive, 16);   // golems leave creepers alone
    }
    if (!tg) { this.wander(dt, def.speed); this.idleLookAround(dt); return; }
    const dx = tg.pos.x - this.pos.x, dy = tg.pos.y - this.pos.y, dz = tg.pos.z - this.pos.z, hd = Math.hypot(dx, dz);
    this.lookAt(tg.pos.x, tg.eyeY, tg.pos.z);
    const reach = def.w / 2 + (tg.def ? tg.bw : P_W) / 2 + 1.1;
    this.repathT -= dt;
    if (hd < reach - 0.4) this.path = null;
    else if (this.repathT <= 0 || !this.path) {
      this.repathT = 0.6 + Math.random() * 0.3;
      this.computePath(Math.floor(tg.pos.x), Math.floor(tg.pos.y + 0.01), Math.floor(tg.pos.z), 600);
    }
    if (this.path) this.followPath(dt, def.chase);
    else if (hd >= reach - 0.4) this.steer(dx, dz, def.chase);
    if (this.attackCD <= 0 && hd < reach && dy > -2 && dy < def.h) {
      this.attackCD = 1.25; this.swingT = 0.5;
      // a heavy blow that throws the target into the air
      const dmg = g.bw ? 5 + Math.random() * 4 : (7 + Math.random() * 14) * (tg.def ? 1 : [0.6, 0.6, 1, 1.5][mgr.difficulty]);
      if (tg.def) { if (tg.hurt(dmg, this.pos, 2, false, this)) tg.vel.y = 9; }
      else if (tg.damage(dmg, def.cause, this.pos, 3) && tg === g.player) tg.vel.y = 9;
      Sound.mob('iron_golem', 'attack', this.pos.x, this.pos.y + 1.5, this.pos.z);
    }
  }

  // walk through doors: open the one we're in (the manager closes it again once nobody stands in it)
  openDoors() {
    const w = this.game.world, y = Math.floor(this.pos.y + 0.01);
    const ax = Math.floor(this.pos.x + this.moveDir.x * 0.6), az = Math.floor(this.pos.z + this.moveDir.z * 0.6);
    for (const [x, z] of [[Math.floor(this.pos.x), Math.floor(this.pos.z)], [ax, az]]) {
      const b = w.getBlock(x, y, z);
      if (b > 0 && B_DOOR[b] && !BLOCKS[b].door.open && w.setDoor(x, y, z, true)) {
        this.mgr.openedDoors.push({ x, y: BLOCKS[b].door.top ? y - 1 : y, z, t: 0 });
        Sound.door(true, x + 0.5, y + 1, z + 0.5);
      }
    }
  }

  finishEating() {
    const w = this.game.world;
    const bx = Math.floor(this.pos.x), by = Math.floor(this.pos.y + 0.01), bz = Math.floor(this.pos.z);
    let ate = false;
    if (w.getBlock(bx, by, bz) === B.TALL_GRASS) { w.setBlock(bx, by, bz, B.AIR); this.game.particles.burst(B.TALL_GRASS, bx, by, bz, 8, this.brightness); ate = true; }
    else if (w.getBlock(bx, by - 1, bz) === B.GRASS) { w.setBlock(bx, by - 1, bz, B.DIRT); this.game.particles.burst(B.GRASS, bx, by - 1, bz, 10, this.brightness, 1.1); ate = true; }
    if (ate) { this.sheared = false; this.updateWool(); Sound.mob('sheep', 'eat', this.pos.x, this.pos.y, this.pos.z); }
  }

  thinkHostile(dt) {
    const g = this.game, def = this.def, mgr = this.mgr;
    // a piglin given gold looks at it for a while, then throws something back
    if (this.admireT > 0) {
      this.admireT -= dt;
      this.aiming = true; this.path = null; this.target = null;
      this.lookYaw = this.bodyYaw - 0.4; this.lookPitch = 0.5; this.lookT = 0.5;
      if (this.admireT <= 0) { this.aiming = false; this.barter(); }
      return;
    }
    // chase the current target while it stays attackable, otherwise the nearest attackable player (LAN friends included)
    if (this.target && !this.target.targetable) this.target = null;
    let pl = this.target || g.nearestPlayer(this.pos, true);
    if (this.team !== undefined && g.bw) { this.target = null; pl = g.bw.enemyNear(this.team, this.pos, 24); }   // (a Bed Wars team's silverfish)
    // zombies also go after villagers
    if (def.zombieLike && !this.target) {
      const v = mgr.nearest(this.pos, m => m.def.villager && m.alive, 16);
      if (v && (!pl || v.pos.distanceToSquared(this.pos) < pl.pos.distanceToSquared(this.pos))) pl = v;
    }
    const valid = !!pl && mgr.difficulty > 0;
    if (!pl) pl = g.player;
    const dx = pl.pos.x - this.pos.x, dy = pl.pos.y - this.pos.y, dz = pl.pos.z - this.pos.z;
    const hd = Math.hypot(dx, dz), d = Math.hypot(hd, dy);
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.35 + Math.random() * 0.2;
      this.canSee = valid && d < def.follow && lineOfSight(g.world, this.pos.x, this.eyeY, this.pos.z, pl.pos.x, pl.eyeY, pl.pos.z);
    }
    let neutral = false;
    if (this.type === 'spider' && !this.provoked) neutral = mgr.lightAt(this.pos.x, this.pos.y + 0.5, this.pos.z) > 11;
    // zombified piglins leave everyone alone until one of them is hurt; piglins spare players wearing gold
    if (def.neutral && !(this.angryT > 0)) neutral = true;
    if (def.piglin && !this.provoked && !(this.angryT > 0) && pl && !pl.def && wearsGold(g, pl)) neutral = true;
    if (!valid || d > def.follow || neutral) this.target = null;
    else if (!this.target && this.canSee) this.target = pl;
    this.aiming = false;
    if (!this.target) {
      this.drawT = 0;
      if (def.creeper) { this.swell(dt, false); if (this.gone) return; }
      this.wander(dt, def.speed);
      this.idleLookAround(dt);
      return;
    }
    this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z);
    if (this.type === 'skeleton') { this.skeletonAI(dt, dx, dy, dz, hd, d); return; }
    if (def.creeper) {
      // within 3 blocks it stops and swells up; it calms down if the target gets 7 blocks away or out of sight
      const near = this.canSee && (this.fuse > 0 ? d < 7 : d < 3);
      this.swell(dt, near);
      if (this.gone) return;
      if (near || this.fuse > 0) { this.path = null; this.moving = false; return; }
    }

    // melee chase (zombie, spider)
    this.repathT -= dt;
    const close = hd < 2.2 && Math.abs(dy) < 1.5 && this.canSee;
    if (close) this.path = null;
    else if (this.repathT <= 0 || !this.path) {
      this.repathT = 0.5 + Math.random() * 0.4;
      this.computePath(Math.floor(pl.pos.x), Math.floor(pl.pos.y + 0.01), Math.floor(pl.pos.z), 500);
    }
    if (this.path) this.followPath(dt, def.chase);
    else this.steer(dx, dz, def.chase);
    // spider pounce
    if (this.type === 'spider' && this.onGround && hd > 1.8 && hd < 4.5 && this.canSee && this.leapCD <= 0 && Math.random() < dt * 4) {
      this.leapCD = 1.5;
      this.vel.x = dx / hd * 6.5; this.vel.z = dz / hd * 6.5; this.vel.y = 6;
      this.onGround = false;
    }
    // attack
    const reach = this.type === 'spider' ? 1.9 : 1.45;
    if (this.attackCD <= 0 && hd < reach && dy > -1.4 && dy < def.h + 0.2) {
      this.attackCD = 1;
      this.swingT = 0.35;
      const dmg = def.damage[mgr.difficulty];
      // a wither skeleton's blow withers (10 seconds)
      // (a mummy's blow makes you hungry for 7 seconds)
      pl.damage(dmg, def.cause, this.pos, 5.5, { by: this, effect: def.wither ? ['wither', 10] : def.hungerHit ? ['hunger', 7] : null });
    }
  }

  // a piglin's answer to a gold ingot: something from its barter table, thrown to the nearest player
  barter() {
    const g = this.game, s = barterLoot(), pl = g.nearestPlayer(this.pos, false);
    let dx = Math.sin(this.bodyYaw), dz = Math.cos(this.bodyYaw);
    if (pl && pl.pos.distanceTo(this.pos) < 16) { const l = Math.hypot(pl.pos.x - this.pos.x, pl.pos.z - this.pos.z) || 1; dx = (pl.pos.x - this.pos.x) / l; dz = (pl.pos.z - this.pos.z) / l; }
    g.spawnItem(s, this.pos.x + dx * 0.5, this.eyeY - 0.4, this.pos.z + dz * 0.5, dx * 3, 3, dz * 3, 0.5);
    Sound.mob('piglin', 'idle', this.pos.x, this.eyeY, this.pos.z);
  }

  // the target for monsters that don't walk to it (ghast, blaze, magma cube): the current one while it stays
  // attackable and within `follow`, or the nearest player it can see
  seekTarget(dt, cx, cy, cz) {
    const g = this.game, def = this.def;
    if (this.target && !this.target.targetable) this.target = null;
    const pl = this.target || g.nearestPlayer(this.pos, true);
    if (!pl || this.mgr.difficulty === 0) { this.target = null; return null; }
    const d = Math.hypot(pl.pos.x - cx, pl.eyeY - cy, pl.pos.z - cz);
    this.losT -= dt;
    if (this.losT <= 0) { this.losT = 0.35 + Math.random() * 0.2; this.canSee = d < def.follow && lineOfSight(g.world, cx, cy, cz, pl.pos.x, pl.eyeY, pl.pos.z); }
    if (d > def.follow) this.target = null;
    else if (!this.target && this.canSee) this.target = pl;
    return this.target;
  }

  // ghast: drifts about in open air; with a player in sight (64 blocks) it opens its eyes and mouth with a
  // scream, and a second later spits a fireball at them, every 3 seconds or so
  thinkGhast(dt) {
    const g = this.game, w = g.world, cx = this.pos.x, cy = this.pos.y + this.bh / 2, cz = this.pos.z;
    const pl = this.seekTarget(dt, cx, cy, cz);
    this.flyT -= dt;
    const ft = this.flyTo;
    if (!ft || this.flyT <= 0 || this.collidedH || Math.hypot(ft.x - this.pos.x, ft.y - this.pos.y, ft.z - this.pos.z) < 2) {
      this.flyTo = null; this.flyT = 3 + Math.random() * 5;
      for (let t = 0; t < 8 && !this.flyTo; t++) {
        const x = this.pos.x + (Math.random() * 2 - 1) * 16, y = clamp(this.pos.y + (Math.random() * 2 - 1) * 7, 6, CH - 14), z = this.pos.z + (Math.random() * 2 - 1) * 16;
        let ok = true;
        for (let k = 1; k <= 6 && ok; k++) {
          const f = k / 6, px = this.pos.x + (x - this.pos.x) * f, py = this.pos.y + (y - this.pos.y) * f, pz = this.pos.z + (z - this.pos.z) * f;
          for (const [ox, oy, oz] of [[0, 2, 0], [-2, 0, -2], [2, 0, 2], [-2, 4, 2], [2, 4, -2]]) if (w.isSolid(Math.floor(px + ox), Math.floor(py + oy), Math.floor(pz + oz))) { ok = false; break; }
        }
        if (ok) this.flyTo = { x, y, z };
      }
    }
    const sp = pl ? this.def.speed * 0.6 : this.def.speed;
    if (this.flyTo) {
      const dx = this.flyTo.x - this.pos.x, dy = this.flyTo.y - this.pos.y, dz = this.flyTo.z - this.pos.z, l = Math.hypot(dx, dy, dz) || 1;
      this.fly.set(dx / l * sp, dy / l * sp, dz / l * sp);
    } else this.fly.set(0, 0, 0);
    if (pl) {
      this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z);
      this.bodyYaw += angleDiff(this.bodyYaw, this.lookYaw) * Math.min(1, dt * 3);
      if (this.atkT > 0) {
        this.atkT += dt;
        if (this.atkT >= 1) { this.atkT = 0; this.attackCD = 2.5 + Math.random() * 1.5; this.shootFireball(pl, false); }
      } else if (this.attackCD <= 0 && this.canSee) {
        this.atkT = 0.001;
        Sound.mob('ghast', 'charge', this.pos.x, cy, this.pos.z);
      }
    } else {
      this.atkT = 0;
      if (Math.hypot(this.vel.x, this.vel.z) > 0.3) this.bodyYaw += angleDiff(this.bodyYaw, Math.atan2(this.vel.x, this.vel.z)) * Math.min(1, dt * 1.5);
    }
    this.aiming = this.atkT > 0;
  }

  // a fireball from the mouth (ghast) or from the body (blaze, small and a little inaccurate)
  shootFireball(pl, small) {
    const g = this.game, f = { x: Math.sin(this.bodyYaw), z: Math.cos(this.bodyYaw) };
    const out = small ? 0.5 : 2.3, y = small ? this.pos.y + 1.2 : this.pos.y + this.bh * 0.45;
    const x = this.pos.x + f.x * out, z = this.pos.z + f.z * out;
    let dx = pl.pos.x - x, dy = pl.pos.y + 1 - y, dz = pl.pos.z - z;
    if (small) { const d = Math.hypot(dx, dy, dz), s = 0.09 * d; dx += gauss() * s; dy += gauss() * s * 0.5; dz += gauss() * s; }
    g.entities.push(new Fireball(g, x, y, z, dx, dy, dz, small, this));
    Sound.mob(this.type, 'shoot', this.pos.x, y, this.pos.z);
  }

  // blaze: hovers above its target's head, keeping its distance; it flares up, then throws three small
  // fireballs in a row; close up it burns with a touch
  thinkBlaze(dt) {
    const def = this.def, cy = this.eyeY;
    const pl = this.seekTarget(dt, this.pos.x, cy, this.pos.z);
    if (!pl) {
      this.atkT = 0; this.aiming = false;
      this.lift = this.onGround ? 0 : -1.2;
      this.wander(dt, def.speed);
      this.idleLookAround(dt);
      return;
    }
    this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z);
    const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, hd = Math.hypot(dx, dz), dy = pl.pos.y + 2 - this.pos.y;
    this.lift = clamp(dy * 1.2, -2.5, 2.5);
    if (!this.canSee || hd > 9) this.steer(dx, dz, def.chase);
    else if (hd < 3) this.steer(-dx, -dz, def.speed * 0.6);
    if (this.collidedH) this.lift = 3;
    const prev = this.atkT;
    if (this.canSee) this.atkT += dt; else this.atkT = Math.max(0, this.atkT - dt);
    for (const t of [1.4, 1.75, 2.1]) if (prev < t && this.atkT >= t) this.shootFireball(pl, true);
    if (this.atkT > 5.5) this.atkT = 0;
    this.aiming = this.atkT > 0.2 && this.atkT < 2.3;
    if (this.attackCD <= 0 && hd < 1.5 && Math.abs(pl.pos.y - this.pos.y) < 2) {
      this.attackCD = 1; this.swingT = 0.3;
      pl.damage(def.damage[this.mgr.difficulty], def.cause, this.pos, 4, { by: this, fire: 3 });
    }
  }

  // magma cube: hops about, at its target when it has one; touching it burns (bigger ones hurt more)
  thinkCube(dt) {
    const size = this.color, pl = this.seekTarget(dt, this.pos.x, this.pos.y + this.bh / 2, this.pos.z);
    if (this.onGround) {
      this.jumpT -= dt;
      if (this.jumpT <= 0) {
        let dx, dz;
        if (pl) { dx = pl.pos.x - this.pos.x; dz = pl.pos.z - this.pos.z; } else { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); }
        const l = Math.hypot(dx, dz) || 1;
        this.jumpDir = !pl && Math.random() < 0.3 ? null : { x: dx / l, z: dz / l };
        this.vel.y = 6.5 + size * 0.5; this.onGround = false;
        this.jumpT = pl ? 0.4 + Math.random() * 0.8 : 1.5 + Math.random() * 3;
        if (this.jumpDir) this.bodyYaw = Math.atan2(this.jumpDir.x, this.jumpDir.z);
        Sound.mob('magma_cube', 'jump', this.pos.x, this.pos.y, this.pos.z);
      }
    } else if (this.jumpDir) {
      this.moving = true; this.moveDir.x = this.jumpDir.x; this.moveDir.z = this.jumpDir.z; this.moveSpeed = 2.4 + size * 0.35;
    }
    if (pl) this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z);
    if (pl && this.attackCD <= 0) {
      const r = this.bw / 2 + 0.4;
      if (Math.abs(pl.pos.x - this.pos.x) < r && Math.abs(pl.pos.z - this.pos.z) < r && pl.pos.y < this.pos.y + this.bh && pl.pos.y + P_H > this.pos.y) {
        this.attackCD = 1;
        const dmg = [3, 4, 4, 6][Math.min(3, size >> 1)] * [0, 0.67, 1, 1.5][this.mgr.difficulty];
        if (dmg > 0) pl.damage(Math.round(dmg), this.def.cause, this.pos, 4, { by: this });
      }
    }
  }

  // creeper fuse: 1.5 s of hissing and swelling, then it explodes (and is gone, without drops)
  swell(dt, on) {
    if (on || this.ignited) {
      if (this.fuse === 0) Sound.mob('creeper', 'fuse', this.pos.x, this.pos.y + 1, this.pos.z);
      this.fuse += dt;
      if (this.fuse >= 1.5) this.blowUp();
    } else this.fuse = Math.max(0, this.fuse - dt);
  }

  blowUp() {
    this.gone = true;
    this.health = 0; this.deathT = 0;   // so the blast doesn't hit it
    explode(this.game, this.pos.x, this.pos.y + 0.8, this.pos.z, 3, 'creeper');
  }

  skeletonAI(dt, dx, dy, dz, hd, d) {
    const def = this.def, mgr = this.mgr;
    if (!this.canSee || d > 13) {
      this.repathT -= dt;
      if (this.repathT <= 0 || !this.path) {
        this.repathT = 0.7 + Math.random() * 0.5;
        const pl = this.target;
        this.computePath(Math.floor(pl.pos.x), Math.floor(pl.pos.y + 0.01), Math.floor(pl.pos.z), 500);
      }
      if (this.path) this.followPath(dt, def.chase);
      else this.steer(dx, dz, def.chase);
    } else {
      this.path = null;
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = 1 + Math.random() * 1.5; this.strafeDir = Math.random() < 0.5 ? -1 : 1; }
      const fx = dx / hd, fz = dz / hd;
      const back = d < 6 ? -1 : (d > 10 ? 0.6 : 0);
      let mx = fx * back - fz * this.strafeDir * 0.7, mz = fz * back + fx * this.strafeDir * 0.7;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml; mz /= ml;
      if (this.dangerAhead(mx, mz)) { this.strafeDir *= -1; this.moving = false; }
      else this.steer(mx, mz, def.chase * 0.55);
    }
    if (this.canSee && d < 16) {
      this.aiming = true;
      this.drawT += dt;
      const interval = mgr.difficulty >= 3 ? 1 : 2;
      if (this.drawT >= interval) { this.drawT = 0; this.shoot(); }
    } else this.drawT = Math.max(0, this.drawT - dt);
  }

  shoot() {
    const pl = this.target || this.game.player, diff = this.mgr.difficulty;
    const fwdX = Math.sin(this.bodyYaw), fwdZ = Math.cos(this.bodyYaw);
    const x = this.pos.x + fwdX * 0.4, y = this.eyeY - 0.1, z = this.pos.z + fwdZ * 0.4;
    const dx = pl.pos.x - x, dy = pl.pos.y + 0.9 - y, dz = pl.pos.z - z;
    const hd = Math.hypot(dx, dz);
    let vx = dx, vy = dy + hd * 0.2, vz = dz;
    const l = Math.hypot(vx, vy, vz) || 1;
    const inacc = 14 - diff * 4;
    vx = vx / l + gauss() * 0.0075 * inacc; vy = vy / l + gauss() * 0.0075 * inacc; vz = vz / l + gauss() * 0.0075 * inacc;
    const sp = 32;
    const a = this.mgr.spawnArrow(x, y, z, vx * sp, vy * sp, vz * sp, false, 2 + diff * 0.11 + Math.random() * 0.25, false);
    if (a) a.shooter = this;
    this.swingT = 0.25;
    Sound.mob('skeleton', 'shoot', this.pos.x, this.pos.y + 1.5, this.pos.z);
  }

  // ---------- per-frame ----------
  hazards(dt) {
    const g = this.game, mgr = this.mgr, def = this.def;
    // a cactus pricks
    this.cactusT = (this.cactusT || 0) - dt;
    if (this.cactusT <= 0) {
      this.cactusT = 0.5;
      if (g.world.touchesCactus(this.pos.x, this.pos.y, this.pos.z, this.bw / 2, this.bh)) this.hurt(1, null, 0, false);
    }
    if (def.fireImmune) {
      this.fire = 0;
      // a blaze is hurt by water
      if (def.blaze && this.inWater) { this.lavaT -= dt; if (this.lavaT <= 0) { this.lavaT = 1; this.hurt(1, null, 0, false); } }
      return;
    }
    // fire and magma blocks burn
    const fb = g.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.1), Math.floor(this.pos.z));
    if (fb > 0 && BLOCKS[fb].fire) this.fire = Math.max(this.fire, 8);
    if (this.onGround && g.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y - 0.2), Math.floor(this.pos.z)) === B.MAGMA) {
      this.magmaT = (this.magmaT || 0) - dt;
      if (this.magmaT <= 0) { this.magmaT = 1; this.hurt(1, null, 0, false); }
    }
    if (this.inLava) {
      this.fire = 15;
      this.lavaT -= dt;
      if (this.lavaT <= 0) { this.lavaT = 0.5; this.hurt(4, null, 0, false); }
    }
    if (this.inWater) this.fire = 0;
    // (rain never reaches the desert)
    const wet = g.weather.rain > 0.3 && !g.world.isDry(Math.floor(this.pos.x), Math.floor(this.pos.z));
    if (this.def.undead || (wet && this.fire > 0)) {
      this.sunT -= dt;
      if (this.sunT <= 0) {
        this.sunT = 1;
        const l = g.world.getLight(Math.floor(this.pos.x), Math.floor(this.eyeY), Math.floor(this.pos.z));
        const sky = (l >> 4) >= 15;
        // the undead burn in sunlight, but not in the rain, which puts fires out
        if (sky && wet) this.fire = 0;
        else if (this.def.undead && !this.def.sunProof && sky && mgr.dayFactor > 0.6 && !this.inWater) this.fire = Math.max(this.fire, 8);
      }
    }
    if (this.fire > 0) {
      this.fire -= dt;
      this.fireT -= dt;
      if (this.fireT <= 0) { this.fireT = 1; this.hurt(1, null, 0, false); }
      if (Math.random() < dt * 14) {
        const p = this.pos, hw = this.bw / 2;
        g.particles.emit(p.x + (Math.random() - 0.5) * hw * 2, p.y + Math.random() * this.bh, p.z + (Math.random() - 0.5) * hw * 2,
          1, 0.45 + Math.random() * 0.4, 0.1, 0, 0.8 + Math.random(), 0, 0.4 + Math.random() * 0.3, -2, 0.13);
      }
    }
  }

  update(dt) {
    if (this.gone) return false;   // a creeper that exploded
    if (this.hurtT > 0) this.hurtT -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.swingT > 0) this.swingT -= dt;
    this.attackCD -= dt; this.leapCD -= dt;
    if (this.breedCD > 0) this.breedCD -= dt;
    // babies grow up after a game day
    if (this.age < 0) { this.age += dt; if (this.age >= 0) { this.age = 0; this.setSize(); } }
    this.updateEnv();
    if (!this.alive) {
      this.deathT += dt;
      this.moving = false; this.wantJump = false;
      if (this.def.boss) return this.dyingBoss(dt);
      this.physics(dt);
      if (this.deathT >= 1) { this.poof(); return false; }
      return true;
    }
    this.wantJump = false;
    this.moving = false;
    this.hazards(dt);
    if (!this.alive) return true;
    const def = this.def;
    if (this.angryT > 0 && !def.wolf) this.angryT -= dt;
    if (def.think) this[def.think](dt);
    else if (def.static) { /* an end crystal just floats */ }
    else if (def.ghast) this.thinkGhast(dt);
    else if (def.blaze) this.thinkBlaze(dt);
    else if (def.cube) this.thinkCube(dt);
    else if (def.hostile) this.thinkHostile(dt);
    else if (def.golem) this.thinkGolem(dt);
    else if (def.villager) { this.thinkVillager(dt); Trading.tick(this, dt); }
    else if (def.wolf) this.thinkWolf(dt);
    else this.thinkPassive(dt);
    if (this.gone) return false;
    // hens lay an egg every 5 to 10 minutes
    if (this.type === 'chicken' && !this.baby) {
      this.eggT -= dt;
      if (this.eggT <= 0) {
        this.eggT = 300 + Math.random() * 300;
        this.game.spawnItem({ id: I.EGG, count: 1 }, this.pos.x, this.pos.y + 0.3, this.pos.z, 0, 1, 0);
        Sound.mob('chicken', 'plop', this.pos.x, this.pos.y, this.pos.z);
      }
    }
    if (this.loveT > 0 && Math.random() < dt * 3) this.game.particles.emit(this.pos.x + (Math.random() - 0.5) * 0.6, this.pos.y + this.bh + 0.2, this.pos.z + (Math.random() - 0.5) * 0.6, 1, 0.25, 0.35, 0, 0.8, 0, 0.8, -0.3, 0.16);
    if (this.inWater && this.moving) this.wantJump = true;
    if (def.opensDoors && this.moving) this.openDoors();
    this.physics(dt);
    // body faces where it walks; head looks around within limits
    if (this.moving) this.bodyYaw += angleDiff(this.bodyYaw, Math.atan2(this.moveDir.x, this.moveDir.z)) * Math.min(1, dt * 7);
    else if (this.target) this.bodyYaw += angleDiff(this.bodyYaw, this.lookYaw) * Math.min(1, dt * 3);
    this.ambientT -= dt;
    if (this.ambientT <= 0) { this.ambientT = 6 + Math.random() * 14; Sound.mob(this.type, 'idle', this.pos.x, this.eyeY, this.pos.z); }
    return true;
  }

  syncModel(dt) {
    dt = dt || 0;
    const def = this.def, w = this.game.world;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const target = this.alive && (this.onGround || this.inWater || def.climbs) ? Math.min(1, sp / 1.4) : 0;
    this.walkAmt += (target - this.walkAmt) * Math.min(1, dt * 10);
    this.walkPhase += sp * dt * (def.stride || 3);
    const sw = Math.sin(this.walkPhase) * 0.85 * this.walkAmt;
    const hy = clamp(angleDiff(this.bodyYaw, this.lookYaw), -1.25, 1.25);
    this.headYaw += (hy - this.headYaw) * Math.min(1, dt * 8);
    this.headPitch += (this.lookPitch - this.headPitch) * Math.min(1, dt * 8);
    const t = performance.now() / 1000;
    for (const pv of this.animParts) {
      const s = pv.userData.spec, b = pv.userData.base;
      switch (s.anim) {
        case 'legA': pv.rotation.x = b.x + sw; break;
        case 'legB': pv.rotation.x = b.x - sw; break;
        case 'head': pv.rotation.y = this.headYaw; pv.rotation.x = this.headPitch; break;
        case 'armL': case 'armR': {
          const side = s.anim === 'armL' ? 1 : -1;
          if (def.zombieLike) {
            const atk = this.swingT > 0 ? Math.sin((this.swingT / 0.35) * Math.PI) * 0.6 : 0;
            pv.rotation.x = -1.45 + Math.sin(t * 2 + side) * 0.06 + atk;
            pv.rotation.z = side * -0.05;
          } else if (def.piglin && this.aiming) {
            // holding the gold up to look at it
            pv.rotation.x = side > 0 ? -1.1 : side * sw * 0.8; pv.rotation.y = side > 0 ? 0.5 : 0; pv.rotation.z = 0;
          } else if (def.holds && side < 0 && this.swingT > 0) {
            // a sword blow
            pv.rotation.x = -1.6 * Math.sin((this.swingT / 0.35) * Math.PI); pv.rotation.y = 0; pv.rotation.z = 0;
          } else if (this.aiming) {
            pv.rotation.x = -Math.PI / 2 + this.headPitch;
            pv.rotation.y = side > 0 ? 0.35 + this.headYaw : this.headYaw - 0.1;
            pv.rotation.z = 0;
          } else {
            pv.rotation.x = side * sw * 0.8;
            pv.rotation.y = 0;
            pv.rotation.z = side * -0.06;
          }
          break;
        }
        case 'sleg': {
          const ph = this.walkPhase * 1.4 + s.i * Math.PI / 2 + (s.side > 0 ? Math.PI : 0);
          pv.rotation.y = b.y + Math.sin(ph) * 0.4 * this.walkAmt;
          pv.rotation.z = b.z + s.side * Math.max(0, Math.cos(ph)) * 0.3 * this.walkAmt;
          break;
        }
        case 'garm':
          // iron golem: both arms swing up together for a blow, otherwise sway against the legs
          if (this.swingT > 0) pv.rotation.x = -Math.sin((1 - this.swingT / 0.5) * Math.PI) * 1.9;
          else pv.rotation.x = s.side * sw * 0.55;
          break;
        case 'wing': {
          // chickens flap while falling or running
          const flap = !this.onGround && !this.inWater ? 1 : this.walkAmt * 0.4;
          pv.rotation.z = s.side * (Math.abs(Math.sin(t * 22)) * 0.9 * flap);
          break;
        }
        case 'tent':
          // a ghast's tentacles sway
          pv.rotation.x = Math.sin(t * 1.6 + s.i * 1.3) * 0.22;
          pv.rotation.z = Math.cos(t * 1.3 + s.i * 0.9) * 0.16;
          break;
        case 'brod': {
          // a blaze's rods circle its body, each ring the other way round
          const a = t * (s.ring % 2 ? -1.6 : 1.3) * (this.aiming ? 2.2 : 1) + s.k * Math.PI / 2 + s.ring * 0.5;
          pv.position.set(Math.cos(a) * s.rad / 16, (s.p[1] + Math.sin(t * 2.5 + s.k + s.ring) * 1.2) / 16, Math.sin(a) * s.rad / 16);
          break;
        }
        case 'sfseg':
          // a silverfish wriggles
          pv.rotation.y = Math.sin(this.walkPhase * 1.5 + s.i * 0.9) * (0.12 + this.walkAmt * 0.3);
          break;
        case 'crys':
          // an end crystal's nested cubes turn, each its own way
          pv.rotation.set(s.i === 0 ? 0.6 : t * (s.i === 1 ? 1.7 : -2.3), t * (s.i === 0 ? 1.2 : 0.9), s.i === 2 ? t * 1.3 : 0.785);
          break;
        case 'dneck':
          // the dragon's neck and tail sway in a wave
          pv.rotation.x = Math.sin(t * 1.4 - s.i * 0.5) * 0.06 + (s.i === 0 ? -0.1 : 0.03);
          pv.rotation.y = Math.sin(t * 0.9 - s.i * 0.6) * 0.08;
          break;
        case 'dtail':
          pv.rotation.y = Math.sin(t * 1.6 - s.i * 0.55) * 0.1;
          pv.rotation.x = Math.sin(t * 1.1 - s.i * 0.4) * 0.04 + (s.i === 0 ? 0.08 : 0);
          break;
        case 'djaw': pv.rotation.x = this.aiming || !this.alive ? 0.55 + Math.sin(t * 9) * 0.05 : 0.04; break;
        case 'dleg': pv.rotation.x = 0.9; break;
        case 'dwing': case 'dwing2': break;   // (the dragon's own animation moves its wings)
        case 'tail':
          // a tamed wolf's tail is held higher the healthier it is; it wags when it's happy
          pv.rotation.x = this.owner ? 0.35 + (this.health / 20) * 0.75 : this.angryT > 0 || this.target ? 1.2 : 0.7;
          pv.rotation.y = this.owner && !this.target ? Math.sin(t * 9) * 0.35 * (this.loveT > 0 ? 1 : 0.6) : 0;
          break;
      }
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.bodyYaw;
    // a sitting wolf: rear down, hind legs folded forward
    if (this.def.wolf) {
      const sit = this.sitting && this.alive;
      this.body.rotation.x = sit ? -0.45 : 0;
      this.body.position.y = sit ? -0.06 : 0;
      for (const k of ['leg2', 'leg3']) if (sit) this.parts[k].rotation.x = -1.2;
      for (const k of ['leg0', 'leg1']) if (sit) this.parts[k].rotation.x = 0.45;
    }
    if (def.sync) this[def.sync](dt, t);
    // a ghast opens its eyes and mouth to shoot
    if (def.ghast) { this.parts.faceA.visible = !this.aiming; this.parts.faceB.visible = this.aiming; }
    // a magma cube stretches as it jumps and squashes as it lands
    if (def.cube) {
      const st = this.onGround ? 1 : 1 + clamp(Math.abs(this.vel.y) * 0.04, 0, 0.35);
      this.body.scale.set(1 / Math.sqrt(st), st, 1 / Math.sqrt(st));
    }
    if (this.goldMesh) this.goldMesh.visible = this.aiming && this.alive;
    // a blaze smoulders, and flares up before it shoots
    if (def.blaze && this.alive && Math.random() < dt * (this.aiming ? 30 : 8)) {
      const g = this.game, p = this.pos;
      g.particles.emit(p.x + (Math.random() - 0.5) * 0.8, p.y + Math.random() * 1.6, p.z + (Math.random() - 0.5) * 0.8, 1, 0.5 + Math.random() * 0.4, 0.1, 0, 0.8, 0, 0.4, -1.5);
      if (Math.random() < 0.4) g.particles.emit(p.x + (Math.random() - 0.5) * 0.6, p.y + Math.random() * 1.2, p.z + (Math.random() - 0.5) * 0.6, 0.25, 0.25, 0.25, 0, 0.6, 0, 0.8, -0.6);
    }
    // a creeper about to blow swells up and flashes white
    if (this.def.creeper) {
      const f = Math.min(1, this.fuse / 1.5);
      this.body.scale.set(1 + f * 0.35, 1 + f * 0.12, 1 + f * 0.35);
    }
    if (!this.alive && !def.boss) {
      const k = Math.min(1, this.deathT / 0.5);
      this.body.rotation.z = k * Math.PI / 2;
      this.body.position.y = k * def.w * 0.25 / (def.scale || 1);
    }
    // lighting / hurt tint
    let br = lightBrightness(w, this.pos.x, this.pos.y + this.bh * 0.6, this.pos.z, this.game.sky.daylight);
    if (this.fire > 0 || def.bright) br = 1;
    this.brightness = br;
    const red = this.hurtT > 0 || !this.alive;
    let gR = br, gG = red ? br * 0.4 : br, gB = red ? br * 0.4 : br;
    if (this.fuse > 0 && Math.floor(this.fuse * 8) % 2 === 0) gR = gG = gB = 1.6;
    if (this.def.wolf && !this.owner && (this.angryT > 0 || this.target)) { gG *= 0.82; gB *= 0.8; }   // an angry wolf looks fierce
    this.mat.color.setRGB(gR, gG, gB);
    if (this.collarMat) this.collarMat.color.setRGB(0.85 * gR, 0.12 * gG, 0.12 * gB);
    if (this.woolMat) {
      const c = WOOL_COLORS[this.color].rgb;
      this.woolMat.color.setRGB(c[0] / 240 * gR, c[1] / 240 * gG, c[2] / 240 * gB);
    }
    if (this.robeMat) {
      const c = (VILLAGER_JOBS[this.color] || VILLAGER_JOBS[0]).rgb;
      this.robeMat.color.setRGB(c[0] / 226 * gR, c[1] / 226 * gG, c[2] / 226 * gB);
    }
    if (this.bowMat) this.bowMat.color.setRGB(gR, gG, gB);
    if (this.goldMat) this.goldMat.color.setRGB(gR, gG, gB);
    // shadow on the ground below
    let gy = null;
    const fx = Math.floor(this.pos.x), fz = Math.floor(this.pos.z), fy = Math.floor(this.pos.y + 0.01);
    for (let y = fy; y > fy - 4; y--) { const bb = w.getBlock(fx, y - 1, fz); if (bb > 0 && B_SOLID[bb]) { gy = y; break; } }
    if (gy === null) this.shadow.visible = false;
    else {
      this.shadow.visible = true;
      this.shadow.position.set(this.pos.x, gy + 0.02, this.pos.z);
      this.shadowMat.opacity = 0.55 * (1 - Math.min(1, (this.pos.y - gy) / 3)) * Math.max(0.35, br);
    }
  }
}

// is the point (x, y, z) inside mob m (grown by pad)? The dragon is made of several boxes.
function mobHit(m, x, y, z, pad) {
  if (m.def.boss && m.hitBoxes) return m.hitBoxes().some(b => x > b[0] - pad && x < b[3] + pad && y > b[1] - pad && y < b[4] + pad && z > b[2] - pad && z < b[5] + pad);
  const hw = m.bw / 2 + pad;
  return Math.abs(x - m.pos.x) < hw && Math.abs(z - m.pos.z) < hw && y > m.pos.y - pad && y < m.pos.y + m.bh + pad;
}

// the colour slot of a mob's LAN snapshot row: a sheep's fleece, a villager's job, a magma cube's size, the dragon's
// health, the block an X더맨 carries
function mobNetColor(m) { return m.def.boss ? Math.max(0, Math.ceil(m.health)) : m.def.enderman ? (m.carried || 0) : m.color; }

// ======================================================================
class Arrow {
  // opt: fire (Flame), punch (extra knockback), noPickup (Infinity)
  constructor(mgr, x, y, z, vx, vy, vz, fromPlayer, base, crit, owner, opt) {
    opt = opt || {};
    this.mgr = mgr; this.game = mgr.game; this.owner = owner || null;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3(vx, vy, vz);
    this.fromPlayer = fromPlayer; this.base = base; this.crit = crit;
    this.flame = !!opt.fire; this.punch = opt.punch || 0;
    this.pickup = fromPlayer && !opt.noPickup && (owner ? owner.mode : this.game.mode) === 'survival';
    this.stuck = false; this.life = 0;
    this.spent = false;   // bounced off a shield: it only falls to the ground now
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.mesh = new THREE.Mesh(ARROW_GEO, this.mat);
    this.game.scene.add(this.mesh);
    this.orient();
  }

  orient() {
    this.mesh.position.copy(this.pos);
    if (this.vel.lengthSq() > 1e-4) this.mesh.lookAt(this.pos.x + this.vel.x, this.pos.y + this.vel.y, this.pos.z + this.vel.z);
  }

  // it hit a player; true: their shield stopped it and it bounced off
  hitPlayer(pl, dmg, cause, kb, opt, x, y, z) {
    const src = { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, stopped = pl.shields(src);
    pl.damage(dmg, cause, src, kb, opt);
    if (!stopped) { Sound.arrowHit(x, y, z); return false; }
    this.vel.multiplyScalar(-0.1);
    this.spent = true; this.flame = false;
    this.orient();
    return true;
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }

  update(dt) {
    const g = this.game, w = g.world;
    this.life += dt;
    const br = lightBrightness(w, this.pos.x, this.pos.y, this.pos.z, g.sky.daylight);
    this.mat.color.setRGB(br, br, br);
    if (this.stuck) {
      if (this.pickup && this.life > 0.3) {
        const near = pl => Math.abs(pl.pos.x - this.pos.x) < 1 && Math.abs(pl.pos.z - this.pos.z) < 1 &&
          this.pos.y > pl.pos.y - 0.5 && this.pos.y < pl.pos.y + 2.3;
        const pl = g.player;
        if (g.state !== 'dead' && g.mode !== 'spectator' && near(pl) && g.inventory.add(I.ARROW, 1) === 0) { Sound.pop(); return false; }
        if (g.net && g.net.isHost) for (const rp of g.net.remotes.values()) {
          if (rp.canTake(I.ARROW) && near(rp)) { g.net.give(rp, { id: I.ARROW, count: 1 }); return false; }
        }
      }
      // block removed under the arrow -> drop it
      if (!w.isSolid(Math.floor(this.stuckX), Math.floor(this.stuckY), Math.floor(this.stuckZ))) { this.stuck = false; this.vel.set(0, -1, 0); }
      return this.life < (this.fromPlayer ? 60 : 10);
    }
    if (!w.getChunk(Math.floor(this.pos.x) >> 4, Math.floor(this.pos.z) >> 4)) return false;
    if (this.life > 30) return false;
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.2));
    const h = dt / steps;
    if (this.flame && Math.random() < dt * 40) g.particles.emit(this.pos.x, this.pos.y, this.pos.z, 1, 0.5 + Math.random() * 0.4, 0.1, 0, 0.5, 0, 0.3, -1, 0.12);
    for (let s = 0; s < steps; s++) {
      const inWater = isWater(w.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z)));
      if (inWater) this.flame = false;
      this.vel.y -= 20 * h;
      this.vel.multiplyScalar(Math.pow(inWater ? 0.6 : 0.99, h * 20));
      const nx = this.pos.x + this.vel.x * h, ny = this.pos.y + this.vel.y * h, nz = this.pos.z + this.vel.z * h;
      const speedTick = this.vel.length() / 20;
      let dmg = Math.ceil(speedTick * this.base);
      if (this.crit) dmg += rnd(0, Math.floor(dmg / 2) + 1);
      if (this.spent) { /* hurts nobody any more */ } else if (!this.fromPlayer) {
        for (const pl of g.allPlayers()) {
          if (!pl.targetable) continue;
          if (Math.abs(nx - pl.pos.x) < 0.38 && Math.abs(nz - pl.pos.z) < 0.38 && ny > pl.pos.y - 0.05 && ny < pl.pos.y + 1.85) {
            return this.hitPlayer(pl, dmg, MOB_DEFS.skeleton.cause, 3.5, { type: 'projectile', by: this.shooter }, nx, ny, nz);
          }
        }
        // monsters' arrows also hit villagers, iron golems and wolves
        for (const m of this.mgr.mobs) {
          if (!m.alive || !(m.def.villager || m.def.golem || m.def.wolf)) continue;
          const hw = m.bw / 2 + 0.1;
          if (Math.abs(nx - m.pos.x) < hw && Math.abs(nz - m.pos.z) < hw && ny > m.pos.y - 0.1 && ny < m.pos.y + m.bh + 0.1) {
            m.hurt(dmg, { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, 3, false, this.shooter);
            Sound.arrowHit(nx, ny, nz);
            return false;
          }
        }
      } else {
        // PvP: a player's arrow hits the other players (only those in survival mode can be hurt)
        if (g.net && g.net.isHost) {
          const shooter = this.owner || g.player, name = this.owner ? this.owner.name : g.net.name;
          for (const pl of g.allPlayers()) {
            if (pl === shooter || !pl.targetable || (g.bw && !g.bw.mayHit(name, g.bw.nameOf(pl)))) continue;
            if (Math.abs(nx - pl.pos.x) < 0.38 && Math.abs(nz - pl.pos.z) < 0.38 && ny > pl.pos.y - 0.05 && ny < pl.pos.y + 1.85) {
              if (g.bw) g.bw.noteHit(g.bw.nameOf(pl), name);
              return this.hitPlayer(pl, dmg, `${name}의 화살에 맞았습니다`, 3.5 + this.punch * 4, { type: 'projectile', fire: this.flame ? 5 : 0 }, nx, ny, nz);
            }
          }
        }
        for (const m of this.mgr.mobs) {
          if (!m.alive || (g.bw && m.team !== undefined && m.team === g.bw.teamOf(g.bw.nameOf(this.owner || g.player)))) continue;
          if (mobHit(m, nx, ny, nz, 0.12)) {
            if (m.def.enderman) { m.dodge(); continue; }   // X더맨 teleport out of an arrow's way
            if (m.hurt(dmg, { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, 4 + this.punch * 4, this.owner || true) && this.flame) m.fire = Math.max(m.fire, 5);
            Sound.arrowHit(nx, ny, nz);
            return false;
          }
        }
      }
      const b = w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
      if (b > 0 && B_SOLID[b]) {
        this.stuck = true; this.life = 0;
        this.stuckX = nx; this.stuckY = ny; this.stuckZ = nz;
        this.pos.set(this.pos.x + (nx - this.pos.x) * 0.6, this.pos.y + (ny - this.pos.y) * 0.6, this.pos.z + (nz - this.pos.z) * 0.6);
        Sound.arrowHit(nx, ny, nz);
        break;
      }
      this.pos.set(nx, ny, nz);
    }
    this.orient();
    return true;
  }
}

// ======================================================================
class MobManager {
  constructor(game) {
    buildMobAssets();
    this.game = game;
    this.mobs = [];
    this.arrows = [];
    this.stored = new Map();     // chunk key -> saved passive mobs waiting for their chunk to load
    this.spawned = new Set();    // chunk keys that already had their initial animals
    this.vspawned = new Set();   // chunk keys whose villagers / iron golem were made (kept apart: older saves had no villages)
    this.spawnT = 0; this.passiveT = 8;
    this.dayFactor = 1;
    // LAN client: mobs are copies of the host's, moved by its snapshots (no AI or spawning here)
    this.remote = !!(game.net && game.net.isClient);
    this.byNid = new Map();
    this.openedDoors = [];
  }

  get difficulty() { return this.game.difficulty; }

  lightAt(x, y, z) {
    const l = this.game.world.getLight(Math.floor(x), Math.floor(y), Math.floor(z));
    const sky = Math.round((l >> 4) - (1 - this.dayFactor) * 11);
    return Math.max(l & 15, sky);
  }

  // does the mob's whole body fit at (x, y, z) without overlapping any block? (a mob that starts inside a wall
  // would be pushed out of it, up to the surface)
  fits(type, x, y, z, size) {
    const w = this.game.world, def = MOB_DEFS[type];
    const hw = def.w * (size || 1) / 2, H = def.h * (size || 1);
    for (let by = Math.floor(y); by <= Math.floor(y + H - 1e-7); by++)
      for (let bz = Math.floor(z - hw); bz <= Math.floor(z + hw - 1e-7); bz++)
        for (let bx = Math.floor(x - hw); bx <= Math.floor(x + hw - 1e-7); bx++) {
          const b = w.getBlock(bx, by, bz);
          if (b < 0 || isLava(b)) return false;
          const top = w.solidTop(bx, by, bz, !!def.opensDoors);
          if (top >= 0 && y < top) return false;
        }
    return true;
  }

  // add a freshly spawned mob only where it fits; null otherwise
  addClear(type, x, y, z, o) {
    if (!this.fits(type, x, y, z, MOB_DEFS[type].sized ? 4 : 1)) return null;
    return this.add(type, x, y, z, o);
  }

  // add a mob at the nearest spot where it fits (searching a few blocks around); where nothing does, as asked
  addNear(type, x, y, z, o) {
    const w = this.game.world;
    for (let r = 0; r <= 3; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (const dy of [0, 1, -1]) {
          const nx = x + dx, ny = y + dy, nz = z + dz;
          const below = w.getBlock(Math.floor(nx), Math.floor(ny - 0.01), Math.floor(nz));
          if (!(below > 0 && B_SOLID[below]) && !(dy === 0 && r === 0)) continue;
          if (this.fits(type, nx, ny, nz, MOB_DEFS[type].sized ? 4 : 1)) return this.add(type, nx, ny, nz, o);
        }
      }
    }
    return this.add(type, x, y, z, o);
  }

  add(type, x, y, z, o) {
    const m = new Mob(this, type, x, y, z, o);
    this.mobs.push(m);
    return m;
  }

  spawnArrow(x, y, z, vx, vy, vz, fromPlayer, base, crit, owner, opt) {
    opt = opt || {};
    if (this.remote) { this.game.net.send({ t: 'arrow', a: [x, y, z, vx, vy, vz, base, crit ? 1 : 0, opt.fire ? 1 : 0, opt.punch || 0, opt.noPickup ? 1 : 0] }); return null; }
    const a = new Arrow(this, x, y, z, vx, vy, vz, fromPlayer, base, crit, owner, opt);
    this.arrows.push(a);
    if (this.arrows.length > 120) { this.arrows[0].dispose(); this.arrows.shift(); }
    return a;
  }

  count(hostile) { let n = 0; for (const m of this.mobs) if (!!m.def.hostile === hostile) n++; return n; }

  // nearest living mob matching `filter` within maxD
  nearest(pos, filter, maxD) {
    let best = null, bd = maxD * maxD;
    for (const m of this.mobs) {
      if (!m.alive || !filter(m)) continue;
      const d = m.pos.distanceToSquared(pos);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  // someone hurt a villager: nearby iron golems go after them
  alertGolems(pos, attacker) {
    for (const m of this.mobs) if (m.def.golem && m.alive && m.pos.distanceTo(pos) < 24) m.target = attacker;
  }

  // ---------- wolves and their owners ----------
  // a player's name (owners are remembered by name, so a LAN friend's wolves know them when they come back)
  nameOf(pl) { return pl === this.game.player ? this.game.localName() : pl.name; }
  playerByName(name) {
    const g = this.game;
    if (name === g.localName()) return g.player;
    if (g.net && g.net.isHost) for (const rp of g.net.remotes.values()) if (rp.ready && rp.name === name) return rp;
    return null;
  }
  ownWolves(pl, fn) {
    const name = this.nameOf(pl);
    for (const m of this.mobs) if (m.def.wolf && m.alive && m.owner === name && !m.sitting && m.pos.distanceTo(pl.pos) < 24) fn(m);
  }
  // the owner attacked something: their wolves join in (not against creepers or their own wolves)
  ownerAttacked(pl, victim) {
    if (victim.def.creeper || victim.def.crystal || (victim.def.wolf && victim.owner === this.nameOf(pl))) return;
    this.ownWolves(pl, w => { if (w !== victim) w.target = victim; });
  }
  // something hurt the owner: their wolves go for it
  ownerHurt(pl, by) {
    if (!by || !by.def || !by.alive || by.def.creeper || (by.def.wolf && by.owner === this.nameOf(pl))) return;
    this.ownWolves(pl, w => { if (w !== by) w.target = by; });
  }
  // a zombified piglin (or a piglin) was attacked: the others of its kind around turn on the attacker
  angerGroup(m, att) {
    if (!att || !att.targetable || att === m) return;
    const r = m.def.piglin ? 16 : 24;
    for (const o of this.mobs) {
      if (!o.alive || o.type !== m.type || o.pos.distanceTo(m.pos) > r) continue;
      o.target = att; o.angryT = 30; o.provoked = true; o.admireT = 0;
    }
  }

  // a wild wolf was attacked: the whole pack nearby turns on the attacker
  alertPack(wolf, att) {
    for (const m of this.mobs) if (m.def.wolf && m.alive && !m.owner && m !== wolf && m.pos.distanceTo(wolf.pos) < 16) { m.target = att; m.angryT = 25; }
  }

  // two animals in love make a baby (a sheep's takes one parent's colour, a wolf pup its parents' owner)
  breed(a, b) {
    for (const m of [a, b]) { m.loveT = 0; m.breedT = 0; m.breedCD = 300; }
    const x = (a.pos.x + b.pos.x) / 2, y = Math.max(a.pos.y, b.pos.y), z = (a.pos.z + b.pos.z) / 2;
    const o = { yaw: Math.random() * Math.PI * 2, age: -600 };
    if (a.type === 'sheep') o.color = Math.random() < 0.5 ? a.color : b.color;
    if (a.def.wolf) o.owner = a.owner;
    this.add(a.type, x, y, z, o);
    this.game.spawnOrbs(x, y + 0.5, z, rnd(1, 7));
    this.game.worldFx('heart', x, y + 0.6, z);
  }

  // ---------- right-clicking a mob with an item ----------
  // user: the local player or a LAN friend; returns what happened: { consume: n, give: stack, wear: n } or null.
  // Runs where the mobs live (a single player's game or the LAN host's).
  useOn(m, user, heldId, creative) {
    const g = this.game, def = m.def, p = m.pos;
    if (!m.alive) return null;
    const name = this.nameOf(user), use = n => ({ consume: creative ? 0 : n });
    // milk a cow
    if (m.type === 'cow' && heldId === I.BUCKET && !m.baby) {
      Sound.milk(p.x, p.y + 1, p.z);
      return { consume: creative ? 0 : 1, give: creative ? null : { id: I.MILK_BUCKET, count: 1 } };
    }
    // light a creeper's fuse
    if (def.creeper && heldId === I.FLINT_AND_STEEL) { m.ignited = true; Sound.ignite(); return { consume: 0, wear: 1 }; }
    // give a piglin gold to barter with
    if (def.piglin && heldId === I.GOLD_INGOT) {
      if (m.admireT > 0 || (m.provoked && m.target)) return null;
      m.admireT = 6; m.target = null; m.path = null; m.atkT = 0;
      Sound.mob('piglin', 'admire', p.x, m.eyeY, p.z);
      return { consume: creative ? 0 : 1 };
    }
    if (def.wolf) {
      if (!m.owner) {
        // tame a wild wolf with bones: a 1 in 3 chance each
        if (heldId !== I.BONE || m.angryT > 0 || m.target) return null;
        if (Math.random() < 1 / 3) {
          m.owner = name; m.sitting = true; m.health = 20; m.target = null; m.path = null;
          m.updateCollar();
          g.worldFx('heart', p.x, p.y + m.bh, p.z);
          return Object.assign(use(1), { msg: '늑대를 길들였습니다! (우클릭: 앉기/일어서기)' });
        }
        g.worldFx('smoke', p.x, p.y + m.bh, p.z);
        return use(1);
      }
      if (m.owner !== name) return null;
      // feed a hurt wolf; a healthy grown-up one falls in love; anything else: sit / stand
      if (MEATS.includes(heldId)) {
        if (m.health < 20) { m.health = Math.min(20, m.health + (ITEMS[heldId].food ? ITEMS[heldId].food.hunger : 2)); g.worldFx('heart', p.x, p.y + m.bh, p.z); return use(1); }
        const r = this.feed(m, creative);
        if (r) return r;
      }
      m.sitting = !m.sitting; m.target = null; m.path = null;
      return { consume: 0 };
    }
    if (def.food && def.food.includes(heldId)) return this.feed(m, creative);
    return null;
  }

  // food: a baby grows up a little faster; a grown-up animal falls in love (then can't for 5 minutes)
  feed(m, creative) {
    const p = m.pos, out = { consume: creative ? 0 : 1 };
    if (m.baby) { m.age = Math.min(-1, m.age * 0.9); this.game.worldFx('happy', p.x, p.y + m.bh, p.z); Sound.eat(); return out; }
    if (m.breedCD > 0 || m.loveT > 0) return null;
    m.loveT = 30;
    this.game.worldFx('heart', p.x, p.y + m.bh, p.z);
    Sound.eat();
    return out;
  }

  // a spawn egg (or a command) made a mob here
  spawnMob(type, x, y, z) {
    if (!MOB_DEFS[type]) return null;
    if (this.remote) { this.game.net.send({ t: 'egg', type, x, y, z }); return null; }
    const m = this.addNear(type, x, y, z, { yaw: Math.random() * Math.PI * 2 });
    if (MOB_DEFS[type].hostile) m.provoked = true;
    return m;
  }

  // ---------- monster spawners ----------
  // every so often a spawner near a player makes 1-4 of its monsters around it (not in bright light,
  // and not when six of them are already close)
  runSpawner(x, y, z, type) {
    const g = this.game, w = g.world, def = MOB_DEFS[type];
    if (this.difficulty === 0 || !g.allPlayers().some(p => Math.hypot(p.pos.x - x - 0.5, p.pos.y - y, p.pos.z - z - 0.5) < 16)) return;
    let near = 0;
    for (const m of this.mobs) if (m.type === type && m.alive && Math.abs(m.pos.x - x) < 9 && Math.abs(m.pos.z - z) < 9 && Math.abs(m.pos.y - y) < 5) near++;
    if (near >= 6) return;
    let made = 0;
    for (let t = 0; t < 12 && made < 4; t++) {
      const sx = x + rnd(-4, 4), sy = y + rnd(-1, 1), sz = z + rnd(-4, 4);
      if (!PF.standable(w, sx, sy, sz, Math.ceil(def.h)) || (w.getLight(sx, sy, sz) & 15) > 11) continue;
      const sm = this.addClear(type, sx + 0.5, sy, sz + 0.5);
      if (!sm) continue;
      sm.provoked = true;
      g.worldFx('spawn', sx + 0.5, sy + 0.5, sz + 0.5);
      made++;
    }
  }

  // ---------- chunk hooks ----------
  onChunkGenerated(c) {
    if (this.remote || this.game.world.template) return;
    const key = c.key;
    if (inNether(c.cx * CS)) { this.spawned.add(key); return; }   // no animals or villages in the Nether
    if (inEnd(c.cx * CS)) {
      // the End: no animals, only the crystals on the towers (saved like animals once they exist)
      const saved = this.stored.get(key);
      if (saved) { this.stored.delete(key); for (const o of saved) if (MOB_DEFS[o.t]) this.add(o.t, o.x, o.y, o.z, o); }
      if (this.spawned.has(key)) return;
      this.spawned.add(key);
      for (const p of this.game.world.end.pillars) {
        const x = END_X + p.x;
        if ((x >> 4) === c.cx && (p.z >> 4) === c.cz) this.add('end_crystal', x + 0.5, p.h + 2, p.z + 0.5);
      }
      return;
    }
    // villagers and the iron golem of a village built here
    if (!this.vspawned.has(key)) {
      this.vspawned.add(key);
      for (const s of this.game.world.villages.spawnsIn(c.cx, c.cz)) this.addNear(s.type, s.x, s.y, s.z, Object.assign({}, s.o));
    }
    const saved = this.stored.get(key);
    if (saved) {
      this.stored.delete(key);
      for (const o of saved) if (MOB_DEFS[o.t]) this.add(o.t, o.x, o.y, o.z, o);
      this.spawned.add(key);
      return;
    }
    if (this.spawned.has(key)) return;
    this.spawned.add(key);
    if (Math.random() >= 0.1) return;   // ~10% of new chunks get a herd, like the original
    // a wolf pack in the forest, otherwise farm animals
    const forest = this.game.world.columnInfo(c.cx * CS + 8, c.cz * CS + 8).forest > 0.12;
    const type = forest && Math.random() < 0.3 ? 'wolf' : pickAnimal();
    const n = rnd(2, 4), lx0 = rnd(3, 12), lz0 = rnd(3, 12);
    for (let i = 0; i < n; i++) {
      const lx = clamp(lx0 + rnd(-3, 3), 0, 15), lz = clamp(lz0 + rnd(-3, 3), 0, 15);
      for (let y = Math.min(CH - 3, c.maxY + 1); y > SEA; y--) {
        const b = c.blocks[bidx(lx, y, lz)];
        if (b === B.AIR || !B_SOLID[b]) continue;
        const a1 = c.blocks[bidx(lx, y + 1, lz)], a2 = c.blocks[bidx(lx, y + 2, lz)];
        if (b === B.GRASS && !B_SOLID[a1] && !B_SOLID[a2] && !isWater(a1)) this.addClear(type, c.cx * CS + lx + 0.5, y + 1, c.cz * CS + lz + 0.5);
        break;
      }
    }
  }

  onChunkUnload(c) {
    if (this.remote) return;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (m.def.boss || (Math.floor(m.pos.x) >> 4) !== c.cx || (Math.floor(m.pos.z) >> 4) !== c.cz) continue;   // (the dragon flies on over unloaded land)
      if (!m.def.hostile && m.alive) {
        if (!this.stored.has(c.key)) this.stored.set(c.key, []);
        this.stored.get(c.key).push(m.toJSON());
      }
      m.dispose();
      this.mobs.splice(i, 1);
    }
  }

  // ---------- spawning ----------
  findSpawnSpot(minD, maxD, surfaceOnly, p) {
    const g = this.game, w = g.world;
    const ang = Math.random() * Math.PI * 2, dist = minD + Math.random() * (maxD - minD);
    const x = Math.floor(p.x + Math.cos(ang) * dist), z = Math.floor(p.z + Math.sin(ang) * dist);
    const c = w.getChunk(x >> 4, z >> 4);
    if (!c || !c.light) return null;
    let top = Math.min(CH - 3, c.maxY + 1);
    let y = surfaceOnly || Math.random() < 0.45 ? top : 2 + Math.floor(Math.random() * top);
    for (let k = 0; k < 40 && y > 1; k++, y--) {
      const b0 = w.getBlock(x, y, z), b1 = w.getBlock(x, y + 1, z), bb = w.getBlock(x, y - 1, z);
      if (b0 >= 0 && !B_SOLID[b0] && !BLOCKS[b0]?.fluid && b1 >= 0 && !B_SOLID[b1] && !BLOCKS[b1]?.fluid && bb > 0 && B_OPAQUE[bb] && bb !== B.BEDROCK)
        return { x, y, z, below: bb };
    }
    return null;
  }

  // the cap grows a little with each LAN player so friends far apart all meet monsters
  hostileCap() { return HOSTILE_CAP + 12 * (this.game.allPlayers().length - 1); }

  spawnHostiles() {
    const g = this.game, players = g.allPlayers();
    if (this.count(true) >= this.hostileCap()) return;
    for (let a = 0; a < 3; a++) {
      const p = players[Math.floor(Math.random() * players.length)].pos;
      const s = this.findSpawnSpot(24, 60, false, p);
      if (!s) continue;
      if (inNether(s.x)) { this.spawnNether(s, players); if (this.count(true) >= this.hostileCap()) return; continue; }
      if (inEnd(s.x)) { this.spawnEnd(s, players); if (this.count(true) >= this.hostileCap()) return; continue; }
      const l = g.world.getLight(s.x, s.y, s.z);
      const sky = Math.round((l >> 4) - (1 - this.dayFactor) * 11);
      if ((l & 15) !== 0 || sky > 7) continue;
      if (players.some(pl => Math.hypot(s.x + 0.5 - pl.pos.x, s.y - pl.pos.y, s.z + 0.5 - pl.pos.z) < 24)) continue;
      // (an X더맨 now and then, alone or a few together, like the original)
      const r = Math.random() * 4.2;
      let type = r < 1 ? 'zombie' : r < 2 ? 'skeleton' : r < 3 ? 'spider' : r < 4 ? 'creeper' : 'enderman';
      // on desert sand most zombies are mummies
      if (type === 'zombie' && s.below === B.SAND && g.world.isDry(s.x, s.z) && Math.random() < 0.8) type = 'mummy';
      if (type === 'spider' && !(PF.clear(g.world, s.x + 1, s.y, s.z, 1) || PF.clear(g.world, s.x - 1, s.y, s.z, 1))) continue;
      const n = type === 'enderman' ? rnd(1, 2) : rnd(1, 3);
      let spawned = 0;
      for (let i = 0; i < n * 3 && spawned < n; i++) {
        const x = s.x + (i ? rnd(-2, 2) : 0), z = s.z + (i ? rnd(-2, 2) : 0);
        for (let dy = 1; dy >= -1; dy--) {
          const y = s.y + dy;
          if (!PF.standable(g.world, x, y, z, Math.ceil(MOB_DEFS[type].h))) continue;
          const bb = g.world.getBlock(x, y - 1, z);
          if (!(bb > 0 && B_OPAQUE[bb])) continue;
          const ll = g.world.getLight(x, y, z);
          if ((ll & 15) !== 0) continue;
          if (!this.addClear(type, x + 0.5, y, z + 0.5)) continue;
          spawned++;
          break;
        }
      }
      if (this.count(true) >= this.hostileCap()) return;
    }
  }

  // the Nether's monsters: by biome (the warped forest is the quiet one), and the fortress's own inside fortresses;
  // anywhere not lit brighter than 11 by blocks
  spawnNether(s, players) {
    const g = this.game, w = g.world, nether = w.nether;
    if ((w.getLight(s.x, s.y, s.z) & 15) > 11) return;
    if (players.some(pl => Math.hypot(s.x + 0.5 - pl.pos.x, s.y - pl.pos.y, s.z + 0.5 - pl.pos.z) < 24)) return;
    let type, n;
    const r = Math.random();
    if (nether.fortressAt(s.x, s.y, s.z) && r < 0.85) {
      const k = Math.random() * 23;
      type = k < 10 ? 'blaze' : k < 18 ? 'wither_skeleton' : k < 20 ? 'skeleton' : 'magma_cube';
      n = rnd(1, 2);
    } else {
      const bi = nether.biome(s.x, s.z);
      // (X더맨 live in the warped forest, and a few in the soul sand valleys and the wastes)
      if (bi === NB_WASTES) type = r < 0.53 ? 'zombified_piglin' : r < 0.78 ? 'ghast' : r < 0.96 ? 'magma_cube' : 'enderman';
      else if (bi === NB_SOUL) type = r < 0.4 ? 'skeleton' : r < 0.85 ? 'ghast' : 'enderman';
      else if (bi === NB_CRIMSON) type = r < 0.65 ? 'piglin' : 'zombified_piglin';
      else if (r < 0.08) type = 'zombified_piglin';
      else if (r < 0.6) type = 'enderman';
      else return;
      n = type === 'ghast' ? 1 : type === 'magma_cube' || type === 'skeleton' || type === 'enderman' ? rnd(1, 2) : rnd(2, 4);
    }
    if (type === 'ghast') {
      // a ghast needs a 5 x 5 x 5 room of air to float in
      for (let dy = 1; dy <= 5; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (w.getBlock(s.x + dx, s.y + dy, s.z + dz) !== B.AIR) return;
      this.add('ghast', s.x + 0.5, s.y + 1, s.z + 0.5);
      return;
    }
    const H = Math.ceil(MOB_DEFS[type].h * (type === 'magma_cube' ? 4 : 1));
    let made = 0;
    for (let i = 0; i < n * 3 && made < n; i++) {
      const x = s.x + (i ? rnd(-2, 2) : 0), z = s.z + (i ? rnd(-2, 2) : 0);
      for (let dy = 1; dy >= -1; dy--) {
        const y = s.y + dy, bb = w.getBlock(x, y - 1, z);
        if (!(bb > 0 && B_OPAQUE[bb]) || !PF.standable(w, x, y, z, type === 'magma_cube' ? 1 : H)) continue;
        if ((w.getLight(x, y, z) & 15) > 11) continue;
        if (!this.addClear(type, x + 0.5, y, z + 0.5)) continue;
        made++;
        break;
      }
    }
  }

  // the End: X더맨 on the end stone, in any light
  spawnEnd(s, players) {
    const g = this.game, w = g.world;
    if (s.below !== B.END_STONE) return;
    if (players.some(pl => Math.hypot(s.x + 0.5 - pl.pos.x, s.y - pl.pos.y, s.z + 0.5 - pl.pos.z) < 24)) return;
    const n = rnd(1, 4);
    let made = 0;
    for (let i = 0; i < n * 3 && made < n; i++) {
      const x = s.x + (i ? rnd(-3, 3) : 0), z = s.z + (i ? rnd(-3, 3) : 0);
      for (let dy = 1; dy >= -1; dy--) {
        const y = s.y + dy;
        if (w.getBlock(x, y - 1, z) !== B.END_STONE || !PF.standable(w, x, y, z, 3)) continue;
        if (this.addClear('enderman', x + 0.5, y, z + 0.5)) made++;
        break;
      }
    }
  }

  // an end crystal set down by a player on obsidian or bedrock (four on the exit portal bring the dragon back)
  placeCrystal(x, y, z) {
    if (this.remote) { this.game.net.send({ t: 'crystal', x, y, z }); return null; }
    const m = this.add('end_crystal', x, y, z);
    this.game.endFight.checkRitual();
    return m;
  }

  spawnPassive() {
    const g = this.game, players = g.allPlayers();
    const p = players[Math.floor(Math.random() * players.length)].pos;
    if (inNether(p.x) || inEnd(p.x)) return;
    let near = 0;
    for (const m of this.mobs) if ((m.def.animal || m.def.wolf) && m.pos.distanceTo(p) < 96) near++;
    if (near >= PASSIVE_CAP) return;
    for (let a = 0; a < 10; a++) {
      const s = this.findSpawnSpot(32, 72, true, p);
      if (!s || s.below !== B.GRASS) continue;
      if ((g.world.getLight(s.x, s.y, s.z) >> 4) < 9) continue;
      const forest = g.world.columnInfo(s.x, s.z).forest > 0.12;
      const type = forest && Math.random() < 0.2 ? 'wolf' : pickAnimal();
      const n = rnd(2, 4);
      for (let i = 0; i < n; i++) {
        const x = s.x + (i ? rnd(-2, 2) : 0), z = s.z + (i ? rnd(-2, 2) : 0);
        for (let dy = 1; dy >= -1; dy--) {
          const y = s.y + dy;
          if (PF.standable(g.world, x, y, z, 2) && g.world.getBlock(x, y - 1, z) === B.GRASS && this.addClear(type, x + 0.5, y, z + 0.5)) break;
        }
      }
      return;
    }
  }

  removeHostiles() {
    for (let i = this.mobs.length - 1; i >= 0; i--) if (this.mobs[i].def.hostile && !this.mobs[i].def.boss) { this.mobs[i].dispose(); this.mobs.splice(i, 1); }
  }

  // ---------- combat helpers ----------
  raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    let best = null, bt = maxDist;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      if (m.hitBoxes && m.def.boss) {
        for (const b of m.hitBoxes()) {
          const t = rayAABB(ox, oy, oz, dx, dy, dz, b[0], b[1], b[2], b[3], b[4], b[5], bt);
          if (t >= 0 && t <= bt) { bt = t; best = m; }
        }
        continue;
      }
      const hw = m.bw / 2 + 0.05;
      const t = rayAABB(ox, oy, oz, dx, dy, dz, m.pos.x - hw, m.pos.y, m.pos.z - hw, m.pos.x + hw, m.pos.y + m.bh + 0.05, m.pos.z + hw, bt);
      if (t >= 0 && t <= bt) { bt = t; best = m; }
    }
    return best ? { mob: best, dist: bt } : null;
  }

  intersectsBlock(x, y, z) {
    for (const m of this.mobs) {
      if (!m.alive || m.def.boss) continue;
      const hw = m.bw / 2;
      if (x + 1 > m.pos.x - hw && x < m.pos.x + hw && z + 1 > m.pos.z - hw && z < m.pos.z + hw && y + 1 > m.pos.y && y < m.pos.y + m.bh) return true;
    }
    return false;
  }

  // ---------- main update ----------
  update(dt) {
    const g = this.game, w = g.world;
    this.dayFactor = clamp((g.sky.daylight - 0.18) / 0.82, 0, 1);
    if (this.remote) { this.updateRemote(dt); return; }
    const players = g.allPlayers();
    const diff = this.difficulty;
    if (diff === 0 && this.mobs.some(m => m.def.hostile && !m.def.boss)) this.removeHostiles();

    if (!w.template) {   // (nothing appears on its own on a made map)
      this.spawnT -= dt;
      if (this.spawnT <= 0) { this.spawnT = 0.3; if (diff > 0) this.spawnHostiles(); }
      this.passiveT -= dt;
      if (this.passiveT <= 0) { this.passiveT = 20; this.spawnPassive(); }
    }

    const L = this.mobs;
    for (let i = L.length - 1; i >= 0; i--) {
      const m = L[i];
      let d = Infinity;   // distance to the nearest player
      for (const pl of players) {
        const dx = m.pos.x - pl.pos.x, dz = m.pos.z - pl.pos.z, dy = m.pos.y - pl.pos.y;
        d = Math.min(d, Math.sqrt(dx * dx + dy * dy + dz * dz));
      }
      // (an X더맨 holding a block stays, like the original)
      if (m.def.hostile && !m.def.boss && !m.carried && (d > DESPAWN_FAR || (d > DESPAWN_NEAR && !m.target && Math.random() < dt / 40))) {
        m.dispose(); L.splice(i, 1); continue;
      }
      const c = w.getChunk(Math.floor(m.pos.x) >> 4, Math.floor(m.pos.z) >> 4);
      // (the dragon flies on over unloaded land, as long as someone is within 300 blocks)
      if (m.def.boss ? d > 300 : (!c || !c.light || d > SIM_DIST)) continue;   // frozen
      if (!m.update(dt)) { m.dispose(); L.splice(i, 1); continue; }
      m.syncModel(dt);
    }
    this.separate(dt);

    for (let i = this.arrows.length - 1; i >= 0; i--) {
      if (!this.arrows[i].update(dt)) { this.arrows[i].dispose(); this.arrows.splice(i, 1); }
    }
    this.closeDoors(dt);
  }

  // doors villagers opened swing shut once nobody is standing in them
  closeDoors(dt) {
    const w = this.game.world, D = this.openedDoors;
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i];
      d.t += dt;
      if (d.t < 1.2) continue;
      const busy = this.intersectsBlock(d.x, d.y, d.z) || this.intersectsBlock(d.x, d.y + 1, d.z) ||
        this.game.allPlayers().some(p => p.intersectsBlock(d.x, d.y, d.z) || p.intersectsBlock(d.x, d.y + 1, d.z));
      if (busy && d.t < 20) continue;
      const b = w.getBlock(d.x, d.y, d.z);
      if (b > 0 && B_DOOR[b] && BLOCKS[b].door.open && w.setDoor(d.x, d.y, d.z, false)) Sound.door(false, d.x + 0.5, d.y + 1, d.z + 0.5);
      D.splice(i, 1);
    }
  }

  // keep mobs (and the player) from overlapping
  separate(dt) {
    const L = this.mobs, pl = this.game.player, f = Math.min(1, dt * 6);
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (!a.alive || a.def.noPush) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.alive || b.def.noPush) continue;
        const r = (a.bw + b.bw) / 2;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        if (Math.abs(dx) >= r || Math.abs(dz) >= r) continue;
        if (b.pos.y > a.pos.y + a.bh || a.pos.y > b.pos.y + b.bh) continue;
        const d = Math.hypot(dx, dz) || 0.01, push = (r - d) * f * 0.5;
        const nx = dx / d, nz = dz / d;
        a.moveBox(-nx * push, 0, -nz * push);
        b.moveBox(nx * push, 0, nz * push);
      }
      // player (spectators pass through everything; a rider sits tight)
      if (this.game.state === 'dead' || this.game.mode === 'spectator' || this.game.riding) continue;
      const r = (a.bw + P_W) / 2;
      const dx = pl.pos.x - a.pos.x, dz = pl.pos.z - a.pos.z;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r) continue;
      if (pl.pos.y > a.pos.y + a.bh || a.pos.y > pl.pos.y + P_H) continue;
      const d = Math.hypot(dx, dz) || 0.01, push = (r - d) * f * 0.5;
      a.moveBox(-dx / d * push, 0, -dz / d * push);
      if (!pl.flying) pl.move(dx / d * push * 0.6, 0, dz / d * push * 0.6);
    }
  }

  serialize() {
    const stored = {};
    for (const [k, arr] of this.stored) stored[k] = arr.slice();
    for (const m of this.mobs) {
      if (m.def.hostile || !m.alive) continue;
      const k = ckey(Math.floor(m.pos.x) >> 4, Math.floor(m.pos.z) >> 4);
      (stored[k] || (stored[k] = [])).push(m.toJSON());
    }
    const keys = set => [...set].map(k => k.toString(36)).join(',');
    return { stored, spawned: keys(this.spawned), vspawned: keys(this.vspawned) };
  }

  deserialize(o) {
    if (!o) return;
    if (o.stored) for (const k in o.stored) this.stored.set(+k, o.stored[k]);
    if (o.spawned) for (const s of o.spawned.split(',')) if (s) this.spawned.add(parseInt(s, 36));
    if (o.vspawned) for (const s of o.vspawned.split(',')) if (s) this.vspawned.add(parseInt(s, 36));
  }

  // ---------- LAN client: mirror the host's mobs ----------
  // row: [nid, typeIndex, x, y, z, bodyYaw, lookYaw, lookPitch, vx, vz, flags, color, deathT]
  applySnapshot(rows) {
    const seen = new Set();
    for (const r of rows) {
      const [nid, ti, x, y, z, by, ly, lp, vx, vz, fl, col, dT] = r;
      const type = MOB_TYPES[ti];
      if (!type) continue;
      seen.add(nid);
      let m = this.byNid.get(nid);
      if (!m) {
        m = this.add(type, x, y, z, { yaw: by, color: col, sheared: fl & 16 });
        m.nid = nid; m.netPos = new THREE.Vector3(x, y, z); m.netYaw = by; m.localInvuln = 0; m.swingFlag = false;
        this.byNid.set(nid, m);
      }
      m.netPos.set(x, y, z); m.netYaw = by;
      m.lookYaw = ly; m.lookPitch = lp; m.vel.x = vx; m.vel.z = vz;
      m.onGround = !!(fl & 1);
      if (fl & 2) m.hurtT = Math.max(m.hurtT, 0.15);
      m.fire = fl & 4 ? 1 : 0;
      m.aiming = !!(fl & 8);
      const sh = !!(fl & 16);
      if (sh !== m.sheared) { m.sheared = sh; m.updateWool(); }
      if ((fl & 32) && !m.swingFlag) m.swingT = m.def.zombieLike ? 0.35 : m.type === 'iron_golem' ? 0.5 : 0.25;
      m.swingFlag = !!(fl & 32);
      m.inWater = !!(fl & 64);
      m.fuseOn = !!(fl & 128);
      const tamed = fl & 256 ? '?' : null;
      if (!!tamed !== !!m.owner) { m.owner = tamed; m.updateCollar(); }
      m.sitting = !!(fl & 512);
      m.angryT = fl & 1024 ? 1 : 0;
      if (!!(fl & 2048) !== m.baby) m.setBaby(!!(fl & 2048));
      m.loveT = fl & 4096 ? 1 : 0;
      // (the colour slot carries the dragon's health and the block an X더맨 holds)
      if (m.def.boss && dT < 0) m.health = col;
      else if (m.def.enderman && (m.carried || 0) !== col) m.setCarried(col);
      if (dT >= 0 && m.deathT < 0) { m.deathT = dT; m.health = 0; }
    }
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (seen.has(m.nid)) continue;
      if (m.deathT >= 0) this.poofFx(m);
      this.byNid.delete(m.nid);
      m.dispose(); this.mobs.splice(i, 1);
    }
  }

  poofFx(m) {
    const p = m.pos, g = this.game;
    for (let i = 0; i < 14; i++) {
      const c = 0.7 + Math.random() * 0.3;
      g.particles.emit(p.x + (Math.random() - 0.5) * m.bw, p.y + Math.random() * m.bh, p.z + (Math.random() - 0.5) * m.bw,
        c, c, c, (Math.random() - 0.5) * 1.5, Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 0.5, -1.5);
    }
  }

  updateRemote(dt) {
    const g = this.game, f = Math.min(1, dt * 12), pl = g.player;
    for (const m of this.mobs) {
      m.pos.lerp(m.netPos, f);
      if (m.pos.distanceToSquared(m.netPos) > 64) m.pos.copy(m.netPos);
      m.bodyYaw += angleDiff(m.bodyYaw, m.netYaw) * f;
      if (m.hurtT > 0) m.hurtT -= dt;
      if (m.swingT > 0) m.swingT -= dt;
      if (m.localInvuln > 0) m.localInvuln -= dt;
      if (m.deathT >= 0) m.deathT += dt;
      if (m.def.boss) { m.vel.y = 0; if (m.deathT < 0) m.lookYaw = m.bodyYaw; }
      m.fuse = m.fuseOn ? Math.min(1.5, m.fuse + dt) : Math.max(0, m.fuse - dt);
      if (m.loveT > 0 && Math.random() < dt * 3) g.particles.emit(m.pos.x + (Math.random() - 0.5) * 0.6, m.pos.y + m.bh + 0.2, m.pos.z + (Math.random() - 0.5) * 0.6, 1, 0.25, 0.35, 0, 0.8, 0, 0.8, -0.3, 0.16);
      if (m.fire > 0 && Math.random() < dt * 14) {
        const p = m.pos, hw = m.bw / 2;
        g.particles.emit(p.x + (Math.random() - 0.5) * hw * 2, p.y + Math.random() * m.bh, p.z + (Math.random() - 0.5) * hw * 2,
          1, 0.45 + Math.random() * 0.4, 0.1, 0, 0.8 + Math.random(), 0, 0.4 + Math.random() * 0.3, -2);
      }
      m.syncModel(dt);
      // mobs still push this player around
      if (!m.alive || m.def.noPush || g.state === 'dead' || pl.flying || g.riding) continue;
      const r = (m.bw + P_W) / 2, dx = pl.pos.x - m.pos.x, dz = pl.pos.z - m.pos.z;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r || pl.pos.y > m.pos.y + m.bh || m.pos.y > pl.pos.y + P_H) continue;
      const d = Math.hypot(dx, dz) || 0.01, push = (r - d) * Math.min(1, dt * 6) * 0.3;
      pl.move(dx / d * push, 0, dz / d * push);
    }
  }

  dispose() {
    for (const m of this.mobs) m.dispose();
    for (const a of this.arrows) a.dispose();
    this.mobs = []; this.arrows = [];
    this.byNid.clear();
  }
}

const MOB_TYPES = Object.keys(MOB_DEFS);
