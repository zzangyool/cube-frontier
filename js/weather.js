'use strict';
// ===== Weather: rain, snow, thunderstorms and lightning =====
// The host (or a single player) decides the weather; LAN friends get its levels with every snapshot
// and the lightning strikes as effects. Rain dims the sky and shortens the fog; a thunderstorm makes it
// dark enough for monsters to spawn, and lightning hurts and sets fire to what it hits.

const RAIN_N = 1200, RAIN_R = 18;
const WEATHER_TIMES = { clear: [360, 900], rain: [150, 420], thunder: [150, 300] };   // seconds

class Weather {
  constructor(game) {
    this.game = game;
    this.rain = 0; this.thunder = 0; this.flash = 0;   // current levels 0..1 (they fade)
    this.rainTarget = 0; this.thunderTarget = 0;
    this.timer = 600;                                  // until the weather changes
    this.boltT = 6;
    this.bolts = [];
    this.soundT = 0; this.exposure = 1;
    this.drops = new Float32Array(RAIN_N * 5);         // x, y, z, stop y, kind (0 none, 1 rain, 2 snow)
    this.rainPos = new Float32Array(RAIN_N * 6);
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: 0x9fb4d8, transparent: true, opacity: 0.55, depthWrite: false });
    this.rainMesh = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.snowPos = new Float32Array(RAIN_N * 3);
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.13, transparent: true, opacity: 0.9, depthWrite: false });
    this.snowMesh = new THREE.Points(this.snowGeo, this.snowMat);
    for (const m of [this.rainMesh, this.snowMesh]) { m.frustumCulled = false; m.renderOrder = 3; game.scene.add(m); }
    this.rainGeo.setDrawRange(0, 0); this.snowGeo.setDrawRange(0, 0);
    this.cols = new Map(); this.colsT = 0;
  }

  get raining() { return this.rain > 0.2; }

  toJSON() { return { r: this.rainTarget, t: this.thunderTarget, timer: Math.round(this.timer) }; }

  reset(o) {
    this.clear();
    this.rainTarget = this.rain = o ? o.r || 0 : 0;
    this.thunderTarget = this.thunder = o ? o.t || 0 : 0;
    this.timer = o && o.timer > 0 ? o.timer : this.pickTime('clear');
  }

  clear() {
    this.drops.fill(0);
    this.rainGeo.setDrawRange(0, 0); this.snowGeo.setDrawRange(0, 0);
    for (const b of this.bolts) { this.game.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    this.bolts = [];
    this.flash = 0;
    this.cols.clear();
    Sound.rain(0);
  }

  pickTime(kind) { const [a, b] = WEATHER_TIMES[kind]; return a + Math.random() * (b - a); }

  set(kind) {
    this.rainTarget = kind === 'clear' ? 0 : 1;
    this.thunderTarget = kind === 'thunder' ? 1 : 0;
    this.timer = this.pickTime(kind);
    this.boltT = 3 + Math.random() * 5;
  }

  // a LAN friend: levels from the host's snapshot
  applyNet(w) { if (w) { this.rainTarget = w[0]; this.thunderTarget = w[1]; } }

  // ---------- simulation (runs while the world runs) ----------
  update(dt) {
    const g = this.game, auth = !g.net || g.net.isHost;
    if (auth) {
      this.timer -= dt;
      if (this.timer <= 0) this.set(this.rainTarget > 0 ? 'clear' : Math.random() < 0.3 ? 'thunder' : 'rain');
      if (this.thunder > 0.6) {
        this.boltT -= dt;
        if (this.boltT <= 0) { this.boltT = 4 + Math.random() * 14; this.strikeNear(); }
      }
    }
    const step = dt * 0.12;   // about 8 s to start or stop
    this.rain += clamp(this.rainTarget - this.rain, -step, step);
    this.thunder += clamp(this.thunderTarget - this.thunder, -step, step);
  }

  // lightning somewhere around a random player
  strikeNear() {
    const g = this.game, players = g.allPlayers().filter(pl => hasWeather(pl.pos.x));
    if (!players.length) return;   // no weather in the Nether
    const p = players[Math.floor(Math.random() * players.length)].pos;
    const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 56;
    const x = Math.floor(p.x + Math.cos(a) * r), z = Math.floor(p.z + Math.sin(a) * r);
    if (!g.world.getChunk(x >> 4, z >> 4)) return;
    const top = this.columnTop(x, z);
    if (top.y < 0) return;
    this.strike(x + 0.5, top.y, z + 0.5, true);
  }

  strike(x, y, z, auth) {
    const g = this.game;
    this.addBolt(x, y, z);
    this.flash = 1;
    Sound.thunder(Math.hypot(x - g.player.pos.x, z - g.player.pos.z));
    if (!auth) return;
    if (g.net && g.net.isHost) g.net.fx(['bolt', r2(x), r2(y), r2(z)]);
    // hurts and burns whatever stands close
    for (const m of g.mobs.mobs) {
      if (!m.alive || Math.hypot(m.pos.x - x, m.pos.z - z) > 3 || Math.abs(m.pos.y - y) > 4) continue;
      m.fire = 8;
      m.hurt(5, null, 0, false);
    }
    for (const pl of g.allPlayers()) {
      if (Math.hypot(pl.pos.x - x, pl.pos.z - z) > 3 || Math.abs(pl.pos.y - y) > 4) continue;
      pl.damage(5, '번개에 맞았습니다');
    }
  }

  // a jagged white bolt from the clouds down to (x, y, z)
  addBolt(x, y, z) {
    const pts = [];
    let cx = x, cz = z;
    for (let h = y + 100; h > y; h -= 3 + Math.random() * 4) {
      const nx = cx + (Math.random() - 0.5) * 3, nz = cz + (Math.random() - 0.5) * 3, nh = Math.max(y, h - 4);
      pts.push(cx, h, cz, nx, nh, nz);
      if (Math.random() < 0.15) pts.push(nx, nh, nz, nx + (Math.random() - 0.5) * 8, nh - 6, nz + (Math.random() - 0.5) * 8);   // branch
      cx = nx; cz = nz;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xeef2ff, transparent: true, opacity: 1, fog: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.frustumCulled = false;
    this.game.scene.add(mesh);
    this.bolts.push({ mesh, t: 0 });
  }

  // highest block rain lands on in a column (+1), whether it snows there, and whether it's desert (dry: no rain
  // or snow at all); y < 0: not loaded
  columnTop(x, z) {
    const k = x * 100003 + z;
    let c = this.cols.get(k);
    if (c) return c;
    const w = this.game.world, ch = w.getChunk(x >> 4, z >> 4);
    c = { y: -1, snow: false, dry: w.isDry(x, z) };
    if (ch) {
      const lx = x & 15, lz = z & 15;
      for (let y = Math.min(CH - 1, ch.maxY + 1); y >= 0; y--) {
        const b = ch.blocks[lx | (lz << 4) | (y << 8)];
        if (b > 0 && (B_SOLID[b] || BLOCKS[b].fluid || b === B.LEAVES)) { c.y = y + 1; c.snow = b === B.SNOW || y > 92; break; }
      }
      if (c.y < 0) c.y = 0;
    }
    this.cols.set(k, c);
    return c;
  }

  // ---------- drawing (every frame) ----------
  updateVisuals(dt, cam, underwater) {
    const g = this.game;
    this.colsT += dt;
    if (this.colsT > 1.5) { this.colsT = 0; this.cols.clear(); }
    this.flash = Math.max(0, this.flash - dt * 3);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t += dt;
      b.mesh.material.opacity = b.t < 0.3 ? (Math.sin(b.t * 60) > -0.3 ? 1 : 0.2) : Math.max(0, 1 - (b.t - 0.3) * 5);
      if (b.t > 0.5) { g.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); this.bolts.splice(i, 1); }
    }
    const want = underwater ? 0 : Math.floor(RAIN_N * this.rain);
    const d = this.drops, rp = this.rainPos, sp = this.snowPos, now = performance.now() / 1000;
    let nr = 0, ns = 0;
    for (let i = 0; i < RAIN_N; i++) {
      const o = i * 5;
      if (i >= want) { d[o + 4] = 0; continue; }
      const dx = d[o] - cam.x, dz = d[o + 2] - cam.z;
      if (d[o + 4] === 0 || dx * dx + dz * dz > RAIN_R * RAIN_R * 1.6) { this.spawnDrop(o, cam, true); if (d[o + 4] === 0) continue; }
      const snow = d[o + 4] === 2;
      d[o + 1] -= (snow ? 2.6 : 26) * dt;
      if (d[o + 1] < d[o + 3]) {
        // landed: a little splash close by, then fall again from above
        if (!snow && Math.random() < 0.3 && dx * dx + dz * dz < 100) {
          const c = 0.5 * Math.max(0.3, g.sky.daylight);
          g.particles.emit(d[o], d[o + 3] + 0.05, d[o + 2], c, c * 1.15, c * 1.5, (Math.random() - 0.5) * 1.5, 1.5 + Math.random(), (Math.random() - 0.5) * 1.5, 0.25, 14);
        }
        this.spawnDrop(o, cam, false);
        if (d[o + 4] === 0) continue;
      }
      if (d[o + 4] === 2) {
        sp[ns * 3] = d[o] + Math.sin(now * 1.3 + i) * 0.35; sp[ns * 3 + 1] = d[o + 1]; sp[ns * 3 + 2] = d[o + 2] + Math.cos(now * 1.1 + i * 0.7) * 0.35;
        ns++;
      } else {
        const k = nr * 6;
        rp[k] = d[o]; rp[k + 1] = d[o + 1]; rp[k + 2] = d[o + 2];
        rp[k + 3] = d[o] + 0.08; rp[k + 4] = d[o + 1] + 0.85; rp[k + 5] = d[o + 2] + 0.04;
        nr++;
      }
    }
    this.rainGeo.setDrawRange(0, nr * 2); this.rainGeo.attributes.position.needsUpdate = true;
    this.snowGeo.setDrawRange(0, ns); this.snowGeo.attributes.position.needsUpdate = true;
    const br = Math.max(0.25, g.sky.daylight);
    this.rainMat.color.setRGB(0.62 * br, 0.7 * br, 0.85 * br);
    this.snowMat.color.setRGB(br, br, br);

    // rain sound: full under the open sky, muffled under a roof
    this.soundT -= dt;
    if (this.soundT <= 0) {
      this.soundT = 0.5;
      const c = this.columnTop(Math.floor(cam.x), Math.floor(cam.z));
      this.exposure = c.y >= 0 && c.y <= cam.y + 0.5 ? 1 : 0.35;
      // (in the desert nothing falls, and nothing puts a fire out)
      if (c.dry) this.exposure = 0;
      const snowy = c.snow;
      Sound.rain(g.state === 'title' || underwater || snowy || !hasWeather(cam.x) ? 0 : this.rain * this.exposure, this.exposure < 1);
    }
  }

  spawnDrop(o, cam, anyHeight) {
    const d = this.drops;
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * RAIN_R;
    const x = cam.x + Math.cos(a) * r, z = cam.z + Math.sin(a) * r;
    const c = this.columnTop(Math.floor(x), Math.floor(z));
    const ceil = cam.y + 22;
    if (c.y < 0 || c.y > ceil - 1 || c.dry) { d[o + 4] = 0; return; }
    d[o] = x; d[o + 2] = z; d[o + 3] = c.y;
    d[o + 1] = anyHeight ? c.y + Math.random() * (ceil - c.y) : ceil - Math.random() * 6;
    d[o + 4] = c.snow ? 2 : 1;
  }
}
