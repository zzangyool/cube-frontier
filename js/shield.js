'use strict';
// ===== The shield: its model, how it is held, and what it stops =====
// Held up with the right mouse button, from the left hand (the inventory's own slot for it) or from the main hand.
// It guards the half in front of its holder, a moment after it goes up: blows, arrows, bullets, fireballs and blasts from
// there do nothing to them, and wear the shield instead. An axe knocks it aside for a while.
// Each player's own game decides what their shield stops (Game.blockHit); on a LAN host a friend's shield is also worked
// out from what they last sent, so an arrow bounces off it and a monster is pushed back (RemotePlayer.damage in net.js).

const SHIELD_RAISE = 0.25;   // seconds from raising it until it stops anything
const SHIELD_SLOW = 0.2;     // how fast one walks behind it, in parts of the usual speed
const SHIELD_DISABLE = 5;    // seconds it can't be used after an axe hit it

function isShield(s) { return !!s && s.id === I.SHIELD; }

function holdsAxe(s) { return !!(s && ITEMS[s.id] && ITEMS[s.id].tool && ITEMS[s.id].tool.type === 'axe'); }

// what stopping a hit of n damage takes off it: nothing for a weak one
function shieldWear(n) { return n >= 3 ? 1 + Math.floor(n) : 0; }

// does something at (x, z) come from the half in front of somebody standing at pos and looking along yaw?
function inFront(pos, yaw, at) {
  return -Math.sin(yaw) * (at.x - pos.x) - Math.cos(yaw) * (at.z - pos.z) > 1e-6;
}

// where a hit on somebody's shield is seen and heard
function shieldSpot(pl) { return [pl.pos.x - Math.sin(pl.yaw) * 0.6, pl.pos.y + 1.1, pl.pos.z - Math.cos(pl.yaw) * 0.6]; }

// a monster whose blow met a shield is thrown back a little
function shieldPush(m, from) {
  if (!m || !m.alive || !m.vel || m.def.heavy || m.def.boss || m.def.static) return;
  const dx = m.pos.x - from.x, dz = m.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
  m.vel.x = dx / d * 5; m.vel.z = dz / d * 5;
  if (m.onGround || m.inWater) m.vel.y = 3.5;
  m.onGround = false;
}

// ---------- the model ----------
// painted boards in a bronze frame (SHIELD_PAL in blocks.js), bent back a little towards its sides; bare wood and a grip
// behind. 16 units of the pattern are 1 long; its front is towards +Z, its top towards +Y, the grip in the middle.
const SHIELD_ROWS = 19;
let SHIELD_GEO = null;
function shieldGeometry() {
  if (SHIELD_GEO) return SHIELD_GEO;
  const rows = shieldPattern(SHIELD_ROWS), u = 1 / 16, boxes = [], rgb = c => c.map(v => v / 255);
  const wood = [[0.5, 0.35, 0.2], [0.43, 0.3, 0.17]], strap = [0.3, 0.19, 0.11];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    const px = (x - 6.5) * u, py = (SHIELD_ROWS / 2 - 0.5 - y) * u, z = -0.035 * Math.abs(x - 6.5) * Math.abs(x - 6.5) * u;
    const frame = ch === 'r' || ch === 'R' || ch === 'g' || ch === 'G', front = frame ? 1.4 : 0.8;
    boxes.push([u, u, front * u, px, py, z + front * u / 2, rgb(SHIELD_PAL[ch])]);
    boxes.push([u, u, 0.8 * u, px, py, z - 0.4 * u, ch === 'r' || ch === 'R' ? rgb(SHIELD_PAL.R) : wood[(x >> 1) & 1]]);
  }));
  for (const s of [-1, 1]) boxes.push([1.2 * u, 1.4 * u, 2.2 * u, 0, s * 2.6 * u, -1.6 * u, strap]);
  boxes.push([1.2 * u, 6.6 * u, 1.1 * u, 0, 0, -2.9 * u, strap]);
  return (SHIELD_GEO = gunBoxes(boxes));
}

// (the geometry is shared; the material is the caller's to dispose of)
function makeShieldMesh() { return new THREE.Mesh(shieldGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true })); }

// in the player's own view. side: -1 the left hand, 1 the main hand; k: 0 carried .. 1 held up; kick: 1 as a hit lands on
// it .. 0; lower: how far it is still coming up from below (after it was taken in hand); bx, by: the sway of walking
function poseShieldView(m, side, k, kick, lower, bx, by) {
  const mix = (a, b) => a + (b - a) * k;
  m.scale.setScalar(mix(0.52, 0.6));
  m.position.set(side * mix(0.62, 0.3) + bx, mix(-0.56, -0.3) + by - lower * 0.6 - kick * 0.02, mix(-0.82, -0.72) + kick * 0.09);
  m.rotation.set(mix(0.12, 0.05) + kick * 0.12, Math.PI + side * mix(0.95, 0.22), side * mix(-0.16, -0.05));
}

// on another player's arm (a pivot at the shoulder, the arm hanging down). side: 1 the left arm, -1 the right one; k: 0
// carried against the outside of the arm .. 1 held up in front of them, where they look (pitch)
function poseShieldArm(m, arm, side, k, pitch, kick) {
  const P = AVATAR_PX;
  arm.rotation.x += (-1.2 - pitch * 0.6 + 0.2 * kick - arm.rotation.x) * k;
  arm.rotation.z += (-side * 0.45 - arm.rotation.z) * k;
  m.scale.setScalar(16 * P);
  const back = new THREE.Quaternion().setFromEuler(arm.rotation).invert();   // from the body's directions to the arm's
  const front = back.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch * 0.6, 0, 0)));
  const ahead = new THREE.Vector3(-side * 0.5, 1, 3.2).multiplyScalar(P).applyQuaternion(back);
  m.quaternion.setFromEuler(new THREE.Euler(0, side * Math.PI / 2, 0)).slerp(front, k);
  m.position.set(side * 3.6 * P, -6.5 * P, 0).lerp(ahead.add(new THREE.Vector3(0, -8.5 * P, 0)), k);
}
