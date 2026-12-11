'use strict';
// ===== Block & item registry, procedural pixel textures, icons =====

const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COBBLE: 4, SAND: 5, GRAVEL: 6, LOG: 7, PLANKS: 8, LEAVES: 9,
  GLASS: 10, BRICKS: 11, COAL_ORE: 12, IRON_ORE: 13, GOLD_ORE: 14, DIAMOND_ORE: 15, WATER: 16, LAVA: 17,
  BEDROCK: 18, SNOW: 19, CLAY: 20, CRAFTING_TABLE: 21, FURNACE: 22, TORCH: 23, TALL_GRASS: 24,
  FLOWER_RED: 25, FLOWER_YELLOW: 26, MUSHROOM_RED: 27, MUSHROOM_BROWN: 28, SANDSTONE: 29,
  IRON_BLOCK: 30, GOLD_BLOCK: 31, DIAMOND_BLOCK: 32, STONE_BRICKS: 33,
  WOOL_WHITE: 34, WOOL_LGRAY: 35, WOOL_GRAY: 36, WOOL_BLACK: 37, WOOL_BROWN: 38, WOOL_PINK: 39,
  TNT: 40, FURNACE_LIT: 41,
};

// natural sheep colours -> wool block + RGB used to tint the sheep's fleece
const WOOL_COLORS = [
  { id: 34, name: '흰색 양털', rgb: [234, 236, 236] },
  { id: 35, name: '회백색 양털', rgb: [142, 142, 135] },
  { id: 36, name: '회색 양털', rgb: [62, 68, 72] },
  { id: 37, name: '검은색 양털', rgb: [21, 21, 26] },
  { id: 38, name: '갈색 양털', rgb: [114, 72, 41] },
  { id: 39, name: '분홍색 양털', rgb: [238, 141, 172] },
];

const I = {
  STICK: 256, COAL: 257, IRON_INGOT: 258, GOLD_INGOT: 259, DIAMOND: 260, APPLE: 261,
  MUSHROOM_STEW: 262, GOLDEN_APPLE: 263,
  WOOD_PICKAXE: 270, STONE_PICKAXE: 271, IRON_PICKAXE: 272, DIAMOND_PICKAXE: 273,
  WOOD_AXE: 274, STONE_AXE: 275, IRON_AXE: 276, DIAMOND_AXE: 277,
  WOOD_SHOVEL: 278, STONE_SHOVEL: 279, IRON_SHOVEL: 280, DIAMOND_SHOVEL: 281,
  RAW_PORK: 282, COOKED_PORK: 283, RAW_BEEF: 284, STEAK: 285, RAW_MUTTON: 286, COOKED_MUTTON: 287,
  ROTTEN_FLESH: 288, BONE: 289, STRING: 290, SPIDER_EYE: 291, LEATHER: 292, ARROW: 293, FLINT: 294,
  BONE_MEAL: 295, BOW: 296, SHEARS: 297,
  WOOD_SWORD: 298, STONE_SWORD: 299, IRON_SWORD: 300, DIAMOND_SWORD: 301,
  GUNPOWDER: 302, FLINT_AND_STEEL: 303, BOWL: 304,
};

const R_NONE = 0, R_CUBE = 1, R_CROSS = 2, R_TORCH = 3, R_FLUID = 4;

const BLOCKS = [];
const ITEMS = {};
const B_OPAQUE = new Uint8Array(256);   // full cube that blocks light & hides neighbours
const B_SOLID = new Uint8Array(256);    // collides with player
const B_RENDER = new Uint8Array(256);
const B_ATTEN = new Uint8Array(256);    // extra light attenuation (leaves, water)
const B_EMIT = new Uint8Array(256);     // block light emission 0..15
const B_CULLSELF = new Uint8Array(256); // hide faces between two of the same block
const B_TRANS = new Uint8Array(256);    // goes to translucent mesh
const B_TARGET = new Uint8Array(256);   // can be targeted by the crosshair
const B_FACES = [];                     // id -> [6 tile indices] (+X,-X,+Y,-Y,+Z,-Z)

// ---------- Texture atlas ----------
const TILE = 16, ATLAS_COLS = 16, ATLAS_PX = 256;
const Tex = { canvas: null, ctx: null, names: {}, data: [], count: 0, anim: [], crackCanvas: null };

function makeTile() {
  const d = new Uint8ClampedArray(TILE * TILE * 4);
  return {
    d,
    set(x, y, c, a) {
      if (x < 0 || y < 0 || x > 15 || y > 15) return;
      const i = (y * 16 + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      d[i + 3] = a !== undefined ? a : (c[3] !== undefined ? c[3] : 255);
    },
    get(x, y) { const i = (y * 16 + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; },
  };
}
function vary(c, f) { return [c[0] * f, c[1] * f, c[2] * f, c[3]]; }
function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

function smooth16(rng, cells) {
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rng() * 2 - 1;
  const out = new Float32Array(256), s = 16 / cells;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const fx = x / s, fy = y / s, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const xa = x0 % cells, xb = (x0 + 1) % cells, ya = y0 % cells, yb = (y0 + 1) % cells;
    const a = g[ya * cells + xa], b = g[ya * cells + xb], c = g[yb * cells + xa], d = g[yb * cells + xb];
    const top = a + (b - a) * sx, bot = c + (d - c) * sx;
    out[y * 16 + x] = top + (bot - top) * sy;
  }
  return out;
}

function voronoi16(rng, n) {
  const pts = [];
  for (let i = 0; i < n; i++) pts.push([rng() * 16, rng() * 16]);
  const d1 = new Float32Array(256), d2 = new Float32Array(256), cell = new Uint8Array(256);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let a = 1e9, b = 1e9, ci = 0;
    for (let i = 0; i < n; i++) {
      let dx = Math.abs(x + 0.5 - pts[i][0]), dy = Math.abs(y + 0.5 - pts[i][1]);
      dx = Math.min(dx, 16 - dx); dy = Math.min(dy, 16 - dy);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < a) { b = a; a = d; ci = i; } else if (d < b) b = d;
    }
    d1[y * 16 + x] = a; d2[y * 16 + x] = b; cell[y * 16 + x] = ci;
  }
  return { d1, d2, cell };
}

const COL = {
  dirt: [134, 96, 67], grass: [92, 158, 54], stone: [126, 126, 126], sand: [220, 208, 160],
  plank: [166, 133, 82], bark: [102, 80, 50], leaf: [58, 130, 40],
};

const PAINT = {
  noise(t, rng, base, amt) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary(base, 1 + (rng() * 2 - 1) * amt));
  },
  dirt(t, rng) {
    const sn = smooth16(rng, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      t.set(x, y, vary(COL.dirt, 1 + sn[y * 16 + x] * 0.08 + (rng() * 2 - 1) * 0.1));
    for (let k = 0; k < 18; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [98, 70, 48]);
    for (let k = 0; k < 10; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [166, 126, 90]);
  },
  grassTop(t, rng) {
    const sn = smooth16(rng, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      t.set(x, y, vary(COL.grass, 1 + sn[y * 16 + x] * 0.1 + (rng() * 2 - 1) * 0.13));
    for (let k = 0; k < 22; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [118, 186, 72]);
    for (let k = 0; k < 14; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [70, 128, 40]);
  },
  grassSide(t, rng) {
    PAINT.dirt(t, rng);
    for (let x = 0; x < 16; x++) {
      const d = 3 + (rng() < 0.5 ? 1 : 0) + (rng() < 0.3 ? 1 : 0);
      for (let y = 0; y < d; y++) t.set(x, y, vary(COL.grass, 1 + (rng() * 2 - 1) * 0.13));
      if (rng() < 0.4) t.set(x, d, vary(COL.grass, 0.72));
    }
  },
  stone(t, rng) {
    const a = smooth16(rng, 4), b = smooth16(rng, 8);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = y * 16 + x;
      t.set(x, y, vary(COL.stone, 1 + a[i] * 0.09 + b[i] * 0.06 + (rng() * 2 - 1) * 0.04));
    }
    for (let k = 0; k < 6; k++) {
      const x = rng() * 16 | 0, y = rng() * 16 | 0, l = 2 + (rng() * 3 | 0);
      for (let j = 0; j < l; j++) t.set((x + j) & 15, y, [104, 104, 104]);
    }
  },
  cobble(t, rng) {
    const v = voronoi16(rng, 11), cf = [];
    for (let i = 0; i < 11; i++) cf.push(0.78 + rng() * 0.36);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = y * 16 + x;
      if (v.d2[i] - v.d1[i] < 1.15) t.set(x, y, vary([70, 70, 72], 0.85 + rng() * 0.3));
      else {
        let f = cf[v.cell[i]] * (1 + (rng() * 2 - 1) * 0.07);
        if (v.d1[i] < 1.4) f *= 1.1;
        t.set(x, y, vary([130, 130, 130], f));
      }
    }
  },
  sand(t, rng) {
    const sn = smooth16(rng, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      t.set(x, y, vary(COL.sand, 1 + sn[y * 16 + x] * 0.04 + (rng() * 2 - 1) * 0.06));
    for (let k = 0; k < 14; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [190, 176, 128]);
  },
  gravel(t, rng) {
    const v = voronoi16(rng, 18), cols = [];
    for (let i = 0; i < 18; i++) {
      const r = rng();
      cols.push(r < 0.4 ? [128, 124, 122] : r < 0.7 ? [104, 98, 96] : r < 0.9 ? [150, 140, 132] : [120, 104, 90]);
    }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = y * 16 + x;
      if (v.d2[i] - v.d1[i] < 0.9) t.set(x, y, [82, 78, 76]);
      else t.set(x, y, vary(cols[v.cell[i]], 1 + (rng() * 2 - 1) * 0.08 + (v.d1[i] < 1.2 ? 0.1 : 0)));
    }
  },
  logSide(t, rng) {
    const colF = [];
    for (let x = 0; x < 16; x++) colF.push(0.85 + rng() * 0.3);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let f = colF[x] * (1 + (rng() * 2 - 1) * 0.06);
      if (x % 4 === 0) f *= 0.78;
      t.set(x, y, vary(COL.bark, f));
    }
    for (let k = 0; k < 3; k++) {
      const x = 1 + (rng() * 13 | 0), y = rng() * 14 | 0;
      t.set(x, y, [66, 50, 30]); t.set(x + 1, y, [66, 50, 30]); t.set(x, y + 1, [76, 58, 36]);
    }
  },
  logTop(t, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5;
      const d = Math.max(Math.abs(dx), Math.abs(dy)) * 0.6 + Math.sqrt(dx * dx + dy * dy) * 0.4;
      if (x === 0 || y === 0 || x === 15 || y === 15) t.set(x, y, vary(COL.bark, 0.9 + rng() * 0.2));
      else {
        const ring = Math.floor(d) % 2 === 0;
        t.set(x, y, vary(ring ? [184, 148, 94] : [152, 118, 72], 1 + (rng() * 2 - 1) * 0.05));
      }
    }
  },
  planks(t, rng, base) {
    base = base || COL.plank;
    for (let y = 0; y < 16; y++) {
      const board = y >> 2, bf = 0.92 + ((board * 37) % 7) / 40;
      const joint = (board * 5 + 3) % 16;
      for (let x = 0; x < 16; x++) {
        let f = bf * (1 + (rng() * 2 - 1) * 0.05);
        if ((x + board * 3) % 7 === 0 && rng() < 0.5) f *= 0.9;
        let c = vary(base, f);
        if (y % 4 === 3) c = vary(base, 0.62);
        else if (x === joint) c = vary(base, 0.7);
        t.set(x, y, c);
      }
    }
  },
  leaves(t, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (rng() < 0.2) { t.set(x, y, [0, 0, 0], 0); continue; }
      const f = 0.7 + rng() * 0.55;
      t.set(x, y, vary(COL.leaf, f));
    }
  },
  glass(t) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (x === 0 || y === 0 || x === 15 || y === 15) t.set(x, y, [214, 236, 244]);
      else t.set(x, y, [0, 0, 0], 0);
    }
    const hl = [[3, 5], [4, 4], [5, 3], [3, 6], [6, 2], [9, 12], [10, 11], [11, 10], [12, 9]];
    for (const [x, y] of hl) t.set(x, y, [240, 250, 255]);
    t.set(1, 1, [255, 255, 255]); t.set(14, 14, [150, 190, 205]);
  },
  bricks(t, rng) {
    for (let y = 0; y < 16; y++) {
      const row = y >> 2, off = (row % 2) * 4;
      for (let x = 0; x < 16; x++) {
        if (y % 4 === 3 || (x + off) % 8 === 7) { t.set(x, y, vary([186, 178, 168], 0.92 + rng() * 0.12)); continue; }
        const brick = row * 4 + (((x + off) >> 3) & 3);
        const bf = 0.85 + ((brick * 53) % 11) / 30;
        let f = bf * (1 + (rng() * 2 - 1) * 0.07);
        if (y % 4 === 0) f *= 1.08;
        t.set(x, y, vary([152, 70, 54], f));
      }
    }
  },
  ore(t, rng, color) {
    PAINT.stone(t, rng);
    const n = 4 + (rng() * 3 | 0);
    for (let c = 0; c < n; c++) {
      let x = 1 + (rng() * 13 | 0), y = 1 + (rng() * 13 | 0);
      const len = 2 + (rng() * 3 | 0);
      for (let k = 0; k < len; k++) {
        t.set(x, y, vary(color, 0.85 + rng() * 0.3));
        t.set(x + 1, y + 1, vary(color, 0.55));
        if (rng() < 0.5) x += rng() < 0.5 ? 1 : -1; else y += rng() < 0.5 ? 1 : -1;
        x = clamp(x, 1, 13); y = clamp(y, 1, 13);
      }
    }
  },
  water(t, rng, phase) {
    const TAU = Math.PI * 2;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = Math.sin(TAU * (x / 16 + phase)) * 0.5 + Math.sin(TAU * (y / 8 + x / 16 - phase)) * 0.5;
      const h = (hash3i(7, x, y, 0) % 100) / 100;
      t.set(x, y, vary([46, 92, 212], 1 + v * 0.09 + h * 0.06), 178);
    }
  },
  lava(t, rng, phase) {
    const TAU = Math.PI * 2;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = Math.sin(TAU * (x / 16 + phase * 0.5)) * Math.cos(TAU * (y / 16 - phase * 0.3)) * 0.5 +
        Math.sin(TAU * (x / 8 + y / 16 + phase)) * 0.3;
      const h = (hash3i(11, x, y, 0) % 100) / 100;
      const k = clamp(0.5 + v * 0.6 + (h - 0.5) * 0.3, 0, 1);
      t.set(x, y, mix3([196, 56, 8], [255, 196, 56], k));
    }
  },
  bedrock(t, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = 40 + rng() * 80 | 0;
      t.set(x, y, [v, v, v]);
    }
  },
  snow(t, rng) {
    PAINT.noise(t, rng, [240, 246, 250], 0.03);
    for (let k = 0; k < 8; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [214, 226, 240]);
  },
  clay(t, rng) {
    const sn = smooth16(rng, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      t.set(x, y, vary([158, 164, 178], 1 + sn[y * 16 + x] * 0.05 + (rng() * 2 - 1) * 0.03));
  },
  ctTop(t, rng) {
    PAINT.planks(t, rng, [182, 146, 92]);
    for (let i = 0; i < 16; i++) {
      t.set(i, 0, [92, 62, 32]); t.set(i, 15, [92, 62, 32]); t.set(0, i, [92, 62, 32]); t.set(15, i, [92, 62, 32]);
    }
    for (let i = 2; i < 14; i++) {
      t.set(i, 5, [110, 78, 44]); t.set(i, 10, [110, 78, 44]); t.set(5, i, [110, 78, 44]); t.set(10, i, [110, 78, 44]);
    }
  },
  ctSide(t, rng) {
    PAINT.planks(t, rng);
    for (let x = 0; x < 16; x++) { t.set(x, 0, [92, 62, 32]); t.set(x, 1, [120, 86, 50]); }
    // saw
    for (let x = 2; x < 8; x++) { t.set(x, 6, [200, 200, 205]); t.set(x, 7, [170, 170, 176]); if (x % 2 === 0) t.set(x, 8, [150, 150, 156]); }
    t.set(8, 6, [90, 60, 30]); t.set(9, 6, [90, 60, 30]); t.set(8, 7, [90, 60, 30]); t.set(9, 7, [90, 60, 30]);
    // hammer
    for (let y = 5; y < 14; y++) t.set(12, y, [96, 66, 34]);
    for (let x = 10; x < 15; x++) { t.set(x, 4, [150, 150, 156]); t.set(x, 5, [120, 120, 126]); }
  },
  furnaceSide(t, rng) {
    PAINT.noise(t, rng, [112, 112, 112], 0.06);
    for (let x = 0; x < 16; x++) { t.set(x, 0, [80, 80, 80]); t.set(x, 15, [80, 80, 80]); }
  },
  furnaceTop(t, rng) {
    PAINT.noise(t, rng, [124, 124, 124], 0.05);
    for (let i = 0; i < 16; i++) { t.set(i, 0, [86, 86, 86]); t.set(i, 15, [86, 86, 86]); t.set(0, i, [86, 86, 86]); t.set(15, i, [86, 86, 86]); }
  },
  furnaceFront(t, rng) {
    PAINT.furnaceSide(t, rng);
    for (let x = 3; x < 13; x++) { t.set(x, 3, [80, 80, 80]); t.set(x, 4, [96, 96, 96]); }
    for (let y = 8; y < 14; y++) for (let x = 4; x < 12; x++) t.set(x, y, [24, 22, 22]);
    for (let x = 4; x < 12; x++) { t.set(x, 7, [70, 70, 70]); t.set(x, 13, rng() < 0.5 ? [150, 60, 20] : [90, 40, 20]); }
  },
  torch(t) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
    for (let y = 7; y < 16; y++) { t.set(7, y, [128, 96, 52]); t.set(8, y, [92, 66, 36]); }
    t.set(7, 5, [255, 244, 160]); t.set(8, 5, [255, 210, 90]);
    t.set(7, 6, [255, 196, 70]); t.set(8, 6, [240, 140, 30]);
  },
  tallGrass(t, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
    for (let k = 0; k < 11; k++) {
      let x = 1 + rng() * 14;
      const h = 5 + (rng() * 10 | 0), lean = (rng() - 0.5) * 0.35;
      const c = vary([84, 150, 48], 0.75 + rng() * 0.45);
      for (let j = 0; j < h; j++) { t.set(x | 0, 15 - j, vary(c, 1 + j * 0.015)); x += lean; }
    }
  },
  flower(t, rng, petal, center) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
    for (let y = 8; y < 16; y++) t.set(7, y, [60, 130, 40]);
    t.set(6, 11, [70, 145, 46]); t.set(5, 10, [70, 145, 46]); t.set(8, 12, [70, 145, 46]); t.set(9, 11, [70, 145, 46]);
    const pts = [[6, 4], [7, 4], [8, 4], [5, 5], [6, 5], [8, 5], [9, 5], [5, 6], [9, 6], [5, 7], [6, 7], [8, 7], [9, 7], [6, 8], [7, 8], [8, 8], [7, 3]];
    for (const [x, y] of pts) t.set(x, y, vary(petal, 0.85 + rng() * 0.3));
    t.set(7, 5, center); t.set(6, 6, center); t.set(7, 6, center); t.set(8, 6, center); t.set(7, 7, center);
  },
  mushroom(t, rng, cap, dots) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
    for (let y = 10; y < 16; y++) { t.set(7, y, [232, 226, 212]); t.set(8, y, [206, 198, 184]); }
    for (let y = 6; y < 10; y++) {
      const w = y === 6 ? 2 : y === 7 ? 3 : 4;
      for (let x = 8 - w; x < 8 + w; x++) t.set(x, y, vary(cap, 0.9 + rng() * 0.2 - (y === 9 ? 0.2 : 0)));
    }
    if (dots) { t.set(6, 7, [250, 250, 250]); t.set(9, 8, [250, 250, 250]); t.set(5, 9, [240, 240, 240]); }
  },
  sandstoneTop(t, rng) { PAINT.noise(t, rng, [216, 202, 150], 0.04); },
  sandstoneSide(t, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let f = 1 + (rng() * 2 - 1) * 0.04;
      if (y === 3 || y === 12) f *= 0.86;
      if (y >= 14) f *= 0.92;
      if (y <= 1) f *= 1.05;
      t.set(x, y, vary([214, 199, 146], f));
    }
  },
  metal(t, rng, base) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let f = 1 + (rng() * 2 - 1) * 0.03;
      if (x === 0 || y === 0) f = 1.22; else if (x === 15 || y === 15) f = 0.66;
      else if (x === 1 || y === 1) f *= 1.08; else if (x === 14 || y === 14) f *= 0.86;
      if ((x + y === 9 || x + y === 10) && x > 2 && x < 9) f *= 1.15;
      t.set(x, y, vary(base, f));
    }
  },
  stoneBricks(t, rng) {
    for (let y = 0; y < 16; y++) {
      const row = y >> 3, off = row ? 8 : 0;
      for (let x = 0; x < 16; x++) {
        const lx = (x + off) % 16;
        let f = 1 + (rng() * 2 - 1) * 0.06;
        if (y % 8 === 7 || lx === 15) f = 0.6;
        else if (y % 8 === 0 || lx === 0) f *= 1.12;
        t.set(x, y, vary([122, 122, 122], f));
      }
    }
  },
};

PAINT.furnaceFrontLit = (t, rng) => {
  PAINT.furnaceFront(t, rng);
  for (let y = 8; y < 14; y++) for (let x = 4; x < 12; x++) {
    const h = (13 - y) / 5 + (rng() - 0.5) * 0.5;
    t.set(x, y, h > 0.75 ? [255, 236, 120] : h > 0.4 ? [255, 150, 30] : [200, 70, 10]);
  }
};
// TNT: red paper wrapping with a white label band and black letters, fuse on top
const TNT_FONT = { T: ['###', '.#.', '.#.', '.#.', '.#.'], N: ['#..#', '##.#', '#.##', '#..#', '#..#'] };
PAINT.tntSide = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const stick = x % 4 === 3 ? 0.78 : 1;
    t.set(x, y, vary([206, 40, 32], stick * (1 + (rng() - 0.5) * 0.08)));
  }
  for (let y = 5; y < 12; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary([236, 232, 222], 1 + (rng() - 0.5) * 0.05));
  let cx = 2;
  for (const ch of 'TNT') {
    const g = TNT_FONT[ch];
    for (let y = 0; y < 5; y++) for (let x = 0; x < g[y].length; x++) if (g[y][x] === '#') t.set(cx + x, 6 + y, [26, 26, 26]);
    cx += g[0].length + 1;
  }
};
PAINT.tntTop = (t, rng, bottom) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const ring = (x % 4 === 0 || y % 4 === 0) ? 0.7 : 1;
    t.set(x, y, vary([196, 46, 36], ring * (1 + (rng() - 0.5) * 0.1)));
  }
  if (!bottom) { t.set(7, 7, [60, 60, 60]); t.set(8, 7, [60, 60, 60]); t.set(7, 8, [60, 60, 60]); t.set(8, 8, [90, 90, 90]); }
};

// fleecy wool: soft noise + curly darker strands (painted in colour c)
PAINT.wool = (t, rng, c) => {
  const n = smooth16(rng, 4), n2 = smooth16(rng, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let f = 1 + n[y * 16 + x] * 0.06 + n2[y * 16 + x] * 0.05 + (rng() - 0.5) * 0.06;
    if (((x * 3 + y * 5 + ((y >> 2) & 1) * 7) % 11) === 0) f -= 0.1;
    t.set(x, y, vary(c, f));
  }
};

function addTile(name, painter, animated) {
  const idx = Tex.count++;
  Tex.names[name] = idx;
  const t = makeTile();
  const rng = mulberry32(hashString(name) ^ 0x9e3779b9);
  painter(t, rng, 0);
  Tex.data[idx] = t.d;
  if (animated) Tex.anim.push({ idx, painter });
  return idx;
}

function tileUV(idx) {
  const col = idx % ATLAS_COLS, row = (idx / ATLAS_COLS) | 0;
  return { u0: col / ATLAS_COLS, v0: 1 - (row + 1) / ATLAS_COLS, u1: (col + 1) / ATLAS_COLS, v1: 1 - row / ATLAS_COLS, col, row };
}

function buildAtlas() {
  addTile('grass_top', PAINT.grassTop);
  addTile('grass_side', PAINT.grassSide);
  addTile('dirt', PAINT.dirt);
  addTile('stone', PAINT.stone);
  addTile('cobble', PAINT.cobble);
  addTile('sand', PAINT.sand);
  addTile('gravel', PAINT.gravel);
  addTile('log_side', PAINT.logSide);
  addTile('log_top', PAINT.logTop);
  addTile('planks', (t, r) => PAINT.planks(t, r));
  addTile('leaves', PAINT.leaves);
  addTile('glass', PAINT.glass);
  addTile('bricks', PAINT.bricks);
  addTile('coal_ore', (t, r) => PAINT.ore(t, r, [38, 38, 40]));
  addTile('iron_ore', (t, r) => PAINT.ore(t, r, [218, 176, 146]));
  addTile('gold_ore', (t, r) => PAINT.ore(t, r, [252, 222, 70]));
  addTile('diamond_ore', (t, r) => PAINT.ore(t, r, [92, 232, 226]));
  addTile('water', PAINT.water, true);
  addTile('lava', PAINT.lava, true);
  addTile('bedrock', PAINT.bedrock);
  addTile('snow', PAINT.snow);
  addTile('clay', PAINT.clay);
  addTile('ct_top', PAINT.ctTop);
  addTile('ct_side', PAINT.ctSide);
  addTile('furnace_side', PAINT.furnaceSide);
  addTile('furnace_top', PAINT.furnaceTop);
  addTile('furnace_front', PAINT.furnaceFront);
  addTile('torch', PAINT.torch);
  addTile('tall_grass', PAINT.tallGrass);
  addTile('flower_red', (t, r) => PAINT.flower(t, r, [222, 40, 44], [250, 220, 70]));
  addTile('flower_yellow', (t, r) => PAINT.flower(t, r, [250, 214, 40], [240, 140, 30]));
  addTile('mushroom_red', (t, r) => PAINT.mushroom(t, r, [206, 34, 30], true));
  addTile('mushroom_brown', (t, r) => PAINT.mushroom(t, r, [150, 108, 76], false));
  addTile('sandstone_top', PAINT.sandstoneTop);
  addTile('sandstone_side', PAINT.sandstoneSide);
  addTile('iron_block', (t, r) => PAINT.metal(t, r, [214, 214, 218]));
  addTile('gold_block', (t, r) => PAINT.metal(t, r, [246, 208, 62]));
  addTile('diamond_block', (t, r) => PAINT.metal(t, r, [104, 222, 214]));
  addTile('stone_bricks', PAINT.stoneBricks);
  for (const w of WOOL_COLORS) addTile('wool_' + w.id, (t, r) => PAINT.wool(t, r, w.rgb));
  addTile('tnt_side', PAINT.tntSide);
  addTile('tnt_top', (t, r) => PAINT.tntTop(t, r, false));
  addTile('tnt_bottom', (t, r) => PAINT.tntTop(t, r, true));
  addTile('furnace_front_lit', PAINT.furnaceFrontLit);

  const c = document.createElement('canvas');
  c.width = c.height = ATLAS_PX;
  const ctx = c.getContext('2d');
  Tex.canvas = c; Tex.ctx = ctx;
  for (let i = 0; i < Tex.count; i++) putTile(i);
  buildCracks();
}

function putTile(i) {
  const { col, row } = tileUV(i);
  Tex.ctx.putImageData(new ImageData(Tex.data[i], 16, 16), col * 16, row * 16);
}

// Re-paint animated tiles (water, lava). Returns true if atlas changed.
function animateTiles(time) {
  const phase = (time / 4) % 1;
  for (const a of Tex.anim) {
    const t = makeTile();
    a.painter(t, null, phase);
    Tex.data[a.idx] = t.d;
    putTile(a.idx);
  }
  return Tex.anim.length > 0;
}

function buildCracks() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 160;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(16, 160);
  const rng = mulberry32(1234);
  // pre-generate crack segments; each stage reveals more
  const segs = [];
  for (let k = 0; k < 10; k++) {
    let x = 4 + rng() * 8, y = 4 + rng() * 8;
    const pts = [];
    const len = 6 + rng() * 6;
    const ang0 = rng() * Math.PI * 2;
    for (let j = 0; j < len; j++) {
      const ang = ang0 + (rng() - 0.5) * 1.5;
      x += Math.cos(ang); y += Math.sin(ang);
      pts.push([Math.floor(x), Math.floor(y)]);
    }
    segs.push(pts);
  }
  for (let s = 0; s < 10; s++) {
    for (let k = 0; k <= s; k++) {
      for (const [x, y] of segs[k]) {
        if (x < 0 || y < 0 || x > 15 || y > 15) continue;
        const i = ((s * 16 + y) * 16 + x) * 4;
        img.data[i] = 20; img.data[i + 1] = 20; img.data[i + 2] = 20; img.data[i + 3] = 200;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  Tex.crackCanvas = c;
}

// ---------- Registry ----------
function defBlock(id, name, o) {
  BLOCKS[id] = Object.assign({
    id, name, render: R_CUBE, solid: true, opaque: true, hardness: 1, tool: null, tier: 0, needsTool: false,
    drop: id, light: 0, mat: 'stone', atten: 0, cullSelf: false, trans: false, replaceable: false,
    fluid: false, falls: false, tiles: 'stone', needsSupport: false, cutout: false,
  }, o);
}

function defItem(id, name, o) {
  ITEMS[id] = Object.assign({ id, name, stack: 64, isBlock: false }, o);
}

function initRegistry() {
  buildAtlas();
  const T = n => Tex.names[n];

  defBlock(B.GRASS, '잔디 블록', { tiles: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' }, hardness: 0.6, tool: 'shovel', drop: B.DIRT, mat: 'grass' });
  defBlock(B.DIRT, '흙', { tiles: 'dirt', hardness: 0.5, tool: 'shovel', mat: 'dirt' });
  defBlock(B.STONE, '돌', { tiles: 'stone', hardness: 1.5, tool: 'pickaxe', tier: 1, needsTool: true, drop: B.COBBLE });
  defBlock(B.COBBLE, '조약돌', { tiles: 'cobble', hardness: 2, tool: 'pickaxe', tier: 1, needsTool: true });
  defBlock(B.SAND, '모래', { tiles: 'sand', hardness: 0.5, tool: 'shovel', mat: 'sand', falls: true });
  defBlock(B.GRAVEL, '자갈', { tiles: 'gravel', hardness: 0.6, tool: 'shovel', mat: 'gravel', falls: true });
  defBlock(B.LOG, '참나무 원목', { tiles: { top: 'log_top', bottom: 'log_top', side: 'log_side' }, hardness: 2, tool: 'axe', mat: 'wood' });
  defBlock(B.PLANKS, '나무 판자', { tiles: 'planks', hardness: 2, tool: 'axe', mat: 'wood' });
  defBlock(B.LEAVES, '나뭇잎', { tiles: 'leaves', hardness: 0.2, opaque: false, cutout: true, atten: 1, mat: 'grass', drop: null });
  defBlock(B.GLASS, '유리', { tiles: 'glass', hardness: 0.3, opaque: false, cutout: true, cullSelf: true, mat: 'glass', drop: null });
  defBlock(B.BRICKS, '벽돌', { tiles: 'bricks', hardness: 2, tool: 'pickaxe', tier: 1, needsTool: true });
  defBlock(B.COAL_ORE, '석탄 광석', { tiles: 'coal_ore', hardness: 3, tool: 'pickaxe', tier: 1, needsTool: true, drop: I.COAL });
  defBlock(B.IRON_ORE, '철 광석', { tiles: 'iron_ore', hardness: 3, tool: 'pickaxe', tier: 2, needsTool: true });
  defBlock(B.GOLD_ORE, '금 광석', { tiles: 'gold_ore', hardness: 3, tool: 'pickaxe', tier: 3, needsTool: true });
  defBlock(B.DIAMOND_ORE, '다이아몬드 광석', { tiles: 'diamond_ore', hardness: 3, tool: 'pickaxe', tier: 3, needsTool: true, drop: I.DIAMOND });
  defBlock(B.WATER, '물', { tiles: 'water', render: R_FLUID, solid: false, opaque: false, hardness: -1, trans: true, cullSelf: true, fluid: true, atten: 2, mat: 'water', drop: null });
  defBlock(B.LAVA, '용암', { tiles: 'lava', render: R_FLUID, solid: false, opaque: false, hardness: -1, cullSelf: true, fluid: true, light: 15, mat: 'lava', drop: null });
  defBlock(B.BEDROCK, '기반암', { tiles: 'bedrock', hardness: -1, drop: null });
  defBlock(B.SNOW, '눈 블록', { tiles: 'snow', hardness: 0.2, tool: 'shovel', mat: 'snow' });
  defBlock(B.CLAY, '점토', { tiles: 'clay', hardness: 0.6, tool: 'shovel', mat: 'dirt' });
  defBlock(B.CRAFTING_TABLE, '작업대', { tiles: { top: 'ct_top', bottom: 'planks', side: 'ct_side' }, hardness: 2.5, tool: 'axe', mat: 'wood' });
  defBlock(B.FURNACE, '화로', { tiles: { top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'furnace_front' }, hardness: 3.5, tool: 'pickaxe', tier: 1, needsTool: true });
  defBlock(B.TORCH, '횃불', { tiles: 'torch', render: R_TORCH, solid: false, opaque: false, hardness: 0, light: 14, mat: 'wood', needsSupport: true, cutout: true });
  defBlock(B.TALL_GRASS, '풀', { tiles: 'tall_grass', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', replaceable: true, drop: null, needsSupport: true });
  defBlock(B.FLOWER_RED, '빨간 꽃', { tiles: 'flower_red', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true });
  defBlock(B.FLOWER_YELLOW, '노란 꽃', { tiles: 'flower_yellow', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true });
  defBlock(B.MUSHROOM_RED, '빨간 버섯', { tiles: 'mushroom_red', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true });
  defBlock(B.MUSHROOM_BROWN, '갈색 버섯', { tiles: 'mushroom_brown', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true });
  defBlock(B.SANDSTONE, '사암', { tiles: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'sandstone_side' }, hardness: 0.8, tool: 'pickaxe', tier: 1, needsTool: true });
  defBlock(B.IRON_BLOCK, '철 블록', { tiles: 'iron_block', hardness: 5, tool: 'pickaxe', tier: 2, needsTool: true, mat: 'metal' });
  defBlock(B.GOLD_BLOCK, '금 블록', { tiles: 'gold_block', hardness: 3, tool: 'pickaxe', tier: 3, needsTool: true, mat: 'metal' });
  defBlock(B.DIAMOND_BLOCK, '다이아몬드 블록', { tiles: 'diamond_block', hardness: 5, tool: 'pickaxe', tier: 3, needsTool: true, mat: 'metal' });
  defBlock(B.STONE_BRICKS, '석재 벽돌', { tiles: 'stone_bricks', hardness: 1.5, tool: 'pickaxe', tier: 1, needsTool: true });
  for (const w of WOOL_COLORS) defBlock(w.id, w.name, { tiles: 'wool_' + w.id, hardness: 0.8, tool: 'shears', mat: 'cloth' });
  defBlock(B.TNT, 'TNT', { tiles: { top: 'tnt_top', bottom: 'tnt_bottom', side: 'tnt_side' }, hardness: 0, mat: 'grass', blast: 0 });
  defBlock(B.FURNACE_LIT, '화로 (불 붙음)', { tiles: { top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'furnace_front_lit' }, hardness: 3.5, tool: 'pickaxe', tier: 1, needsTool: true, drop: B.FURNACE, light: 13, hidden: true, blast: 3.5 });
  // blast resistance (explosions), values from the original game
  const BLAST = {
    [B.GRASS]: 0.6, [B.DIRT]: 0.5, [B.STONE]: 6, [B.COBBLE]: 6, [B.SAND]: 0.5, [B.GRAVEL]: 0.6, [B.LOG]: 2, [B.PLANKS]: 3,
    [B.LEAVES]: 0.2, [B.GLASS]: 0.3, [B.BRICKS]: 6, [B.COAL_ORE]: 3, [B.IRON_ORE]: 3, [B.GOLD_ORE]: 3, [B.DIAMOND_ORE]: 3,
    [B.WATER]: 100, [B.LAVA]: 100, [B.BEDROCK]: 3600000, [B.SNOW]: 0.2, [B.CLAY]: 0.6, [B.CRAFTING_TABLE]: 2.5, [B.FURNACE]: 3.5,
    [B.SANDSTONE]: 0.8, [B.IRON_BLOCK]: 6, [B.GOLD_BLOCK]: 6, [B.DIAMOND_BLOCK]: 6, [B.STONE_BRICKS]: 6,
  };
  for (const d of BLOCKS) if (d && d.blast === undefined) d.blast = BLAST[d.id] !== undefined ? BLAST[d.id] : (WOOL_COLORS.some(w => w.id === d.id) ? 0.8 : 0);

  for (const d of BLOCKS) {
    if (!d) continue;
    const id = d.id;
    B_OPAQUE[id] = d.opaque ? 1 : 0;
    B_SOLID[id] = d.solid ? 1 : 0;
    B_RENDER[id] = d.render;
    B_ATTEN[id] = d.atten;
    B_EMIT[id] = d.light;
    B_CULLSELF[id] = d.cullSelf ? 1 : 0;
    B_TRANS[id] = d.trans ? 1 : 0;
    B_TARGET[id] = d.fluid ? 0 : 1;
    const tl = typeof d.tiles === 'string' ? { top: d.tiles, bottom: d.tiles, side: d.tiles } : d.tiles;
    const side = T(tl.side), front = tl.front ? T(tl.front) : side;
    B_FACES[id] = [side, side, T(tl.top), T(tl.bottom), front, side];
    ITEMS[id] = { id, name: d.name, stack: 64, isBlock: true, hidden: !!d.hidden };
  }
  B_RENDER[0] = R_NONE;

  // Items
  defItem(I.STICK, '막대기', { icon: 'stick' });
  defItem(I.COAL, '석탄', { icon: 'coal', fuel: true });
  defItem(I.IRON_INGOT, '철 주괴', { icon: 'ingot', color: [216, 216, 220] });
  defItem(I.GOLD_INGOT, '금 주괴', { icon: 'ingot', color: [250, 214, 60] });
  defItem(I.DIAMOND, '다이아몬드', { icon: 'diamond' });
  defItem(I.APPLE, '사과', { icon: 'apple', food: { hunger: 4, sat: 2.4 } });
  defItem(I.MUSHROOM_STEW, '버섯 수프', { icon: 'stew', stack: 1, food: { hunger: 6, sat: 7.2, returns: I.BOWL } });
  defItem(I.GOLDEN_APPLE, '황금 사과', { icon: 'apple', golden: true, food: { hunger: 4, sat: 9.6, heal: 6 } });
  const mats = [['나무', 1, 2, 60, [164, 128, 76]], ['돌', 2, 4, 132, [134, 134, 134]], ['철', 3, 6, 251, [226, 226, 230]], ['다이아몬드', 4, 8, 1562, [84, 228, 218]]];
  const types = [['pickaxe', '곡괭이', I.WOOD_PICKAXE], ['axe', '도끼', I.WOOD_AXE], ['shovel', '삽', I.WOOD_SHOVEL]];
  for (const [type, tname, base] of types) {
    mats.forEach(([mname, tier, speed, dur, color], k) => {
      defItem(base + k, `${mname} ${tname}`, { icon: type, color, stack: 1, tool: { type, tier, speed, dur, attack: ATTACK[type][k], atkSpeed: ATK_SPEED[type][k] } });
    });
  }
  mats.forEach(([mname, tier, speed, dur, color], k) => {
    defItem(I.WOOD_SWORD + k, `${mname} 검`, { icon: 'sword', color, stack: 1, tool: { type: 'sword', tier, speed: 1.5, dur, attack: ATTACK.sword[k], atkSpeed: ATK_SPEED.sword[k] } });
  });
  // mob drops & food (hunger / saturation values follow the original game)
  const meat = (id, name, pal, hunger, sat, extra) => defItem(id, name, Object.assign({ icon: 'meat', pal, food: { hunger, sat } }, extra || {}));
  meat(I.RAW_PORK, '익히지 않은 돼지고기', 'pork', 3, 1.8, { cookable: true });
  meat(I.COOKED_PORK, '익힌 돼지고기', 'porkCooked', 8, 12.8);
  meat(I.RAW_BEEF, '익히지 않은 소고기', 'beef', 3, 1.8, { cookable: true });
  meat(I.STEAK, '스테이크', 'steak', 8, 12.8);
  meat(I.RAW_MUTTON, '익히지 않은 양고기', 'mutton', 2, 1.2, { cookable: true });
  meat(I.COOKED_MUTTON, '익힌 양고기', 'muttonCooked', 6, 9.6);
  defItem(I.ROTTEN_FLESH, '썩은 살점', { icon: 'meat', pal: 'rotten', food: { hunger: 4, sat: 0.8, effect: 'hunger', chance: 0.8, time: 30 } });
  defItem(I.SPIDER_EYE, '거미 눈', { icon: 'eye', food: { hunger: 2, sat: 3.2, effect: 'poison', chance: 1, time: 5 } });
  defItem(I.BONE, '뼈', { icon: 'bone' });
  defItem(I.STRING, '실', { icon: 'string' });
  defItem(I.LEATHER, '가죽', { icon: 'leather' });
  defItem(I.ARROW, '화살', { icon: 'arrow' });
  defItem(I.FLINT, '부싯돌', { icon: 'flint' });
  defItem(I.BONE_MEAL, '뼛가루', { icon: 'bonemeal' });
  defItem(I.BOW, '활', { icon: 'bow', stack: 1, tool: { type: 'bow', tier: 0, speed: 1, dur: 384, attack: 1, atkSpeed: 4 } });
  defItem(I.GUNPOWDER, '화약', { icon: 'gunpowder' });
  defItem(I.FLINT_AND_STEEL, '부싯돌과 부시', { icon: 'flintsteel', stack: 1, tool: { type: 'igniter', tier: 0, speed: 1, dur: 64, attack: 1, atkSpeed: 4 } });
  defItem(I.BOWL, '그릇', { icon: 'bowl' });
  defItem(I.SHEARS, '가위', { icon: 'shears', stack: 1, tool: { type: 'shears', tier: 0, speed: 5, dur: 238, attack: 1, atkSpeed: 4 } });
  buildIcons();
  initRecipes();
  initSmelting();
}

// melee damage / attacks per second for each tool tier (wood, stone, iron, diamond)
const ATTACK = { pickaxe: [2, 3, 4, 5], axe: [7, 9, 9, 9], shovel: [2.5, 3.5, 4.5, 5.5], sword: [4, 5, 6, 7] };
const ATK_SPEED = { pickaxe: [1.2, 1.2, 1.2, 1.2], axe: [0.8, 0.8, 0.9, 1], shovel: [1, 1, 1, 1], sword: [1.6, 1.6, 1.6, 1.6] };

function isBlockId(id) { return id > 0 && id < 256 && !!BLOCKS[id]; }

// ---------- Icons ----------
const ICON_URL = {};
const ICON_CANVAS = {};

const ICON_TEMPLATES = {
  stick: ['................', '................', '............hH..', '...........hH...', '..........hH....', '.........hH.....', '........hH......', '.......hH.......', '......hH........', '.....hH.........', '....hH..........', '...hH...........', '..hH............', '................', '................', '................'],
  pickaxe: ['................', '................', '.....MMMMMM.....', '....MLLLLLLMM...', '...ML....hhLLM..', '...M....hh..LM..', '.......hh....LM.', '......hh.....LM.', '.....hh.......M.', '....hh..........', '...hh...........', '..hh............', '.hh.............', 'hh..............', '................', '................'],
  axe: ['................', '......MMM.......', '.....MLLLMMhh...', '....MLLLLLhh....', '....MLLLLhh.....', '.....MLLhh......', '......Mhh.......', '......hh........', '.....hh.........', '....hh..........', '...hh...........', '..hh............', '.hh.............', 'hh..............', '................', '................'],
  shovel: ['................', '...........MM...', '..........MLLM..', '.........MLLLLM.', '.........MLLLM..', '........hhMMM...', '.......hh.......', '......hh........', '.....hh.........', '....hh..........', '...hh...........', '..hh............', '.hh.............', 'hh..............', '................', '................'],
  coal: ['................', '................', '.....aaaa.......', '....abbbba......', '...abbcbbbaa....', '..abbbbbbcbba...', '..abcbbbbbbbba..', '..abbbbbcbbbba..', '...abbbbbbbcba..', '...abbcbbbbbba..', '....abbbbbcba...', '.....abbbbba....', '......aaaaa.....', '................', '................', '................'],
  ingot: ['................', '................', '................', '................', '................', '......aaaaaaaa..', '.....aLLLLLLLa..', '....aLLLLLLLda..', '...aaaaaaaaadda.', '...aMMMMMMMadda.', '...aMMMMMMMada..', '...aMMMMMMMaa...', '...aaaaaaaaa....', '................', '................', '................'],
  diamond: ['................', '................', '................', '.....aaaaaa.....', '....abbcbbca....', '...abccbbbcca...', '..aaaaaaaaaaaa..', '...abbbbbbbba...', '....abbbbbba....', '.....abbbba.....', '......abba......', '.......aa.......', '................', '................', '................', '................'],
  apple: ['................', '.........s......', '........s.ll....', '.......sll......', '....rrr.rrr.....', '...rrrrrrrrr....', '..rrhrrrrrrrr...', '..rhhrrrrrrrr...', '..rrrrrrrrrrr...', '..rrrrrrrrrrr...', '..rrrrrrrrrrd...', '...rrrrrrrrd....', '....rrrrrdd.....', '.....rr.rd......', '................', '................'],
  sword: ['................', '............MMM.', '...........MLLM.', '..........MLLM..', '.........MLLM...', '........MLLM....', '.......MLLM.....', '...g..MLLM......', '....gMLLM.......', '.....gLM........', '....hhg.........', '...hh..g........', '..hh............', '.dd.............', '.dd.............', '................'],
  bow: ['................', '........hhhhh...', '......hh...s....', '....hh....s.....', '...h.....s......', '..g.....s.......', '..g....s........', '.h....s.........', '.h...s..........', '.h..s...........', '.h.s............', '.hs.............', '.h..............', '................', '................', '................'],
  shears: ['................', '................', '....M......M....', '....LM....ML....', '.....LM..ML.....', '......LMML......', '.......MM.......', '......MddM......', '.....hh..hh.....', '....hhh..hhh....', '...hh.h..h.hh...', '...h..h..h..h...', '...hhhh..hhhh...', '................', '................', '................'],
  meat: ['................', '................', '.....oooo.......', '...oommmmoo.....', '..ommmmmmmmo....', '..ommmhmmmmmo...', '.ommmhhmmmmmmo..', '.ommmmmmmmmmmo..', '.ommmmmmmdmmmo..', '..ommmmmmmmmo...', '...ommmdmmmo....', '....oommmmo.....', '......oooo.bb...', '...........bbb..', '................', '................'],
  eye: ['................', '................', '................', '................', '......aaaa......', '....aarrrraa....', '...arhrrrrrra...', '...arhhrrdrra...', '...arrrrdddra...', '...arrrrrdrra...', '....aarrrraa....', '......aaaa......', '................', '................', '................', '................'],
  bone: ['................', '............ww..', '...........wwww.', '..........wwwd..', '.........wwd....', '........wwd.....', '.......wwd......', '......wwd.......', '.....wwd........', '....wwd.........', '...wwd..........', '..wwwd..........', '.wwww...........', '..ww............', '................', '................'],
  string: ['................', '................', '..........sss...', '.........s...s..', '.........s......', '..........s.....', '...........s....', '..........s.....', '........ss......', '......ss........', '.....s..........', '....s...........', '....s...........', '.....ss.........', '................', '................'],
  leather: ['................', '................', '................', '..ll........ll..', '..llllllllllll..', '...llLlllllll...', '...lllllLllll...', '...llllllllll...', '...lllLllllll...', '...llllllllLl...', '...llllllllll...', '..llllllllllll..', '..ll........ll..', '................', '................', '................'],
  arrow: ['................', '...........MMM..', '............LM..', '...........h.M..', '..........h.....', '.........h......', '........h.......', '.......h........', '......h.........', '.....h..........', '..f.h...........', '..fh............', '.ffff...........', '..f.............', '................', '................'],
  flint: ['................', '................', '................', '.......aa.......', '......abba......', '.....abbbba.....', '....abcbbbba....', '....abbbbbba....', '...abbbbcbbba...', '...abbbbbbbba...', '....abbbbbba....', '.....abbbba.....', '......aaaa......', '................', '................', '................'],
  bonemeal: ['................', '................', '................', '................', '................', '.........w......', '..w.............', '.......w....w...', '.......w........', '.....wwwww......', '....wwhwwww.....', '...wwwwwwhww....', '..wwwwwwwwwww...', '................', '................', '................'],
  gunpowder: ['................', '................', '................', '................', '.......a........', '.....a.bb..a....', '....abbcbba.....', '...abbbbbcba....', '..abcbbbbbbba...', '..abbbbcbbbcba..', '.abbcbbbbbbbbba.', '.aaaaaaaaaaaaaa.', '................', '................', '................', '................'],
  flintsteel: ['................', '..MMMMM.........', '.ML...M.........', '.M.....M........', '.M......M.......', '..M.....M.......', '...MM...........', '..........aa....', '.........abba...', '........abbbba..', '........abcbba..', '.........abbba..', '..........aaa...', '................', '................', '................'],
  bowl: ['................', '................', '................', '................', '................', '................', '.aaaaaaaaaaaaaa.', '.abbbbbbbbbbbba.', '..abbbbbbbbbba..', '..accccccccccc..', '...accccccccc...', '....accccccc....', '.....aaaaaa.....', '................', '................', '................'],
  stew: ['................', '................', '................', '................', '................', '.aaaaaaaaaaaaaa.', '.asssmsssssmssa.', '.asmssssmsssssa.', '.bbbbbbbbbbbbbb.', '..bwwwwwwwwwwb..', '...bwwwwwwwwb...', '....bwwwwwwb....', '.....bbbbbb.....', '................', '................', '................'],
};

function drawTemplate(tpl, palette) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(16, 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const ch = tpl[y][x];
    let col = palette[ch];
    if (!col) continue;
    if (typeof col === 'function') col = col(x, y);
    const i = (y * 16 + x) * 4;
    img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function tileCanvas(idx, f) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const src = Tex.data[idx];
  const d = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) { d[i] = src[i] * f; d[i + 1] = src[i + 1] * f; d[i + 2] = src[i + 2] * f; d[i + 3] = src[i + 3]; }
  c.getContext('2d').putImageData(new ImageData(d, 16, 16), 0, 0);
  return c;
}

function blockIconCanvas(id) {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const r = B_RENDER[id], f = B_FACES[id];
  if (r === R_CROSS || r === R_TORCH) {
    ctx.drawImage(tileCanvas(f[0], 1), 0, 0, 16, 16, 4, 4, 40, 40);
    return c;
  }
  const s = 1 / 16;
  ctx.setTransform(18 * s, -9 * s, 18 * s, 9 * s, 6, 13);
  ctx.drawImage(tileCanvas(f[2], 1), 0, 0);
  ctx.setTransform(18 * s, 9 * s, 0, 22 * s, 6, 13);
  ctx.drawImage(tileCanvas(f[4], 0.78), 0, 0);
  ctx.setTransform(18 * s, -9 * s, 0, 22 * s, 24, 22);
  ctx.drawImage(tileCanvas(f[0], 0.6), 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

function itemIconCanvas(def) {
  const handle = (x, y) => ((x + y) % 2 ? [104, 74, 40] : [140, 104, 58]);
  const col = def.color || [200, 200, 200];
  switch (def.icon) {
    case 'stick': return drawTemplate(ICON_TEMPLATES.stick, { h: [140, 104, 58], H: [96, 68, 36] });
    case 'pickaxe': case 'axe': case 'shovel':
      return drawTemplate(ICON_TEMPLATES[def.icon], { h: handle, M: vary(col, 0.62), L: vary(col, 1.08), m: col });
    case 'coal': return drawTemplate(ICON_TEMPLATES.coal, { a: [26, 26, 28], b: [52, 52, 56], c: [92, 92, 98] });
    case 'ingot': return drawTemplate(ICON_TEMPLATES.ingot, { a: vary(col, 0.45), L: vary(col, 1.1), M: col, d: vary(col, 0.7) });
    case 'diamond': return drawTemplate(ICON_TEMPLATES.diamond, { a: [18, 112, 112], b: [86, 226, 220], c: [206, 255, 250] });
    case 'apple': return drawTemplate(ICON_TEMPLATES.apple, def.golden
      ? { s: [110, 80, 40], l: [80, 170, 50], r: [244, 200, 50], h: [255, 250, 190], d: [180, 130, 20] }
      : { s: [110, 80, 40], l: [80, 170, 50], r: [204, 30, 30], h: [255, 150, 150], d: [130, 16, 16] });
    case 'sword': return drawTemplate(ICON_TEMPLATES.sword, { M: vary(col, 0.62), L: vary(col, 1.08), g: [74, 52, 30], h: handle, d: [74, 52, 30] });
    case 'bow': return drawTemplate(ICON_TEMPLATES.bow, { h: handle, g: [70, 50, 30], s: [220, 220, 220] });
    case 'shears': return drawTemplate(ICON_TEMPLATES.shears, { M: [120, 120, 124], L: [222, 222, 226], d: [70, 70, 74], h: [96, 70, 50] });
    case 'meat': return drawTemplate(ICON_TEMPLATES.meat, MEAT_PAL[def.pal]);
    case 'eye': return drawTemplate(ICON_TEMPLATES.eye, { a: [90, 20, 30], r: [184, 36, 50], h: [240, 120, 130], d: [40, 8, 12] });
    case 'bone': return drawTemplate(ICON_TEMPLATES.bone, { w: [236, 232, 214], d: [170, 164, 140] });
    case 'string': return drawTemplate(ICON_TEMPLATES.string, { s: [236, 236, 236] });
    case 'leather': return drawTemplate(ICON_TEMPLATES.leather, { l: [150, 84, 44], L: [118, 62, 30] });
    case 'arrow': return drawTemplate(ICON_TEMPLATES.arrow, { M: [90, 90, 94], L: [200, 200, 204], h: [140, 104, 58], f: [236, 236, 236] });
    case 'flint': return drawTemplate(ICON_TEMPLATES.flint, { a: [30, 30, 32], b: [70, 70, 74], c: [140, 140, 146] });
    case 'bonemeal': return drawTemplate(ICON_TEMPLATES.bonemeal, { w: [240, 240, 232], h: [200, 200, 190] });
    case 'gunpowder': return drawTemplate(ICON_TEMPLATES.gunpowder, { a: [52, 52, 52], b: [96, 96, 96], c: [150, 150, 150] });
    case 'flintsteel': return drawTemplate(ICON_TEMPLATES.flintsteel, { M: [120, 120, 126], L: [220, 220, 226], a: [30, 30, 32], b: [70, 70, 74], c: [140, 140, 146] });
    case 'bowl': return drawTemplate(ICON_TEMPLATES.bowl, { a: [74, 52, 30], b: [60, 40, 22], c: [140, 104, 58] });
    case 'stew': return drawTemplate(ICON_TEMPLATES.stew, { a: [120, 80, 44], s: [188, 120, 78], m: [214, 60, 50], b: [98, 64, 34], w: [150, 104, 60] });
  }
  return drawTemplate(ICON_TEMPLATES.stick, { h: [255, 0, 255] });
}

const MEAT_PAL = {
  pork: { o: [250, 214, 206], m: [236, 140, 140], h: [255, 190, 186], d: [206, 110, 112], b: [240, 236, 222] },
  porkCooked: { o: [232, 196, 140], m: [184, 112, 64], h: [216, 150, 96], d: [140, 78, 40], b: [240, 236, 222] },
  beef: { o: [240, 224, 214], m: [200, 46, 44], h: [236, 100, 96], d: [150, 26, 26], b: [240, 236, 222] },
  steak: { o: [176, 120, 70], m: [112, 62, 34], h: [150, 90, 52], d: [76, 40, 20], b: [240, 236, 222] },
  mutton: { o: [236, 210, 200], m: [212, 74, 70], h: [240, 130, 124], d: [164, 46, 44], b: [240, 236, 222] },
  muttonCooked: { o: [210, 170, 120], m: [150, 88, 50], h: [186, 124, 80], d: [104, 56, 28], b: [240, 236, 222] },
  rotten: { o: [96, 110, 50], m: [150, 96, 60], h: [120, 150, 70], d: [80, 110, 40], b: [190, 180, 150] },
};

function buildIcons() {
  for (const key in ITEMS) {
    const id = +key, def = ITEMS[id];
    const c = def.isBlock ? blockIconCanvas(id) : itemIconCanvas(def);
    ICON_CANVAS[id] = c;
    ICON_URL[id] = c.toDataURL();
  }
}

// Small pixel icons for the HUD (hearts, hunger, bubbles)
const HUD_TEMPLATES = {
  heart: ['.KKK.KKK.', 'KRRRKRRRK', 'KRWRRRRRK', 'KRRRRRRRK', '.KRRRRRK.', '..KRRRK..', '...KRK...', '....K....', '.........'],
  food: ['......KK.', '.....KWWK', '....KWWK.', '..KKKKK..', '.KMMMMK..', 'KMMHMMK..', 'KMMMMK...', 'KMMMK....', '.KKK.....'],
  bubble: ['..KKKKK..', '.KBBBBBK.', 'KBWBBBBBK', 'KBWBBBBBK', 'KBBBBBBBK', 'KBBBBBBBK', '.KBBBBBK.', '..KKKKK..', '.........'],
};
function hudIcon(name, state, variant) {
  // state: 'full' | 'half' | 'empty'
  const tpl = HUD_TEMPLATES[name];
  const c = document.createElement('canvas');
  c.width = c.height = 9;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(9, 9);
  const pal = {
    heart: { K: [20, 10, 10], R: [220, 30, 30], W: [255, 200, 200] },
    food: { K: [30, 16, 8], M: [196, 112, 52], H: [236, 160, 90], W: [240, 236, 220] },
    bubble: { K: [20, 40, 90], B: [70, 140, 240], W: [220, 240, 255] },
    heartPoison: { K: [20, 16, 8], R: [148, 132, 20], W: [220, 214, 120] },
    foodHunger: { K: [20, 30, 8], M: [96, 140, 40], H: [140, 186, 80], W: [214, 230, 190] },
  }[name + (variant || '')];
  const emptyCol = [52, 44, 44];
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const ch = tpl[y][x];
    if (ch === '.') continue;
    let col = pal[ch];
    const isFill = ch !== 'K';
    if (isFill && (state === 'empty' || (state === 'half' && x > 4))) col = emptyCol;
    const i = (y * 9 + x) * 4;
    img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}
