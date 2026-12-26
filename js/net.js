'use strict';
// ===== LAN multiplayer =====
// The host's game owns the world. Terrain comes from the shared seed; block changes, mobs, dropped
// items, arrows, TNT, furnaces and the time of day are decided by the host and streamed to friends.
// A friend's game simulates only its own player and sends its actions (block edits, attacks, dropped
// items, arrows...) to the host.
// Two ways to carry the messages:
//  - LAN server (server.js): a relay on the host's computer, no internet needed
//  - room code (any web page, even a static one): browsers talk directly over WebRTC. The free PeerJS
//    cloud server only introduces them; the host's game does the relay's routing itself.

const NET_VERSION = 12;   // 3: PvP; 4: chests, beds, experience, enchanting, trading, fishing, new mobs, flowing fluids; 5: the Nether; 6: the End; 7: deserts, mines, caves; 8: minecarts, boats; 9: mega TNT; 10: the pistol; 11: the shield; 12: templates (Bed Wars)
const NET_MODES = { s: 'survival', c: 'creative', x: 'spectator' };
const netMode = m => (m === 'creative' ? 'c' : m === 'spectator' ? 'x' : 's');
const SNAP_HZ = 15, STATE_HZ = 20;
const NET_VIEW = 80;        // entities are sent to a friend within this distance
const REMOTE_CHUNK_R = 5;   // chunks the host keeps loaded (and simulated) around each friend
const r2 = v => Math.round(v * 100) / 100;
const PVP_REACH = 7;        // the host accepts a friend's melee hit up to this far (reach 3 + lag)
const PVP_COOL = 0.45;      // a player can be hit again after this long (their invulnerability window)

function lanUrl() {
  // only pages served by server.js have the LAN relay (it marks them); anywhere else: room codes
  if (!window.CUBE_LAN_SERVER || location.protocol !== 'http:') return null;
  return 'ws://' + location.host + '/ws';
}

// what the LAN server says about the game open on it (null: no server here)
async function lanStatus() {
  if (!lanUrl()) return null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('/status', { cache: 'no-store', signal: ctl.signal });
    clearTimeout(t);
    const j = await r.json();
    return j && j.game === 'cube-frontier' ? j : null;
  } catch (e) { return null; }
}

function cleanName(s) {
  s = String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return s || '플레이어';
}

// ======================================================================
// Other players' bodies: a simple blocky explorer with a name tag
// explorer outfits: jacket, trousers, hair, backpack
const AVATAR_LOOKS = [
  { shirt: 0xd08a2e, pants: 0x4b5320, hair: 0x2a1c12, pack: 0x7a4a26 },
  { shirt: 0xb8423a, pants: 0x3b3b46, hair: 0xd8b25a, pack: 0x5a6a3a },
  { shirt: 0x6a4fb3, pants: 0x5a4632, hair: 0x1c1c1c, pack: 0x8a6a3a },
  { shirt: 0xe0c040, pants: 0x34406b, hair: 0x8a4a22, pack: 0x6a3a2a },
  { shirt: 0xb03060, pants: 0x2f3a4a, hair: 0x4a2f1b, pack: 0x4a5a6a },
  { shirt: 0x3a8a5a, pants: 0x6a5a4a, hair: 0xe8e0d0, pack: 0x8a4a22 },
];
const AVATAR_PX = 1.8 / 32;

function avatarBox(w, h, d, hex, ox, oy, oz) {
  const g = new THREE.BoxGeometry(w * AVATAR_PX, h * AVATAR_PX, d * AVATAR_PX);
  g.translate(ox * AVATAR_PX, oy * AVATAR_PX, oz * AVATAR_PX);
  const c = new THREE.Color(hex), cols = [];
  const shade = [0.78, 0.78, 1, 0.55, 0.9, 0.68];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) cols.push(c.r * shade[f], c.g * shade[f], c.b * shade[f]);
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return g;
}

class PlayerAvatar {
  constructor(game, name) {
    this.game = game; this.name = name;
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const look = AVATAR_LOOKS[h % AVATAR_LOOKS.length], skin = 0xe0ac85;
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const mk = (parent, geo) => { const m = new THREE.Mesh(geo, this.mat); parent.add(m); return m; };
    const pivot = (parent, x, y, z) => { const p = new THREE.Group(); p.position.set(x * AVATAR_PX, y * AVATAR_PX, z * AVATAR_PX); parent.add(p); return p; };
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    // legs (hip at 12 px), body, arms (shoulder at 22 px), head (neck at 24 px); +Z is the front
    this.legL = pivot(this.body, 2, 12, 0); mk(this.legL, avatarBox(4, 10, 4, look.pants, 0, -5, 0)); mk(this.legL, avatarBox(4.1, 2, 4.1, 0x2b2b2b, 0, -11, 0));
    this.legR = pivot(this.body, -2, 12, 0); mk(this.legR, avatarBox(4, 10, 4, look.pants, 0, -5, 0)); mk(this.legR, avatarBox(4.1, 2, 4.1, 0x2b2b2b, 0, -11, 0));
    mk(this.body, avatarBox(8, 12, 4, look.shirt, 0, 18, 0));
    mk(this.body, avatarBox(6, 8, 3, look.pack, 0, 18.5, -3.4));            // backpack
    mk(this.body, avatarBox(8.2, 1.2, 4.2, 0x3a2a1a, 0, 13.4, 0));           // belt
    this.armL = pivot(this.body, 6, 22, 0); mk(this.armL, avatarBox(4, 4, 4, look.shirt, 0, 0, 0)); mk(this.armL, avatarBox(4, 8, 4, skin, 0, -6, 0));
    this.armR = pivot(this.body, -6, 22, 0); mk(this.armR, avatarBox(4, 4, 4, look.shirt, 0, 0, 0)); mk(this.armR, avatarBox(4, 8, 4, skin, 0, -6, 0));
    this.head = pivot(this.body, 0, 24, 0);
    mk(this.head, avatarBox(8, 8, 8, skin, 0, 4, 0));
    mk(this.head, avatarBox(8.5, 2.4, 8.5, look.hair, 0, 7.4, 0));
    mk(this.head, avatarBox(8.5, 6, 1.4, look.hair, 0, 5, -3.8));
    for (const s of [1, -1]) mk(this.head, avatarBox(1.2, 1.4, 0.3, 0x221a14, s * 1.8, 3.8, 4.05));
    mk(this.head, avatarBox(3, 0.6, 0.3, 0x9a5a4a, 0, 1.6, 4.05));
    this.handHolder = pivot(this.armR, 0, -9, 1.5);
    this.heldId = 0; this.heldMesh = null;
    this.kick = 0;   // the recoil of their pistol: 1 at a shot, back to 0
    this.reloading = false; this.reloadT = -1;   // seconds into reloading it (-1: not)
    this.offMesh = null;   // the shield on their left arm
    this.blocking = false; this.guard = 0; this.shieldKick = 0;   // their shield held up (guard: 0 carried .. 1 up), a hit landing on it
    // name tag
    const cv = this.tagCanvas = document.createElement('canvas'), ctx = cv.getContext('2d');
    ctx.font = 'bold 40px sans-serif';
    const tw = Math.ceil(ctx.measureText(name).width) + 24;
    cv.width = tw; cv.height = 56;
    this.team = -1;   // in Bed Wars: 0 or 1 (setTeam)
    this.drawTag('#fff');
    this.tagTex = new THREE.CanvasTexture(cv);
    this.tagMat = new THREE.SpriteMaterial({ map: this.tagTex, depthTest: false, transparent: true });
    this.tag = new THREE.Sprite(this.tagMat);
    this.tag.scale.set(tw / 56 * 0.28, 0.28, 1);
    this.tag.position.y = 2.15;
    this.tag.renderOrder = 5;
    this.root.add(this.tag);
    game.scene.add(this.root);
    this.pos = new THREE.Vector3(); this.target = new THREE.Vector3();
    this.yaw = 0; this.tYaw = 0; this.pitch = 0;
    this.walk = 0; this.walkAmt = 0; this.swingT = 0; this.hurtT = 0; this.dead = false; this.deadT = 0;
    this.placed = false;
    this.armorKey = ''; this.armorMeshes = [];
    this.spectator = false; this.creative = false;
    this.hitCool = 0;   // PvP: time until this player can be hit again
    this.sleeping = false;
    this.riding = false;            // sitting in a minecart or a boat
    this.hookPos = null; this.hookMesh = null; this.hookLine = null;   // their fishing bobber
  }

  drawTag(color) {
    const cv = this.tagCanvas, ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, 56);
    ctx.font = 'bold 40px sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, cv.width, 56);
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(this.name, 12, 30);
  }

  // Bed Wars: the name and the leather armour in the team's colour
  setTeam(tm) {
    if (tm === this.team) return;
    this.team = tm;
    this.drawTag(BW_TEAMS[tm] ? BW_TEAMS[tm].css : '#fff');
    this.tagTex.needsUpdate = true;
    const ids = this.armorKey ? this.armorKey.split(',').map(Number) : null;
    this.armorKey = '';
    if (ids) this.setArmor(ids);
  }

  // a copy of this player's fishing bobber, with the line from their hand
  setHook(h) {
    if (!h) {
      if (this.hookMesh) { this.game.scene.remove(this.hookMesh); this.game.scene.remove(this.hookLine); this.hookMesh.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); this.hookLine.geometry.dispose(); this.hookLine.material.dispose(); }
      this.hookMesh = this.hookLine = this.hookPos = null;
      return;
    }
    if (!this.hookMesh) { this.hookMesh = makeBobberMesh(); this.hookLine = makeLine(); this.game.scene.add(this.hookMesh); this.game.scene.add(this.hookLine); }
    this.hookPos = h;
  }

  // can this player be hurt? (creative and spectator players are invulnerable)
  get vulnerable() { return this.placed && !this.dead && !this.spectator && !this.creative; }

  // does their shield stop something from (at.x, at.z)?
  shields(at) { return this.blocking && inFront(this.pos, this.tYaw, at); }

  // o: {x,y,z,yaw,pitch,held,swing,hurt,dead,spec,crea,armor,reload,block,off,invis}
  setState(o) {
    this.target.set(o.x, o.y, o.z);
    if (!this.placed) { this.pos.copy(this.target); this.yaw = o.yaw; this.placed = true; }
    this.tYaw = o.yaw; this.pitch = o.pitch;
    if (o.swing && this.swingT <= 0) this.swingT = 0.3;
    if (o.hurt) this.hurtT = Math.max(this.hurtT, 0.15);
    this.dead = !!o.dead;
    this.spectator = !!o.spec;   // spectators are invisible to everyone else
    this.creative = !!o.crea;
    this.invis = !!o.invis;      // (an invisibility potion: they can still be hit)
    this.sleeping = !!o.sleep;
    this.riding = !!o.ride;
    if (!o.reload) this.reloadT = -1; else if (!this.reloading) this.reloadT = 0;
    this.reloading = !!o.reload;
    this.blocking = !!o.block;
    if (!!o.off !== !!this.offMesh) this.setOff(!!o.off);
    this.setHook(o.hook || null);
    if (o.held !== this.heldId) this.setHeld(o.held || 0);
    if (o.armor) this.setArmor(o.armor);
  }

  // worn armour: boxes a little bigger than the body parts, in the material's colour
  setArmor(ids) {
    const key = ids.join(',');
    if (key === this.armorKey) return;
    this.armorKey = key;
    for (const m of this.armorMeshes) { m.parent.remove(m); m.geometry.dispose(); }
    this.armorMeshes = [];
    const add = (parent, geo) => { const m = new THREE.Mesh(geo, this.mat); parent.add(m); this.armorMeshes.push(m); };
    ids.forEach((id, slot) => {
      const a = id && ITEMS[id] && ITEMS[id].armor;
      if (!a) return;
      const c = ARMOR_MATS[a.mat].color, hex = a.mat === 0 && BW_TEAMS[this.team] ? BW_TEAMS[this.team].hex : (c[0] << 16) | (c[1] << 8) | c[2];
      if (slot === 0) add(this.head, avatarBox(9.2, 4.2, 9.2, hex, 0, 7, 0));
      else if (slot === 1) {
        add(this.body, avatarBox(8.8, 12.4, 4.8, hex, 0, 18, 0));
        for (const arm of [this.armL, this.armR]) add(arm, avatarBox(4.8, 5, 4.8, hex, 0, -0.5, 0));
      } else if (slot === 2) {
        add(this.body, avatarBox(8.8, 2.6, 4.8, hex, 0, 13, 0));
        for (const leg of [this.legL, this.legR]) add(leg, avatarBox(4.6, 8, 4.6, hex, 0, -4, 0));
      } else for (const leg of [this.legL, this.legR]) add(leg, avatarBox(4.6, 4, 4.6, hex, 0, -10, 0));
    });
  }

  setOff(on) {
    if (this.offMesh) { this.armL.remove(this.offMesh); this.offMesh.material.dispose(); this.offMesh = null; }
    if (on) this.armL.add(this.offMesh = makeShieldMesh());
  }

  setHeld(id) {
    this.heldId = id;
    if (this.heldMesh) { this.heldMesh.parent.remove(this.heldMesh); this.heldMesh.material.dispose(); if (this.heldMesh.userData.flat) this.heldMesh.geometry.dispose(); this.heldMesh = null; }
    if (!id || !ITEMS[id]) return;
    if (id === I.SHIELD) { this.armR.add(this.heldMesh = makeShieldMesh()); return; }   // (placed by update)
    const tool = id === I.PISTOL ? null : makeToolInHand(id), m = id === I.PISTOL ? makeGunMesh() : tool || makeItemMesh(id, this.game.atlasTex);
    // the pistol's barrel goes on along the arm
    if (id === I.PISTOL) { m.scale.setScalar(0.42); m.rotation.set(-Math.PI / 2, 0, Math.PI); m.position.set(0, -0.12, 0.1); }
    else if (tool) m.position.z -= 1.5 * AVATAR_PX;   // gripped: right in the fist, not in front of it
    else if (m.userData.flat) { m.scale.setScalar(0.45); m.rotation.set(0, Math.PI / 2, Math.PI / 4); m.position.set(0, 0, 0.12); }
    else { m.scale.setScalar(0.24); m.position.set(0, 0, 0.08); }
    this.heldMesh = m;
    this.handHolder.add(m);
  }

  update(dt) {
    const prev = this.pos.clone();
    this.pos.lerp(this.target, Math.min(1, dt * 14));
    if (this.pos.distanceToSquared(this.target) > 100) this.pos.copy(this.target);
    this.yaw += angleDiff(this.yaw, this.tYaw) * Math.min(1, dt * 14);
    const sp = dt > 0 ? Math.hypot(this.pos.x - prev.x, this.pos.z - prev.z) / dt : 0;
    this.walkAmt += (Math.min(1, sp / 4) - this.walkAmt) * Math.min(1, dt * 10);
    this.walk += sp * dt * 2.6;
    const sw = this.riding ? 0 : Math.sin(this.walk) * 0.9 * this.walkAmt;
    this.legL.rotation.x = sw; this.legR.rotation.x = -sw;
    // seated: legs out in front, a little apart
    if (this.riding) { this.legL.rotation.x = this.legR.rotation.x = -Math.PI / 2 + 0.1; this.legL.rotation.z = -0.12; this.legR.rotation.z = 0.12; }
    else this.legL.rotation.z = this.legR.rotation.z = 0;
    this.armL.rotation.x = this.riding ? -0.4 : -sw * 0.8;
    let ar = this.riding ? -0.4 : sw * 0.8;
    if (this.swingT > 0) { this.swingT -= dt; ar = -Math.sin((1 - this.swingT / 0.3) * Math.PI) * 1.4; }
    this.armR.rotation.x = this.heldId && this.swingT <= 0 ? ar * 0.6 - 0.3 : ar;
    // a pistol is held out where they look, and jumps at a shot
    this.kick = Math.max(0, this.kick - dt * 5);
    this.armL.rotation.z = 0;
    if (this.reloadT >= 0) {
      const was = this.reloadT;
      this.reloadT += dt;
      reloadSounds(was / GUN_RELOAD, this.reloadT / GUN_RELOAD, this.pos.x, this.pos.y + 1.2, this.pos.z);
      if (this.reloadT >= GUN_RELOAD) this.reloadT = -1;
    }
    if (this.heldId === I.PISTOL && !this.sleeping) {
      // (reloading: it comes down a little, and the left hand goes to it, to the belt and back with a new magazine)
      const p = this.reloadT < 0 ? -1 : this.reloadT / GUN_RELOAD, reach = reloadReach(p);
      this.armR.rotation.x = -Math.PI / 2 - this.pitch - 0.35 * this.kick + 0.4 * reloadTurn(p);
      this.armL.rotation.x += (this.armR.rotation.x + 0.12 - this.armL.rotation.x) * reach;
      this.armL.rotation.z = -0.6 * reach;
      poseGun(this.heldMesh, this.kick, false, p);
    }
    // a shield is held up in front, where they look
    this.guard += ((this.blocking ? 1 : 0) - this.guard) * Math.min(1, dt * 14);
    this.shieldKick = Math.max(0, this.shieldKick - dt * 6);
    this.armR.rotation.z = 0;
    const main = this.heldId === I.SHIELD;
    if (main) poseShieldArm(this.heldMesh, this.armR, -1, this.guard, this.pitch, this.shieldKick);
    if (this.offMesh) poseShieldArm(this.offMesh, this.armL, 1, main ? 0 : this.guard, this.pitch, main ? 0 : this.shieldKick);
    this.head.rotation.x = -this.pitch;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw + Math.PI;
    if (this.dead) { this.deadT = Math.min(1, this.deadT + dt * 2); } else this.deadT = 0;
    this.body.rotation.z = this.deadT * Math.PI / 2;
    // lying in bed
    this.body.rotation.x = this.sleeping ? -Math.PI / 2 : 0;
    this.body.position.y = this.sleeping ? 0.1 : 0;
    if (this.hookMesh && this.hookPos) {
      const hp = this.hookPos;
      this.hookMesh.position.set(hp[0], hp[1], hp[2]);
      const tip = new THREE.Vector3();
      // from the tip of the rod
      if (this.heldId === I.FISHING_ROD && this.heldMesh) { this.heldMesh.updateWorldMatrix(true, false); tip.set(14 / 16 - 0.5, 0.5 - 1.5 / 16, 0).applyMatrix4(this.heldMesh.matrixWorld); }
      else this.handHolder.getWorldPosition(tip);
      setLine(this.hookLine, tip, new THREE.Vector3(hp[0], hp[1] + 0.2, hp[2]));
    }
    this.body.visible = this.deadT < 1;
    this.tag.visible = !this.dead;
    this.root.visible = !this.spectator && !this.invis;
    if (this.hurtT > 0) this.hurtT -= dt;
    if (this.hitCool > 0) this.hitCool -= dt;
    const br = lightBrightness(this.game.world, this.pos.x, this.pos.y + 1.2, this.pos.z, this.game.sky.daylight);
    const red = this.hurtT > 0 || this.dead;
    this.mat.color.setRGB(br, red ? br * 0.4 : br, red ? br * 0.4 : br);
    if (this.heldMesh) this.heldMesh.material.color.setRGB(br, br, br);
    if (this.offMesh) this.offMesh.material.color.setRGB(br, br, br);
  }

  dispose() {
    this.setHeld(0);
    this.setOff(false);
    this.setHook(null);
    this.game.scene.remove(this.root);
    this.root.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    this.mat.dispose(); this.tagMat.dispose(); this.tagTex.dispose();
  }
}

// ======================================================================
// Copies of the host's entities on a friend's screen
class ItemProxy {
  // scale: something flying, drawn facing the camera: a fireball of that size (trailing flames), the dragon's breath
  // (purple), an X더의 눈 (sparkling); or, for the dragon's breath with a scale of 2 or more, a lingering cloud
  // of that radius on the ground
  constructor(game, id, x, y, z, scale) {
    this.game = game;
    this.pos = new THREE.Vector3(x, y, z); this.target = this.pos.clone();
    if (scale) {
      this.kind = id === I.DRAGON_BREATH ? (scale >= 2 ? 'cloud' : 'breath') : id === I.ENDER_EYE ? 'eye' : 'fire';
      this.fireball = this.kind === 'fire'; this.radius = scale * 0.6; this.scale = scale;
      if (this.kind === 'cloud') { this.mesh = new THREE.Object3D(); this.mesh.material = { dispose() {} }; game.scene.add(this.mesh); return; }
      this.mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTexture(id), transparent: true, alphaTest: 0.4 }));
      this.mesh.scale.set(scale, scale, 1);
      this.mesh.position.copy(this.pos);
      game.scene.add(this.mesh);
      return;
    }
    this.mesh = makeItemMesh(id, game.atlasTex);
    const s = this.mesh.userData.flat ? 0.4 : 0.26;
    this.mesh.scale.setScalar(s);
    this.halfH = s / 2;
    this.spin = Math.random() * 6.28; this.age = Math.random() * 3;
    game.scene.add(this.mesh);
  }
  update(dt) {
    this.pos.lerp(this.target, Math.min(1, dt * 12));
    if (this.kind === 'cloud') { breathParticles(this.game, this.pos, this.scale, dt); return; }
    if (this.kind) {
      this.mesh.position.copy(this.pos);
      const P = this.game.particles, p = this.pos;
      if (this.kind === 'fire') { if (Math.random() < dt * 40) P.emit(p.x, p.y, p.z, 1, 0.5 + Math.random() * 0.4, 0.1, 0, 0.3, 0, 0.35, -1); }
      else if (Math.random() < dt * 30) P.emit(p.x + (Math.random() - 0.5) * 0.4, p.y + (Math.random() - 0.5) * 0.4, p.z + (Math.random() - 0.5) * 0.4, 0.7, 0.25, 0.9, 0, this.kind === 'eye' ? -0.3 : 0.2, 0, 0.6, 0);
      return;
    }
    this.age += dt; this.spin += dt * 1.6;
    this.mesh.position.set(this.pos.x, this.pos.y + this.halfH + 0.06 + Math.sin(this.age * 2.5) * 0.06, this.pos.z);
    this.mesh.rotation.y = this.spin;
    const br = lightBrightness(this.game.world, this.pos.x, this.pos.y + 0.3, this.pos.z, this.game.sky.daylight);
    this.mesh.material.color.setRGB(br, br, br);
  }
  dispose() { this.game.scene.remove(this.mesh); this.mesh.material.dispose(); if (this.mesh.userData.flat) this.mesh.geometry.dispose(); }
}

class ArrowProxy {
  constructor(game, x, y, z) {
    this.game = game;
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.mesh = new THREE.Mesh(ARROW_GEO, this.mat);
    this.pos = new THREE.Vector3(x, y, z); this.target = this.pos.clone(); this.vel = new THREE.Vector3();
    game.scene.add(this.mesh);
  }
  update(dt) {
    this.pos.lerp(this.target, Math.min(1, dt * 20));
    this.mesh.position.copy(this.pos);
    if (this.vel.lengthSq() > 1e-4) this.mesh.lookAt(this.pos.x + this.vel.x, this.pos.y + this.vel.y, this.pos.z + this.vel.z);
    const br = lightBrightness(this.game.world, this.pos.x, this.pos.y, this.pos.z, this.game.sky.daylight);
    this.mat.color.setRGB(br, br, br);
  }
  dispose() { this.game.scene.remove(this.mesh); this.mat.dispose(); }
}

// a ridden vehicle as a friend's game reports it: [nid, x, y, z, yaw, pitch, vx, vy, vz, rowing]
function vehicleState(v) {
  return [v.nid, r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.yaw), r2(v.pitch), r2(v.vel.x), r2(v.vel.y), r2(v.vel.z), v.rowing ? 1 : 0];
}

// ======================================================================
// A friend, as the host's game sees them
class RemotePlayer {
  constructor(net, id, name, mode) {
    this.net = net; this.game = net.game; this.id = id; this.name = name; this.mode = mode;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.health = 20; this.dead = false; this.held = 0; this.flags = 0;
    this.sleeping = false; this.sleepSince = 0; this.hook = null;
    this.riding = null;            // the vehicle they sit in (the host's copy)
    this.ready = false;            // true after its first position update
    this.room = { f: 36, p: [] };  // free slots / ids with room in a stack (for item pickup)
    this.armor = [0, 0, 0, 0];
    this.avatar = new PlayerAvatar(this.game, name);
  }
  get eyeY() { return this.pos.y + P_EYE; }
  get alivePlayer() { return this.ready && !this.dead && this.health > 0; }
  get targetable() { return this.alivePlayer && this.mode === 'survival'; }
  canTake(id) { return this.alivePlayer && this.mode !== 'spectator' && (this.room.f > 0 || this.room.p.includes(id)); }

  applyState(m) {
    this.pos.set(m.p[0], m.p[1], m.p[2]);
    this.vel.set(m.v[0], m.v[1], m.v[2]);
    this.yaw = m.r[0]; this.pitch = m.r[1];
    this.health = m.h; this.dead = !!m.d; this.held = m.i | 0; this.flags = m.f | 0;
    if (NET_MODES[m.md]) this.mode = NET_MODES[m.md];   // friends switch modes with G too
    if (Array.isArray(m.ar)) this.armor = m.ar.map(v => v | 0).slice(0, 4);
    if (m.room) this.room = m.room;
    const sleeping = !!(this.flags & 8);
    if (sleeping && !this.sleeping) this.sleepSince = performance.now();
    this.sleeping = sleeping;
    this.hook = Array.isArray(m.hk) ? m.hk.map(Number) : null;
    this.ready = true;
    // riding: where their vehicle is now
    if (Array.isArray(m.vh) && this.game.vehicles) this.game.vehicles.riderState(this, m.vh.map(Number));
    this.avatar.setState({ x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, held: this.held, swing: this.flags & 1, hurt: this.flags & 2, dead: this.dead, spec: this.mode === 'spectator', invis: this.flags & 128, crea: this.mode === 'creative', armor: this.armor, sleep: sleeping, hook: this.hook, ride: !!this.riding, reload: this.flags & 16, block: this.flags & 32, off: this.flags & 64 });
  }

  // is their raised shield between them and something at (at.x, at.z)?
  shields(at) { return !!(this.flags & 32) && inFront(this.pos, this.yaw, at); }

  // a monster or arrow hit this friend: their own game applies it (armour of invulnerability, knockback)
  damage(n, cause, src, kb, opt) {
    if (!this.targetable || n <= 0) return false;
    // stopped by their shield: their game only wears it
    if (src && !(opt && opt.raw) && this.shields(src)) {
      this.net.send({ t: 'shield', to: this.id, n: r2(n), axe: opt && opt.axe ? 1 : 0 });
      if (opt && opt.by) {
        this.game.mobs.ownerHurt(this, opt.by);
        if (!opt.type) shieldPush(opt.by, this.pos);
      }
      this.avatar.shieldKick = 1;
      this.game.worldFx('shield', ...shieldSpot(this));
      return false;
    }
    const o = opt ? { type: opt.type, fire: opt.fire, effect: opt.effect || undefined, bullet: opt.bullet, axe: opt.axe || undefined } : undefined;
    this.net.send({ t: 'hurt', to: this.id, n, cause, src: src ? { x: r2(src.x), z: r2(src.z) } : null, kb, o });
    if (opt && opt.by && this.game.mobs) this.game.mobs.ownerHurt(this, opt.by);
    this.avatar.hurtT = 0.3;
    return true;
  }

  blast(dmg, push, cause, from) {
    this.net.send({ t: 'blast', to: this.id, n: dmg, v: push.map(r2), cause, from });
  }

  intersectsBlock(x, y, z) {
    const hw = P_W / 2, p = this.pos;
    return this.alivePlayer && x + 1 > p.x - hw && x < p.x + hw && z + 1 > p.z - hw && z < p.z + hw && y + 1 > p.y && y < p.y + P_H;
  }
}

// ======================================================================
// Links: they carry JSON messages. The host's link routes like server.js does: a message with
// `to` goes to one friend, one with `ex` to everyone but one; messages from friends get `from`, and
// friends arriving and leaving show up as `join` / `leave`.

class WsLink {
  constructor(url) { this.url = url; this.ws = null; this.onmsg = null; this.onclose = null; }
  open() {
    return new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(this.url); } catch (e) { reject(new Error('LAN 서버에 연결할 수 없습니다.')); return; }
      this.ws = ws;
      let opened = false;
      ws.onopen = () => { opened = true; resolve(); };
      ws.onerror = () => { if (!opened) reject(new Error('LAN 서버에 연결할 수 없습니다. 서버(start-lan-server.bat)가 실행 중인지 확인하세요.')); };
      ws.onclose = () => { if (opened && this.onclose) this.onclose(); };
      ws.onmessage = e => {
        let m;
        try { m = JSON.parse(e.data); } catch (err) { return; }
        if (this.onmsg) this.onmsg(m);
      };
    });
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { if (this.ws) { try { this.ws.close(); } catch (e) { /* ignore */ } } }
}

// ---- room codes over WebRTC (PeerJS) ----
const ROOM_PREFIX = 'cube-frontier-v1-';
const ROOM_CHARS = '0123456789';                         // digits only: easy to read out and to type on any keyboard
const ROOM_LEN = 6;
const PEER_OPTS = { debug: 0 };                           // PeerJS cloud server + its STUN/TURN servers
const FRAME_CHARS = 16000;                                // a data channel message stays well under 64 KB
const LINK_PING = 4000, LINK_TIMEOUT = 20000;

function p2pAvailable() { return typeof Peer === 'function' && typeof RTCPeerConnection === 'function'; }

function newRoomCode() {
  const a = new Uint32Array(ROOM_LEN);
  crypto.getRandomValues(a);
  let s = '';
  for (const v of a) s += ROOM_CHARS[v % ROOM_CHARS.length];
  return s;
}

// what was typed or pasted (spaces, dashes and all) -> just the code's digits
function cleanRoomCode(s) {
  return String(s || '').replace(/\D/g, '').slice(0, ROOM_LEN);
}

// shown in two halves, "482 917", so it reads like two short numbers
function formatRoomCode(code) {
  return code.length > 3 ? code.slice(0, 3) + ' ' + code.slice(3) : code;
}

// the invite link for a room: this page with ?room=CODE (only meaningful on a web address)
function roomLink(code) {
  if (!/^https?:$/.test(location.protocol)) return null;
  return location.origin + location.pathname + '?room=' + code;
}

function peerErrorText(e) {
  switch (e && e.type) {
    case 'peer-unavailable': return '이 방 코드로 열린 게임을 찾을 수 없습니다. 코드를 다시 확인하고, 방장이 멀티플레이를 열어 두었는지 확인하세요.';
    case 'browser-incompatible': return '이 브라우저는 P2P 연결(WebRTC)을 지원하지 않습니다. 최신 Chrome, Edge, Firefox, Safari를 사용하세요.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
      return '멀티플레이 연결 서버(PeerJS)에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
    case 'webrtc': return '상대 컴퓨터와 직접 연결하지 못했습니다(WebRTC). 네트워크 환경(회사·학교 방화벽 등)을 확인하세요.';
    default: return '연결 오류가 생겼습니다' + (e && e.type ? ` (${e.type})` : '') + '. 다시 시도하세요.';
  }
}

// split a message into data channel frames: "J{json}" whole, or "P<id>:<i>:<n>:<piece>"
let frameSeq = 0;
function encodeFrames(m) {
  const s = JSON.stringify(m);
  if (s.length <= FRAME_CHARS) return ['J' + s];
  const parts = [];
  for (let i = 0; i < s.length;) {
    let j = Math.min(s.length, i + FRAME_CHARS);
    const c = s.charCodeAt(j - 1);
    if (j < s.length && c >= 0xd800 && c <= 0xdbff) j--;   // never split a surrogate pair
    parts.push(s.slice(i, j));
    i = j;
  }
  const id = ++frameSeq;
  return parts.map((p, i) => `P${id}:${i}:${parts.length}:${p}`);
}

class FrameReader {
  constructor() { this.parts = new Map(); }
  // returns the message once complete, otherwise null
  read(d) {
    if (typeof d !== 'string' || !d) return null;
    if (d[0] === 'J') return JSON.parse(d.slice(1));
    if (d[0] !== 'P') return null;
    const a = d.indexOf(':'), b = d.indexOf(':', a + 1), c = d.indexOf(':', b + 1);
    if (a < 0 || b < 0 || c < 0) return null;
    const id = d.slice(1, a), i = +d.slice(a + 1, b), n = +d.slice(b + 1, c);
    if (!(n > 0 && n < 100000 && i >= 0 && i < n)) return null;
    let e = this.parts.get(id);
    if (!e) { e = { n, got: 0, s: new Array(n) }; this.parts.set(id, e); }
    if (e.s[i] === undefined) { e.s[i] = d.slice(c + 1); e.got++; }
    if (e.got < e.n) return null;
    this.parts.delete(id);
    return JSON.parse(e.s.join(''));
  }
}

function sendFrames(conn, frames) {
  if (!conn || !conn.open) return;
  try { for (const f of frames) conn.send(f); } catch (e) { /* channel closing */ }
}

// the host's side: owns the room code; friends' browsers connect straight to it
class PeerHostLink {
  constructor() {
    this.peer = null; this.code = '';
    this.conns = new Map();   // friend id -> { conn, last }
    this.nextId = 1;
    this.closed = false;
    this.onmsg = null; this.onclose = null;
  }

  async open() {
    for (let i = 0; i < 4; i++) {
      const code = newRoomCode();
      try { await this.tryOpen(code); this.code = code; break; }
      catch (e) { if (e.type !== 'unavailable-id' || i === 3) throw e; }
    }
    this.timer = setInterval(() => this.heartbeat(), LINK_PING);
    this.onHide = () => this.close();
    window.addEventListener('pagehide', this.onHide);
  }

  tryOpen(code) {
    return new Promise((resolve, reject) => {
      let peer, done = false;
      const fail = e => {
        if (done) return;
        done = true; clearTimeout(t);
        try { peer.destroy(); } catch (err) { /* ignore */ }
        const err = new Error(e.message || peerErrorText(e)); err.type = e.type; reject(err);
      };
      const t = setTimeout(() => fail({ type: 'network' }), 12000);
      try { peer = new Peer(ROOM_PREFIX + code, PEER_OPTS); } catch (e) { fail({ type: 'browser-incompatible' }); return; }
      peer.on('error', e => { if (!done) fail(e); else console.warn('peer error', e.type); });
      peer.on('open', () => {
        if (done) return;
        done = true; clearTimeout(t);
        this.peer = peer;
        peer.on('connection', conn => this.accept(conn));
        // losing the PeerJS server keeps friends already here; reconnect so new friends can still join
        peer.on('disconnected', () => {
          if (this.closed) return;
          setTimeout(() => { if (!this.closed && peer.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* retry next time */ } } }, 3000);
        });
        resolve();
      });
    });
  }

  emit(m) { if (this.onmsg) this.onmsg(m); }

  accept(conn) {
    if (this.closed) { conn.close(); return; }
    const id = this.nextId++, rd = new FrameReader(), entry = { conn, last: performance.now() };
    conn.on('open', () => { this.conns.set(id, entry); entry.last = performance.now(); this.emit({ t: 'join', from: id }); });
    conn.on('data', d => {
      entry.last = performance.now();
      let m;
      try { m = rd.read(d); } catch (e) { return; }
      if (!m || typeof m.t !== 'string') return;
      m.from = id;
      this.emit(m);
    });
    conn.on('close', () => this.drop(id));
    conn.on('error', () => this.drop(id));
  }

  drop(id) {
    const e = this.conns.get(id);
    if (!e) return;
    this.conns.delete(id);
    try { e.conn.close(); } catch (err) { /* ignore */ }
    this.emit({ t: 'leave', from: id });
  }

  heartbeat() {
    const now = performance.now();
    for (const [id, e] of this.conns) {
      if (now - e.last > LINK_TIMEOUT) { this.drop(id); continue; }
      sendFrames(e.conn, ['~']);
    }
  }

  send(m) {
    const { to, ex, ...msg } = m;
    if (msg.t === 'info') return;
    const frames = encodeFrames(msg), kick = msg.t === 'reject' || msg.t === 'kick';
    if (typeof to === 'number') {
      const e = this.conns.get(to);
      if (!e) return;
      sendFrames(e.conn, frames);
      if (kick) setTimeout(() => this.drop(to), 200);
    } else {
      for (const [id, e] of this.conns) if (id !== ex) sendFrames(e.conn, frames);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    window.removeEventListener('pagehide', this.onHide);
    const bye = encodeFrames({ t: 'hostgone' });
    for (const e of this.conns.values()) sendFrames(e.conn, bye);
    const peer = this.peer;
    this.conns.clear();
    setTimeout(() => { try { if (peer) peer.destroy(); } catch (e) { /* ignore */ } }, 300);
  }
}

// a friend's side: connects to the host's room code
class PeerClientLink {
  constructor(code) { this.code = code; this.peer = null; this.conn = null; this.onmsg = null; this.onclose = null; this.closed = false; }

  open() {
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = e => {
        if (done) return;
        done = true; clearTimeout(t);
        this.close();
        reject(new Error(peerErrorText(e)));
      };
      const t = setTimeout(() => fail({ type: this.peer && this.peer.open ? 'peer-unavailable' : 'network' }), 20000);
      try { this.peer = new Peer(PEER_OPTS); } catch (e) { fail({ type: 'browser-incompatible' }); return; }
      const peer = this.peer;
      peer.on('error', e => { if (!done) fail(e); else console.warn('peer error', e.type); });
      peer.on('open', () => {
        if (done) return;
        const conn = peer.connect(ROOM_PREFIX + this.code, { reliable: true, serialization: 'raw' });
        this.conn = conn;
        const rd = new FrameReader();
        conn.on('open', () => {
          if (done) return;
          done = true; clearTimeout(t);
          this.last = performance.now();
          this.timer = setInterval(() => {
            if (performance.now() - this.last > LINK_TIMEOUT) { this.lostConn(); return; }
            sendFrames(conn, ['~']);
          }, LINK_PING);
          this.onHide = () => this.close();
          window.addEventListener('pagehide', this.onHide);
          resolve();
        });
        conn.on('data', d => {
          this.last = performance.now();
          let m;
          try { m = rd.read(d); } catch (e) { return; }
          if (m && typeof m.t === 'string' && this.onmsg) this.onmsg(m);
        });
        conn.on('close', () => this.lostConn());
        conn.on('error', () => { if (!done) fail({ type: 'webrtc' }); });
      });
    });
  }

  lostConn() {
    if (this.closed) return;
    this.close();
    if (this.onclose) this.onclose();
  }

  send(m) { sendFrames(this.conn, encodeFrames(m)); }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    if (this.onHide) window.removeEventListener('pagehide', this.onHide);
    const peer = this.peer;
    setTimeout(() => { try { if (peer) peer.destroy(); } catch (e) { /* ignore */ } }, 100);
  }
}

// ======================================================================
class NetConn {
  constructor(game) {
    this.game = game;
    this.link = null;
    this.kind = '';            // 'lan' (server.js relay) or 'room' (room code, WebRTC)
    this.outBlocks = [];
    this.applying = false;
    this.closing = false;
  }

  connect(link) {
    this.link = link;
    link.onmsg = m => {
      try { this.handle(m); } catch (err) { console.error('net message failed', m && m.t, err); }
    };
    link.onclose = () => this.onClosed();
    return link.open();
  }

  send(m) { if (this.link) this.link.send(m); }

  // record this game's block changes so they can be shared
  attachWorld(w) { w.onSet = (x, y, z, id) => { if (!this.applying) this.outBlocks.push(x, y, z, id); }; }

  // apply changes made by someone else (with dust and sound when it's only a few blocks)
  applyBlocks(b, onOld) {
    const g = this.game, w = g.world;
    if (!w) return;
    const fx = b.length <= 6 * 4;
    this.applying = true;
    try {
      for (let i = 0; i + 3 < b.length; i += 4) {
        const x = b[i], y = b[i + 1], z = b[i + 2], id = b[i + 3];
        if (!BLOCKS[id] && id !== B.AIR) continue;
        const old = w.getBlock(x, y, z);
        w.setBlockAnywhere(x, y, z, id);
        if (onOld && old > 0) onOld(x, y, z, old, id);
        if (!fx || old < 0) continue;
        const d = g.player.pos.distanceTo(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5));
        if (d > 24) continue;
        const vol = Math.max(0, 1 - d / 16);
        if (old > 0 && id === B.AIR && !BLOCKS[old].fluid) {
          g.particles.burst(old, x, y, z, B_RENDER[old] === R_CUBE ? 20 : 8, lightBrightness(w, x + 0.5, y + 0.5, z + 0.5, g.sky.daylight));
          if (vol > 0) Sound.matSound(BLOCKS[old].mat, 1, vol);
        } else if (id > 0 && (old === B.AIR || (old > 0 && BLOCKS[old].replaceable)) && !BLOCKS[id].fluid && vol > 0) {
          Sound.matSound(BLOCKS[id].mat, 1.1, vol * 0.9);
        }
      }
    } finally { this.applying = false; }
  }

  // PvP: the nearest other player along a ray from the camera, within maxDist (spectators can't be hit)
  raycastPlayers(o, d, maxDist) {
    let best = null, bt = maxDist;
    for (const t of this.playerTargets()) {
      const a = t.avatar;
      if (!a.placed || a.dead || a.spectator) continue;
      const hw = P_W / 2 + 0.05, p = a.pos;
      const dist = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - hw, p.y, p.z - hw, p.x + hw, p.y + P_H + 0.05, p.z + hw, bt);
      if (dist >= 0 && dist <= bt) { bt = dist; best = t; }
    }
    return best ? { target: best, dist: bt } : null;
  }

  close() {
    this.closing = true;
    if (this.link) this.link.close();
    if (this.game.world && this.game.world.onSet) this.game.world.onSet = null;
    this.disposeProxies();
  }

  disposeProxies() {}
}

// ======================================================================
class NetHost extends NetConn {
  constructor(game, mode, name) {
    super(game);
    this.isHost = true; this.isClient = false;
    this.mode = mode;                 // game mode for friends
    this.name = cleanName(name);
    this.remotes = new Map();         // client id -> RemotePlayer
    this.locks = new Map();           // furnace key -> client id using it
    this.fxq = [];
    this.snapT = 0; this.nidSeq = 0;
    this.addresses = []; this.port = 0;
    this.mobType = {};
    MOB_TYPES.forEach((t, i) => { this.mobType[t] = i; });
  }

  async start() {
    // served by server.js: use its relay (works without internet); anywhere else: a room code
    if (await lanStatus()) {
      this.kind = 'lan';
      await this.connect(new WsLink(lanUrl() + '?role=host'));
      await new Promise((resolve, reject) => {
        this.onHosting = resolve; this.onHostError = reject;
        setTimeout(() => reject(new Error('LAN 서버가 응답하지 않습니다.')), 5000);
      });
    } else {
      if (!p2pAvailable()) throw new Error('이 브라우저에서는 멀티플레이를 열 수 없습니다. 최신 Chrome, Edge, Firefox, Safari에서 인터넷에 연결된 상태로 다시 시도하세요.');
      this.kind = 'room';
      const link = new PeerHostLink();
      await this.connect(link);
      this.code = link.code;
    }
    this.attachWorld(this.game.world);
    // monster, arrow and shear sounds are heard by friends too
    this.origSound = { mob: Sound.mob, arrowHit: Sound.arrowHit, shear: Sound.shear, door: Sound.door };
    const self = this;
    Sound.door = function (open, x, y, z) { self.fx(['door', open ? 1 : 0, r2(x), r2(y), r2(z)]); return self.origSound.door.apply(this, arguments); };
    Sound.mob = function (type, kind, x, y, z) { self.fx(['mob', type, kind, r2(x), r2(y), r2(z)]); return self.origSound.mob.apply(this, arguments); };
    Sound.arrowHit = function (x, y, z) { self.fx(['ahit', r2(x), r2(y), r2(z)]); return self.origSound.arrowHit.apply(this, arguments); };
    Sound.shear = function (x, y, z) { self.fx(['shear', r2(x), r2(y), r2(z)]); return self.origSound.shear.apply(this, arguments); };
    this.sendInfo();
  }

  nid(o) { return o.nid || (o.nid = ++this.nidSeq); }
  fx(e) { if (this.remotes.size) this.fxq.push(e); }

  sendInfo() {
    this.send({ t: 'info', world: this.game.worldData.name, host: this.name, players: [this.name, ...[...this.remotes.values()].map(r => r.name)] });
    // keep the host's open menu up to date
    const ui = this.game.ui;
    if (this.game.net === this) { ui.renderLanInfo(); ui.updatePauseMenu(); }
  }

  broadcast(m, except) { if (except !== undefined) m.ex = except; this.send(m); }

  system(text) {
    this.game.ui.chatLine(text, 'sys');
    this.broadcast({ t: 'chat', sys: 1, text });
  }

  chat(text) {
    this.game.ui.chatLine(`<${this.name}> ${text}`);
    this.broadcast({ t: 'chat', text: `<${this.name}> ${text}` });
  }

  handle(m) {
    switch (m.t) {
      case 'hosting': this.addresses = m.addresses || []; this.port = m.port; if (this.onHosting) this.onHosting(); return;
      case 'error': if (this.onHostError) this.onHostError(new Error(m.msg)); return;
      case 'join': return;
      case 'hello': this.onHello(m); return;
      case 'leave': this.dropRemote(m.from); return;
    }
    const rp = this.remotes.get(m.from);
    if (rp) this.onClientMsg(rp, m);
  }

  onHello(m) {
    const g = this.game, id = m.from, name = cleanName(m.name);
    const reject = msg => this.send({ t: 'reject', to: id, msg });
    if (m.v !== NET_VERSION) { reject('게임 버전이 다릅니다. 방장과 같은 게임 파일을 사용하세요.'); return; }
    if (name === this.name || [...this.remotes.values()].some(r => r.name === name)) { reject(`"${name}" 이름을 쓰는 플레이어가 이미 있습니다. 다른 이름을 입력하세요.`); return; }
    const rp = new RemotePlayer(this, id, name, this.mode);
    const sp = g.player.spawn, saved = g.bw ? null : (g.worldData.lanPlayers || {})[name] || null;
    rp.pos.set(saved && saved.player ? saved.player.x : sp.x, saved && saved.player ? saved.player.y : sp.y, saved && saved.player ? saved.player.z : sp.z);
    this.remotes.set(id, rp);
    const wd = g.worldData;
    this.send({
      t: 'welcome', to: id, id, v: NET_VERSION, world: wd.name, seed: wd.seed, seedText: wd.seedText, gen: wd.gen || 1, mode: rp.mode,
      diff: g.difficulty, time: g.time, mods: g.world.serializeMods(), saved, spawn: { x: Math.floor(sp.x), z: Math.floor(sp.z) }, host: this.name,
      template: wd.template, bw: g.bw ? g.bw.state() : undefined,
    });
    this.system(`${name}님이 게임에 참가했습니다`);
    this.sendInfo();
  }

  dropRemote(id) {
    const rp = this.remotes.get(id);
    if (!rp) return;
    this.remotes.delete(id);
    rp.ready = false;
    rp.avatar.dispose();
    for (const [k, who] of this.locks) if (who === id) this.locks.delete(k);
    for (const m of this.game.mobs ? this.game.mobs.mobs : []) if (m.target === rp) m.target = null;
    for (const v of this.game.vehicles ? this.game.vehicles.list : []) if (v.rider === rp) v.rider = null;
    rp.riding = null;
    this.system(`${rp.name}님이 나갔습니다`);
    this.sendInfo();
  }

  // chunk positions the host keeps loaded for friends
  remoteCenters() {
    const out = [];
    for (const rp of this.remotes.values()) if (rp.ready) out.push([Math.floor(rp.pos.x) >> 4, Math.floor(rp.pos.z) >> 4]);
    return out;
  }

  playerAt(x, y, z) { for (const rp of this.remotes.values()) if (rp.intersectsBlock(x, y, z)) return true; return false; }

  give(rp, stack) {
    this.send({ t: 'give', to: rp.id, s: { id: stack.id, count: stack.count, dur: stack.dur, ench: stack.ench, ammo: stack.ammo } });
    if (!rp.room.p.includes(stack.id)) { rp.room.f--; if (maxStack(stack.id) > stack.count) rp.room.p.push(stack.id); }
  }

  findMob(nid) { for (const m of this.game.mobs.mobs) if (m.nid === nid) return m; return null; }

  playerTargets() {
    const out = [];
    for (const rp of this.remotes.values()) if (rp.ready) out.push({ id: rp.id, avatar: rp.avatar, rp });
    return out;
  }

  // the host hit a friend (melee)
  hitPlayer(t, dmg, kb, fire) {
    const rp = t.rp, a = rp.avatar, bw = this.game.bw;
    if (!rp.targetable || a.hitCool > 0 || (bw && !bw.mayHit(this.name, rp.name))) return false;
    a.hitCool = PVP_COOL;
    if (bw) bw.noteHit(rp.name, this.name);
    return rp.damage(dmg, `${this.name}에게 살해당했습니다`, this.game.player.pos, kb, { fire, axe: holdsAxe(this.game.inventory.held) });
  }

  // a friend hit another player (id 0: the host)
  pvp(rp, m) {
    const g = this.game;
    if (!rp.alivePlayer || rp.mode === 'spectator') return;
    const dmg = Math.min(+m.dmg || 0, 40), kb = clamp(+m.kb || 0, 0, 12);
    if (!(dmg > 0)) return;
    const target = m.id === 0 ? g.player : this.remotes.get(m.id);
    if (!target || target === rp || !target.targetable) return;
    if (target.pos.distanceTo(rp.pos) > PVP_REACH) return;
    if (g.bw) {
      if (!g.bw.mayHit(rp.name, g.bw.nameOf(target))) return;
      g.bw.noteHit(g.bw.nameOf(target), rp.name);
    }
    if (target !== g.player) {
      if (target.avatar.hitCool > 0) return;
      target.avatar.hitCool = PVP_COOL;
    }
    target.damage(dmg, `${rp.name}에게 살해당했습니다`, { x: rp.pos.x, z: rp.pos.z }, kb, { fire: Math.min(+m.fire || 0, 8), axe: holdsAxe({ id: rp.held }) });
  }

  // a friend opens a furnace or a chest: they get its contents and nobody else can open it meanwhile
  openContainer(rp, m) {
    const g = this.game, k = m.x + ',' + m.y + ',' + m.z, b = g.world.getBlock(m.x, m.y, m.z);
    const kind = b === B.FURNACE || b === B.FURNACE_LIT ? 'furnace' : b > 0 && BLOCKS[b].container === 'chest' ? 'chest' : null;
    if (!kind) return;
    const obj = kind === 'furnace' ? g.getFurnace(m.x, m.y, m.z) : g.getChest(m.x, m.y, m.z);
    if ((this.locks.has(k) && this.locks.get(k) !== rp.id) || (g.state === 'inventory' && (g.ui.furnace === obj || g.ui.chest === obj))) {
      this.send({ t: 'cbusy', to: rp.id }); return;
    }
    this.locks.set(k, rp.id);
    this.send({ t: 'container', to: rp.id, key: k, kind, x: m.x, y: m.y, z: m.z, data: obj });
  }

  // a friend right-clicked a mob with an item: do it here and tell them what it cost or gave
  mobUse(rp, m) {
    const mob = this.findMob(m.id);
    if (!mob || !rp.alivePlayer || mob.pos.distanceTo(rp.pos) > 8) return;
    const r = this.game.mobs.useOn(mob, rp, m.item | 0, rp.mode === 'creative');
    if (r) this.send({ t: 'mobused', to: rp.id, item: m.item | 0, r });
  }

  // trading for a friend: the villager lives here
  villagerOpen(rp, m) {
    const mob = this.findMob(m.id);
    if (!mob || !mob.def.villager || mob.baby) return;
    Trading.ensure(mob);
    mob.busyT = 600; mob.trader = rp;
    Sound.mob('villager', 'idle', mob.pos.x, mob.eyeY, mob.pos.z);
    this.send({ t: 'vtrades', to: rp.id, id: mob.nid, job: mob.color, data: mob.trade });
  }

  villagerTrade(rp, m) {
    const g = this.game, mob = this.findMob(m.id);
    const t = mob && mob.trade, o = t && t.offers[m.i | 0];
    const n = o ? Math.max(0, Math.min(m.n | 0, o.max - o.uses)) : 0;
    const before = o ? JSON.parse(JSON.stringify(o)) : null;
    let up = false;
    if (n > 0) {
      up = g.villagerTraded(mob, o, n);
      g.spawnOrbs(rp.pos.x, rp.pos.y + 0.5, rp.pos.z, n * rnd(3, 6) + (up ? 5 : 0));
    }
    this.send({ t: 'vdone', to: rp.id, id: m.id, n, o: before, data: t || null });
  }

  onClientMsg(rp, m) {
    const g = this.game;
    switch (m.t) {
      case 's': rp.applyState(m); break;
      case 'save':
        if (g.bw) break;
        if (!g.worldData.lanPlayers) g.worldData.lanPlayers = {};
        g.worldData.lanPlayers[rp.name] = { player: m.player, inventory: m.inventory };
        break;
      case 'blocks':
        // Bed Wars: only what the rules let this player change
        if (g.bw) {
          const ok = g.bw.checkBlocks(rp, m.b);
          g.bw.actor = rp.name;
          try { this.applyBlocks(ok); } finally { g.bw.actor = null; }
          if (ok.length) this.broadcast({ t: 'blocks', b: ok }, rp.id);
          break;
        }
        this.applyBlocks(m.b, (x, y, z, old, id) => {
          const cont = b => b === B.FURNACE || b === B.FURNACE_LIT ? 'furnace' : b > 0 && BLOCKS[b].container ? 'chest' : null;
          if (cont(old) && cont(old) !== cont(id)) g.removeContainer(x, y, z, old);
        });
        this.broadcast({ t: 'blocks', b: m.b }, rp.id);
        break;
      case 'spawn':
        for (const s of m.items || []) {
          if (!ITEMS[s.id] || !(s.count > 0)) continue;
          const e = g.spawnItem({ id: s.id, count: Math.min(s.count | 0, 64), dur: s.dur, ench: s.ench && typeof s.ench === 'object' ? s.ench : undefined, ammo: clamp(s.ammo | 0, 0, GUN_MAG) }, s.x, s.y, s.z, s.vx, s.vy, s.vz);
          if (s.pd) e.pickupDelay = s.pd;
        }
        break;
      case 'attack': {
        const mob = this.findMob(m.id);
        if (!mob || !rp.alivePlayer || (g.bw && mob.team === g.bw.teamOf(rp.name))) break;
        if (m.loot) mob.looting = Math.min(3, m.loot | 0);
        if (mob.hurt(Math.min(+m.dmg || 0, 40), { x: m.x, z: m.z }, Math.min(+m.kb || 0, 24), rp) && m.fire) mob.fire = Math.max(mob.fire, Math.min(8, +m.fire));
        break;
      }
      case 'shear': { const mob = this.findMob(m.id); if (mob) mob.shear(); break; }
      case 'pvp': this.pvp(rp, m); break;
      case 'arrow': {
        const a = m.a;
        if (Array.isArray(a) && a.length >= 8) g.mobs.spawnArrow(a[0], a[1], a[2], a[3], a[4], a[5], true, Math.min(+a[6] || 2, 6), !!a[7], rp, { fire: !!a[8], punch: Math.min(2, a[9] | 0), noPickup: !!a[10] });
        break;
      }
      // a friend fired their pistol: the bullet that counts flies here
      case 'shot': {
        const v = Array.isArray(m.p) && Array.isArray(m.d) ? [...m.p.slice(0, 3), ...m.d.slice(0, 3)].map(Number) : [];
        if (v.length !== 6 || !v.every(Number.isFinite) || !rp.alivePlayer || rp.mode === 'spectator' || Math.hypot(v[0] - rp.pos.x, v[1] - rp.eyeY, v[2] - rp.pos.z) > 6) break;
        othersShot(g, rp.avatar, ...v, bulletDamage(clamp(m.l | 0, 0, 3)), rp);
        this.fx(['shot', rp.id, ...v]);
        break;
      }
      case 'ignite': if (isTNTBlock(g.world.getBlock(m.x, m.y, m.z))) g.igniteTNT(m.x, m.y, m.z); break;
      case 'egg':
        if (MOB_DEFS[m.type] && [m.x, m.y, m.z].every(Number.isFinite) && rp.pos.distanceTo(new THREE.Vector3(m.x, m.y, m.z)) < 12) g.mobs.spawnMob(m.type, m.x, m.y, m.z);
        break;
      case 'copen': this.openContainer(rp, m); break;
      case 'csync': case 'cclose': {
        if (this.locks.get(m.key) !== rp.id) break;
        const f = g.furnaces.get(m.key), c = g.chests.get(m.key);
        if (f && m.data) Object.assign(f, m.data);
        else if (c && m.data && Array.isArray(m.data.slots)) c.slots = m.data.slots.slice(0, 27).map(s => (s && ITEMS[s.id] && s.count > 0 ? s : null));
        if (m.t === 'cclose') this.locks.delete(m.key);
        break;
      }
      case 'orbs':
        if ([m.x, m.y, m.z].every(Number.isFinite) && rp.pos.distanceTo(new THREE.Vector3(m.x, m.y, m.z)) < 16) g.spawnOrbs(m.x, m.y, m.z, Math.min(m.n | 0, 2000));
        break;
      case 'throw':
        if (ITEMS[m.id] && (ITEMS[m.id].throwable || m.id === I.ENDER_EYE) && Array.isArray(m.p) && Array.isArray(m.v)) g.spawnThrown(m.id, +m.p[0], +m.p[1], +m.p[2], +m.v[0], +m.v[1], +m.v[2], rp);
        break;
      // a friend set an end crystal down
      case 'crystal': {
        const x = +m.x, y = +m.y, z = +m.z;
        if (![x, y, z].every(Number.isFinite) || rp.pos.distanceTo(new THREE.Vector3(x, y, z)) > 8) break;
        const below = g.world.getBlock(Math.floor(x), Math.floor(y) - 1, Math.floor(z));
        if ((below === B.OBSIDIAN || below === B.BEDROCK) && !g.mobs.nearest(new THREE.Vector3(x, y, z), mb => mb.def.crystal, 1.6)) g.mobs.placeCrystal(x, y, z);
        break;
      }
      case 'bw': if (g.bw) g.bw.request(rp.name, m, rp); break;
      case 'mobuse': this.mobUse(rp, m); break;
      // a friend stepped through a nether portal: find (or build) its other end and send them there
      case 'portal': {
        const d = g.portalFor(rp, +m.x, +m.y, +m.z);
        this.flushBlocks();
        this.send({ t: 'portal', to: rp.id, d: d ? { x: r2(d.x), y: r2(d.y), z: r2(d.z), yaw: r2(d.yaw || 0), far: d.far ? 1 : 0 } : null });
        break;
      }
      case 'deflect': {
        const e = g.entities.find(e => e.isFireball && e.nid === m.id), d = Array.isArray(m.d) ? new THREE.Vector3(+m.d[0], +m.d[1], +m.d[2]) : null;
        if (e && d && d.lengthSq() > 0.01 && e.pos.distanceTo(rp.pos) < 7) e.deflect(d.normalize(), rp);
        break;
      }
      case 'bedboom': if (Math.hypot(m.x - rp.pos.x, m.z - rp.pos.z) < 8) g.bedBoom(m.x | 0, m.y | 0, m.z | 0); break;
      // minecarts and boats: a friend gets in, gets out, hits one, sets one down, walks into one
      case 'vride': {
        const ok = g.vehicles.mountFor(rp, m.id);
        this.send(ok === true ? { t: 'vrode', to: rp.id, id: m.id } : { t: 'vrode', to: rp.id, id: m.id, no: ok === 'busy' ? 1 : 2 });
        break;
      }
      case 'vleave': g.vehicles.leaveFor(rp, m.id, m.s); break;
      case 'vhit': {
        const v = g.vehicles.findNid(m.id);
        if (v && rp.alivePlayer && rp.mode !== 'spectator' && v.pos.distanceTo(rp.pos) < 8) v.hit(Math.min(+m.dmg || 0, 40), rp.mode === 'creative');
        break;
      }
      case 'vplace': {
        const x = +m.x, y = +m.y, z = +m.z;
        if (VEHICLE_DEFS[m.k] && [x, y, z].every(Number.isFinite) && rp.alivePlayer && rp.pos.distanceTo(new THREE.Vector3(x, y, z)) < 10) g.vehicles.add(m.k, x, y, z, +m.yaw || 0);
        break;
      }
      case 'vpush': {
        const v = g.vehicles.findNid(m.id);
        if (v && !v.rider && Array.isArray(m.v) && v.pos.distanceTo(rp.pos) < 3) { v.vel.x += clamp(+m.v[0] || 0, -2, 2); v.vel.z += clamp(+m.v[1] || 0, -2, 2); }
        break;
      }
      case 'vopen': this.villagerOpen(rp, m); break;
      case 'vtrade': this.villagerTrade(rp, m); break;
      case 'vclose': { const mob = this.findMob(m.id); if (mob && mob.trader === rp) mob.busyT = 0; break; }
      case 'chat': {
        const text = String(m.text || '').slice(0, 120).trim();
        if (!text) break;
        const line = `<${rp.name}> ${text}`;
        g.ui.chatLine(line);
        this.broadcast({ t: 'chat', text: line });
        break;
      }
      case 'death': this.system(`${rp.name}: ${String(m.cause || '사망했습니다').slice(0, 60)}`); rp.dead = true; break;
    }
  }

  // the host removed a furnace or chest a friend has open
  containerRemoved(k) {
    const who = this.locks.get(k);
    if (who === undefined) return;
    this.locks.delete(k);
    this.send({ t: 'cgone', to: who, key: k });
  }

  onLocalDeath(cause) { this.system(`${this.name}: ${cause}`); }

  flushBlocks() { if (this.outBlocks.length) { this.broadcast({ t: 'blocks', b: this.outBlocks }); this.outBlocks = []; } }

  tick(dt) {
    const g = this.game;
    this.flushBlocks();
    if (this.fxq.length) { this.broadcast({ t: 'fx', e: this.fxq }); this.fxq = []; }
    for (const rp of this.remotes.values()) rp.avatar.update(dt);
    this.snapT += dt;
    if (this.snapT >= 1 / SNAP_HZ) { this.snapT = 0; if (this.remotes.size) this.sendSnapshots(); }
  }

  sendSnapshots() {
    const g = this.game, p = g.player;
    // flags: 1 swing, 2 hurt, 4 dead, 8 spectator (invisible), 16 creative (can't be hurt), 32 asleep, 64 riding, 128 reloading,
    // 256 shield held up, 512 a shield on the left arm, 1024 invisible (Bed Wars);
    // then worn armour and the fishing bobber
    const hk = g.hook ? [r2(g.hook.pos.x), r2(g.hook.pos.y), r2(g.hook.pos.z)] : 0;
    const players = [[0, this.name, r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.yaw), r2(p.pitch),
      g.inventory.held ? g.inventory.held.id : 0, (g.hand.swinging ? 1 : 0) | (p.hurtTime > 0 ? 2 : 0) | (g.state === 'dead' ? 4 : 0) | (g.mode === 'spectator' ? 8 : 0) | (g.mode === 'creative' ? 16 : 0) | (p.sleep ? 32 : 0) | (g.riding ? 64 : 0) | (g.reloadGun ? 128 : 0) |
        (g.blocking ? 256 : 0) | (g.inventory.offhand ? 512 : 0) | (g.bw && g.bw.fx.invis ? 1024 : 0),
      g.inventory.armorIds(), hk]];
    for (const rp of this.remotes.values()) {
      if (!rp.ready) continue;
      players.push([rp.id, rp.name, r2(rp.pos.x), r2(rp.pos.y), r2(rp.pos.z), r2(rp.yaw), r2(rp.pitch), rp.held,
        (rp.flags & 3) | (rp.dead ? 4 : 0) | (rp.mode === 'spectator' ? 8 : 0) | (rp.mode === 'creative' ? 16 : 0) | (rp.sleeping ? 32 : 0) | (rp.riding ? 64 : 0) | (rp.flags & 16 ? 128 : 0) |
        (rp.flags & 32 ? 256 : 0) | (rp.flags & 64 ? 512 : 0) | (rp.flags & 128 ? 1024 : 0), rp.armor, rp.hook || 0]);
    }
    const mobs = [], items = [], tnts = [], arrows = [], orbs = [];
    for (const m of g.mobs.mobs) {
      // 128 creeper swelling, 256 tamed, 512 sitting, 1024 angry, 2048 baby, 4096 in love
      const fl = (m.onGround ? 1 : 0) | (m.hurtT > 0 ? 2 : 0) | (m.fire > 0 ? 4 : 0) | (m.aiming ? 8 : 0) | (m.sheared ? 16 : 0) | (m.swingT > 0 ? 32 : 0) | (m.inWater ? 64 : 0) |
        (m.fuse > 0 ? 128 : 0) | (m.owner ? 256 : 0) | (m.sitting ? 512 : 0) | (m.angryT > 0 || (m.def.wolf && !m.owner && m.target) ? 1024 : 0) | (m.baby ? 2048 : 0) | (m.loveT > 0 ? 4096 : 0);
      mobs.push([this.nid(m), this.mobType[m.type], r2(m.pos.x), r2(m.pos.y), r2(m.pos.z), r2(m.bodyYaw), r2(m.lookYaw), r2(m.lookPitch), r2(m.vel.x), r2(m.vel.z), fl, mobNetColor(m), m.deathT >= 0 ? r2(m.deathT) : -1]);
    }
    for (const e of g.entities) {
      if (e.removed) continue;
      if (e.isTNT) tnts.push([this.nid(e), r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), r2(e.fuse), e.id]);
      else if (e.isOrb) orbs.push([this.nid(e), r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), e.value]);
      else if (e.stack || e.iconId) items.push([this.nid(e), e.iconId || e.stack.id, r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), e.netScale || 0]);
    }
    for (const a of g.mobs.arrows) arrows.push([this.nid(a), r2(a.pos.x), r2(a.pos.y), r2(a.pos.z), r2(a.vel.x), r2(a.vel.y), r2(a.vel.z)]);
    const vehicles = g.vehicles.netRows(this);
    // (the dragon is seen from much further away)
    const near = (rp, row, i, far) => Math.abs(row[i] - rp.pos.x) < (far ? 240 : NET_VIEW) && Math.abs(row[i + 2] - rp.pos.z) < (far ? 240 : NET_VIEW);
    const bossT = this.mobType.ender_dragon;
    for (const rp of this.remotes.values()) {
      if (!rp.ready) continue;
      this.send({
        t: 'snap', to: rp.id, time: r2(g.time * 1e4) / 1e4, d: g.difficulty, w: [g.weather.rainTarget, g.weather.thunderTarget],
        p: players.filter(r => r[0] !== rp.id),
        m: mobs.filter(r => near(rp, r, 2, r[1] === bossT)), i: items.filter(r => near(rp, r, 2)),
        n: tnts.filter(r => near(rp, r, 1)), a: arrows.filter(r => near(rp, r, 1)), o: orbs.filter(r => near(rp, r, 1)),
        v: vehicles.filter(r => near(rp, r, 2) || r[7] === rp.id),
      });
    }
  }

  close() {
    if (this.origSound) { Object.assign(Sound, this.origSound); this.origSound = null; }
    super.close();
  }

  onClosed() {
    if (this.closing) return;
    this.closing = true;
    this.game.onNetLost('멀티플레이 연결이 끊어져 혼자 하기로 바뀌었습니다.');
  }

  disposeProxies() {
    for (const rp of this.remotes.values()) { rp.ready = false; rp.avatar.dispose(); }
    this.remotes.clear();
  }
}

// ======================================================================
class NetClient extends NetConn {
  constructor(game, name) {
    super(game);
    this.isHost = false; this.isClient = true;
    this.name = cleanName(name);
    this.difficulty = 2;
    this.avatars = new Map();   // player id -> PlayerAvatar
    this.items = new Map(); this.arrows = new Map(); this.tnts = new Map(); this.orbs = new Map();
    this.stateT = 0; this.saveT = 0; this.contT = 0;
    this.contKey = null;        // the furnace or chest this player has open (the host's copy is locked)
    this.hostName = '';
  }

  // code: the host's room code; none: the LAN server this page came from
  join(code) {
    let link;
    if (code) {
      if (!p2pAvailable()) return Promise.reject(new Error('이 브라우저에서는 방 코드로 참가할 수 없습니다. 최신 Chrome, Edge, Firefox, Safari를 사용하세요.'));
      this.kind = 'room';
      link = new PeerClientLink(code);
    } else {
      const url = lanUrl();
      if (!url) return Promise.reject(new Error('방장의 화면에 보이는 방 코드를 입력하세요.'));
      this.kind = 'lan';
      link = new WsLink(url + '?role=client');
    }
    return new Promise((resolve, reject) => {
      this.onWelcome = resolve; this.onFail = reject;
      setTimeout(() => { if (this.onFail) { this.onFail(new Error('방장의 게임이 응답하지 않습니다. 잠시 뒤 다시 시도하세요.')); this.onFail = null; this.onWelcome = null; } }, 30000);
      this.connect(link).then(() => {
        this.send({ t: 'hello', v: NET_VERSION, name: this.name });
      }, reject);
    });
  }

  handle(m) {
    const g = this.game;
    switch (m.t) {
      case 'welcome':
        this.id = m.id; this.difficulty = m.diff; this.hostName = m.host;
        g.startRemoteWorld(m);
        this.attachWorld(g.world);
        if (this.onWelcome) { this.onWelcome(); this.onWelcome = null; this.onFail = null; }
        break;
      case 'reject': case 'error':
        this.closing = true;
        if (this.onFail) { this.onFail(new Error(m.msg)); this.onFail = null; }
        else g.onNetLost(m.msg);
        break;
      case 'hostgone': this.lost('방장이 멀티플레이를 닫았습니다.'); break;
      case 'blocks': this.applyBlocks(m.b); break;
      case 'snap': this.applySnap(m); break;
      case 'give': {
        const s = m.s, left = g.inventory.addStack(s);
        if (left < s.count) Sound.pop();
        if (left > 0) {
          const p = g.player.pos;
          this.send({ t: 'spawn', items: [{ id: s.id, count: left, dur: s.dur, ench: s.ench, ammo: s.ammo, x: p.x, y: p.y + 0.5, z: p.z, vx: 0, vy: 2, vz: 0, pd: 2 }] });
        }
        break;
      }
      case 'hurt': g.player.damage(m.n, m.cause, m.src, m.kb, m.o); break;
      case 'xp': g.gainXP(Math.min(m.n | 0, 5000)); break;
      case 'wake': g.wake(); break;
      case 'portal': if (m.d) g.arrive(m.d); else { g.portalPending = false; g.player.portalCool = true; } break;
      // an X더 진주 this player threw landed
      case 'tp': if (g.state !== 'dead' && [m.x, m.y, m.z].every(Number.isFinite)) g.teleportPlayer(m.x, m.y, m.z, true); break;
      case 'mobused': g.applyMobUse(m.r || {}, m.item | 0); break;
      // the host let this player into a minecart or boat (or someone got there first)
      case 'vrode': {
        const v = g.vehicles && g.vehicles.byNid.get(m.id);
        if (m.no || !v) { if (m.no === 1) g.ui.toast('다른 플레이어가 타고 있습니다'); break; }
        if (!g.riding && g.state !== 'dead') g.startRide(v);
        else this.send({ t: 'vleave', id: m.id });
        break;
      }
      case 'vtrades': {
        const mob = g.mobs.byNid.get(m.id);
        g.openInventory('trade', null, { mob, nid: m.id, job: m.job | 0, data: m.data, remote: true });
        break;
      }
      case 'vdone': {
        const t = g.ui.trade;
        if (!t || t.nid !== m.id) break;
        t.pending = false;
        if (m.n > 0 && m.o) g.completeTrade(m.o, m.n); else Sound.click();
        if (m.data) t.data = m.data;
        g.ui.refreshTrade();
        break;
      }
      case 'bw': if (g.bw) g.bw.onHost(m); break;
      case 'blast': applyBlast(g, m.n, m.v, m.cause, m.from); break;
      // the host saw a hit stopped by this player's shield
      case 'shield': g.wearShield(+m.n || 0, !!m.axe); break;
      case 'fx':
        for (const e of m.e) {
          if (e[0] === 'mob') Sound.mob(e[1], e[2], e[3], e[4], e[5]);
          else if (e[0] === 'ahit') Sound.arrowHit(e[1], e[2], e[3]);
          // (this player's own shot was shown when they fired it)
          else if (e[0] === 'shot') { if (e[1] !== this.id) othersShot(g, this.avatars.get(e[1]), e[2], e[3], e[4], e[5], e[6], e[7], 0, null); }
          else if (e[0] === 'shear') Sound.shear(e[1], e[2], e[3]);
          else if (e[0] === 'boom') explosionFx(g, e[1], e[2], e[3], e[4]);
          else if (e[0] === 'bolt') g.weather.strike(e[1], e[2], e[3], false);
          else if (e[0] === 'door') Sound.door(!!e[1], e[2], e[3], e[4]);
          else if (e[0] === 'endportal') Sound.endPortalOpen();
          else playWorldFx(g, e[0], e[1], e[2], e[3]);
        }
        break;
      case 'chat': g.ui.chatLine(m.text, m.sys ? 'sys' : ''); break;
      case 'container':
        (m.kind === 'furnace' ? g.furnaces : g.chests).set(m.key, m.data);
        this.contKey = m.key; this.contT = 0;
        if (!g.openInventory(m.kind, { x: m.x, y: m.y, z: m.z }, m.data)) this.closeContainer(m.data);
        break;
      case 'cbusy': g.ui.toast('다른 플레이어가 쓰고 있습니다'); break;
      case 'cgone':
        if (this.contKey === m.key) {
          this.contKey = null;
          g.furnaces.delete(m.key); g.chests.delete(m.key);
          if (g.state === 'inventory' && (g.ui.furnace || g.ui.chest)) { g.ui.furnace = null; g.ui.chest = null; g.closeInventory(); }
        }
        break;
    }
  }

  // the player hit a mob: the host decides the outcome
  hitMob(m, dmg, src, kb, fire, loot) {
    if (m.localInvuln > 0 || !m.alive) return false;
    m.localInvuln = 0.5; m.hurtT = 0.4;
    this.send({ t: 'attack', id: m.nid, dmg: r2(dmg), kb: r2(kb), x: src ? r2(src.x) : m.pos.x, z: src ? r2(src.z) : m.pos.z, fire: fire || 0, loot: loot || 0 });
    return true;
  }

  playerTargets() {
    const out = [];
    for (const [id, avatar] of this.avatars) out.push({ id, avatar });
    return out;
  }

  // this player hit another one: the host checks it and hurts them in their own game
  hitPlayer(t, dmg, kb, fire) {
    const a = t.avatar;
    if (!a.vulnerable || a.hitCool > 0 || (this.game.bw && !this.game.bw.mayHit(this.name, a.name))) return false;
    const stopped = a.shields(this.game.player.pos);   // (as it looks from here; the host decides)
    a.hitCool = PVP_COOL;
    if (!stopped) a.hurtT = 0.3;
    this.send({ t: 'pvp', id: t.id, dmg: r2(dmg), kb: r2(kb), fire: fire || 0 });
    return !stopped;
  }

  spawnItem(stack, x, y, z, vx, vy, vz, pd) {
    this.send({ t: 'spawn', items: [{ id: stack.id, count: stack.count, dur: stack.dur, ench: stack.ench, ammo: stack.ammo, x: r2(x), y: r2(y), z: r2(z), vx: r2(vx), vy: r2(vy), vz: r2(vz), pd }] });
  }

  requestContainer(pos) { this.send({ t: 'copen', x: pos.x, y: pos.y, z: pos.z }); }

  closeContainer(data) {
    if (!this.contKey) return;
    this.send({ t: 'cclose', key: this.contKey, data });
    this.game.furnaces.delete(this.contKey); this.game.chests.delete(this.contKey);
    this.contKey = null;
  }

  sendSave() {
    const g = this.game;
    if (!g.player || !g.inventory || g.state === 'loading' || g.bw) return;
    this.send({ t: 'save', player: g.player.toJSON(), inventory: g.inventory.toJSON() });
  }

  onLocalDeath(cause) { this.send({ t: 'death', cause }); }
  chat(text) { this.send({ t: 'chat', text }); }
  playerAt() { return false; }

  room() {
    let f = 0;
    const p = new Set();
    for (const s of this.game.inventory.slots) {
      if (!s) f++;
      else if (s.count < maxStack(s.id)) p.add(s.id);
    }
    return { f, p: [...p] };
  }

  tick(dt) {
    const g = this.game, pl = g.player;
    if (!g.world || g.state === 'loading') return;
    if (this.outBlocks.length) { this.send({ t: 'blocks', b: this.outBlocks }); this.outBlocks = []; }
    this.stateT += dt;
    if (this.stateT >= 1 / STATE_HZ) {
      this.stateT = 0;
      const dead = g.state === 'dead';
      this.send({
        t: 's', p: [r2(pl.pos.x), r2(pl.pos.y), r2(pl.pos.z)], v: [r2(pl.vel.x), r2(pl.vel.y), r2(pl.vel.z)], r: [r2(pl.yaw), r2(pl.pitch)],
        h: r2(pl.health), d: dead ? 1 : 0, i: g.inventory.held ? g.inventory.held.id : 0,
        f: (g.hand.swinging ? 1 : 0) | (pl.hurtTime > 0 ? 2 : 0) | (pl.flying ? 4 : 0) | (pl.sleep ? 8 : 0) | (g.reloadGun ? 16 : 0) |
          (g.blocking ? 32 : 0) | (g.inventory.offhand ? 64 : 0) | (g.bw && g.bw.fx.invis ? 128 : 0), room: this.room(),
        md: netMode(g.mode), ar: g.inventory.armorIds(),
        hk: g.hook ? [r2(g.hook.pos.x), r2(g.hook.pos.y), r2(g.hook.pos.z)] : undefined,
        vh: g.riding ? vehicleState(g.riding) : undefined,
      });
    }
    this.saveT += dt;
    if (this.saveT >= 5) { this.saveT = 0; this.sendSave(); }
    if (this.contKey) {
      this.contT += dt;
      const f = g.furnaces.get(this.contKey) || g.chests.get(this.contKey);
      if (this.contT >= 1 && f) { this.contT = 0; this.send({ t: 'csync', key: this.contKey, data: f }); }
    }
    for (const a of this.avatars.values()) a.update(dt);
    for (const it of this.items.values()) it.update(dt);
    for (const o of this.orbs.values()) o.update(dt);
    for (const a of this.arrows.values()) a.update(dt);
    for (const t of this.tnts.values()) {
      t.pos.lerp(t.netPos, Math.min(1, dt * 12));
      t.fuse = Math.max(0, t.fuse - dt);
      t.sync();
    }
  }

  applySnap(m) {
    const g = this.game;
    if (!g.world || !g.mobs) return;
    g.time = m.time;
    this.difficulty = m.d;
    g.weather.applyNet(m.w);
    const sync = (map, rows, make, upd) => {
      const seen = new Set();
      for (const r of rows) {
        seen.add(r[0]);
        let o = map.get(r[0]);
        if (!o) { o = make(r); map.set(r[0], o); }
        upd(o, r);
      }
      for (const [k, o] of map) if (!seen.has(k)) { o.dispose(); map.delete(k); }
    };
    sync(this.avatars, m.p, r => new PlayerAvatar(g, r[1]), (a, r) => a.setState({ x: r[2], y: r[3], z: r[4], yaw: r[5], pitch: r[6], held: r[7], swing: r[8] & 1, hurt: r[8] & 2, dead: r[8] & 4, spec: r[8] & 8, invis: r[8] & 1024, crea: r[8] & 16, sleep: r[8] & 32, ride: r[8] & 64, reload: r[8] & 128, block: r[8] & 256, off: r[8] & 512, armor: r[9], hook: r[10] || null }));
    if (g.vehicles) g.vehicles.applySnapshot(m.v || []);
    sync(this.orbs, m.o || [], r => new OrbProxy(g, r[1], r[2], r[3], r[4]), (o, r) => o.target.set(r[1], r[2], r[3]));
    g.mobs.applySnapshot(m.m);
    sync(this.items, m.i, r => new ItemProxy(g, r[1], r[2], r[3], r[4], r[5]), (it, r) => { it.target.set(r[2], r[3], r[4]); if (it.kind === 'cloud') it.scale = r[5]; });
    sync(this.arrows, m.a, r => new ArrowProxy(g, r[1], r[2], r[3]), (a, r) => { a.target.set(r[1], r[2], r[3]); a.vel.set(r[4], r[5], r[6]); });
    sync(this.tnts, m.n, r => { const t = new PrimedTNT(g, r[1], r[2], r[3], r[4], r[5]); t.netPos = t.pos.clone(); return t; }, (t, r) => { t.netPos.set(r[1], r[2], r[3]); t.fuse = r[4]; });
  }

  playerNames() { return [this.hostName, ...[...this.avatars.values()].map(a => a.name).filter(n => n !== this.hostName), this.name]; }

  lost(msg) {
    if (this.closing) return;
    this.closing = true;
    this.game.onNetLost(msg);
  }

  onClosed() {
    if (this.onFail) { this.onFail(new Error('방장과 연결이 끊어졌습니다.')); this.onFail = null; return; }
    this.lost('방장과의 연결이 끊어졌습니다.');
  }

  disposeProxies() {
    for (const map of [this.avatars, this.items, this.arrows, this.tnts, this.orbs]) { for (const o of map.values()) o.dispose(); map.clear(); }
  }
}
