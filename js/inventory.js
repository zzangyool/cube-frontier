'use strict';
// ===== Inventory model + crafting recipes =====

function maxStack(id) { return ITEMS[id] ? ITEMS[id].stack : 64; }
// full durability of a tool, an armour piece or a shield (undefined: the item doesn't wear out)
function toolDur(id) {
  const d = ITEMS[id];
  return d ? (d.tool || d.armor || d.shield || {}).dur : undefined;
}

class Inventory {
  constructor() {
    this.slots = new Array(36).fill(null); // 0..8 hotbar, 9..35 main
    this.armor = [null, null, null, null]; // helmet, chestplate, leggings, boots
    this.offhand = null;                   // the shield on the left arm (the slot takes nothing else)
    this.selected = 0;
    this.onChange = null;
    this.lasting = false;                  // Bed Wars: nothing wears out
  }

  armorPoints() { let n = 0; for (const s of this.armor) if (s) n += ITEMS[s.id].armor.def; return n; }
  armorToughness() { let n = 0; for (const s of this.armor) if (s) n += ITEMS[s.id].armor.tough; return n; }
  armorIds() { return this.armor.map(s => (s ? s.id : 0)); }

  // a hit wears every worn piece; returns the names of pieces that broke
  damageArmor(dmg) {
    if (this.lasting) return [];
    const wear = Math.max(1, Math.floor(dmg / 4)), broke = [];
    for (let i = 0; i < 4; i++) {
      const s = this.armor[i];
      if (!s) continue;
      if (s.dur === undefined) s.dur = toolDur(s.id);
      // unbreaking: armour often shrugs the wear off
      const ub = enchLevel(s, 'unbreaking');
      if (ub && Math.random() > 0.6 + 0.4 / (ub + 1)) continue;
      s.dur -= wear;
      if (s.dur <= 0) { broke.push(ITEMS[s.id].name); this.armor[i] = null; }
    }
    if (this.armor.some(Boolean) || broke.length) this.changed();
    return broke;
  }

  // what a hit takes off a shield, in either hand; true: it broke
  damageShield(s, wear) {
    if (s.dur === undefined) s.dur = toolDur(s.id);
    const ub = enchLevel(s, 'unbreaking');
    for (let i = 0; i < wear; i++) if (!ub || Math.random() < 1 / (ub + 1)) s.dur--;
    if (s.dur <= 0) {
      if (this.offhand === s) this.offhand = null;
      else { const i = this.slots.indexOf(s); if (i >= 0) this.slots[i] = null; }
    }
    this.changed();
    return s.dur <= 0;
  }

  // the shield the right mouse button would raise: the one in the main hand, or else the one on the left arm
  get shield() { return isShield(this.held) ? this.held : this.offhand; }

  changed() { if (this.onChange) this.onChange(); }

  get held() { return this.slots[this.selected]; }

  // ammo: the bullets in a pistol's magazine
  makeStack(id, count, dur, ench, ammo) {
    const s = { id, count };
    const d = dur !== undefined ? dur : toolDur(id);
    if (d !== undefined) s.dur = d;
    if (ench && Object.keys(ench).length) s.ench = Object.assign({}, ench);
    if (ammo) s.ammo = ammo;
    return s;
  }

  // returns leftover count; ench: enchantments of the item (never merged with a plain stack)
  add(id, count, dur, ench, ammo) {
    const ms = maxStack(id);
    let left = count;
    if (ms > 1 && !ench) {
      for (let i = 0; i < 36 && left > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === id && s.count < ms && !s.ench) {
          const n = Math.min(ms - s.count, left);
          s.count += n; left -= n;
        }
      }
    }
    for (let i = 0; i < 36 && left > 0; i++) {
      if (!this.slots[i]) {
        const n = Math.min(ms, left);
        this.slots[i] = this.makeStack(id, n, dur, ench, ammo);
        left -= n;
      }
    }
    if (left !== count) this.changed();
    return left;
  }

  // add a whole stack (keeping its durability, enchantments and ammo); returns leftover count
  addStack(s) { return this.add(s.id, s.count, s.dur, s.ench, s.ammo); }

  count(id) {
    let n = 0;
    for (const s of this.slots) if (s && s.id === id) n += s.count;
    return n;
  }

  remove(id, count) {
    let left = count;
    for (let i = 35; i >= 0 && left > 0; i--) {
      const s = this.slots[i];
      if (s && s.id === id) {
        const n = Math.min(s.count, left);
        s.count -= n; left -= n;
        if (s.count <= 0) this.slots[i] = null;
      }
    }
    this.changed();
    return count - left;
  }

  consumeHeld(n = 1) {
    const s = this.held;
    if (!s) return;
    s.count -= n;
    if (s.count <= 0) this.slots[this.selected] = null;
    this.changed();
  }

  damageHeld() {
    const s = this.held;
    if (!s || s.dur === undefined || this.lasting) return false;
    // unbreaking: a 1 in (level + 1) chance to wear at all
    const ub = enchLevel(s, 'unbreaking');
    if (ub && Math.random() >= 1 / (ub + 1)) return false;
    s.dur--;
    if (s.dur <= 0) { this.slots[this.selected] = null; this.changed(); return true; }
    this.changed();
    return false;
  }

  clear() { this.slots.fill(null); this.armor.fill(null); this.offhand = null; this.changed(); }

  toJSON() { return { slots: this.slots, selected: this.selected, armor: this.armor, offhand: this.offhand || undefined }; }
  fromJSON(o) {
    this.slots = new Array(36).fill(null);
    this.armor = [null, null, null, null];
    if (o && o.slots) o.slots.forEach((s, i) => { if (s && ITEMS[s.id] && i < 36) this.slots[i] = s; });
    if (o && o.armor) o.armor.forEach((s, i) => { if (s && ITEMS[s.id] && ITEMS[s.id].armor && ITEMS[s.id].armor.slot === i) this.armor[i] = s; });
    this.offhand = o && isShield(o.offhand) ? o.offhand : null;
    this.selected = (o && o.selected) || 0;
  }
}

// ===== Crafting recipes (grid based, like the original) =====
// shaped: pattern rows ('.' = empty) + key char -> item id or [ids]; mirrored shapes also match
// shapeless: list of ingredients in any position
const CRAFT = [];
// any kind of planks will do (oak, crimson, warped)
let PLANKS_ANY = null;
function shaped(id, n, pattern, key) { CRAFT.push({ out: [id, n], pattern, key, w: pattern[0].length, h: pattern.length }); }
function shapeless(id, n, ings) { CRAFT.push({ out: [id, n], ings, w: Math.min(3, ings.length), h: Math.ceil(ings.length / 3) }); }

function initRecipes() {
  CRAFT.length = 0;
  PLANKS_ANY = [B.PLANKS, B.CRIMSON_PLANKS, B.WARPED_PLANKS];
  shapeless(B.PLANKS, 4, [B.LOG]);
  shaped(I.STICK, 4, ['#', '#'], { '#': PLANKS_ANY });
  shaped(B.CRAFTING_TABLE, 1, ['##', '##'], { '#': PLANKS_ANY });
  shaped(B.TORCH, 4, ['C', '#'], { C: I.COAL, '#': I.STICK });
  shaped(B.FURNACE, 1, ['###', '#.#', '###'], { '#': B.COBBLE });
  const mats = [PLANKS_ANY, B.COBBLE, I.IRON_INGOT, I.DIAMOND];
  mats.forEach((m, k) => {
    shaped(I.WOOD_PICKAXE + k, 1, ['MMM', '.S.', '.S.'], { M: m, S: I.STICK });
    shaped(I.WOOD_AXE + k, 1, ['MM', 'MS', '.S'], { M: m, S: I.STICK });
    shaped(I.WOOD_SHOVEL + k, 1, ['M', 'S', 'S'], { M: m, S: I.STICK });
    shaped(I.WOOD_SWORD + k, 1, ['M', 'M', 'S'], { M: m, S: I.STICK });
  });
  shaped(I.BOW, 1, ['.#X', '#.X', '.#X'], { '#': I.STICK, X: I.STRING });
  shaped(I.ARROW, 4, ['F', '#', 'X'], { F: I.FLINT, '#': I.STICK, X: I.FEATHER });
  shaped(I.SHEARS, 1, ['.#', '#.'], { '#': I.IRON_INGOT });
  shapeless(I.FLINT_AND_STEEL, 1, [I.IRON_INGOT, I.FLINT]);
  shaped(B.TNT, 1, ['GSG', 'SGS', 'GSG'], { G: I.GUNPOWDER, S: B.SAND });
  shaped(B.MEGA_TNT, 1, ['GGG', 'GTG', 'GGG'], { G: I.GUNPOWDER, T: B.TNT });
  shaped(B.SANDSTONE, 1, ['##', '##'], { '#': B.SAND });
  shaped(B.STONE_BRICKS, 4, ['##', '##'], { '#': B.STONE });
  shaped(B.WOOL_WHITE, 1, ['##', '##'], { '#': I.STRING });
  shapeless(I.BONE_MEAL, 3, [I.BONE]);
  shaped(I.BOWL, 4, ['#.#', '.#.'], { '#': PLANKS_ANY });
  shapeless(I.MUSHROOM_STEW, 1, [B.MUSHROOM_RED, B.MUSHROOM_BROWN, I.BOWL]);
  shaped(I.GOLDEN_APPLE, 1, ['###', '#A#', '###'], { '#': I.GOLD_INGOT, A: I.APPLE });
  for (const [blk, item] of [[B.IRON_BLOCK, I.IRON_INGOT], [B.GOLD_BLOCK, I.GOLD_INGOT], [B.DIAMOND_BLOCK, I.DIAMOND], [B.EMERALD_BLOCK, I.EMERALD], [B.LAPIS_BLOCK, I.LAPIS]]) {
    shaped(blk, 1, ['###', '###', '###'], { '#': item });
    shapeless(item, 9, [blk]);
  }
  // armour (chainmail can't be crafted, like the original)
  ARMOR_MATS.forEach((m, mi) => {
    if (!m.item) return;
    const k = { M: m.item }, base = I.ARMOR + mi * 4;
    shaped(base, 1, ['MMM', 'M.M'], k);
    shaped(base + 1, 1, ['M.M', 'MMM', 'MMM'], k);
    shaped(base + 2, 1, ['MMM', 'M.M', 'M.M'], k);
    shaped(base + 3, 1, ['M.M', 'M.M'], k);
  });
  // farming and building
  mats.forEach((m, k) => shaped(I.WOOD_HOE + k, 1, ['MM', '.S', '.S'], { M: m, S: I.STICK }));
  shaped(I.BREAD, 1, ['WWW'], { W: I.WHEAT });
  shaped(I.OAK_DOOR, 3, ['##', '##', '##'], { '#': PLANKS_ANY });
  shaped(B.FENCE, 3, ['#S#', '#S#'], { '#': PLANKS_ANY, S: I.STICK });
  shaped(B.OAK_STAIRS, 4, ['#..', '##.', '###'], { '#': PLANKS_ANY });
  shaped(B.COBBLE_STAIRS, 4, ['#..', '##.', '###'], { '#': B.COBBLE });
  shaped(B.STONE_SLAB, 6, ['###'], { '#': B.STONE });
  // storage, sleeping, enchanting, buckets and fishing
  shaped(B.CHEST, 1, ['###', '#.#', '###'], { '#': PLANKS_ANY });
  shaped(I.BED, 1, ['WWW', 'PPP'], { W: WOOL_COLORS.map(w => w.id), P: PLANKS_ANY });
  shaped(I.PAPER, 3, ['SSS'], { S: B.SUGAR_CANE });
  shapeless(I.BOOK, 1, [I.PAPER, I.PAPER, I.PAPER, I.LEATHER]);
  shaped(B.BOOKSHELF, 1, ['###', 'BBB', '###'], { '#': PLANKS_ANY, B: I.BOOK });
  shaped(B.ENCHANT_TABLE, 1, ['.B.', 'DOD', 'OOO'], { B: I.BOOK, D: I.DIAMOND, O: B.OBSIDIAN });
  shaped(I.BUCKET, 1, ['I.I', '.I.'], { I: I.IRON_INGOT });
  shaped(I.FISHING_ROD, 1, ['..#', '.#S', '#.S'], { '#': I.STICK, S: I.STRING });
  // the Nether
  shapeless(B.CRIMSON_PLANKS, 4, [B.CRIMSON_STEM]);
  shapeless(B.WARPED_PLANKS, 4, [B.WARPED_STEM]);
  shaped(B.NETHER_BRICKS, 1, ['##', '##'], { '#': I.NETHER_BRICK });
  shaped(B.NETHER_FENCE, 6, ['#N#', '#N#'], { '#': B.NETHER_BRICKS, N: I.NETHER_BRICK });
  shaped(B.NETHER_STAIRS, 4, ['#..', '##.', '###'], { '#': B.NETHER_BRICKS });
  shaped(B.QUARTZ_BLOCK, 1, ['##', '##'], { '#': I.QUARTZ });
  shaped(B.GLOWSTONE, 1, ['##', '##'], { '#': I.GLOWSTONE_DUST });
  shaped(B.MAGMA, 1, ['##', '##'], { '#': I.MAGMA_CREAM });
  shaped(B.WART_BLOCK, 1, ['###', '###', '###'], { '#': I.NETHER_WART });
  shapeless(I.BLAZE_POWDER, 2, [I.BLAZE_ROD]);
  shapeless(I.FIRE_CHARGE, 3, [I.BLAZE_POWDER, I.COAL, I.GUNPOWDER]);
  shaped(I.GOLD_INGOT, 1, ['###', '###', '###'], { '#': I.GOLD_NUGGET });
  shapeless(I.GOLD_NUGGET, 9, [I.GOLD_INGOT]);
  // the End and strongholds
  shapeless(I.ENDER_EYE, 1, [I.ENDER_PEARL, I.BLAZE_POWDER]);
  shaped(I.END_CRYSTAL, 1, ['GGG', 'GEG', 'GTG'], { G: B.GLASS, E: I.ENDER_EYE, T: I.GHAST_TEAR });
  shaped(B.IRON_BARS, 16, ['III', 'III'], { I: I.IRON_INGOT });
  shaped(B.STONE_BRICK_STAIRS, 4, ['#..', '##.', '###'], { '#': [B.STONE_BRICKS, B.MOSSY_STONE_BRICKS, B.CRACKED_STONE_BRICKS] });
  shapeless(B.MOSSY_STONE_BRICKS, 1, [B.STONE_BRICKS, B.MOSSY_COBBLE]);
  // deserts and mines
  shaped(B.CUT_SANDSTONE, 4, ['##', '##'], { '#': B.SANDSTONE });
  shaped(B.CHISELED_SANDSTONE, 1, ['#', '#'], { '#': [B.SANDSTONE, B.CUT_SANDSTONE] });
  shaped(B.SANDSTONE_STAIRS, 4, ['#..', '##.', '###'], { '#': [B.SANDSTONE, B.CUT_SANDSTONE, B.CHISELED_SANDSTONE] });
  shaped(B.RAIL, 16, ['I.I', 'ISI', 'I.I'], { I: I.IRON_INGOT, S: I.STICK });
  // (the original's powered rail also needs redstone, which this world doesn't have)
  shaped(B.POWERED_RAIL, 6, ['G.G', 'GSG', 'G.G'], { G: I.GOLD_INGOT, S: I.STICK });
  shaped(I.MINECART, 1, ['I.I', 'III'], { I: I.IRON_INGOT });
  shaped(I.BOAT, 1, ['P.P', 'PPP'], { P: B.PLANKS });
  // the pistol and its bullets
  shaped(I.PISTOL, 1, ['III', '.FD'], { I: I.IRON_INGOT, F: I.FLINT, D: I.DIAMOND });
  shapeless(I.BULLET, 4, [I.IRON_INGOT, I.GUNPOWDER]);
  shaped(I.SHIELD, 1, ['PIP', 'PPP', '.P.'], { P: PLANKS_ANY, I: I.IRON_INGOT });
}

const keyIds = v => (Array.isArray(v) ? v : [v]);

// grid: array of size*size stacks (or null). Returns the matching recipe or null.
function matchCraft(grid, size) {
  let x0 = size, y0 = size, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (grid[y * size + x]) {
    n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (!n) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  for (const r of CRAFT) {
    if (r.ings) {
      if (r.ings.length !== n) continue;
      const left = r.ings.map(keyIds);
      let ok = true;
      for (const s of grid) {
        if (!s) continue;
        const k = left.findIndex(ids => ids.includes(s.id));
        if (k < 0) { ok = false; break; }
        left.splice(k, 1);
      }
      if (ok) return r;
      continue;
    }
    if (r.w !== w || r.h !== h) continue;
    for (const mirror of [false, true]) {
      let ok = true;
      for (let y = 0; y < h && ok; y++) for (let x = 0; x < w; x++) {
        const ch = r.pattern[y][mirror ? w - 1 - x : x];
        const cell = grid[(y0 + y) * size + x0 + x];
        if (ch === '.') { if (cell) { ok = false; break; } }
        else if (!cell || !keyIds(r.key[ch]).includes(cell.id)) { ok = false; break; }
      }
      if (ok) return r;
    }
  }
  return null;
}

// ingredient list of a recipe laid out for a grid of the given size: [{cell, ids}]
function recipeLayout(r, size) {
  const out = [];
  if (r.ings) r.ings.forEach((v, i) => out.push({ cell: Math.floor(i / size) * size + (i % size), ids: keyIds(v) }));
  else for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const ch = r.pattern[y][x];
    if (ch !== '.') out.push({ cell: y * size + x, ids: keyIds(r.key[ch]) });
  }
  return out;
}

function recipeFits(r, size) { return r.ings ? r.ings.length <= size * size : (r.w <= size && r.h <= size); }

// how many times the recipe can be laid out from the given item counts (id -> count); picks ids per cell
function recipeTimes(r, counts, size, limit) {
  const lay = recipeLayout(r, size);
  let best = 0, bestPick = null;
  for (let k = 1; k <= limit; k++) {
    const c = Object.assign({}, counts), pick = [];
    let ok = true;
    for (const l of lay) {
      const id = l.ids.find(i => (c[i] || 0) >= k && k <= maxStack(i));
      if (id === undefined) { ok = false; break; }
      c[id] -= k; pick.push(id);
    }
    if (!ok) break;
    best = k; bestPick = pick;
  }
  return { times: best, pick: bestPick, layout: lay };
}

// ===== Smelting =====
const SMELT = [];
const FUEL = {};          // id -> burn time in seconds (one item smelts in 10 s)
const FUEL_LEAVES = {};   // fuel that leaves something behind (a lava bucket leaves the bucket)
const SMELT_XP = {};      // experience for each item smelted, collected when the output is taken
const SMELT_TIME = 10;
function initSmelting() {
  SMELT.length = 0;
  for (const [a, b, xp] of [[B.SAND, B.GLASS, 0.1], [B.COBBLE, B.STONE, 0.1], [B.IRON_ORE, I.IRON_INGOT, 0.7], [B.GOLD_ORE, I.GOLD_INGOT, 1],
    [B.CLAY, B.BRICKS, 0.3], [B.LOG, I.COAL, 0.15], [I.RAW_PORK, I.COOKED_PORK, 0.35], [I.RAW_BEEF, I.STEAK, 0.35], [I.RAW_MUTTON, I.COOKED_MUTTON, 0.35],
    [I.POTATO, I.BAKED_POTATO, 0.35], [I.RAW_CHICKEN, I.COOKED_CHICKEN, 0.35], [I.RAW_COD, I.COOKED_COD, 0.35], [I.RAW_SALMON, I.COOKED_SALMON, 0.35],
    [B.NETHERRACK, I.NETHER_BRICK, 0.1], [B.QUARTZ_ORE, I.QUARTZ, 0.2], [B.NETHER_GOLD_ORE, I.GOLD_INGOT, 1], [B.STONE_BRICKS, B.CRACKED_STONE_BRICKS, 0.1]]) {
    SMELT.push({ in: a, out: b });
    SMELT_XP[b] = xp;
  }
  Object.assign(FUEL, {
    [I.COAL]: 80, [B.LOG]: 15, [B.PLANKS]: 15, [B.CRAFTING_TABLE]: 15, [I.STICK]: 5, [I.BOW]: 15, [I.BOWL]: 5,
    [I.WOOD_PICKAXE]: 10, [I.WOOD_AXE]: 10, [I.WOOD_SHOVEL]: 10, [I.WOOD_SWORD]: 10, [I.WOOD_HOE]: 10,
    [B.FENCE]: 15, [B.OAK_STAIRS]: 15, [B.BOOKSHELF]: 15, [I.OAK_DOOR]: 10, [B.CHEST]: 15, [I.FISHING_ROD]: 15,
    [I.LAVA_BUCKET]: 1000, [I.BLAZE_ROD]: 120,
  });
  FUEL_LEAVES[I.LAVA_BUCKET] = I.BUCKET;
  for (const w of WOOL_COLORS) FUEL[w.id] = 5;
}
function smeltResult(id) { const r = SMELT.find(r => r.in === id); return r ? r.out : null; }

// furnace block entity: input / fuel / output slots, burn time, cook progress, experience earned
function newFurnace() { return { input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0, xp: 0 }; }
function tickFurnace(f, dt) {
  const res = f.input ? smeltResult(f.input.id) : null;
  const can = res !== null && (!f.output || (f.output.id === res && f.output.count < maxStack(res)));
  if (f.burn <= 0 && can && f.fuel && FUEL[f.fuel.id]) {
    f.burn = f.burnMax = FUEL[f.fuel.id];
    const left = FUEL_LEAVES[f.fuel.id];
    f.fuel.count--;
    if (f.fuel.count <= 0) f.fuel = left ? { id: left, count: 1 } : null;
  }
  if (f.burn > 0) {
    f.burn = Math.max(0, f.burn - dt);
    if (can) {
      f.cook += dt;
      if (f.cook >= SMELT_TIME) {
        f.cook = 0;
        if (f.output) f.output.count++; else f.output = { id: res, count: 1 };
        f.xp = (f.xp || 0) + (SMELT_XP[res] || 0);
        f.input.count--;
        if (f.input.count <= 0) f.input = null;
        return true;
      }
    } else f.cook = 0;
  } else f.cook = Math.max(0, f.cook - dt * 2);
  return false;
}
