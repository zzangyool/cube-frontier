'use strict';
// ===== Flowing water and lava =====
// As in the original: a source keeps a fluid going; flowing water spreads 7 blocks (lava 3), pours down over
// edges and heads for the nearest drop within reach; two water sources side by side make a new one. Lava
// touching water turns into obsidian (a lava source) or cobblestone (flowing lava), and lava flowing down onto
// water makes stone. Only the world's owner (a single player or the LAN host) runs it; the block changes reach
// LAN friends like any other.

const FLUID_DELAY = [0, 0.25, 1.5];   // seconds between steps: water, lava
const FLUID_DROP = [0, 1, 2];         // amount lost per block of spread
const FLUID_SLOPE = [0, 4, 2];        // how far a fluid looks for a drop to flow towards
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const NB7 = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

const isFluidSource = b => b === B.WATER || b === B.LAVA;

// block id of a fluid with this amount (water 7..1, lava 6, 4, 2) or of its falling column
function fluidId(kind, amount, falling) {
  if (kind === 1) return falling ? B.WATER_FALL : B.WATER_FLOW + (8 - amount) - 1;
  return falling ? B.LAVA_FALL : B.LAVA_FLOW + ((8 - amount) >> 1) - 1;
}

// surface height of the fluid in a cell (0..1); a cell with the same fluid on top is full
function fluidHeight(w, x, y, z, b) {
  return B_LIQ[w.getBlock(x, y + 1, z)] === B_LIQ[b] ? 1 : B_FAMT[b] / 9;
}

// the direction a fluid pushes things in this cell: [x, z] (unit) or null for still fluid
function fluidFlow(w, x, y, z) {
  const b = w.getBlock(x, y, z), kind = B_LIQ[b];
  if (!kind) return null;
  const h = fluidHeight(w, x, y, z, b);
  let fx = 0, fz = 0;
  for (const [dx, dz] of DIRS4) {
    const n = w.getBlock(x + dx, y, z + dz);
    let g = 0;
    if (B_LIQ[n] === kind) g = h - fluidHeight(w, x + dx, y, z + dz, n);
    else if (n >= 0 && !B_SOLID[n]) {
      const nb = w.getBlock(x + dx, y - 1, z + dz);
      if (B_LIQ[nb] === kind) g = h - (fluidHeight(w, x + dx, y - 1, z + dz, nb) - 0.8889);
    }
    fx += dx * g; fz += dz * g;
  }
  const l = Math.hypot(fx, fz);
  return l > 1e-4 ? [fx / l, fz / l] : null;
}

class Fluids {
  constructor(game) {
    this.game = game;
    this.q = [null, [], []];        // per kind: [x, y, z, due] in order of due time
    this.head = [0, 0, 0];
    this.pending = new Set();
    this.now = 0;
  }

  // a LAN friend's copy of the world only receives the host's fluid changes
  get active() { const n = this.game.net; return !n || n.isHost; }

  clear() { this.q = [null, [], []]; this.head = [0, 0, 0]; this.pending.clear(); }

  schedule(x, y, z, kind) {
    const k = x + ',' + y + ',' + z;
    if (this.pending.has(k)) return;
    this.pending.add(k);
    // lava runs three times faster in the Nether (like the original)
    this.q[kind].push([x, y, z, this.now + (kind === 2 && inNether(x) ? 0.5 : FLUID_DELAY[kind])]);
  }

  // a block changed: the fluid in it and around it may have to move
  onChange(x, y, z) {
    if (!this.active) return;
    const w = this.game.world;
    for (const [dx, dy, dz] of NB7) {
      const b = w.getBlock(x + dx, y + dy, z + dz);
      if (B_LIQ[b]) this.schedule(x + dx, y + dy, z + dz, B_LIQ[b]);
    }
  }

  tick(dt) {
    if (!this.active) { if (this.pending.size) this.clear(); return; }
    this.now += dt;
    let budget = 600;   // a big flood spreads over a few more frames instead of stalling one
    for (const kind of [1, 2]) {
      const q = this.q[kind];
      let h = this.head[kind];
      while (h < q.length && q[h][3] <= this.now && budget-- > 0) {
        const [x, y, z] = q[h++];
        this.pending.delete(x + ',' + y + ',' + z);
        this.update(x, y, z);
      }
      if (h > 2048) { q.splice(0, h); h = 0; }
      this.head[kind] = h;
    }
  }

  update(x, y, z) {
    const w = this.game.world, b = w.getBlock(x, y, z), kind = B_LIQ[b];
    if (!kind) return;
    if (kind === 2 && this.lavaMeetsWater(x, y, z)) {
      w.setBlock(x, y, z, isFluidSource(b) ? B.OBSIDIAN : B.COBBLE);
      this.fizz(x, y, z);
      return;
    }
    let cur = b;
    if (!isFluidSource(b)) {
      const nb = this.newState(x, y, z, kind);
      if (nb !== b) {
        w.setBlock(x, y, z, nb);
        if (nb === B.AIR) return;
        cur = nb;
      }
    }
    this.spread(x, y, z, cur, kind);
  }

  // what a non-source cell becomes, from the fluid feeding it
  newState(x, y, z, kind) {
    const w = this.game.world;
    if (B_LIQ[w.getBlock(x, y + 1, z)] === kind) return fluidId(kind, 8, true);
    let max = 0, sources = 0;
    for (const [dx, dz] of DIRS4) {
      const n = w.getBlock(x + dx, y, z + dz);
      if (B_LIQ[n] !== kind) continue;
      if (isFluidSource(n)) sources++;
      if (B_FAMT[n] > max) max = B_FAMT[n];
    }
    if (kind === 1 && sources >= 2) {
      const below = w.getBlock(x, y - 1, z);
      if ((below > 0 && B_SOLID[below]) || below === B.WATER) return B.WATER;
    }
    const amt = max - FLUID_DROP[kind];
    return amt > 0 ? fluidId(kind, amt, false) : B.AIR;
  }

  canFlowInto(n, kind) {
    return n === B.AIR || (n > 0 && (BLOCKS[n].fluidBreaks || (B_LIQ[n] === kind && !isFluidSource(n))));
  }

  // a cell the fluid could pour down from
  isHole(x, y, z, kind) {
    const b = this.game.world.getBlock(x, y - 1, z);
    return this.canFlowInto(b, kind) || B_LIQ[b] === kind;
  }

  spread(x, y, z, b, kind) {
    const w = this.game.world;
    if (y > 0) {
      const below = w.getBlock(x, y - 1, z);
      if (kind === 2 && isWater(below)) { w.setBlock(x, y - 1, z, B.STONE); this.fizz(x, y - 1, z); return; }
      if (this.canFlowInto(below, kind)) {
        const fall = fluidId(kind, 8, true);
        if (below !== fall) this.flowInto(x, y - 1, z, below, fall);
        return;
      }
      // flowing fluid that lands on the same fluid just joins it
      if (!isFluidSource(b) && B_LIQ[below] === kind) return;
    }
    const amt = B_FAMT[b] - FLUID_DROP[kind];
    if (amt <= 0) return;
    const id = fluidId(kind, amt, false);
    for (const [dx, dz] of this.flowDirs(x, y, z, kind)) {
      const n = w.getBlock(x + dx, y, z + dz);
      if (!this.canFlowInto(n, kind) || (B_LIQ[n] === kind && B_FAMT[n] >= amt)) continue;
      this.flowInto(x + dx, y, z + dz, n, id);
    }
  }

  // the sideways directions to spread in: towards the nearest drop within reach, or every way when there is none
  flowDirs(x, y, z, kind) {
    const w = this.game.world, out = [];
    let best = 1000;
    for (const [dx, dz] of DIRS4) {
      const nx = x + dx, nz = z + dz, n = w.getBlock(nx, y, nz);
      if (!this.canFlowInto(n, kind)) continue;
      const d = this.isHole(nx, y, nz, kind) ? 0 : this.slopeDist(x, z, nx, y, nz, kind);
      if (d < best) { best = d; out.length = 0; }
      if (d === best) out.push([dx, dz]);
    }
    return out;
  }

  slopeDist(ox, oz, sx, y, sz, kind) {
    const w = this.game.world, seen = new Set([ox + ',' + oz, sx + ',' + sz]);
    let front = [[sx, sz]];
    for (let d = 1; d <= FLUID_SLOPE[kind]; d++) {
      const next = [];
      for (const [cx, cz] of front) for (const [dx, dz] of DIRS4) {
        const nx = cx + dx, nz = cz + dz, k = nx + ',' + nz;
        if (seen.has(k)) continue;
        seen.add(k);
        const n = w.getBlock(nx, y, nz);
        if (!this.canFlowInto(n, kind)) continue;
        if (this.isHole(nx, y, nz, kind)) return d;
        next.push([nx, nz]);
      }
      front = next;
    }
    return 1000;
  }

  // the fluid moves into a cell, washing away plants and torches there
  flowInto(x, y, z, old, id) {
    const g = this.game;
    if (old > 0 && BLOCKS[old].fluidBreaks) {
      for (const [did, n] of g.dropsFor(old, true)) g.spawnItem({ id: did, count: n }, x + 0.5, y + 0.3, z + 0.5, 0, 1, 0);
      g.particles.burst(old, x, y, z, 6, 1);
    }
    g.world.setBlock(x, y, z, id);
  }

  lavaMeetsWater(x, y, z) {
    const w = this.game.world;
    return isWater(w.getBlock(x + 1, y, z)) || isWater(w.getBlock(x - 1, y, z)) || isWater(w.getBlock(x, y, z + 1)) ||
      isWater(w.getBlock(x, y, z - 1)) || isWater(w.getBlock(x, y + 1, z));
  }

  fizz(x, y, z) { this.game.worldFx('fizz', x + 0.5, y + 0.5, z + 0.5); }
}
