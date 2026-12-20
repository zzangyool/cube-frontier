'use strict';
// ===== First-person held item with swing / bob / equip animation =====

class Hand {
  constructor(game) {
    this.game = game;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.itemId = -1;
    this.obj = null;
    this.swing = 0;      // 0..1 progress of current swing
    this.swinging = false;
    this.equip = 0;      // 1 = fully lowered, animates to 0
    this.bobT = 0;
    this.pull = 0;       // bow draw 0..1
    this.aim = 0;        // the pistol: 0 at the hip .. 1 down the sights
    this.kick = 0;       // its recoil: 1 at the shot, back to 0 before the next one
    this.flash = null;   // the flash at its muzzle
    this.off = null;     // the shield on the left arm
    this.offEquip = 0;
    this.guard = 0;      // the shield in use: 0 carried .. 1 held up
    this.shieldKick = 0; // a hit landing on it: 1, back to 0
    // arm
    const armGeo = new THREE.BoxGeometry(0.16, 0.16, 0.62);
    this.armMat = new THREE.MeshBasicMaterial({ color: 0xd9a77e });
    this.arm = new THREE.Mesh(armGeo, this.armMat);
    const shade = [];
    const sh = [0.75, 0.75, 1, 0.55, 0.9, 0.9];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) shade.push(sh[f], sh[f], sh[f]);
    armGeo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    this.armMat.vertexColors = true;
  }

  setItem(id) {
    if (id === this.itemId) return;
    this.itemId = id;
    this.equip = 1;
    if (this.obj) {
      this.root.remove(this.obj);
      if (this.obj !== this.arm) { this.obj.material.dispose(); if (this.obj.userData.flat) this.obj.geometry.dispose(); }
    }
    this.flash = null;
    if (id === I.PISTOL) {
      this.obj = makeGunMesh();
      this.obj.add(this.flash = makeMuzzleFlash());
      this.obj.scale.setScalar(0.4);
      this.obj.position.set(0.3, -0.25, -0.62);
      this.obj.rotation.set(0.03, 0.1, 0);
    } else if (id === I.SHIELD) this.obj = makeShieldMesh();   // (placed by update)
    else if (id <= 0) {
      this.obj = this.arm;
      this.obj.position.set(0.46, -0.44, -0.78);
      this.obj.rotation.set(0.32, -0.18, 0.05);
    } else {
      this.obj = makeItemMesh(id, this.game.atlasTex);
      if (this.obj.userData.flat) {
        this.obj.scale.setScalar(0.38);
        this.obj.position.set(0.4, -0.3, -0.7);
        this.obj.rotation.set(0, -1.2, 0.35);
      } else {
        this.obj.scale.setScalar(0.22);
        this.obj.position.set(0.42, -0.36, -0.7);
        this.obj.rotation.set(0.1, 0.75, 0);
      }
    }
    this.basePos = this.obj.position.clone();
    this.baseRot = this.obj.rotation.clone();
    this.root.add(this.obj);
  }

  // the shield on the left arm, or none
  setShield(on) {
    if (on === !!this.off) return;
    if (on) { this.root.add(this.off = makeShieldMesh()); this.offEquip = 1; }
    else { this.root.remove(this.off); this.off.material.dispose(); this.off = null; }
  }

  doSwing() { this.swinging = true; if (this.swing > 0.5 || this.swing === 0) this.swing = 0.0001; }

  update(dt, brightness, moving, sprinting) {
    if (!this.obj) return;
    if (this.swinging) {
      this.swing += dt / 0.28;
      if (this.swing >= 1) { this.swing = 0; this.swinging = false; }
    }
    this.equip = Math.max(0, this.equip - dt * 5);
    if (moving) this.bobT += dt * (sprinting ? 13 : 9.5);
    const s = Math.sin(this.swing * Math.PI);
    const s2 = Math.sin(Math.sqrt(this.swing) * Math.PI);
    const bx = moving ? Math.sin(this.bobT) * 0.025 : 0;
    const by = moving ? -Math.abs(Math.cos(this.bobT)) * 0.025 : 0;
    const o = this.obj;
    o.position.set(this.basePos.x + bx - s2 * 0.18, this.basePos.y + by + s2 * 0.12 - this.equip * 0.5 - s * 0.12, this.basePos.z - s2 * 0.15);
    o.rotation.set(this.baseRot.x - s * 0.9, this.baseRot.y + s2 * 0.4, this.baseRot.z + s * 0.3);
    if (this.pull > 0) {
      // draw the bow: bring it towards the centre and tremble at full draw
      const k = this.pull, shake = k >= 1 ? Math.sin(performance.now() / 22) * 0.004 : 0;
      o.position.x -= 0.22 * k; o.position.y += 0.08 * k + shake; o.position.z += 0.12 * k;
      o.rotation.y += 0.5 * k; o.rotation.z -= 0.25 * k;
    }
    this.aim += ((this.game.aiming ? 1 : 0) - this.aim) * Math.min(1, dt * 16);
    if (this.aim > 0.995) this.aim = 1; else if (this.aim < 0.005) this.aim = 0;
    const k = this.kick;
    if (this.flash) {
      // down the sights the bead sits right on the line of fire, in the middle of the screen
      const a = this.aim, mix = (from, to) => from + (to - from) * a, lower = this.equip * 0.5;
      o.position.set(mix(o.position.x, bx * 0.1), mix(o.position.y, by * 0.1 - lower - GUN_SIGHT * 0.4), mix(o.position.z, -0.5) + 0.07 * k);
      o.rotation.set(mix(o.rotation.x, 0) + k * (0.22 - 0.1 * a), mix(o.rotation.y, 0), mix(o.rotation.z, 0));
      // reloading: brought up in front and turned aside, so the grip and the magazine show; a jolt as it clicks in and as the slide shuts
      const g = this.game, p = g.reloadGun ? g.reloadT / GUN_RELOAD : -1, e = reloadTurn(p);
      if (e > 0) {
        const jolt = Math.max(0, 1 - Math.abs(p - GUN_LOADED - 0.03) / 0.05), rack = Math.max(0, 1 - Math.abs(p - GUN_RACK - 0.03) / 0.05);
        o.position.set(o.position.x + (0.16 - o.position.x) * e, o.position.y + (-0.06 - lower - o.position.y) * e + jolt * 0.03, o.position.z + (-0.66 - o.position.z) * e + rack * 0.04);
        o.rotation.x += e * 0.3 + rack * 0.08; o.rotation.y += e * 0.75; o.rotation.z -= e * 0.45;
      }
      poseGun(o, k, !(g.inventory.held && g.inventory.held.ammo > 0), p);
      this.flash.visible = k > 0.7;
      if (k === 1) this.flash.rotation.z = Math.random() * Math.PI;
    }
    this.kick = Math.max(0, k - dt * 5);
    // the shields: the one in use comes up in front
    const up = this.game.shieldUp, main = this.itemId === I.SHIELD;
    this.guard += ((up ? 1 : 0) - this.guard) * Math.min(1, dt * 14);
    if (this.guard < 0.004) this.guard = 0;
    this.offEquip = Math.max(0, this.offEquip - dt * 5);
    if (main) poseShieldView(o, 1, this.guard, this.shieldKick, this.equip + s * 0.4, bx, by);
    if (this.off) poseShieldView(this.off, -1, main ? 0 : this.guard, main ? 0 : this.shieldKick, this.offEquip, bx, by);
    this.shieldKick = Math.max(0, this.shieldKick - dt * 6);
    const c = Math.max(0.12, brightness);
    if (this.off) this.off.material.color.setRGB(c, c, c);
    if (o === this.arm) o.material.color.setRGB(0.85 * c, 0.65 * c, 0.5 * c);
    else if (o.material) o.material.color.setRGB(c, c, c);
  }

  render(renderer, aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
