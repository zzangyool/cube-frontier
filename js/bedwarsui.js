'use strict';
// ===== Bed Wars on the screen: the template menu, the waiting room, the shop, the scoreboard, and what floats in the
// air (generator timers, shopkeepers' signs, the world border). The rules are in js/bedwars.js. =====

const BW_CUR = { [I.IRON_INGOT]: ['iron', '철'], [I.GOLD_INGOT]: ['gold', '금'], [I.DIAMOND]: ['diamond', '다이아'], [I.EMERALD]: ['emerald', '에메랄드'] };
const BW_FX_NAMES = {
  speed: ['신속 II', I.POTION_SPEED], jump: ['점프 강화 V', I.POTION_JUMP], spring: ['점프 강화 II', I.POTION_JUMP], invis: ['투명화', I.POTION_INVIS],
  milk: ['함정 면역', I.MAGIC_MILK], slow: ['느려짐', B.OBSIDIAN], blind: ['실명', B.OBSIDIAN], fatigue: ['채굴 피로', I.IRON_PICKAXE],
};
const bwClock = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const bwSetHTML = (el, h) => { if (el._html !== h) { el._html = h; el.innerHTML = h; } };

// tooltips of things that work differently here
const BW_TIPS = {};
for (const k in BW_SHOP) if (typeof BW_SHOP[k].id === 'number' && BW_SHOP[k].desc) BW_TIPS[BW_SHOP[k].id] = BW_SHOP[k].desc;

// a few lines of text floating in the world, facing the camera
class BedWarsLabel {
  constructor(game, x, y, z, h) {
    this.game = game; this.key = '';
    this.cv = document.createElement('canvas'); this.cv.width = 320; this.cv.height = 128;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.minFilter = THREE.LinearFilter;
    this.mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, fog: false });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.scale.set(h * 2.5, h, 1);
    this.sprite.position.set(x, y, z);
    this.sprite.renderOrder = 4;
    game.scene.add(this.sprite);
  }
  // lines: [text, colour]
  set(lines) {
    const key = JSON.stringify(lines);
    if (key === this.key) return;
    this.key = key;
    const c = this.cv.getContext('2d'), n = lines.length, lh = 128 / Math.max(n, 2);
    c.clearRect(0, 0, 320, 128);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach(([t, col], i) => {
      c.font = `bold ${Math.min(38, lh * 0.82)}px sans-serif`;
      const y = 128 - (n - i - 0.5) * lh, w = c.measureText(t).width + 16;
      c.fillStyle = 'rgba(0,0,0,0.42)'; c.fillRect(160 - w / 2, y - lh / 2, w, lh);
      c.fillStyle = col; c.fillText(t, 160, y + 1);
    });
    this.tex.needsUpdate = true;
  }
  dispose() { this.game.scene.remove(this.sprite); this.mat.dispose(); this.tex.dispose(); }
}

class BedWarsUI {
  constructor(game, ui) {
    this.g = game; this.ui = ui;
    this.tab = 0;
    this.titleT = 0; this.err = ''; this.opening = false;
    this.labels = null; this.wall = null; this.spinners = [];
    this.hudT = 0;
    $('tpl-name').addEventListener('keydown', e => { if (e.key === 'Enter') this.create(); });
    $('tpl-icon').src = ICON_URL[I.BED];
    $('bw-teams').addEventListener('click', e => {
      const b = e.target.closest('[data-team]');
      if (!b || !this.g.bw) return;
      Sound.click();
      this.g.bw.ask({ k: 'team', tm: +b.dataset.team });
    });
    $('bw-room').addEventListener('click', e => { if (e.target.id === 'bw-copy') this.copyLink(e.target); });
  }

  get bw() { return this.g.bw; }

  // ---------- title menu -> templates ----------
  openTemplates(msg) {
    $('tpl-name').value = this.ui.playerName();
    $('tpl-msg').textContent = msg || '';
    this.ui.show('screen-templates');
  }

  // make a room: the arena first, then the connection for friends
  create() {
    if (this.g.state !== 'title') return;
    this.ui.setPlayerName($('tpl-name').value);
    this.err = '';
    this.g.startTemplate('bedwars');
  }

  // the arena has loaded: the host opens the room, everyone sees who is here
  entered() {
    this.bw.changed();   // (someone who comes during a match watches from the first moment)
    const open = this.bw.phase === 'lobby' || this.bw.phase === 'count';
    if (open) this.openLobby(); else this.g.requestLock();
    if (!this.g.net) this.openRoom();
  }

  async openRoom() {
    const g = this.g;
    if (g.net || this.opening || !g.bw) return;
    this.opening = true; this.err = '';
    this.renderLobby();
    const world = g.world;
    try { await g.openLan('survival', this.ui.playerName()); }
    catch (e) { this.err = e.message; }
    this.opening = false;
    // (left before the room was ready)
    if (g.world !== world && g.net && g.net.isHost) { g.net.close(); g.net = null; return; }
    this.renderLobby();
  }

  async copyLink(btn) {
    try { await navigator.clipboard.writeText(roomLink(this.g.net.code)); btn.textContent = '복사했습니다'; }
    catch (e) { btn.textContent = '복사하지 못했습니다'; }
  }

  // ---------- the waiting room ----------
  get lobbyOpen() { return !$('screen-bw').classList.contains('hidden'); }

  openLobby() {
    const g = this.g;
    if (!g.bw || (g.state !== 'playing' && g.state !== 'paused')) return;
    g.state = 'paused';
    g.mouse.left = g.mouse.right = g.gunClick = false;
    g.keys = {};
    this.renderLobby();
    this.ui.show('screen-bw');
    this.ui.clickToPlay(false);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeLobby() { if (this.lobbyOpen && this.g.state === 'paused') this.g.resume(); }

  renderLobby() {
    const g = this.g, bw = this.bw;
    if (!bw) return;
    const net = g.net, open = bw.phase === 'lobby', count = bw.phase === 'count', n = bw.seated.length, me = bw.me;
    $('bw-lobby-title').textContent = open || count ? '배드워즈 대기실' : '배드워즈';
    // how friends get in
    let room = '';
    if (this.opening) room = '방을 여는 중...';
    else if (this.err) room = `<div class="bw-err">${escapeHtml(this.err)}</div><div class="row-btns"><button class="btn small" data-action="bw-retry">다시 시도</button></div>`;
    else if (net && net.isHost && net.kind === 'room') {
      room = `<div>친구가 <b>멀티플레이 참가</b>를 누르고 이 방 코드를 입력하면 들어옵니다.</div><div class="room-code">${escapeHtml(formatRoomCode(net.code))}</div>` +
        (roomLink(net.code) ? '<div class="row-btns"><button class="btn small" id="bw-copy">초대 링크 복사</button></div>' : '');
    } else if (net && net.isHost) {
      const urls = net.addresses.map(a => `http://${a}:${net.port}`);
      room = `<div>같은 와이파이의 친구가 아래 주소를 열고 <b>멀티플레이 참가</b>를 누르면 들어옵니다.</div><div class="lan-urls">${urls.length ? urls.map(u => `<code>${escapeHtml(u)}</code>`).join('') : '네트워크 주소를 찾지 못했습니다'}</div>`;
    } else if (!net) room = '<div>방이 닫혀 있어 친구가 들어올 수 없습니다.</div><div class="row-btns"><button class="btn small" data-action="bw-retry">방 다시 열기</button></div>';
    else room = `<div>방장: <b>${escapeHtml(net.hostName)}</b></div>`;
    bwSetHTML($('bw-room'), room);
    // the teams
    bwSetHTML($('bw-teams'), BW_TEAMS.map((T, tm) => {
      const L = bw.players.filter(p => p.tm === tm);
      const rows = L.map(p => `<div class="bw-row${p.on ? '' : ' off'}">${escapeHtml(p.n)}${net && p.n === (net.isHost ? net.name : net.hostName) ? ' <span>방장</span>' : ''}${me === p ? ' <span>나</span>' : ''}</div>`).join('');
      const can = open && (!me || me.tm !== tm) && L.length < BW_MAX / 2;
      return `<div class="bw-team ${T.cls}"><div class="bw-team-name">${T.name} 팀 <span>${L.length}/${BW_MAX / 2}</span></div>${rows || '<div class="bw-row none">비어 있음</div>'}` +
        (open ? `<button class="btn small" data-team="${tm}"${can ? '' : ' disabled'}>${me && me.tm === tm ? '내 팀' : '이 팀으로'}</button>` : '') + '</div>';
    }).join(''));
    // starting it
    const start = $('bw-start'), host = bw.host;
    start.classList.toggle('hidden', !host || !(open || count));
    start.disabled = !bw.canStart;
    start.textContent = count ? '곧 시작합니다...' : '게임 시작';
    const watch = bw.players.filter(p => p.tm < 0).length;
    $('bw-lobby-msg').textContent = (count ? '곧 시작합니다!'
      : !open ? '경기가 진행 중입니다'
        : n < BW_MIN ? `지금 ${n}명 · ${BW_MIN}명 이상 모이면 ${host ? '시작할 수 있습니다' : '방장이 시작할 수 있습니다'}`
          : host ? `지금 ${n}명 · 시작할 수 있습니다` : `지금 ${n}명 · 방장이 시작하기를 기다리는 중입니다`) + (watch ? ` · 관전 ${watch}명` : '');
    $('bw-look').textContent = open || count ? '둘러보기' : '게임으로 돌아가기';
  }

  // ---------- titles ----------
  title(main, sub, sec, cls) {
    const el = $('bw-title');
    el.className = cls || '';
    $('bw-main').textContent = main; $('bw-sub').textContent = sub || '';
    this.titleT = sec;
  }

  // who did best, under the winner's name
  showResult() {
    const top = this.bw.players.filter(p => p.tm >= 0).sort((a, b) => b.k - a.k || b.fk - a.fk).slice(0, 3);
    $('bw-result').innerHTML = top.map((p, i) => `<div>${i + 1}위 처치 · <b class="bw-${BW_TEAMS[p.tm].cls}">${escapeHtml(p.n)}</b> · ${p.k}</div>`).join('');
    this.resultT = BW_END - 1;
  }

  // ---------- the scoreboard ----------
  boardHTML() {
    const bw = this.bw, me = bw.me, dot = tm => `<i class="bw-dot ${BW_TEAMS[tm].cls}"></i>`;
    let h = '<div class="bw-head">배드워즈</div>';
    if (bw.phase === 'lobby' || bw.phase === 'count') {
      h += `<div>인원 ${bw.seated.length}/${BW_MAX}</div><div class="bw-dim">${bw.phase === 'count' ? '곧 시작합니다' : bw.seated.length < BW_MIN ? `${BW_MIN}명 이상 필요` : '방장이 시작할 수 있음'}</div>`;
      if (me && me.tm >= 0) h += `<div>${dot(me.tm)}${BW_TEAMS[me.tm].name} 팀</div>`;
      return h;
    }
    const ev = bw.nextEvent;
    if (ev && bw.phase === 'play') h += `<div>${ev.name}</div><div class="bw-time">${bwClock(ev.t - bw.t)}</div>`;
    for (const tm of [0, 1]) {
      const t = bw.teams[tm], left = bw.teamAlive(tm);
      h += `<div>${dot(tm)}${BW_TEAMS[tm].name} <b class="${t.bed && left ? 'bw-ok' : left ? 'bw-few' : 'bw-no'}">${t.bed && left ? '✔' : left ? left : '✘'}</b>${me && me.tm === tm ? ' <span class="bw-dim">우리 팀</span>' : ''}</div>`;
    }
    if (me && me.tm >= 0) h += `<div class="bw-stats">처치 ${me.k} · 최종 ${me.fk} · 침대 ${me.b}</div>`;
    return h;
  }

  tick(dt) {
    const g = this.g, bw = this.bw;
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.1;
      bwSetHTML($('bw-board'), this.boardHTML());
      bwSetHTML($('bw-fx'), Object.keys(bw.fx).map(k => `<div><img src="${ICON_URL[BW_FX_NAMES[k][1]]}" alt="">${BW_FX_NAMES[k][0]} ${bwClock(bw.fx[k])}</div>`).join(''));
      if (g.state === 'inventory' && (this.ui.kind === 'shop' || this.ui.kind === 'upgrades')) this.renderShop();
      this.tickLabels();
    }
    // the big words in the middle: an announcement, or how long until the next life
    const me = bw.me, dead = bw.playing && me && me.st === 'respawn';
    if (this.titleT > 0) this.titleT -= dt;
    else if (dead) { this.title('사망!', me.rt > 0.05 ? `${Math.ceil(me.rt)}초 후 부활합니다` : '부활하는 중...', 0.01, 'bad'); }
    $('bw-title').style.opacity = this.titleT > 0 ? Math.min(1, this.titleT * 3 + (dead ? 1 : 0)) : 0;
    if (this.resultT > 0) this.resultT -= dt;
    $('bw-result').style.opacity = this.resultT > 0 ? 1 : 0;
    $('bw-blind').style.opacity = bw.fx.blind ? Math.min(1, bw.fx.blind * 1.5) : 0;
    this.tickWorld(dt);
    if (g.net) for (const t of g.net.playerTargets()) t.avatar.setTeam(bw.teamOf(t.avatar.name));
  }

  // everything that follows the state
  refresh() {
    if (!this.bw) return;
    if (this.lobbyOpen) this.renderLobby();
    this.hudT = 0;
  }

  // ---------- in the world ----------
  makeWorld() {
    const g = this.g;
    this.labels = [];
    const add = (o, x, y, z, h) => { o.label = new BedWarsLabel(g, x, y, z, h); this.labels.push(o); };
    for (const k of ['dia', 'eme']) for (const s of [1, -1]) {
      const z = s * (k === 'dia' ? BW_DIA_Z : BW_EME_Z) + 0.5;
      add({ gen: k }, 0.5, BW_G + 5.1, z, 1.3);
      const m = makeItemMesh(k === 'dia' ? B.DIAMOND_BLOCK : B.EMERALD_BLOCK, g.atlasTex);
      m.scale.setScalar(0.7); m.position.set(0.5, BW_G + 3.7, z);
      g.scene.add(m);
      this.spinners.push(m);
    }
    for (const n of g.bw.npcs) {
      const p = n.mob.pos;
      add({}, p.x, p.y + 2.45, p.z, 0.75);
      this.labels[this.labels.length - 1].label.set([[n.kind === 'shop' ? '아이템 상점' : '팀 업그레이드', '#ffe27a'], [g.touch.on ? '사용 버튼으로 열기' : '우클릭으로 열기', '#ffffff']]);
    }
    this.wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x4ab8ff, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
    this.wall.renderOrder = 3;
    g.scene.add(this.wall);
  }

  tickLabels() {
    const bw = this.bw;
    if (!this.labels) this.makeWorld();
    for (const l of this.labels) {
      if (!l.gen) continue;
      const G = BW_GEN[l.gen], col = l.gen === 'dia' ? '#7df0f0' : '#5ff08a';
      l.label.set([[`${G.name} ${bwRoman(bw[l.gen])}`, col], [bw.playing ? `${Math.max(1, Math.ceil(bw.gens[l.gen]))}초 후 생성` : '대기 중', '#ffffff']]);
    }
  }

  tickWorld(dt) {
    const g = this.g, bw = this.bw, p = g.player;
    if (!this.labels) return;
    for (const m of this.spinners) m.rotation.y += dt * 1.8;
    // (signs are only for those near enough to read them)
    for (const l of this.labels) l.label.sprite.visible = l.label.sprite.position.distanceTo(g.camera.position) < (l.gen ? 50 : 16);
    const b = bw.border, near = Math.max(Math.abs(p.pos.x - 0.5), Math.abs(p.pos.z - 0.5)) - b;
    this.wall.visible = near > -16 || b < BW_BORDER - 0.5;
    if (this.wall.visible) {
      this.wall.scale.set(b * 2, 160, b * 2);
      this.wall.position.set(0.5, 60, 0.5);
      this.wall.material.opacity = clamp(0.1 + (near + 16) / 16 * 0.25, 0.1, 0.4);
      this.wall.material.color.setHex(b < BW_BORDER - 0.5 ? 0xff5a4a : 0x4ab8ff);
    }
  }

  clear() {
    const g = this.g;
    if (this.labels) for (const l of this.labels) l.label.dispose();
    for (const m of this.spinners) { g.scene.remove(m); m.material.dispose(); }
    if (this.wall) { g.scene.remove(this.wall); this.wall.geometry.dispose(); this.wall.material.dispose(); }
    this.labels = null; this.spinners = []; this.wall = null;
    document.body.classList.remove('bw');
    this.titleT = this.resultT = 0; this.err = '';
    for (const id of ['bw-title', 'bw-result', 'bw-blind']) $(id).style.opacity = 0;
    $('bw-fx').innerHTML = $('bw-board').innerHTML = ''; $('bw-fx')._html = $('bw-board')._html = '';
  }

  // ---------- the shop (drawn in the inventory window) ----------
  enderTitle() { const el = document.querySelector('#container-area .inv-title'); if (el) el.textContent = 'X더 상자 (내 개인 보관함 · 죽어도 유지됩니다)'; }

  shopFrame(kind) {
    return `<div class="inv-title">${kind === 'shop' ? '아이템 상점' : '팀 업그레이드'}<span id="bw-purse"></span></div><div class="bw-shop" id="bw-shop"></div>`;
  }

  cost(c) { const [cls, name] = BW_CUR[c[0]]; return `<div class="bw-cost ${cls}">${name} ${c[1]}</div>`; }

  card(attr, r) {
    const st = r.state === 'max' ? '최고 단계' : r.state === 'owned' ? '보유 중' : r.state === 'full' ? '가득 참' : '';
    return `<div class="bw-card ${r.state}" ${attr}><div class="bw-ic">${this.ui.slotHTML({ id: r.id, count: r.n || 1, ench: r.ench })}</div><div class="bw-nm">${escapeHtml(r.name)}${r.lvl ? ` <span>${r.lvl}</span>` : ''}</div>${st ? `<div class="bw-cost done">${st}</div>` : this.cost(r.cost)}</div>`;
  }

  renderShop() {
    const bw = this.bw, inv = this.g.inventory, box = $('bw-shop');
    if (!bw || !box) return;
    bwSetHTML($('bw-purse'), BW_RES.map(id => `<b class="${BW_CUR[id][0]}">${BW_CUR[id][1]} ${inv.count(id)}</b>`).join(''));
    if (this.ui.kind === 'shop') {
      const icon = t => (typeof t.icon === 'function' ? t.icon(Math.max(0, bw.myTeam)) : t.icon);
      bwSetHTML(box, `<div class="bw-tabs">${BW_TABS.map((t, i) => `<div class="bw-tab${i === this.tab ? ' on' : ''}" data-shoptab="${i}"><img src="${ICON_URL[icon(t)]}" alt=""><span>${t.name}</span></div>`).join('')}</div>` +
        `<div class="bw-grid">${BW_TABS[this.tab].items.map(k => this.card(`data-shop="${k}"`, bw.offer(k))).join('')}</div>`);
      return;
    }
    const q = bw.teams[Math.max(0, bw.myTeam)].traps;
    bwSetHTML(box, `<div class="bw-sec">업그레이드 (팀 전체에 적용)</div><div class="bw-grid up">${Object.keys(BW_UPGRADES).map(k => this.card(`data-up="${k}"`, bw.upgradeOffer(k))).join('')}</div>` +
      `<div class="bw-sec">함정 (적이 기지에 들어오면 앞의 것부터 발동)</div><div class="bw-grid up">${BW_TRAPS.map((t, i) => this.card(`data-trap="${i}"`, bw.trapOffer(i))).join('')}</div>` +
      `<div class="bw-queue">준비된 함정: ${[0, 1, 2].map(i => `<span class="${q[i] === undefined ? 'none' : ''}">${i + 1}. ${q[i] === undefined ? '없음' : BW_TRAPS[q[i]].name}</span>`).join('')}</div>`);
  }

  // a click or a tap in the shop; false: not on anything of it
  click(t) {
    const tab = t.closest('[data-shoptab]'), it = t.closest('[data-shop]'), up = t.closest('[data-up]'), tr = t.closest('[data-trap]');
    if (tab) { this.tab = +tab.dataset.shoptab; Sound.click(); $('bw-shop').scrollTop = 0; }
    else if (it) this.bw.buy(it.dataset.shop);
    else if (up) this.bw.buyTeam(up.dataset.up);
    else if (tr) this.bw.buyTeam(+tr.dataset.trap);
    else return false;
    this.renderShop();
    if (tab) this.ui.fitInventory();
    return true;
  }

  // the tooltip of something in the shop (null: nothing of it there)
  tip(el) {
    const bw = this.bw, d = el.dataset;
    if (!bw) return null;
    const r = d.shop ? bw.offer(d.shop) : d.up ? bw.upgradeOffer(d.up) : d.trap !== undefined ? bw.trapOffer(+d.trap) : null;
    if (!r) return null;
    const ench = r.ench ? enchLines({ id: r.id, ench: r.ench }).map(t => `<div class="tt-ench">${escapeHtml(t)}</div>`).join('') : '';
    const atk = BW_ATTACK[r.id] && d.shop && ITEMS[r.id].tool.type === 'sword' ? `공격력 ${BW_ATTACK[r.id]}` : '';
    return `${escapeHtml(r.name)}${r.n > 1 ? ` ×${r.n}` : ''}${ench}<div class="tt-sub">${escapeHtml([r.desc, atk].filter(Boolean).join(' · '))}</div>` + (r.state === 'poor' ? '<div class="tt-bad">자원이 부족합니다</div>' : '');
  }
}
