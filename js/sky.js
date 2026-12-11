'use strict';
// ===== Sky dome, sun, moon, stars, clouds, day/night colours =====

const DAY_LENGTH = 1200; // seconds per full day

class Sky {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.daylight = 1;
    this.horizon = new THREE.Color();
    this.zenith = new THREE.Color();

    // dome
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: {
        top: { value: new THREE.Color(0x6aa0ff) }, horizon: { value: new THREE.Color(0xb8d4ff) },
        bottom: { value: new THREE.Color(0x3a5a9a) }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
        glow: { value: new THREE.Color(0xff9050) }, glowAmt: { value: 0 },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 glow; uniform float glowAmt;
        varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 1.6), 0.7)) : mix(horizon, bottom, min(1.0, -h * 3.0));
          float s = max(0.0, dot(normalize(vDir), normalize(sunDir)));
          float hz = 1.0 - min(1.0, abs(h) * 2.5);
          c = mix(c, glow, glowAmt * pow(s, 3.0) * hz);
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), this.domeMat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    // stars
    const sp = [];
    const rng = mulberry32(99);
    for (let i = 0; i < 900; i++) {
      const u = rng() * 2 - 1, th = rng() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      sp.push(r * Math.cos(th) * 280, u * 280, r * Math.sin(th) * 280);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    this.group.add(this.stars);

    // sun & moon
    const mk = (canvas, size) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      m.renderOrder = -8; m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.sun = mk(this.sunCanvas(), 70);
    this.moon = mk(this.moonCanvas(), 44);

    // clouds
    const cc = this.cloudCanvas();
    this.cloudTex = new THREE.CanvasTexture(cc);
    this.cloudTex.wrapS = this.cloudTex.wrapT = THREE.RepeatWrapping;
    this.cloudTex.magFilter = THREE.NearestFilter; this.cloudTex.minFilter = THREE.NearestFilter;
    this.cloudSize = 2048;
    this.cloudTex.repeat.set(this.cloudSize / (64 * 12), this.cloudSize / (64 * 12));
    this.cloudMat = new THREE.MeshBasicMaterial({ map: this.cloudTex, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide, fog: true });
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(this.cloudSize, this.cloudSize), this.cloudMat);
    this.clouds.rotation.x = -Math.PI / 2;
    this.clouds.renderOrder = 5;
    scene.add(this.clouds);
    this.cloudOffset = 0;
  }

  sunCanvas() {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const ctx = c.getContext('2d');
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5);
      let a = 0, col = '255,240,180';
      if (d < 7) { a = 1; col = '255,250,220'; }
      else if (d < 9) { a = 0.9; col = '255,226,140'; }
      else if (d < 16) a = Math.pow(1 - (d - 9) / 7, 2) * 0.45;
      if (a > 0) { ctx.fillStyle = `rgba(${col},${a})`; ctx.fillRect(x, y, 1, 1); }
    }
    return c;
  }

  moonCanvas() {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const ctx = c.getContext('2d');
    const rng = mulberry32(5);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d < 6.5) {
        const v = 200 + rng() * 40 | 0;
        ctx.fillStyle = `rgb(${v},${v},${v + 10})`; ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = 'rgb(150,150,165)';
    [[5, 5], [9, 8], [6, 10], [10, 4]].forEach(([x, y]) => ctx.fillRect(x, y, 2, 2));
    return c;
  }

  cloudCanvas() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const n = new SimplexNoise(4242);
    const img = ctx.createImageData(64, 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      // periodic noise via torus mapping
      const ax = x / 64 * Math.PI * 2, ay = y / 64 * Math.PI * 2;
      const v = n.noise3D(Math.cos(ax) * 1.6, Math.sin(ax) * 1.6 + Math.cos(ay) * 1.6, Math.sin(ay) * 1.6) * 0.7 +
        n.noise3D(Math.cos(ax) * 4 + 9, Math.sin(ax) * 4 + Math.cos(ay) * 4, Math.sin(ay) * 4) * 0.3;
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = v > 0.18 ? 255 : 0;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // t in [0,1): 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight
  update(t, camPos, dt, renderDist, underwater) {
    const ang = t * Math.PI * 2;
    const s = Math.sin(ang);
    const sunDir = new THREE.Vector3(Math.cos(ang), s, 0.25).normalize();
    this.group.position.copy(camPos);

    const day = smoothstep(-0.22, 0.25, s);
    this.daylight = 0.18 + day * 0.82;
    const dusk = Math.max(0, 1 - Math.abs(s) / 0.32) * (1 - 0.0);

    const dayTop = new THREE.Color(0x5b93f0), dayHor = new THREE.Color(0xb4d2ff);
    const nightTop = new THREE.Color(0x03050f), nightHor = new THREE.Color(0x0d1428);
    const duskHor = new THREE.Color(0xf09060);
    this.zenith.copy(nightTop).lerp(dayTop, day);
    this.horizon.copy(nightHor).lerp(dayHor, day).lerp(duskHor, dusk * 0.55);

    const u = this.domeMat.uniforms;
    u.top.value.copy(this.zenith);
    u.horizon.value.copy(this.horizon);
    u.bottom.value.copy(this.horizon);
    u.sunDir.value.copy(sunDir);
    u.glowAmt.value = dusk * 0.8;

    this.sun.position.copy(sunDir).multiplyScalar(250);
    this.sun.lookAt(camPos);
    this.moon.position.copy(sunDir).multiplyScalar(-250);
    this.moon.lookAt(camPos);
    this.sun.visible = sunDir.y > -0.2;
    this.moon.visible = sunDir.y < 0.2;

    this.starMat.opacity = Math.max(0, 1 - day * 1.6) * 0.9;
    this.stars.rotation.z = ang;

    // clouds follow the camera, texture scrolls with wind
    this.cloudOffset += dt * 1.2;
    const cs = 64 * 12;
    const cx = Math.floor(camPos.x / cs) * cs, cz = Math.floor(camPos.z / cs) * cs;
    this.clouds.position.set(cx, 130, cz);
    this.cloudTex.offset.set(this.cloudOffset / cs, 0);
    const cl = 0.25 + day * 0.75;
    this.cloudMat.color.setRGB(cl, cl, cl * 1.02);
    this.clouds.visible = !!this.showClouds;

    this.fogColor = underwater ? new THREE.Color(0x14306a).multiplyScalar(0.4 + this.daylight * 0.6) : this.horizon.clone();
  }
}
