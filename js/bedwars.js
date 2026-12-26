'use strict';
// ===== Bed Wars: a multiplayer template (the rules of Hypixel's two-team mode, 4 against 4) =====
// Two islands over the void, a bed on each. While a team's bed stands its players come back 5 seconds after dying;
// once it's gone a death is final. Generators make the money for the shop, diamonds in the middle buy upgrades for
// the whole team, and the last team left wins.
// The host's game runs the match (phase, teams, beds, generators, traps, events) and sends its whole state to the
// friends whenever something changes; every game handles its own player (dying, coming back, shopping, effects).
// This file: the map and the rules. js/bedwarsui.js: the shop, the lobby and what's drawn on the screen.

const BW_G = 50;               // height of the islands' ground (their top blocks)
const BW_LOBBY_Y = 104;        // the waiting room's floor, high above the middle
const BW_TOP = BW_G + 30;      // nothing can be built above this
const BW_VOID = 12;            // falling below this is death
const BW_BASE_X = 60;          // the two bases' distance from the middle, along X
const BW_DIA_Z = 38, BW_EME_Z = 10;   // the diamond and emerald generators' distance from it, along Z
const BW_BORDER = 86;          // the world border's distance from the middle, until it starts closing in

const BW_MIN = 2, BW_MAX = 8;  // players needed to start; at most (4 a team)
const BW_COUNTDOWN = 5, BW_RESPAWN = 5, BW_END = 12;   // seconds: to the start, dead, showing the result
const BW_HIT_MEMORY = 10;      // a death this soon after another player's hit is their kill
const BW_TNT_FUSE = 2.6;
const BW_RES = [I.IRON_INGOT, I.GOLD_INGOT, I.DIAMOND, I.EMERALD];

const BW_TEAMS = [
  { name: '빨강', css: '#ff5b55', hex: 0xc0302a, cls: 'red' },
  { name: '파랑', css: '#6a92ff', hex: 0x3454c8, cls: 'blue' },
];

// what happens when (seconds into the match)
const BW_EVENTS = [
  { t: 360, name: '다이아몬드 II', dia: 2 },
  { t: 720, name: '에메랄드 II', eme: 2 },
  { t: 1080, name: '다이아몬드 III', dia: 3 },
  { t: 1440, name: '에메랄드 III', eme: 3 },
  { t: 1800, name: '침대 파괴', beds: true },
  { t: 2400, name: '서든 데스', dragons: true },
  { t: 3000, name: '게임 종료', over: true },
];
// generators: seconds between items, and how many can lie there, by tier (1..3)
const BW_GEN = {
  dia: { id: I.DIAMOND, name: '다이아몬드', every: [30, 23, 12], cap: [4, 6, 8] },
  eme: { id: I.EMERALD, name: '에메랄드', every: [65, 50, 35], cap: [2, 3, 4] },
};
// a base's forge: seconds between items, by the forge upgrade's level (0..4)
const BW_FORGE = { iron: 0.9, gold: 5.5, emerald: 60, boost: [1, 1.5, 2, 2, 3], cap: { iron: 48, gold: 12, emerald: 3 } };
const BW_BORDER_FROM = 1800, BW_BORDER_TO = 2700, BW_BORDER_MIN = 26;   // the border closes in between these times, down to this

// team upgrades (paid in diamonds), what each level costs
const BW_UPGRADES = {
  sharp: { name: '날카로운 검', icon: I.IRON_SWORD, cost: [8], desc: '팀의 모든 검과 도끼에 날카로움 I이 붙습니다' },
  armor: { name: '강화된 갑옷', icon: I.ARMOR + 3 * 4 + 1, cost: [5, 10, 20, 30], desc: '팀의 모든 갑옷에 보호가 붙습니다 (단계마다 +1)' },
  haste: { name: '광적인 광부', icon: I.GOLD_PICKAXE, cost: [4, 6], desc: '팀 전체가 성급함을 얻어 블록을 더 빨리 캡니다' },
  forge: { name: '대장간', icon: B.FURNACE, cost: [4, 8, 12, 16], desc: '기지의 자원 생성기가 빨라집니다', levels: ['철 대장간: 자원 +50%', '황금 대장간: 자원 +100%', '에메랄드 대장간: 에메랄드도 생성', '용융 대장간: 자원 +200%'] },
  heal: { name: '치유의 연못', icon: B.EMERALD_BLOCK, cost: [3], desc: '기지 안에 있으면 체력이 계속 회복됩니다' },
  boots: { name: '푹신한 장화', icon: I.ARMOR + 4 * 4 + 3, cost: [2, 4], desc: '팀의 장화에 가벼운 착지가 붙습니다' },
};
const BW_TRAPS = [
  { name: '함정이다!', icon: B.OBSIDIAN, desc: '들어온 적이 8초 동안 눈이 멀고 느려집니다' },
  { name: '반격 함정', icon: I.FEATHER, desc: '기지 근처의 팀원이 15초 동안 빨라지고 높이 뜁니다' },
  { name: '경보 함정', icon: B.GLOWSTONE, desc: '들어온 적의 이름을 알리고 투명화를 풉니다' },
  { name: '채굴 피로 함정', icon: I.IRON_PICKAXE, desc: '들어온 적이 10초 동안 블록을 아주 느리게 캡니다' },
];
const BW_TRAP_COST = [1, 2, 4], BW_TRAP_COOL = 10;

// the pickaxe and the axe are bought a step at a time; a death takes a step back (never below the first)
const BW_PICKS = [
  { id: I.WOOD_PICKAXE, cost: [I.IRON_INGOT, 10], ench: { efficiency: 1 } },
  { id: I.IRON_PICKAXE, cost: [I.IRON_INGOT, 10], ench: { efficiency: 2 } },
  { id: I.GOLD_PICKAXE, cost: [I.GOLD_INGOT, 3], ench: { efficiency: 3, sharpness: 2 } },
  { id: I.DIAMOND_PICKAXE, cost: [I.GOLD_INGOT, 6], ench: { efficiency: 3 } },
];
const BW_AXES = [
  { id: I.WOOD_AXE, cost: [I.IRON_INGOT, 10], ench: { efficiency: 1 } },
  { id: I.STONE_AXE, cost: [I.IRON_INGOT, 10], ench: { efficiency: 1 } },
  { id: I.IRON_AXE, cost: [I.GOLD_INGOT, 3], ench: { efficiency: 2 } },
  { id: I.DIAMOND_AXE, cost: [I.GOLD_INGOT, 6], ench: { efficiency: 3 } },
];
// worn on the legs and feet: [ARMOR_MATS index]; the rest stays leather
const BW_ARMOR = [0, 1, 3, 4];
// a weapon's damage as it was before attack cooldowns (Bed Wars is played with those rules)
const BW_ATTACK = {
  [I.WOOD_SWORD]: 5, [I.STONE_SWORD]: 6, [I.IRON_SWORD]: 7, [I.DIAMOND_SWORD]: 8,
  [I.WOOD_AXE]: 4, [I.STONE_AXE]: 5, [I.IRON_AXE]: 6, [I.DIAMOND_AXE]: 7,
  [I.WOOD_PICKAXE]: 3, [I.IRON_PICKAXE]: 5, [I.GOLD_PICKAXE]: 3, [I.DIAMOND_PICKAXE]: 6,
};

// the item shop: key -> what it is. id: item (or a function of the team), n: how many, cost: [currency, amount], ench,
// or tier: a step of the pickaxe / axe / armour; from: only bought once (shears)
const teamBlock = b => tm => b + tm;
const BW_SHOP = {
  wool: { id: teamBlock(B.WOOL_RED), n: 16, cost: [I.IRON_INGOT, 4], name: '양털', desc: '다리를 놓기 좋은 블록' },
  terra: { id: teamBlock(B.TERRA_RED), n: 16, cost: [I.IRON_INGOT, 12], name: '단단한 점토', desc: '침대를 지키는 기본 블록' },
  glass: { id: teamBlock(B.BLAST_GLASS_RED), n: 4, cost: [I.IRON_INGOT, 12], name: '방폭 유리', desc: '폭발에 부서지지 않습니다' },
  endstone: { id: B.END_STONE, n: 12, cost: [I.IRON_INGOT, 24], name: 'X드 돌', desc: '침대를 지키는 단단한 블록 (화염구에 안 부서짐)' },
  ladder: { id: B.LADDER, n: 8, cost: [I.IRON_INGOT, 4], name: '사다리', desc: '벽에 붙여 오르내립니다' },
  planks: { id: B.PLANKS, n: 16, cost: [I.GOLD_INGOT, 4], name: '참나무 판자', desc: '침대를 지키는 블록 (도끼로 부숨)' },

  sword1: { id: I.STONE_SWORD, n: 1, cost: [I.IRON_INGOT, 10], name: '돌 검' },
  sword2: { id: I.IRON_SWORD, n: 1, cost: [I.GOLD_INGOT, 7], name: '철 검' },
  sword3: { id: I.DIAMOND_SWORD, n: 1, cost: [I.EMERALD, 3], name: '다이아몬드 검' },
  kbstick: { id: I.STICK, n: 1, cost: [I.GOLD_INGOT, 5], ench: { knockback: 1 }, name: '밀치기 막대기', desc: '적을 멀리 밀어냅니다' },

  armor1: { armor: 1, id: I.ARMOR + 1 * 4 + 3, cost: [I.IRON_INGOT, 30], name: '영구 사슬 갑옷', desc: '사슬 바지와 장화. 죽어도 잃지 않습니다' },
  armor2: { armor: 2, id: I.ARMOR + 3 * 4 + 3, cost: [I.GOLD_INGOT, 12], name: '영구 철 갑옷', desc: '철 바지와 장화. 죽어도 잃지 않습니다' },
  armor3: { armor: 3, id: I.ARMOR + 4 * 4 + 3, cost: [I.EMERALD, 6], name: '영구 다이아몬드 갑옷', desc: '다이아몬드 바지와 장화. 죽어도 잃지 않습니다' },

  shears: { shears: true, id: I.SHEARS, n: 1, cost: [I.IRON_INGOT, 20], name: '영구 가위', desc: '양털을 빠르게 자릅니다. 죽어도 잃지 않습니다' },
  pick: { steps: 'pick', name: '곡괭이', desc: '살 때마다 한 단계 좋아집니다. 죽으면 한 단계 내려갑니다' },
  axe: { steps: 'axe', name: '도끼', desc: '살 때마다 한 단계 좋아집니다. 죽으면 한 단계 내려갑니다' },

  arrow: { id: I.ARROW, n: 6, cost: [I.GOLD_INGOT, 2], name: '화살' },
  bow1: { id: I.BOW, n: 1, cost: [I.GOLD_INGOT, 12], name: '활' },
  bow2: { id: I.BOW, n: 1, cost: [I.GOLD_INGOT, 20], ench: { power: 1 }, name: '활 (힘 I)' },
  bow3: { id: I.BOW, n: 1, cost: [I.EMERALD, 6], ench: { power: 1, punch: 1 }, name: '활 (힘 I, 밀어내기 I)' },

  speed: { id: I.POTION_SPEED, n: 1, cost: [I.EMERALD, 1], name: '신속의 물약', desc: '45초 동안 빨라집니다' },
  jump: { id: I.POTION_JUMP, n: 1, cost: [I.EMERALD, 1], name: '도약의 물약', desc: '45초 동안 아주 높이 뜁니다' },
  invis: { id: I.POTION_INVIS, n: 1, cost: [I.EMERALD, 2], name: '투명화 물약', desc: '30초 동안 보이지 않습니다 (맞으면 풀림)' },

  gapple: { id: I.GOLDEN_APPLE, n: 1, cost: [I.GOLD_INGOT, 3], name: '황금 사과', desc: '먹으면 체력을 회복합니다' },
  bedbug: { id: I.BEDBUG, n: 1, cost: [I.IRON_INGOT, 24], name: '침대 벌레', desc: '던진 곳에 적을 무는 좀벌레가 15초 동안 나옵니다' },
  golem: { id: I.DREAM_DEFENDER, n: 1, cost: [I.IRON_INGOT, 120], name: '꿈의 수호자', desc: '기지를 지키는 철 골렘을 4분 동안 부릅니다' },
  fireball: { id: I.FIREBALL, n: 1, cost: [I.IRON_INGOT, 40], name: '화염구', desc: '바라보는 곳으로 쏩니다. 크게 밀쳐 냅니다' },
  tnt: { id: B.TNT, n: 1, cost: [I.GOLD_INGOT, 8], name: 'TNT', desc: '놓자마자 불이 붙습니다' },
  pearl: { id: I.ENDER_PEARL, n: 1, cost: [I.EMERALD, 4], name: 'X더 진주', desc: '던진 곳으로 순간이동합니다' },
  water: { id: I.WATER_BUCKET, n: 1, cost: [I.GOLD_INGOT, 3], name: '물 양동이', desc: '물은 폭발을 막아 줍니다' },
  bridge: { id: I.BRIDGE_EGG, n: 1, cost: [I.EMERALD, 1], name: '다리 달걀', desc: '날아간 자리에 양털 다리가 놓입니다' },
  milk: { id: I.MAGIC_MILK, n: 1, cost: [I.GOLD_INGOT, 4], name: '마법의 우유', desc: '30초 동안 함정에 걸리지 않습니다' },
  sponge: { id: B.SPONGE, n: 4, cost: [I.GOLD_INGOT, 3], name: '스펀지', desc: '주변의 물을 빨아들입니다' },
  tower: { id: I.POPUP_TOWER, n: 1, cost: [I.IRON_INGOT, 24], name: '휴대용 간이 탑', desc: '놓은 자리에 사다리가 달린 탑이 세워집니다' },
};
const BW_TABS = [
  { name: '빠른 구매', icon: I.EMERALD, items: ['wool', 'sword1', 'armor1', 'pick', 'bow1', 'speed', 'tnt', 'endstone', 'sword2', 'armor2', 'shears', 'arrow', 'jump', 'fireball', 'planks', 'gapple', 'axe', 'bridge'] },
  { name: '블록', icon: teamBlock(B.WOOL_RED), items: ['wool', 'terra', 'glass', 'endstone', 'ladder', 'planks'] },
  { name: '근접 무기', icon: I.IRON_SWORD, items: ['sword1', 'sword2', 'sword3', 'kbstick'] },
  { name: '갑옷', icon: I.ARMOR + 1 * 4 + 3, items: ['armor1', 'armor2', 'armor3'] },
  { name: '도구', icon: I.IRON_PICKAXE, items: ['shears', 'pick', 'axe'] },
  { name: '원거리', icon: I.BOW, items: ['arrow', 'bow1', 'bow2', 'bow3'] },
  { name: '물약', icon: I.POTION_SPEED, items: ['speed', 'jump', 'invis'] },
  { name: '유틸리티', icon: B.TNT, items: ['gapple', 'bedbug', 'golem', 'fireball', 'tnt', 'pearl', 'water', 'bridge', 'milk', 'sponge', 'tower'] },
];

// ======================================================================
// The map: made once, for the red half; the blue half is the same turned half way round about the middle.
class BedWarsMap {
  static get() { return BedWarsMap.one || (BedWarsMap.one = new BedWarsMap()); }

  constructor() {
    this.chunks = new Map();   // "cx,cz" -> blocks
    this.rng = mulberry32(20131);
    this.middle();
    this.diamondIsland();
    this.base();
    this.lobby();
  }

  at(x, y, z) {
    if (y < 0 || y >= CH) return B.AIR;
    const c = this.chunks.get((x >> 4) + ',' + (z >> 4));
    return c ? c[(x & 15) | ((z & 15) << 4) | (y << 8)] : B.AIR;
  }

  set(x, y, z, id) {
    const k = (x >> 4) + ',' + (z >> 4);
    let c = this.chunks.get(k);
    if (!c) this.chunks.set(k, c = new Uint8Array(16 * 16 * CH));
    c[(x & 15) | ((z & 15) << 4) | (y << 8)] = id;
  }

  // the same block on the other half: turned round, and in the other team's colour
  static mirror(id) {
    if (!id) return id;
    const d = BLOCKS[id];
    if (d.facing !== undefined) id += ((d.facing + 2) & 3) - d.facing;
    if (id >= B.WOOL_RED && id <= B.BLAST_GLASS_BLUE) return id ^ 1;
    if (d.team === 0) return id + 8;
    return id;
  }

  put(x, y, z, id) { this.set(x, y, z, id); this.set(-x, y, -z, BedWarsMap.mirror(id)); }
  box(x0, y0, z0, x1, y1, z1, id) {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.put(x, y, z, typeof id === 'function' ? id(x, y, z) : id);
  }

  bricks() { const r = this.rng(); return r < 0.12 ? B.CRACKED_STONE_BRICKS : r < 0.26 ? B.MOSSY_STONE_BRICKS : B.STONE_BRICKS; }

  // a floating island: grass on dirt and stone, thinning out downwards. pow: 2 round, more: squarer
  island(cx, cz, rx, rz, depth, seed, pow = 2) {
    const n = new SimplexNoise(seed);
    for (let x = cx - rx - 2; x <= cx + rx + 2; x++) for (let z = cz - rz - 2; z <= cz + rz + 2; z++) {
      const dx = Math.abs(x - cx) / rx, dz = Math.abs(z - cz) / rz;
      const d = Math.pow(Math.pow(dx, pow) + Math.pow(dz, pow), 1 / pow) + n.noise2D(x / 6, z / 6) * 0.07;
      if (d > 1) continue;
      const h = Math.max(1, Math.round((1 - Math.pow(d, 2.4)) * depth * (0.8 + 0.35 * n.noise2D(x / 5 + 40, z / 5)) + 1));
      for (let k = 0; k <= h; k++) this.put(x, BW_G - k, z, k === 0 ? B.GRASS : k < 3 ? B.DIRT : (k > h - 2 && this.rng() < 0.3 ? B.COBBLE : B.STONE));
    }
    // grass and flowers
    for (let i = 0; i < rx * rz / 5; i++) {
      const x = cx + Math.round((this.rng() * 2 - 1) * rx), z = cz + Math.round((this.rng() * 2 - 1) * rz), r = this.rng();
      if (this.at(x, BW_G, z) === B.GRASS && !this.at(x, BW_G + 1, z)) this.put(x, BW_G + 1, z, r < 0.7 ? B.TALL_GRASS : r < 0.85 ? B.FLOWER_RED : B.FLOWER_YELLOW);
    }
  }

  tree(x, z, h) {
    const y = BW_G + 1;
    for (let dy = h - 3; dy <= h + 1; dy++) {
      const r = dy >= h ? 1 : 2;
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) === r && Math.abs(dz) === r && (r === 1 ? dy > h : this.rng() < 0.6)) continue;
        if (!this.at(x + dx, y + dy, z + dz)) this.put(x + dx, y + dy, z + dz, B.LEAVES);
      }
    }
    for (let dy = 0; dy < h; dy++) this.put(x, y + dy, z, B.LOG);
    this.put(x, BW_G, z, B.DIRT);
  }

  lamp(x, z) {
    this.put(x, BW_G, z, B.STONE_BRICKS);
    this.box(x, BW_G + 1, z, x, BW_G + 2, z, B.FENCE);
    this.put(x, BW_G + 3, z, B.GLOWSTONE);
  }

  // clear the ground of plants, then pave it
  pave(x0, z0, x1, z1, id) {
    this.box(x0, BW_G + 1, z0, x1, BW_G + 1, z1, B.AIR);
    this.box(x0, BW_G, z0, x1, BW_G, z1, id);
  }

  base() {
    const G = BW_G, X = -BW_BASE_X, team = B.TERRA_RED, wool = B.WOOL_RED, brick = () => this.bricks();
    this.island(X, 0, 18, 15, 13, 7001, 2.6);
    // the way from the forge to the bed and out
    this.pave(X - 11, -1, X + 15, 1, () => (this.rng() < 0.2 ? B.GRAVEL : this.bricks()));
    // --- the forge, against the back edge: a small open building over the generator ---
    this.pave(X - 16, -4, X - 6, 4, brick);
    this.box(X - 14, G, -1, X - 12, G, 1, B.CUT_SANDSTONE);
    this.put(X - 13, G, 0, B.IRON_BLOCK);
    for (const z of [-4, 4]) for (const x of [X - 16, X - 11]) { this.box(x, G + 1, z, x, G + 4, z, team); this.put(x, G + 5, z, B.STONE_BRICKS); }
    this.box(X - 16, G + 1, -3, X - 16, G + 3, 3, (x, y, z) => (y === G + 2 && Math.abs(z) < 2 ? B.IRON_BARS : this.bricks()));
    this.box(X - 16, G + 4, -4, X - 11, G + 4, 4, (x, y, z) => ((x + z) % 2 ? wool : B.PLANKS));
    this.box(X - 15, G + 5, -3, X - 12, G + 5, 3, wool);
    this.box(X - 14, G + 6, -2, X - 13, G + 6, 2, B.PLANKS);
    for (const z of [-3, 3]) this.put(X - 15, G + 3, z, B.GLOWSTONE);
    // the team's flag on the roof
    this.box(X - 14, G + 7, 0, X - 14, G + 13, 0, B.FENCE);
    this.box(X - 14, G + 10, 1, X - 14, G + 13, 5, (x, y, z) => (z === 5 && y % 2 ? B.AIR : wool));
    // the team chest and the X더 chest, on either side of the spawn
    this.put(X - 8, G + 1, -4, B.CHEST + 2);
    this.put(X - 8, G + 1, 4, B.ENDER_CHEST);
    // --- the shops: an open stall on each side, facing the middle of the base ---
    for (const s of [-1, 1]) {
      const z = s * 9, back = s * 11;
      this.pave(X - 6, Math.min(z - s, back), X - 1, Math.max(z - s, back), B.PLANKS);
      this.pave(X - 4, Math.min(s * 2, s * 7), X - 3, Math.max(s * 2, s * 7), brick);
      this.box(X - 6, G + 1, back, X - 1, G + 3, back, (x, y) => (y === G + 2 && (x === X - 4 || x === X - 3) ? B.GLASS : B.PLANKS));
      for (const x of [X - 6, X - 1]) { this.box(x, G + 1, z - s, x, G + 3, z - s, B.LOG); this.box(x, G + 1, z, x, G + 1, back - s, B.BOOKSHELF); }
      this.box(X - 7, G + 4, Math.min(z - 2 * s, back + s), X, G + 4, Math.max(z - 2 * s, back + s), x => ((x - X) % 2 ? wool : B.WOOL_WHITE));
      this.put(X - 5, G + 3, back - s, B.GLOWSTONE); this.put(X - 2, G + 3, back - s, B.GLOWSTONE);
    }
    // --- the bed, near the front ---
    this.pave(X + 6, -2, X + 11, 2, team);
    this.pave(X + 7, -1, X + 10, 1, B.STONE_BRICKS);
    this.put(X + 8, G + 1, 0, B.BED_RED + 1);
    this.put(X + 9, G + 1, 0, B.BED_RED + 1 + 4);
    // --- around it ---
    for (const [x, z] of [[X + 2, -5], [X + 2, 5], [X + 13, -4], [X + 13, 4]]) this.lamp(x, z);
    this.tree(X + 6, -9, 5); this.tree(X + 4, 10, 6); this.tree(X - 12, -10, 5); this.tree(X - 11, 10, 6);
    for (const [x, z] of [[X + 10, 8], [X + 11, 7], [X + 11, -8], [X - 2, 13]]) if (this.at(x, G, z) === B.GRASS) this.put(x, G + 1, z, B.LEAVES);
  }

  diamondIsland() {
    const G = BW_G, Z = BW_DIA_Z;
    this.island(0, Z, 9, 9, 9, 7002);
    this.pave(-3, Z - 3, 3, Z + 3, () => this.bricks());
    this.pave(-1, Z - 1, 1, Z + 1, B.QUARTZ_BLOCK);
    this.put(0, G, Z, B.DIAMOND_BLOCK);
    for (const x of [-4, 4]) for (const z of [Z - 4, Z + 4]) {
      this.box(x, G + 1, z, x, G + 2, z, () => this.bricks());
      this.put(x, G + 3, z, B.GLOWSTONE);
    }
    this.box(-2, G + 1, Z + 6, 2, G + 1, Z + 6, () => this.bricks());
    this.tree(-6, Z + 3, 4); this.tree(6, Z - 2, 4);
  }

  middle() {
    const G = BW_G;
    this.island(0, 0, 17, 18, 13, 7003);
    const disc = (r, y, f) => { for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) { const d = Math.hypot(x, z); if (d <= r + 0.3) f(x, y, z, d); } };
    disc(8, G, (x, y, z) => { this.set(x, y, z, this.bricks()); this.set(x, y + 1, z, B.AIR); });
    // ways out to the four sides
    this.pave(8, -1, 15, 1, () => (this.rng() < 0.25 ? B.GRAVEL : this.bricks()));
    this.pave(-1, 8, 1, 15, () => (this.rng() < 0.25 ? B.GRAVEL : this.bricks()));
    // a low round stage with a lit pillar in its middle
    disc(5, G + 1, (x, y, z, d) => this.set(x, y, z, d > 4.3 ? B.STONE_SLAB : B.STONE_BRICKS));
    disc(2, G + 2, (x, y, z, d) => this.set(x, y, z, d > 1.5 ? B.STONE_SLAB : B.QUARTZ_BLOCK));
    for (let y = G + 3; y <= G + 7; y++) this.set(0, y, 0, B.QUARTZ_BLOCK);
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { this.set(x, G + 6, z, B.GLOWSTONE); this.set(x, G + 3, z, B.QUARTZ_BLOCK); }
    this.set(0, G + 8, 0, B.GLOWSTONE);
    // the two emerald generators, in the open on either side
    this.pave(-2, BW_EME_Z - 2, 2, BW_EME_Z + 2, B.CUT_SANDSTONE);
    this.pave(-1, BW_EME_Z - 1, 1, BW_EME_Z + 1, B.QUARTZ_BLOCK);
    this.put(0, G, BW_EME_Z, B.EMERALD_BLOCK);
    // broken pillars and trees for cover
    for (const [x, z, h] of [[7, 7, 4], [7, -7, 3], [11, 4, 2], [11, -5, 3]]) {
      this.box(x, G + 1, z, x + 1, G + h, z, () => this.bricks());
      this.put(x, G + h + 1, z, B.STONE_SLAB);
    }
    this.tree(12, 9, 5); this.tree(11, -11, 6); this.tree(5, 14, 5);
    this.lamp(9, 0 + 3); this.lamp(9, -3);
  }

  // the waiting room: a glass box high over the middle (glass, so the sun still gets through to the arena)
  lobby() {
    const Y = BW_LOBBY_Y, R = 9;
    for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
      const d = Math.max(Math.abs(x), Math.abs(z)), edge = d === R;
      if (Math.abs(x) + Math.abs(z) > R * 1.6) continue;
      const rim = edge || Math.abs(x) + Math.abs(z) > R * 1.6 - 1;
      this.set(x, Y, z, x < 0 ? B.BLAST_GLASS_RED : x > 0 ? B.BLAST_GLASS_BLUE : B.GLASS);
      if (rim) for (let y = Y + 1; y <= Y + 5; y++) this.set(x, y, z, B.GLASS);
      if (rim && (x === 0 || z === 0)) this.set(x, Y + 2, z, B.GLOWSTONE);
      this.set(x, Y + 6, z, B.GLASS);
    }
  }

  // fill a chunk of the world (nothing but the map: everything else is void)
  generate(chunk) {
    const c = this.chunks.get(chunk.cx + ',' + chunk.cz);
    let maxY = 1;
    if (c) {
      chunk.blocks.set(c);
      for (let i = c.length - 1; i >= 0; i--) if (c[i]) { maxY = i >> 8; break; }
    }
    chunk.maxY = maxY;
  }
}

// ----- places -----
// a point of the red base seen from team tm (positions, not blocks: the middle is at 0.5, 0.5)
const bwPos = (tm, x, z) => (tm ? [1 - x, 1 - z] : [x, z]);
const BW_SPOT = {
  spawn: [-BW_BASE_X - 7.5, 0.5], forge: [-BW_BASE_X - 12.5, 0.5],
  shop: [-BW_BASE_X - 3, -8.7], upgrades: [-BW_BASE_X - 3, 9.7],
};
// is a block (or a point) of team tm's own island's area
function bwInBase(tm, x, y, z) {
  if (tm) { x = -x; z = -z; }
  return Math.abs(x + BW_BASE_X) <= 20 && Math.abs(z) <= 17 && y > BW_G - 12 && y < BW_TOP + 4;
}
// where nobody can build: around the spawns, the forges, the shops and the generators
function bwNoBuild(x, y, z) {
  if (y < BW_G - 2) return false;
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax >= BW_BASE_X + 5 && ax <= BW_BASE_X + 17 && az <= 5 && y < BW_G + 9) return true;
  if (ax >= BW_BASE_X && ax <= BW_BASE_X + 7 && az >= 7 && az <= 12 && y < BW_G + 6) return true;
  if (ax <= 2 && (Math.abs(az - BW_DIA_Z) <= 2 || Math.abs(az - BW_EME_Z) <= 2) && y < BW_G + 7) return true;
  return false;
}
function bwBorderAt(t) {
  const k = clamp((t - BW_BORDER_FROM) / (BW_BORDER_TO - BW_BORDER_FROM), 0, 1);
  return BW_BORDER + (BW_BORDER_MIN - BW_BORDER) * k;
}
const bwRoman = n => ['', 'I', 'II', 'III', 'IV'][n] || String(n);
const newBwTeam = () => ({ bed: 1, sharp: 0, armor: 0, haste: 0, forge: 0, heal: 0, boots: 0, traps: [] });

// ======================================================================
class BedWars {
  constructor(game) {
    this.g = game; this.game = game;
    this.map = BedWarsMap.get();
    this.phase = 'lobby';       // lobby -> count -> play -> end -> lobby
    this.t = 0;                 // seconds into the phase
    this.round = 0;             // goes up every time everyone is back in the lobby
    this.players = [];          // { n: name, tm: team (-1: only watching), st: alive / respawn / out / spec, life, k, fk, b, d, on, rt }
    this.teams = [newBwTeam(), newBwTeam()];
    this.dia = 1; this.eme = 1; this.ev = 0;                 // generator tiers; the next event
    this.gens = { dia: 0, eme: 0 };                          // seconds until the next one
    this.win = null;            // the winning team (-1: a draw)
    this.synced = false;        // (a friend: has the host's state arrived?)
    // this game's own player
    this.life = 0;              // the life being lived (or the last one)
    this.deadLife = 0;          // the life this player lost, before the host said so
    this.seenRound = -1; this.seenPhase = '';
    this.owned = this.fresh();
    this.ender = { slots: new Array(27).fill(null) };        // the X더 chest: this player's own
    this.fx = {};               // effects: speed, jump, spring (a lower jump boost), slow, blind, fatigue, invis, milk -> seconds left
    this.healT = 0; this.borderT = 0; this.warnT = 0; this.fireCool = 0;
    this.npcs = [];
    // the host's side
    this.lastHit = new Map();   // name -> { by, at }: who hit them last
    this.forgeT = [[0, 0, 0], [0, 0, 0]];
    this.trapCool = [0, 0]; this.trapT = 0;
    this.milk = new Map();      // name -> seconds without traps
    this.builds = [];           // towers going up
    this.actor = null;          // whose block changes are being applied
    this.syncT = 0; this.dirty = true;
    this.now = 0;
  }

  // what this player keeps when they die (at the start: nothing)
  fresh() { return { pick: 0, axe: 0, shears: false, armor: 0 }; }

  get host() { return !this.g.net || this.g.net.isHost; }
  get myName() { return this.g.net ? this.g.net.name : cleanName(this.g.ui.playerName()); }
  rec(name) { return this.players.find(p => p.n === name) || null; }
  get me() { return this.rec(this.myName); }
  get myTeam() { const m = this.me; return m ? m.tm : -1; }
  teamOf(name) { const p = this.rec(name); return p ? p.tm : -1; }
  sameTeam(a, b) { const t = this.teamOf(a); return t >= 0 && t === this.teamOf(b); }
  // a player's name: of this game's player, or a friend (as the host's game knows them)
  nameOf(pl) { return pl === this.g.player ? this.myName : pl && pl.name; }
  playerOf(name) {
    if (name === this.myName) return this.g.player;
    if (this.g.net && this.g.net.isHost) for (const rp of this.g.net.remotes.values()) if (rp.name === name) return rp;
    return null;
  }
  get playing() { return this.phase === 'play'; }
  // is this game's player in the match and alive?
  get alive() { const m = this.me; return this.playing && !!m && m.st === 'alive' && this.deadLife !== m.life && this.g.mode === 'survival'; }
  // can this player lose health now?
  get mortal() { return this.alive; }
  get seated() { return this.players.filter(p => p.tm >= 0); }
  get canStart() { return this.host && this.phase === 'lobby' && this.seated.length >= BW_MIN; }
  teamAlive(tm) { return this.players.filter(p => p.tm === tm && p.on && p.st !== 'out').length; }
  get nextEvent() { return BW_EVENTS[this.ev] || null; }
  get border() { return this.phase === 'play' ? bwBorderAt(this.t) : BW_BORDER; }

  // ---------- messages ----------
  // to the host (or, in the host's game, straight to the part that handles it)
  ask(m) {
    m.t = 'bw';
    if (this.host) this.request(this.myName, m, null); else this.g.net.send(m);
  }

  // host: something everyone should know about
  tellAll(e) { if (this.g.net && this.g.net.isHost) this.g.net.broadcast({ t: 'bw', k: 'ev', e }); this.onEvent(e); }
  tell(name, e) {
    if (name === this.myName) { this.onEvent(e); return; }
    const rp = this.playerOf(name);
    if (rp && this.g.net) this.g.net.send({ t: 'bw', k: 'ev', to: rp.id, e });
  }

  state() {
    return {
      ph: this.phase, t: r2(this.t), rd: this.round, dia: this.dia, eme: this.eme, ev: this.ev, win: this.win, gens: { dia: r2(this.gens.dia), eme: r2(this.gens.eme) },
      pl: this.players.map(p => ({ n: p.n, tm: p.tm, st: p.st, life: p.life, k: p.k, fk: p.fk, b: p.b, d: p.d, on: p.on, rt: r2(p.rt) })),
      tm: this.teams,
    };
  }

  sendState() {
    this.dirty = false; this.syncT = 0;
    if (this.g.net && this.g.net.isHost) this.g.net.broadcast({ t: 'bw', k: 'state', s: this.state() });
    this.changed();
  }

  // friend: a message from the host
  onHost(m) {
    if (m.k === 'state') this.applyState(m.s);
    else if (m.k === 'ev') this.onEvent(m.e);
  }

  applyState(s) {
    if (!s) return;
    this.phase = s.ph; this.t = s.t; this.round = s.rd; this.dia = s.dia; this.eme = s.eme; this.ev = s.ev; this.win = s.win; this.gens = s.gens;
    this.players = s.pl; this.teams = s.tm;
    this.synced = true;
    this.changed();
  }

  // the state changed: bring this game's own player in line with it
  changed() {
    this.follow();
    this.refreshGear();
    this.g.ui.bw.refresh();
  }

  // ---------- this game's player: where they are and what they can do ----------
  // the world has loaded
  loaded() {
    const m = this.me;
    this.g.player.spawn.set(0.5, BW_LOBBY_Y + 1, 0.5);
    this.makeNpcs();
    this.toLobbySpot();
    if (m && m.tm < 0 && this.playing) this.watch();
    this.seenRound = -1; this.seenPhase = '';
    this.changed();
  }

  follow() {
    const g = this.g;
    if (g.state === 'loading' || g.state === 'title' || !g.world || !(this.host || this.synced)) return;
    if (this.seenRound !== this.round) {
      // a new round: the map as it was, everyone back up in the waiting room
      const first = this.seenRound < 0;
      this.seenRound = this.round;
      if (!first) { this.resetMap(); this.g.ui.bw.titleT = this.g.ui.bw.resultT = 0; }
      this.owned = this.fresh();
      this.ender = { slots: new Array(27).fill(null) };
      this.fx = {};
      this.life = this.deadLife = 0;
      if (this.phase === 'lobby' || this.phase === 'count') { this.setMode('survival'); this.clearInventory(); this.toLobbySpot(); }
    }
    if (this.seenPhase !== this.phase) {
      const was = this.seenPhase;
      this.seenPhase = this.phase;
      if (this.phase === 'play' && was !== 'play') g.ui.bw.closeLobby();
      if (this.phase === 'end' && g.state === 'inventory') g.closeInventory();
    }
    const m = this.me;
    if (this.phase !== 'play') return;
    if (!m || m.st === 'spec' || m.st === 'out' || m.st === 'respawn') { if (g.mode !== 'spectator') this.watch(); return; }
    if (m.life !== this.life && m.life !== this.deadLife) { this.life = m.life; this.spawn(m); }
  }

  setMode(mode) { if (this.g.mode !== mode) this.g.setMode(mode, true); }

  clearInventory() {
    const g = this.g;
    if (g.state === 'inventory') { g.ui.cursor = null; g.closeInventory(); }
    g.inventory.clear();
    g.inventory.selected = 0;
  }

  moveTo(x, y, z, yaw) {
    const p = this.g.player;
    p.pos.set(x, y, z); p.vel.set(0, 0, 0); p.fallPeak = null; p.onGround = false; p.portalT = 0;
    if (yaw !== undefined) { p.yaw = yaw; p.pitch = 0; }
    this.g.genListDirty = true;
  }

  toLobbySpot() {
    const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 3;
    this.moveTo(0.5 + Math.cos(a) * r, BW_LOBBY_Y + 1.01, 0.5 + Math.sin(a) * r, Math.atan2(Math.cos(a), Math.sin(a)));
    const p = this.g.player;
    p.health = 20; p.hunger = 20; p.fire = 0; p.effects = {};
  }

  // only watching: flying about, seen by nobody
  watch() {
    const g = this.g;
    if (g.state === 'inventory') { g.ui.cursor = null; g.closeInventory(); }
    this.setMode('spectator');
    this.fx = {};
    if (g.player.pos.y > BW_LOBBY_Y - 4 || g.player.pos.y < BW_G) {
      // over the middle, looking down at their own base
      this.moveTo(0.5, BW_G + 26, 0.5, this.myTeam === 1 ? -Math.PI / 2 : Math.PI / 2);
      g.player.pitch = -0.5;
    }
  }

  // into the match (at its start, and after every death)
  spawn(m) {
    const g = this.g, i = Math.max(0, this.players.filter(p => p.tm === m.tm).indexOf(m));   // (each beside the others)
    const [x, z] = bwPos(m.tm, BW_SPOT.spawn[0] + (i === 3 ? 1.5 : 0), BW_SPOT.spawn[1] + [0, 1.5, -1.5, 0][i % 4]);
    this.setMode('survival');
    this.moveTo(x, BW_G + 1.01, z, m.tm ? Math.PI / 2 : -Math.PI / 2);
    const p = g.player;
    p.health = 20; p.hunger = 20; p.saturation = 5; p.air = 15; p.fire = 0; p.effects = {}; p.invuln = 1; p.hurtTime = 0;
    this.fx = {};
    this.clearInventory();
    const inv = g.inventory;
    inv.slots[0] = this.sword(I.WOOD_SWORD);
    if (this.owned.shears) inv.addStack(this.tool(I.SHEARS));
    if (this.owned.pick) inv.addStack(this.stepTool(BW_PICKS, this.owned.pick));
    if (this.owned.axe) inv.addStack(this.stepTool(BW_AXES, this.owned.axe));
    this.refreshGear();
    inv.changed();
  }

  sword(id) { return { id, count: 1, ench: this.swordEnch() }; }
  tool(id, ench) { return ench ? { id, count: 1, ench: Object.assign({}, ench) } : { id, count: 1 }; }
  stepTool(steps, lvl) { return this.tool(steps[lvl - 1].id, steps[lvl - 1].ench); }
  swordEnch() { const t = this.teams[this.myTeam]; return t && t.sharp ? { sharpness: 1 } : undefined; }

  // the armour this player wears and what the team's upgrades put on their things
  refreshGear() {
    const g = this.g, inv = g.inventory, t = this.teams[this.myTeam];
    if (!inv || !t || !this.playing || !this.alive) return;
    const mat = BW_ARMOR[this.owned.armor];
    let touched = false;
    for (let k = 0; k < 4; k++) {
      const id = I.ARMOR + (k < 2 ? 0 : mat) * 4 + k, ench = {};
      if (t.armor) ench.protection = t.armor;
      if (k === 3 && t.boots) ench.feather_falling = t.boots;
      const s = inv.armor[k], key = JSON.stringify(ench);
      if (s && s.id === id && JSON.stringify(s.ench || {}) === key) continue;
      inv.armor[k] = Object.keys(ench).length ? { id, count: 1, ench } : { id, count: 1 };
      touched = true;
    }
    for (const s of inv.slots) {
      const tool = s && ITEMS[s.id].tool;
      if (!tool || (tool.type !== 'sword' && tool.type !== 'axe')) continue;
      const has = !!(s.ench && s.ench.sharpness);
      if (has === !!t.sharp) continue;
      const e = Object.assign({}, s.ench);
      if (t.sharp) e.sharpness = 1; else delete e.sharpness;
      if (Object.keys(e).length) s.ench = e; else delete s.ench;
      touched = true;
    }
    if (touched) inv.changed();
  }

  // never without a sword: the wooden one goes when a better one comes, and comes back when that's gone
  keepSword() {
    const g = this.g, inv = g.inventory;
    if (!this.alive || g.ui.cursor || (g.state === 'inventory' && g.ui.chest)) return;
    const swords = inv.slots.map((s, i) => [s, i]).filter(([s]) => s && ITEMS[s.id].tool && ITEMS[s.id].tool.type === 'sword');
    if (!swords.length) {
      const i = inv.slots[0] ? inv.slots.indexOf(null) : 0;
      if (i >= 0) { inv.slots[i] = this.sword(I.WOOD_SWORD); inv.changed(); }
    } else if (swords.length > 1 && swords.some(([s]) => s.id !== I.WOOD_SWORD)) {
      for (const [s, i] of swords) if (s.id === I.WOOD_SWORD) { inv.slots[i] = null; inv.changed(); }
    }
  }

  // things that belong to their player: they can't be dropped or put in a chest
  bound(id) {
    const t = ITEMS[id] && ITEMS[id].tool;
    return id === I.WOOD_SWORD || !!ITEMS[id].armor || (!!t && (t.type === 'pickaxe' || t.type === 'axe' || t.type === 'shears'));
  }

  // this player's health ran out
  died(cause) {
    const g = this.g, p = g.player, m = this.me;
    if (g.state === 'chat') { g.ui.showChatInput(false); g.state = 'playing'; g.requestLock(); }
    if (!this.playing || !m || m.st !== 'alive') { this.toLobbySpot(); return; }
    const res = {};
    for (const id of BW_RES) res[id] = g.inventory.count(id) + (g.ui.cursor && g.ui.cursor.id === id ? g.ui.cursor.count : 0);
    this.deadLife = m.life;
    const o = this.owned;
    o.pick = Math.max(Math.min(o.pick, 1), o.pick - 1); o.axe = Math.max(Math.min(o.axe, 1), o.axe - 1);
    const fell = p.pos.y < BW_VOID + 2, x = p.pos.x, y = p.pos.y, z = p.pos.z;
    this.clearInventory();
    p.health = 20; p.fire = 0;
    Sound.death();
    this.watch();
    if (!fell) this.moveTo(x, y + 4, z);
    this.ask({ k: 'died', cause: String(cause || ''), fell: fell ? 1 : 0, res });
  }

  // ---------- effects ----------
  addFx(name, sec) { this.fx[name] = Math.max(this.fx[name] || 0, sec); }
  get speedFactor() { return (this.fx.speed ? 1.4 : 1) * (this.fx.slow ? 0.6 : 1); }
  get jumpSpeed() { return this.fx.jump ? 17 : this.fx.spring ? 11.5 : JUMP_V; }
  get softLanding() { return this.fx.jump ? 5 : this.fx.spring ? 2 : 0; }   // blocks of falling that don't count
  // how fast blocks are dug, next to normal
  get digFactor() { const t = this.teams[this.myTeam]; return (1 + 0.2 * (t ? t.haste : 0)) * (this.fx.fatigue ? 0.25 : 1); }

  // a potion or a milk was drunk to the end
  drank(id) {
    if (id === I.POTION_SPEED) this.addFx('speed', 45);
    else if (id === I.POTION_JUMP) this.addFx('jump', 45);
    else if (id === I.POTION_INVIS) { this.addFx('invis', 30); this.g.ui.toast('30초 동안 투명해집니다 (맞으면 풀림)'); }
    else if (id === I.MAGIC_MILK) { this.addFx('milk', 30); this.ask({ k: 'milk' }); this.g.ui.toast('30초 동안 함정에 걸리지 않습니다'); }
    else return;
    Sound.drink();
  }

  // this player took damage: they can be seen again
  gotHurt() { if (this.fx.invis) { delete this.fx.invis; this.g.ui.toast('맞아서 투명화가 풀렸습니다'); } }

  tickFx(dt) {
    for (const k in this.fx) { this.fx[k] -= dt; if (this.fx[k] <= 0) delete this.fx[k]; }
    const g = this.g, p = g.player, t = this.teams[this.myTeam];
    if (!this.alive) return;
    // the heal pool
    if (t && t.heal && p.health < 20 && bwInBase(this.myTeam, p.pos.x, p.pos.y, p.pos.z)) {
      this.healT += dt;
      if (this.healT >= 1.5) {
        this.healT = 0;
        p.health = Math.min(20, p.health + 1);
        g.particles.emit(p.pos.x, p.pos.y + 1.6, p.pos.z, 0.3, 1, 0.4, 0, 0.8, 0, 0.8, -0.4);
      }
    } else this.healT = 0;
    // outside the border
    const b = this.border, out = Math.max(Math.abs(p.pos.x - 0.5), Math.abs(p.pos.z - 0.5)) - b;
    if (out > 0) {
      this.borderT += dt;
      if (this.borderT >= 1) { this.borderT = 0; p.damage(2, '경계 밖에서 죽었습니다', null, 0, { raw: true, type: 'border' }); }
    } else this.borderT = 0.5;
  }

  // ---------- building and digging ----------
  // may team tm put a block here?
  mayBuildAt(x, y, z) { return y <= BW_TOP && y > BW_VOID + 4 && Math.max(Math.abs(x), Math.abs(z)) < this.border && !bwNoBuild(x, y, z); }

  // was this block put there by a player?
  placed(x, y, z, id) { return id !== this.map.at(x, y, z); }

  // may team tm dig out block id here?
  mayDigAt(tm, x, y, z, id) {
    if (id <= 0) return false;
    if (BLOCKS[id].team !== undefined) return BLOCKS[id].team !== tm;   // the other team's bed
    return this.placed(x, y, z, id);
  }

  warn(text) {
    if (this.warnT > 0) return;
    this.warnT = 1.2;
    this.g.ui.toast(text);
  }

  // this player starts to dig at a block: allowed?
  mayBreak(hit) {
    if (!this.alive) return false;
    if (this.mayDigAt(this.myTeam, hit.x, hit.y, hit.z, hit.id)) return true;
    this.warn(BLOCKS[hit.id].team === this.myTeam ? '우리 팀의 침대는 부술 수 없습니다' : '플레이어가 놓은 블록만 부술 수 있습니다');
    return false;
  }

  mayPlace(x, y, z) {
    if (!this.alive) return false;
    if (this.mayBuildAt(x, y, z)) return true;
    this.warn(y > BW_TOP ? '더 높이는 쌓을 수 없습니다' : '여기에는 블록을 놓을 수 없습니다');
    return false;
  }

  // host: a friend's block changes, checked; the ones that aren't allowed are put back in their game
  checkBlocks(rp, b) {
    const w = this.g.world, ok = [], back = [], p = this.rec(rp.name);
    const can = this.playing && p && p.st === 'alive';
    for (let i = 0; i + 3 < b.length; i += 4) {
      const [x, y, z, id] = [b[i], b[i + 1], b[i + 2], b[i + 3]], cur = w.getBlock(x, y, z);
      let good = can && Math.abs(x - rp.pos.x) < 14 && Math.abs(z - rp.pos.z) < 14;
      if (good && cur > 0 && !BLOCKS[cur].fluid && !BLOCKS[cur].replaceable) good = this.mayDigAt(p.tm, x, y, z, cur);
      if (good && id > 0) good = this.mayBuildAt(x, y, z) && (this.sells(id) || BLOCKS[id].fluid);
      if (good) ok.push(x, y, z, id); else back.push(x, y, z, cur < 0 ? this.map.at(x, y, z) : cur);
    }
    if (back.length) this.g.net.send({ t: 'blocks', to: rp.id, b: back });
    return ok;
  }

  sells(id) { return (id >= B.WOOL_RED && id <= B.BLAST_GLASS_BLUE) || id === B.END_STONE || id === B.PLANKS || id === B.SPONGE || (id >= B.LADDER && id < B.LADDER + 4); }

  // every block change in this game's world comes past here (host: a bed going)
  onBlock(x, y, z, id) {
    if (!this.host || !this.playing) return;
    const was = this.map.at(x, y, z);
    if (was > 0 && BLOCKS[was].team !== undefined && id !== was && this.teams[BLOCKS[was].team].bed) this.bedGone(BLOCKS[was].team, this.actor || this.myName);
  }

  // what a blast can break
  blastable(x, y, z, id, source) {
    if (!this.playing) return false;
    if (BLOCKS[id].team !== undefined || BLOCKS[id].container) return false;
    if (source === 'fireball' && id === B.END_STONE) return false;
    return this.placed(x, y, z, id);
  }

  resetMap() {
    const g = this.g, w = g.world, set = w.onSet, change = w.onChange;
    w.onSet = w.onChange = null;
    for (const [key, m] of [...w.mods]) {
      const [cx, cz] = key.split(',').map(Number);
      for (const i of [...m.keys()]) { const x = cx * 16 + (i & 15), y = i >> 8, z = cz * 16 + ((i >> 4) & 15); w.setBlock(x, y, z, this.map.at(x, y, z)); }
    }
    w.mods.clear();
    w.onSet = set; w.onChange = change;
    g.chests.clear();
    g.fluids.clear();
    if (g.net) g.net.outBlocks = [];
    if (this.host) {
      for (const e of g.entities) e.dispose();
      g.entities = [];
      for (const m of g.mobs.mobs) m.dispose();
      for (const a of g.mobs.arrows) a.dispose();
      g.mobs.mobs = []; g.mobs.arrows = [];
    }
  }

  // ---------- using things ----------
  // right-clicked with this in hand, looking at hit (or nothing): done something? (true: the click is used up)
  useItem(held, hit) {
    const g = this.g, id = held && held.id, open = hit && BLOCKS[hit.id];
    if (open && open.container === 'chest') {
      const tm = hit.x > 0 ? 1 : 0;
      if (this.map.at(hit.x, hit.y, hit.z) === hit.id && tm !== this.myTeam && this.teamAlive(tm)) { this.warn(`${BW_TEAMS[tm].name} 팀이 탈락해야 열 수 있습니다`); return true; }
      return false;
    }
    if (open && hit.id >= B.ENDER_CHEST && hit.id < B.ENDER_CHEST + 4) { g.openInventory('chest', hit, this.ender); g.ui.bw.enderTitle(); return true; }
    if (!held || !this.alive) return false;
    const dir = new THREE.Vector3(), c = g.camera.position;
    g.camera.getWorldDirection(dir);
    if (id === I.FIREBALL) {
      if (this.fireCool > 0) return true;
      this.fireCool = 0.5;
      this.ask({ k: 'fire', p: [r2(c.x + dir.x * 0.8), r2(c.y - 0.15 + dir.y * 0.8), r2(c.z + dir.z * 0.8)], d: [dir.x, dir.y, dir.z].map(v => Math.round(v * 1e4) / 1e4) });
      g.hand.doSwing(); g.inventory.consumeHeld();
      return true;
    }
    if (!hit) return false;
    let x = hit.x, y = hit.y, z = hit.z;
    if (!open.replaceable) { x += hit.nx; y += hit.ny; z += hit.nz; }
    if (id === B.TNT) {
      if (!g.isReplaceable(g.world.getBlock(x, y, z)) || !this.mayPlace(x, y, z)) return true;
      this.ask({ k: 'tnt', x, y, z });
    } else if (id === I.POPUP_TOWER) {
      if (!g.isReplaceable(g.world.getBlock(x, y, z)) || !this.mayPlace(x, y, z)) return true;
      this.ask({ k: 'tower', x, y, z, f: g.lookFacing() });
    } else if (id === I.DREAM_DEFENDER) this.ask({ k: 'golem', x, y, z });
    else return false;
    g.hand.doSwing(); g.inventory.consumeHeld();
    return true;
  }

  // a sponge was put down: it drinks the water around it
  soak(x, y, z) {
    const w = this.g.world;
    let n = 0;
    for (let dy = -4; dy <= 4; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= 6 && isWater(w.getBlock(x + dx, y + dy, z + dz))) { w.setBlock(x + dx, y + dy, z + dz, B.AIR); n++; }
    }
    if (n) Sound.splash();
  }

  // host: something was thrown; true: it was one of ours
  thrown(id, x, y, z, vx, vy, vz, owner) {
    if (id !== I.BRIDGE_EGG && id !== I.BEDBUG) return false;
    if (this.playing) this.g.entities.push(new BedWarsThrown(this.g, id, x, y, z, vx, vy, vz, owner));
    return true;
  }

  // may player a hurt player b (names)?
  mayHit(a, b) {
    const p = this.rec(a), q = this.rec(b);
    return this.playing && !!p && !!q && p.st === 'alive' && q.st === 'alive' && p.tm !== q.tm;
  }
  noteHit(victim, by) { if (by && by !== victim) this.lastHit.set(victim, { by, at: this.now }); }

  // host: the nearest living player who isn't on team tm
  enemyNear(tm, pos, dist) {
    let best = null, bd = dist;
    for (const pl of this.g.allPlayers()) {
      if (!pl.targetable || this.teamOf(this.nameOf(pl)) === tm) continue;
      const d = pl.pos.distanceTo(pos);
      if (d < bd) { bd = d; best = pl; }
    }
    return best;
  }

  // ---------- shopping ----------
  has(cost) { return this.g.inventory.count(cost[0]) >= cost[1]; }

  // what the shop offers this player for a key: { id, n, cost, name, desc, ench, state } (state: why it can't be bought)
  offer(key) {
    const s = BW_SHOP[key], o = this.owned, tm = Math.max(0, this.myTeam);
    let r;
    if (s.steps) {
      const L = s.steps === 'pick' ? BW_PICKS : BW_AXES, lvl = o[s.steps], step = L[Math.min(lvl, L.length - 1)];
      r = { id: step.id, n: 1, cost: step.cost, name: ITEMS[step.id].name, desc: s.desc, ench: step.ench, lvl: `${Math.min(lvl + 1, L.length)}/${L.length}`, state: lvl >= L.length ? 'max' : '' };
    } else {
      r = { id: typeof s.id === 'function' ? s.id(tm) : s.id, n: s.n || 1, cost: s.cost, name: s.name, desc: s.desc || '', ench: s.ench, state: '' };
      if (s.armor && o.armor >= s.armor) r.state = 'owned';
      if (s.shears && o.shears) r.state = 'owned';
    }
    if (!r.state && !this.has(r.cost)) r.state = 'poor';
    return r;
  }

  buy(key) {
    const g = this.g, inv = g.inventory, s = BW_SHOP[key];
    if (!s || !this.alive) return false;
    const r = this.offer(key);
    if (r.state) {
      Sound.click();
      g.ui.toast(r.state === 'max' ? '이미 최고 단계입니다' : r.state === 'owned' ? '이미 가지고 있습니다' : `${ITEMS[r.cost[0]].name} ${r.cost[1] - inv.count(r.cost[0])}개가 모자랍니다`);
      return false;
    }
    inv.remove(r.cost[0], r.cost[1]);
    let stack = { id: r.id, count: r.n };
    if (r.ench) stack.ench = Object.assign({}, r.ench);
    if (s.armor) { this.owned.armor = s.armor; stack = null; Sound.equip(); }
    else if (s.steps) {
      const L = s.steps === 'pick' ? BW_PICKS : BW_AXES, old = this.owned[s.steps] ? L[this.owned[s.steps] - 1].id : 0;
      this.owned[s.steps]++;
      const i = old ? inv.slots.findIndex(t => t && t.id === old) : -1;
      if (i >= 0) { inv.slots[i] = stack; stack = null; }
    } else if (s.shears) this.owned.shears = true;
    else if (ITEMS[r.id].tool && ITEMS[r.id].tool.type === 'sword') {
      // it takes the wooden sword's place
      const i = inv.slots.findIndex(t => t && t.id === I.WOOD_SWORD);
      if (i >= 0) { inv.slots[i] = stack; stack = null; }
    }
    if (stack) {
      const left = inv.addStack(stack);
      if (left > 0) g.throwItem(Object.assign({}, stack, { count: left }));
    }
    this.refreshGear();
    inv.changed();
    Sound.pop();
    g.ui.toast(`${r.name} 구매`);
    return true;
  }

  upgradeOffer(key) {
    const u = BW_UPGRADES[key], t = this.teams[Math.max(0, this.myTeam)], lvl = t[key], max = u.cost.length;
    const cost = [I.DIAMOND, u.cost[Math.min(lvl, max - 1)]];
    return { id: u.icon, name: u.name + (max > 1 ? ' ' + bwRoman(Math.min(lvl + 1, max)) : ''), desc: u.levels ? u.levels[Math.min(lvl, max - 1)] : u.desc, cost, lvl: max > 1 ? `${lvl}/${max}` : '', state: lvl >= max ? 'max' : this.has(cost) ? '' : 'poor' };
  }

  trapOffer(i) {
    const q = this.teams[Math.max(0, this.myTeam)].traps, cost = [I.DIAMOND, BW_TRAP_COST[Math.min(q.length, 2)]];
    return { id: BW_TRAPS[i].icon, name: BW_TRAPS[i].name, desc: BW_TRAPS[i].desc, cost, state: q.length >= BW_TRAP_COST.length ? 'full' : this.has(cost) ? '' : 'poor' };
  }

  // what: an upgrade's key, or a trap's number. The host has the last word (and gives the diamonds back if it's no)
  buyTeam(what) {
    const g = this.g, trap = typeof what === 'number', r = trap ? this.trapOffer(what) : this.upgradeOffer(what);
    if (!this.alive) return false;
    if (r.state) {
      Sound.click();
      g.ui.toast(r.state === 'max' ? '이미 최고 단계입니다' : r.state === 'full' ? '함정은 3개까지 준비할 수 있습니다' : `다이아몬드가 ${r.cost[1] - g.inventory.count(I.DIAMOND)}개 모자랍니다`);
      return false;
    }
    g.inventory.remove(I.DIAMOND, r.cost[1]);
    const t = this.teams[this.myTeam];
    this.ask(trap ? { k: 'trap', i: what, at: t.traps.length } : { k: 'up', u: what, at: t[what] });
    return true;
  }

  // ---------- the host: requests ----------
  request(name, m, rp) {
    const g = this.g, p = this.rec(name), fin = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
    if (!p) return;
    if (m.k === 'team') { this.pickTeam(p, m.tm | 0); return; }
    if (!this.playing) return;
    if (m.k === 'died') { this.death(p, m); return; }
    if (p.st !== 'alive') return;
    const pl = this.playerOf(name), near = (x, y, z, d) => !!pl && [x, y, z].every(Number.isFinite) && Math.hypot(pl.pos.x - x, pl.pos.y - y, pl.pos.z - z) < d;
    switch (m.k) {
      case 'up': {
        const u = BW_UPGRADES[m.u], t = this.teams[p.tm];
        if (!u) return;
        const lvl = t[m.u], cost = u.cost[m.at | 0] || 0;
        if (lvl !== (m.at | 0) || lvl >= u.cost.length) { this.tell(name, { e: 'refund', n: cost }); return; }
        t[m.u]++;
        this.tellTeam(p.tm, { e: 'bought', n: name, text: u.name + (u.cost.length > 1 ? ' ' + bwRoman(t[m.u]) : '') });
        this.sendState();
        return;
      }
      case 'trap': {
        const t = this.teams[p.tm], i = m.i | 0, at = m.at | 0;
        if (!BW_TRAPS[i]) return;
        if (t.traps.length !== at || at >= BW_TRAP_COST.length) { this.tell(name, { e: 'refund', n: BW_TRAP_COST[at] || 0 }); return; }
        t.traps.push(i);
        this.tellTeam(p.tm, { e: 'bought', n: name, text: BW_TRAPS[i].name });
        this.sendState();
        return;
      }
      case 'milk': this.milk.set(name, 30); return;
      case 'fire':
        if (!fin(m.p) || !fin(m.d) || !near(...m.p, 6)) return;
        g.entities.push(new BedWarsFireball(g, m.p[0], m.p[1], m.p[2], m.d[0], m.d[1], m.d[2], rp || null));
        g.worldFx('fireball', m.p[0], m.p[1], m.p[2]);
        return;
      case 'tnt': {
        const x = m.x | 0, y = m.y | 0, z = m.z | 0;
        if (!near(x, y, z, 9) || !this.mayBuildAt(x, y, z)) return;
        const t = new PrimedTNT(g, x + 0.5, y, z + 0.5, BW_TNT_FUSE, B.TNT);
        t.by = name;
        g.entities.push(t);
        return;
      }
      case 'tower': if (near(m.x, m.y, m.z, 9)) this.tower(p.tm, m.x | 0, m.y | 0, m.z | 0, m.f & 3); return;
      case 'golem':
        if (near(m.x, m.y, m.z, 9)) this.summon('iron_golem', p.tm, m.x + 0.5, m.y, m.z + 0.5, 240);
        return;
    }
  }

  tellTeam(tm, e) { for (const p of this.players) if (p.tm === tm && p.on) this.tell(p.n, e); }

  summon(type, tm, x, y, z, life) {
    const m = this.g.mobs.addNear(type, x, y, z, {});
    m.team = tm; m.lifeLeft = life;
    if (type === 'iron_golem') m.health = Math.min(m.health, 60);
    this.g.worldFx('smoke', x, y + 0.5, z);
    return m;
  }

  pickTeam(p, tm) {
    if (this.phase !== 'lobby' || (tm !== 0 && tm !== 1) || p.tm === tm) return;
    if (this.players.filter(q => q.tm === tm).length >= BW_MAX / 2) { this.tell(p.n, { e: 'toast', text: '그 팀은 가득 찼습니다' }); return; }
    p.tm = tm; p.st = 'alive';
    this.sendState();
  }

  // the pop-up tower: wool walls round a ladder, a door towards the player, a platform with battlements on top
  tower(tm, x, y, z, f) {
    const wool = B.WOOL_RED + tm, cells = [], [fx, fz] = FACE_DIRS[f], sx = -fz, sz = fx;   // f: away from the player; s: sideways
    const at = (a, s, dy, id) => cells.push([x + fx * a + sx * s, y + dy, z + fz * a + sz * s, id]);
    // the middle column (with the ladder) is one block further on than the clicked cell, which becomes the doorway
    for (let dy = 0; dy < 6; dy++) {
      for (const [a, s] of [[2, 0], [2, -1], [2, 1], [1, -1], [1, 1], [0, -1], [0, 1], [0, 0]]) if (!(a === 0 && s === 0 && dy < 2)) at(a, s, dy, wool);
      at(1, 0, dy, B.LADDER + f);
    }
    for (let a = -1; a <= 3; a++) for (let s = -2; s <= 2; s++) if (a !== 1 || s !== 0) at(a, s, 6, wool);
    at(1, 0, 6, B.LADDER + f);
    for (let a = -1; a <= 3; a++) for (let s = -2; s <= 2; s++) if (a === -1 || a === 3 || Math.abs(s) === 2) { at(a, s, 7, wool); if ((a + s + 9) % 2) at(a, s, 8, wool); }
    this.builds.push({ cells, i: 0, acc: 0 });
  }

  tickBuilds(dt) {
    const g = this.g, w = g.world;
    for (const b of this.builds) {
      b.acc += dt * 60;
      for (; b.acc >= 1 && b.i < b.cells.length; b.acc--, b.i++) {
        const [x, y, z, id] = b.cells[b.i];
        if (!g.isReplaceable(w.getBlock(x, y, z)) || !this.mayBuildAt(x, y, z)) continue;
        if (BLOCKS[id].solid && g.allPlayers().some(p => p.targetable && p.intersectsBlock(x, y, z))) continue;
        w.setBlock(x, y, z, id);
        if (b.i % 6 === 0) g.worldFx('build', x + 0.5, y + 0.5, z + 0.5);
      }
    }
    this.builds = this.builds.filter(b => b.i < b.cells.length);
  }

  // ---------- the host: the match ----------
  // players who came and went
  syncPlayers() {
    const g = this.g, here = new Set([this.myName]);
    if (g.net && g.net.isHost) for (const rp of g.net.remotes.values()) if (rp.ready) here.add(rp.name);
    const open = this.phase === 'lobby' || this.phase === 'count';
    let changed = false;
    for (const n of here) {
      const p = this.rec(n);
      if (!p) {
        const count = tm => this.players.filter(q => q.tm === tm).length;
        const tm = !open || this.seated.length >= BW_MAX ? -1 : count(0) <= count(1) ? 0 : 1;
        this.players.push({ n, tm, st: tm < 0 ? 'spec' : 'alive', life: 0, k: 0, fk: 0, b: 0, d: 0, on: 1, rt: 0 });
        changed = true;
      } else if (!p.on) {
        // back again: into the match while the bed stands
        p.on = 1; changed = true;
        if (p.tm >= 0 && this.playing) { if (this.teams[p.tm].bed) { p.st = 'respawn'; p.rt = BW_RESPAWN; } else p.st = 'out'; }
      }
    }
    for (const p of [...this.players]) {
      if (here.has(p.n) || !p.on) continue;
      changed = true;
      if (open || p.tm < 0) { this.players.splice(this.players.indexOf(p), 1); continue; }
      p.on = 0;
      if (p.st !== 'out') p.st = 'out';
      this.checkWin();
    }
    if (open) for (const p of this.players) if (p.tm < 0 && this.seated.length < BW_MAX) { p.tm = this.players.filter(q => q.tm === 0).length <= this.players.filter(q => q.tm === 1).length ? 0 : 1; p.st = 'alive'; changed = true; }
    if (changed) this.dirty = true;
  }

  // the host pressed the start button
  start() {
    if (!this.canStart) return false;
    // nobody plays against an empty team
    for (const tm of [0, 1]) if (!this.players.some(p => p.tm === tm)) { const o = this.seated; o[o.length - 1].tm = tm; }
    this.phase = 'count'; this.t = 0; this.said = BW_COUNTDOWN + 1;
    this.sendState();
    return true;
  }

  cancelStart(why) {
    this.phase = 'lobby'; this.t = 0;
    this.tellAll({ e: 'cancel', why });
    this.sendState();
  }

  begin() {
    this.phase = 'play'; this.t = 0; this.ev = 0; this.dia = this.eme = 1; this.win = null;
    this.gens = { dia: BW_GEN.dia.every[0], eme: BW_GEN.eme.every[0] };
    this.teams = [newBwTeam(), newBwTeam()];
    this.forgeT = [[0, 0, 0], [0, 0, 0]];
    this.trapCool = [0, 0];
    this.lastHit.clear(); this.milk.clear(); this.builds = [];
    for (const p of this.players) Object.assign(p, { st: p.tm < 0 ? 'spec' : 'alive', life: 1, k: 0, fk: 0, b: 0, d: 0, rt: 0 });
    this.tellAll({ e: 'start' });
    this.sendState();
  }

  backToLobby() {
    this.phase = 'lobby'; this.t = 0; this.round++; this.win = null;
    this.players = this.players.filter(p => p.on);
    for (const p of this.players) Object.assign(p, { st: p.tm < 0 ? 'spec' : 'alive', life: 0, k: 0, fk: 0, b: 0, d: 0, rt: 0 });
    this.teams = [newBwTeam(), newBwTeam()];
    this.sendState();
  }

  // a player's own game says they died
  death(p, m) {
    if (p.st !== 'alive') return;
    const hit = this.lastHit.get(p.n), final = !this.teams[p.tm].bed;
    let by = hit && this.now - hit.at < BW_HIT_MEMORY ? this.rec(hit.by) : null;
    if (by && by.tm === p.tm) by = null;
    this.lastHit.delete(p.n);
    p.d++;
    if (by) {
      by.k++;
      if (final) by.fk++;
      // the killer gets what they carried
      const killer = by.st === 'alive' && this.playerOf(by.n), got = {};
      if (killer) for (const id of BW_RES) {
        const n = clamp((m.res && m.res[id]) | 0, 0, 2304);
        if (!n) continue;
        got[id] = n;
        for (let left = n; left > 0; left -= 64) this.giveTo(killer, { id, count: Math.min(64, left) });
      }
      if (Object.keys(got).length) this.tell(by.n, { e: 'loot', got });
    }
    p.st = final ? 'out' : 'respawn'; p.rt = BW_RESPAWN;
    this.tellAll({ e: 'death', n: p.n, tm: p.tm, by: by ? by.n : null, final, fell: m.fell ? 1 : 0, c: String(m.cause || '').slice(0, 60) });
    this.sendState();
    this.checkWin();
  }

  giveTo(pl, stack) {
    const g = this.g;
    if (pl === g.player) { const left = g.inventory.addStack(stack); if (left > 0) g.spawnItem(Object.assign({}, stack, { count: left }), pl.pos.x, pl.pos.y + 0.5, pl.pos.z); }
    else if (g.net) g.net.give(pl, stack);
  }

  bedGone(tm, by) {
    const t = this.teams[tm], p = by ? this.rec(by) : null;
    if (!t.bed) return;
    t.bed = 0;
    if (p) p.b++;
    // both halves go
    const w = this.g.world, k = tm ? -1 : 1;
    for (const x of [-BW_BASE_X + 8, -BW_BASE_X + 9]) {
      w.setBlock(x * k, BW_G + 1, 0, B.AIR);
      // (while a friend's changes are being applied, others aren't passed on by themselves)
      const net = this.g.net;
      if (net && net.applying) net.outBlocks.push(x * k, BW_G + 1, 0, B.AIR);
    }
    this.tellAll({ e: 'bed', tm, by: p ? p.n : null });
    this.sendState();
    this.checkWin();
  }

  checkWin() {
    if (!this.playing) return;
    const left = [0, 1].map(tm => this.teamAlive(tm));
    for (const tm of [0, 1]) if (!left[tm] && !this.teams[tm].gone) { this.teams[tm].gone = 1; this.tellAll({ e: 'gone', tm }); }
    if (left[0] && left[1]) return;
    this.over(left[0] ? 0 : left[1] ? 1 : -1);
  }

  over(win) {
    if (!this.playing) return;
    this.phase = 'end'; this.t = 0; this.win = win;
    this.builds = [];
    this.tellAll({ e: 'over', win });
    this.sendState();
  }

  runEvent(ev) {
    if (ev.dia) this.dia = ev.dia;
    if (ev.eme) this.eme = ev.eme;
    this.tellAll({ e: 'event', i: BW_EVENTS.indexOf(ev) });
    if (ev.beds) for (const tm of [0, 1]) this.bedGone(tm, null);
    if (ev.dragons) for (const tm of [0, 1]) {
      const m = this.g.mobs.add('ender_dragon', tm ? 40 : -40, BW_G + 34, 0.5, {});
      m.team = tm; m.home = { x: 0.5, y: BW_G, z: 0.5 };
    }
    if (ev.over) this.over(-1);
    this.dirty = true;
  }

  // put one more of id at a generator, on top of what's lying there (cap: at most this many)
  generate(key, id, x, y, z, cap, forge) {
    const g = this.g, e = g.entities.find(e => e.gen === key && !e.removed && e.stack && e.stack.id === id);
    if (e) { if (e.stack.count < cap) e.stack.count++; e.age = Math.min(e.age, 60); return; }
    const it = g.spawnItem({ id, count: 1 }, x + (Math.random() - 0.5) * 0.7, y, z + (Math.random() - 0.5) * 0.7, 0, 0, 0, 0);
    if (it) { it.gen = key; it.forge = !!forge; }
  }

  // a forge's items go to everyone of the team standing there, not only to the first
  shareForge(item, who) {
    const g = this.g, tm = this.teamOf(this.nameOf(who));
    for (const pl of g.allPlayers()) {
      if (pl === who || !pl.targetable || this.teamOf(this.nameOf(pl)) !== tm || pl.pos.distanceTo(item.pos) > 2.5) continue;
      this.giveTo(pl, { id: item.stack.id, count: item.stack.count });
    }
  }

  tickGenerators(dt) {
    for (const k of ['dia', 'eme']) {
      const G = BW_GEN[k], tier = this[k] - 1;
      this.gens[k] -= dt;
      if (this.gens[k] > 0) { this.gens[k] = Math.min(this.gens[k], G.every[tier]); continue; }
      this.gens[k] += G.every[tier];
      const z = k === 'dia' ? BW_DIA_Z : BW_EME_Z;
      for (const s of [1, -1]) this.generate(k + s, G.id, 0.5, BW_G + 1.3, s * z + 0.5, G.cap[tier]);
      this.dirty = true;
    }
    for (const tm of [0, 1]) {
      if (this.teams[tm].gone) continue;
      const lvl = this.teams[tm].forge, T = this.forgeT[tm], [x, z] = bwPos(tm, ...BW_SPOT.forge), boost = BW_FORGE.boost[lvl];
      T[0] += dt * boost; T[1] += dt * boost; T[2] += lvl >= 3 ? dt * (lvl > 3 ? 1.5 : 1) : 0;
      if (T[0] >= BW_FORGE.iron) { T[0] -= BW_FORGE.iron; this.generate('forge' + tm, I.IRON_INGOT, x, BW_G + 1.3, z, BW_FORGE.cap.iron, true); }
      if (T[1] >= BW_FORGE.gold) { T[1] -= BW_FORGE.gold; this.generate('forge' + tm, I.GOLD_INGOT, x, BW_G + 1.3, z, BW_FORGE.cap.gold, true); }
      if (T[2] >= BW_FORGE.emerald) { T[2] -= BW_FORGE.emerald; this.generate('forge' + tm, I.EMERALD, x, BW_G + 1.3, z, BW_FORGE.cap.emerald, true); }
    }
  }

  tickTraps(dt) {
    for (const [n, s] of this.milk) if (s - dt <= 0) this.milk.delete(n); else this.milk.set(n, s - dt);
    for (const tm of [0, 1]) this.trapCool[tm] = Math.max(0, this.trapCool[tm] - dt);
    this.trapT -= dt;
    if (this.trapT > 0) return;
    this.trapT = 0.2;
    for (const tm of [0, 1]) {
      const q = this.teams[tm].traps;
      if (!q.length || this.trapCool[tm] > 0) continue;
      for (const p of this.players) {
        if (p.tm !== 1 - tm || p.st !== 'alive' || this.milk.has(p.n)) continue;
        const pl = this.playerOf(p.n);
        if (!pl || !pl.targetable || !bwInBase(tm, pl.pos.x, pl.pos.y, pl.pos.z)) continue;
        const kind = q.shift();
        this.trapCool[tm] = BW_TRAP_COOL;
        this.tellAll({ e: 'trap', tm, kind, n: p.n });
        this.sendState();
        break;
      }
    }
  }

  tickMobs(dt) {
    for (const m of this.g.mobs.mobs) {
      if (m.lifeLeft === undefined || !m.alive) continue;
      m.lifeLeft -= dt;
      if (m.lifeLeft <= 0) { m.lifeLeft = undefined; m.quiet = true; m.die(false); }
    }
  }

  // ---------- every tick ----------
  tick(dt) {
    const g = this.g;
    this.now += dt;
    this.warnT = Math.max(0, this.warnT - dt); this.fireCool = Math.max(0, this.fireCool - dt);
    g.time = 0.22;
    g.weather.rainTarget = 0; g.weather.thunderTarget = 0;
    this.t += dt;
    if (this.host) this.tickHost(dt);
    else for (const k of ['dia', 'eme']) this.gens[k] = Math.max(0, this.gens[k] - dt);
    for (const p of this.players) if (p.st === 'respawn') p.rt = Math.max(0, p.rt - dt);
    const p = g.player;
    // falling out of the world: death in the match, back up in the waiting room before it
    if (p.pos.y < BW_VOID && g.mode === 'survival') {
      if (this.alive) p.damage(1000, '허공으로 떨어졌습니다', null, 0, { raw: true, type: 'void', bullet: true });
      else this.toLobbySpot();
    } else if (g.mode === 'survival' && (this.phase === 'lobby' || this.phase === 'count') && p.pos.y < BW_LOBBY_Y - 3) this.toLobbySpot();
    if (g.mode === 'spectator') { p.pos.x = clamp(p.pos.x, -110, 110); p.pos.z = clamp(p.pos.z, -110, 110); p.pos.y = clamp(p.pos.y, BW_VOID, CH + 10); }
    if (g.mode === 'survival') { p.hunger = 20; p.exhaustion = 0; }
    this.tickFx(dt);
    this.keepSword();
    for (const n of this.npcs) this.tickNpc(n, dt);
    g.ui.bw.tick(dt);
  }

  tickHost(dt) {
    this.syncPlayers();
    if (this.phase === 'count') {
      if (this.seated.length < BW_MIN) this.cancelStart('사람이 모자라 시작을 취소했습니다');
      else {
        const left = Math.ceil(BW_COUNTDOWN - this.t);
        if (left < this.said) { this.said = left; if (left > 0) this.tellAll({ e: 'count', n: left }); }
        if (this.t >= BW_COUNTDOWN) this.begin();
      }
    } else if (this.phase === 'play') {
      while (this.nextEvent && this.t >= this.nextEvent.t && this.playing) this.runEvent(BW_EVENTS[this.ev++]);
      if (this.playing) {
        this.tickGenerators(dt);
        this.tickTraps(dt);
        this.tickBuilds(dt);
        this.tickMobs(dt);
        for (const p of this.players) if (p.st === 'respawn' && p.on && p.rt <= dt) { p.st = 'alive'; p.life++; this.dirty = true; }
      }
    } else if (this.phase === 'end' && this.t >= BW_END) this.backToLobby();
    this.syncT += dt;
    if (this.dirty || this.syncT > 3) this.sendState();
  }

  // ---------- the shopkeepers (each game has its own; they're only there to be clicked) ----------
  makeNpcs() {
    for (const n of this.npcs) n.mob.dispose();
    this.npcs = [];
    for (const tm of [0, 1]) for (const kind of ['shop', 'upgrades']) {
      const [x, z] = bwPos(tm, ...BW_SPOT[kind]), front = (kind === 'shop') === (tm === 0) ? 0 : Math.PI;
      const mob = new Mob(this.g.mobs, 'villager', x, BW_G + 1, z, { yaw: front, color: kind === 'shop' ? 0 : 2 });
      mob.onGround = true;
      this.npcs.push({ mob, kind, tm, front });
    }
  }

  tickNpc(n, dt) {
    const m = n.mob, p = this.g.player, dx = p.pos.x - m.pos.x, dz = p.pos.z - m.pos.z, near = this.g.mode === 'survival' && Math.hypot(dx, dz) < 9;
    m.bodyYaw = n.front;
    m.lookYaw = n.front + (near ? clamp(angleDiff(n.front, Math.atan2(dx, dz)), -1.1, 1.1) : 0);
    m.lookPitch = near ? clamp((p.eyeY - m.eyeY) / Math.max(1, Math.hypot(dx, dz)), -0.5, 0.5) : 0;
    m.syncModel(dt);
  }

  // the shopkeeper under the crosshair, within maxDist
  npcAt(o, d, maxDist) {
    let best = null, bt = maxDist;
    for (const n of this.npcs) {
      const p = n.mob.pos, t = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - 0.4, p.y, p.z - 0.4, p.x + 0.4, p.y + 2, p.z + 0.4, bt);
      if (t >= 0 && t <= bt) { bt = t; best = n; }
    }
    return best;
  }

  openShop(n) {
    if (!this.alive) return;
    Sound.mob('villager', 'idle', n.mob.pos.x, n.mob.eyeY, n.mob.pos.z);
    this.g.openInventory(n.kind);
  }

  // ---------- what everyone sees and hears ----------
  onEvent(e) {
    const g = this.g, ui = g.ui, bw = ui.bw, my = this.myTeam, me = this.myName;
    if (!g.world || g.state === 'loading') return;
    const col = tm => (BW_TEAMS[tm] ? 'bw-' + BW_TEAMS[tm].cls : 'sys');
    switch (e.e) {
      case 'count': bw.title(String(e.n), '곧 시작합니다', 1.1, e.n <= 3 ? 'warn' : ''); Sound.tone(e.n <= 3 ? 660 : 520, 0.12, 'square', 0.12); break;
      case 'cancel': ui.chatLine(e.why, 'sys'); ui.toast(e.why); break;
      case 'start':
        Sound.levelUp();
        bw.title('배드워즈', '침대를 지키고 상대 팀의 침대를 부수세요', 4);
        ui.chatLine('침대가 있는 동안은 죽어도 5초 뒤에 부활합니다. 생성기의 자원으로 상점에서 장비를 사세요.', 'sys');
        break;
      case 'death': {
        const killer = e.by ? this.teamOf(e.by) : -1;
        const text = e.fell ? (e.by ? `${e.by}님이 ${e.n}님을 허공으로 떨어뜨렸습니다` : `${e.n}님이 허공으로 떨어졌습니다`)
          : e.by ? `${e.by}님이 ${e.n}님을 처치했습니다` : `${e.n}: ${e.c || '사망했습니다'}`;
        ui.chatLine(text + (e.final ? '  ★ 최종 킬!' : ''), killer >= 0 ? col(killer) : col(e.tm));
        if (e.n === me) { if (e.final) bw.title('최종 사망', '침대가 없어 더 이상 부활할 수 없습니다. 이제 관전합니다', 5, 'bad'); }
        else if (e.by === me) Sound.tone(880, 0.12, 'square', 0.12, 1320);
        break;
      }
      case 'loot':
        ui.chatLine('획득: ' + BW_RES.filter(id => e.got[id]).map(id => `${ITEMS[id].name} ${e.got[id]}개`).join(', '), 'sys');
        break;
      case 'bed': {
        const T = BW_TEAMS[e.tm];
        ui.chatLine(`${T.name} 팀의 침대가 파괴되었습니다!` + (e.by ? ` (${e.by}님)` : ''), col(e.tm));
        if (e.tm === my) { bw.title('침대가 파괴되었습니다!', '이제 죽으면 부활할 수 없습니다', 4, 'bad'); Sound.bedGone(true); }
        else { bw.title('', `${T.name} 팀의 침대가 파괴되었습니다`, 3); Sound.bedGone(false); }
        break;
      }
      case 'gone': ui.chatLine(`${BW_TEAMS[e.tm].name} 팀이 탈락했습니다!`, col(e.tm)); break;
      case 'bought': ui.chatLine(`팀 구매: ${e.text} (${e.n}님)`, 'sys'); Sound.trade(); break;
      case 'refund': if (e.n > 0) { g.inventory.add(I.DIAMOND, e.n); ui.toast('다른 팀원이 먼저 샀습니다'); } break;
      case 'toast': ui.toast(e.text); break;
      case 'event': {
        const ev = BW_EVENTS[e.i];
        if (ev.dia || ev.eme) ui.chatLine(`${ev.dia ? '다이아몬드' : '에메랄드'} 생성기가 ${bwRoman(ev.dia || ev.eme)} 단계로 올라갔습니다`, 'sys');
        else if (ev.beds) { bw.title('', '모든 침대가 파괴되고 경계가 좁아지기 시작합니다', 4, 'warn'); }
        else if (ev.dragons) { bw.title('서든 데스', '팀마다 드래곤이 나타났습니다', 4, 'warn'); Sound.mob('ender_dragon', 'growl', g.player.pos.x, g.player.pos.y + 10, g.player.pos.z); }
        break;
      }
      case 'trap': this.sprung(e); break;
      case 'over': {
        const won = e.win >= 0 && e.win === my;
        bw.title(e.win < 0 ? '무승부' : my < 0 ? '게임 종료' : won ? '승리!' : '패배', e.win < 0 ? '시간이 다 되었습니다' : `${BW_TEAMS[e.win].name} 팀이 이겼습니다`, BW_END - 1, won ? 'good' : e.win < 0 || my < 0 ? '' : 'bad');
        ui.chatLine(e.win < 0 ? '무승부로 끝났습니다' : `${BW_TEAMS[e.win].name} 팀 승리!`, e.win < 0 ? 'sys' : col(e.win));
        bw.showResult();
        if (won) Sound.levelUp(); else Sound.tone(300, 0.6, 'triangle', 0.15, 150);
        break;
      }
    }
  }

  // someone walked into a base with a trap
  sprung(e) {
    const g = this.g, ui = g.ui, trap = BW_TRAPS[e.kind], p = g.player;
    if (e.tm === this.myTeam) {
      ui.bw.title('함정 발동!', e.kind === 2 ? `${e.n}님이 기지에 들어왔습니다` : trap.name, 3, 'warn');
      ui.chatLine(`${trap.name} 함정이 발동했습니다!`, 'sys');
      for (let i = 0; i < 4; i++) Sound.tone(i % 2 ? 740 : 988, 0.12, 'square', 0.12, 0, i * 0.14);
      if (e.kind === 1 && this.alive && bwInBase(e.tm, p.pos.x, p.pos.y, p.pos.z)) { this.addFx('speed', 15); this.addFx('spring', 15); }
    }
    if (e.n !== this.myName || !this.alive) return;
    ui.toast('함정에 걸렸습니다: ' + trap.name);
    if (e.kind === 0) { this.addFx('blind', 8); this.addFx('slow', 8); }
    else if (e.kind === 2) delete this.fx.invis;
    else if (e.kind === 3) this.addFx('fatigue', 10);
  }

  dispose() {
    for (const n of this.npcs) n.mob.dispose();
    this.npcs = [];
    this.g.ui.bw.clear();
  }
}

// ======================================================================
// host: a bridge egg (lays wool under where it flies) or a bedbug (a silverfish comes out where it lands)
class BedWarsThrown {
  constructor(game, id, x, y, z, vx, vy, vz, owner) {
    this.game = game; this.iconId = id; this.owner = owner || null;
    this.pos = new THREE.Vector3(x, y, z); this.from = this.pos.clone();
    this.vel = new THREE.Vector3(vx, vy, vz);
    if (id === I.BRIDGE_EGG) this.vel.multiplyScalar(22 / Math.max(1, this.vel.length()));
    this.tm = game.bw.teamOf(owner ? owner.name : game.bw.myName);
    this.age = 0;
    this.trail = [];
    this.mat = new THREE.SpriteMaterial({ map: iconTexture(id), transparent: true, alphaTest: 0.5 });
    this.mesh = new THREE.Sprite(this.mat);
    this.mesh.scale.set(0.36, 0.36, 1);
    this.mesh.position.copy(this.pos);
    game.scene.add(this.mesh);
  }

  update(dt) {
    const g = this.game, w = g.world, egg = this.iconId === I.BRIDGE_EGG;
    if (this.removed || !g.bw || !g.bw.playing) return false;
    this.age += dt;
    this.layBridge();
    if (this.pos.y < BW_VOID || this.age > 6) return false;
    if (egg && this.age > 1.5) return this.trail.length > 0;   // (it's gone; its last wool is still coming)
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.25)), h = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.vel.y -= (egg ? 7 : 12) * h;
      const nx = this.pos.x + this.vel.x * h, ny = this.pos.y + this.vel.y * h, nz = this.pos.z + this.vel.z * h;
      const b = w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
      if (b < 0 || (b > 0 && B_SOLID[b])) { this.land(); return this.trail.length > 0 && ((this.age = Math.max(this.age, 1.6)), true); }
      if (!egg) for (const pl of g.allPlayers()) {
        if (!pl.targetable || g.bw.teamOf(g.bw.nameOf(pl)) === this.tm) continue;
        if (Math.abs(nx - pl.pos.x) < 0.4 && Math.abs(nz - pl.pos.z) < 0.4 && ny > pl.pos.y && ny < pl.pos.y + P_H) { this.land(); return false; }
      }
      this.pos.set(nx, ny, nz);
      if (egg && this.pos.distanceTo(this.from) > 2.5) this.lay();
    }
    this.mesh.position.copy(this.pos);
    return true;
  }

  // the bridge comes out a moment behind the egg, so nobody stands in its way
  lay() {
    const x = Math.floor(this.pos.x), y = Math.floor(this.pos.y) - 2, z = Math.floor(this.pos.z);
    const side = Math.abs(this.vel.x) > Math.abs(this.vel.z) ? [0, 1] : [1, 0];
    for (const [dx, dz] of [[0, 0], side]) {
      const c = [x + dx, y, z + dz], k = c.join();
      if (this.last !== k && !this.trail.some(t => t.k === k)) this.trail.push({ c, k, at: this.age + 0.1 });
    }
  }

  layBridge() {
    const g = this.game, w = g.world;
    while (this.trail.length && this.trail[0].at <= this.age) {
      const [x, y, z] = this.trail.shift().c;
      if (!g.isReplaceable(w.getBlock(x, y, z)) || !g.bw.mayBuildAt(x, y, z) || g.allPlayers().some(p => p.targetable && p.intersectsBlock(x, y, z))) continue;
      w.setBlock(x, y, z, B.WOOL_RED + this.tm);
      g.worldFx('build', x + 0.5, y + 0.5, z + 0.5);
    }
    if (this.age > 1.5) this.mesh.visible = false;
  }

  land() {
    const g = this.game, p = this.pos;
    if (this.iconId === I.BEDBUG) g.bw.summon('silverfish', this.tm, p.x, p.y + 0.1, p.z, 15);
    else g.worldFx('egg', p.x, p.y, p.z);
  }

  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// host: a player's fireball: a small blast with a big push
class BedWarsFireball extends Fireball {
  constructor(game, x, y, z, dx, dy, dz, owner) {
    super(game, x, y, z, dx, dy, dz, false, owner || game.player);
    this.vel.multiplyScalar(26 / this.vel.length());
    this.byPlayer = this.owner;
  }

  impact(x, y, z) { if (this.game.bw) explode(this.game, x, y, z, 2.2, 'fireball', { by: this.game.bw.nameOf(this.owner) }); }
}
