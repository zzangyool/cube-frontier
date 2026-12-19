'use strict';
// ===== Touch controls: play on a tablet, with or without a keyboard =====
// Touch mode turns on at the first touch (or at once on a device whose only pointer is a finger) and off again when a
// mouse button is pressed. In touch mode there is no pointer lock: swiping the screen turns the view, and two buttons at
// the bottom right do what the mouse buttons do (hold them to keep the button pressed). A finger on one of them can still
// slide to turn the view, so a block can be mined or the bow aimed with one finger. The hotbar can be tapped, and a pause
// button sits at the top right.
// The pad stands in for the keyboard: a joystick at the bottom left walks, and more buttons at the bottom right jump, fly,
// open the inventory, change the hotbar slot and drop items. It hides as soon as a real keyboard walks or jumps; the
// button next to pause brings it back. The inventory's own touch handling is in ui.js.

const TOUCH_TURN = 4.2;     // radians turned by a swipe across the longer side of the screen (at sensitivity 1)
const TOUCH_SLOP = 8;       // px a finger on a button may wobble before it starts turning the view
const TOUCH_HOLD = 450;     // ms a button is held for its second action (drop the whole stack)
const TOUCH_SLIP = 44;      // px a finger may slide off before its tap no longer counts
const STICK_DEAD = 0.18;    // the joystick, in parts of its travel: how far it may move before the player walks,
const STICK_RUN = 1.6;      // how far forward a finger goes (past the rim) to start running,
const STICK_WALK = 1.25;    // and how far back it comes to walk again
const PAD_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];   // using these hides the pad

const TOUCH_GLYPHS = {
  up: ['................', '.......ww.......', '......wwww......', '.....wwwwww.....', '....wwwwwwww....', '...wwwwwwwwww...', '..wwwwwwwwwwww..',
    '.wwwwwwwwwwwwww.', '.....wwwwww.....', '.....wwwwww.....', '.....wwwwww.....', '.....wwwwww.....', '.....wwwwww.....', '.....wwwwww.....',
    '................', '................'],
  prev: ['................', '..........ww....', '.........www....', '........wwww....', '.......wwwww....', '......wwwwww....', '.....wwwwwww....',
    '....wwwwwwww....', '....wwwwwwww....', '.....wwwwwww....', '......wwwwww....', '.......wwwww....', '........wwww....', '.........www....',
    '..........ww....', '................'],
  drop: ['................', '.......ww.......', '.......ww.......', '.......ww.......', '.......ww.......', '....wwwwwwww....', '.....wwwwww.....',
    '......wwww......', '.......ww.......', '................', '..ww........ww..', '..ww........ww..', '..ww........ww..', '..wwwwwwwwwwww..',
    '..wwwwwwwwwwww..', '................'],
  pick: ['................', '.wwwww....wwwww.', '.wwwww....wwwww.', '.ww..........ww.', '.ww..........ww.', '.ww..........ww.', '................',
    '.......ww.......', '.......ww.......', '................', '.ww..........ww.', '.ww..........ww.', '.ww..........ww.', '.wwwww....wwwww.',
    '.wwwww....wwwww.', '................'],
  chat: ['................', '................', '..wwwwwwwwwwww..', '.wwwwwwwwwwwwww.', '.wwwwwwwwwwwwww.', '.wwddwwddwwddww.', '.wwddwwddwwddww.',
    '.wwwwwwwwwwwwww.', '.wwwwwwwwwwwwww.', '..wwwwwwwwwwww..', '...wwww.........', '...www..........', '...ww...........', '................',
    '................', '................'],
  mode: ['................', '.........w......', '.........ww.....', '..wwwwwwwwww....', '..wwwwwwwwwww...', '..wwwwwwwwww....', '.........ww.....',
    '.........w......', '......w.........', '.....ww.........', '....wwwwwwwwww..', '...wwwwwwwwwww..', '....wwwwwwwwww..', '.....ww.........',
    '......w.........', '................'],
  pad: ['................', '................', '................', '...wwww..wwww...', '..wwwwwwwwwwww..', '.wwwdwwwwwwdwww.', '.wwdddwwwwdwdww.',
    '.wwwdwwwwwwdwww.', '.wwwwwwwwwwwwww.', '.wwwwwwwwwwwwww.', '.wwww......wwww.', '.www........www.', '..w..........w..', '................',
    '................', '................'],
};
TOUCH_GLYPHS.down = [...TOUCH_GLYPHS.up].reverse();
TOUCH_GLYPHS.next = TOUCH_GLYPHS.prev.map(r => [...r].reverse().join(''));

class TouchControls {
  constructor(game) {
    this.g = game;
    this.on = false;
    this.pad = true;          // the joystick and the buttons that stand in for keys are shown (in touch mode)
    this.shift = false;       // Shift held on the keyboard (for Shift+tap in the inventory)
    // fingers: pointerId -> { x, y, x0, y0, el, act, turning, ... }. el: the button it's on (null: the screen), act: what
    // that does (see bind), turning: it turns the view, stick: the joystick's centre and travel when it's on that
    this.ptrs = new Map();
    this.stick = { x: 0, y: 0, run: false };   // the joystick: right and forward, -1 to 1
    this.jump = false; this.down = false;      // the jump and the down button held
    this.jumpTap = false;                      // jump was pressed since the last tick (a tap can be shorter than one)

    const g = game, $t = id => document.getElementById(id);
    const glyph = name => drawTemplate(TOUCH_GLYPHS[name], { w: [255, 255, 255], d: [60, 60, 60] }).toDataURL();
    const face = (id, src, label) => { $t(id).innerHTML = `<img src="${src}" alt="">` + (label ? `<span>${label}</span>` : ''); };

    // the buttons: left = the left mouse button (break / attack), right = the right one (place / use)
    face('t-attack', ICON_URL[I.IRON_PICKAXE], '부수기');
    face('t-use', ICON_URL[B.GRASS], '놓기·사용');
    const mouse = btn => ({ down: () => g.pressMouse(btn), up: () => { if (g.state === 'playing') g.releaseMouse(btn); } });
    this.bind('t-attack', mouse(0));
    this.bind('t-use', mouse(2));
    // Space and Shift
    face('t-jump', glyph('up'), '점프');
    face('t-down', glyph('down'), '하강');
    this.bind('t-jump', { down: () => { this.jump = this.jumpTap = true; g.tapJump(); }, up: () => { this.jump = false; } });
    this.bind('t-down', { down: () => { this.down = true; if (g.riding) g.dismount(false); }, up: () => { this.down = false; } });
    // the other keys
    face('t-fly', ICON_URL[I.FEATHER], '비행');
    face('t-pick', glyph('pick'), '선택');
    face('t-prev', glyph('prev'), '이전 칸');
    face('t-next', glyph('next'), '다음 칸');
    face('t-drop', glyph('drop'), '버리기');
    face('t-inv', ICON_URL[B.CHEST], '인벤토리');
    face('t-mode', glyph('mode'));
    face('t-chat', glyph('chat'));
    face('t-pad', glyph('pad'));
    this.bind('t-fly', { tap: () => g.toggleFly() });
    this.bind('t-pick', { tap: () => g.pickBlock() });
    this.bind('t-prev', { tap: () => g.selectSlot((g.inventory.selected + 8) % 9) });
    this.bind('t-next', { tap: () => g.selectSlot((g.inventory.selected + 1) % 9) });
    this.bind('t-drop', { tap: () => g.dropHeld(false), hold: () => g.dropHeld(true) });
    this.bind('t-inv', { tap: () => { Sound.click(); g.openInventory(null); } });
    this.bind('t-mode', { tap: () => { Sound.click(); g.cycleMode(); } });
    this.bind('t-chat', { tap: () => g.openChat() });   // (when the finger lifts: only then may a page bring up the on-screen keyboard)
    this.bind('t-pad', { tap: () => { Sound.click(); this.setPad(!this.pad); } });
    // (not a <button>: one that kept focus would be pressed again by Space, the jump key)
    this.bind('t-pause', { down: () => { Sound.click(); g.pause(); } });

    // the joystick
    this.stickEl = $t('t-stick'); this.knobEl = $t('t-knob');
    this.stickEl.addEventListener('pointerdown', e => {
      if (!this.starts(e) || [...this.ptrs.values()].some(p => p.stick)) return;
      const r = this.stickEl.getBoundingClientRect();
      const p = this.track(e, null, null);
      p.stick = { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width * 0.34 };
      this.pushStick(p);
    });

    game.canvas.addEventListener('pointerdown', e => { if (this.starts(e)) this.track(e, null, null); });
    // tap the hotbar to pick a slot
    $t('hotbar').addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || !this.on) return;
      e.preventDefault();
      const el = e.target.closest('.hb-slot');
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
    window.addEventListener('keydown', e => {
      if (!this.padOn || g.state !== 'playing' || e.repeat || !PAD_KEYS.includes(e.code)) return;
      this.setPad(false);
      g.ui.toast('키보드를 써서 화면 조이스틱을 숨겼습니다 (오른쪽 위 버튼: 다시 표시)');
    });
    window.addEventListener('blur', () => { this.shift = false; this.drop(); });

    // ?touch forces it on (for testing); a device with only a touch screen starts in touch mode
    const coarseOnly = navigator.maxTouchPoints > 0 && window.matchMedia && !window.matchMedia('(any-pointer: fine)').matches;
    if (new URLSearchParams(location.search).has('touch') || coarseOnly) this.setOn(true);
  }

  // is the pad on the screen?
  get padOn() { return this.on && this.pad; }

  setOn(on) {
    if (this.on === on) return;
    this.on = on;
    document.body.classList.toggle('touch', on);
    this.setPad(this.pad);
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

  setPad(pad) {
    this.pad = pad;
    document.body.classList.toggle('pad', this.padOn);
  }

  // ---------- fingers ----------
  // may the finger that was just put down control the game?
  starts(e) {
    if (e.pointerType === 'mouse') return false;
    e.preventDefault();
    const g = this.g;
    if (g.state === 'chat') { g.closeChat(''); return false; }
    if (g.state !== 'playing') return false;
    Sound.init();
    return true;
  }

  // act: down() when the button is pressed, up() when it's let go (the finger can turn the view in between);
  // or tap() when a finger lifts from it, hold() when it stayed for TOUCH_HOLD instead
  bind(id, act) {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', e => {
      if (!this.starts(e)) return;
      const held = this.holding(el), p = this.track(e, el, act);
      el.classList.add('down');
      if (act.hold) p.timer = setTimeout(() => {
        if (this.g.state !== 'playing') return;
        p.held = true;
        act.hold();
        if (navigator.vibrate) navigator.vibrate(12);
      }, TOUCH_HOLD);
      if (act.down && !held) act.down();
    });
  }

  holding(el) { return [...this.ptrs.values()].some(p => p.el === el); }

  track(e, el, act) {
    const p = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, el, act, turning: !el };
    this.ptrs.set(e.pointerId, p);
    try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
    return p;
  }

  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const g = this.g;
    if (g.state !== 'playing') { this.drop(); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (p.stick) { this.pushStick(p); return; }
    // a finger on a button turns the view once it has really moved, so pressing doesn't nudge the aim
    if (!p.turning && p.act.down && Math.hypot(p.x - p.x0, p.y - p.y0) > TOUCH_SLOP) p.turning = true;
    if (!p.turning) return;
    const s = TOUCH_TURN * g.settings.sensitivity * g.lookScale / Math.max(window.innerWidth, window.innerHeight);
    g.player.yaw -= dx * s;
    g.player.pitch = clamp(g.player.pitch - dy * s, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
  }

  end(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    this.ptrs.delete(e.pointerId);
    clearTimeout(p.timer);
    if (p.stick) { this.centreStick(); return; }
    // let go of the button unless another finger still holds it
    if (!p.el || this.holding(p.el)) return;
    p.el.classList.remove('down');
    if (p.act.up) p.act.up();
    if (p.act.tap && !p.held && e.type === 'pointerup' && this.g.state === 'playing' &&
      Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < TOUCH_SLIP) p.act.tap();
  }

  // forget every finger (a menu opened under them); the game has already let go of the mouse buttons
  drop() {
    for (const p of this.ptrs.values()) { clearTimeout(p.timer); if (p.el) p.el.classList.remove('down'); }
    this.ptrs.clear();
    this.jump = this.down = this.jumpTap = false;
    this.centreStick();
  }

  // ---------- the joystick ----------
  pushStick(p) {
    const k = this.stick, c = p.stick;
    const x = (p.x - c.x) / c.r, y = (c.y - p.y) / c.r, d = Math.hypot(x, y) || 1e-6;
    // slow near the middle, full speed at the end of its travel, running when pushed forward past the rim
    const m = clamp((d - STICK_DEAD) / (1 - STICK_DEAD), 0, 1);
    k.x = x / d * m; k.y = y / d * m;
    k.run = y > 0.6 * d && d > (k.run ? STICK_WALK : STICK_RUN);
    const out = Math.min(1, d) * c.r;
    this.knobEl.style.transform = `translate(${(x / d * out).toFixed(1)}px, ${(-y / d * out).toFixed(1)}px)`;
    this.stickEl.classList.add('down');
    this.stickEl.classList.toggle('run', k.run);
  }

  centreStick() {
    this.stick.x = this.stick.y = 0; this.stick.run = false;
    this.knobEl.style.transform = '';
    this.stickEl.classList.remove('down', 'run');
  }

  // ---------- every frame / tick ----------
  // what the pad asks for, added to what the keys do (called by every tick)
  addInput(input) {
    const k = this.stick, d = Math.hypot(k.x, k.y);
    if (d > 0) {
      input.stick = k;
      // and as keys, in eight directions: for rowing, starting a minecart, getting out of bed
      const t = 0.38 * d;
      if (k.y > t) input.forward = true; else if (k.y < -t) input.back = true;
      if (k.x > t) input.right = true; else if (k.x < -t) input.left = true;
      if (k.run) input.sprint = true;
    }
    if (this.jump || this.jumpTap) input.jump = true;
    if (this.down) input.down = true;
    this.jumpTap = false;
    return input;
  }

  update() {
    const g = this.g;
    if (this.ptrs.size && g.state !== 'playing') this.drop();
    if (!this.padOn) return;
    // the buttons that are only there when they do something
    const ride = !!g.riding, fly = g.player.flying, creative = g.mode === 'creative', key = `${ride}|${fly}|${creative}`;
    if (key === this._key) return;
    this._key = key;
    const show = (id, on) => document.getElementById(id).classList.toggle('hidden', !on);
    show('t-down', ride || fly);
    show('t-fly', creative && !ride);
    show('t-pick', creative);
    document.querySelector('#t-down span').textContent = ride ? '내리기' : '하강';
    document.querySelector('#t-jump span').textContent = fly ? '상승' : '점프';
  }
}
