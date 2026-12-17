'use strict';
// ===== Things to ride: minecarts on rails, boats on water =====
// A single player's game (or the host's, in multiplayer) runs every vehicle, except one a friend is riding: the
// friend's game runs that one and sends where it is. A friend's game shows copies of the host's vehicles.

const VEHICLE_DEFS = {
  // w, h: the box it takes up; seat: where a rider sits, above its bottom
  minecart: { item: I.MINECART, w: 0.98, h: 0.7, seat: 0.38 },
  boat: { item: I.BOAT, w: 1.3, h: 0.6, seat: 0.3 },
};
const VEHICLE_KINDS = ['minecart', 'boat'];
const SIT_DROP = P_EYE - 0.9;      // a seated rider's feet (their position) are this far below the seat: eyes 0.9 above it
const CART_MAX = 8;                // m/s on rails (the original's 0.4 blocks a tick)
const CART_SLOPE = 3.6;            // m/s² down a slope
const CART_PUSH = 6, CART_PUSH_MAX = 2.6;   // a rider holding W gets a standing cart going
const CART_BOOST = 18;             // m/s² on a powered rail
const BOAT_ACC = 8.5, BOAT_BACK = 3, BOAT_DRAG = 1.2, BOAT_TURN = 2.2;

// a box of a vehicle's model: one tile stretched over each face, shaded per face
function vehicleBox(w, h, d, x, y, z, tile, shade) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const uv = g.attributes.uv, t = tileUV(tile), cols = [];
  const shades = [0.76, 0.76, 1, 0.5, 0.88, 0.88];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const k = f * 4 + v;
    uv.setXY(k, t.u0 + uv.getX(k) * (t.u1 - t.u0), t.v0 + uv.getY(k) * (t.v1 - t.v0));
    const c = shades[f] * (shade || 1);
    cols.push(c, c, c);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return g;
}

// shared geometry for each kind (built once): a list of [geometry, part] where part names a moving piece
let VEHICLE_GEO = null;
function vehicleGeometry() {
  if (VEHICLE_GEO) return VEHICLE_GEO;
  const iron = B_FACES[B.IRON_BLOCK][0], dark = B_FACES[B.COBBLE][0], plank = B_FACES[B.PLANKS][0], log = B_FACES[B.LOG][0];
  // a minecart: an open iron tub on four wheels, its length along +Z
  const cart = [
    vehicleBox(0.8, 0.1, 0.98, 0, 0.17, 0, iron, 0.62),
    vehicleBox(0.07, 0.52, 0.98, 0.365, 0.43, 0, iron, 0.72), vehicleBox(0.07, 0.52, 0.98, -0.365, 0.43, 0, iron, 0.72),
    vehicleBox(0.66, 0.52, 0.07, 0, 0.43, 0.455, iron, 0.72), vehicleBox(0.66, 0.52, 0.07, 0, 0.43, -0.455, iron, 0.72),
  ].map(g => [g, null]);
  for (const sx of [1, -1]) for (const sz of [1, -1]) cart.push([vehicleBox(0.07, 0.2, 0.2, sx * 0.43, 0.1, sz * 0.3, dark, 0.45), null]);
  // a boat: a plank hull with a bench, its bow towards -Z, and an oar on each side
  const boat = [
    vehicleBox(0.9, 0.08, 1.5, 0, 0.04, 0, plank, 0.9),
    vehicleBox(0.08, 0.38, 1.5, 0.45, 0.27, 0, plank), vehicleBox(0.08, 0.38, 1.5, -0.45, 0.27, 0, plank),
    vehicleBox(0.82, 0.38, 0.08, 0, 0.27, 0.71, plank), vehicleBox(0.82, 0.38, 0.08, 0, 0.27, -0.71, plank),
    vehicleBox(0.82, 0.06, 0.32, 0, 0.3, 0.12, plank, 0.8),
  ].map(g => [g, null]);
  for (const s of [1, -1]) {
    const oar = s > 0 ? 'oarR' : 'oarL';
    boat.push([vehicleBox(0.05, 0.05, 1.1, 0, 0, 0.1, log, 0.9), oar]);
    boat.push([vehicleBox(0.03, 0.22, 0.34, 0, 0, 0.55, plank, 0.95), oar]);
  }
  VEHICLE_GEO = { minecart: cart, boat };
  return VEHICLE_GEO;
}

// ======================================================================
class Vehicle {
  constructor(mgr, kind, x, y, z, yaw) {
    this.mgr = mgr; this.game = mgr.game; this.kind = kind; this.def = VEHICLE_DEFS[kind];
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3();
    this.yaw = yaw || 0; this.pitch = 0; this.yawVel = 0;
    this.rider = null;       // the local player, a friend (RemotePlayer, on the host) or, on a friend's screen, the rider's id
    this.damage = 0; this.hurtT = 0;
    this.onRail = false; this.onGround = false; this.inWater = false;
    this.rowT = 0; this.rowing = false; this.splashT = 0;
    this.removed = false;
    this.netPos = this.pos.clone(); this.netYaw = this.yaw; this.netPitch = 0;
    this.buildModel();
  }

  buildModel() {
    this.mat = new THREE.MeshBasicMaterial({ map: this.game.atlasTex, vertexColors: true });
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.root.rotation.order = 'YXZ';
    this.oars = {};
    for (const [geo, part] of vehicleGeometry()[this.kind]) {
      const m = new THREE.Mesh(geo, this.mat);
      if (part) {
        // an oar turns about its rowlock on the side of the hull
        if (!this.oars[part]) {
          const pv = new THREE.Group();
          pv.position.set(part === 'oarR' ? 0.5 : -0.5, 0.42, 0.05);
          pv.rotation.order = 'YXZ';
          this.body.add(pv);
          this.oars[part] = pv;
        }
        this.oars[part].add(m);
      } else this.body.add(m);
    }
    this.game.scene.add(this.root);
    this.syncModel(0);
  }

  dispose() {
    this.removed = true;
    this.game.scene.remove(this.root);
    this.mat.dispose();
  }

  get seatY() { return this.pos.y + this.def.seat; }
  // this game's player sits in it
  get localRide() { return this.game.riding === this; }

  toJSON() { return { k: this.kind, x: r2(this.pos.x), y: r2(this.pos.y), z: r2(this.pos.z), yaw: r2(this.yaw) }; }

  // ---------- collisions with blocks (like a mob's) ----------
  // only a block the box moves into stops it: one it already overlaps (a boat set down against the bank) doesn't
  // throw it out the far side
  moveAxis(axis, d) {
    if (d === 0) return false;
    const w = this.game.world, p = this.pos, hw = this.def.w / 2, H = this.def.h, was = p[axis];
    p[axis] += d;
    const minX = Math.floor(p.x - hw), maxX = Math.floor(p.x + hw - 1e-7);
    const minY = Math.floor(p.y), maxY = Math.floor(p.y + H - 1e-7);
    const minZ = Math.floor(p.z - hw), maxZ = Math.floor(p.z + hw - 1e-7);
    let hit = false;
    for (let y = minY; y <= maxY; y++) for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
      const top = w.solidTop(x, y, z);
      if (top < 0 || p.y >= top) continue;
      const c = axis === 'x' ? x : axis === 'z' ? z : y;
      if (axis === 'y' ? (d > 0 ? was + H > y + 1e-6 : was < top - 1e-6) : (d > 0 ? was + hw > c + 1e-6 : was - hw < c + 1 - 1e-6)) continue;
      hit = true;
      if (axis === 'x') p.x = d > 0 ? Math.min(p.x, x - hw - 1e-4) : Math.max(p.x, x + 1 + hw + 1e-4);
      else if (axis === 'y') p.y = d > 0 ? Math.min(p.y, y - H - 1e-4) : Math.max(p.y, top + 1e-4);
      else p.z = d > 0 ? Math.min(p.z, z - hw - 1e-4) : Math.max(p.z, z + 1 + hw + 1e-4);
    }
    return hit;
  }

  moveBox(dx, dy, dz) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4));
    let ground = false, hx = false, hz = false;
    for (let s = 0; s < steps; s++) {
      if (this.moveAxis('y', dy / steps)) { if (dy < 0) ground = true; this.vel.y = 0; dy = 0; }
      if (this.moveAxis('x', dx / steps)) { hx = true; dx = 0; }
      if (this.moveAxis('z', dz / steps)) { hz = true; dz = 0; }
    }
    if (hx) this.vel.x = 0;
    if (hz) this.vel.z = 0;
    this.onGround = ground;
    return ground;
  }

  // ---------- running it ----------
  // input: the rider's keys (this game's player riding), else null
  step(dt, input) {
    const w = this.game.world, p = this.pos;
    if (!w.getChunk(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4)) return;   // (frozen where the land isn't loaded)
    const speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    const n = Math.min(10, Math.max(1, Math.ceil(speed * dt / 0.3)));
    for (let i = 0; i < n; i++) {
      if (this.kind === 'minecart') this.cartStep(dt / n, input);
      else this.boatStep(dt / n, input);
    }
    if (p.y < -40) this.destroy(false);
  }

  // the rail a cart is on: the cell below its position first (at the top of a slope it's still on the slope)
  railUnder() {
    const w = this.game.world, p = this.pos, x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y + 1e-3);
    for (const ry of [y - 1, y]) {
      const seg = railSegment(w, x, ry, z);
      if (!seg) continue;
      const t = clamp(((p.x - seg.x0) * (seg.x1 - seg.x0) + (p.z - seg.z0) * (seg.z1 - seg.z0)) / (seg.len * seg.len), 0, 1);
      const h = seg.y0 + (seg.y1 - seg.y0) * t;
      if (p.y - h < 0.6 && h - p.y < 0.6) return seg;
    }
    return null;
  }

  // does the track end on side `end` of the rail against a block (a cart stops there)?
  railBlocked(seg, end) {
    const w = this.game.world;
    if (railLink(w, seg.x, seg.y, seg.z, end)) return false;
    return w.isSolid(seg.x + FACE_DIRS[end][0], seg.y + (seg.r.up === end ? 1 : 0), seg.z + FACE_DIRS[end][1]);
  }

  cartStep(h, input) {
    const w = this.game.world, p = this.pos, v = this.vel;
    let seg = this.railUnder();
    if (!seg) { this.onRail = false; this.freeStep(h); return; }
    this.onRail = true;
    let ux = (seg.x1 - seg.x0) / seg.len, uz = (seg.z1 - seg.z0) / seg.len;
    let t = clamp(((p.x - seg.x0) * ux + (p.z - seg.z0) * uz) / seg.len, 0, 1);
    // speed along the rail (+: towards its second end). A push mostly along the rail keeps all its speed.
    const mag = Math.hypot(v.x, v.z), dot = v.x * ux + v.z * uz;
    let s = Math.abs(dot) >= 0.5 * mag ? Math.sign(dot) * mag : dot;
    const r = seg.r;
    // down a slope
    if (r.up >= 0) s += (r.up === seg.b ? -1 : 1) * CART_SLOPE * h;
    if (r.powered) {
      if (!r.on) s = Math.abs(s) < 0.5 ? 0 : s * Math.pow(0.5, h * 20);   // switched off: brakes
      else if (Math.abs(s) > 0.15) s += Math.sign(s) * CART_BOOST * h;
      else {
        // a standing cart is sent off away from a block at one end
        const ba = this.railBlocked(seg, seg.a), bb = this.railBlocked(seg, seg.b);
        if (ba !== bb) s = ba ? 1.5 : -1.5;
      }
    }
    // the rider gets a standing cart going the way they look
    if (input && input.forward) {
      const lx = -Math.sin(this.game.player.yaw), lz = -Math.cos(this.game.player.yaw), dl = lx * ux + lz * uz;
      if (Math.abs(dl) > 0.25 && s * Math.sign(dl) < CART_PUSH_MAX) s = Math.sign(dl) * Math.min(CART_PUSH_MAX, s * Math.sign(dl) + CART_PUSH * h);
    }
    // rolling resistance: an empty cart soon stops, one with a rider rolls on and on (like the original)
    s *= Math.pow(this.rider ? 0.94 : 0.45, h);
    s = clamp(s, -CART_MAX, CART_MAX);
    // along the rail, and on from rail to rail
    let d = s * h;
    for (let k = 0; k < 6; k++) {
      const lim1 = this.railBlocked(seg, seg.b) ? 0.5 : 1, lim0 = this.railBlocked(seg, seg.a) ? 0.5 : 0;
      const tn = t + d / seg.len;
      if (tn > lim1 && lim1 < 1 && t <= lim1 + 1e-6) { t = lim1; s = 0; break; }
      if (tn < lim0 && lim0 > 0 && t >= lim0 - 1e-6) { t = lim0; s = 0; break; }
      if (tn >= 0 && tn <= 1) { t = tn; break; }
      const fwd = tn > 1, end = fwd ? seg.b : seg.a, rest = (fwd ? tn - 1 : -tn) * seg.len;
      const link = railLink(w, seg.x, seg.y, seg.z, end);
      if (!link) {
        // the track ends here: roll off it
        t = fwd ? 1 : 0;
        this.placeOn(seg, t);
        const dir = fwd ? 1 : -1;
        v.set(ux * s, (seg.y1 - seg.y0) / seg.len * s, uz * s);
        p.x += ux * dir * rest; p.z += uz * dir * rest;
        this.onRail = false;
        this.faceAlong(ux, uz, s, seg);
        return;
      }
      const ns = railSegment(w, link.x, link.y, link.z), enterA = ns.a === oppFace(end);
      seg = ns; ux = (seg.x1 - seg.x0) / seg.len; uz = (seg.z1 - seg.z0) / seg.len;
      t = enterA ? 0 : 1;
      s = enterA ? Math.abs(s) : -Math.abs(s);
      d = Math.sign(s) * rest;
      if (this.localRide && Math.abs(s) > 1.5) Sound.step('metal', 0.5);
    }
    this.placeOn(seg, t);
    v.set(ux * s, 0, uz * s);
    this.faceAlong(ux, uz, s, seg);
  }

  placeOn(seg, t) {
    this.pos.set(seg.x0 + (seg.x1 - seg.x0) * t, seg.y0 + (seg.y1 - seg.y0) * t, seg.z0 + (seg.z1 - seg.z0) * t);
  }

  // the cart's model lies along the rail (turned the way it goes), tipped up on a slope
  faceAlong(ux, uz, s, seg) {
    let a = Math.atan2(ux, uz);
    // keep facing the same way round when the motion reverses (or it's standing)
    if (Math.abs(angleDiff(this.yaw, a)) > Math.PI / 2) a += Math.PI;
    this.yaw = a;
    const rise = (seg.y1 - seg.y0) / seg.len;   // +: up towards the second end
    const fz = Math.cos(a) * uz + Math.sin(a) * ux;   // +1: the model's front points to the second end
    this.pitch = -Math.atan(rise * fz);
  }

  // off the rails (a cart) or flying (a boat): falls, slides to a stop on the ground
  freeStep(h) {
    const v = this.vel;
    v.y = Math.max(-40, v.y - GRAVITY * h);
    this.moveBox(v.x * h, v.y * h, v.z * h);
    const k = this.onGround ? Math.pow(0.02, h) : Math.pow(0.7, h);
    v.x *= k; v.z *= k;
    this.pitch *= Math.pow(0.01, h);
  }

  // the height of the water the hull sits in (null: none)
  waterLevel() {
    const w = this.game.world, p = this.pos;
    let best = null;
    for (const [ox, oz] of [[0, 0], [0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]]) {
      const x = Math.floor(p.x + ox), z = Math.floor(p.z + oz);
      for (let y = Math.floor(p.y + 0.7); y >= Math.floor(p.y - 0.5); y--) {
        const b = w.getBlock(x, y, z);
        if (!isWater(b)) continue;
        const top = y + (isWater(w.getBlock(x, y + 1, z)) ? 1 : Math.max(0.2, B_FAMT[b] / 9));
        if (best === null || top > best) best = top;
        break;
      }
    }
    return best;
  }

  boatStep(h, input) {
    const g = this.game, w = g.world, p = this.pos, v = this.vel;
    const level = this.waterLevel(), inWater = level !== null;
    this.inWater = inWater;
    // steering: A / D turn the boat (and the rider with it), W / S row
    const turn = input ? (input.left ? 1 : 0) - (input.right ? 1 : 0) : 0;
    const row = input ? (input.forward ? 1 : 0) - (input.back ? 1 : 0) : 0;
    this.yawVel += (turn * BOAT_TURN * (inWater ? 1 : 0.4) - this.yawVel) * Math.min(1, 6 * h);
    this.yaw += this.yawVel * h;
    if (this.localRide) g.player.yaw += this.yawVel * h;
    this.rowing = row !== 0 || turn !== 0;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const acc = inWater ? (row > 0 ? BOAT_ACC : BOAT_BACK) * row : this.onGround ? 1.4 * row : 0;
    v.x += fx * acc * h; v.z += fz * acc * h;
    if (inWater) {
      // flowing water carries it along
      const fl = fluidFlow(w, Math.floor(p.x), Math.floor(level - 0.5), Math.floor(p.z));
      if (fl) { v.x += fl[0] * 3 * h; v.z += fl[1] * 3 * h; }
      // float: the bottom of the hull just under the surface
      v.y += ((level - 0.06 - p.y) * 40 - v.y * 9) * h;
    } else v.y = Math.max(-40, v.y - GRAVITY * h);
    // drag; a boat drifts sideways much less than it glides forwards
    const k = inWater ? Math.exp(-BOAT_DRAG * h) : this.onGround ? Math.pow(0.02, h) : Math.pow(0.8, h);
    v.x *= k; v.z *= k;
    const side = v.x * fz - v.z * fx, ks = 1 - Math.exp(-3 * h);
    v.x -= fz * side * ks; v.z += fx * side * ks;
    this.moveBox(v.x * h, v.y * h, v.z * h);
    if (inWater) this.onGround = false;
  }

  // a host's copy of a vehicle a friend rides (or a friend's copy of the host's): eased towards where it was said to be
  follow(dt) {
    const f = Math.min(1, dt * 12);
    this.pos.lerp(this.netPos, f);
    if (this.pos.distanceToSquared(this.netPos) > 64) this.pos.copy(this.netPos);
    this.yaw += angleDiff(this.yaw, this.netYaw) * f;
    this.pitch += (this.netPitch - this.pitch) * f;
  }

  // ---------- damage ----------
  // a hit (dmg: the hit's damage): enough of them breaks it (at once in creative), dropping it unless in creative
  hit(dmg, creative) {
    if (this.removed) return;
    this.hurtT = 0.4;
    this.damage += 10 * Math.max(1, dmg);
    Sound.matSound(this.kind === 'boat' ? 'wood' : 'metal', 1, 0.7);
    if (creative || this.damage > 40) this.destroy(!creative);
  }

  destroy(drop) {
    if (this.removed) return;
    const g = this.game, p = this.pos;
    if (drop) g.spawnItem({ id: this.def.item, count: 1 }, p.x, p.y + 0.4, p.z);
    g.particles.burst(this.kind === 'boat' ? B.PLANKS : B.IRON_BLOCK, p.x - 0.5, p.y, p.z - 0.5, 14, lightBrightness(g.world, p.x, p.y + 0.5, p.z, g.sky.daylight));
    Sound.break(this.kind === 'boat' ? 'wood' : 'metal');
    this.mgr.remove(this);
  }

  // ---------- drawing ----------
  syncModel(dt) {
    const g = this.game, p = this.pos;
    this.root.position.set(p.x, p.y + (this.kind === 'minecart' ? 1 / 16 : 0), p.z);
    this.root.rotation.y = this.yaw;
    this.root.rotation.x = this.pitch;
    if (this.hurtT > 0) this.hurtT = Math.max(0, this.hurtT - dt);
    if (this.damage > 0) this.damage = Math.max(0, this.damage - dt * 3);   // (hits wear off slowly)
    // a hit rocks it
    this.root.rotation.z = this.hurtT > 0 ? Math.sin(this.hurtT * 40) * this.hurtT * 0.35 : 0;
    // the oars sweep while rowing
    if (this.oars.oarL) {
      if (this.rowing) this.rowT += dt * 7;
      const a = this.rowing ? this.rowT : 0;
      for (const [k, pv] of Object.entries(this.oars)) {
        const s = k === 'oarR' ? 1 : -1;
        pv.rotation.y = s * (0.35 + Math.sin(a) * 0.45);
        pv.rotation.x = 0.5 + Math.cos(a) * 0.25;
        pv.rotation.z = s * 0.25;
      }
      if (this.rowing && this.inWater) {
        this.splashT -= dt;
        if (this.splashT <= 0) { this.splashT = 0.9; if (p.distanceTo(g.player.pos) < 16) Sound.splashSmall(p.x, p.y, p.z); }
      }
    }
    const br = lightBrightness(g.world, p.x, p.y + 0.6, p.z, g.sky.daylight);
    const red = this.hurtT > 0.2;
    this.mat.color.setRGB(br, red ? br * 0.6 : br, red ? br * 0.6 : br);
  }
}

// ======================================================================
class VehicleManager {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.byNid = new Map();          // a friend's copies, by the host's id for them
    this.remote = !!(game.net && game.net.isClient);
    this.pushT = 0;
  }

  add(kind, x, y, z, yaw) {
    if (!VEHICLE_DEFS[kind]) return null;
    const v = new Vehicle(this, kind, x, y, z, yaw);
    this.list.push(v);
    return v;
  }

  remove(v) {
    const g = this.game;
    if (g.riding === v) g.dismount(true);
    const i = this.list.indexOf(v);
    if (i >= 0) this.list.splice(i, 1);
    if (v.nid !== undefined && this.remote) this.byNid.delete(v.nid);
    v.dispose();
  }

  // a spot near (x, y, z) where the vehicle's box doesn't overlap any block (a boat set down by the bank is moved
  // off it); the spot itself when there's none
  clearSpot(kind, x, y, z) {
    const w = this.game.world, d = VEHICLE_DEFS[kind], hw = d.w / 2;
    const free = (px, pz) => {
      for (let by = Math.floor(y); by <= Math.floor(y + d.h - 1e-7); by++)
        for (let bz = Math.floor(pz - hw); bz <= Math.floor(pz + hw - 1e-7); bz++)
          for (let bx = Math.floor(px - hw); bx <= Math.floor(px + hw - 1e-7); bx++) { const top = w.solidTop(bx, by, bz); if (top >= 0 && y < top) return false; }
      return true;
    };
    for (const r of [0, 0.18, 0.35]) for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      if (free(x + ox * r, z + oz * r)) return { x: x + ox * r, z: z + oz * r };
      if (!r) break;
    }
    return { x, z };
  }

  // a player set one down (a friend's game asks the host)
  place(kind, x, y, z, yaw) {
    if (kind === 'boat') ({ x, z } = this.clearSpot(kind, x, y, z));
    if (this.remote) { this.game.net.send({ t: 'vplace', k: kind, x: r2(x), y: r2(y), z: r2(z), yaw: r2(yaw) }); return true; }
    return !!this.add(kind, x, y, z, yaw);
  }

  // this game's player hit one
  hitBy(v, dmg, creative) {
    if (this.remote) { v.hurtT = 0.4; Sound.matSound(v.kind === 'boat' ? 'wood' : 'metal', 1, 0.7); this.game.net.send({ t: 'vhit', id: v.nid, dmg: r2(dmg) }); return; }
    v.hit(dmg, creative);
  }

  // the nearest vehicle along a ray (not `skip`, the one being ridden)
  raycast(o, d, maxDist, skip) {
    let best = null, bt = maxDist;
    for (const v of this.list) {
      if (v === skip || v.removed) continue;
      const hw = v.def.w / 2, p = v.pos;
      const t = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - hw, p.y, p.z - hw, p.x + hw, p.y + v.def.h, p.z + hw, bt);
      if (t >= 0 && t <= bt) { bt = t; best = v; }
    }
    return best ? { vehicle: best, dist: bt } : null;
  }

  // where a rider gets off: beside it on something to stand on (land first, then shallow water), else on top
  dismountSpot(v) {
    const w = this.game.world, p = v.pos;
    const fits = (x, y, z) => {
      for (let yy = Math.floor(y); yy <= Math.floor(y + P_H - 0.01); yy++)
        for (const [ox, oz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
          const b = w.getBlock(Math.floor(x + ox), yy, Math.floor(z + oz));
          if (b < 0 || B_SOLID[b] || isLava(b)) return false;
        }
      return true;
    };
    const side = -Math.sin(v.yaw + Math.PI / 2), sidez = -Math.cos(v.yaw + Math.PI / 2);
    const dirs = [[side, sidez], [-side, -sidez], [-Math.sin(v.yaw), -Math.cos(v.yaw)], [Math.sin(v.yaw), Math.cos(v.yaw)]];
    let wet = null;
    for (const dist of [1.1, 1.6]) for (const [dx, dz] of dirs) {
      const x = Math.floor(p.x + dx * dist) + 0.5, z = Math.floor(p.z + dz * dist) + 0.5;
      for (const dy of [0, 1, -1]) {
        const y = Math.floor(p.y + 0.3) + dy;
        const below = w.getBlock(Math.floor(x), y - 1, Math.floor(z));
        if (!fits(x, y, z)) continue;
        // (dry land: not the bottom of the pond the boat floats on)
        if (below > 0 && B_SOLID[below] && !isWater(w.getBlock(Math.floor(x), y, Math.floor(z)))) return { x, y: w.solidTop(Math.floor(x), y - 1, Math.floor(z)), z };
        if (!wet && isWater(below)) wet = { x, y, z };
      }
    }
    if (wet) return wet;
    return { x: p.x, y: p.y + v.def.h + 0.05, z: p.z };
  }

  // ---------- running them ----------
  // the vehicle this game's player rides, stepped before the camera follows it
  stepRidden(dt, input) {
    const v = this.game.riding;
    if (v && !v.removed) { v.step(dt, input); v.syncModel(dt); }
  }

  update(dt) {
    const g = this.game, ridden = g.riding;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      if (v.removed) continue;
      if (v === ridden) continue;   // (already stepped)
      // a friend's copy, or the host's copy of one a friend rides: shown where it was said to be
      if (this.remote || (v.rider && v.rider !== g.player)) { v.follow(dt); v.syncModel(dt); continue; }
      v.step(dt, null);
      if (!v.removed) v.syncModel(dt);
    }
    if (!this.remote) { this.bump(dt); this.pushes(dt); } else this.pushRemote(dt);
  }

  // two vehicles that run into each other: they don't overlap, and swap speed along the line between them
  bump(dt) {
    const L = this.list;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      const r = (a.def.w + b.def.w) / 2 * 0.95, dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r || Math.abs(a.pos.y - b.pos.y) > 0.6) continue;
      const d = Math.hypot(dx, dz) || 0.01;
      if (d >= r) continue;
      const nx = dx / d, nz = dz / d;
      const rv = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
      const am = !(a.rider && a.rider !== this.game.player), bm = !(b.rider && b.rider !== this.game.player);   // (a friend's ride moves in their game)
      if (rv < 0) {
        const k = rv * 0.9;
        if (am) { a.vel.x += nx * k; a.vel.z += nz * k; }
        if (bm) { b.vel.x -= nx * k; b.vel.z -= nz * k; }
      }
      const push = (r - d) * Math.min(1, dt * 8);
      if (am) { a.vel.x -= nx * push * 4; a.vel.z -= nz * push * 4; }
      if (bm) { b.vel.x += nx * push * 4; b.vel.z += nz * push * 4; }
    }
  }

  // players walking into a vehicle push it (and are held back a little)
  pushes(dt) {
    const g = this.game;
    if (g.state === 'dead') return;
    for (const pl of g.allPlayers()) {
      if (pl === g.player ? (g.riding || g.mode === 'spectator' || pl.flying) : (pl.riding || pl.mode === 'spectator' || !pl.alivePlayer)) continue;
      for (const v of this.list) {
        if (v.rider && v.rider !== g.player) continue;
        const k = this.overlap(v, pl);
        if (!k) continue;
        v.vel.x += k.x * dt * 30; v.vel.z += k.z * dt * 30;
        if (pl === g.player) pl.move(-k.x * dt * 2, 0, -k.z * dt * 2);
      }
    }
  }

  // how far player pl is pushed into vehicle v, as a push on the vehicle (null: not touching)
  overlap(v, pl) {
    const r = (v.def.w + P_W) / 2, dx = v.pos.x - pl.pos.x, dz = v.pos.z - pl.pos.z;
    if (Math.abs(dx) >= r || Math.abs(dz) >= r || pl.pos.y > v.pos.y + v.def.h || v.pos.y > pl.pos.y + P_H) return null;
    const d = Math.hypot(dx, dz) || 0.01;
    if (d >= r) return null;
    return { x: dx / d * (r - d), z: dz / d * (r - d) };
  }

  // a friend's game: walking into the host's vehicles asks the host to push them
  pushRemote(dt) {
    const g = this.game, pl = g.player;
    this.pushT -= dt;
    if (this.pushT > 0 || g.riding || g.state === 'dead' || g.mode === 'spectator' || pl.flying) return;
    for (const v of this.list) {
      if (v.rider !== null) continue;
      const k = this.overlap(v, pl);
      if (!k) continue;
      this.pushT = 0.1;
      g.net.send({ t: 'vpush', id: v.nid, v: [r2(k.x * 3), r2(k.z * 3)] });
      pl.move(-k.x * dt * 2, 0, -k.z * dt * 2);
    }
  }

  // ---------- saving ----------
  serialize() { return this.list.filter(v => !v.removed).map(v => v.toJSON()); }

  load(arr) {
    if (!Array.isArray(arr)) return;
    for (const o of arr) if (o && VEHICLE_DEFS[o.k] && [o.x, o.y, o.z].every(Number.isFinite)) this.add(o.k, o.x, o.y, o.z, +o.yaw || 0);
  }

  // ---------- multiplayer ----------
  // the host: rows for a snapshot [nid, kind, x, y, z, yaw, pitch, rider (-1 none, 0 the host, else a friend's id), hurt, rowing]
  netRows(net) {
    const g = this.game;
    return this.list.filter(v => !v.removed).map(v => [net.nid(v), VEHICLE_KINDS.indexOf(v.kind), r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.yaw), r2(v.pitch),
      v.rider === g.player ? 0 : v.rider ? v.rider.id : -1, v.hurtT > 0 ? 1 : 0, v.rowing ? 1 : 0]);
  }

  // a friend's game: mirror the host's vehicles (the one this player rides moves here, not by the host's word)
  applySnapshot(rows) {
    const g = this.game, seen = new Set();
    for (const r of rows) {
      const [nid, ki, x, y, z, yaw, pitch, rider, hurt, rowing] = r, kind = VEHICLE_KINDS[ki];
      if (!kind) continue;
      seen.add(nid);
      let v = this.byNid.get(nid);
      if (!v) { v = this.add(kind, x, y, z, yaw); v.nid = nid; this.byNid.set(nid, v); }
      if (v !== g.riding) {
        v.netPos.set(x, y, z); v.netYaw = yaw; v.netPitch = pitch;
        v.rowing = !!rowing;
        if (v.kind === 'boat') v.inWater = true;
      }
      v.rider = rider === -1 ? null : rider;
      if (hurt && v.hurtT <= 0) v.hurtT = 0.4;
    }
    for (const v of [...this.list]) if (!seen.has(v.nid)) this.remove(v);
  }

  // the host: a friend riding sends where their vehicle is
  riderState(rp, s) {
    const v = this.findNid(s[0]);
    if (!v || v.rider !== rp || !s.slice(1, 9).every(Number.isFinite)) return;
    v.netPos.set(s[1], s[2], s[3]); v.netYaw = s[4]; v.netPitch = s[5];
    v.vel.set(s[6], s[7], s[8]);
    v.rowing = !!s[9];
  }

  findNid(nid) { for (const v of this.list) if (v.nid === nid) return v; return null; }

  // the host: friend rp wants to get in. true: they did; 'busy': someone sits there; false: too far, gone, ...
  mountFor(rp, nid) {
    const v = this.findNid(nid);
    if (v && v.rider) return 'busy';
    if (!v || !rp.alivePlayer || rp.mode === 'spectator' || v.pos.distanceTo(rp.pos) > 7) return false;
    for (const o of this.list) if (o.rider === rp) o.rider = null;
    v.rider = rp; rp.riding = v;
    v.netPos.copy(v.pos); v.netYaw = v.yaw; v.netPitch = v.pitch;
    return true;
  }

  // the host: friend rp got off (s: the vehicle's last state)
  leaveFor(rp, nid, s) {
    const v = this.findNid(nid);
    if (rp.riding && rp.riding.rider === rp) rp.riding.rider = null;
    rp.riding = null;
    if (!v) return;
    if (v.rider === rp) v.rider = null;
    if (Array.isArray(s) && s.slice(0, 6).every(Number.isFinite) && v.pos.distanceTo(new THREE.Vector3(s[0], s[1], s[2])) < 8) {
      v.pos.set(s[0], s[1], s[2]); v.yaw = s[3]; v.vel.set(s[4], 0, s[5]);
    }
  }

  dispose() {
    for (const v of this.list) v.dispose();
    this.list = [];
    this.byNid.clear();
  }
}
