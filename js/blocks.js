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
  // farming and village blocks; several have one id per shape variant (crop stage, facing, door state)
  FARMLAND: 42, WHEAT0: 43, CARROTS0: 47, POTATOES0: 51, BOOKSHELF: 55, FENCE: 56,
  OAK_STAIRS: 57, COBBLE_STAIRS: 61,   // + facing 0..3
  DOOR: 65,                            // + facing + open * 4 + top * 8 (16 ids)
  STONE_SLAB: 81, WALL_TORCH: 82,      // wall torch + facing 0..3
  // flowing fluids: water levels 1..7 and lava levels 1..3 (distance from the source), plus a falling column of each
  WATER_FLOW: 86, WATER_FALL: 93, LAVA_FLOW: 94, LAVA_FALL: 97,
  CHEST: 98,                           // + facing (the side the front looks at)
  BED: 102,                            // + facing + head * 4 (facing: from the foot towards the head)
  MOSSY_COBBLE: 110, SPAWNER: 111,     // spawner + mob kind (0 zombie, 1 skeleton, 2 spider)
  OBSIDIAN: 114, ENCHANT_TABLE: 115, SUGAR_CANE: 116, EMERALD_ORE: 117, LAPIS_ORE: 118,
  EMERALD_BLOCK: 119, LAPIS_BLOCK: 120,
  // the Nether
  NETHERRACK: 121, NETHER_PORTAL: 122,  // portal + axis (0: the portal's plane runs along X, 1: along Z)
  SOUL_SAND: 124, SOUL_SOIL: 125, GLOWSTONE: 126, QUARTZ_ORE: 127, NETHER_GOLD_ORE: 128, MAGMA: 129,
  NETHER_BRICKS: 130, NETHER_FENCE: 131, NETHER_STAIRS: 132,   // stairs + facing 0..3
  NETHER_WART0: 136,                                           // + growth stage 0..3
  QUARTZ_BLOCK: 140, FIRE: 141, SOUL_FIRE: 142, CRIMSON_NYLIUM: 143, WARPED_NYLIUM: 144,
  CRIMSON_STEM: 145, WARPED_STEM: 146, WART_BLOCK: 147, WARPED_WART: 148, SHROOMLIGHT: 149,
  CRIMSON_ROOTS: 150, WARPED_ROOTS: 151, CRIMSON_FUNGUS: 152, WARPED_FUNGUS: 153,
  CRIMSON_PLANKS: 154, WARPED_PLANKS: 155, BLAZE_SPAWNER: 156,
  // the End and strongholds
  END_STONE: 157, END_FRAME: 158,                              // X더 포탈 틀 + facing 0..3 (towards the portal) + eye * 4
  END_PORTAL: 166, END_GATEWAY: 167, DRAGON_EGG: 168,
  MOSSY_STONE_BRICKS: 169, CRACKED_STONE_BRICKS: 170, IRON_BARS: 171,
  STONE_BRICK_STAIRS: 172,                                     // + facing 0..3
  SILVERFISH_SPAWNER: 176, COBWEB: 177, CHORUS_PLANT: 178, CHORUS_FLOWER: 179,
  // deserts and abandoned mines
  CACTUS: 180, DEAD_BUSH: 181, CUT_SANDSTONE: 182, CHISELED_SANDSTONE: 183,
  SANDSTONE_STAIRS: 184,                                       // + facing 0..3
  RAIL: 188,                                                   // + axis (0: runs along Z, 1: along X)
  MUMMY_SPAWNER: 190,
  // more rail shapes, and rails that speed carts up
  RAIL_SLOPE: 191,                                             // + facing 0..3: rises towards that side
  RAIL_CURVE: 195,                                             // + 0..3: joins facing c and c + 1 (N-E, E-S, S-W, W-N)
  POWERED_RAIL: 199,                                           // + shape 0..5 (along Z, along X, rising towards facing 0..3) + 6 when off
  MEGA_TNT: 211,
  // Bed Wars: blocks in the teams' colours (red, then blue) and what else its shop sells
  WOOL_RED: 212, WOOL_BLUE: 213, TERRA_RED: 214, TERRA_BLUE: 215, BLAST_GLASS_RED: 216, BLAST_GLASS_BLUE: 217,
  BED_RED: 218, BED_BLUE: 226,                                 // + facing + head * 4, like BED
  LADDER: 234,                                                 // + facing 0..3 (the side of the block it hangs on)
  SPONGE: 238, ENDER_CHEST: 239,                               // ender chest + facing
};
const SPAWNER_MOBS = ['zombie', 'skeleton', 'spider'];
// facing: 0 = -Z (north), 1 = +X (east), 2 = +Z (south), 3 = -X (west)
const FACE_DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// the two Bed Wars teams' colours, for their blocks
const TEAM_RGB = [
  { name: '빨간색', wool: [176, 38, 34], terra: [152, 62, 46], glass: [206, 50, 46] },
  { name: '파란색', wool: [44, 70, 190], terra: [66, 78, 150], glass: [56, 92, 220], bed: [[36, 60, 176], [24, 40, 128]] },
];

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
  WOOD_HOE: 305, STONE_HOE: 306, IRON_HOE: 307, DIAMOND_HOE: 308,
  SEEDS: 309, WHEAT: 310, BREAD: 311, CARROT: 312, POTATO: 313, BAKED_POTATO: 314, OAK_DOOR: 315,
  ARMOR: 320,       // + material * 4 + piece (helmet, chestplate, leggings, boots)
  SPAWN_EGG: 340,   // + index in EGG_TYPES
  EMERALD: 360, LAPIS: 361, PAPER: 362, BOOK: 363, ENCHANTED_BOOK: 364, EXP_BOTTLE: 365,
  FEATHER: 366, RAW_CHICKEN: 367, COOKED_CHICKEN: 368, EGG: 369,
  BUCKET: 370, WATER_BUCKET: 371, LAVA_BUCKET: 372, MILK_BUCKET: 373,
  FISHING_ROD: 374, RAW_COD: 375, COOKED_COD: 376, RAW_SALMON: 377, COOKED_SALMON: 378, TROPICAL_FISH: 379, PUFFERFISH: 380,
  BED: 381,
  NETHER_BRICK: 382, QUARTZ: 383, GLOWSTONE_DUST: 384, GOLD_NUGGET: 385, BLAZE_ROD: 386, BLAZE_POWDER: 387,
  GHAST_TEAR: 388, MAGMA_CREAM: 389, NETHER_WART: 390, FIRE_CHARGE: 391,
  ENDER_PEARL: 392, ENDER_EYE: 393, END_CRYSTAL: 394, CHORUS_FRUIT: 395, DRAGON_BREATH: 396,
  MINECART: 397, BOAT: 398,
  PISTOL: 399, BULLET: 400,
  SHIELD: 401,
  // sold in the Bed Wars shop
  POTION_SPEED: 402, POTION_JUMP: 403, POTION_INVIS: 404, MAGIC_MILK: 405, BEDBUG: 406, DREAM_DEFENDER: 407,
  BRIDGE_EGG: 408, POPUP_TOWER: 409, GOLD_PICKAXE: 410, FIREBALL: 411,
};

// armour: points per piece and durability multiplier follow the original game
const ARMOR_MATS = [
  { name: '가죽', color: [150, 84, 44], def: [1, 3, 2, 1], dur: 5, tough: 0, item: I.LEATHER, names: ['가죽 모자', '가죽 튜닉', '가죽 바지', '가죽 장화'] },
  { name: '사슬', color: [150, 150, 158], def: [2, 5, 4, 1], dur: 15, tough: 0, item: null },
  { name: '금', color: [250, 214, 60], def: [2, 5, 3, 1], dur: 7, tough: 0, item: I.GOLD_INGOT },
  { name: '철', color: [216, 216, 220], def: [2, 6, 5, 2], dur: 15, tough: 0, item: I.IRON_INGOT },
  { name: '다이아몬드', color: [84, 228, 218], def: [3, 8, 6, 3], dur: 33, tough: 2, item: I.DIAMOND },
];
const ARMOR_PIECES = [
  { key: 'helmet', name: '투구', mul: 11 }, { key: 'chestplate', name: '흉갑', mul: 16 },
  { key: 'leggings', name: '레깅스', mul: 15 }, { key: 'boots', name: '부츠', mul: 13 },
];
const ARMOR_SLOT_NAMES = ['머리', '몸통', '다리', '발'];

// spawn eggs: mob type, name, shell colour, spot colour
const EGG_TYPES = [
  ['pig', '돼지', [240, 160, 160], [210, 100, 104]], ['cow', '소', [68, 52, 40], [168, 168, 168]],
  ['sheep', '양', [232, 232, 232], [255, 186, 186]], ['zombie', '좀비', [0, 160, 160], [112, 152, 96]],
  ['skeleton', '스켈레톤', [196, 196, 196], [84, 84, 84]], ['spider', '거미', [52, 44, 38], [176, 20, 20]],
  ['villager', '주민', [102, 72, 54], [190, 140, 112]], ['iron_golem', '철 골렘', [214, 206, 196], [110, 150, 80]],
  ['creeper', 'X리퍼', [13, 165, 13], [20, 20, 20]], ['chicken', '닭', [161, 161, 161], [255, 0, 0]],
  ['wolf', '늑대', [215, 211, 211], [206, 175, 136]],
  ['ghast', 'X스트', [249, 249, 249], [188, 188, 188]], ['zombified_piglin', '좀비 X글린', [234, 147, 147], [76, 112, 48]],
  ['piglin', 'X글린', [153, 93, 68], [249, 243, 164]], ['blaze', 'X레이즈', [246, 178, 6], [255, 252, 0]],
  ['magma_cube', 'X그마 큐브', [52, 0, 0], [252, 252, 0]], ['wither_skeleton', 'X더 스켈레톤', [20, 20, 20], [71, 77, 77]],
  ['enderman', 'X더맨', [22, 22, 22], [0, 0, 0]], ['silverfish', '좀벌레', [110, 110, 110], [48, 48, 48]],
  ['mummy', '미라', [214, 198, 150], [120, 96, 62]],
];

const R_NONE = 0, R_CUBE = 1, R_CROSS = 2, R_TORCH = 3, R_FLUID = 4;
const R_CROP = 5, R_FENCE = 6, R_STAIRS = 7, R_DOOR = 8, R_SLAB = 9, R_WTORCH = 10;
const R_BOX = 11, R_BED = 12;   // a box smaller than the cell (chest, enchanting table) / a bed half
const R_PORTAL = 13, R_FIRE = 14; // a portal's glowing pane (axis 0, 1: upright; 2: a flat X더 포탈; 3: a whole gateway cube) / flames
const R_PANE = 15, R_CHORUS = 16;   // iron bars (a thin pane joining its neighbours) / a chorus plant (a stem joining in all six directions)
const R_RAIL = 17;                  // a rail: a flat sheet just above the floor (tilted on a slope)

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
const B_COLH = new Uint8Array(256);     // collision height in 1/16 block (slabs are 8)
const B_DOOR = new Uint8Array(256);     // any door half
const B_LIQ = new Uint8Array(256);      // 1 water, 2 lava (sources, flowing and falling)
const B_FAMT = new Uint8Array(256);     // fluid amount: 8 for a source or falling column, less while it spreads
const B_FLAM = new Uint8Array(256);     // fire spreads to it and burns it away
const B_FACES = [];                     // id -> [6 tile indices] (+X,-X,+Y,-Y,+Z,-Z)
const isWater = b => B_LIQ[b] === 1;
const isLava = b => B_LIQ[b] === 2;
const B_BOX = [];                       // id -> selection box [x0,y0,z0,x1,y1,z1] for shapes smaller than a cube

// rotate a box defined for facing 0 (-Z) about the block's vertical axis to facing f
function rotBox(b, f) {
  const r = (x, z) => (f === 0 ? [x, z] : f === 1 ? [1 - z, x] : f === 2 ? [1 - x, 1 - z] : [z, 1 - x]);
  const p = r(b[0], b[2]), q = r(b[3], b[5]);
  return [Math.min(p[0], q[0]), b[1], Math.min(p[1], q[1]), Math.max(p[0], q[0]), b[4], Math.max(p[1], q[1])];
}
function doorId(f, open, top) { return B.DOOR + f + (open ? 4 : 0) + (top ? 8 : 0); }
// the boxes a shaped block is drawn with
function shapeBoxes(id) {
  const d = BLOCKS[id], f = d.facing || 0;
  switch (d.render) {
    case R_SLAB: return [[0, 0, 0, 1, 0.5, 1]];
    case R_STAIRS: return [[0, 0, 0, 1, 0.5, 1], rotBox([0, 0.5, 0, 1, 1, 0.5], f)];
    case R_DOOR: return [rotBox([0, 0, 0, 1, 1, 3 / 16], d.door.open ? (f + 1) & 3 : f)];
    case R_BOX: return d.boxes || [d.box];
    case R_BED: return [[0, 0, 0, 1, 9 / 16, 1]];
  }
  return null;
}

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
  ore(t, rng, color, bg) {
    (bg || PAINT.stone)(t, rng);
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
PAINT.tntTop = (t, rng, bottom, c) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const ring = (x % 4 === 0 || y % 4 === 0) ? 0.7 : 1;
    t.set(x, y, vary(c || [196, 46, 36], ring * (1 + (rng() - 0.5) * 0.1)));
  }
  if (!bottom) { t.set(7, 7, [60, 60, 60]); t.set(8, 7, [60, 60, 60]); t.set(7, 8, [60, 60, 60]); t.set(8, 8, [90, 90, 90]); }
};
// mega TNT: dark sticks behind a yellow label that says MEGA over TNT, a yellow band around the top
const MEGA_FONT = { M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'], E: ['##', '#.', '##', '#.', '##'], G: ['###', '#..', '#.#', '#.#', '###'], A: ['###', '#.#', '###', '#.#', '#.#'] };
PAINT.megaTntSide = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const label = y >= 2 && y < 15;
    t.set(x, y, label ? vary([250, 204, 44], 1 + (rng() - 0.5) * 0.06) : vary([112, 20, 30], (x % 4 === 3 ? 0.72 : 1) * (1 + (rng() - 0.5) * 0.1)));
  }
  const write = (word, font, cx, cy, c) => {
    for (const ch of word) {
      const g = font[ch];
      g.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === '#') t.set(cx + x, cy + y, c); });
      cx += g[0].length + 1;
    }
  };
  write('MEGA', MEGA_FONT, 0, 3, [178, 24, 20]);
  write('TNT', TNT_FONT, 2, 9, [26, 26, 26]);
};
PAINT.megaTntTop = (t, rng, bottom) => {
  PAINT.tntTop(t, rng, bottom, [112, 20, 30]);
  for (let k = 1; k < 15; k++) for (const [x, y] of [[k, 1], [k, 14], [1, k], [14, k]]) t.set(x, y, vary([250, 204, 44], 1 + (rng() - 0.5) * 0.08));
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

// tilled soil: dark moist rows with furrows
PAINT.farmland = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const furrow = y % 4 === 0 || y % 4 === 3;
    t.set(x, y, vary(furrow ? [70, 46, 28] : [100, 68, 42], 1 + (rng() * 2 - 1) * 0.1));
  }
  for (let k = 0; k < 10; k++) t.set(rng() * 16 | 0, (rng() * 4 | 0) * 4 + 1, [118, 84, 54]);
};
// crops: kind 'wheat' | 'carrots' | 'potatoes', stage 0..3
PAINT.crop = (t, rng, kind, stage) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  const h = [4, 7, 11, 15][stage];
  if (kind === 'wheat') {
    const stem = stage === 3 ? [190, 164, 64] : stage === 2 ? [130, 160, 50] : [70, 150, 40];
    const head = stage === 3 ? [214, 184, 84] : [150, 170, 60];
    for (let k = 0; k < 7; k++) {
      let x = 1 + k * 2 + (rng() < 0.5 ? 0 : 1);
      const hh = h - (rng() * 3 | 0);
      for (let j = 0; j < hh; j++) {
        const y = 15 - j;
        const top = stage >= 2 && j >= hh - 4;
        t.set(x, y, vary(top ? head : stem, 0.85 + rng() * 0.3));
        if (top && j % 2 === 0) t.set(x + 1, y, vary(head, 0.7));
        if (j === 4 && rng() < 0.3) x += rng() < 0.5 ? -1 : 1;
      }
    }
    return;
  }
  const leaf = [62, 150, 42];
  for (let k = 0; k < 5; k++) {
    const x = 1 + k * 3 + (rng() * 2 | 0), hh = h - (rng() * 3 | 0);
    for (let j = 0; j < hh; j++) {
      const y = 15 - j;
      t.set(x, y, vary(leaf, 0.75 + rng() * 0.4));
      if (j > 1 && j % 2 === 0) { t.set(x - 1, y, vary(leaf, 0.7 + rng() * 0.3)); t.set(x + 1, y - 1, vary(leaf, 0.8 + rng() * 0.3)); }
    }
    if (stage === 3) {
      const c = kind === 'carrots' ? [236, 132, 28] : [204, 168, 92];
      t.set(x, 15, vary(c, 0.9)); t.set(x, 14, c);
      if (kind === 'potatoes') { t.set(x + 1, 15, vary(c, 0.8)); t.set(x - 1, 14, vary(c, 0.85)); }
    }
  }
};
PAINT.bookshelf = (t, rng) => {
  PAINT.planks(t, rng);
  const cols = [[150, 40, 36], [44, 70, 150], [40, 120, 60], [150, 110, 40], [90, 50, 110], [120, 60, 30], [200, 190, 160]];
  for (const y0 of [2, 9]) {
    for (let x = 1; x < 15;) {
      const w = 1 + (rng() < 0.7 ? 1 : 0), c = cols[rng() * cols.length | 0], hh = 5 - (rng() < 0.3 ? 1 : 0);
      for (let i = 0; i < w && x < 15; i++, x++) for (let y = y0 + (5 - hh); y < y0 + 5; y++) t.set(x, y, vary(c, (i === 0 ? 1.1 : 0.9) * (0.92 + rng() * 0.12)));
      if (rng() < 0.15) x++;
    }
    for (let x = 0; x < 16; x++) t.set(x, y0 + 5, [90, 64, 36]);
  }
};
PAINT.door = (t, rng, top) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let f = 0.9 + ((x * 7) % 5) / 30 + (rng() - 0.5) * 0.06;
    if (x === 0 || x === 15 || (top && y === 0) || (!top && y === 15)) f = 0.68;
    t.set(x, y, vary([162, 126, 76], f));
  }
  if (top) {
    for (const x0 of [3, 9]) for (let y = 3; y < 9; y++) for (let x = x0; x < x0 + 4; x++) t.set(x, y, [0, 0, 0], 0);
    for (let x = 2; x < 14; x++) { t.set(x, 2, [118, 90, 52]); t.set(x, 9, [118, 90, 52]); }
  } else {
    for (let x = 2; x < 14; x++) { t.set(x, 6, [118, 90, 52]); t.set(x, 12, [118, 90, 52]); }
    t.set(12, 1, [70, 70, 74]); t.set(12, 2, [50, 50, 54]);
  }
};
PAINT.slabTop = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x === 0 || y === 0 || x === 15 || y === 15;
    t.set(x, y, vary([166, 166, 166], (edge ? 0.82 : 1) * (1 + (rng() * 2 - 1) * 0.03)));
  }
};
PAINT.slabSide = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let f = 1 + (rng() * 2 - 1) * 0.04;
    if (y === 8 || y === 0) f = 1.12; else if (y === 7 || y === 15) f = 0.7;
    t.set(x, y, vary([156, 156, 156], f));
  }
};
// chest: the box covers x 1..14 of a face and rows 2..15 of a side (1..14 on top), so the trim is drawn there
const CHEST_WOOD = [168, 118, 54], CHEST_TRIM = [86, 56, 26];
PAINT.chestTop = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x <= 1 || y <= 1 || x >= 14 || y >= 14;
    const f = 0.93 + ((x * 7 + (y >> 2) * 3) % 5) / 40 + (rng() - 0.5) * 0.06;
    t.set(x, y, edge ? vary(CHEST_TRIM, 0.9 + rng() * 0.15) : vary(CHEST_WOOD, f));
  }
};
PAINT.chestSide = (t, rng, front) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let c;
    if (x <= 1 || x >= 14 || y <= 2 || y >= 15) c = vary(CHEST_TRIM, 0.9 + rng() * 0.15);
    else if (y === 7) c = vary(CHEST_TRIM, 0.8);
    else c = vary(CHEST_WOOD, ((y + 1) % 4 === 0 ? 0.84 : 0.97) + (rng() - 0.5) * 0.07);
    t.set(x, y, c);
  }
  if (front) for (let y = 5; y <= 9; y++) for (let x = 7; x <= 8; x++) t.set(x, y, y === 5 || y === 9 ? [64, 64, 70] : [196, 196, 204]);
};
// bed: a red blanket (or c, with darker edges in e), white pillow at the head end (row 0 is the far end of the head half), wooden frame
PAINT.bedTop = (t, rng, head, cloth = [168, 28, 32], edge = [128, 18, 22]) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const pillow = head && y >= 1 && y <= 6 && x >= 2 && x <= 13;
    let c = pillow ? vary([236, 236, 230], (y === 6 ? 0.82 : 0.97) + (rng() - 0.5) * 0.05) : vary(cloth, 0.95 + (rng() - 0.5) * 0.1);
    if (!pillow && (x === 0 || x === 15)) c = vary(edge, 1);
    if (!head && y === 15) c = vary(edge, 1);
    if (!pillow && ((x + y * 3) % 9 === 0)) c = vary(c, 0.88);
    t.set(x, y, c);
  }
};
PAINT.bedSide = (t, rng, cloth = [168, 28, 32]) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let c;
    if (y <= 9) c = vary(cloth, 0.95 + (rng() - 0.5) * 0.1);
    else if (y <= 11) c = vary([232, 232, 226], 0.96 + (rng() - 0.5) * 0.05);
    else c = vary([128, 88, 46], (x <= 2 || x >= 13 ? 0.8 : 1) + (rng() - 0.5) * 0.08);
    t.set(x, y, c);
  }
};
// ----- Bed Wars -----
// blast-proof glass: glass with a frame (and a faint weave) in the team's colour
PAINT.teamGlass = (t, rng, c) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x === 0 || y === 0 || x === 15 || y === 15, inner = x === 1 || y === 1 || x === 14 || y === 14;
    if (edge) t.set(x, y, vary(c, 0.85 + rng() * 0.15));
    else if (inner && (x + y) % 2) t.set(x, y, vary(c, 1.15));
    else if ((x + y === 9 || x + y === 11) && x > 2 && y > 2) t.set(x, y, mix3(c, [255, 255, 255], 0.6));
    else if ((x + y) % 4 === 0 && (x - y + 32) % 4 === 0) t.set(x, y, vary(c, 1.05));
    else t.set(x, y, [0, 0, 0], 0);
  }
};
PAINT.ladder = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const rail = x === 2 || x === 3 || x === 12 || x === 13, rung = y % 4 === 1 || y % 4 === 2;
    if (rail) t.set(x, y, vary([150, 112, 62], (x % 2 ? 0.8 : 1) + (rng() - 0.5) * 0.12));
    else if (rung && x > 0 && x < 15) t.set(x, y, vary([170, 130, 76], (y % 4 === 2 ? 0.72 : 1) + (rng() - 0.5) * 0.1));
    else t.set(x, y, [0, 0, 0], 0);
  }
};
PAINT.sponge = (t, rng) => {
  const n = smooth16(rng, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary([206, 204, 78], 1 + n[y * 16 + x] * 0.12 + (rng() - 0.5) * 0.08));
  for (let k = 0; k < 16; k++) { const x = rng() * 15 | 0, y = rng() * 15 | 0; t.set(x, y, [128, 122, 36]); t.set(x + 1, y, [150, 144, 46]); if (rng() < 0.5) t.set(x, y + 1, [150, 144, 46]); }
};
// an X더 chest: a chest of obsidian with green trim
PAINT.enderChest = (t, rng, side, front) => {
  PAINT.obsidian(t, rng);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x <= 1 || x >= 14 || y >= 15 || (side ? y <= 2 : y <= 1 || y >= 14);
    if (edge) t.set(x, y, vary([38, 58, 60], 0.8 + rng() * 0.3)); else if (side && y === 7) t.set(x, y, [16, 28, 30]);
  }
  if (front) for (let y = 5; y <= 9; y++) for (let x = 7; x <= 8; x++) t.set(x, y, y === 5 || y === 9 ? [20, 90, 76] : [90, 232, 190]);
};
PAINT.mossyCobble = (t, rng) => {
  PAINT.cobble(t, rng);
  const n = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (n[y * 16 + x] < 0.12 && rng() > 0.08) continue;
    t.set(x, y, mix3(t.get(x, y), [72 + rng() * 30, 112 + rng() * 34, 48], 0.72));
  }
};
// monster spawner: a dark iron cage you can see through
PAINT.spawner = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const bar = x % 5 === 0 || y % 5 === 0 || x === 15 || y === 15;
    if (bar) t.set(x, y, vary([44, 52, 66], 0.75 + rng() * 0.55)); else t.set(x, y, [0, 0, 0], 0);
  }
};
PAINT.obsidian = (t, rng) => {
  const n = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary([22, 15, 34], 1 + n[y * 16 + x] * 0.35 + (rng() - 0.5) * 0.25));
  for (let k = 0; k < 12; k++) { const x = rng() * 15 | 0, y = rng() * 15 | 0; t.set(x, y, [70, 46, 104]); t.set(x + 1, y, [52, 34, 80]); }
};
PAINT.enchTop = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x === 0 || y === 0 || x === 15 || y === 15;
    t.set(x, y, edge ? [28, 18, 38] : vary([150, 26, 38], 0.92 + (rng() - 0.5) * 0.12));
  }
  for (const [cx, cy] of [[2, 2], [13, 2], [2, 13], [13, 13]]) {
    t.set(cx, cy, [190, 255, 250]); t.set(cx - 1, cy, [80, 220, 210]); t.set(cx + 1, cy, [80, 220, 210]); t.set(cx, cy - 1, [80, 220, 210]); t.set(cx, cy + 1, [80, 220, 210]);
  }
  for (let i = 4; i < 12; i++) { t.set(i, 4, [110, 16, 26]); t.set(i, 11, [110, 16, 26]); t.set(4, i, [110, 16, 26]); t.set(11, i, [110, 16, 26]); }
};
PAINT.enchSide = (t, rng) => {
  PAINT.obsidian(t, rng);
  for (let y = 4; y <= 7; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary([140, 22, 34], (y === 7 ? 0.7 : 1) + (rng() - 0.5) * 0.12));
  for (const x of [3, 12]) { t.set(x, 5, [80, 220, 210]); t.set(x, 6, [190, 255, 250]); }
};
PAINT.sugarCane = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  for (const x0 of [2, 7, 12]) {
    const off = rng() * 4 | 0;
    for (let y = 0; y < 16; y++) {
      const joint = (y + off) % 5 === 0;
      t.set(x0, y, vary(joint ? [178, 214, 128] : [132, 188, 92], 0.92 + rng() * 0.14));
      t.set(x0 + 1, y, vary(joint ? [150, 190, 104] : [104, 158, 70], 0.92 + rng() * 0.14));
      if (joint && rng() < 0.6) t.set(x0 + (rng() < 0.5 ? -1 : 2), y + 1, [96, 150, 60]);
    }
  }
};

// ----- the Nether -----
const NRACK = [111, 46, 46];
PAINT.netherrack = (t, rng) => {
  const a = smooth16(rng, 4), b = smooth16(rng, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = y * 16 + x;
    t.set(x, y, vary(NRACK, 1 + a[i] * 0.13 + b[i] * 0.1 + (rng() * 2 - 1) * 0.08));
  }
  for (let k = 0; k < 24; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [72, 24, 26]);
  for (let k = 0; k < 12; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, [150, 72, 68]);
};
// animated tiles get no rng (they are repainted every few frames): their noise comes from hashes
PAINT.portal = (t, rng, phase) => {
  const TAU = Math.PI * 2;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const dx = x - 7.5, dy = y - 7.5, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const v = Math.sin(a * 2 + r * 0.8 - phase * TAU * 2) * 0.45 + Math.sin(x * 0.8 - y * 0.6 + phase * TAU * 3) * 0.25 +
      ((hash3i(5, x, y, 0) % 100) / 100 - 0.5) * 0.45;
    const k = clamp(0.5 + v * 0.6, 0, 1);
    t.set(x, y, mix3([66, 8, 150], [196, 110, 255], k), 160 + k * 70);
  }
};
// flames rising from the bottom edge (soul fire burns blue)
PAINT.fire = (t, rng, phase, soul) => {
  const TAU = Math.PI * 2;
  const cols = soul ? [[220, 255, 255], [90, 220, 240], [30, 130, 200]] : [[255, 244, 150], [255, 160, 30], [214, 60, 12]];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const h = 9 + 4 * Math.sin(x * 1.9 + phase * TAU * 2) + 2.5 * Math.sin(x * 0.7 - phase * TAU * 3 + 1) + (hash3i(3, x, 0, 0) % 3);
    const up = 15 - y, k = up / Math.max(1, h);
    const n = (hash3i(9, x, y, Math.floor(phase * 12)) % 100) / 100;
    if (k + n * 0.35 > 1.05) { t.set(x, y, [0, 0, 0], 0); continue; }
    t.set(x, y, k < 0.35 ? cols[0] : k < 0.72 ? cols[1] : cols[2]);
  }
};
PAINT.soulSand = (t, rng) => {
  const a = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary([84, 64, 51], 1 + a[y * 16 + x] * 0.12 + (rng() * 2 - 1) * 0.1));
  // faint faces in the sand
  for (let k = 0; k < 3; k++) {
    const x = 1 + (rng() * 11 | 0), y = 1 + (rng() * 11 | 0), c = [50, 36, 28];
    t.set(x, y, c); t.set(x + 3, y, c); t.set(x + 1, y + 2, c); t.set(x + 2, y + 2, c); t.set(x + 1, y + 3, vary(c, 1.2)); t.set(x + 2, y + 3, vary(c, 1.2));
  }
};
PAINT.soulSoil = (t, rng) => {
  const a = smooth16(rng, 4), b = smooth16(rng, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = y * 16 + x;
    t.set(x, y, vary(b[i] > 0.35 ? [58, 44, 36] : [76, 58, 47], 1 + a[i] * 0.1 + (rng() * 2 - 1) * 0.07));
  }
};
PAINT.glowstone = (t, rng) => {
  const v = voronoi16(rng, 10);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = y * 16 + x;
    const c = v.d2[i] - v.d1[i] < 0.9 ? [146, 98, 48] : mix3([222, 160, 82], [255, 238, 168], clamp(1 - v.d1[i] / 3.5, 0, 1));
    t.set(x, y, vary(c, 0.92 + rng() * 0.16));
  }
};
PAINT.magma = (t, rng) => {
  const v = voronoi16(rng, 9);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = y * 16 + x, e = v.d2[i] - v.d1[i];
    if (e < 1) t.set(x, y, mix3([255, 112, 20], [255, 206, 70], rng()));
    else t.set(x, y, vary(e < 1.8 ? [150, 46, 14] : [74, 26, 16], 0.85 + rng() * 0.3));
  }
};
PAINT.netherBricks = (t, rng) => {
  for (let y = 0; y < 16; y++) {
    const row = y >> 2, off = (row % 2) * 4;
    for (let x = 0; x < 16; x++) {
      if (y % 4 === 3 || (x + off) % 8 === 7) { t.set(x, y, vary([30, 14, 18], 0.9 + rng() * 0.2)); continue; }
      const brick = row * 4 + (((x + off) >> 3) & 3);
      let f = (0.85 + ((brick * 37) % 9) / 26) * (1 + (rng() * 2 - 1) * 0.07);
      if (y % 4 === 0) f *= 1.15;
      t.set(x, y, vary([66, 31, 37], f));
    }
  }
};
PAINT.netherWart = (t, rng, stage) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  const h = [3, 6, 8, 11][stage], blob = [1, 1, 2, 2][stage];
  for (let k = 0; k < 5; k++) {
    const x = 1 + k * 3 + (rng() < 0.5 ? 0 : 1), hh = h - (rng() * 2 | 0);
    for (let j = 0; j < hh; j++) t.set(x, 15 - j, vary([122, 22, 24], 0.85 + rng() * 0.3));
    for (let by = -blob; by <= blob; by++) for (let bx = -blob; bx <= blob; bx++) {
      if (Math.abs(bx) + Math.abs(by) > blob + (stage === 3 ? 1 : 0)) continue;
      t.set(x + bx, 15 - hh + by, vary(stage === 3 ? [196, 44, 40] : [160, 34, 34], 0.85 + rng() * 0.3));
    }
  }
};
PAINT.quartz = (t, rng, side) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let f = 1 + (rng() * 2 - 1) * 0.025;
    if (!side && (x === 0 || y === 0 || x === 15 || y === 15)) f *= 0.93;
    if (side && (y === 0 || y === 15)) f *= 0.92;
    t.set(x, y, vary([236, 230, 222], f));
  }
};
PAINT.nylium = (t, rng, c) => {
  const a = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary(c, 1 + a[y * 16 + x] * 0.14 + (rng() * 2 - 1) * 0.12));
  for (let k = 0; k < 14; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, vary(c, 1.3));
};
PAINT.nyliumSide = (t, rng, c) => {
  PAINT.netherrack(t, rng);
  for (let x = 0; x < 16; x++) {
    const d = 3 + (rng() < 0.5 ? 1 : 0) + (rng() < 0.3 ? 2 : 0);
    for (let y = 0; y < d; y++) t.set(x, y, vary(c, 0.9 + rng() * 0.25));
  }
};
PAINT.stem = (t, rng, c, streak) => {
  const colF = [];
  for (let x = 0; x < 16; x++) colF.push(0.85 + rng() * 0.3);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let col = vary(c, colF[x] * (1 + (rng() * 2 - 1) * 0.06));
    if ((x * 5 + (y >> 2) * 3) % 7 === 0 && rng() < 0.7) col = vary(streak, 0.85 + rng() * 0.3);
    t.set(x, y, col);
  }
};
PAINT.stemTop = (t, rng, c, inner) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x === 0 || y === 0 || x === 15 || y === 15;
    const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    t.set(x, y, edge ? vary(c, 0.9 + rng() * 0.2) : vary(inner, (Math.floor(d) % 2 ? 0.88 : 1) * (0.95 + rng() * 0.1)));
  }
};
PAINT.wartBlock = (t, rng, c) => {
  const a = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary(c, 1 + a[y * 16 + x] * 0.16 + (rng() * 2 - 1) * 0.12));
  for (let k = 0; k < 16; k++) t.set(rng() * 16 | 0, rng() * 16 | 0, vary(c, 0.7));
};
PAINT.shroomlight = (t, rng) => {
  const v = voronoi16(rng, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = y * 16 + x;
    t.set(x, y, v.d2[i] - v.d1[i] < 0.8 ? vary([214, 112, 52], 0.95 + rng() * 0.1) : mix3([244, 152, 72], [255, 226, 150], clamp(1 - v.d1[i] / 4, 0, 1)));
  }
};
PAINT.roots = (t, rng, c) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  for (let k = 0; k < 9; k++) {
    let x = 2 + rng() * 12;
    const h = 5 + (rng() * 9 | 0), lean = (rng() - 0.5) * 0.5;
    for (let j = 0; j < h; j++) { t.set(x | 0, 15 - j, vary(c, 0.8 + rng() * 0.4 + j * 0.02)); x += lean; }
  }
};
PAINT.fungus = (t, rng, cap, dot) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  for (let y = 9; y < 16; y++) { t.set(7, y, [206, 132, 70]); t.set(8, y, [170, 102, 52]); }
  for (let y = 5; y < 9; y++) {
    const w = y === 5 ? 2 : y === 6 ? 3 : 4;
    for (let x = 8 - w; x < 8 + w; x++) t.set(x, y, vary(cap, 0.85 + rng() * 0.25 - (y === 8 ? 0.2 : 0)));
  }
  t.set(6, 6, dot); t.set(9, 7, dot); t.set(5, 8, dot);
};

// ----- the End and strongholds -----
const ENDSTONE = [219, 222, 160];
PAINT.endStone = (t, rng) => {
  const a = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, vary(ENDSTONE, 1 + a[y * 16 + x] * 0.06 + (rng() * 2 - 1) * 0.045));
  // pits with a shadow on their upper edge
  for (let k = 0; k < 9; k++) {
    const x = rng() * 15 | 0, y = 1 + (rng() * 14 | 0);
    t.set(x, y, [176, 176, 120]); if (rng() < 0.6) t.set(x + 1, y, [190, 192, 134]);
    t.set(x, y - 1, [232, 236, 184]);
  }
};
// an X더 포탈 틀 seen from above: teal blocks round a socket, empty or holding an eye
PAINT.endFrameTop = (t, rng, eye) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x === 0 || y === 0 || x === 15 || y === 15;
    const tile = ((x >> 2) + (y >> 2)) % 2;
    t.set(x, y, edge ? vary([40, 84, 72], 0.9 + rng() * 0.15) : vary(tile ? [70, 128, 110] : [58, 112, 96], 0.94 + rng() * 0.12));
  }
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 4) continue;
    if (!eye) { t.set(x, y, d > 3 ? [30, 62, 54] : [14, 32, 28]); continue; }
    t.set(x, y, d > 3 ? [26, 92, 58] : d > 1.7 ? vary([62, 168, 96], 0.9 + rng() * 0.2) : [12, 22, 16]);
  }
  if (eye) { t.set(6, 6, [200, 255, 210]); t.set(7, 6, [150, 230, 170]); }
};
// rows 0..2 (cols 4..11) are the sides of the eye sitting on top; the frame itself shows rows 3..15:
// a teal rim over end stone
PAINT.endFrameSide = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (y < 3) { t.set(x, y, x >= 4 && x < 12 ? vary(y === 0 ? [70, 170, 100] : [30, 100, 62], 0.9 + rng() * 0.2) : [0, 0, 0], x >= 4 && x < 12 ? 255 : 0); continue; }
    if (y < 7) t.set(x, y, vary(y === 3 ? [86, 148, 128] : [58, 112, 96], 0.9 + rng() * 0.15));
    else t.set(x, y, vary(ENDSTONE, (y === 7 ? 0.82 : 1) * (0.94 + rng() * 0.1)));
  }
  for (const x of [3, 12]) for (let y = 3; y < 7; y++) t.set(x, y, [36, 74, 64]);
};
// the X더 포탈: a black void with drifting specks of colour, in three layers moving at different speeds
PAINT.endPortal = (t, rng, phase) => {
  const cols = [[52, 190, 170], [70, 210, 100], [150, 96, 230], [210, 240, 255]];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [6 + (hash3i(7, x, y, 0) % 6), 9, 16 + (hash3i(8, x, y, 0) % 8)]);
  for (let layer = 0; layer < 3; layer++) {
    const sx = Math.floor(phase * 16 * (layer + 1)), sy = Math.floor(phase * 16 * (3 - layer) * 0.5);
    for (let k = 0; k < 7; k++) {
      const h = hash3i(40 + layer, k, 0, 0);
      const x = (h % 16 + sx) & 15, y = ((h >>> 8) % 16 + sy) & 15;
      t.set(x, y, cols[(h >>> 16) % 4]);
    }
  }
};
PAINT.dragonEgg = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const r = rng();
    t.set(x, y, r < 0.06 ? [120, 50, 160] : r < 0.16 ? [62, 22, 82] : vary([14, 8, 18], 0.8 + rng() * 0.5));
  }
};
// stone bricks overgrown with moss / split by cracks
PAINT.mossyStoneBricks = (t, rng) => {
  PAINT.stoneBricks(t, rng);
  const n = smooth16(rng, 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (n[y * 16 + x] < 0.1 && rng() > 0.1) continue;
    t.set(x, y, mix3(t.get(x, y), [76 + rng() * 26, 116 + rng() * 30, 52], 0.7));
  }
};
PAINT.crackedStoneBricks = (t, rng) => {
  PAINT.stoneBricks(t, rng);
  for (let k = 0; k < 4; k++) {
    let x = rng() * 16 | 0, y = rng() * 16 | 0;
    for (let j = 0; j < 7; j++) {
      t.set(x, y, [70, 70, 70]);
      x = (x + (rng() < 0.5 ? 1 : 0)) & 15; y = (y + (rng() < 0.7 ? 1 : 0)) & 15;
    }
  }
};
// iron bars: four rods you can see between
PAINT.ironBars = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const m = x % 4;
    if (m === 1) t.set(x, y, [196, 196, 200]); else if (m === 2) t.set(x, y, [120, 120, 126]); else t.set(x, y, [0, 0, 0], 0);
  }
  for (const y of [0, 15]) for (let x = 0; x < 16; x++) t.set(x, y, [150, 150, 156]);
};
PAINT.cobweb = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  const c = [232, 232, 236];
  for (let k = 0; k < 16; k++) { t.set(k, k, c); t.set(15 - k, k, c); t.set(7, k, c); t.set(k, 8, c); }
  for (const r of [3, 6]) for (let a = 0; a < 24; a++) {
    const ang = a / 24 * Math.PI * 2;
    if (rng() < 0.85) t.set(Math.round(7.5 + Math.cos(ang) * r), Math.round(7.5 + Math.sin(ang) * r), vary(c, 0.85));
  }
};
PAINT.chorusPlant = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let c = vary([104, 72, 110], 0.9 + rng() * 0.2);
    if ((x + y * 3) % 7 === 0) c = vary([70, 46, 78], 1);
    else if (rng() < 0.08) c = [168, 128, 170];
    t.set(x, y, c);
  }
};
PAINT.chorusFlower = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x === 0 || y === 0 || x === 15 || y === 15;
    const petal = Math.abs(x - 7.5) < 2.5 || Math.abs(y - 7.5) < 2.5;
    t.set(x, y, edge ? [110, 76, 118] : petal ? vary([196, 156, 200], 0.92 + rng() * 0.12) : vary([150, 106, 156], 0.92 + rng() * 0.12));
  }
  for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) t.set(x, y, [232, 214, 236]);
};
// ----- deserts and mines -----
const CACTUS_G = [72, 128, 46];
PAINT.cactusSide = (t, rng) => {
  // ribs running up and down, tufts of pale spines on them
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const rib = x % 4 === 1, groove = x % 4 === 3;
    t.set(x, y, vary(CACTUS_G, (rib ? 1.18 : groove ? 0.72 : 0.95) + (rng() * 2 - 1) * 0.05));
  }
  for (let k = 0; k < 9; k++) {
    const x = 1 + 4 * (rng() * 4 | 0), y = 1 + (rng() * 14 | 0);
    t.set(x, y, [228, 226, 190]); t.set(x + (rng() < 0.5 ? 1 : -1), y - 1, [196, 192, 150]);
  }
};
PAINT.cactusTop = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    const f = d > 6 ? 0.78 : d > 5 ? 1.12 : d < 2 ? 1.2 : 1;
    t.set(x, y, vary(CACTUS_G, f + (rng() * 2 - 1) * 0.05));
  }
  for (const [x, y] of [[4, 4], [11, 4], [4, 11], [11, 11], [7, 2], [2, 8], [13, 7], [8, 13]]) t.set(x, y, [228, 226, 190]);
};
PAINT.cactusBottom = (t, rng) => PAINT.noise(t, rng, [150, 176, 110], 0.05);
PAINT.deadBush = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  // a dry stem from the ground, splitting into thin twigs
  const twig = (x, y, dx, len, depth) => {
    for (let j = 0; j < len; j++) {
      t.set(Math.round(x), y, vary([118, 82, 42], 0.8 + rng() * 0.4));
      x += dx; y--;
      if (y < 1 || x < 0 || x > 15) return;
      if (depth < 3 && rng() < 0.22) twig(x, y, dx + (rng() < 0.5 ? -0.6 : 0.6), 2 + (rng() * 4 | 0), depth + 1);
    }
  };
  twig(7, 15, 0, 3, 0);
  twig(7, 12, -0.5, 7, 1); twig(8, 12, 0.5, 7, 1); twig(7, 12, 0, 8, 1);
};
const SANDSTONE_C = [214, 199, 146];
PAINT.cutSandstone = (t, rng) => {
  // two smooth slabs with a groove between, lit along their top edges
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let f = 1 + (rng() * 2 - 1) * 0.03;
    if (y === 7 || y === 15) f = 0.8; else if (y === 0 || y === 8) f = 1.08;
    if (x === 0) f *= 1.04; else if (x === 15) f *= 0.92;
    t.set(x, y, vary(SANDSTONE_C, f));
  }
};
PAINT.chiseledSandstone = (t, rng) => {
  // a frame, and a sun carved in the middle: a ring with eight rays
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let f = 1 + (rng() * 2 - 1) * 0.03;
    if (x === 0 || y === 0) f = 1.1; else if (x === 15 || y === 15) f = 0.78;
    else if (x === 1 || y === 1 || x === 14 || y === 14) f = 0.86;
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 2.2 && d < 3.4) f = 0.72;
    else if (d <= 1.4) f = 0.8;
    else if (d > 4.2 && d < 6.2 && x > 1 && x < 14 && y > 1 && y < 14) {
      const a = Math.atan2(y - 7.5, x - 7.5) / (Math.PI / 4);
      if (Math.abs(a - Math.round(a)) < 0.16) f = 0.74;
    }
    t.set(x, y, vary(SANDSTONE_C, f));
  }
};
// rails: two iron bars on wooden ties, the bars along the tile's columns (alongX: along its rows)
PAINT.rail = (t, rng, alongX) => {
  const put = (x, y, c) => (alongX ? t.set(y, x, c) : t.set(x, y, c));
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  for (let y = 0; y < 16; y++) {
    if (y % 4 === 1 || y % 4 === 2) for (let x = 1; x < 15; x++) put(x, y, vary([116, 84, 50], (y % 4 === 1 ? 1.08 : 0.86) + (rng() * 2 - 1) * 0.05));
    put(2, y, [168, 168, 174]); put(3, y, [118, 118, 124]); put(12, y, [168, 168, 174]); put(13, y, [118, 118, 124]);
  }
};

// a rail bending from the tile's top edge (north) round to its right edge (east): the bars and ties follow a quarter
// circle about the top right corner
PAINT.railCorner = (t, rng) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    t.set(x, y, [0, 0, 0], 0);
    const cx = x + 0.5, cy = y + 0.5, d = Math.hypot(16 - cx, cy), a = Math.atan2(cy, 16 - cx);
    if (d < 1.6 || d > 14.6) continue;
    const k = (a / (Math.PI / 2)) * 4.6;   // ties across the track every so often
    const kf = k - Math.floor(k);
    if (kf > 0.2 && kf < 0.62) t.set(x, y, vary([116, 84, 50], (kf < 0.4 ? 1.08 : 0.86) + (rng() * 2 - 1) * 0.05));
  }
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(15.5 - x, y + 0.5);
    for (const r of [3, 13]) {
      if (d >= r - 0.5 && d < r + 0.5) t.set(x, y, [168, 168, 174]);
      else if (d >= r + 0.5 && d < r + 1.4) t.set(x, y, [118, 118, 124]);
    }
  }
};
// a rail that speeds carts up: gold bars, dark ties, and a line down the middle that glows red while it's switched on
PAINT.poweredRail = (t, rng, on) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, [0, 0, 0], 0);
  for (let y = 0; y < 16; y++) {
    if (y % 4 === 1 || y % 4 === 2) for (let x = 1; x < 15; x++) t.set(x, y, vary([84, 60, 38], (y % 4 === 1 ? 1.08 : 0.86) + (rng() * 2 - 1) * 0.05));
    t.set(2, y, [252, 222, 90]); t.set(3, y, [190, 146, 34]); t.set(12, y, [252, 222, 90]); t.set(13, y, [190, 146, 34]);
    const c = on ? (y % 2 ? [236, 52, 30] : [255, 104, 64]) : (y % 2 ? [88, 30, 26] : [110, 40, 34]);
    if (y % 4 !== 0) { t.set(7, y, c); t.set(8, y, vary(c, 0.8)); }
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
  addTile('farmland', PAINT.farmland);
  for (const kind of ['wheat', 'carrots', 'potatoes']) for (let s = 0; s < 4; s++) addTile(kind + s, (t, r) => PAINT.crop(t, r, kind, s));
  addTile('bookshelf', PAINT.bookshelf);
  addTile('door_top', (t, r) => PAINT.door(t, r, true));
  addTile('door_bottom', (t, r) => PAINT.door(t, r, false));
  addTile('slab_top', PAINT.slabTop);
  addTile('slab_side', PAINT.slabSide);
  addTile('chest_top', PAINT.chestTop);
  addTile('chest_side', (t, r) => PAINT.chestSide(t, r, false));
  addTile('chest_front', (t, r) => PAINT.chestSide(t, r, true));
  addTile('bed_head_top', (t, r) => PAINT.bedTop(t, r, true));
  addTile('bed_foot_top', (t, r) => PAINT.bedTop(t, r, false));
  addTile('bed_side', (t, r) => PAINT.bedSide(t, r));
  addTile('mossy_cobble', PAINT.mossyCobble);
  addTile('spawner', PAINT.spawner);
  addTile('obsidian', PAINT.obsidian);
  addTile('ench_top', PAINT.enchTop);
  addTile('ench_side', PAINT.enchSide);
  addTile('sugar_cane', PAINT.sugarCane);
  addTile('emerald_ore', (t, r) => PAINT.ore(t, r, [64, 220, 116]));
  addTile('lapis_ore', (t, r) => PAINT.ore(t, r, [36, 76, 196]));
  addTile('emerald_block', (t, r) => PAINT.metal(t, r, [72, 206, 112]));
  addTile('lapis_block', (t, r) => PAINT.metal(t, r, [38, 68, 172]));
  // the Nether
  addTile('netherrack', PAINT.netherrack);
  addTile('portal', PAINT.portal, true);
  addTile('fire', (t, r, ph) => PAINT.fire(t, r, ph, false), true);
  addTile('soul_fire', (t, r, ph) => PAINT.fire(t, r, ph, true), true);
  addTile('soul_sand', PAINT.soulSand);
  addTile('soul_soil', PAINT.soulSoil);
  addTile('glowstone', PAINT.glowstone);
  addTile('quartz_ore', (t, r) => PAINT.ore(t, r, [236, 228, 218], PAINT.netherrack));
  addTile('nether_gold_ore', (t, r) => PAINT.ore(t, r, [252, 210, 64], PAINT.netherrack));
  addTile('magma', PAINT.magma);
  addTile('nether_bricks', PAINT.netherBricks);
  for (let s = 0; s < 4; s++) addTile('nether_wart' + s, (t, r) => PAINT.netherWart(t, r, s));
  addTile('quartz_top', (t, r) => PAINT.quartz(t, r, false));
  addTile('quartz_side', (t, r) => PAINT.quartz(t, r, true));
  const CRIM = [148, 20, 22], WARP = [22, 122, 112];
  addTile('crimson_nylium', (t, r) => PAINT.nylium(t, r, CRIM));
  addTile('crimson_nylium_side', (t, r) => PAINT.nyliumSide(t, r, CRIM));
  addTile('warped_nylium', (t, r) => PAINT.nylium(t, r, WARP));
  addTile('warped_nylium_side', (t, r) => PAINT.nyliumSide(t, r, WARP));
  addTile('crimson_stem', (t, r) => PAINT.stem(t, r, [98, 36, 52], [170, 40, 50]));
  addTile('crimson_stem_top', (t, r) => PAINT.stemTop(t, r, [98, 36, 52], [134, 60, 84]));
  addTile('warped_stem', (t, r) => PAINT.stem(t, r, [56, 52, 74], [40, 164, 150]));
  addTile('warped_stem_top', (t, r) => PAINT.stemTop(t, r, [56, 52, 74], [58, 130, 122]));
  addTile('wart_block', (t, r) => PAINT.wartBlock(t, r, [124, 14, 14]));
  addTile('warped_wart', (t, r) => PAINT.wartBlock(t, r, [22, 120, 118]));
  addTile('shroomlight', PAINT.shroomlight);
  addTile('crimson_roots', (t, r) => PAINT.roots(t, r, [150, 22, 40]));
  addTile('warped_roots', (t, r) => PAINT.roots(t, r, [24, 160, 140]));
  addTile('crimson_fungus', (t, r) => PAINT.fungus(t, r, [170, 30, 30], [250, 200, 60]));
  addTile('warped_fungus', (t, r) => PAINT.fungus(t, r, [24, 140, 122], [244, 124, 40]));
  addTile('crimson_planks', (t, r) => PAINT.planks(t, r, [112, 52, 78]));
  addTile('warped_planks', (t, r) => PAINT.planks(t, r, [44, 108, 100]));
  // the End and strongholds
  addTile('end_stone', PAINT.endStone);
  addTile('end_frame_top', (t, r) => PAINT.endFrameTop(t, r, false));
  addTile('end_frame_top_eye', (t, r) => PAINT.endFrameTop(t, r, true));
  addTile('end_frame_side', PAINT.endFrameSide);
  addTile('end_portal', PAINT.endPortal, true);
  addTile('dragon_egg', PAINT.dragonEgg);
  addTile('mossy_stone_bricks', PAINT.mossyStoneBricks);
  addTile('cracked_stone_bricks', PAINT.crackedStoneBricks);
  addTile('iron_bars', PAINT.ironBars);
  addTile('cobweb', PAINT.cobweb);
  addTile('chorus_plant', PAINT.chorusPlant);
  addTile('chorus_flower', PAINT.chorusFlower);
  addTile('cactus_side', PAINT.cactusSide);
  addTile('cactus_top', PAINT.cactusTop);
  addTile('cactus_bottom', PAINT.cactusBottom);
  addTile('dead_bush', PAINT.deadBush);
  addTile('cut_sandstone', PAINT.cutSandstone);
  addTile('chiseled_sandstone', PAINT.chiseledSandstone);
  addTile('rail_z', (t, r) => PAINT.rail(t, r, false));
  addTile('rail_x', (t, r) => PAINT.rail(t, r, true));
  addTile('rail_corner', PAINT.railCorner);
  addTile('powered_rail_on', (t, r) => PAINT.poweredRail(t, r, true));
  addTile('powered_rail_off', (t, r) => PAINT.poweredRail(t, r, false));
  addTile('mega_tnt_side', PAINT.megaTntSide);
  addTile('mega_tnt_top', (t, r) => PAINT.megaTntTop(t, r, false));
  addTile('mega_tnt_bottom', (t, r) => PAINT.megaTntTop(t, r, true));
  TEAM_RGB.forEach(({ wool, terra, glass, bed }, k) => {
    addTile('team_wool_' + k, (t, r) => PAINT.wool(t, r, wool));
    addTile('team_terra_' + k, (t, r) => PAINT.noise(t, r, terra, 0.06));
    addTile('team_glass_' + k, (t, r) => PAINT.teamGlass(t, r, glass));
    if (!bed) return;   // (the red team's bed is the ordinary one)
    addTile('team_bed_head_' + k, (t, r) => PAINT.bedTop(t, r, true, bed[0], bed[1]));
    addTile('team_bed_foot_' + k, (t, r) => PAINT.bedTop(t, r, false, bed[0], bed[1]));
    addTile('team_bed_side_' + k, (t, r) => PAINT.bedSide(t, r, bed[0]));
  });
  addTile('ladder', PAINT.ladder);
  addTile('sponge', PAINT.sponge);
  addTile('ender_chest_top', (t, r) => PAINT.enderChest(t, r, false, false));
  addTile('ender_chest_side', (t, r) => PAINT.enderChest(t, r, true, false));
  addTile('ender_chest_front', (t, r) => PAINT.enderChest(t, r, true, true));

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
  const waterProps = { tiles: 'water', render: R_FLUID, solid: false, opaque: false, hardness: -1, trans: true, cullSelf: true, fluid: true, atten: 2, mat: 'water', drop: null, blast: 100 };
  const lavaProps = { tiles: 'lava', render: R_FLUID, solid: false, opaque: false, hardness: -1, cullSelf: true, fluid: true, light: 15, mat: 'lava', drop: null, blast: 100 };
  defBlock(B.WATER, '물', Object.assign({ liq: { kind: 1, amount: 8, source: true } }, waterProps));
  defBlock(B.LAVA, '용암', Object.assign({ liq: { kind: 2, amount: 8, source: true } }, lavaProps));
  for (let l = 1; l <= 7; l++) defBlock(B.WATER_FLOW + l - 1, '흐르는 물', Object.assign({ liq: { kind: 1, amount: 8 - l, level: l }, hidden: true }, waterProps));
  defBlock(B.WATER_FALL, '흐르는 물', Object.assign({ liq: { kind: 1, amount: 8, falling: true }, hidden: true }, waterProps));
  for (let l = 1; l <= 3; l++) defBlock(B.LAVA_FLOW + l - 1, '흐르는 용암', Object.assign({ liq: { kind: 2, amount: 8 - 2 * l, level: l }, hidden: true }, lavaProps));
  defBlock(B.LAVA_FALL, '흐르는 용암', Object.assign({ liq: { kind: 2, amount: 8, falling: true }, hidden: true }, lavaProps));
  defBlock(B.BEDROCK, '기반암', { tiles: 'bedrock', hardness: -1, drop: null });
  defBlock(B.SNOW, '눈 블록', { tiles: 'snow', hardness: 0.2, tool: 'shovel', mat: 'snow' });
  defBlock(B.CLAY, '점토', { tiles: 'clay', hardness: 0.6, tool: 'shovel', mat: 'dirt' });
  defBlock(B.CRAFTING_TABLE, '작업대', { tiles: { top: 'ct_top', bottom: 'planks', side: 'ct_side' }, hardness: 2.5, tool: 'axe', mat: 'wood' });
  defBlock(B.FURNACE, '화로', { tiles: { top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'furnace_front' }, hardness: 3.5, tool: 'pickaxe', tier: 1, needsTool: true });
  // fluidBreaks: flowing water or lava washes it away (dropping it)
  defBlock(B.TORCH, '횃불', { tiles: 'torch', render: R_TORCH, solid: false, opaque: false, hardness: 0, light: 14, mat: 'wood', needsSupport: true, cutout: true, fluidBreaks: true });
  defBlock(B.TALL_GRASS, '풀', { tiles: 'tall_grass', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', replaceable: true, drop: null, needsSupport: true, fluidBreaks: true });
  defBlock(B.FLOWER_RED, '빨간 꽃', { tiles: 'flower_red', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, fluidBreaks: true });
  defBlock(B.FLOWER_YELLOW, '노란 꽃', { tiles: 'flower_yellow', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, fluidBreaks: true });
  defBlock(B.MUSHROOM_RED, '빨간 버섯', { tiles: 'mushroom_red', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, fluidBreaks: true });
  defBlock(B.MUSHROOM_BROWN, '갈색 버섯', { tiles: 'mushroom_brown', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, fluidBreaks: true });
  defBlock(B.SANDSTONE, '사암', { tiles: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'sandstone_side' }, hardness: 0.8, tool: 'pickaxe', tier: 1, needsTool: true });
  defBlock(B.IRON_BLOCK, '철 블록', { tiles: 'iron_block', hardness: 5, tool: 'pickaxe', tier: 2, needsTool: true, mat: 'metal' });
  defBlock(B.GOLD_BLOCK, '금 블록', { tiles: 'gold_block', hardness: 3, tool: 'pickaxe', tier: 3, needsTool: true, mat: 'metal' });
  defBlock(B.DIAMOND_BLOCK, '다이아몬드 블록', { tiles: 'diamond_block', hardness: 5, tool: 'pickaxe', tier: 3, needsTool: true, mat: 'metal' });
  defBlock(B.STONE_BRICKS, '석재 벽돌', { tiles: 'stone_bricks', hardness: 1.5, tool: 'pickaxe', tier: 1, needsTool: true });
  for (const w of WOOL_COLORS) defBlock(w.id, w.name, { tiles: 'wool_' + w.id, hardness: 0.8, tool: 'shears', mat: 'cloth' });
  // tnt: the power it explodes with. How far a blast breaks blocks and hurts, and how hard, all grow in step with it,
  // so the mega TNT's 6 is half as much again as the 4 of plain TNT
  defBlock(B.TNT, 'TNT', { tiles: { top: 'tnt_top', bottom: 'tnt_bottom', side: 'tnt_side' }, hardness: 0, mat: 'grass', blast: 0, tnt: 4 });
  defBlock(B.MEGA_TNT, '메가 TNT', { tiles: { top: 'mega_tnt_top', bottom: 'mega_tnt_bottom', side: 'mega_tnt_side' }, hardness: 0, mat: 'grass', blast: 0, tnt: 6 });
  defBlock(B.FURNACE_LIT, '화로 (불 붙음)', { tiles: { top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'furnace_front_lit' }, hardness: 3.5, tool: 'pickaxe', tier: 1, needsTool: true, drop: B.FURNACE, light: 13, hidden: true, blast: 3.5 });
  defBlock(B.FARMLAND, '경작지', { tiles: { top: 'farmland', bottom: 'dirt', side: 'dirt' }, hardness: 0.6, tool: 'shovel', mat: 'dirt', drop: B.DIRT, blast: 0.6 });
  const crops = [[B.WHEAT0, '밀', 'wheat', I.SEEDS], [B.CARROTS0, '당근', 'carrots', I.CARROT], [B.POTATOES0, '감자', 'potatoes', I.POTATO]];
  for (const [base, name, tile, seed] of crops) for (let s = 0; s < 4; s++) {
    defBlock(base + s, name, { tiles: tile + s, render: R_CROP, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, drop: null, hidden: true, crop: { base, stage: s, seed }, pick: seed, cutout: true, tick: true, fluidBreaks: true });
  }
  defBlock(B.BOOKSHELF, '책장', { tiles: { top: 'planks', bottom: 'planks', side: 'bookshelf' }, hardness: 1.5, tool: 'axe', mat: 'wood', blast: 1.5 });
  defBlock(B.FENCE, '나무 울타리', { tiles: 'planks', render: R_FENCE, opaque: false, hardness: 2, tool: 'axe', mat: 'wood', blast: 3 });
  for (let f = 0; f < 4; f++) {
    defBlock(B.OAK_STAIRS + f, '나무 계단', { tiles: 'planks', render: R_STAIRS, opaque: false, hardness: 2, tool: 'axe', mat: 'wood', facing: f, drop: B.OAK_STAIRS, pick: B.OAK_STAIRS, hidden: f > 0, blast: 3 });
    defBlock(B.COBBLE_STAIRS + f, '조약돌 계단', { tiles: 'cobble', render: R_STAIRS, opaque: false, hardness: 2, tool: 'pickaxe', tier: 1, needsTool: true, facing: f, drop: B.COBBLE_STAIRS, pick: B.COBBLE_STAIRS, hidden: f > 0, blast: 6 });
    defBlock(B.WALL_TORCH + f, '횃불', { tiles: 'torch', render: R_WTORCH, solid: false, opaque: false, hardness: 0, light: 14, mat: 'wood', cutout: true, facing: f, drop: B.TORCH, pick: B.TORCH, hidden: true, fluidBreaks: true });
    defBlock(B.CHEST + f, '상자', {
      tiles: { top: 'chest_top', bottom: 'chest_top', side: 'chest_side', front: 'chest_front' }, render: R_BOX, box: [1 / 16, 0, 1 / 16, 15 / 16, 14 / 16, 15 / 16],
      opaque: false, hardness: 2.5, tool: 'axe', mat: 'wood', facing: f, drop: B.CHEST, pick: B.CHEST, hidden: f > 0, colH: 14, blast: 2.5, container: 'chest',
    });
    for (let h = 0; h < 2; h++) {
      defBlock(B.BED + f + h * 4, '침대', {
        tiles: { top: h ? 'bed_head_top' : 'bed_foot_top', bottom: 'planks', side: 'bed_side' }, render: R_BED, opaque: false, hardness: 0.2,
        mat: 'cloth', facing: f, bed: { head: h }, drop: null, pick: I.BED, hidden: true, colH: 9, blast: 0.2,
      });
    }
  }
  for (let k = 0; k < 16; k++) {
    const open = (k >> 2) & 1, top = (k >> 3) & 1;
    defBlock(B.DOOR + k, '참나무 문', { tiles: top ? 'door_top' : 'door_bottom', render: R_DOOR, opaque: false, solid: !open, cutout: true, hardness: 3, tool: 'axe', mat: 'wood', facing: k & 3, door: { open, top }, needsSupport: true, drop: null, pick: I.OAK_DOOR, hidden: true, blast: 3 });
  }
  defBlock(B.STONE_SLAB, '돌 반 블록', { tiles: { top: 'slab_top', bottom: 'slab_top', side: 'slab_side' }, render: R_SLAB, opaque: false, hardness: 2, tool: 'pickaxe', tier: 1, needsTool: true, colH: 8, blast: 6 });
  defBlock(B.MOSSY_COBBLE, '이끼 낀 조약돌', { tiles: 'mossy_cobble', hardness: 2, tool: 'pickaxe', tier: 1, needsTool: true, blast: 6 });
  SPAWNER_MOBS.forEach((m, k) => defBlock(B.SPAWNER + k, `몬스터 스포너 (${['좀비', '스켈레톤', '거미'][k]})`, {
    tiles: 'spawner', opaque: false, cutout: true, hardness: 5, tool: 'pickaxe', tier: 1, needsTool: true, mat: 'metal', drop: null, spawner: m, tick: true, blast: 5, xp: [15, 43],
  }));
  // tier: 4 = only a diamond pickaxe can mine it
  defBlock(B.OBSIDIAN, '흑요석', { tiles: 'obsidian', hardness: 50, tool: 'pickaxe', tier: 4, needsTool: true, blast: 1200 });
  defBlock(B.ENCHANT_TABLE, '마법 부여대', {
    tiles: { top: 'ench_top', bottom: 'obsidian', side: 'ench_side' }, render: R_BOX, box: [0, 0, 0, 1, 0.75, 1], opaque: false,
    hardness: 5, tool: 'pickaxe', tier: 1, needsTool: true, light: 7, colH: 12, blast: 1200, tick: true,
  });
  defBlock(B.SUGAR_CANE, '사탕수수', { tiles: 'sugar_cane', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, tick: true, cutout: true });
  defBlock(B.EMERALD_ORE, '에메랄드 광석', { tiles: 'emerald_ore', hardness: 3, tool: 'pickaxe', tier: 3, needsTool: true, drop: I.EMERALD, xp: [3, 7], fortune: true, silk: true, blast: 3 });
  defBlock(B.LAPIS_ORE, '청금석 광석', { tiles: 'lapis_ore', hardness: 3, tool: 'pickaxe', tier: 2, needsTool: true, drop: I.LAPIS, dropN: [4, 9], xp: [2, 5], fortune: true, silk: true, blast: 3 });
  defBlock(B.EMERALD_BLOCK, '에메랄드 블록', { tiles: 'emerald_block', hardness: 5, tool: 'pickaxe', tier: 3, needsTool: true, mat: 'metal', blast: 6 });
  defBlock(B.LAPIS_BLOCK, '청금석 블록', { tiles: 'lapis_block', hardness: 3, tool: 'pickaxe', tier: 2, needsTool: true, blast: 3 });
  // ----- the Nether -----
  const pick1 = { tool: 'pickaxe', tier: 1, needsTool: true };
  defBlock(B.NETHERRACK, 'X더랙', Object.assign({ tiles: 'netherrack', hardness: 0.4, blast: 0.4 }, pick1));
  for (let a = 0; a < 2; a++) {
    // a glowing pane in an obsidian frame; you walk into it, and can't aim at it
    defBlock(B.NETHER_PORTAL + a, 'X더 차원문', {
      tiles: 'portal', render: R_PORTAL, solid: false, opaque: false, trans: true, hardness: -1, light: 11, mat: 'glass', drop: null,
      hidden: true, axis: a, portal: true, blast: 0, tick: true,
    });
  }
  defBlock(B.SOUL_SAND, 'X혼 모래', { tiles: 'soul_sand', hardness: 0.5, tool: 'shovel', mat: 'sand', colH: 14, blast: 0.5 });
  defBlock(B.SOUL_SOIL, 'X혼 흙', { tiles: 'soul_soil', hardness: 0.5, tool: 'shovel', mat: 'sand', blast: 0.5 });
  defBlock(B.GLOWSTONE, '발광석', { tiles: 'glowstone', hardness: 0.3, light: 15, mat: 'glass', drop: I.GLOWSTONE_DUST, dropN: [2, 4], fortune: true, silk: true, blast: 0.3 });
  defBlock(B.QUARTZ_ORE, 'X더 석영 광석', Object.assign({ tiles: 'quartz_ore', hardness: 3, drop: I.QUARTZ, xp: [2, 5], fortune: true, silk: true, blast: 3 }, pick1));
  defBlock(B.NETHER_GOLD_ORE, 'X더 금 광석', Object.assign({ tiles: 'nether_gold_ore', hardness: 3, drop: I.GOLD_NUGGET, dropN: [2, 6], xp: [0, 1], fortune: true, silk: true, blast: 3 }, pick1));
  defBlock(B.MAGMA, 'X그마 블록', Object.assign({ tiles: 'magma', hardness: 0.5, light: 3, blast: 0.5, hot: true }, pick1));
  defBlock(B.NETHER_BRICKS, 'X더 벽돌', Object.assign({ tiles: 'nether_bricks', hardness: 2, blast: 6 }, pick1));
  defBlock(B.NETHER_FENCE, 'X더 벽돌 울타리', Object.assign({ tiles: 'nether_bricks', render: R_FENCE, opaque: false, hardness: 2, blast: 6 }, pick1));
  for (let f = 0; f < 4; f++) {
    defBlock(B.NETHER_STAIRS + f, 'X더 벽돌 계단', Object.assign({ tiles: 'nether_bricks', render: R_STAIRS, opaque: false, hardness: 2, facing: f, drop: B.NETHER_STAIRS, pick: B.NETHER_STAIRS, hidden: f > 0, blast: 6 }, pick1));
  }
  for (let s = 0; s < 4; s++) {
    // nether wart grows on soul sand, in the dark too
    defBlock(B.NETHER_WART0 + s, 'X더 사마귀', {
      tiles: 'nether_wart' + s, render: R_CROP, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, drop: null, hidden: true,
      crop: { base: B.NETHER_WART0, stage: s, seed: I.NETHER_WART, nether: true }, pick: I.NETHER_WART, cutout: true, tick: true, fluidBreaks: true,
    });
  }
  defBlock(B.QUARTZ_BLOCK, '석영 블록', Object.assign({ tiles: { top: 'quartz_top', bottom: 'quartz_top', side: 'quartz_side' }, hardness: 0.8, blast: 0.8 }, pick1));
  // fire: burns on top of a block; on netherrack (soul fire: on soul sand or soil) it never goes out
  const fireProps = { render: R_FIRE, solid: false, opaque: false, hardness: 0, mat: 'cloth', drop: null, hidden: true, replaceable: true, needsSupport: true, fluidBreaks: true, cutout: true, tick: true, blast: 0 };
  defBlock(B.FIRE, '불', Object.assign({ tiles: 'fire', light: 15, fire: 1 }, fireProps));
  defBlock(B.SOUL_FIRE, 'X혼 불', Object.assign({ tiles: 'soul_fire', light: 10, fire: 2 }, fireProps));
  defBlock(B.CRIMSON_NYLIUM, '진홍빛 나일리움', Object.assign({ tiles: { top: 'crimson_nylium', bottom: 'netherrack', side: 'crimson_nylium_side' }, hardness: 0.4, drop: B.NETHERRACK, silk: true, blast: 0.4, nylium: 'crimson' }, pick1));
  defBlock(B.WARPED_NYLIUM, '뒤틀린 나일리움', Object.assign({ tiles: { top: 'warped_nylium', bottom: 'netherrack', side: 'warped_nylium_side' }, hardness: 0.4, drop: B.NETHERRACK, silk: true, blast: 0.4, nylium: 'warped' }, pick1));
  defBlock(B.CRIMSON_STEM, '진홍빛 자루', { tiles: { top: 'crimson_stem_top', bottom: 'crimson_stem_top', side: 'crimson_stem' }, hardness: 2, tool: 'axe', mat: 'wood', blast: 2 });
  defBlock(B.WARPED_STEM, '뒤틀린 자루', { tiles: { top: 'warped_stem_top', bottom: 'warped_stem_top', side: 'warped_stem' }, hardness: 2, tool: 'axe', mat: 'wood', blast: 2 });
  defBlock(B.WART_BLOCK, 'X더 사마귀 블록', { tiles: 'wart_block', hardness: 1, mat: 'grass', blast: 1 });
  defBlock(B.WARPED_WART, '뒤틀린 사마귀 블록', { tiles: 'warped_wart', hardness: 1, mat: 'grass', blast: 1 });
  defBlock(B.SHROOMLIGHT, '버섯불', { tiles: 'shroomlight', hardness: 1, light: 15, mat: 'grass', blast: 1 });
  const netherPlant = { render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', needsSupport: true, fluidBreaks: true, netherPlant: true };
  defBlock(B.CRIMSON_ROOTS, '진홍빛 뿌리', Object.assign({ tiles: 'crimson_roots', replaceable: true }, netherPlant));
  defBlock(B.WARPED_ROOTS, '뒤틀린 뿌리', Object.assign({ tiles: 'warped_roots', replaceable: true }, netherPlant));
  defBlock(B.CRIMSON_FUNGUS, '진홍빛 균', Object.assign({ tiles: 'crimson_fungus', fungus: 'crimson' }, netherPlant));
  defBlock(B.WARPED_FUNGUS, '뒤틀린 균', Object.assign({ tiles: 'warped_fungus', fungus: 'warped' }, netherPlant));
  defBlock(B.CRIMSON_PLANKS, '진홍빛 판자', { tiles: 'crimson_planks', hardness: 2, tool: 'axe', mat: 'wood', blast: 3 });
  defBlock(B.WARPED_PLANKS, '뒤틀린 판자', { tiles: 'warped_planks', hardness: 2, tool: 'axe', mat: 'wood', blast: 3 });
  defBlock(B.BLAZE_SPAWNER, '몬스터 스포너 (X레이즈)', {
    tiles: 'spawner', opaque: false, cutout: true, hardness: 5, tool: 'pickaxe', tier: 1, needsTool: true, mat: 'metal', drop: null, spawner: 'blaze', tick: true, blast: 5, xp: [15, 43],
  });
  // ----- the End and strongholds -----
  defBlock(B.END_STONE, 'X드 돌', Object.assign({ tiles: 'end_stone', hardness: 3, blast: 9 }, pick1));
  for (let k = 0; k < 8; k++) {
    // X더 포탈 틀: unbreakable in survival; facing: the side its portal lies on; an X더의 눈 sits in it or not
    const eye = k >> 2;
    defBlock(B.END_FRAME + k, 'X더 포탈 틀', {
      tiles: { top: eye ? 'end_frame_top_eye' : 'end_frame_top', bottom: 'end_stone', side: 'end_frame_side' }, render: R_BOX, opaque: false,
      box: [0, 0, 0, 1, 13 / 16, 1], boxes: eye ? [[0, 0, 0, 1, 13 / 16, 1], [4 / 16, 13 / 16, 4 / 16, 12 / 16, 1, 12 / 16]] : null,
      hardness: -1, light: eye ? 1 : 0, colH: 13, blast: 3600000, drop: null, pick: B.END_FRAME, hidden: k > 0, frame: { facing: k & 3, eye }, facing: k & 3,
    });
  }
  // the X더 포탈: a flat sheet of starry dark (axis 2); a gateway: a whole cube of it (axis 3). Stepping in takes you away.
  defBlock(B.END_PORTAL, 'X더 포탈', {
    tiles: 'end_portal', render: R_PORTAL, solid: false, opaque: false, hardness: -1, light: 15, mat: 'glass', drop: null, hidden: true, axis: 2, endPortal: true, blast: 3600000, tick: true,
  });
  defBlock(B.END_GATEWAY, 'X드 관문', {
    tiles: 'end_portal', render: R_PORTAL, solid: false, opaque: false, hardness: -1, light: 15, mat: 'glass', drop: null, hidden: true, axis: 3, gateway: true, blast: 3600000, tick: true,
  });
  defBlock(B.DRAGON_EGG, '드래곤 알', {
    tiles: 'dragon_egg', render: R_BOX, opaque: false, hardness: 3, light: 1, mat: 'stone', falls: true, blast: 9, egg: true,
    box: [1 / 16, 0, 1 / 16, 15 / 16, 1, 15 / 16], sel: [1 / 16, 0, 1 / 16, 15 / 16, 1, 15 / 16],
    boxes: [[3, 0, 3, 13, 1, 13], [2, 1, 2, 14, 3, 14], [1, 3, 1, 15, 8, 15], [2, 8, 2, 14, 11, 14], [3, 11, 3, 13, 13, 13], [4, 13, 4, 12, 15, 12], [6, 15, 6, 10, 16, 10]].map(b => b.map(v => v / 16)),
  });
  defBlock(B.MOSSY_STONE_BRICKS, '이끼 낀 석재 벽돌', Object.assign({ tiles: 'mossy_stone_bricks', hardness: 1.5, blast: 6 }, pick1));
  defBlock(B.CRACKED_STONE_BRICKS, '금 간 석재 벽돌', Object.assign({ tiles: 'cracked_stone_bricks', hardness: 1.5, blast: 6 }, pick1));
  defBlock(B.IRON_BARS, '철창', Object.assign({ tiles: 'iron_bars', render: R_PANE, opaque: false, cutout: true, hardness: 5, mat: 'metal', blast: 6 }, pick1));
  for (let f = 0; f < 4; f++) {
    defBlock(B.STONE_BRICK_STAIRS + f, '석재 벽돌 계단', Object.assign({ tiles: 'stone_bricks', render: R_STAIRS, opaque: false, hardness: 1.5, facing: f, drop: B.STONE_BRICK_STAIRS, pick: B.STONE_BRICK_STAIRS, hidden: f > 0, blast: 6 }, pick1));
  }
  defBlock(B.SILVERFISH_SPAWNER, '몬스터 스포너 (좀벌레)', {
    tiles: 'spawner', opaque: false, cutout: true, hardness: 5, tool: 'pickaxe', tier: 1, needsTool: true, mat: 'metal', drop: null, spawner: 'silverfish', tick: true, blast: 5, xp: [15, 43],
  });
  // a cobweb holds whoever walks into it; a sword or shears cut it quickly (shears keep it, a sword leaves string)
  defBlock(B.COBWEB, '거미줄', { tiles: 'cobweb', render: R_CROSS, solid: false, opaque: false, cutout: true, hardness: 4, mat: 'cloth', drop: null, web: true, fluidBreaks: true, blast: 4 });
  // chorus plants grow on end stone in the outer End; a broken stem takes everything it held up with it
  defBlock(B.CHORUS_PLANT, '후렴초', { tiles: 'chorus_plant', render: R_CHORUS, opaque: false, hardness: 0.4, tool: 'axe', mat: 'wood', drop: null, chorus: true, blast: 0.4, sel: [3 / 16, 0, 3 / 16, 13 / 16, 1, 13 / 16] });
  defBlock(B.CHORUS_FLOWER, '후렴화', { tiles: 'chorus_flower', opaque: false, cutout: true, hardness: 0.4, tool: 'axe', mat: 'wood', chorus: true, blast: 0.4 });
  // ----- deserts and abandoned mines -----
  // a cactus stands on sand (or more cactus), grows up to 3 tall and pricks whatever touches it
  defBlock(B.CACTUS, '선인장', {
    tiles: { top: 'cactus_top', bottom: 'cactus_bottom', side: 'cactus_side' }, render: R_BOX, box: [1 / 16, 0, 1 / 16, 15 / 16, 1, 15 / 16],
    opaque: false, hardness: 0.4, mat: 'cloth', needsSupport: true, tick: true, cactus: true, blast: 0.4,
  });
  defBlock(B.DEAD_BUSH, '마른 덤불', { tiles: 'dead_bush', render: R_CROSS, solid: false, opaque: false, hardness: 0, mat: 'grass', replaceable: true, needsSupport: true, fluidBreaks: true, cutout: true, drop: I.STICK, dropN: [0, 2], blast: 0 });
  defBlock(B.CUT_SANDSTONE, '깎은 사암', Object.assign({ tiles: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'cut_sandstone' }, hardness: 0.8, blast: 0.8 }, pick1));
  defBlock(B.CHISELED_SANDSTONE, '조각된 사암', Object.assign({ tiles: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'chiseled_sandstone' }, hardness: 0.8, blast: 0.8 }, pick1));
  for (let f = 0; f < 4; f++) {
    defBlock(B.SANDSTONE_STAIRS + f, '사암 계단', Object.assign({ tiles: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'sandstone_side' }, render: R_STAIRS, opaque: false, hardness: 0.8, facing: f, drop: B.SANDSTONE_STAIRS, pick: B.SANDSTONE_STAIRS, hidden: f > 0, blast: 0.8 }, pick1));
  }
  // rails: found in abandoned mines; a new one joins up with the rails around it (straight, round a corner, up a
  // slope). rail: the two sides it joins (facings), the side it rises towards (-1: flat), and for the tile how far
  // it's turned (a facing: where the tile's top points)
  const railDef = (id, name, tiles, ends, up, rot, extra) => defBlock(id, name, Object.assign({
    tiles, render: R_RAIL, solid: false, opaque: false, cutout: true, hardness: 0.7, tool: 'pickaxe', mat: 'metal', needsSupport: true,
    fluidBreaks: true, sel: up >= 0 ? [0, 0, 0, 1, 0.5, 1] : [0, 0, 0, 1, 2 / 16, 1], blast: 0.7, rail: { ends, up, rot, powered: false, on: false },
  }, extra));
  const plain = { drop: B.RAIL, pick: B.RAIL };
  railDef(B.RAIL, '레일', 'rail_z', [0, 2], -1, 0, plain);
  railDef(B.RAIL + 1, '레일', 'rail_z', [1, 3], -1, 1, Object.assign({ hidden: true }, plain));
  for (let f = 0; f < 4; f++) {
    railDef(B.RAIL_SLOPE + f, '레일', 'rail_z', [f, (f + 2) & 3], f, f & 1, Object.assign({ hidden: true }, plain));
    railDef(B.RAIL_CURVE + f, '레일', 'rail_corner', [f, (f + 1) & 3], -1, f, Object.assign({ hidden: true }, plain));
  }
  // a powered rail speeds a moving cart up (and sends a standing one off away from a wall); switched off it brakes
  for (let k = 0; k < 12; k++) {
    const s = k % 6, on = k < 6, up = s >= 2 ? s - 2 : -1;
    const ends = up >= 0 ? [up, (up + 2) & 3] : s ? [1, 3] : [0, 2];
    railDef(B.POWERED_RAIL + k, '가속 레일', on ? 'powered_rail_on' : 'powered_rail_off', ends, up, ends[0] & 1,
      { drop: B.POWERED_RAIL, pick: B.POWERED_RAIL, hidden: k > 0 });
    BLOCKS[B.POWERED_RAIL + k].rail.powered = true;
    BLOCKS[B.POWERED_RAIL + k].rail.on = on;
  }
  defBlock(B.MUMMY_SPAWNER, '몬스터 스포너 (미라)', {
    tiles: 'spawner', opaque: false, cutout: true, hardness: 5, tool: 'pickaxe', tier: 1, needsTool: true, mat: 'metal', drop: null, spawner: 'mummy', tick: true, blast: 5, xp: [15, 43],
  });
  // ----- Bed Wars (none of these are in the creative inventory) -----
  TEAM_RGB.forEach(({ name, bed }, k) => {
    defBlock(B.WOOL_RED + k, name + ' 양털', { tiles: 'team_wool_' + k, hardness: 0.8, tool: 'shears', mat: 'cloth', hidden: true, blast: 0.8 });
    defBlock(B.TERRA_RED + k, name + ' 테라코타', { tiles: 'team_terra_' + k, hardness: 1.25, tool: 'pickaxe', tier: 1, needsTool: true, hidden: true, blast: 4.2 });
    // no explosion gets through it
    defBlock(B.BLAST_GLASS_RED + k, '방폭 유리', { tiles: 'team_glass_' + k, hardness: 0.3, opaque: false, cutout: true, cullSelf: true, mat: 'glass', drop: null, hidden: true, blast: 3600000 });
    for (let h = 0; h < 2; h++) for (let f = 0; f < 4; f++) {
      const top = (bed ? `team_bed_${h ? 'head' : 'foot'}_${k}` : h ? 'bed_head_top' : 'bed_foot_top'), side = bed ? 'team_bed_side_' + k : 'bed_side';
      defBlock(B.BED_RED + k * 8 + f + h * 4, name + ' 침대', {
        tiles: { top, bottom: 'planks', side }, render: R_BED, opaque: false, hardness: 0.2, mat: 'cloth', facing: f, bed: { head: h }, team: k,
        drop: null, pick: I.BED, hidden: true, colH: 9, blast: 0.2,
      });
    }
  });
  for (let f = 0; f < 4; f++) {
    defBlock(B.LADDER + f, '사다리', {
      tiles: 'ladder', render: R_BOX, box: rotBox([0, 0, 0, 1, 1, 2 / 16], f), solid: false, opaque: false, cutout: true, hardness: 0.4, tool: 'axe', mat: 'wood',
      facing: f, ladder: true, drop: B.LADDER, pick: B.LADDER, hidden: true, blast: 0.4,
    });
    defBlock(B.ENDER_CHEST + f, 'X더 상자', {
      tiles: { top: 'ender_chest_top', bottom: 'ender_chest_top', side: 'ender_chest_side', front: 'ender_chest_front' }, render: R_BOX, box: [1 / 16, 0, 1 / 16, 15 / 16, 14 / 16, 15 / 16],
      opaque: false, hardness: -1, mat: 'stone', facing: f, drop: null, pick: B.ENDER_CHEST, hidden: true, colH: 14, light: 7, blast: 3600000,
    });
  }
  defBlock(B.SPONGE, '스펀지', { tiles: 'sponge', hardness: 0.6, mat: 'grass', hidden: true, blast: 0.6 });
  // what fire burns (TNT it lights instead)
  for (const id of [B.PLANKS, B.LOG, B.LEAVES, B.BOOKSHELF, B.FENCE, B.CRAFTING_TABLE, B.TALL_GRASS, B.FLOWER_RED, B.FLOWER_YELLOW, B.TNT, B.MEGA_TNT, B.DEAD_BUSH, ...WOOL_COLORS.map(w => w.id)]) B_FLAM[id] = 1;
  for (let f = 0; f < 4; f++) B_FLAM[B.OAK_STAIRS + f] = 1;
  for (let k = 0; k < 8; k++) B_FLAM[B.BED + k] = 1;
  // silk touch keeps these as they are; fortune multiplies ore drops; xp: experience for mining them
  for (const id of [B.GRASS, B.STONE, B.GLASS, B.LEAVES, B.BOOKSHELF, B.COAL_ORE, B.IRON_ORE, B.GOLD_ORE, B.DIAMOND_ORE, B.CLAY, B.SNOW]) BLOCKS[id].silk = true;
  for (const id of [B.COAL_ORE, B.DIAMOND_ORE]) BLOCKS[id].fortune = true;
  BLOCKS[B.COAL_ORE].xp = [0, 2]; BLOCKS[B.DIAMOND_ORE].xp = [3, 7];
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
    B_TARGET[id] = d.fluid || d.portal || d.endPortal || d.gateway ? 0 : 1;
    B_COLH[id] = d.colH || 16;
    B_DOOR[id] = d.door ? 1 : 0;
    if (d.liq) { B_LIQ[id] = d.liq.kind; B_FAMT[id] = d.liq.amount; }
    const tl = typeof d.tiles === 'string' ? { top: d.tiles, bottom: d.tiles, side: d.tiles } : d.tiles;
    const side = T(tl.side), front = tl.front ? T(tl.front) : side;
    B_FACES[id] = [side, side, T(tl.top), T(tl.bottom), front, side];
    // a block with a facing shows its front on that side (+X, -X, +Z, -Z are face slots 0, 1, 4, 5)
    if (tl.front && d.facing !== undefined) { B_FACES[id][4] = side; B_FACES[id][[5, 0, 4, 1][d.facing]] = front; }
    ITEMS[id] = { id, name: d.name, stack: 64, isBlock: true, hidden: !!d.hidden };
    const f = d.facing || 0;
    B_BOX[id] = d.sel ? d.sel : d.render === R_CROSS ? [0.15, 0, 0.15, 0.85, 0.8, 0.85]
      : d.render === R_TORCH ? [0.38, 0, 0.38, 0.62, 0.72, 0.62]
        : d.render === R_WTORCH ? rotBox([0.34, 0.2, 0, 0.66, 0.85, 0.42], f)
          : d.render === R_CROP ? [0, 0, 0, 1, [0.25, 0.45, 0.7, 0.95][d.crop.stage], 1]
            : d.render === R_FENCE ? [0.375, 0, 0.375, 0.625, 1, 0.625]
            : d.render === R_PANE ? [0.4, 0, 0.4, 0.6, 1, 0.6]
              : d.render === R_SLAB ? [0, 0, 0, 1, 0.5, 1]
                // fire is aimed at by its bottom edge (punching it there puts it out, like the original)
                : d.render === R_FIRE ? [0, 0, 0, 1, 1 / 16, 1]
                  : (d.render === R_DOOR || d.render === R_BOX || d.render === R_BED) ? shapeBoxes(id)[0] : null;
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
  mats.forEach(([mname, tier, speed, dur, color], k) => {
    defItem(I.WOOD_HOE + k, `${mname} 괭이`, { icon: 'hoe', color, stack: 1, tool: { type: 'hoe', tier, speed: 1, dur, attack: 1, atkSpeed: [1, 2, 3, 4][k] } });
  });
  defItem(I.SEEDS, '밀 씨앗', { icon: 'seeds', plant: B.WHEAT0 });
  defItem(I.WHEAT, '밀', { icon: 'wheat' });
  defItem(I.BREAD, '빵', { icon: 'bread', food: { hunger: 5, sat: 6 } });
  defItem(I.CARROT, '당근', { icon: 'carrot', plant: B.CARROTS0, food: { hunger: 3, sat: 3.6 } });
  defItem(I.POTATO, '감자', { icon: 'potato', plant: B.POTATOES0, food: { hunger: 1, sat: 0.6 }, cookable: true });
  defItem(I.BAKED_POTATO, '구운 감자', { icon: 'potato', baked: true, food: { hunger: 5, sat: 6 } });
  defItem(I.OAK_DOOR, '참나무 문', { icon: 'door' });
  ARMOR_MATS.forEach((m, mi) => ARMOR_PIECES.forEach((p, pi) => {
    defItem(I.ARMOR + mi * 4 + pi, m.names ? m.names[pi] : `${m.name} ${p.name}`, {
      icon: p.key, color: m.color, chain: mi === 1, stack: 1,
      armor: { slot: pi, def: m.def[pi], tough: m.tough, dur: m.dur * p.mul, mat: mi },
    });
  }));
  EGG_TYPES.forEach(([type, name, shell, spot], k) => defItem(I.SPAWN_EGG + k, `${name} 스폰 알`, { icon: 'egg', egg: type, shell, spot }));
  defItem(I.EMERALD, '에메랄드', { icon: 'emerald' });
  defItem(I.LAPIS, '청금석', { icon: 'lapis' });
  defItem(I.PAPER, '종이', { icon: 'paper' });
  defItem(I.BOOK, '책', { icon: 'book' });
  defItem(I.ENCHANTED_BOOK, '마법이 부여된 책', { icon: 'book', ebook: true, stack: 1, hidden: true });
  defItem(I.EXP_BOTTLE, '경험치 병', { icon: 'xpbottle', throwable: true });
  defItem(I.FEATHER, '깃털', { icon: 'feather' });
  defItem(I.RAW_CHICKEN, '익히지 않은 닭고기', { icon: 'meat', pal: 'chicken', cookable: true, food: { hunger: 2, sat: 1.2, effect: 'hunger', chance: 0.3, time: 30 } });
  meat(I.COOKED_CHICKEN, '익힌 닭고기', 'chickenCooked', 6, 7.2);
  defItem(I.EGG, '달걀', { icon: 'egg', shell: [238, 226, 196], spot: [218, 200, 164], stack: 16, throwable: true });
  defItem(I.BUCKET, '양동이', { icon: 'bucket', fill: [46, 46, 50], stack: 16 });
  defItem(I.WATER_BUCKET, '물 양동이', { icon: 'bucket', fill: [52, 92, 214], stack: 1, places: B.WATER });
  defItem(I.LAVA_BUCKET, '용암 양동이', { icon: 'bucket', fill: [244, 116, 22], stack: 1, places: B.LAVA });
  defItem(I.MILK_BUCKET, '우유 양동이', { icon: 'bucket', fill: [246, 246, 240], stack: 1, food: { hunger: 0, sat: 0, milk: true, always: true, returns: I.BUCKET } });
  defItem(I.FISHING_ROD, '낚싯대', { icon: 'rod', stack: 1, tool: { type: 'rod', tier: 0, speed: 1, dur: 64, attack: 1, atkSpeed: 4 } });
  const fish = (id, name, pal, hunger, sat, extra) => defItem(id, name, Object.assign({ icon: 'fish', pal, food: Object.assign({ hunger, sat }, extra && extra.food) }, extra && extra.def));
  fish(I.RAW_COD, '익히지 않은 대구', 'cod', 2, 0.4, { def: { cookable: true } });
  fish(I.COOKED_COD, '익힌 대구', 'codCooked', 5, 6);
  fish(I.RAW_SALMON, '익히지 않은 연어', 'salmon', 2, 0.4, { def: { cookable: true } });
  fish(I.COOKED_SALMON, '익힌 연어', 'salmonCooked', 6, 9.6);
  fish(I.TROPICAL_FISH, '열대어', 'tropical', 1, 0.2);
  fish(I.PUFFERFISH, '복어', 'puffer', 1, 0.2, { food: { effects: [['poison', 20], ['hunger', 15]] } });
  defItem(I.BED, '침대', { icon: 'bed', stack: 1 });
  // the Nether
  defItem(I.NETHER_BRICK, 'X더 벽돌', { icon: 'ingot', color: [92, 42, 48] });
  defItem(I.QUARTZ, 'X더 석영', { icon: 'quartz' });
  defItem(I.GLOWSTONE_DUST, '발광석 가루', { icon: 'dust', pal: { a: [150, 104, 24], b: [244, 200, 70], c: [255, 246, 176] } });
  defItem(I.GOLD_NUGGET, '금 조각', { icon: 'nugget' });
  defItem(I.BLAZE_ROD, 'X레이즈 막대기', { icon: 'stick', pal: { h: [255, 216, 64], H: [214, 128, 18] } });
  defItem(I.BLAZE_POWDER, 'X레이즈 가루', { icon: 'dust', pal: { a: [168, 74, 0], b: [252, 160, 20], c: [255, 232, 120] } });
  defItem(I.GHAST_TEAR, 'X스트 눈물', { icon: 'tear' });
  defItem(I.MAGMA_CREAM, 'X그마 크림', { icon: 'ball', pal: { a: [46, 12, 8], b: [120, 40, 12], c: [238, 138, 30], d: [255, 222, 84] } });
  defItem(I.NETHER_WART, 'X더 사마귀', { icon: 'wart', plant: B.NETHER_WART0 });
  defItem(I.FIRE_CHARGE, '화염구', { icon: 'ball', pal: { a: [22, 14, 10], b: [62, 40, 28], c: [196, 82, 18], d: [255, 196, 64] } });
  // the End
  defItem(I.ENDER_PEARL, 'X더 진주', { icon: 'ball', pal: { a: [8, 34, 30], b: [20, 84, 74], c: [46, 140, 122], d: [150, 232, 212] }, stack: 16, throwable: true });
  defItem(I.ENDER_EYE, 'X더의 눈', { icon: 'endereye' });
  defItem(I.END_CRYSTAL, 'X드 수정', { icon: 'crystal' });
  defItem(I.CHORUS_FRUIT, '후렴과', { icon: 'wart', pal: { a: [58, 30, 66], b: [140, 96, 150], c: [206, 170, 214] }, food: { hunger: 4, sat: 2.4, always: true, chorus: true } });
  defItem(I.DRAGON_BREATH, '드래곤의 숨결', { icon: 'ball', pal: { a: [60, 10, 70], b: [150, 40, 170], c: [220, 110, 230], d: [255, 210, 255] }, hidden: true });
  // things to ride
  defItem(I.MINECART, '마인카트', { icon: 'minecart', stack: 1, vehicle: 'minecart' });
  defItem(I.BOAT, '보트', { icon: 'boat', stack: 1, vehicle: 'boat' });
  // the pistol (js/gun.js)
  defItem(I.PISTOL, '권총', { icon: 'pistol', stack: 1, tool: { type: 'gun', tier: 0, speed: 1, dur: 500, attack: 1, atkSpeed: 4 } });
  defItem(I.BULLET, '총알', { icon: 'bullet' });
  // the shield (js/shield.js)
  defItem(I.SHIELD, '방패', { icon: 'shield', stack: 1, shield: { dur: 336 } });
  // the Bed Wars shop's own things (js/bedwars.js says what they do)
  const potion = (id, name, b) => defItem(id, name, { icon: 'xpbottle', pal: { a: vary(b, 0.4), b, h: mix3(b, [255, 255, 255], 0.65), c: [140, 104, 58] }, stack: 1, hidden: true, food: { hunger: 0, sat: 0, always: true } });
  potion(I.POTION_SPEED, '신속의 물약', [112, 190, 236]);
  potion(I.POTION_JUMP, '도약의 물약', [90, 226, 96]);
  potion(I.POTION_INVIS, '투명화 물약', [176, 184, 206]);
  defItem(I.MAGIC_MILK, '마법의 우유', { icon: 'bucket', fill: [246, 246, 240], stack: 1, hidden: true, food: { hunger: 0, sat: 0, always: true } });
  defItem(I.BEDBUG, '침대 벌레', { icon: 'ball', pal: { a: [150, 160, 170], b: [214, 224, 232], c: [240, 246, 250], d: [255, 255, 255] }, stack: 16, hidden: true, throwable: true });
  defItem(I.DREAM_DEFENDER, '꿈의 수호자', { icon: 'egg', shell: [222, 216, 206], spot: [120, 160, 96], hidden: true });
  defItem(I.BRIDGE_EGG, '다리 달걀', { icon: 'egg', shell: [238, 226, 196], spot: [96, 150, 220], stack: 16, hidden: true, throwable: true });
  defItem(I.POPUP_TOWER, '휴대용 간이 탑', { icon: 'tower', hidden: true });
  defItem(I.GOLD_PICKAXE, '금 곡괭이', { icon: 'pickaxe', color: [250, 214, 60], stack: 1, hidden: true, tool: { type: 'pickaxe', tier: 1, speed: 12, dur: 32, attack: 2, atkSpeed: 1.2 } });
  defItem(I.FIREBALL, '화염구', { icon: 'ball', pal: { a: [120, 34, 8], b: [214, 82, 16], c: [250, 160, 40], d: [255, 236, 130] }, hidden: true });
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
  tower: ['................', '..WW..WWWW..WW..', '..ww..wwww..ww..', '..wwwwwwwwwwww..', '...WwwwwwwwwW...', '....WwwwwwwW....', '....WwwkkwwW....', '....WwwkkwwW....', '....WwwwwwwW....', '....aaaaaaaa....', '...acccccccca...', '...abbbkkbbba...', '...aaaakkaaaa...', '...abbbbbbbba...', '...aaaaaaaaaa...', '................'],
  pistol: ['................', '................', '.k............r.', '.LLLLLLLLLLLLLL.', '.MdMdMMMDDMMMMMk', '.MdMdMMMDDMMMMMk', '.ddddddddddddd..', '..hhhd..k.d.....', '..hhhd.k..d.....', '.hhhhdddddd.....', '.hhhh...........', '.hhhh...........', 'hhhh............', 'hhhh............', 'dddd............', '................'],
  bullet: ['................', '................', '.......cc.......', '......cCCc......', '......CWCc......', '.....cCWCCc.....', '.....cCWCCc.....', '.....cccccc.....', '.....bBYBBb.....', '.....bBYBBb.....', '.....bBYBBb.....', '.....bBYBBb.....', '.....bbbbbb.....', '....bBBYBBBb....', '....bbbbbbbb....', '................'],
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
  hoe: ['................', '................', '.....MMMMMMM....', '....MLLLLLLhh...', '..........hh....', '.........hh.....', '........hh......', '.......hh.......', '......hh........', '.....hh.........', '....hh..........', '...hh...........', '..hh............', '.hh.............', 'hh..............', '................'],
  seeds: ['................', '................', '................', '................', '......s.........', '..s.......s.....', '.........d...s..', '....s...........', '.s......s....d..', '......d.........', '...s........s...', '..........d.....', '.....s..........', '................', '................', '................'],
  wheat: ['................', '.....w.w.w......', '....wywywyw.....', '....wywywyw.....', '.....ywywy......', '.....ywywy......', '......sss.......', '......sss.......', '.....bbbbb......', '......sss.......', '......sss.......', '.....s.s.s......', '....s..s..s.....', '...s...s...s....', '................', '................'],
  bread: ['................', '................', '................', '................', '................', '....aaaaaaa.....', '..aabbbbbbbaa...', '.abbcbbcbbcbba..', '.abbbbbbbbbbba..', '.abbbbbbbbbbba..', '..aabbbbbbbaa...', '....aaaaaaa.....', '................', '................', '................', '................'],
  carrot: ['................', '...........g.g..', '..........gggg..', '...........gg...', '..........oo....', '.........ooO....', '........ooO.....', '.......ooO......', '......ooO.......', '.....ooO........', '....ooO.........', '...ooO..........', '..oO............', '..o.............', '................', '................'],
  potato: ['................', '................', '................', '................', '................', '.....aaaa.......', '....abbbba......', '...abbcbbba.....', '...abbbbbca.....', '...acbbbbba.....', '....abbcba......', '.....aaaa.......', '................', '................', '................', '................'],
  door: ['................', '.....aaaaaa.....', '.....awbbwa.....', '.....awbbwa.....', '.....abbbba.....', '.....aaaaaa.....', '.....abbbba.....', '.....abbbca.....', '.....abbbba.....', '.....aaaaaa.....', '.....abbbba.....', '.....abbbba.....', '.....abbbba.....', '.....aaaaaa.....', '................', '................'],
  helmet: ['................', '................', '................', '....aaaaaaaa....', '...aLLLLLLLLa...', '...aLMMMMMMLa...', '...aMa....aMa...', '...aMa....aMa...', '...aaa....aaa...', '................', '................', '................', '................', '................', '................', '................'],
  chestplate: ['................', '..aaa......aaa..', '.aLLa......aLLa.', '.aLMaaaaaaaaMLa.', '.aMMMLLLLLLMMMa.', '.aaaMMMMMMMMaaa.', '...aMMMMMMMMa...', '...aMMMLLMMMa...', '...aMMMMMMMMa...', '...aMMMMMMMMa...', '...aMMMMMMMMa...', '...aMMMMMMMMa...', '...aaaaaaaaaa...', '................', '................', '................'],
  leggings: ['................', '................', '...aaaaaaaaaa...', '...aLLLLLLLLa...', '...aMMMMMMMMa...', '...aMMMaaMMMa...', '...aMMa..aMMa...', '...aMMa..aMMa...', '...aMMa..aMMa...', '...aMMa..aMMa...', '...aMMa..aMMa...', '...aLMa..aMLa...', '...aaaa..aaaa...', '................', '................', '................'],
  boots: ['................', '................', '................', '................', '................', '................', '...aaa....aaa...', '...aMa....aMa...', '...aMa....aMa...', '..aaMa....aMaa..', '.aLMMa....aMMLa.', '.aaaaa....aaaaa.', '................', '................', '................', '................'],
  egg: ['................', '................', '......aaaa......', '.....abbbba.....', '....abbsbbba....', '....abbbbbba....', '...abbbbbsbba...', '...absbbbbbba...', '...abbbbbbbba...', '...abbbsbbbba...', '...abbbbbbsba...', '....absbbbba....', '.....abbbba.....', '......aaaa......', '................', '................'],
  emerald: ['................', '................', '......aaaa......', '.....abccba.....', '....abccbbba....', '...abccbbbbba...', '...abcbbbbbba...', '...abbbbbbbda...', '...abbbbbbbda...', '...abbbbbbdda...', '....abbbbdda....', '.....abbdda.....', '......aaaa......', '................', '................', '................'],
  lapis: ['................', '................', '.....aaaa.......', '....abbbba......', '...abccbbbaa....', '...abcbbbbbba...', '..abbbbdbbbba...', '..abbbbbbbdba...', '..abbdbbbbbba...', '...abbbbbdba....', '...abbcbbba.....', '....abbbba......', '.....aaaa.......', '................', '................', '................'],
  paper: ['................', '................', '...aaaaaaaaaa...', '...awwwwwwwwa...', '...awllllwwwa...', '...awwwwwwwwa...', '...awlllllwwa...', '...awwwwwwwwa...', '...awllllwwwa...', '...awwwwwwwwa...', '...awlllllwwa...', '...awwwwwwwwa...', '...aaaaaaaaaa...', '................', '................', '................'],
  book: ['................', '................', '...aaaaaaaaaa...', '...abbbbbbbbwa..', '...abbbbbbbbwa..', '...abccccbbbwa..', '...abbbbbbbbwa..', '...abbbbbbbbwa..', '...abbbbbbbbwa..', '...abbbbbbbbwa..', '...abbbbbbbbwa..', '...abbbbbbbbwa..', '...aaaaaaaaaaa..', '................', '................', '................'],
  xpbottle: ['................', '......aaaa......', '......acca......', '.......aa.......', '......abba......', '.....abbbba.....', '....abbhbbba....', '....abhbbbba....', '....abbbbbba....', '....abbbbbba....', '....abbbbbba....', '.....abbbba.....', '......aaaa......', '................', '................', '................'],
  feather: ['................', '............ww..', '...........wwwl.', '..........wwwl..', '.........wwwl...', '........wwwwl...', '.......wwwwl....', '......wwwwl.....', '.....wwwwl......', '....wwwwl.......', '....wwwl........', '...wwl..........', '..qq............', '.q..............', '................', '................'],
  bucket: ['................', '................', '................', '...aaaaaaaaaa...', '..aMffffffffMa..', '..aMffffffffMa..', '...aMLLLLLLMa...', '...aMLLLLLLMa...', '...aMLLLLLLMa...', '....aMLLLLMa....', '....aMLLLLMa....', '....aMMMMMMa....', '.....aaaaaa.....', '................', '................', '................'],
  rod: ['................', '.............hh.', '............hhs.', '...........hh.s.', '..........hh..s.', '.........hh...s.', '........hh....s.', '.......hh.....s.', '......hh......s.', '.....hh.......s.', '....hh.......sk.', '...hh........kk.', '..hh............', '.hh.............', 'hh..............', '................'],
  fish: ['................', '................', '................', '................', '......aaaa......', '...aaabbbbaa..aa', '..abbbbbbbbbaaba', '.abebbbbbbbbbbba', '.abbbbbbbbbbbbba', '..accccccccaaaba', '...aaacccaa..aa.', '......aaa.......', '................', '................', '................', '................'],
  bed: ['................', '................', '................', '................', '................', '.wwwwrrrrrrrrrr.', '.wwwwrrrrrrrrrr.', '.wwwwrrrrrrrrrr.', '.pppppppppppppp.', '.pppppppppppppp.', '.p............p.', '.p............p.', '................', '................', '................', '................'],
  quartz: ['................', '................', '.......a........', '......aba.......', '.....abcba......', '....abccbba.....', '...abbccbbba....', '...abbbcbbbba...', '..abbbbbbbbba...', '..abbbbbbbbba...', '...abbbbbbba....', '....abbbbba.....', '.....aaaaa......', '................', '................', '................'],
  dust: ['................', '................', '................', '................', '.......a........', '.....a.bb..a....', '....abbcbba.....', '...abbbbbcba....', '..abcbbbbbbba...', '..abbbbcbbbcba..', '.abbcbbbbbbbbba.', '.aaaaaaaaaaaaaa.', '................', '................', '................', '................'],
  nugget: ['................', '................', '................', '................', '................', '......aaa.......', '.....abbca......', '....abbbcca.....', '....abbbbba.....', '.....abbba......', '......aaa.......', '................', '................', '................', '................', '................'],
  tear: ['................', '.......a........', '.......a........', '......aba.......', '......aba.......', '.....abbba......', '.....abcba......', '....abbcbba.....', '....abbbbba.....', '....abbbbba.....', '.....abbba......', '......aaa.......', '................', '................', '................', '................'],
  ball: ['................', '................', '................', '.....aaaaa......', '....abbbbba.....', '...abccccdba....', '...abcddcdba....', '...abcdddcba....', '...abccdccba....', '...abbcccbba....', '....abbbbba.....', '.....aaaaa......', '................', '................', '................', '................'],
  endereye: ['................', '................', '.....aaaaaa.....', '....abbbbbba....', '...abbccccbba...', '..abbcdddddcba..', '..abcddeeeddcba.', '..abcdeffeddcba.', '..abcdeffeddcba.', '..abcddeeeddcba.', '..abbcdddddcba..', '...abbccccbba...', '....abbbbbba....', '.....aaaaaa.....', '................', '................'],
  crystal: ['................', '.....wwwwww.....', '....w......w....', '...w..pppp..w...', '..w..pPPPPp..w..', '..w.pPPhhPPp.w..', '..w.pPhhhhPp.w..', '..w.pPhhhhPp.w..', '..w.pPPhhPPp.w..', '..w..pPPPPp..w..', '...w..pppp..w...', '....w......w....', '.....wwwwww.....', '.....kkkkkk.....', '....kKKKKKKk....', '................'],
  minecart: ['................', '................', '................', '................', '.aaaaaaaaaaaaaa.', '.aLLLLLLLLLLLLa.', '.aMddddddddddMa.', '.aMMMMMMMMMMMMa.', '.aMMMMMMMMMMMMa.', '..aMMMMMMMMMMa..', '..aaaaaaaaaaaa..', '...kk......kk...', '..kKKk....kKKk..', '...kk......kk...', '................', '................'],
  boat: ['................', '................', '................', '.............hh.', '............hh..', '...........hh...', 'aa........hh..aa', 'aba......hh..aba', 'abbaaaaaaaaaabba', '.abbbbbbbbbbbba.', '.abccccccccccba.', '..abbbbbbbbbba..', '...aaaaaaaaaa...', '................', '................', '................'],
  wart: ['................', '................', '.........aa.....', '....aa..abba....', '...abba.abbba...', '...abcba.abba...', '....abbaabcba...', '.....aabbbba....', '....abbbcbba....', '...abbcbbbba....', '...abbbbbba.....', '....abbbba......', '.....aaaa.......', '................', '................', '................'],
};
const FISH_PAL = {
  cod: { a: [86, 66, 46], b: [176, 146, 106], c: [222, 204, 172], e: [20, 20, 20] },
  codCooked: { a: [96, 64, 36], b: [204, 160, 108], c: [232, 204, 160], e: [40, 30, 20] },
  salmon: { a: [104, 36, 36], b: [190, 72, 60], c: [232, 154, 132], e: [20, 20, 20] },
  salmonCooked: { a: [116, 58, 38], b: [214, 112, 78], c: [240, 172, 130], e: [40, 30, 20] },
  tropical: { a: [140, 70, 20], b: [244, 142, 40], c: [250, 250, 250], e: [20, 20, 20] },
  puffer: { a: [148, 128, 30], b: [232, 202, 64], c: [250, 240, 164], e: [20, 20, 20] },
};
const ARMOR_ICON_KEYS = ['helmet', 'chestplate', 'leggings', 'boots'];

// the shield's face, 14 wide and `rows` high: flat on top and running to a point, a bronze frame around teal boards with a
// cream chevron and a gold stud. Its icon is drawn from this, and its model is built from it (js/shield.js)
const SHIELD_PAL = { r: [214, 150, 88], R: [150, 94, 50], t: [32, 124, 128], T: [24, 98, 104], c: [240, 226, 190], g: [250, 204, 84], G: [112, 72, 34] };
function shieldPattern(rows) {
  // how far each row reaches from the middle, counted from the point up
  const taper = [1, 2, 3, 4, 5, 5, 6, 6], half = y => (y < 0 || y >= rows ? 0 : rows - 1 - y < taper.length ? taper[rows - 1 - y] : 7);
  const mid = Math.floor(rows * 0.4), out = [];
  for (let y = 0; y < rows; y++) {
    let s = '';
    for (let x = 0; x < 14; x++) {
      const d = x < 7 ? 6 - x : x - 7, h = half(y), stud = d + Math.abs(y - mid), k = y - d - mid;
      if (d >= h) s += '.';
      else if (d === h - 1 || d >= half(y + 1) || y === 0) s += y === 0 || x < 7 ? 'r' : 'R';
      else if (stud <= 1) s += 'g';
      else if (stud === 2) s += 'G';
      else if (k === 0 || k === 1) s += 'c';
      else s += x % 4 < 2 ? 't' : 'T';
    }
    out.push(s);
  }
  return out;
}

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
  if (r === R_CROSS || r === R_TORCH || r === R_WTORCH || r === R_CROP || r === R_DOOR || r === R_FIRE || r === R_PORTAL || r === R_PANE || BLOCKS[id].rail || BLOCKS[id].ladder) {
    ctx.drawImage(tileCanvas(f[0], 1), 0, 0, 16, 16, 4, 4, 40, 40);
    return c;
  }
  if (r === R_FENCE) {
    const t = tileCanvas(f[0], 0.9), t2 = tileCanvas(f[0], 0.65);
    for (const x of [12, 30]) { ctx.drawImage(t, 0, 0, 4, 16, x, 4, 7, 40); ctx.drawImage(t2, 0, 0, 2, 16, x + 7, 4, 2, 40); }
    for (const y of [13, 27]) ctx.drawImage(t, 0, 0, 16, 3, 19, y, 11, 5);
    return c;
  }
  const s = 1 / 16, half = r === R_SLAB, dy = half ? 11 : 0;
  // a chest shows its front on the left face of the icon
  const d = BLOCKS[id], left = r === R_BOX && d.facing !== undefined ? f[[5, 0, 4, 1][d.facing]] : f[4];
  ctx.setTransform(18 * s, -9 * s, 18 * s, 9 * s, 6, 13 + dy);
  ctx.drawImage(tileCanvas(f[2], 1), 0, 0);
  ctx.setTransform(18 * s, 9 * s, 0, 22 * s, 6, 13 + dy);
  ctx.drawImage(tileCanvas(left, 0.78), 0, half ? 8 : 0, 16, half ? 8 : 16, 0, 0, 16, half ? 8 : 16);
  ctx.setTransform(18 * s, -9 * s, 0, 22 * s, 24, 22 + dy);
  ctx.drawImage(tileCanvas(f[0], 0.6), 0, half ? 8 : 0, 16, half ? 8 : 16, 0, 0, 16, half ? 8 : 16);
  if (r === R_STAIRS) {
    // a darker notch in the front: the step down
    ctx.setTransform(18 * s, 9 * s, 0, 22 * s, 6, 13);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, 8, 8);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

function itemIconCanvas(def) {
  const handle = (x, y) => ((x + y) % 2 ? [104, 74, 40] : [140, 104, 58]);
  const col = def.color || [200, 200, 200];
  switch (def.icon) {
    case 'stick': return drawTemplate(ICON_TEMPLATES.stick, def.pal || { h: [140, 104, 58], H: [96, 68, 36] });
    case 'quartz': return drawTemplate(ICON_TEMPLATES.quartz, { a: [150, 140, 130], b: [230, 224, 214], c: [255, 255, 255] });
    case 'dust': case 'ball': return drawTemplate(ICON_TEMPLATES[def.icon], def.pal);
    case 'nugget': return drawTemplate(ICON_TEMPLATES.nugget, { a: [150, 104, 20], b: [250, 212, 64], c: [255, 250, 190] });
    case 'tear': return drawTemplate(ICON_TEMPLATES.tear, { a: [120, 150, 160], b: [214, 240, 246], c: [255, 255, 255] });
    case 'wart': return drawTemplate(ICON_TEMPLATES.wart, def.pal || { a: [70, 10, 14], b: [168, 34, 36], c: [224, 90, 80] });
    case 'endereye': return drawTemplate(ICON_TEMPLATES.endereye, { a: [10, 40, 30], b: [30, 110, 80], c: [60, 170, 110], d: [110, 210, 130], e: [20, 40, 24], f: [4, 8, 6] });
    case 'crystal': return drawTemplate(ICON_TEMPLATES.crystal, { w: [220, 210, 240], p: [190, 70, 160], P: [236, 120, 210], h: [255, 210, 250], k: [40, 40, 44], K: [86, 86, 92] });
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
    case 'pistol': return drawTemplate(ICON_TEMPLATES.pistol, { L: [206, 208, 216], M: [140, 143, 152], d: [58, 60, 66], k: [26, 26, 30], D: [86, 226, 220], r: [255, 96, 34], h: (x, y) => ((x + y) % 2 ? [92, 58, 32] : [122, 78, 44]) });
    case 'bullet': return drawTemplate(ICON_TEMPLATES.bullet, { c: [120, 62, 34], C: [196, 112, 66], W: [246, 186, 142], b: [130, 92, 22], B: [222, 176, 62], Y: [255, 236, 156] });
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
    case 'hoe': return drawTemplate(ICON_TEMPLATES.hoe, { h: handle, M: vary(col, 0.62), L: vary(col, 1.08) });
    case 'seeds': return drawTemplate(ICON_TEMPLATES.seeds, { s: [120, 170, 60], d: [70, 110, 40] });
    case 'wheat': return drawTemplate(ICON_TEMPLATES.wheat, { w: [230, 200, 100], y: [196, 160, 64], s: [170, 150, 60], b: [120, 90, 40] });
    case 'bread': return drawTemplate(ICON_TEMPLATES.bread, { a: [110, 66, 26], b: [196, 140, 64], c: [232, 196, 120] });
    case 'carrot': return drawTemplate(ICON_TEMPLATES.carrot, { g: [70, 160, 50], o: [240, 140, 30], O: [196, 96, 20] });
    case 'potato': return drawTemplate(ICON_TEMPLATES.potato, def.baked
      ? { a: [120, 76, 30], b: [214, 166, 80], c: [150, 100, 40] } : { a: [140, 104, 50], b: [212, 178, 104], c: [160, 126, 60] });
    case 'door': return drawTemplate(ICON_TEMPLATES.door, { a: [110, 84, 48], b: [164, 128, 78], c: [60, 60, 64], w: [80, 62, 40] });
    case 'helmet': case 'chestplate': case 'leggings': case 'boots': {
      const L = vary(col, 1.15), M = col, D = vary(col, 0.75);
      return drawTemplate(ICON_TEMPLATES[def.icon], def.chain
        ? { a: vary(col, 0.4), L: (x, y) => ((x + y) % 2 ? D : L), M: (x, y) => ((x + y) % 2 ? D : M) }
        : { a: vary(col, 0.45), L, M });
    }
    case 'egg': return drawTemplate(ICON_TEMPLATES.egg, { a: vary(def.shell, 0.6), b: def.shell, s: def.spot });
    case 'emerald': return drawTemplate(ICON_TEMPLATES.emerald, { a: [12, 90, 40], b: [52, 200, 100], c: [190, 255, 210], d: [30, 140, 70] });
    case 'lapis': return drawTemplate(ICON_TEMPLATES.lapis, { a: [14, 30, 90], b: [40, 78, 196], c: [130, 170, 255], d: [24, 48, 140] });
    case 'paper': return drawTemplate(ICON_TEMPLATES.paper, { a: [160, 160, 150], w: [246, 246, 238], l: [200, 200, 190] });
    case 'book': return drawTemplate(ICON_TEMPLATES.book, def.ebook
      ? { a: [60, 20, 80], b: [130, 60, 170], c: [230, 190, 255], w: [236, 232, 210] }
      : { a: [70, 40, 20], b: [140, 82, 40], c: [190, 140, 80], w: [236, 232, 210] });
    case 'xpbottle': return drawTemplate(ICON_TEMPLATES.xpbottle, def.pal || { a: [40, 80, 40], b: [140, 230, 90], h: [230, 255, 200], c: [140, 104, 58] });
    case 'feather': return drawTemplate(ICON_TEMPLATES.feather, { w: [246, 246, 246], l: [190, 190, 196], q: [120, 120, 124] });
    case 'bucket': return drawTemplate(ICON_TEMPLATES.bucket, { a: [56, 56, 60], M: [146, 146, 152], L: [206, 206, 212], f: def.fill });
    case 'rod': return drawTemplate(ICON_TEMPLATES.rod, { h: handle, s: [220, 220, 220], k: [110, 110, 116] });
    case 'fish': return drawTemplate(ICON_TEMPLATES.fish, FISH_PAL[def.pal]);
    case 'bed': return drawTemplate(ICON_TEMPLATES.bed, { w: [240, 240, 236], r: [176, 30, 34], p: [140, 100, 56] });
    case 'minecart': return drawTemplate(ICON_TEMPLATES.minecart, { a: [40, 40, 44], L: [206, 206, 212], M: [150, 150, 156], d: [96, 96, 102], k: [26, 26, 28], K: [84, 84, 90] });
    case 'tower': return drawTemplate(ICON_TEMPLATES.tower, { a: [74, 52, 30], b: [164, 128, 78], c: [204, 170, 112], w: [214, 74, 66], W: [160, 44, 40], k: [40, 30, 22] });
    case 'shield': return drawTemplate(shieldPattern(16).map(r => '.' + r + '.'), SHIELD_PAL);
    case 'boat': return drawTemplate(ICON_TEMPLATES.boat, { a: [74, 52, 30], b: [164, 128, 78], c: [120, 90, 52], h: [140, 104, 58] });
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
  chicken: { o: [244, 224, 206], m: [240, 188, 168], h: [255, 222, 204], d: [222, 168, 150], b: [240, 236, 222] },
  chickenCooked: { o: [224, 176, 114], m: [200, 138, 74], h: [230, 178, 116], d: [158, 98, 46], b: [240, 236, 222] },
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
  armor: ['.KKK.KKK.', 'KWWKKKWWK', 'KWRRRRRWK', 'KKRRRRRKK', '.KRRRRRK.', '.KRRRRRK.', '.KRRRRRK.', '.KKKKKKK.', '.........'],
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
    heartWither: { K: [8, 8, 8], R: [52, 44, 44], W: [128, 118, 118] },
    foodHunger: { K: [20, 30, 8], M: [96, 140, 40], H: [140, 186, 80], W: [214, 230, 190] },
    armor: { K: [24, 24, 26], R: [196, 196, 204], W: [240, 240, 246] },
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
