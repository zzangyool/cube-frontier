'use strict';
// ===== Mobs: passive animals (pig, cow, sheep) + night monsters (zombie, skeleton, spider) =====
// Blocky box models with procedurally painted skins, simple A* pathfinding, light-based spawning,
// daylight burning for the undead, melee/ranged combat, knockback, drops and persistence.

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
  passable(w, x, y, z) { const b = w.getBlock(x, y, z); return b >= 0 && (!B_SOLID[b] || (this.doors && B_DOOR[b] === 1)) && b !== B.LAVA; },
  clear(w, x, y, z, H) { for (let i = 0; i < H; i++) if (!this.passable(w, x, y + i, z)) return false; return true; },
  standable(w, x, y, z, H) {
    if (!this.clear(w, x, y, z, H)) return false;
    const below = w.getBlock(x, y - 1, z);
    return (below > 0 && B_SOLID[below] === 1) || below === B.WATER || w.getBlock(x, y, z) === B.WATER;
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
        (w.getBlock(nx, ny, nz) === B.WATER ? 2 : 0);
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
const BONE_C = [204, 204, 198], BONE_D = [150, 150, 144];
const SP = [52, 44, 38], SP_L = [86, 72, 60];
const V_SKIN = [186, 134, 104], V_SKIN_D = [160, 112, 86], V_BROW = [66, 46, 34];
const ROBE = [226, 226, 226];   // painted light grey, tinted per profession
const IRON = [216, 208, 196], IRON_D = [176, 166, 154], VINE = [72, 122, 44];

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
    name: '좀비', hostile: true, undead: true, w: 0.6, h: 1.95, eye: 1.74, hp: 20, armor: 2, speed: 1.0, chase: 2.6, follow: 35,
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
};

let GLOW_MAT = null, SHADOW_TEX = null, ARROW_GEO = null;

function buildMobAssets() {
  if (MobAtlas.tex) return;
  MobAtlas.init();
  for (const type in MOB_DEFS) {
    const rng = mulberry32(hashString(type));
    for (const p of MOB_DEFS[type].parts) p.geo = mobBoxGeometry(p.s, p.paint, rng);
  }
  MobAtlas.finish();
  GLOW_MAT = new THREE.MeshBasicMaterial({ color: 0xff3030 });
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
    this.health = o.hp !== undefined ? o.hp : this.def.hp;
    this.H = Math.ceil(this.def.h);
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
    this.color = o.color !== undefined ? o.color : (type === 'sheep' ? pickSheepColor() : type === 'villager' ? rnd(0, 4) : 0);
    this.home = o.home || null;   // villager: block inside its house
    this.vc = o.vc || null;       // villager / golem: the village well [x, z]
    this.brightness = 1;
    this.removed = false;
    this.buildModel();
  }

  buildModel() {
    const def = this.def;
    this.mat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    if (this.type === 'sheep') this.woolMat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    if (this.type === 'villager') this.robeMat = new THREE.MeshBasicMaterial({ map: MobAtlas.tex, vertexColors: true, alphaTest: 0.5 });
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.parts = {}; this.animParts = []; this.woolMeshes = [];
    for (const ps of def.parts) {
      const pivot = new THREE.Group();
      const parent = ps.parent ? this.parts[ps.parent] : null;
      const pp = parent ? parent.userData.p : [0, 0, 0];
      pivot.position.set((ps.p[0] - pp[0]) / 16, (ps.p[1] - pp[1]) / 16, (ps.p[2] - pp[2]) / 16);
      pivot.userData.p = ps.p;
      if (ps.r) pivot.rotation.set(ps.r[0], ps.r[1], ps.r[2]);
      pivot.userData.base = pivot.rotation.clone();
      pivot.userData.spec = ps;
      const mat = ps.mat === 'wool' ? this.woolMat : ps.mat === 'robe' ? this.robeMat : ps.mat === 'glow' ? GLOW_MAT : this.mat;
      const mesh = new THREE.Mesh(ps.geo, mat);
      if (ps.o) mesh.position.set(ps.o[0] / 16, ps.o[1] / 16, ps.o[2] / 16);
      pivot.add(mesh);
      (parent || this.body).add(pivot);
      this.parts[ps.n] = pivot;
      if (ps.anim) this.animParts.push(pivot);
      if (ps.mat === 'wool') this.woolMeshes.push(mesh);
    }
    if (this.type === 'skeleton') {
      // bow in the right hand
      this.bowMat = new THREE.MeshBasicMaterial({ map: iconTexture(I.BOW), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      const inner = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), this.bowMat);
      inner.rotation.z = Math.PI / 4;
      const holder = new THREE.Group();
      holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
      holder.position.set(0, -10 / 16, 0.05);
      holder.add(inner);
      this.parts.armR.add(holder);
      this.bowMesh = inner;
    }
    this.updateWool();
    // blob shadow
    this.shadowMat = new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const s = Math.max(0.7, def.w * 1.25);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(s, s), this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.game.scene.add(this.root);
    this.game.scene.add(this.shadow);
    this.syncModel();
  }

  updateWool() {
    if (this.type !== 'sheep') return;
    for (const m of this.woolMeshes) m.visible = !this.sheared;
  }

  dispose() {
    const sc = this.game.scene;
    sc.remove(this.root); sc.remove(this.shadow);
    this.removed = true;
    this.mat.dispose();
    if (this.woolMat) this.woolMat.dispose();
    if (this.robeMat) this.robeMat.dispose();
    if (this.bowMat) { this.bowMat.dispose(); this.bowMesh.geometry.dispose(); }
    this.shadowMat.dispose(); this.shadow.geometry.dispose();
  }

  get alive() { return this.deathT < 0; }
  get eyeY() { return this.pos.y + this.def.eye; }
  // a mob can be the target of another (zombies hunt villagers, the golem hunts monsters)
  get targetable() { return this.alive && !this.removed; }
  damage(n, cause, src, kb, opt) { return this.hurt(n, src, kb, false, opt && opt.by); }

  toJSON() {
    const r = v => Math.round(v * 100) / 100;
    const o = { t: this.type, x: r(this.pos.x), y: r(this.pos.y), z: r(this.pos.z), yaw: r(this.bodyYaw), hp: this.health };
    if (this.type === 'sheep') { o.color = this.color; if (this.sheared) o.sheared = 1; }
    if (this.type === 'villager') o.color = this.color;
    if (this.home) o.home = this.home;
    if (this.vc) o.vc = this.vc;
    return o;
  }

  // ---------- physics ----------
  moveAxis(axis, d) {
    if (d === 0) return false;
    const w = this.game.world, p = this.pos, hw = this.def.w / 2, H = this.def.h, doors = !!this.def.opensDoors;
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
    const mb = w.getBlock(fx, Math.floor(p.y + Math.min(this.def.h * 0.5, 0.7)), fz);
    this.inWater = fb === B.WATER || mb === B.WATER;
    this.submerged = mb === B.WATER;
    this.inLava = fb === B.LAVA || mb === B.LAVA;
  }

  physics(dt) {
    const def = this.def, v = this.vel;
    let wx = 0, wz = 0;
    if (this.moving && this.alive) { wx = this.moveDir.x * this.moveSpeed; wz = this.moveDir.z * this.moveSpeed; }
    const k = this.onGround ? 10 : (this.inWater || this.inLava ? 4 : 1.1);
    const a = Math.min(1, k * dt);
    v.x += (wx - v.x) * a; v.z += (wz - v.z) * a;
    if (this.inWater || this.inLava) {
      v.y -= 10 * dt;
      if (this.submerged || (this.inLava && this.alive)) v.y += 22 * dt;
      v.y = clamp(v.y, -3, 2.5);
      if (this.wantJump && this.collidedH) v.y = 5.5;
    } else {
      v.y -= GRAVITY * dt;
      if (v.y < -60) v.y = -60;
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
  // byPlayer: true (this game's player) or a LAN friend; byMob: the mob that hit it
  hurt(dmg, src, kb, byPlayer, byMob) {
    if (!this.alive || dmg <= 0) return false;
    if (this.mgr.remote) return this.game.net.hitMob(this, dmg, src, kb);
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
    if (byPlayer) {
      this.provoked = true;
      const attacker = byPlayer === true ? this.game.player : byPlayer;   // the local player or a LAN friend
      if ((this.def.hostile || this.def.golem) && attacker.targetable) this.target = attacker;
      if (timid) { this.panicT = 5; this.panicTurn = 0; this.panicFrom = src ? { x: src.x, z: src.z } : null; this.eatT = 0; this.path = null; }
      // hurting a villager makes the village's iron golem angry
      if (this.def.villager && attacker.targetable) this.mgr.alertGolems(this.pos, attacker);
    } else if (byMob && byMob !== this && byMob.alive) {
      if ((this.def.hostile || this.def.golem) && !(this.def.golem && byMob.def.golem)) this.target = byMob;
      if (timid) { this.panicT = 4; this.panicTurn = 0; this.panicFrom = { x: byMob.pos.x, z: byMob.pos.z }; this.path = null; }
    } else if (timid && (this.fire > 0 || this.inLava)) { this.panicT = Math.max(this.panicT, 3); }
    this.killedByPlayer = !!byPlayer;
    if (this.health <= 0) this.die(byPlayer);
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
    for (let i = 0; i < 14; i++) {
      const c = 0.7 + Math.random() * 0.3;
      g.particles.emit(p.x + (Math.random() - 0.5) * this.def.w, p.y + Math.random() * this.def.h, p.z + (Math.random() - 0.5) * this.def.w,
        c, c, c, (Math.random() - 0.5) * 1.5, Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 0.5, -1.5, 0.16);
    }
    for (const [id, n] of this.def.drops(this, this.killedByPlayer)) g.spawnItem({ id, count: n }, p.x, p.y + 0.4, p.z);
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
    const reach = this.def.w > 1 ? 0.6 : 0.35;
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
        if (PF.standable(w, tx, ty, tz, this.H) && w.getBlock(tx, ty, tz) !== B.WATER) {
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
    const x = Math.floor(this.pos.x + dx * (this.def.w / 2 + 0.6)), z = Math.floor(this.pos.z + dz * (this.def.w / 2 + 0.6));
    let y = Math.floor(this.pos.y + 0.01);
    for (let i = 0; i < 4; i++) {
      const b = w.getBlock(x, y - 1, z);
      if (b === B.LAVA) return true;
      if (b < 0) return true;
      if (B_SOLID[b] || b === B.WATER) return false;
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
    if (this.type === 'sheep' && this.onGround && !this.path && Math.random() < dt * (this.sheared ? 1 / 12 : 1 / 50)) {
      const bx = Math.floor(this.pos.x), by = Math.floor(this.pos.y + 0.01), bz = Math.floor(this.pos.z);
      const here = w.getBlock(bx, by, bz), below = w.getBlock(bx, by - 1, bz);
      if (here === B.TALL_GRASS || below === B.GRASS) { this.eatT = 2; this.moving = false; return; }
    }
    this.wander(dt, def.speed);
    this.idleLookAround(dt);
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
      const z = mgr.nearest(this.pos, m => m.type === 'zombie' && m.alive, 8);
      if (z) { this.panicT = Math.max(this.panicT, 1.5); this.panicFrom = { x: z.pos.x, z: z.pos.z }; }
    }
    if (this.panicT > 0) { this.panicStep(dt); return; }
    const h = this.home;
    if (h && (mgr.dayFactor < 0.35 || g.weather.rain > 0.5)) {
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
    if (tg && (!tg.targetable || tg.pos.distanceTo(this.pos) > 28)) tg = this.target = null;
    this.scanT = (this.scanT || 0) - dt;
    if (!tg && this.scanT <= 0) {
      this.scanT = 0.6;
      tg = this.target = mgr.nearest(this.pos, m => m.def.hostile && m.alive, 16);
    }
    if (!tg) { this.wander(dt, def.speed); this.idleLookAround(dt); return; }
    const dx = tg.pos.x - this.pos.x, dy = tg.pos.y - this.pos.y, dz = tg.pos.z - this.pos.z, hd = Math.hypot(dx, dz);
    this.lookAt(tg.pos.x, tg.eyeY, tg.pos.z);
    const reach = def.w / 2 + (tg.def ? tg.def.w : P_W) / 2 + 1.1;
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
      const dmg = (7 + Math.random() * 14) * (tg.def ? 1 : [0.6, 0.6, 1, 1.5][mgr.difficulty]);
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
    // chase the current target while it stays attackable, otherwise the nearest attackable player (LAN friends included)
    if (this.target && !this.target.targetable) this.target = null;
    let pl = this.target || g.nearestPlayer(this.pos, true);
    // zombies also go after villagers
    if (this.type === 'zombie' && !this.target) {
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
    if (!valid || d > def.follow || neutral) this.target = null;
    else if (!this.target && this.canSee) this.target = pl;
    this.aiming = false;
    if (!this.target) {
      this.drawT = 0;
      this.wander(dt, def.speed);
      this.idleLookAround(dt);
      return;
    }
    this.lookAt(pl.pos.x, pl.eyeY, pl.pos.z);
    if (this.type === 'skeleton') { this.skeletonAI(dt, dx, dy, dz, hd, d); return; }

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
      pl.damage(dmg, def.cause, this.pos, 5.5, { by: this });
    }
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
    const g = this.game, mgr = this.mgr;
    if (this.inLava) {
      this.fire = 15;
      this.lavaT -= dt;
      if (this.lavaT <= 0) { this.lavaT = 0.5; this.hurt(4, null, 0, false); }
    }
    if (this.inWater) this.fire = 0;
    const wet = g.weather.rain > 0.3;
    if (this.def.undead || (wet && this.fire > 0)) {
      this.sunT -= dt;
      if (this.sunT <= 0) {
        this.sunT = 1;
        const l = g.world.getLight(Math.floor(this.pos.x), Math.floor(this.eyeY), Math.floor(this.pos.z));
        const sky = (l >> 4) >= 15;
        // the undead burn in sunlight, but not in the rain, which puts fires out
        if (sky && wet) this.fire = 0;
        else if (this.def.undead && sky && mgr.dayFactor > 0.6 && !this.inWater) this.fire = Math.max(this.fire, 8);
      }
    }
    if (this.fire > 0) {
      this.fire -= dt;
      this.fireT -= dt;
      if (this.fireT <= 0) { this.fireT = 1; this.hurt(1, null, 0, false); }
      if (Math.random() < dt * 14) {
        const p = this.pos, hw = this.def.w / 2;
        g.particles.emit(p.x + (Math.random() - 0.5) * hw * 2, p.y + Math.random() * this.def.h, p.z + (Math.random() - 0.5) * hw * 2,
          1, 0.45 + Math.random() * 0.4, 0.1, 0, 0.8 + Math.random(), 0, 0.4 + Math.random() * 0.3, -2, 0.13);
      }
    }
  }

  update(dt) {
    if (this.hurtT > 0) this.hurtT -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.swingT > 0) this.swingT -= dt;
    this.attackCD -= dt; this.leapCD -= dt;
    this.updateEnv();
    if (!this.alive) {
      this.deathT += dt;
      this.moving = false; this.wantJump = false;
      this.physics(dt);
      if (this.deathT >= 1) { this.poof(); return false; }
      return true;
    }
    this.wantJump = false;
    this.moving = false;
    this.hazards(dt);
    if (!this.alive) return true;
    const def = this.def;
    if (def.hostile) this.thinkHostile(dt);
    else if (def.golem) this.thinkGolem(dt);
    else if (def.villager) this.thinkVillager(dt);
    else this.thinkPassive(dt);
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
          if (this.type === 'zombie') {
            const atk = this.swingT > 0 ? Math.sin((this.swingT / 0.35) * Math.PI) * 0.6 : 0;
            pv.rotation.x = -1.45 + Math.sin(t * 2 + side) * 0.06 + atk;
            pv.rotation.z = side * -0.05;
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
      }
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.bodyYaw;
    if (!this.alive) {
      const k = Math.min(1, this.deathT / 0.5);
      this.body.rotation.z = k * Math.PI / 2;
      this.body.position.y = k * def.w * 0.25;
    }
    // lighting / hurt tint
    let br = lightBrightness(w, this.pos.x, this.pos.y + def.h * 0.6, this.pos.z, this.game.sky.daylight);
    if (this.fire > 0) br = 1;
    this.brightness = br;
    const red = this.hurtT > 0 || !this.alive;
    const gR = br, gG = red ? br * 0.4 : br, gB = red ? br * 0.4 : br;
    this.mat.color.setRGB(gR, gG, gB);
    if (this.woolMat) {
      const c = WOOL_COLORS[this.color].rgb;
      this.woolMat.color.setRGB(c[0] / 240 * gR, c[1] / 240 * gG, c[2] / 240 * gB);
    }
    if (this.robeMat) {
      const c = (VILLAGER_JOBS[this.color] || VILLAGER_JOBS[0]).rgb;
      this.robeMat.color.setRGB(c[0] / 226 * gR, c[1] / 226 * gG, c[2] / 226 * gB);
    }
    if (this.bowMat) this.bowMat.color.setRGB(gR, gG, gB);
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

// ======================================================================
class Arrow {
  constructor(mgr, x, y, z, vx, vy, vz, fromPlayer, base, crit, owner) {
    this.mgr = mgr; this.game = mgr.game; this.owner = owner || null;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3(vx, vy, vz);
    this.fromPlayer = fromPlayer; this.base = base; this.crit = crit;
    this.pickup = fromPlayer && (owner ? owner.mode : this.game.mode) === 'survival';
    this.stuck = false; this.life = 0;
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.mesh = new THREE.Mesh(ARROW_GEO, this.mat);
    this.game.scene.add(this.mesh);
    this.orient();
  }

  orient() {
    this.mesh.position.copy(this.pos);
    if (this.vel.lengthSq() > 1e-4) this.mesh.lookAt(this.pos.x + this.vel.x, this.pos.y + this.vel.y, this.pos.z + this.vel.z);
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
    for (let s = 0; s < steps; s++) {
      const inWater = w.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z)) === B.WATER;
      this.vel.y -= 20 * h;
      this.vel.multiplyScalar(Math.pow(inWater ? 0.6 : 0.99, h * 20));
      const nx = this.pos.x + this.vel.x * h, ny = this.pos.y + this.vel.y * h, nz = this.pos.z + this.vel.z * h;
      const speedTick = this.vel.length() / 20;
      let dmg = Math.ceil(speedTick * this.base);
      if (this.crit) dmg += rnd(0, Math.floor(dmg / 2) + 1);
      if (!this.fromPlayer) {
        for (const pl of g.allPlayers()) {
          if (!pl.targetable) continue;
          if (Math.abs(nx - pl.pos.x) < 0.38 && Math.abs(nz - pl.pos.z) < 0.38 && ny > pl.pos.y - 0.05 && ny < pl.pos.y + 1.85) {
            pl.damage(dmg, MOB_DEFS.skeleton.cause, { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, 3.5);
            Sound.arrowHit(nx, ny, nz);
            return false;
          }
        }
        // monsters' arrows also hit villagers and iron golems
        for (const m of this.mgr.mobs) {
          if (!m.alive || !(m.def.villager || m.def.golem)) continue;
          const hw = m.def.w / 2 + 0.1;
          if (Math.abs(nx - m.pos.x) < hw && Math.abs(nz - m.pos.z) < hw && ny > m.pos.y - 0.1 && ny < m.pos.y + m.def.h + 0.1) {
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
            if (pl === shooter || !pl.targetable) continue;
            if (Math.abs(nx - pl.pos.x) < 0.38 && Math.abs(nz - pl.pos.z) < 0.38 && ny > pl.pos.y - 0.05 && ny < pl.pos.y + 1.85) {
              pl.damage(dmg, `${name}의 화살에 맞았습니다`, { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, 3.5);
              Sound.arrowHit(nx, ny, nz);
              return false;
            }
          }
        }
        for (const m of this.mgr.mobs) {
          if (!m.alive) continue;
          const hw = m.def.w / 2 + 0.12;
          if (Math.abs(nx - m.pos.x) < hw && Math.abs(nz - m.pos.z) < hw && ny > m.pos.y - 0.1 && ny < m.pos.y + m.def.h + 0.1) {
            m.hurt(dmg, { x: this.pos.x - this.vel.x, z: this.pos.z - this.vel.z }, 4, this.owner || true);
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

  add(type, x, y, z, o) {
    const m = new Mob(this, type, x, y, z, o);
    this.mobs.push(m);
    return m;
  }

  spawnArrow(x, y, z, vx, vy, vz, fromPlayer, base, crit, owner) {
    if (this.remote) { this.game.net.send({ t: 'arrow', a: [x, y, z, vx, vy, vz, base, crit ? 1 : 0] }); return null; }
    const a = new Arrow(this, x, y, z, vx, vy, vz, fromPlayer, base, crit, owner);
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

  // a spawn egg (or a command) made a mob here
  spawnMob(type, x, y, z) {
    if (!MOB_DEFS[type]) return null;
    if (this.remote) { this.game.net.send({ t: 'egg', type, x, y, z }); return null; }
    const m = this.add(type, x, y, z, { yaw: Math.random() * Math.PI * 2 });
    if (MOB_DEFS[type].hostile) m.provoked = true;
    return m;
  }

  // ---------- chunk hooks ----------
  onChunkGenerated(c) {
    if (this.remote) return;
    const key = c.key;
    // villagers and the iron golem of a village built here
    if (!this.vspawned.has(key)) {
      this.vspawned.add(key);
      for (const s of this.game.world.villages.spawnsIn(c.cx, c.cz)) this.add(s.type, s.x, s.y, s.z, Object.assign({}, s.o));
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
    const r = Math.random() * 30;
    const type = r < 10 ? 'pig' : r < 18 ? 'cow' : 'sheep';
    const n = rnd(2, 4), lx0 = rnd(3, 12), lz0 = rnd(3, 12);
    for (let i = 0; i < n; i++) {
      const lx = clamp(lx0 + rnd(-3, 3), 0, 15), lz = clamp(lz0 + rnd(-3, 3), 0, 15);
      for (let y = Math.min(CH - 3, c.maxY + 1); y > SEA; y--) {
        const b = c.blocks[bidx(lx, y, lz)];
        if (b === B.AIR || !B_SOLID[b]) continue;
        const a1 = c.blocks[bidx(lx, y + 1, lz)], a2 = c.blocks[bidx(lx, y + 2, lz)];
        if (b === B.GRASS && !B_SOLID[a1] && !B_SOLID[a2] && a1 !== B.WATER) this.add(type, c.cx * CS + lx + 0.5, y + 1, c.cz * CS + lz + 0.5);
        break;
      }
    }
  }

  onChunkUnload(c) {
    if (this.remote) return;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if ((Math.floor(m.pos.x) >> 4) !== c.cx || (Math.floor(m.pos.z) >> 4) !== c.cz) continue;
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
      const l = g.world.getLight(s.x, s.y, s.z);
      const sky = Math.round((l >> 4) - (1 - this.dayFactor) * 11);
      if ((l & 15) !== 0 || sky > 7) continue;
      if (players.some(pl => Math.hypot(s.x + 0.5 - pl.pos.x, s.y - pl.pos.y, s.z + 0.5 - pl.pos.z) < 24)) continue;
      const r = Math.random() * 3;
      const type = r < 1 ? 'zombie' : r < 2 ? 'skeleton' : 'spider';
      if (type === 'spider' && !(PF.clear(g.world, s.x + 1, s.y, s.z, 1) || PF.clear(g.world, s.x - 1, s.y, s.z, 1))) continue;
      const n = rnd(1, 3);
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
          this.add(type, x + 0.5, y, z + 0.5);
          spawned++;
          break;
        }
      }
      if (this.count(true) >= this.hostileCap()) return;
    }
  }

  spawnPassive() {
    const g = this.game, players = g.allPlayers();
    const p = players[Math.floor(Math.random() * players.length)].pos;
    let near = 0;
    for (const m of this.mobs) if (m.def.animal && m.pos.distanceTo(p) < 96) near++;
    if (near >= PASSIVE_CAP) return;
    for (let a = 0; a < 10; a++) {
      const s = this.findSpawnSpot(32, 72, true, p);
      if (!s || s.below !== B.GRASS) continue;
      if ((g.world.getLight(s.x, s.y, s.z) >> 4) < 9) continue;
      const r = Math.random() * 30;
      const type = r < 10 ? 'pig' : r < 18 ? 'cow' : 'sheep';
      const n = rnd(2, 4);
      for (let i = 0; i < n; i++) {
        const x = s.x + (i ? rnd(-2, 2) : 0), z = s.z + (i ? rnd(-2, 2) : 0);
        for (let dy = 1; dy >= -1; dy--) {
          const y = s.y + dy;
          if (PF.standable(g.world, x, y, z, 2) && g.world.getBlock(x, y - 1, z) === B.GRASS) { this.add(type, x + 0.5, y, z + 0.5); break; }
        }
      }
      return;
    }
  }

  removeHostiles() {
    for (let i = this.mobs.length - 1; i >= 0; i--) if (this.mobs[i].def.hostile) { this.mobs[i].dispose(); this.mobs.splice(i, 1); }
  }

  // ---------- combat helpers ----------
  raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    let best = null, bt = maxDist;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const hw = m.def.w / 2 + 0.05;
      const t = rayAABB(ox, oy, oz, dx, dy, dz, m.pos.x - hw, m.pos.y, m.pos.z - hw, m.pos.x + hw, m.pos.y + m.def.h + 0.05, m.pos.z + hw, bt);
      if (t >= 0 && t <= bt) { bt = t; best = m; }
    }
    return best ? { mob: best, dist: bt } : null;
  }

  intersectsBlock(x, y, z) {
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const hw = m.def.w / 2;
      if (x + 1 > m.pos.x - hw && x < m.pos.x + hw && z + 1 > m.pos.z - hw && z < m.pos.z + hw && y + 1 > m.pos.y && y < m.pos.y + m.def.h) return true;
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
    if (diff === 0 && this.count(true)) this.removeHostiles();

    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 0.3; if (diff > 0) this.spawnHostiles(); }
    this.passiveT -= dt;
    if (this.passiveT <= 0) { this.passiveT = 20; this.spawnPassive(); }

    const L = this.mobs;
    for (let i = L.length - 1; i >= 0; i--) {
      const m = L[i];
      let d = Infinity;   // distance to the nearest player
      for (const pl of players) {
        const dx = m.pos.x - pl.pos.x, dz = m.pos.z - pl.pos.z, dy = m.pos.y - pl.pos.y;
        d = Math.min(d, Math.sqrt(dx * dx + dy * dy + dz * dz));
      }
      if (m.def.hostile && (d > DESPAWN_FAR || (d > DESPAWN_NEAR && !m.target && Math.random() < dt / 40))) {
        m.dispose(); L.splice(i, 1); continue;
      }
      const c = w.getChunk(Math.floor(m.pos.x) >> 4, Math.floor(m.pos.z) >> 4);
      if (!c || !c.light || d > SIM_DIST) continue;   // frozen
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
      if (!a.alive) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.alive) continue;
        const r = (a.def.w + b.def.w) / 2;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        if (Math.abs(dx) >= r || Math.abs(dz) >= r) continue;
        if (b.pos.y > a.pos.y + a.def.h || a.pos.y > b.pos.y + b.def.h) continue;
        const d = Math.hypot(dx, dz) || 0.01, push = (r - d) * f * 0.5;
        const nx = dx / d, nz = dz / d;
        a.moveBox(-nx * push, 0, -nz * push);
        b.moveBox(nx * push, 0, nz * push);
      }
      // player (spectators pass through everything)
      if (this.game.state === 'dead' || this.game.mode === 'spectator') continue;
      const r = (a.def.w + P_W) / 2;
      const dx = pl.pos.x - a.pos.x, dz = pl.pos.z - a.pos.z;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r) continue;
      if (pl.pos.y > a.pos.y + a.def.h || a.pos.y > pl.pos.y + P_H) continue;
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
      if ((fl & 32) && !m.swingFlag) m.swingT = m.type === 'zombie' ? 0.35 : m.type === 'iron_golem' ? 0.5 : 0.25;
      m.swingFlag = !!(fl & 32);
      m.inWater = !!(fl & 64);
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
      g.particles.emit(p.x + (Math.random() - 0.5) * m.def.w, p.y + Math.random() * m.def.h, p.z + (Math.random() - 0.5) * m.def.w,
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
      if (m.fire > 0 && Math.random() < dt * 14) {
        const p = m.pos, hw = m.def.w / 2;
        g.particles.emit(p.x + (Math.random() - 0.5) * hw * 2, p.y + Math.random() * m.def.h, p.z + (Math.random() - 0.5) * hw * 2,
          1, 0.45 + Math.random() * 0.4, 0.1, 0, 0.8 + Math.random(), 0, 0.4 + Math.random() * 0.3, -2);
      }
      m.syncModel(dt);
      // mobs still push this player around
      if (!m.alive || g.state === 'dead' || pl.flying) continue;
      const r = (m.def.w + P_W) / 2, dx = pl.pos.x - m.pos.x, dz = pl.pos.z - m.pos.z;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r || pl.pos.y > m.pos.y + m.def.h || m.pos.y > pl.pos.y + P_H) continue;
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
