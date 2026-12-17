'use strict';
// ===== Rails: how a new rail joins up with the ones around it, and the line a minecart follows =====
// Every rail joins two sides of its cell (facings). A flat rail's ends are at its own level; a slope's high end is a
// level up. A curve joins two neighbouring sides. Powered rails don't bend.

function railOf(id) { return id > 0 && BLOCKS[id] ? BLOCKS[id].rail || null : null; }
const oppFace = f => (f + 2) & 3;

// the rail block with these ends (and the end it rises towards); 0 when there's no such rail
function railShapeId(powered, on, a, b, up) {
  if (a === b) b = oppFace(a);
  const straight = oppFace(a) === b;
  if (up >= 0 && (!straight || (up !== a && up !== b))) return 0;
  if (powered) {
    if (!straight) return 0;
    return B.POWERED_RAIL + (up >= 0 ? 2 + up : a & 1) + (on ? 0 : 6);
  }
  if (up >= 0) return B.RAIL_SLOPE + up;
  if (straight) return B.RAIL + (a & 1);
  return B.RAIL_CURVE + (((b - a) & 3) === 1 ? a : b);
}

// does rail r (at its own level) end on side f at the height `high` (true: a level up)?
function railEnds(r, f, high) { return r.ends.includes(f) && (r.up === f) === high; }

// the rail that rail (x, y, z) leads on to through its side f: { x, y, z } or null
function railLink(w, x, y, z, f) {
  const r = railOf(w.getBlock(x, y, z));
  if (!r || !r.ends.includes(f)) return null;
  const nx = x + FACE_DIRS[f][0], nz = z + FACE_DIRS[f][1], o = oppFace(f);
  const at = (ny, high) => { const n = railOf(w.getBlock(nx, ny, nz)); return n && railEnds(n, o, high) ? { x: nx, y: ny, z: nz } : null; };
  // a high end meets a rail's low end a level up; a low end meets a low end level with it or a slope's top coming up
  return r.up === f ? at(y + 1, false) : at(y, false) || at(y - 1, true);
}

// the ends of rail (x, y, z) that lead on to another rail, leaving out any towards the cell (sx, sz)
function railLinks(w, x, y, z, sx, sz) {
  const r = railOf(w.getBlock(x, y, z));
  if (!r) return [];
  return r.ends.filter(f => !(x + FACE_DIRS[f][0] === sx && z + FACE_DIRS[f][1] === sz) && railLink(w, x, y, z, f));
}

// the shape rail (x, y, z) would take to also end on side `side` (high: that end a level up), keeping the end that
// already leads somewhere; 0 when it can't (it's joined both ways already, or it would have to bend and can't)
function railTurnedId(w, x, y, z, side, high, sx, sz) {
  const id = w.getBlock(x, y, z), r = railOf(id);
  if (!r) return 0;
  if (railEnds(r, side, high)) return id;
  const links = railLinks(w, x, y, z, sx, sz);
  if (links.length >= 2) return 0;
  const keep = links.length ? links[0] : -1;
  if (keep === side) return 0;
  const keepHigh = keep >= 0 && r.up === keep;
  if (keepHigh && high) return 0;
  const up = high ? side : keepHigh ? keep : -1;
  return railShapeId(r.powered, r.on, side, keep >= 0 ? keep : oppFace(side), up);
}

// a rail was just laid at (x, y, z), running the way the player looks (`look`, a facing): give it the shape that
// joins it to the rails around it, then turn those towards it
function shapeNewRail(w, x, y, z, look) {
  const id = w.getBlock(x, y, z), r = railOf(id);
  if (!r) return;
  // neighbours that could join it: { f, dy } (dy: the neighbour is a level up or down)
  const cands = [];
  for (let f = 0; f < 4; f++) {
    const nx = x + FACE_DIRS[f][0], nz = z + FACE_DIRS[f][1];
    for (const dy of [0, 1, -1]) {
      if (!railOf(w.getBlock(nx, y + dy, nz))) continue;
      // (a neighbour a level down has to rise towards this rail; one a level up meets it with its low end)
      if (railTurnedId(w, nx, y + dy, nz, oppFace(f), dy === -1, x, z)) { cands.push({ f, dy }); break; }
    }
  }
  const has = f => cands.find(c => c.f === f);
  let pick = null;
  // two ends opposite each other (along the way the player looks first), a corner, or a single end
  for (const a of [look & 1, (look + 1) & 1]) if (!pick && has(a) && has(a + 2) && !(has(a).dy === 1 && has(a + 2).dy === 1)) pick = [has(a), has(a + 2)];
  if (!pick && !r.powered) {
    for (let c = 0; c < 4 && !pick; c++) {
      const p = has(c), q = has((c + 1) & 3);
      if (p && q && p.dy < 1 && q.dy < 1) pick = [p, q];
    }
  }
  if (!pick && cands.length) pick = [cands.find(c => (c.f & 1) === (look & 1)) || cands[0]];
  let nid;
  if (!pick) nid = railShapeId(r.powered, r.on, look, oppFace(look), -1);
  else {
    const a = pick[0], b = pick[1];
    const up = a.dy === 1 ? a.f : b && b.dy === 1 ? b.f : -1;
    nid = railShapeId(r.powered, r.on, a.f, b ? b.f : oppFace(a.f), up);
  }
  if (nid && nid !== id) w.setBlock(x, y, z, nid);
  // turn the chosen neighbours towards it
  for (const c of pick || []) {
    const nx = x + FACE_DIRS[c.f][0], ny = y + c.dy, nz = z + FACE_DIRS[c.f][1];
    const tid = railTurnedId(w, nx, ny, nz, oppFace(c.f), c.dy === -1, x, z);
    if (tid && tid !== w.getBlock(nx, ny, nz)) w.setBlock(nx, ny, nz, tid);
  }
}

// switch a powered rail on or off (right-click): off, it brakes carts
function togglePoweredRail(w, x, y, z) {
  const r = railOf(w.getBlock(x, y, z));
  if (!r || !r.powered) return false;
  return w.setBlock(x, y, z, railShapeId(true, !r.on, r.ends[0], r.ends[1], r.up));
}

// the line a minecart follows along rail (x, y, z): from the middle of one end's side to the other's, rising with
// the slope. { x0, y0, z0, x1, y1, z1, len, r }
function railSegment(w, x, y, z) {
  const r = railOf(w.getBlock(x, y, z));
  if (!r) return null;
  const [a, b] = r.ends;
  const x0 = x + 0.5 + FACE_DIRS[a][0] * 0.5, z0 = z + 0.5 + FACE_DIRS[a][1] * 0.5;
  const x1 = x + 0.5 + FACE_DIRS[b][0] * 0.5, z1 = z + 0.5 + FACE_DIRS[b][1] * 0.5;
  return { x0, z0, y0: y + (r.up === a ? 1 : 0), x1, z1, y1: y + (r.up === b ? 1 : 0), len: Math.hypot(x1 - x0, z1 - z0), r, a, b, x, y, z };
}
