'use strict';
// ===== Item meshes, dropped item entities, particles =====

const _itemGeoCache = {};
const _iconTexCache = {};

// Cube geometry for a block with per-face shading in vertex colours
function blockItemGeometry(id) {
  if (_itemGeoCache[id]) return _itemGeoCache[id];
  const r = B_RENDER[id];
  let g;
  if (r === R_CROSS || r === R_TORCH || r === R_WTORCH || r === R_CROP || r === R_DOOR || r === R_FIRE || r === R_PORTAL || r === R_PANE || BLOCKS[id].rail || BLOCKS[id].ladder) {
    g = null; // rendered as flat icon
  } else {
    g = new THREE.BoxGeometry(1, 1, 1);
    // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 verts each) — same as our tiles
    const uv = g.attributes.uv, colors = [];
    const shades = [0.62, 0.62, 1, 0.5, 0.82, 0.82];
    for (let f = 0; f < 6; f++) {
      const t = tileUV(B_FACES[id][f]);
      for (let v = 0; v < 4; v++) {
        const k = f * 4 + v;
        uv.setXY(k, t.u0 + uv.getX(k) * (t.u1 - t.u0), t.v0 + uv.getY(k) * (t.v1 - t.v0));
        colors.push(shades[f], shades[f], shades[f]);
      }
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  _itemGeoCache[id] = g;
  return g;
}

function iconTexture(id) {
  if (_iconTexCache[id]) return _iconTexCache[id];
  let canvas;
  if (isBlockId(id)) {
    canvas = document.createElement('canvas'); canvas.width = canvas.height = 16;
    canvas.getContext('2d').putImageData(new ImageData(Tex.data[B_FACES[id][0]], 16, 16), 0, 0);
  } else canvas = ICON_CANVAS[id];
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  _iconTexCache[id] = tex;
  return tex;
}

// Returns a THREE.Object3D representing an item (block cube or flat sprite)
function makeItemMesh(id, atlasTex) {
  const geo = isBlockId(id) ? blockItemGeometry(id) : null;
  if (geo) {
    const mat = new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true, alphaTest: 0.5 });
    return new THREE.Mesh(geo, mat);
  }
  const mat = new THREE.MeshBasicMaterial({ map: iconTexture(id), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.userData.flat = true;
  return m;
}

// an item's icon as a solid one pixel thick, in the icon's own plane (1 across, x right, y up), coloured and shaded per face
const _solidGeoCache = {};
function solidItemGeometry(id) {
  if (_solidGeoCache[id]) return _solidGeoCache[id];
  const N = 16, px = ICON_CANVAS[id].getContext('2d').getImageData(0, 0, N, N).data, s = 1 / N, pos = [], col = [], idx = [];
  const solid = (x, y) => x >= 0 && y >= 0 && x < N && y < N && px[(y * N + x) * 4 + 3] > 127;
  const quad = (c, shade, ...v) => {
    const b = pos.length / 3;
    for (const p of v) { pos.push(p[0], p[1], p[2]); col.push(c[0] * shade, c[1] * shade, c[2] * shade); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!solid(x, y)) continue;
    const i = (y * N + x) * 4, c = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    const l = x * s - 0.5, r = l + s, t = 0.5 - y * s, b = t - s, f = s / 2, k = -f;
    quad(c, 0.9, [l, b, f], [r, b, f], [r, t, f], [l, t, f]);
    quad(c, 0.9, [r, b, k], [l, b, k], [l, t, k], [r, t, k]);
    if (!solid(x, y - 1)) quad(c, 1, [l, t, f], [r, t, f], [r, t, k], [l, t, k]);
    if (!solid(x, y + 1)) quad(c, 0.55, [l, b, k], [r, b, k], [r, b, f], [l, b, f]);
    if (!solid(x - 1, y)) quad(c, 0.72, [l, b, k], [l, b, f], [l, t, f], [l, t, k]);
    if (!solid(x + 1, y)) quad(c, 0.72, [r, b, f], [r, b, k], [r, t, k], [r, t, f]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return (_solidGeoCache[id] = g);
}

// how a tool is held, by its icon: x, y: the point of the icon (in pixels) the fist closes on; dir: which way the tool runs
// from there in the icon (degrees); size: of the whole icon, in blocks; tilt: how far above straight ahead it points with the
// arm hanging down; flip: turned over, so the edge faces down
const TOOL_HOLD = {
  sword: { x: 4, y: 11.5, dir: 45, size: 0.9 }, pickaxe: { x: 3.5, y: 11, dir: 45, size: 0.9 }, shovel: { x: 3.5, y: 11, dir: 45, size: 0.9 },
  axe: { x: 3.5, y: 11, dir: 45, size: 0.9, flip: true }, hoe: { x: 3.5, y: 12, dir: 45, size: 0.9, flip: true },
  rod: { x: 3.5, y: 12, dir: 45, size: 0.95 }, stick: { x: 4, y: 11.5, dir: 45, size: 0.7 }, bone: { x: 4.5, y: 10.5, dir: 45, size: 0.7 },
  bow: { x: 3.3, y: 4.7, dir: 135, size: 0.85, tilt: -8 }, shears: { x: 8, y: 10.5, dir: 90, size: 0.5 },
};
// a tool to put in a fist: a mesh whose origin is the middle of the fist, +Z ahead and +Y up the arm (null: not held like a tool)
function makeToolInHand(id) {
  const h = ITEMS[id] && TOOL_HOLD[ITEMS[id].icon];
  if (!h) return null;
  const m = new THREE.Mesh(solidItemGeometry(id), new THREE.MeshBasicMaterial({ vertexColors: true }));
  const rad = Math.PI / 180, d = h.dir * rad, tilt = (h.tilt === undefined ? 20 : h.tilt) * rad, axis = (x, y, z, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), a);
  m.quaternion.copy(axis(0, 1, 0, -Math.PI / 2)).multiply(axis(0, 0, 1, tilt - d));
  if (h.flip) m.quaternion.multiply(axis(Math.cos(d), Math.sin(d), 0, Math.PI));
  m.scale.setScalar(h.size);
  m.position.set(0.5 - h.x / 16, h.y / 16 - 0.5, 0).multiplyScalar(h.size).applyQuaternion(m.quaternion);
  return m;
}

// the least light anything gets (more in the Nether, where the dark is never total)
let WORLD_AMBIENT = 0.06;
function lightBrightness(world, x, y, z, daylight) {
  const l = world.getLight(Math.floor(x), Math.floor(y), Math.floor(z));
  if (x <= END_EDGE) daylight = END_LIGHT;   // the End's sky light never changes
  const sky = Math.pow(0.8, 15 - (l >> 4)) * daylight;
  const blk = (l & 15) ? Math.pow(0.8, 15 - (l & 15)) : 0;
  return Math.max(WORLD_AMBIENT, sky, blk);
}

class ItemEntity {
  constructor(game, stack, x, y, z, vx, vy, vz) {
    this.game = game;
    this.stack = stack;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3(vx || 0, vy || 0, vz || 0);
    this.age = 0;
    this.pickupDelay = 0.6;
    this.mesh = makeItemMesh(stack.id, game.atlasTex);
    const s = this.mesh.userData.flat ? 0.4 : 0.26;
    this.mesh.scale.setScalar(s);
    this.halfH = s / 2;
    this.spin = Math.random() * Math.PI * 2;
    game.scene.add(this.mesh);
  }

  update(dt) {
    const g = this.game, w = g.world;
    if (this.removed) return false;
    this.age += dt;
    const p = this.pos, v = this.vel;
    // chunk not loaded (far away): freeze instead of colliding with "solid" unknown space
    if (!w.getChunk(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4)) return this.age < 300;
    if (p.y < -40) return false;   // fell into the End's void
    const inWater = isWater(w.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)));
    v.y -= (inWater ? 4 : 20) * dt;
    if (inWater) {
      v.y = Math.max(v.y, -1.5);
      // items float along with flowing water
      const fl = fluidFlow(w, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
      if (fl) { v.x += (fl[0] * 2.2 - v.x) * Math.min(1, dt * 3); v.z += (fl[1] * 2.2 - v.z) * Math.min(1, dt * 3); }
    }
    // simple axis collision with a point box
    const nx = p.x + v.x * dt;
    if (w.isSolid(Math.floor(nx), Math.floor(p.y), Math.floor(p.z))) v.x = 0; else p.x = nx;
    const nz = p.z + v.z * dt;
    if (w.isSolid(Math.floor(p.x), Math.floor(p.y), Math.floor(nz))) v.z = 0; else p.z = nz;
    const ny = p.y + v.y * dt;
    if (v.y < 0 && w.isSolid(Math.floor(p.x), Math.floor(ny - 0.01), Math.floor(p.z))) {
      p.y = Math.floor(ny - 0.01) + 1; v.y = 0; v.x *= 0.5; v.z *= 0.5;
    } else if (v.y > 0 && w.isSolid(Math.floor(p.x), Math.floor(ny + 0.25), Math.floor(p.z))) v.y = 0;
    else p.y = ny;
    // stuck inside a block -> push up
    if (w.isSolid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))) p.y = Math.floor(p.y) + 1.01;
    v.x *= Math.pow(0.1, dt); v.z *= Math.pow(0.1, dt);

    // pickup / magnet: the nearest player who can take it (LAN friends included)
    if (this.age > this.pickupDelay) {
      const pl = g.player;
      let who = null, best = 2.4, dx = 0, dy = 0, dz = 0;
      const consider = q => {
        const ex = q.pos.x - p.x, ey = q.pos.y + 0.8 - p.y, ez = q.pos.z - p.z;
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (d < best) { best = d; who = q; dx = ex; dy = ey; dz = ez; }
      };
      if (pl.health > 0 && g.state !== 'dead' && g.mode !== 'spectator') consider(pl);
      if (g.net && g.net.isHost) for (const rp of g.net.remotes.values()) if (rp.canTake(this.stack.id)) consider(rp);
      if (who && best < 1.0) {
        if (this.forge && g.bw) g.bw.shareForge(this, who);
        if (who !== pl) { g.net.give(who, this.stack); return false; }
        const left = g.inventory.addStack(this.stack);
        if (left < this.stack.count) Sound.pop();
        if (left <= 0) return false;
        this.stack.count = left;
      } else if (who) {
        const f = Math.min(1, dt * 10) / best;
        p.x += dx * f * 0.6; p.y += dy * f * 0.6; p.z += dz * f * 0.6;
      }
    }
    if (this.age > 300) return false;

    // visuals
    this.spin += dt * 1.6;
    const bob = Math.sin(this.age * 2.5) * 0.06;
    this.mesh.position.set(p.x, p.y + this.halfH + 0.06 + bob, p.z);
    this.mesh.rotation.y = this.spin;
    const br = lightBrightness(w, p.x, p.y + 0.3, p.z, g.sky.daylight);
    this.mesh.material.color.setRGB(br, br, br);
    return true;
  }

  dispose() {
    this.game.scene.remove(this.mesh);
    this.mesh.material.dispose();
    if (this.mesh.userData.flat) this.mesh.geometry.dispose();
  }
}

class Particles {
  constructor(scene, size) {
    this.max = size ? 600 : 800;
    this.list = [];
    this.geo = new THREE.BufferGeometry();
    this.posArr = new Float32Array(this.max * 3);
    this.colArr = new Float32Array(this.max * 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colArr, 3));
    this.mat = new THREE.PointsMaterial({ size: size || 0.11, vertexColors: true, sizeAttenuation: true });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  // spawn pieces of a block's texture
  burst(id, x, y, z, count, brightness, spread) {
    const tile = Tex.data[B_FACES[id] ? B_FACES[id][0] : 0];
    for (let i = 0; i < count; i++) {
      if (this.list.length >= this.max) this.list.shift();
      let r = 128, g = 128, b = 128;
      for (let tries = 0; tries < 8; tries++) {
        const k = ((Math.random() * 16 | 0) * 16 + (Math.random() * 16 | 0)) * 4;
        if (tile[k + 3] > 100) { r = tile[k]; g = tile[k + 1]; b = tile[k + 2]; break; }
      }
      const s = spread === undefined ? 0.8 : spread;
      this.list.push({
        x: x + 0.5 + (Math.random() - 0.5) * s, y: y + 0.5 + (Math.random() - 0.5) * s, z: z + 0.5 + (Math.random() - 0.5) * s,
        vx: (Math.random() - 0.5) * 4, vy: Math.random() * 4 + 1, vz: (Math.random() - 0.5) * 4,
        life: 0.5 + Math.random() * 0.6,
        r: r / 255 * brightness, g: g / 255 * brightness, b: b / 255 * brightness,
      });
    }
  }

  // single coloured particle (smoke, flames, crits); grav < 0 rises
  emit(x, y, z, r, g, b, vx, vy, vz, life, grav) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ x, y, z, vx, vy, vz, life, r, g, b, grav, free: true });
  }

  update(dt, world) {
    const L = this.list;
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= (p.grav === undefined ? 18 : p.grav) * dt;
      const ny = p.y + p.vy * dt;
      if (!p.free && world.isSolid(Math.floor(p.x), Math.floor(ny), Math.floor(p.z))) { p.vy = 0; p.vx *= 0.6; p.vz *= 0.6; }
      else p.y = ny;
      if (p.free) { p.vx *= 1 - Math.min(1, dt * 2); p.vz *= 1 - Math.min(1, dt * 2); }
      p.x += p.vx * dt; p.z += p.vz * dt;
      L[n++] = p;
      const k = (n - 1) * 3;
      this.posArr[k] = p.x; this.posArr[k + 1] = p.y; this.posArr[k + 2] = p.z;
      this.colArr[k] = p.r; this.colArr[k + 1] = p.g; this.colArr[k + 2] = p.b;
    }
    L.length = n;
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  clear() { this.list.length = 0; this.geo.setDrawRange(0, 0); }
}
