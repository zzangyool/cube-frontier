'use strict';
// ===== Sky dome, sun, moon, stars, clouds, day/night colours =====

const DAY_LENGTH = 600; // seconds per full day (10 minutes)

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
    // clouds fade with their own, much longer fog than the land
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: this.cloudTex }, uvTransform: { value: new THREE.Matrix3() }, color: { value: new THREE.Color(1, 1, 1) },
        opacity: { value: 0.82 }, fogColor: { value: new THREE.Color() }, fogNear: { value: 100 }, fogFar: { value: 300 },
      },
      vertexShader: `uniform mat3 uvTransform; varying vec2 vUv; varying float vDist;
        void main(){ vUv = (uvTransform * vec3(uv, 1.0)).xy; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; uniform float opacity; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
        varying vec2 vUv; varying float vDist;
        void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; float f = smoothstep(fogNear, fogFar, vDist);
          gl_FragColor = vec4(mix(color, fogColor, f), opacity * (1.0 - f * f)); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.cloudMat.color = this.cloudMat.uniforms.color.value;
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(this.cloudSize, this.cloudSize), this.cloudMat);
    this.clouds.rotation.x = -Math.PI / 2;
    this.clouds.renderOrder = 5;
    scene.add(this.clouds);
    this.cloudOffset = 0;

    // the End's sky: a dark box of drifting purple-grey murk, the same in every direction
    const et = new THREE.CanvasTexture(this.endSkyCanvas());
    et.wrapS = et.wrapT = THREE.RepeatWrapping; et.repeat.set(3, 3);
    et.magFilter = THREE.NearestFilter; et.minFilter = THREE.NearestFilter;
    this.endSky = new THREE.Mesh(new THREE.BoxGeometry(500, 500, 500),
      new THREE.MeshBasicMaterial({ map: et, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false }));
    this.endSky.renderOrder = -10; this.endSky.frustumCulled = false; this.endSky.visible = false;
    this.group.add(this.endSky);
  }

  endSkyCanvas() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d'), img = ctx.createImageData(64, 64), rng = mulberry32(31), n = new SimplexNoise(77);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const ax = x / 64 * Math.PI * 2, ay = y / 64 * Math.PI * 2;
      const v = n.noise3D(Math.cos(ax) * 1.3, Math.sin(ax) * 1.3 + Math.cos(ay) * 1.3, Math.sin(ay) * 1.3) * 0.5 + 0.5;
      const k = 18 + v * 22 + rng() * 6, i = (y * 64 + x) * 4;
      img.data[i] = k * 0.95; img.data[i + 1] = k * 0.78; img.data[i + 2] = k * 1.05; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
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
  // wx: weather levels { rain, thunder, flash } (0..1); nether: the Nether's fog colour [r, g, b] there (no sky at all);
  // end: in the End (its own dark sky, no sun, moon, stars or clouds)
  update(t, camPos, dt, renderDist, underwater, wx, nether, end) {
    const rain = wx ? wx.rain : 0, thunder = wx ? wx.thunder : 0, flash = wx ? wx.flash : 0;
    const ang = t * Math.PI * 2;
    const s = Math.sin(ang);
    const sunDir = new THREE.Vector3(Math.cos(ang), s, 0.25).normalize();
    this.group.position.copy(camPos);

    // rain dims the day; a thunderstorm darkens it enough for monsters to come out
    const day = smoothstep(-0.22, 0.25, s) * (1 - 0.25 * rain - 0.5 * thunder);
    this.daylight = Math.max(0.18 + day * 0.82, flash * 0.95);
    const dusk = Math.max(0, 1 - Math.abs(s) / 0.32) * (1 - rain);

    const dayTop = new THREE.Color(0x5b93f0), dayHor = new THREE.Color(0xb4d2ff);
    const nightTop = new THREE.Color(0x03050f), nightHor = new THREE.Color(0x0d1428);
    const duskHor = new THREE.Color(0xf09060);
    this.zenith.copy(nightTop).lerp(dayTop, day);
    this.horizon.copy(nightHor).lerp(dayHor, day).lerp(duskHor, dusk * 0.55);
    if (rain > 0) {
      // overcast: colours wash out to grey
      for (const c of [this.zenith, this.horizon]) {
        const g = (c.r * 0.3 + c.g * 0.59 + c.b * 0.11) * (1 - 0.25 * thunder);
        c.lerp(new THREE.Color(g, g, g * 1.05), rain * 0.8);
      }
    }
    if (flash > 0) { this.zenith.lerp(new THREE.Color(0.85, 0.88, 1), flash * 0.7); this.horizon.lerp(new THREE.Color(0.9, 0.92, 1), flash * 0.7); }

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
    this.sun.visible = sunDir.y > -0.2 && rain < 0.95;
    this.moon.visible = sunDir.y < 0.2 && rain < 0.95;
    this.sun.material.opacity = this.moon.material.opacity = 1 - rain;

    this.starMat.opacity = Math.max(0, 1 - day * 1.6) * 0.9 * (1 - rain);
    this.stars.rotation.z = ang;

    // clouds follow the camera, texture scrolls with wind (faster in a storm)
    this.cloudOffset += dt * (1.2 + rain * 2);
    const cs = 64 * 12;
    const cx = Math.floor(camPos.x / cs) * cs, cz = Math.floor(camPos.z / cs) * cs;
    this.clouds.position.set(cx, 130, cz);
    this.cloudTex.offset.set(this.cloudOffset / cs, 0);
    this.cloudTex.updateMatrix();
    const cu = this.cloudMat.uniforms;
    cu.uvTransform.value.copy(this.cloudTex.matrix);
    const cl = (0.25 + day * 0.75) * (1 - rain * 0.45);
    this.cloudMat.color.setRGB(cl, cl, cl * 1.02);
    cu.opacity.value = 0.82 + rain * 0.13;
    this.clouds.visible = !!this.showClouds;

    this.fogColor = underwater ? new THREE.Color(0x14306a).multiplyScalar(0.4 + this.daylight * 0.6) : this.horizon.clone();
    if (nether) {
      const c = new THREE.Color(nether[0], nether[1], nether[2]);
      u.top.value.copy(c); u.horizon.value.copy(c); u.bottom.value.copy(c); u.glowAmt.value = 0;
      this.sun.visible = this.moon.visible = false; this.starMat.opacity = 0; this.clouds.visible = false;
      if (!underwater) this.fogColor = c;
    }
    this.endSky.visible = !!end;
    this.dome.visible = !end;
    if (end) {
      const c = new THREE.Color(END_FOG[0], END_FOG[1], END_FOG[2]);
      this.sun.visible = this.moon.visible = false; this.starMat.opacity = 0; this.clouds.visible = false;
      if (!underwater) this.fogColor = c;
    }
    cu.fogColor.value.copy(this.fogColor);
    cu.fogNear.value = renderDist * CS * 0.9;
    cu.fogFar.value = renderDist * CS * 2.6;
  }
}
