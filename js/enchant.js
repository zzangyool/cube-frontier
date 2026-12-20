'use strict';
// ===== Enchantments, the enchanting table and experience levels =====
// Enchantments live on a stack as { key: level }. Costs, weights and the table's offers follow the original
// (bookshelves around the table raise the levels on offer, up to 15 shelves). An enchanted book is put on an
// item in a crafting grid (the original uses an anvil for this).

const ENCH = {
  protection: { name: '보호', max: 4, w: 10, types: 'armor', min: l => 1 + (l - 1) * 11, span: 11, group: 'prot' },
  fire_protection: { name: '화염으로부터 보호', max: 4, w: 5, types: 'armor', min: l => 10 + (l - 1) * 8, span: 8, group: 'prot' },
  feather_falling: { name: '가벼운 착지', max: 4, w: 5, types: 'boots', min: l => 5 + (l - 1) * 6, span: 6 },
  blast_protection: { name: '폭발로부터 보호', max: 4, w: 2, types: 'armor', min: l => 5 + (l - 1) * 8, span: 8, group: 'prot' },
  projectile_protection: { name: '발사체로부터 보호', max: 4, w: 5, types: 'armor', min: l => 3 + (l - 1) * 6, span: 6, group: 'prot' },
  respiration: { name: '호흡', max: 3, w: 2, types: 'helmet', min: l => 10 * l, span: 30 },
  sharpness: { name: '날카로움', max: 5, w: 10, types: 'weapon', min: l => 1 + (l - 1) * 11, span: 20, group: 'dmg' },
  smite: { name: '강타', max: 5, w: 5, types: 'weapon', min: l => 5 + (l - 1) * 8, span: 20, group: 'dmg' },
  bane: { name: '살충', max: 5, w: 5, types: 'weapon', min: l => 5 + (l - 1) * 8, span: 20, group: 'dmg' },
  knockback: { name: '밀치기', max: 2, w: 5, types: 'sword', min: l => 5 + 20 * (l - 1), span: 50 },
  fire_aspect: { name: '발화', max: 2, w: 2, types: 'sword', min: l => 10 + 20 * (l - 1), span: 50 },
  looting: { name: '약탈', max: 3, w: 2, types: 'sword', min: l => 15 + (l - 1) * 9, span: 50 },
  efficiency: { name: '효율', max: 5, w: 10, types: 'digger', min: l => 1 + 10 * (l - 1), span: 50 },
  silk_touch: { name: '섬세한 손길', max: 1, w: 1, types: 'digger', min: () => 15, span: 50, group: 'drops' },
  fortune: { name: '행운', max: 3, w: 2, types: 'digger', min: l => 15 + (l - 1) * 9, span: 50, group: 'drops' },
  unbreaking: { name: '내구성', max: 3, w: 5, types: 'durable', min: l => 5 + (l - 1) * 8, span: 50 },
  power: { name: '힘', max: 5, w: 10, types: 'bow', min: l => 1 + (l - 1) * 10, span: 15 },
  punch: { name: '밀어내기', max: 2, w: 2, types: 'bow', min: l => 12 + (l - 1) * 20, span: 25 },
  flame: { name: '화염', max: 1, w: 2, types: 'bow', min: () => 20, span: 30 },
  infinity: { name: '무한', max: 1, w: 1, types: 'bow', min: () => 20, span: 30, group: 'inf' },
  advanced_communication: { name: '발전된 대화 수단', max: 3, w: 10, types: 'gun', min: l => 1 + (l - 1) * 10, span: 50 },   // the pistol: +2, +3, +4 damage
  luck_of_the_sea: { name: '바다의 행운', max: 3, w: 2, types: 'rod', min: l => 15 + (l - 1) * 9, span: 50 },
  lure: { name: '미끼', max: 3, w: 2, types: 'rod', min: l => 15 + (l - 1) * 9, span: 50 },
  mending: { name: '수선', max: 1, w: 2, types: 'durable', min: l => l * 25, span: 50, treasure: true, group: 'inf' },
};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

function enchLevel(s, key) { return s && s.ench && s.ench[key] ? s.ench[key] : 0; }
function enchText(key, lvl) { const d = ENCH[key]; return d ? d.name + (d.max > 1 ? ' ' + ROMAN[lvl] : '') : key; }
function enchLines(s) { return s && s.ench ? Object.keys(s.ench).map(k => enchText(k, s.ench[k])) : []; }

// what an item counts as for enchantments: sword, weapon, digger, bow, gun, rod, armor, helmet..., durable
function enchCats(id) {
  const d = ITEMS[id];
  if (!d) return null;
  const c = new Set();
  if (d.tool) {
    const t = d.tool.type;
    c.add('durable');
    if (t === 'sword') { c.add('sword'); c.add('weapon'); }
    if (t === 'axe') c.add('weapon');
    if (t === 'pickaxe' || t === 'axe' || t === 'shovel' || t === 'hoe') c.add('digger');
    if (t === 'bow') c.add('bow');
    if (t === 'gun') c.add('gun');
    if (t === 'rod') c.add('rod');
  }
  if (d.armor) { c.add('durable'); c.add('armor'); c.add(ARMOR_PIECES[d.armor.slot].key === 'boots' ? 'boots' : ARMOR_PIECES[d.armor.slot].key); }
  if (d.shield) c.add('durable');   // (from books only: the table doesn't take a shield)
  return c.size ? c : null;
}
function enchApplies(key, id) {
  if (id === I.BOOK || id === I.ENCHANTED_BOOK) return true;
  const c = enchCats(id);
  return !!c && c.has(ENCH[key].types);
}
function enchCompatible(key, have) {
  for (const k in have) if (k === key || (ENCH[key].group && ENCH[key].group === (ENCH[k] && ENCH[k].group))) return false;
  return true;
}
// how well an item takes enchantments (the original's values); 0: the table can't enchant it
function enchantability(id) {
  const d = ITEMS[id];
  if (!d) return 0;
  if (id === I.BOOK) return 1;
  if (d.armor) return [15, 12, 25, 9, 10][d.armor.mat];
  if (d.tool) {
    const t = d.tool.type;
    if (t === 'bow' || t === 'gun' || t === 'rod') return 1;
    if (t === 'pickaxe' || t === 'axe' || t === 'shovel' || t === 'sword' || t === 'hoe') return [15, 5, 14, 10][d.tool.tier - 1] || 0;
  }
  return 0;
}

// the enchantments an item gets at a given level (the original's selection: weighted picks, more at higher levels)
function rollEnchants(id, level, treasure, rng) {
  const e = enchantability(id), res = {};
  if (!e) return res;
  let lv = level + 1 + Math.floor(rng() * (Math.floor(e / 4) + 1)) + Math.floor(rng() * (Math.floor(e / 4) + 1));
  lv = Math.max(1, Math.round(lv * (1 + (rng() + rng() - 1) * 0.15)));
  let pool = [];
  for (const k in ENCH) {
    const d = ENCH[k];
    if ((d.treasure && !treasure) || !enchApplies(k, id)) continue;
    for (let l = d.max; l >= 1; l--) if (lv >= d.min(l) && lv <= d.min(l) + d.span) { pool.push([k, l, d.w]); break; }
  }
  const pick = () => {
    let tot = 0;
    for (const p of pool) tot += p[2];
    let r = rng() * tot;
    for (const p of pool) { r -= p[2]; if (r <= 0) return p; }
    return pool[pool.length - 1];
  };
  if (!pool.length) return res;
  let p = pick();
  res[p[0]] = p[1];
  while (Math.floor(rng() * 50) <= lv) {
    pool = pool.filter(q => enchCompatible(q[0], res));
    if (!pool.length) break;
    p = pick();
    res[p[0]] = p[1];
    lv = Math.floor(lv / 2);
  }
  return res;
}

// an item (or book) enchanted at level 30 or so, as found in chests and by fishing
function enchantedStack(id, level, treasure, rng) {
  rng = rng || Math.random;
  const ench = rollEnchants(id, level, treasure, rng);
  const s = { id: id === I.BOOK ? I.ENCHANTED_BOOK : id, count: 1, ench };
  const dur = toolDur(s.id);
  if (dur !== undefined) s.dur = dur;
  return s;
}

// a book with one random enchantment (villagers sell these); treasure ones like mending included
function randomBook(rng) {
  rng = rng || Math.random;
  const keys = Object.keys(ENCH), k = keys[Math.floor(rng() * keys.length)], d = ENCH[k];
  return { key: k, level: 1 + Math.floor(rng() * d.max), treasure: !!d.treasure };
}

// the three offers of an enchanting table: {cost (levels needed), lapis, ench} or null for an empty row
function tableOffers(id, shelves, seed) {
  const e = enchantability(id);
  if (!e) return [null, null, null];
  const b = Math.min(15, shelves), rng = mulberry32((seed ^ Math.imul(id, 0x9e3779b1)) >>> 0);
  const base = () => 1 + Math.floor(rng() * 8) + Math.floor(b / 2) + Math.floor(rng() * (b + 1));
  const costs = [Math.max(Math.floor(base() / 3), 1), Math.floor(base() * 2 / 3) + 1, Math.max(base(), b * 2)];
  return costs.map((c, i) => {
    if (c < i + 1) return null;
    const ench = rollEnchants(id, c, false, mulberry32((seed + i * 7919 + id * 31) >>> 0));
    return Object.keys(ench).length ? { cost: c, lapis: i + 1, ench } : null;
  });
}

// bookshelves feeding an enchanting table: two blocks out, on its level or one up, with air in between
function countBookshelves(w, x, y, z) {
  let n = 0;
  const shelf = (a, b, c) => (w.getBlock(a, b, c) === B.BOOKSHELF ? 1 : 0);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    if (w.getBlock(x + dx, y, z + dz) !== B.AIR || w.getBlock(x + dx, y + 1, z + dz) !== B.AIR) continue;
    for (const yy of [y, y + 1]) {
      n += shelf(x + dx * 2, yy, z + dz * 2);
      if (dx && dz) n += shelf(x + dx * 2, yy, z + dz) + shelf(x + dx, yy, z + dz * 2);
    }
  }
  return Math.min(15, n);
}

// an enchanted book laid on an item (or on another book): the item with the book's enchantments added.
// The same enchantment at the same level goes up one level. Null if nothing would change.
function applyBook(item, book) {
  if (!item || !book || book.id !== I.ENCHANTED_BOOK || !book.ench || item === book) return null;
  const isBook = item.id === I.ENCHANTED_BOOK, cats = enchCats(item.id);
  if (!isBook && (item.count !== 1 || !cats || !cats.has('durable'))) return null;
  const res = Object.assign({}, item.ench || {});
  let changed = false;
  for (const k in book.ench) {
    if (!ENCH[k] || (!isBook && !enchApplies(k, item.id))) continue;
    const cur = res[k] || 0, add = book.ench[k];
    if (!cur && !enchCompatible(k, res)) continue;
    const lv = cur === add ? Math.min(ENCH[k].max, cur + 1) : Math.max(cur, add);
    if (lv !== cur) { res[k] = lv; changed = true; }
  }
  return changed ? Object.assign({}, item, { ench: res, count: 1 }) : null;
}

// how much of a hit gets through the armour's protection enchantments (type: melee, projectile, explosion, fire, fall...)
function protectionFactor(armor, type) {
  if (type === 'void' || type === 'starve') return 1;
  let epf = 0;
  for (const s of armor) {
    if (!s || !s.ench) continue;
    epf += enchLevel(s, 'protection');
    if (type === 'fire') epf += 2 * enchLevel(s, 'fire_protection');
    if (type === 'explosion') epf += 2 * enchLevel(s, 'blast_protection');
    if (type === 'projectile') epf += 2 * enchLevel(s, 'projectile_protection');
    if (type === 'fall') epf += 3 * enchLevel(s, 'feather_falling');
  }
  return 1 - Math.min(20, epf) / 25;
}

// ----- experience levels (the original's curve) -----
function xpToNext(level) { return level >= 30 ? 9 * level - 158 : level >= 15 ? 5 * level - 38 : 2 * level + 7; }
// experience dropped as orbs of the original's sizes
const ORB_SIZES = [2477, 1237, 617, 307, 149, 73, 37, 17, 7, 3, 1];
function splitXP(n) {
  const out = [];
  n = Math.floor(n);
  while (n > 0 && out.length < 40) { const v = ORB_SIZES.find(s => s <= n); out.push(v); n -= v; }
  return out;
}
