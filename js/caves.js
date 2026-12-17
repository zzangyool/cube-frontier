'use strict';
// ===== Caves (gen 2 worlds) =====
// On top of the noise caves (world.js), "worm" carvers: tunnels that wander for up to a hundred blocks, swelling and
// narrowing, now and then splitting in two or opening into a big rounded room, and rare canyons - deep, narrow cracks
// with rough walls. Each tunnel is planned from the seed and the chunk it starts in, so every chunk it passes through
// carves its own part of it the same way.

const CAVE_RANGE = 8;          // chunks a tunnel may reach from the chunk it starts in
const CAVE_CHANCE = 1 / 10;    // share of chunks where tunnels start
const CANYON_CHANCE = 1 / 45;  // share of chunks where a canyon starts

class CaveCarver {
  constructor(world) {
    this.world = world;
    this.seed = world.seed;
  }

  carve(chunk, heights, infos) {
    const R = CAVE_RANGE, TAU = Math.PI * 2;
    const job = { chunk, heights, infos, X0: chunk.cx * CS, Z0: chunk.cz * CS };
    for (let sz = chunk.cz - R; sz <= chunk.cz + R; sz++) for (let sx = chunk.cx - R; sx <= chunk.cx + R; sx++) {
      const rng = mulberry32(hash3i(this.seed, sx, 6029, sz));
      const starts = rng() < CAVE_CHANCE;
      // (a few chunks start many tunnels, most only one or two)
      const n = Math.floor(rng() * (Math.floor(rng() * (Math.floor(rng() * 14) + 1)) + 1));
      if (starts) {
        for (let i = 0; i < n; i++) {
          const x = sx * CS + rng() * CS, z = sz * CS + rng() * CS;
          const y = 6 + rng() * (rng() * 70 + 8);   // mostly deep down
          let tunnels = 1;
          if (rng() < 0.25) {
            // a big rounded room, with tunnels leaving it
            this.tunnel(job, (rng() * 4294967296) >>> 0, x, y, z, 1 + rng() * 6, 0, 0, -1, -1, 0.5);
            tunnels += Math.floor(rng() * 4);
          }
          for (let t = 0; t < tunnels; t++) {
            const yaw = rng() * TAU, pitch = (rng() - 0.5) / 4;
            let width = rng() * 2 + rng();
            if (rng() < 0.1) width *= rng() * rng() * 3 + 1;   // now and then a wide one
            this.tunnel(job, (rng() * 4294967296) >>> 0, x, y, z, width, yaw, pitch, 0, 0, 1);
          }
        }
      }
      if (rng() < CANYON_CHANCE) {
        const x = sx * CS + rng() * CS, z = sz * CS + rng() * CS, y = 20 + rng() * 36;
        const yaw = rng() * TAU, pitch = (rng() - 0.5) / 4, width = (rng() * 2 + rng()) * 2;
        this.canyon(job, (rng() * 4294967296) >>> 0, x, y, z, width, yaw, pitch);
      }
    }
    // sand left over a hole would hang in the air: it has packed into sandstone
    const b = chunk.blocks;
    for (let i = 0; i < 256; i++) {
      const top = Math.min(CH - 2, heights[i]);
      for (let y = 1; y < top; y++) {
        const k = i | (y << 8);
        if (b[k + 256] === B.SAND && (b[k] === B.AIR || b[k] === B.LAVA)) b[k + 256] = B.SANDSTONE;
      }
    }
  }

  // one tunnel; start -1: a room (one wide step); branches split off two thinner tunnels at right angles
  tunnel(job, seed, x, y, z, width, yaw, pitch, start, end, vScale) {
    const rng = mulberry32(seed);
    const range = CAVE_RANGE * CS - CS;
    const cx = job.X0 + 8, cz = job.Z0 + 8;
    if (end <= 0) end = range - Math.floor(rng() * (range / 4));
    let room = false;
    if (start === -1) { start = end >> 1; room = true; }
    const branchAt = Math.floor(rng() * (end / 2)) + (end >> 2);
    const steep = rng() < 1 / 6;
    let dYaw = 0, dPitch = 0;
    for (; start < end; start++) {
      const r = 1.5 + Math.sin(start * Math.PI / end) * width, rv = r * vScale;
      const cp = Math.cos(pitch);
      x += Math.cos(yaw) * cp; y += Math.sin(pitch); z += Math.sin(yaw) * cp;
      pitch *= steep ? 0.92 : 0.7;
      pitch += dPitch * 0.1; yaw += dYaw * 0.1;
      dPitch *= 0.9; dYaw *= 0.75;
      dPitch += (rng() - rng()) * rng() * 2;
      dYaw += (rng() - rng()) * rng() * 4;
      if (!room && start === branchAt && width > 1) {
        this.tunnel(job, (rng() * 4294967296) >>> 0, x, y, z, rng() * 0.5 + 0.5, yaw - Math.PI / 2, pitch / 3, start, end, 1);
        this.tunnel(job, (rng() * 4294967296) >>> 0, x, y, z, rng() * 0.5 + 0.5, yaw + Math.PI / 2, pitch / 3, start, end, 1);
        return;
      }
      if (!room && rng() < 0.25) continue;
      // too far from this chunk to ever reach it?
      const dx = x - cx, dz = z - cz, left = end - start, reach = width + 18;
      if (dx * dx + dz * dz - left * left > reach * reach) return;
      if (x < cx - 16 - r * 2 || z < cz - 16 - r * 2 || x > cx + 16 + r * 2 || z > cz + 16 + r * 2) continue;
      this.blob(job, x, y, z, r, rv, null);
      if (room) break;
    }
  }

  // a canyon: tall and narrow (three times as high as wide), its walls rough from layer to layer
  canyon(job, seed, x, y, z, width, yaw, pitch) {
    const rng = mulberry32(seed);
    const range = CAVE_RANGE * CS - CS;
    const cx = job.X0 + 8, cz = job.Z0 + 8;
    const end = range - Math.floor(rng() * (range / 4));
    const rough = new Float32Array(CH);
    let f = 1;
    for (let i = 0; i < CH; i++) { if (i === 0 || rng() < 1 / 3) f = 1 + rng() * rng(); rough[i] = f * f; }
    let dYaw = 0, dPitch = 0;
    for (let start = 0; start < end; start++) {
      let r = 1.5 + Math.sin(start * Math.PI / end) * width, rv = r * 3;
      r *= rng() * 0.25 + 0.75; rv *= rng() * 0.25 + 0.75;
      const cp = Math.cos(pitch);
      x += Math.cos(yaw) * cp; y += Math.sin(pitch); z += Math.sin(yaw) * cp;
      pitch *= 0.7;
      pitch += dPitch * 0.05; yaw += dYaw * 0.05;
      dPitch *= 0.8; dYaw *= 0.5;
      dPitch += (rng() - rng()) * rng() * 2;
      dYaw += (rng() - rng()) * rng() * 4;
      if (rng() < 0.25) continue;
      const dx = x - cx, dz = z - cz, left = end - start, reach = width + 18;
      if (dx * dx + dz * dz - left * left > reach * reach) return;
      if (x < cx - 16 - r * 2 || z < cz - 16 - r * 2 || x > cx + 16 + r * 2 || z > cz + 16 + r * 2) continue;
      this.blob(job, x, y, z, r, rv, rough);
    }
  }

  // hollow out an ellipsoid (flat-floored) around (x, y, z), the part of it inside the chunk.
  // Never next to water, and never through the roof over the sea or a river.
  blob(job, x, y, z, r, rv, rough) {
    const { chunk, heights, infos, X0, Z0 } = job, b = chunk.blocks;
    const x0 = Math.max(0, Math.floor(x - r) - X0 - 1), x1 = Math.min(16, Math.floor(x + r) - X0 + 1);
    const z0 = Math.max(0, Math.floor(z - r) - Z0 - 1), z1 = Math.min(16, Math.floor(z + r) - Z0 + 1);
    const y0 = Math.max(1, Math.floor(y - rv) - 1), y1 = Math.min(CH - 8, Math.floor(y + rv) + 1);
    if (x0 >= x1 || z0 >= z1 || y0 >= y1) return;
    for (let lz = z0; lz < z1; lz++) for (let lx = x0; lx < x1; lx++) for (let ly = y0 - 1; ly <= y1; ly++) {
      if (ly < 0 || ly >= CH) continue;
      if (B_LIQ[b[bidx(lx, ly, lz)]] === 1) return;
    }
    for (let lz = z0; lz < z1; lz++) {
      const dz = (lz + Z0 + 0.5 - z) / r;
      for (let lx = x0; lx < x1; lx++) {
        const dx = (lx + X0 + 0.5 - x) / r;
        const hz = dx * dx + dz * dz;
        if (hz >= 1) continue;
        const col = lz * 16 + lx, h = heights[col], info = infos[col];
        const wet = h <= SEA + 2 || info.river > 0.05;
        for (let ly = y1 - 1; ly >= y0; ly--) {
          const dy = (ly + 0.5 - y) / rv;
          if (rough ? hz * rough[ly] + dy * dy / 6 >= 1 : dy <= -0.7 || hz + dy * dy >= 1) continue;
          if (wet && ly > h - 6) continue;
          const k = bidx(lx, ly, lz), cur = b[k];
          if (cur === B.BEDROCK || B_LIQ[cur] || cur === B.AIR) continue;
          b[k] = ly <= 10 ? B.LAVA : B.AIR;
        }
      }
    }
  }
}
