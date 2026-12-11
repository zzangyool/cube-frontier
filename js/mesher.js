'use strict';
// ===== Chunk mesher: light propagation (sky + block), ambient occlusion, face culling =====
// Works on a 32x32 padded region (chunk + 8 blocks on each side) so light and
// faces are continuous across chunk borders.

const RW = 32, RP = 8, RA = RW * RW, R_VOL = RA * CH, R_MASK = R_VOL - 1;
const rBlocks = new Uint8Array(R_VOL);
const rSky = new Uint8Array(R_VOL);
const rBlk = new Uint8Array(R_VOL);
const lightQ = new Int32Array(R_VOL);

// face order: +X, -X, +Y, -Y, +Z, -Z
const FACE_DEF = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], o: [1, 0, 1], shade: 0.62 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], o: [0, 0, 0], shade: 0.62 },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], o: [0, 1, 1], shade: 1.0 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], o: [0, 0, 0], shade: 0.5 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], o: [0, 0, 1], shade: 0.82 },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], o: [1, 0, 0], shade: 0.82 },
];
const FACE_OFF = FACE_DEF.map(f => f.n[0] + f.n[2] * RW + f.n[1] * RA);
const AO_CURVE = [0.42, 0.62, 0.8, 1.0];
const UV_EPS = 1 / 4096;

class GeoBuilder {
  constructor() { this.alloc(8192); }
  alloc(nv) {
    this.cap = nv;
    this.pos = new Float32Array(nv * 3);
    this.uv = new Float32Array(nv * 2);
    this.lt = new Float32Array(nv * 3);
    this.idx = new Uint32Array(nv * 1.5);
    this.vc = 0; this.ic = 0;
  }
  reset() { this.vc = 0; this.ic = 0; }
  grow() {
    const o = this;
    const pos = o.pos, uv = o.uv, lt = o.lt, idx = o.idx, vc = o.vc, ic = o.ic;
    this.alloc(this.cap * 2);
    this.pos.set(pos.subarray(0, vc * 3)); this.uv.set(uv.subarray(0, vc * 2));
    this.lt.set(lt.subarray(0, vc * 3)); this.idx.set(idx.subarray(0, ic));
    this.vc = vc; this.ic = ic;
  }
  vert(x, y, z, u, v, s, b, sh) {
    const i = this.vc++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
    this.lt[i * 3] = s; this.lt[i * 3 + 1] = b; this.lt[i * 3 + 2] = sh;
  }
  quadIdx(flip) {
    if (this.ic + 6 > this.idx.length) this.grow();
    const b = this.vc - 4, I = this.idx;
    let k = this.ic;
    if (!flip) { I[k++] = b; I[k++] = b + 1; I[k++] = b + 2; I[k++] = b; I[k++] = b + 2; I[k++] = b + 3; }
    else { I[k++] = b + 1; I[k++] = b + 2; I[k++] = b + 3; I[k++] = b + 1; I[k++] = b + 3; I[k++] = b; }
    this.ic = k;
  }
  ensure(nv) { while (this.vc + nv > this.cap) this.grow(); }
  toGeometry() {
    if (this.vc === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.vc * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, this.vc * 2), 2));
    g.setAttribute('aLight', new THREE.BufferAttribute(this.lt.slice(0, this.vc * 3), 3));
    const idx = this.vc > 65535 ? this.idx.slice(0, this.ic) : Uint16Array.from(this.idx.subarray(0, this.ic));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(16, CH, 16));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, CH / 2, 8), Math.sqrt(8 * 8 * 2 + (CH / 2) * (CH / 2)));
    return g;
  }
}

const geoOpaque = new GeoBuilder();
const geoTrans = new GeoBuilder();

function gatherRegion(world, chunk) {
  let H = 0;
  const neigh = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const n = world.getChunk(chunk.cx + dx, chunk.cz + dz);
    neigh.push(n);
    if (n && n.maxY > H) H = n.maxY;
  }
  H = Math.min(CH, H + 2);
  rBlocks.fill(0, 0, RA * H);
  let k = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const n = neigh[k++];
    const rx0 = Math.max(0, dx * 16 + RP), rx1 = Math.min(RW - 1, dx * 16 + RP + 15);
    const rz0 = Math.max(0, dz * 16 + RP), rz1 = Math.min(RW - 1, dz * 16 + RP + 15);
    const len = rx1 - rx0 + 1;
    if (!n) {
      // unknown neighbour: treat as solid stone so no faces/light leak
      for (let y = 0; y < H; y++) for (let rz = rz0; rz <= rz1; rz++) rBlocks.fill(B.STONE, rx0 + rz * RW + y * RA, rx0 + rz * RW + y * RA + len);
      continue;
    }
    const src = n.blocks;
    const lx0 = rx0 - dx * 16 - RP;
    for (let y = 0; y < H; y++) {
      for (let rz = rz0; rz <= rz1; rz++) {
        const lz = rz - dz * 16 - RP;
        const si = lx0 | (lz << 4) | (y << 8);
        rBlocks.set(src.subarray(si, si + len), rx0 + rz * RW + y * RA);
      }
    }
  }
  return H;
}

function propagate(arr, head, tail, H) {
  const top = H - 1;
  while (head !== tail) {
    const i = lightQ[head]; head = (head + 1) & R_MASK;
    const l = arr[i];
    if (l <= 1) continue;
    const x = i & 31, z = (i >> 5) & 31, y = i >> 10;
    for (let f = 0; f < 6; f++) {
      let n;
      switch (f) {
        case 0: if (x === 31) continue; n = i + 1; break;
        case 1: if (x === 0) continue; n = i - 1; break;
        case 2: if (z === 31) continue; n = i + RW; break;
        case 3: if (z === 0) continue; n = i - RW; break;
        case 4: if (y === top) continue; n = i + RA; break;
        default: if (y === 0) continue; n = i - RA;
      }
      const nb = rBlocks[n];
      if (B_OPAQUE[nb]) continue;
      const nl = l - 1 - B_ATTEN[nb];
      if (nl > arr[n]) { arr[n] = nl; lightQ[tail] = n; tail = (tail + 1) & R_MASK; }
    }
  }
}

function computeLight(H) {
  const vol = RA * H;
  // sky: straight down from the top
  for (let c = 0; c < RA; c++) {
    let l = 15;
    for (let y = H - 1; y >= 0; y--) {
      const i = c + y * RA, b = rBlocks[i];
      if (B_OPAQUE[b]) l = 0;
      else if (l > 0 && B_ATTEN[b]) { l -= B_ATTEN[b]; if (l < 0) l = 0; }
      rSky[i] = l;
    }
  }
  // seed horizontal / downward spreading where neighbours are darker
  let tail = 0;
  for (let i = 0; i < vol; i++) {
    const l = rSky[i];
    if (l < 2) continue;
    const x = i & 31, z = (i >> 5) & 31;
    const t = l - 1;
    if ((x < 31 && rSky[i + 1] < t && !B_OPAQUE[rBlocks[i + 1]]) ||
      (x > 0 && rSky[i - 1] < t && !B_OPAQUE[rBlocks[i - 1]]) ||
      (z < 31 && rSky[i + RW] < t && !B_OPAQUE[rBlocks[i + RW]]) ||
      (z > 0 && rSky[i - RW] < t && !B_OPAQUE[rBlocks[i - RW]]) ||
      (i >= RA && rSky[i - RA] < t && !B_OPAQUE[rBlocks[i - RA]])) {
      lightQ[tail++] = i;
    }
  }
  propagate(rSky, 0, tail & R_MASK, H);
  // block light
  rBlk.fill(0, 0, vol);
  tail = 0;
  for (let i = 0; i < vol; i++) {
    const e = B_EMIT[rBlocks[i]];
    if (e) { rBlk[i] = e; lightQ[tail++] = i; }
  }
  propagate(rBlk, 0, tail & R_MASK, H);
}

// light only (no geometry): used for chunks the host keeps loaded around LAN friends
function lightChunk(world, chunk) {
  const H = gatherRegion(world, chunk);
  computeLight(H);
  storeLight(chunk, H);
  return H;
}

function storeLight(chunk, H) {
  // store light for this chunk (used by entities / hand / particles / mob spawning)
  chunk.lightStale = false;
  if (!chunk.light) chunk.light = new Uint8Array(CHUNK_VOL);
  const L = chunk.light;
  for (let y = 0; y < CH; y++) {
    for (let z = 0; z < 16; z++) {
      const ri = RP + (z + RP) * RW + y * RA, li = (z << 4) | (y << 8);
      if (y >= H) { L.fill(0xf0, li, li + 16); continue; }
      for (let x = 0; x < 16; x++) L[li + x] = (rSky[ri + x] << 4) | rBlk[ri + x];
    }
  }
}

function meshChunk(world, chunk) {
  const H = lightChunk(world, chunk);
  geoOpaque.reset(); geoTrans.reset();
  const yMax = Math.min(chunk.maxY, H - 1);
  const top = H - 1;

  // helpers reading the region with y bounds
  const blockAt = (i, y) => (y < 0 ? B.BEDROCK : y > top ? B.AIR : rBlocks[i]);

  for (let y = 0; y <= yMax; y++) {
    for (let z = RP; z < RP + 16; z++) {
      for (let x = RP; x < RP + 16; x++) {
        const i = x + z * RW + y * RA;
        const b = rBlocks[i];
        if (b === 0) continue;
        const rt = B_RENDER[b];
        const lx = x - RP, lz = z - RP;
        if (rt === R_CUBE || rt === R_FLUID) {
          const isFluid = rt === R_FLUID;
          const out = B_TRANS[b] ? geoTrans : geoOpaque;
          const lowered = isFluid && blockAt(i + RA, y + 1) !== b;
          const tiles = B_FACES[b];
          for (let f = 0; f < 6; f++) {
            const ny = f === 2 ? y + 1 : f === 3 ? y - 1 : y;
            const ni = i + FACE_OFF[f];
            const nb = blockAt(ni, ny);
            if (nb !== 0) {
              if (B_OPAQUE[nb]) continue;
              if (nb === b && B_CULLSELF[b]) continue;
              if (isFluid && B_RENDER[nb] === R_FLUID && f !== 2) continue;
            }
            if (isFluid && f === 3 && nb !== 0 && B_SOLID[nb]) continue;
            emitFace(out, f, lx, y, lz, i, ny, tiles[f], lowered, isFluid, top);
          }
        } else if (rt === R_CROSS) {
          emitCross(geoOpaque, lx, y, lz, i, B_FACES[b][0]);
        } else if (rt === R_TORCH) {
          emitTorch(geoOpaque, lx, y, lz, i, B_FACES[b][0]);
        }
      }
    }
  }
  return { opaque: geoOpaque.toGeometry(), trans: geoTrans.toGeometry() };
}

function emitFace(out, f, x, y, z, i, ny, tile, lowered, isFluid, top) {
  const F = FACE_DEF[f];
  const n = F.n, u = F.u, v = F.v, o = F.o;
  const ni = i + FACE_OFF[f];
  const uOff = u[0] + u[2] * RW + u[1] * RA;
  const vOff = v[0] + v[2] * RW + v[1] * RA;
  const tuv = tileUV(tile);
  const du = tuv.u1 - tuv.u0;
  out.ensure(4);
  let ao0 = 3, ao1 = 3, ao2 = 3, ao3 = 3;
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const aos = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const a = corners[c][0], bb = corners[c][1];
    const su = a ? 1 : -1, sv = bb ? 1 : -1;
    const s1i = ni + su * uOff, s2i = ni + sv * vOff, cci = ni + su * uOff + sv * vOff;
    const s1y = ny + su * u[1], s2y = ny + sv * v[1], ccy = ny + su * u[1] + sv * v[1];
    const s1 = (s1y < 0 ? 1 : s1y > top ? 0 : B_OPAQUE[rBlocks[s1i]]);
    const s2 = (s2y < 0 ? 1 : s2y > top ? 0 : B_OPAQUE[rBlocks[s2i]]);
    const cc = (ccy < 0 ? 1 : ccy > top ? 0 : B_OPAQUE[rBlocks[cci]]);
    const ao = (s1 && s2) ? 0 : 3 - (s1 + s2 + cc);
    aos[c] = ao;
    // smooth light: average of non-opaque cells around the vertex
    let sky, blk, cnt;
    if (ny > top) { sky = 15; blk = 0; } else if (ny < 0) { sky = 0; blk = 0; } else { sky = rSky[ni]; blk = rBlk[ni]; }
    cnt = 1;
    if (!s1) { if (s1y > top) { sky += 15; } else { sky += rSky[s1i]; blk += rBlk[s1i]; } cnt++; }
    if (!s2) { if (s2y > top) { sky += 15; } else { sky += rSky[s2i]; blk += rBlk[s2i]; } cnt++; }
    if (!cc && !(s1 && s2)) { if (ccy > top) { sky += 15; } else { sky += rSky[cci]; blk += rBlk[cci]; } cnt++; }
    // corner position
    let px = x + o[0] + a * u[0] + bb * v[0];
    let py = y + o[1] + a * u[1] + bb * v[1];
    let pz = z + o[2] + a * u[2] + bb * v[2];
    if (lowered && py === y + 1) py = y + 0.875;
    let tv = bb;
    if (lowered && f !== 2 && f !== 3 && bb === 1) tv = 0.875;
    const uu = tuv.u0 + UV_EPS + a * (du - 2 * UV_EPS);
    const vv = tuv.v0 + UV_EPS + tv * (du - 2 * UV_EPS);
    const aoF = isFluid ? 1 : AO_CURVE[ao];
    out.vert(px, py, pz, uu, vv, sky / cnt / 15, blk / cnt / 15, F.shade * aoF);
  }
  ao0 = aos[0]; ao1 = aos[1]; ao2 = aos[2]; ao3 = aos[3];
  out.quadIdx(ao0 + ao2 < ao1 + ao3);
}

function emitCross(out, x, y, z, i, tile) {
  const t = tileUV(tile), s = rSky[i] / 15, bl = rBlk[i] / 15;
  const u0 = t.u0 + UV_EPS, u1 = t.u1 - UV_EPS, v0 = t.v0 + UV_EPS, v1 = t.v1 - UV_EPS;
  const a = 0.15, b2 = 0.85;
  const quads = [
    [[a, 0, a], [b2, 0, b2], [b2, 1, b2], [a, 1, a]],
    [[b2, 0, b2], [a, 0, a], [a, 1, a], [b2, 1, b2]],
    [[b2, 0, a], [a, 0, b2], [a, 1, b2], [b2, 1, a]],
    [[a, 0, b2], [b2, 0, a], [b2, 1, a], [a, 1, b2]],
  ];
  out.ensure(16);
  for (const q of quads) {
    out.vert(x + q[0][0], y + q[0][1], z + q[0][2], u0, v0, s, bl, 0.9);
    out.vert(x + q[1][0], y + q[1][1], z + q[1][2], u1, v0, s, bl, 0.9);
    out.vert(x + q[2][0], y + q[2][1], z + q[2][2], u1, v1, s, bl, 0.9);
    out.vert(x + q[3][0], y + q[3][1], z + q[3][2], u0, v1, s, bl, 0.9);
    out.quadIdx(false);
  }
}

function emitTorch(out, x, y, z, i, tile) {
  const t = tileUV(tile), s = rSky[i] / 15;
  const px = 1 / ATLAS_PX;
  const tu0 = t.col * 16 * px, tvBottom = t.v0;
  const u0 = tu0 + 7 * px, u1 = tu0 + 9 * px;
  const v0 = tvBottom + UV_EPS, v1 = tvBottom + 11 * px;
  const x0 = x + 7 / 16, x1 = x + 9 / 16, z0 = z + 7 / 16, z1 = z + 9 / 16, y0 = y, y1 = y + 11 / 16;
  out.ensure(20);
  const sides = [
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
  ];
  for (const q of sides) {
    out.vert(q[0][0], q[0][1], q[0][2], u0, v0, s, 1, 1);
    out.vert(q[1][0], q[1][1], q[1][2], u1, v0, s, 1, 1);
    out.vert(q[2][0], q[2][1], q[2][2], u1, v1, s, 1, 1);
    out.vert(q[3][0], q[3][1], q[3][2], u0, v1, s, 1, 1);
    out.quadIdx(false);
  }
  // top (flame)
  const fv0 = tvBottom + 9 * px, fv1 = tvBottom + 11 * px - UV_EPS;
  out.vert(x0, y1, z1, u0, fv0, s, 1, 1);
  out.vert(x1, y1, z1, u1, fv0, s, 1, 1);
  out.vert(x1, y1, z0, u1, fv1, s, 1, 1);
  out.vert(x0, y1, z0, u0, fv1, s, 1, 1);
  out.quadIdx(false);
}

// ----- voxel shader -----
const VOXEL_VS = `
attribute vec3 aLight;
varying vec2 vUv;
varying vec3 vLight;
varying float vDist;
void main() {
  vUv = uv;
  vLight = aLight;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const VOXEL_FS = `
uniform sampler2D map;
uniform float daylight;
uniform vec3 fogColor;
uniform float fogNear;
uniform float fogFar;
uniform float alphaTest;
uniform float opacity;
varying vec2 vUv;
varying vec3 vLight;
varying float vDist;
void main() {
  vec4 tex = texture2D(map, vUv);
  if (tex.a < alphaTest) discard;
  float sky = pow(0.8, (1.0 - vLight.x) * 15.0) * daylight;
  float blk = vLight.y > 0.01 ? pow(0.8, (1.0 - vLight.y) * 15.0) : 0.0;
  vec3 light = max(vec3(sky), vec3(blk) * vec3(1.0, 0.86, 0.66));
  light = max(light, vec3(0.035));
  vec3 col = tex.rgb * light * vLight.z;
  float f = smoothstep(fogNear, fogFar, vDist);
  gl_FragColor = vec4(mix(col, fogColor, f), tex.a * opacity);
}`;

function makeVoxelMaterials(texture) {
  const shared = {
    map: { value: texture }, daylight: { value: 1 }, fogColor: { value: new THREE.Color(0xa8c8ff) },
    fogNear: { value: 60 }, fogFar: { value: 100 },
  };
  const opaque = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, shared, { alphaTest: { value: 0.5 }, opacity: { value: 1 } }),
    vertexShader: VOXEL_VS, fragmentShader: VOXEL_FS,
  });
  const trans = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, shared, { alphaTest: { value: 0.01 }, opacity: { value: 1 } }),
    vertexShader: VOXEL_VS, fragmentShader: VOXEL_FS,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  return { opaque, trans, shared };
}
