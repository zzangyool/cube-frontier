'use strict';
// ===== Fishing =====
// Cast with a fishing rod (right-click), wait for the bobber to dip, then reel in (right-click again) while it's
// under. Like the original: 5-30 s of waiting (less with Lure, a little less in the rain), a trail of bubbles as a
// fish swims up, and about a second to react. Catches: fish (85%), junk (10%) or treasure (5%); Luck of the Sea
// shifts the odds towards treasure. The bobber belongs to the player fishing; other players see a copy.

const FISH_TABLE = [[I.RAW_COD, 60], [I.RAW_SALMON, 25], [I.TROPICAL_FISH, 2], [I.PUFFERFISH, 13]];
const JUNK_TABLE = [['boots', 10], [I.LEATHER, 10], [I.BONE, 10], [I.BOWL, 10], [I.STRING, 5], [I.STICK, 5], [I.ROTTEN_FLESH, 10], [I.FEATHER, 10]];

function weighted(list) {
  let tot = 0;
  for (const e of list) tot += e[1];
  let r = Math.random() * tot;
  for (const e of list) { r -= e[1]; if (r <= 0) return e[0]; }
  return list[0][0];
}

// what comes out of the water
function fishingCatch(luck) {
  const treasure = 0.05 + 0.021 * luck, junk = Math.max(0, 0.1 - 0.025 * luck), r = Math.random();
  if (r < treasure) {
    const k = rnd(0, 2);
    if (k === 0) return enchantedStack(I.BOOK, 30, true);
    const s = enchantedStack(k === 1 ? I.BOW : I.FISHING_ROD, 30, true);
    s.dur = Math.max(1, Math.floor(s.dur * (0.25 + Math.random() * 0.75)));
    return s;
  }
  if (r < treasure + junk) {
    const id = weighted(JUNK_TABLE);
    if (id === 'boots') { const bid = I.ARMOR + 3; return { id: bid, count: 1, dur: Math.max(1, Math.floor(toolDur(bid) * (0.1 + Math.random() * 0.8))) }; }
    return { id, count: 1 };
  }
  return { id: weighted(FISH_TABLE), count: 1 };
}

// a small red-and-white float
function makeBobberMesh() {
  const g = new THREE.Group(), mk = (w, h, y, c) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial({ color: c }));
    m.position.y = y; g.add(m); return m;
  };
  mk(0.16, 0.08, 0.04, 0xf2f2f2);
  mk(0.16, 0.09, 0.125, 0xd02020);
  mk(0.05, 0.08, 0.2, 0x303030);
  return g;
}

function makeLine() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(10 * 3), 3));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x202020, transparent: true, opacity: 0.85 }));
  line.frustumCulled = false;
  return line;
}

// a sagging line from a to b (Vector3s)
function setLine(line, a, b) {
  const p = line.geometry.attributes.position.array;
  const d = a.distanceTo(b);
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    p[i * 3] = a.x + (b.x - a.x) * t;
    p[i * 3 + 1] = a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * Math.min(1.2, d * 0.06);
    p[i * 3 + 2] = a.z + (b.z - a.z) * t;
  }
  line.geometry.attributes.position.needsUpdate = true;
}

class FishingHook {
  constructor(game, x, y, z, vx, vy, vz, rod) {
    this.game = game;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3(vx, vy, vz);
    this.state = 'fly';          // fly | water | ground
    this.lure = enchLevel(rod, 'lure'); this.luck = enchLevel(rod, 'luck_of_the_sea');
    this.wait = 0; this.approach = 0; this.bite = 0; this.t = 0;
    this.fishAng = 0; this.fishDist = 0;
    this.mesh = makeBobberMesh();
    this.line = makeLine();
    game.scene.add(this.mesh); game.scene.add(this.line);
    Sound.cast();
  }

  newWait() { this.wait = Math.max(1, 5 + Math.random() * 25 - this.lure * 5); }

  // water surface at the bobber (y of the top of the water column), or null when not in water
  surface() {
    const w = this.game.world, x = Math.floor(this.pos.x), z = Math.floor(this.pos.z);
    let y = Math.floor(this.pos.y);
    if (!isWater(w.getBlock(x, y, z))) { if (isWater(w.getBlock(x, y - 1, z))) y--; else return null; }
    while (y < CH - 1 && isWater(w.getBlock(x, y + 1, z))) y++;
    return y + B_FAMT[w.getBlock(x, y, z)] / 9;
  }

  // returns false when the hook is gone
  update(dt, rodTip) {
    const g = this.game, w = g.world, p = this.pos, v = this.vel;
    this.t += dt;
    if (p.distanceTo(g.player.pos) > 40 || p.y < -10) return false;
    if (this.state === 'fly') {
      v.y -= 16 * dt;
      v.multiplyScalar(Math.pow(0.92, dt * 20));
      const steps = Math.max(1, Math.ceil(v.length() * dt / 0.2)), h = dt / steps;
      for (let s = 0; s < steps; s++) {
        const nx = p.x + v.x * h, ny = p.y + v.y * h, nz = p.z + v.z * h;
        const b = w.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
        if (isWater(b)) { p.set(nx, ny, nz); this.state = 'water'; this.newWait(); Sound.splashSmall(p.x, p.y, p.z); break; }
        if (b < 0 || B_SOLID[b] || isLava(b)) { this.state = 'ground'; v.set(0, 0, 0); break; }
        p.set(nx, ny, nz);
      }
    } else if (this.state === 'water') {
      const top = this.surface();
      if (top === null) { this.state = 'fly'; }
      else {
        // bob on the surface, pulled under while a fish bites
        let target = top - 0.12 + Math.sin(this.t * 2.2) * 0.03;
        if (this.bite > 0) target -= 0.32;
        p.y += (target - p.y) * Math.min(1, dt * 8);
        const fl = fluidFlow(w, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
        if (fl) { p.x += fl[0] * dt * 0.8; p.z += fl[1] * dt * 0.8; }
        this.fishTick(dt, top);
      }
    }
    this.mesh.position.copy(p);
    const br = lightBrightness(w, p.x, p.y + 0.3, p.z, g.sky.daylight);
    this.mesh.children.forEach((m, i) => m.material.color.set([0xf2f2f2, 0xd02020, 0x303030][i]).multiplyScalar(br));
    if (rodTip) setLine(this.line, rodTip, new THREE.Vector3(p.x, p.y + 0.2, p.z));
    return true;
  }

  fishTick(dt, top) {
    const g = this.game, p = this.pos;
    if (this.bite > 0) {
      this.bite -= dt;
      if (this.bite <= 0) this.newWait();   // too slow: the fish got away
      return;
    }
    if (this.approach > 0) {
      // a trail of bubbles closes in on the bobber
      this.approach -= dt;
      this.fishDist = Math.max(0, this.fishDist - dt * 2.2);
      if (Math.random() < dt * 25) {
        const x = p.x + Math.sin(this.fishAng) * this.fishDist, z = p.z + Math.cos(this.fishAng) * this.fishDist;
        g.particles.emit(x, top + 0.02, z, 0.85, 0.9, 1, 0, 0.6, 0, 0.4, 2);
      }
      if (this.approach <= 0) {
        this.bite = 0.9 + Math.random() * 0.6;
        Sound.splashSmall(p.x, p.y, p.z, true);
        for (let i = 0; i < 12; i++) g.particles.emit(p.x, top + 0.05, p.z, 0.8, 0.88, 1, (Math.random() - 0.5) * 2.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 2.5, 0.5, 16);
      }
      return;
    }
    // waiting: a bit quicker in the rain under the open sky, slower under a roof
    const l = g.world.getLight(Math.floor(p.x), Math.floor(top) + 1, Math.floor(p.z));
    const sky = (l >> 4) >= 15;
    this.wait -= dt * (sky ? (g.weather.rain > 0.3 ? 1.25 : 1) : 0.5);
    if (this.wait <= 0) { this.approach = 1 + Math.random() * 3; this.fishAng = Math.random() * Math.PI * 2; this.fishDist = 2 + Math.random() * 3; }
  }

  // reel in: returns the rod damage, and pulls a catch out of the water while a fish bites
  reel() {
    const g = this.game, p = this.pos, pl = g.player;
    if (this.state === 'ground') return 2;
    if (this.bite <= 0) return 0;
    const stack = fishingCatch(this.luck);
    const dx = pl.pos.x - p.x, dy = pl.pos.y + 1 - p.y, dz = pl.pos.z - p.z, d = Math.hypot(dx, dy, dz);
    g.spawnItem(stack, p.x, p.y + 0.3, p.z, dx * 1.8, dy * 1.8 + Math.sqrt(d) * 1.6 + 2, dz * 1.8, 0);
    g.spawnOrbs(pl.pos.x, pl.pos.y + 0.5, pl.pos.z, rnd(1, 6));
    Sound.splashSmall(p.x, p.y, p.z, true);
    return 1;
  }

  dispose() {
    const sc = this.game.scene;
    sc.remove(this.mesh); sc.remove(this.line);
    this.mesh.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.line.geometry.dispose(); this.line.material.dispose();
  }
}
