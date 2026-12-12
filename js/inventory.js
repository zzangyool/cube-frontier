'use strict';
// ===== Inventory model + crafting recipes =====

function maxStack(id) { return ITEMS[id] ? ITEMS[id].stack : 64; }
// full durability of a tool or armour piece (undefined: the item doesn't wear out)
function toolDur(id) {
  const d = ITEMS[id];
  return d && d.tool ? d.tool.dur : d && d.armor ? d.armor.dur : undefined;
}

class Inventory {
  constructor() {
    this.slots = new Array(36).fill(null); // 0..8 hotbar, 9..35 main
    this.armor = [null, null, null, null]; // helmet, chestplate, leggings, boots
    this.selected = 0;
    this.onChange = null;
  }

  armorPoints() { let n = 0; for (const s of this.armor) if (s) n += ITEMS[s.id].armor.def; return n; }
  armorToughness() { let n = 0; for (const s of this.armor) if (s) n += ITEMS[s.id].armor.tough; return n; }
  armorIds() { return this.armor.map(s => (s ? s.id : 0)); }

  // a hit wears every worn piece; returns the names of pieces that broke
  damageArmor(dmg) {
    const wear = Math.max(1, Math.floor(dmg / 4)), broke = [];
    for (let i = 0; i < 4; i++) {
      const s = this.armor[i];
      if (!s) continue;
      if (s.dur === undefined) s.dur = toolDur(s.id);
      s.dur -= wear;
      if (s.dur <= 0) { broke.push(ITEMS[s.id].name); this.armor[i] = null; }
    }
    if (this.armor.some(Boolean) || broke.length) this.changed();
    return broke;
  }

  changed() { if (this.onChange) this.onChange(); }

  get held() { return this.slots[this.selected]; }

  makeStack(id, count, dur) {
    const s = { id, count };
    const d = dur !== undefined ? dur : toolDur(id);
    if (d !== undefined) s.dur = d;
    return s;
  }

  // returns leftover count
  add(id, count, dur) {
    const ms = maxStack(id);
    let left = count;
    if (ms > 1) {
      for (let i = 0; i < 36 && left > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === id && s.count < ms) {
          const n = Math.min(ms - s.count, left);
          s.count += n; left -= n;
        }
      }
    }
    for (let i = 0; i < 36 && left > 0; i++) {
      if (!this.slots[i]) {
        const n = Math.min(ms, left);
        this.slots[i] = this.makeStack(id, n, dur);
        left -= n;
      }
    }
    if (left !== count) this.changed();
    return left;
  }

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
    if (!s || s.dur === undefined) return false;
    s.dur--;
    if (s.dur <= 0) { this.slots[this.selected] = null; this.changed(); return true; }
    this.changed();
    return false;
  }

  clear() { this.slots.fill(null); this.armor.fill(null); this.changed(); }

  toJSON() { return { slots: this.slots, selected: this.selected, armor: this.armor }; }
  fromJSON(o) {
    this.slots = new Array(36).fill(null);
    this.armor = [null, null, null, null];
    if (o && o.slots) o.slots.forEach((s, i) => { if (s && ITEMS[s.id] && i < 36) this.slots[i] = s; });
    if (o && o.armor) o.armor.forEach((s, i) => { if (s && ITEMS[s.id] && ITEMS[s.id].armor && ITEMS[s.id].armor.slot === i) this.armor[i] = s; });
    this.selected = (o && o.selected) || 0;
  }
}

// ===== Crafting recipes (grid based, like the original) =====
// shaped: pattern rows ('.' = empty) + key char -> item id or [ids]; mirrored shapes also match
// shapeless: list of ingredients in any position
const CRAFT = [];
function shaped(id, n, pattern, key) { CRAFT.push({ out: [id, n], pattern, key, w: pattern[0].length, h: pattern.length }); }
function shapeless(id, n, ings) { CRAFT.push({ out: [id, n], ings, w: Math.min(3, ings.length), h: Math.ceil(ings.length / 3) }); }

function initRecipes() {
  CRAFT.length = 0;
  shapeless(B.PLANKS, 4, [B.LOG]);
  shaped(I.STICK, 4, ['#', '#'], { '#': B.PLANKS });
  shaped(B.CRAFTING_TABLE, 1, ['##', '##'], { '#': B.PLANKS });
  shaped(B.TORCH, 4, ['C', '#'], { C: I.COAL, '#': I.STICK });
  shaped(B.FURNACE, 1, ['###', '#.#', '###'], { '#': B.COBBLE });
  const mats = [B.PLANKS, B.COBBLE, I.IRON_INGOT, I.DIAMOND];
  mats.forEach((m, k) => {
    shaped(I.WOOD_PICKAXE + k, 1, ['MMM', '.S.', '.S.'], { M: m, S: I.STICK });
    shaped(I.WOOD_AXE + k, 1, ['MM', 'MS', '.S'], { M: m, S: I.STICK });
    shaped(I.WOOD_SHOVEL + k, 1, ['M', 'S', 'S'], { M: m, S: I.STICK });
    shaped(I.WOOD_SWORD + k, 1, ['M', 'M', 'S'], { M: m, S: I.STICK });
  });
  shaped(I.BOW, 1, ['.#X', '#.X', '.#X'], { '#': I.STICK, X: I.STRING });
  shaped(I.ARROW, 4, ['F', '#', 'X'], { F: I.FLINT, '#': I.STICK, X: I.STRING });
  shaped(I.SHEARS, 1, ['.#', '#.'], { '#': I.IRON_INGOT });
  shapeless(I.FLINT_AND_STEEL, 1, [I.IRON_INGOT, I.FLINT]);
  shapeless(I.GUNPOWDER, 2, [I.COAL, I.FLINT, I.BONE_MEAL]);
  shaped(B.TNT, 1, ['GSG', 'SGS', 'GSG'], { G: I.GUNPOWDER, S: B.SAND });
  shaped(B.SANDSTONE, 1, ['##', '##'], { '#': B.SAND });
  shaped(B.STONE_BRICKS, 4, ['##', '##'], { '#': B.STONE });
  shaped(B.WOOL_WHITE, 1, ['##', '##'], { '#': I.STRING });
  shapeless(I.BONE_MEAL, 3, [I.BONE]);
  shaped(I.BOWL, 4, ['#.#', '.#.'], { '#': B.PLANKS });
  shapeless(I.MUSHROOM_STEW, 1, [B.MUSHROOM_RED, B.MUSHROOM_BROWN, I.BOWL]);
  shaped(I.GOLDEN_APPLE, 1, ['###', '#A#', '###'], { '#': I.GOLD_INGOT, A: I.APPLE });
  for (const [blk, item] of [[B.IRON_BLOCK, I.IRON_INGOT], [B.GOLD_BLOCK, I.GOLD_INGOT], [B.DIAMOND_BLOCK, I.DIAMOND]]) {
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
  shaped(I.OAK_DOOR, 3, ['##', '##', '##'], { '#': B.PLANKS });
  shaped(B.FENCE, 3, ['#S#', '#S#'], { '#': B.PLANKS, S: I.STICK });
  shaped(B.OAK_STAIRS, 4, ['#..', '##.', '###'], { '#': B.PLANKS });
  shaped(B.COBBLE_STAIRS, 4, ['#..', '##.', '###'], { '#': B.COBBLE });
  shaped(B.STONE_SLAB, 6, ['###'], { '#': B.STONE });
  shaped(B.BOOKSHELF, 1, ['###', 'LLL', '###'], { '#': B.PLANKS, L: I.LEATHER });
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
const FUEL = {};   // id -> burn time in seconds (one item smelts in 10 s)
const SMELT_TIME = 10;
function initSmelting() {
  SMELT.length = 0;
  for (const [a, b] of [[B.SAND, B.GLASS], [B.COBBLE, B.STONE], [B.IRON_ORE, I.IRON_INGOT], [B.GOLD_ORE, I.GOLD_INGOT],
    [B.CLAY, B.BRICKS], [B.LOG, I.COAL], [I.RAW_PORK, I.COOKED_PORK], [I.RAW_BEEF, I.STEAK], [I.RAW_MUTTON, I.COOKED_MUTTON],
    [I.POTATO, I.BAKED_POTATO]]) SMELT.push({ in: a, out: b });
  Object.assign(FUEL, {
    [I.COAL]: 80, [B.LOG]: 15, [B.PLANKS]: 15, [B.CRAFTING_TABLE]: 15, [I.STICK]: 5, [I.BOW]: 15, [I.BOWL]: 5,
    [I.WOOD_PICKAXE]: 10, [I.WOOD_AXE]: 10, [I.WOOD_SHOVEL]: 10, [I.WOOD_SWORD]: 10, [I.WOOD_HOE]: 10,
    [B.FENCE]: 15, [B.OAK_STAIRS]: 15, [B.BOOKSHELF]: 15, [I.OAK_DOOR]: 10,
  });
  for (const w of WOOL_COLORS) FUEL[w.id] = 5;
}
function smeltResult(id) { const r = SMELT.find(r => r.in === id); return r ? r.out : null; }

// furnace block entity: input / fuel / output slots, burn time and cook progress
function newFurnace() { return { input: null, fuel: null, output: null, burn: 0, burnMax: 0, cook: 0 }; }
function tickFurnace(f, dt) {
  const res = f.input ? smeltResult(f.input.id) : null;
  const can = res !== null && (!f.output || (f.output.id === res && f.output.count < maxStack(res)));
  if (f.burn <= 0 && can && f.fuel && FUEL[f.fuel.id]) {
    f.burn = f.burnMax = FUEL[f.fuel.id];
    f.fuel.count--;
    if (f.fuel.count <= 0) f.fuel = null;
  }
  if (f.burn > 0) {
    f.burn = Math.max(0, f.burn - dt);
    if (can) {
      f.cook += dt;
      if (f.cook >= SMELT_TIME) {
        f.cook = 0;
        if (f.output) f.output.count++; else f.output = { id: res, count: 1 };
        f.input.count--;
        if (f.input.count <= 0) f.input = null;
        return true;
      }
    } else f.cook = 0;
  } else f.cook = Math.max(0, f.cook - dt * 2);
  return false;
}
