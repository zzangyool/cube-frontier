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
    if (id <= 0) {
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
    const c = Math.max(0.12, brightness);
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
