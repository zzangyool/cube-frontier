'use strict';
// ===== Touch controls: play on a tablet with a keyboard and no mouse =====
// Touch mode turns on at the first touch (or at once on a device whose only pointer is a finger) and off again when a
// mouse button is pressed. In touch mode there is no pointer lock: swiping the screen turns the view, and two buttons at
// the bottom right do what the mouse buttons do (hold them to keep the button pressed). A finger on one of them can still
// slide to turn the view, so a block can be mined or the bow aimed with one finger. The hotbar can be tapped, and a pause
// button sits at the top right (some tablet keyboards have no Esc key). The inventory's own touch handling is in ui.js.

const TOUCH_TURN = 4.2;     // radians turned by a swipe across the longer side of the screen (at sensitivity 1)
const TOUCH_SLOP = 8;       // px a finger on a button may wobble before it starts turning the view

class TouchControls {
  constructor(game) {
    this.g = game;
    this.on = false;
    this.shift = false;       // Shift held on the keyboard (for Shift+tap in the inventory)
    this.ptrs = new Map();    // pointerId -> { x, y, x0, y0, btn, el, turning }: fingers that turn the view (btn: mouse button held, -1: none)

    // the buttons: left = the left mouse button (break / attack), right = the right one (place / use)
    const icon = id => `<img src="${ICON_URL[id]}" alt="">`;
    const attack = document.getElementById('t-attack'), use = document.getElementById('t-use');
    attack.innerHTML = icon(I.IRON_PICKAXE) + '<span>부수기</span>';
    use.innerHTML = icon(B.GRASS) + '<span>놓기·사용</span>';
    this.bindButton(attack, 0);
    this.bindButton(use, 2);
    // (not a <button>: one that kept focus would be pressed again by Space, the jump key)
    document.getElementById('t-pause').addEventListener('pointerdown', e => {
      e.preventDefault();
      if (this.g.state !== 'playing') return;
      Sound.init(); Sound.click();
      this.g.pause();
    });

    const canvas = game.canvas;
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      const g = this.g;
      if (g.state === 'chat') { g.closeChat(''); return; }
      if (g.state !== 'playing') return;
      Sound.init();
      this.track(e, -1, null);
    });
    // tap the hotbar to pick a slot
    document.getElementById('hotbar').addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || !this.on) return;
      e.preventDefault();
      const el = e.target.closest('.hb-slot'), g = this.g;
      if (!el || g.state !== 'playing' || g.mode === 'spectator') return;
      g.selectSlot(g.ui.hbSlots.indexOf(el));
    });

    window.addEventListener('pointermove', e => this.move(e));
    window.addEventListener('pointerup', e => this.end(e));
    window.addEventListener('pointercancel', e => this.end(e));
    // which kind of pointer is in use: a touch (or pen) turns touch mode on, a mouse button turns it off
    window.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') { if (this.on) this.setOn(false); }
      else if (!this.on) this.setOn(true);
    }, true);
    const shiftKey = e => { if (e.key === 'Shift') this.shift = e.type === 'keydown'; };
    window.addEventListener('keydown', shiftKey);
    window.addEventListener('keyup', shiftKey);
    window.addEventListener('blur', () => { this.shift = false; this.drop(); });

    // ?touch forces it on (for testing); a device with only a touch screen starts in touch mode
    const coarseOnly = navigator.maxTouchPoints > 0 && window.matchMedia && !window.matchMedia('(any-pointer: fine)').matches;
    if (new URLSearchParams(location.search).has('touch') || coarseOnly) this.setOn(true);
  }

  setOn(on) {
    if (this.on === on) return;
    this.on = on;
    document.body.classList.toggle('touch', on);
    const g = this.g;
    if (on) {
      // the game has the input without pointer lock now
      if (document.pointerLockElement) document.exitPointerLock();
      if (g.state === 'playing') { g.locked = true; g.ui.clickToPlay(false); }
    } else {
      this.drop();
      g.mouse.left = g.mouse.right = false;
      // back to the mouse: it needs pointer lock again (the click that switched asks for it)
      if (g.state === 'playing' && !g.noLock && !document.pointerLockElement) { g.locked = false; g.ui.clickToPlay(true); }
    }
    if (g.ui.fitInventory) g.ui.fitInventory();
  }

  bindButton(el, btn) {
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      const g = this.g;
      if (g.state === 'chat') { g.closeChat(''); return; }
      if (g.state !== 'playing') return;
      const held = [...this.ptrs.values()].some(p => p.btn === btn);
      this.track(e, btn, el);
      el.classList.add('down');
      if (!held) g.pressMouse(btn);
    });
  }

  track(e, btn, el) {
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, btn, el, turning: btn < 0 });
    try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
  }

  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const g = this.g;
    if (g.state !== 'playing') { this.drop(); return; }
    // a finger on a button turns the view once it has really moved, so pressing doesn't nudge the aim
    if (!p.turning && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > TOUCH_SLOP) p.turning = true;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (!p.turning) return;
    const s = TOUCH_TURN * g.settings.sensitivity * g.lookScale / Math.max(window.innerWidth, window.innerHeight);
    g.player.yaw -= dx * s;
    g.player.pitch = clamp(g.player.pitch - dy * s, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
  }

  end(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    this.ptrs.delete(e.pointerId);
    if (p.btn < 0) return;
    // let go of the button unless another finger still holds it
    if ([...this.ptrs.values()].some(q => q.btn === p.btn)) return;
    p.el.classList.remove('down');
    if (this.g.state === 'playing') this.g.releaseMouse(p.btn);
  }

  // forget every finger (a menu opened under them); the game has already let go of the buttons
  drop() {
    for (const p of this.ptrs.values()) if (p.el) p.el.classList.remove('down');
    this.ptrs.clear();
  }

  // called every frame
  update() {
    if (this.ptrs.size && this.g.state !== 'playing') this.drop();
  }
}
