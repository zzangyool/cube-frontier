'use strict';
// ===== Villager trading and chest loot =====
// Each profession has offers for five levels, like the original (novice ... master). Trading earns the villager
// experience; at the next level new offers appear. Every offer can be used a few times, and villagers restock
// twice a day. Prices are mostly the original's, adjusted to the items this game has.

const TRADE_LEVELS = ['초보자', '견습생', '숙련자', '전문가', '달인'];
const TRADE_XP = [0, 10, 70, 150, 250];   // villager experience at which each level starts
const EM = I.EMERALD;

// offer: buy [id, n] (+ buy2) -> sell [id, n] | ench: [item, min level, max level] | book: true
function tradeTable() {
  return [
    // farmer
    [
      [{ buy: [I.WHEAT, 20], sell: [EM, 1], max: 16, xp: 2 }, { buy: [I.POTATO, 26], sell: [EM, 1], max: 16, xp: 2 }, { buy: [EM, 1], sell: [I.BREAD, 6], max: 16, xp: 1 }],
      [{ buy: [I.CARROT, 22], sell: [EM, 1], max: 16, xp: 10 }, { buy: [EM, 1], sell: [I.APPLE, 4], max: 16, xp: 5 }],
      [{ buy: [B.SUGAR_CANE, 24], sell: [EM, 1], max: 16, xp: 20 }, { buy: [EM, 1], sell: [I.BAKED_POTATO, 8], max: 12, xp: 10 }],
      [{ buy: [I.EGG, 16], sell: [EM, 1], max: 12, xp: 30 }, { buy: [EM, 1], sell: [I.MUSHROOM_STEW, 1], max: 12, xp: 15 }],
      [{ buy: [EM, 6], sell: [I.GOLDEN_APPLE, 1], max: 12, xp: 30 }],
    ],
    // librarian
    [
      [{ buy: [I.PAPER, 24], sell: [EM, 1], max: 16, xp: 2 }, { buy: [EM, 9], sell: [B.BOOKSHELF, 1], max: 12, xp: 1 }, { book: true, max: 12, xp: 1 }],
      [{ buy: [I.BOOK, 4], sell: [EM, 1], max: 12, xp: 10 }, { book: true, max: 12, xp: 5 }],
      [{ buy: [EM, 1], sell: [B.GLASS, 4], max: 12, xp: 10 }, { book: true, max: 12, xp: 10 }],
      [{ buy: [EM, 5], sell: [I.EXP_BOTTLE, 2], max: 12, xp: 15 }, { book: true, max: 12, xp: 15 }],
      [{ book: true, max: 12, xp: 30 }],
    ],
    // cleric
    [
      [{ buy: [I.ROTTEN_FLESH, 32], sell: [EM, 1], max: 16, xp: 2 }, { buy: [EM, 1], sell: [I.LAPIS, 1], max: 12, xp: 1 }],
      [{ buy: [I.GOLD_INGOT, 3], sell: [EM, 1], max: 12, xp: 10 }, { buy: [EM, 1], sell: [I.LAPIS, 2], max: 12, xp: 5 }, { buy: [EM, 4], sell: [B.GLOWSTONE, 1], max: 12, xp: 5 }],
      [{ buy: [I.SPIDER_EYE, 4], sell: [EM, 1], max: 12, xp: 20 }, { buy: [EM, 5], sell: [B.OBSIDIAN, 4], max: 12, xp: 10 }],
      [{ buy: [I.BONE, 18], sell: [EM, 1], max: 12, xp: 30 }, { buy: [I.NETHER_WART, 22], sell: [EM, 1], max: 12, xp: 30 }, { buy: [EM, 4], sell: [I.EXP_BOTTLE, 1], max: 12, xp: 15 }],
      [{ buy: [EM, 3], sell: [I.EXP_BOTTLE, 1], max: 12, xp: 30 }],
    ],
    // blacksmith (the original's armorer, weaponsmith and toolsmith in one)
    [
      [{ buy: [I.COAL, 15], sell: [EM, 1], max: 16, xp: 2 }, { buy: [EM, 3], sell: [I.IRON_AXE, 1], max: 12, xp: 1 }, { buy: [EM, 4], sell: [I.ARMOR + 3 * 4 + 3, 1], max: 12, xp: 1 }],
      [{ buy: [I.IRON_INGOT, 4], sell: [EM, 1], max: 12, xp: 10 }, { buy: [EM, 5], sell: [I.ARMOR + 3 * 4, 1], max: 12, xp: 5 }, { buy: [EM, 7], sell: [I.ARMOR + 3 * 4 + 2, 1], max: 12, xp: 5 }],
      [{ buy: [I.FLINT, 24], sell: [EM, 1], max: 12, xp: 20 }, { buy: [EM, 9], sell: [I.ARMOR + 3 * 4 + 1, 1], max: 12, xp: 10 }, { ench: [I.IRON_SWORD, 5, 19], price: 7, max: 3, xp: 10 }],
      [{ buy: [I.DIAMOND, 1], sell: [EM, 1], max: 12, xp: 30 }, { ench: [I.DIAMOND_AXE, 5, 19], price: 12, max: 3, xp: 15 }],
      [{ ench: [I.DIAMOND_PICKAXE, 5, 19], price: 13, max: 3, xp: 30 }, { ench: [I.ARMOR + 4 * 4 + 1, 5, 19], price: 16, max: 3, xp: 30 }],
    ],
    // butcher
    [
      [{ buy: [I.RAW_CHICKEN, 14], sell: [EM, 1], max: 16, xp: 2 }, { buy: [I.RAW_PORK, 7], sell: [EM, 1], max: 16, xp: 2 }, { buy: [EM, 1], sell: [I.COOKED_PORK, 5], max: 16, xp: 1 }],
      [{ buy: [I.COAL, 15], sell: [EM, 1], max: 16, xp: 10 }, { buy: [EM, 1], sell: [I.COOKED_CHICKEN, 8], max: 16, xp: 5 }],
      [{ buy: [I.RAW_MUTTON, 7], sell: [EM, 1], max: 16, xp: 20 }, { buy: [I.RAW_BEEF, 10], sell: [EM, 1], max: 16, xp: 20 }],
      [{ buy: [EM, 1], sell: [I.COOKED_MUTTON, 5], max: 12, xp: 15 }],
      [{ buy: [EM, 1], sell: [I.STEAK, 4], max: 12, xp: 30 }],
    ],
  ];
}
let TRADES = null;

const Trading = {
  table() { return TRADES || (TRADES = tradeTable()); },

  ensure(m) {
    if (!m.trade) { m.trade = { xp: 0, lvl: 1, offers: [], restock: 300 }; this.addLevel(m, 1); }
    return m.trade;
  },

  addLevel(m, lvl) {
    const job = this.table()[m.color] || this.table()[0];
    for (const spec of job[lvl - 1] || []) m.trade.offers.push(this.make(spec));
  },

  make(spec) {
    const o = { uses: 0, max: spec.max, xp: spec.xp, buy2: null };
    if (spec.book) {
      // a random enchantment; treasure ones (mending) cost twice as much
      const b = randomBook();
      let price = 2 + 3 * b.level + rnd(0, 5 + b.level * 10);
      if (b.treasure) price *= 2;
      o.buy = [EM, Math.min(64, price)]; o.buy2 = [I.BOOK, 1];
      o.sell = { id: I.ENCHANTED_BOOK, count: 1, ench: { [b.key]: b.level } };
    } else if (spec.ench) {
      const [id, lo, hi] = spec.ench, lvl = rnd(lo, hi);
      const s = enchantedStack(id, lvl, false);
      o.buy = [EM, Math.min(64, spec.price + Math.floor(lvl / 2))];
      o.sell = s;
    } else {
      o.buy = spec.buy.slice(); o.buy2 = spec.buy2 ? spec.buy2.slice() : null;
      o.sell = { id: spec.sell[0], count: spec.sell[1] };
      const d = toolDur(o.sell.id);
      if (d !== undefined) o.sell.dur = d;
    }
    return o;
  },

  // the villager learns from a trade; returns true when it reaches a new level (and new offers)
  addXP(m, xp) {
    const t = m.trade;
    t.xp += xp;
    let up = false;
    while (t.lvl < 5 && t.xp >= TRADE_XP[t.lvl]) { t.lvl++; this.addLevel(m, t.lvl); up = true; }
    return up;
  },

  // share of the way to the next level
  progress(t) {
    if (t.lvl >= 5) return 1;
    const a = TRADE_XP[t.lvl - 1], b = TRADE_XP[t.lvl];
    return clamp((t.xp - a) / (b - a), 0, 1);
  },

  // villagers restock about twice a day
  tick(m, dt) {
    const t = m.trade;
    if (!t) return;
    t.restock = (t.restock || 300) - dt;
    if (t.restock <= 0) { t.restock = 300; for (const o of t.offers) o.uses = 0; }
  },
};

// ======================================================================
// Chest loot: dungeons and the village blacksmith, rolled the first time the chest is opened (or broken)
// pool: rolls [min, max] and entries [id or 'book', min count, max count, weight]
const LOOT_TABLES = {
  dungeon: () => [
    { rolls: [1, 3], items: [[I.GOLDEN_APPLE, 1, 1, 15], ['book', 1, 1, 10], [EM, 1, 3, 8], [I.DIAMOND, 1, 2, 3], [I.BUCKET, 1, 1, 10]] },
    { rolls: [1, 4], items: [[I.IRON_INGOT, 1, 4, 10], [I.GOLD_INGOT, 1, 4, 5], [I.BREAD, 1, 1, 20], [I.WHEAT, 1, 4, 20], [I.COAL, 1, 4, 15], [I.SEEDS, 2, 4, 10], [I.LAPIS, 1, 4, 5]] },
    { rolls: [3, 3], items: [[I.BONE, 1, 8, 10], [I.GUNPOWDER, 1, 8, 10], [I.ROTTEN_FLESH, 1, 8, 10], [I.STRING, 1, 8, 10]] },
  ],
  fortress: () => [
    { rolls: [2, 4], items: [[I.DIAMOND, 1, 3, 5], [I.IRON_INGOT, 1, 5, 5], [I.GOLD_INGOT, 1, 3, 15], [I.ARMOR + 2 * 4 + 1, 1, 1, 5], [I.FLINT_AND_STEEL, 1, 1, 5],
      [I.NETHER_WART, 3, 7, 5], [B.OBSIDIAN, 2, 4, 2], [I.GOLD_NUGGET, 3, 9, 8], [I.BLAZE_ROD, 1, 2, 4], ['book', 1, 1, 3]] },
  ],
  // a stronghold's store room and corridors, and its libraries
  stronghold: () => [
    { rolls: [2, 4], items: [[I.ENDER_PEARL, 1, 1, 10], [I.DIAMOND, 1, 3, 3], [I.IRON_INGOT, 1, 5, 10], [I.GOLD_INGOT, 1, 3, 5], [I.BREAD, 1, 3, 15], [I.APPLE, 1, 3, 15],
      [I.IRON_PICKAXE, 1, 1, 5], [I.IRON_SWORD, 1, 1, 5], [I.ARMOR + 3 * 4 + 1, 1, 1, 5], [I.ARMOR + 3 * 4, 1, 1, 5], [I.ARMOR + 3 * 4 + 2, 1, 1, 5],
      [I.ARMOR + 3 * 4 + 3, 1, 1, 5], [I.GOLDEN_APPLE, 1, 1, 1], ['book', 1, 1, 1]] },
  ],
  library: () => [
    { rolls: [2, 10], items: [[I.BOOK, 1, 3, 20], [I.PAPER, 2, 7, 20], ['book', 1, 1, 10]] },
  ],
  // abandoned mines: rails, torches, food and the miners' leftovers
  mineshaft: () => [
    { rolls: [1, 1], items: [[I.GOLDEN_APPLE, 1, 1, 20], ['book', 1, 1, 10], [I.IRON_PICKAXE, 1, 1, 5], [null, 0, 0, 25]] },
    { rolls: [2, 4], items: [[I.IRON_INGOT, 1, 5, 10], [I.GOLD_INGOT, 1, 3, 5], [I.LAPIS, 4, 9, 5], [I.DIAMOND, 1, 2, 3], [I.COAL, 3, 8, 10],
      [I.BREAD, 1, 3, 15], [I.SEEDS, 2, 4, 10], [I.BAKED_POTATO, 1, 3, 10]] },
    { rolls: [3, 3], items: [[B.RAIL, 4, 8, 20], [B.POWERED_RAIL, 1, 4, 5], [B.TORCH, 1, 16, 15], [I.STICK, 2, 6, 10], [B.PLANKS, 2, 8, 10]] },
  ],
  // the desert temple's treasure room
  desert_temple: () => [
    { rolls: [2, 4], items: [[I.DIAMOND, 1, 3, 5], [I.IRON_INGOT, 1, 5, 15], [I.GOLD_INGOT, 2, 7, 15], [EM, 1, 3, 15], [I.BONE, 4, 6, 25],
      [I.SPIDER_EYE, 1, 3, 25], [I.ROTTEN_FLESH, 3, 7, 16], ['book', 1, 1, 20], [I.GOLDEN_APPLE, 1, 1, 20], [I.ARMOR + 2 * 4 + 1, 1, 1, 10]] },
    { rolls: [4, 4], items: [[I.BONE, 1, 8, 10], [I.GUNPOWDER, 1, 8, 10], [I.ROTTEN_FLESH, 1, 8, 10], [I.STRING, 1, 8, 10], [B.SAND, 1, 8, 10]] },
  ],
  village: () => [
    { rolls: [3, 8], items: [[I.DIAMOND, 1, 3, 3], [I.IRON_INGOT, 1, 5, 10], [I.GOLD_INGOT, 1, 3, 5], [I.BREAD, 1, 3, 15], [I.APPLE, 1, 3, 15],
      [I.IRON_PICKAXE, 1, 1, 5], [I.IRON_SWORD, 1, 1, 5], [I.ARMOR + 3 * 4 + 1, 1, 1, 5], [I.ARMOR + 3 * 4, 1, 1, 5], [I.ARMOR + 3 * 4 + 2, 1, 1, 5],
      [I.ARMOR + 3 * 4 + 3, 1, 1, 5], [B.OBSIDIAN, 3, 7, 5], [EM, 1, 3, 5]] },
  ],
};

function chestLoot(kind, rng) {
  const slots = new Array(27).fill(null), ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
  for (const pool of (LOOT_TABLES[kind] || LOOT_TABLES.dungeon)()) {
    const n = ri(pool.rolls[0], pool.rolls[1]);
    let tot = 0;
    for (const e of pool.items) tot += e[3];
    for (let k = 0; k < n; k++) {
      let r = rng() * tot, e = pool.items[0];
      for (const it of pool.items) { r -= it[3]; if (r <= 0) { e = it; break; } }
      if (e[0] === null) continue;   // (an empty roll)
      const s = e[0] === 'book' ? enchantedStack(I.BOOK, 30, true, rng) : { id: e[0], count: ri(e[1], e[2]) };
      if (e[0] !== 'book' && toolDur(s.id) !== undefined) s.dur = toolDur(s.id);
      const free = [];
      slots.forEach((v, i) => { if (!v) free.push(i); });
      if (!free.length) break;
      slots[free[Math.floor(rng() * free.length)]] = s;
    }
  }
  return slots;
}
