'use strict';
// ===== DOM UI: screens, HUD, hotbar, inventory & crafting =====

const $ = id => document.getElementById(id);
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class UI {
  constructor(game) {
    this.chatHist = [];
    this.g = game;
    this.screens = ['screen-title', 'screen-new', 'screen-load', 'screen-controls', 'screen-loading', 'screen-pause', 'screen-settings', 'screen-inventory', 'screen-death', 'screen-join', 'screen-lan', 'screen-templates', 'screen-bw', 'screen-install'];
    this.lanMode = 'survival';
    this.selectedMode = 'survival';
    this.cursor = null;
    this.hudVisible = false;
    this.settingsReturn = 'title';
    this.lastStatus = '';
    this.itemNameTimer = 0;
    this.toastTimer = 0;
    this.debugOn = false;
    this.debugTimer = 0;

    this.icons = {
      heart: { full: hudIcon('heart', 'full'), half: hudIcon('heart', 'half'), empty: hudIcon('heart', 'empty') },
      food: { full: hudIcon('food', 'full'), half: hudIcon('food', 'half'), empty: hudIcon('food', 'empty') },
      bubble: hudIcon('bubble', 'full'),
      heartPoison: { full: hudIcon('heart', 'full', 'Poison'), half: hudIcon('heart', 'half', 'Poison'), empty: hudIcon('heart', 'empty', 'Poison') },
      heartWither: { full: hudIcon('heart', 'full', 'Wither'), half: hudIcon('heart', 'half', 'Wither'), empty: hudIcon('heart', 'empty', 'Wither') },
      foodHunger: { full: hudIcon('food', 'full', 'Hunger'), half: hudIcon('food', 'half', 'Hunger'), empty: hudIcon('food', 'empty', 'Hunger') },
      armor: { full: hudIcon('armor', 'full'), half: hudIcon('armor', 'half'), empty: hudIcon('armor', 'empty') },
    };
    // outlines shown in empty armour slots
    this.shieldGhost = drawTemplate(shieldPattern(16).map(r => '.' + r + '.'), { r: [70, 70, 70], R: [70, 70, 70], t: [108, 108, 108], T: [102, 102, 102], c: [126, 126, 126], g: [80, 80, 80], G: [80, 80, 80] }).toDataURL();
    this.armorGhost = ARMOR_ICON_KEYS.map(k => drawTemplate(ICON_TEMPLATES[k], { a: [70, 70, 70], L: [120, 120, 120], M: [104, 104, 104] }).toDataURL());

    // background texture for menus from the dirt tile
    const bg = document.createElement('canvas'); bg.width = bg.height = 16;
    bg.getContext('2d').putImageData(new ImageData(Tex.data[Tex.names.dirt], 16, 16), 0, 0);
    const url = this.dirtUrl = bg.toDataURL();
    document.querySelectorAll('.bg-dirt').forEach(el => { el.style.backgroundImage = `url(${url})`; });

    // hotbar
    const hb = $('hotbar');
    this.hbSlots = [];
    for (let i = 0; i < 9; i++) {
      const d = document.createElement('div');
      d.className = 'hb-slot';
      hb.appendChild(d);
      this.hbSlots.push(d);
    }

    this.bindButtons();
    this.bindInventory();
    this.bindLan();
    this.bindImport();
    this.bw = new BedWarsUI(game, this);
  }

  // ---------- screens ----------
  show(name) {
    for (const s of this.screens) $(s).classList.toggle('hidden', s !== name);
    if (name !== 'screen-inventory') { $('tooltip').classList.add('hidden'); }
  }
  isSettingsOpen() { return !$('screen-settings').classList.contains('hidden'); }
  showHUD() { this.hudVisible = true; $('hud').classList.remove('hidden'); this.updateModeUI(); }
  // the boss bar at the top of the screen: a name and how much health is left (name null: hidden)
  setBoss(name, frac) {
    const el = $('boss-bar');
    if (!el) return;
    const show = !!name;
    if (show !== this._bossShown) { this._bossShown = show; el.classList.toggle('hidden', !show); }
    if (!show) return;
    if (this._bossName !== name) { this._bossName = name; $('boss-name').textContent = name; }
    const w = Math.round(clamp(frac, 0, 1) * 1000) / 10 + '%';
    if (this._bossW !== w) { this._bossW = w; $('boss-fill').style.width = w; }
  }
  // mode badge; spectators see no hotbar, bars or crosshair
  updateModeUI() {
    const m = this.g.mode, bw = !!this.g.bw;
    document.body.classList.toggle('bw', bw);
    $('mode-badge').innerHTML = bw ? '<span class="mouse-only">B: 대기실</span>' : `${MODE_NAMES[m] || ''}<span class="mouse-only"> (G: 모드 변경)</span>`;
    $('hud').classList.toggle('spectator', m === 'spectator');
    this.lastStatus = '';
  }
  hideHUD() { this.hudVisible = false; $('hud').classList.add('hidden'); this.clickToPlay(false); }
  clickToPlay(on) { $('click-to-play').classList.toggle('hidden', !on); }
  setLoading(frac, text, sub) {
    $('loading-bar').style.width = Math.round(frac * 100) + '%';
    if (text) $('loading-text').textContent = text;
    if (sub !== undefined) $('loading-sub').textContent = sub;
  }
  pauseInfo(t) { $('pause-info').textContent = t; }
  toast(t) { const el = $('toast'); el.textContent = t; el.style.opacity = 1; this.toastTimer = 2; }
  showItemName(n) { const el = $('item-name'); el.textContent = n; el.style.opacity = n ? 1 : 0; this.itemNameTimer = 1.6; }
  toggleDebug() { this.debugOn = !this.debugOn; $('debug').classList.toggle('hidden', !this.debugOn); }
  showDeath(cause) { $('death-cause').textContent = cause; this.show('screen-death'); }

  bindButtons() {
    document.body.addEventListener('click', e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      Sound.init();
      Sound.click();
      const a = btn.dataset.action, g = this.g;
      switch (a) {
        case 'new-world':
          $('new-name').value = '새로운 월드 ' + (SaveManager.list().length + 1);
          $('new-seed').value = '';
          this.show('screen-new'); break;
        case 'load-world': $('import-msg').textContent = ''; this.renderWorldList(); this.show('screen-load'); break;
        case 'import-world': $('import-file').click(); break;
        case 'controls': this.show('screen-controls'); break;
        case 'settings-title': this.settingsReturn = 'screen-title'; this.openSettings(); break;
        case 'back-title': this.show('screen-title'); break;
        case 'install': App.install(this); break;
        case 'fullscreen': App.toggleFullscreen(); break;
        case 'templates': this.bw.openTemplates(); break;
        case 'tpl-bedwars': this.bw.create(); break;
        case 'bw-start': if (g.bw) g.bw.start(); break;
        case 'bw-look': this.bw.closeLobby(); break;
        case 'bw-lobby': this.bw.openLobby(); break;
        case 'bw-retry': this.bw.openRoom(); break;
        case 'create-world': g.newWorld($('new-name').value.trim(), $('new-seed').value.trim(), this.selectedMode); break;
        case 'resume': g.resume(); break;
        case 'settings': this.settingsReturn = 'screen-pause'; this.openSettings(); break;
        case 'save': g.saveWorld(true); break;
        case 'quit': g.quitToTitle(); break;
        case 'settings-done': this.closeSettings(); break;
        case 'respawn': g.respawn(); break;
        case 'join-lan': this.openJoin(''); break;
        case 'join-refresh': this.refreshJoin(); break;
        case 'join-go': this.doJoin(); break;
        case 'open-lan': this.openLanScreen(); break;
        case 'lan-start': this.startLan(); break;
        case 'lan-stop': g.closeLan(); this.openLanScreen(); break;
        case 'lan-back': this.show('screen-pause'); this.updatePauseMenu(); break;
      }
    });
    document.querySelectorAll('#screen-new .mode-card').forEach(c => c.addEventListener('click', () => {
      Sound.init(); Sound.click();
      document.querySelectorAll('#screen-new .mode-card').forEach(x => x.classList.remove('selected'));
      c.classList.add('selected');
      this.selectedMode = c.dataset.mode;
    }));
    // settings sliders
    const bindRange = (id, key, label, fmt) => {
      const el = $(id);
      el.addEventListener('input', () => {
        this.g.settings[key] = parseFloat(el.value);
        $(label).textContent = fmt(this.g.settings[key]);
        this.g.applySettings();
        if (key === 'fov') this.g.currentFov = this.g.settings.fov;
      });
    };
    bindRange('s-render', 'renderDist', 'v-render', v => v);
    bindRange('s-sens', 'sensitivity', 'v-sens', v => v.toFixed(1));
    bindRange('s-fov', 'fov', 'v-fov', v => v);
    bindRange('s-sfx', 'sfx', 'v-sfx', v => Math.round(v * 100) + '%');
    bindRange('s-diff', 'difficulty', 'v-diff', v => DIFF_NAMES[v]);
    bindRange('s-music', 'music', 'v-music', v => Math.round(v * 100) + '%');
    $('s-musicon').addEventListener('change', e => { this.g.settings.musicOn = e.target.checked; this.g.applySettings(); });
    $('s-clouds').addEventListener('change', e => { this.g.settings.clouds = e.target.checked; this.g.applySettings(); });
  }

  openSettings() {
    const s = this.g.settings;
    $('s-render').value = s.renderDist; $('v-render').textContent = s.renderDist;
    $('s-sens').value = s.sensitivity; $('v-sens').textContent = (+s.sensitivity).toFixed(1);
    $('s-fov').value = s.fov; $('v-fov').textContent = s.fov;
    $('s-sfx').value = s.sfx; $('v-sfx').textContent = Math.round(s.sfx * 100) + '%';
    $('s-diff').value = s.difficulty; $('v-diff').textContent = DIFF_NAMES[s.difficulty];
    $('s-music').value = s.music; $('v-music').textContent = Math.round(s.music * 100) + '%';
    $('s-musicon').checked = s.musicOn; $('s-clouds').checked = s.clouds;
    const fromTitle = this.settingsReturn === 'screen-title', el = $('screen-settings');
    el.classList.toggle('bg-dirt', fromTitle);
    el.style.backgroundImage = fromTitle ? `url(${this.dirtUrl})` : '';
    this.show('screen-settings');
  }
  closeSettings() {
    SaveManager.saveSettings(this.g.settings);
    this.g.applySettings();
    this.show(this.settingsReturn);
  }

  renderWorldList() {
    const list = SaveManager.list(), box = $('world-list');
    box.innerHTML = '';
    if (!list.length) { box.innerHTML = '<div class="empty-msg">저장된 월드가 없습니다.</div>'; return; }
    for (const w of list) {
      const d = document.createElement('div');
      d.className = 'world-item';
      const date = new Date(w.lastPlayed || w.created);
      const ds = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      d.innerHTML = `<img class="wi-icon pix" src="${ICON_URL[w.mode === 'creative' ? B.DIAMOND_BLOCK : B.GRASS]}">
        <div class="wi-info"><div class="wi-name"></div><div class="wi-meta">${MODE_NAMES[w.mode] || '서바이벌'} · 시드 ${escapeHtml(String(w.seedText || w.seed))} · ${ds}</div></div>
        <button class="btn small" data-play>플레이</button><button class="btn small" data-export title="파일로 저장 (다른 주소나 컴퓨터로 옮길 때)">내보내기</button><button class="btn small danger" data-del>삭제</button>`;
      d.querySelector('.wi-name').textContent = w.name;
      d.querySelector('[data-play]').addEventListener('click', () => { Sound.init(); this.g.loadWorld(w.id); });
      d.querySelector('[data-export]').addEventListener('click', () => this.exportWorld(w));
      const del = d.querySelector('[data-del]');
      del.addEventListener('click', () => {
        // two-step confirmation inside the page (no browser dialogs)
        if (del.dataset.armed) { SaveManager.remove(w.id); this.renderWorldList(); return; }
        del.dataset.armed = '1';
        del.textContent = '정말 삭제?';
        setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = '삭제'; } }, 3000);
      });
      box.appendChild(d);
    }
  }

  // ---------- world files (saves live per address, so a world can be moved as a file) ----------
  exportWorld(w) {
    const data = SaveManager.load(w.id);
    if (!data) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = (w.name || 'world').replace(/[\\/:*?"<>|]/g, '_') + '.cubeworld.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  bindImport() {
    $('import-file').addEventListener('change', async e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || typeof data.seed !== 'number' || !data.mode) throw new Error('bad');
        if (!data.id || SaveManager.load(data.id)) data.id = SaveManager.newId();
        const res = SaveManager.save(data);
        $('import-msg').textContent = res.ok ? `"${data.name}" 월드를 가져왔습니다.` : `가져오기 실패: ${res.error}`;
      } catch (err) { $('import-msg').textContent = '월드 파일을 읽을 수 없습니다. "내보내기"로 만든 파일인지 확인하세요.'; }
      this.renderWorldList();
    });
  }

  // ---------- LAN ----------
  playerName() {
    const s = this.g.settings;
    if (!s.playerName) { s.playerName = '플레이어' + (100 + Math.floor(Math.random() * 900)); SaveManager.saveSettings(s); }
    return s.playerName;
  }
  setPlayerName(n) {
    const name = cleanName(n);
    this.g.settings.playerName = name;
    SaveManager.saveSettings(this.g.settings);
    return name;
  }

  bindLan() {
    document.querySelectorAll('#screen-lan .mode-card').forEach(c => c.addEventListener('click', () => {
      Sound.init(); Sound.click();
      document.querySelectorAll('#screen-lan .mode-card').forEach(x => x.classList.remove('selected'));
      c.classList.add('selected');
      this.lanMode = c.dataset.mode;
    }));
    const input = $('chat-input');
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault(); const v = input.value; input.value = '';
        if (v.trim() && this.chatHist[this.chatHist.length - 1] !== v) { this.chatHist.push(v); if (this.chatHist.length > 100) this.chatHist.shift(); }
        this.g.closeChat(v);
      }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        // like a command prompt: Up walks back through what was typed before, Down forward again
        e.preventDefault();
        const H = this.chatHist;
        if (this.histI === undefined || this.histI > H.length) this.histI = H.length;
        if (this.histI === H.length) this.histDraft = input.value;
        const ni = this.histI + (e.key === 'ArrowUp' ? -1 : 1);
        if (ni < 0 || ni > H.length) return;
        this.histI = ni;
        input.value = ni === H.length ? this.histDraft : H[ni];
        input.setSelectionRange(input.value.length, input.value.length);
        this.tab = null; this.updateSuggest();
      }
      else if (e.key === 'Escape') { e.preventDefault(); input.value = ''; this.g.closeChat(''); }
      else if (e.key === 'Tab') { e.preventDefault(); this.completeCommand(e.shiftKey); }
      e.stopPropagation();
    });
    input.addEventListener('input', () => { this.tab = null; this.updateSuggest(); });
    $('join-name').addEventListener('keydown', e => { if (e.key === 'Enter') this.doJoin(); });
    $('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') this.doJoin(); });
    $('join-code').addEventListener('input', () => {
      const el = $('join-code'), v = cleanRoomCode(el.value);
      if (el.value !== v) el.value = v;
      this.updateJoinButton();
    });
  }

  // title screen -> join a friend's game
  openJoin(msg, code) {
    $('join-name').value = this.playerName();
    if (code !== undefined) $('join-code').value = cleanRoomCode(code);
    $('join-msg').textContent = msg || '';
    this.show('screen-join');
    this.refreshJoin();
  }

  // what can be joined from here: a room code always; a game on the LAN server this page came from
  async refreshJoin() {
    const box = $('join-status'), seq = (this.joinSeq = (this.joinSeq || 0) + 1);
    this.joinLanOpen = false;
    this.updateJoinButton();
    const codeHelp = p2pAvailable()
      ? '방장이 알려 준 <b>방 코드</b>를 입력하고 <b>참가하기</b>를 누르세요. 인터넷에 연결되어 있으면 다른 곳에 있는 친구와도 함께할 수 있습니다.'
      : '이 브라우저는 방 코드 접속(WebRTC)을 지원하지 않습니다. 최신 Chrome, Edge, Firefox, Safari를 사용하세요.';
    if (!lanUrl()) { box.innerHTML = codeHelp; return; }
    box.textContent = '이 주소의 LAN 게임을 찾는 중...';
    const st = await lanStatus();
    if (seq !== this.joinSeq) return;
    if (!st || !st.open) {
      box.innerHTML = codeHelp + (st ? '<br>이 LAN 서버에는 아직 열린 게임이 없습니다. 방장이 게임 메뉴(ESC)에서 "멀티플레이 열기"를 누른 뒤 새로고침하세요.' : '');
      return;
    }
    box.innerHTML = `<div class="lan-world"></div><div class="lan-meta"></div><div class="lan-meta">방 코드를 비워 두면 이 LAN 게임에 참가합니다.</div>`;
    box.querySelector('.lan-world').textContent = st.world || '월드';
    box.querySelector('.lan-meta').textContent = `방장 ${st.host} · 접속 중 ${st.players.length}명: ${st.players.join(', ')}`;
    this.joinLanOpen = true;
    this.updateJoinButton();
  }

  updateJoinButton() {
    const code = cleanRoomCode($('join-code').value);
    $('join-go').disabled = this.joining || !(code.length === ROOM_LEN || (!code && this.joinLanOpen));
  }

  async doJoin() {
    const go = $('join-go');
    this.updateJoinButton();
    if (go.disabled) return;
    const name = this.setPlayerName($('join-name').value);
    const code = cleanRoomCode($('join-code').value);
    $('join-name').value = name;
    $('join-code').value = code;
    this.joining = true;
    go.disabled = true;
    $('join-msg').textContent = code ? '방장에게 연결하는 중... (최대 20초)' : '접속 중...';
    try { await this.g.joinLan(name, code); }
    catch (e) {
      if (this.g.state === 'title') this.show('screen-join');
      $('join-msg').textContent = e.message;
    } finally {
      this.joining = false;
      this.updateJoinButton();
    }
  }

  // pause menu -> open this world to friends
  openLanScreen() {
    const g = this.g, net = g.net;
    $('lan-name').value = this.playerName();
    $('lan-msg').textContent = '';
    const open = !!(net && net.isHost);
    $('lan-setup').classList.toggle('hidden', open);
    $('lan-open').classList.toggle('hidden', !open);
    if (!open) {
      this.lanMode = g.mode;
      document.querySelectorAll('#screen-lan .mode-card').forEach(x => x.classList.toggle('selected', x.dataset.mode === this.lanMode));
      $('lan-msg').innerHTML = lanUrl()
        ? 'LAN 서버(start-lan-server.bat)로 연 게임입니다. 시작하면 같은 공유기(와이파이)의 친구가 접속할 주소가 나옵니다. 인터넷이 없어도 됩니다.'
        : '시작하면 <b>방 코드</b>가 만들어집니다. 친구는 같은 게임 페이지에서 <b>멀티플레이 참가</b>를 누르고 코드를 입력하면 됩니다. (인터넷 연결 필요)';
    } else this.renderLanInfo();
    this.show('screen-lan');
  }

  renderLanInfo() {
    const net = this.g.net;
    if (!net || !net.isHost) return;
    const names = [...net.remotes.values()].map(r => r.name);
    const meta = `<div class="lan-meta">친구의 게임 모드: ${net.mode === 'creative' ? '크리에이티브' : '서바이벌'} · 접속한 친구 ${names.length}명${names.length ? ': ' + escapeHtml(names.join(', ')) : ''}</div>`;
    if (net.kind === 'room') {
      const link = roomLink(net.code);
      $('lan-info').innerHTML = `<div class="lan-world">멀티플레이 열림</div>
        <div>친구가 이 게임 페이지에서 <b>멀티플레이 참가</b>를 누르고 아래 방 코드를 입력하면 됩니다.</div>
        <div class="room-code">${escapeHtml(formatRoomCode(net.code))}</div>
        ${link ? `<div>또는 이 초대 링크를 보내세요:</div><div class="lan-urls"><code id="room-link">${escapeHtml(link)}</code></div>
        <div class="row-btns"><button class="btn" id="copy-room">초대 링크 복사</button></div>` : '<div class="lan-meta">게임을 파일로 열어서 초대 링크는 없습니다. 친구도 같은 게임 파일을 열고 코드를 입력하면 됩니다.</div>'}
        ${meta}
        <div class="lan-meta">이 탭이 닫히면 친구들의 연결도 끊깁니다. 다른 탭으로 옮겨도 월드는 계속 돌아갑니다.</div>`;
      const btn = $('copy-room');
      if (btn) btn.onclick = async () => {
        try { await navigator.clipboard.writeText(link); btn.textContent = '복사했습니다'; }
        catch (e) {
          const r = document.createRange(); r.selectNodeContents($('room-link'));
          const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
          btn.textContent = 'Ctrl+C로 복사하세요';
        }
      };
      return;
    }
    const urls = net.addresses.map(a => `http://${a}:${net.port}`);
    $('lan-info').innerHTML = `<div class="lan-world">LAN에 공개 중</div>
      <div>같은 공유기(와이파이)에 연결된 친구가 브라우저 주소창에 아래 주소를 입력하고 <b>멀티플레이 참가</b>를 누르면 됩니다.</div>
      <div class="lan-urls">${urls.length ? urls.map(u => `<code>${escapeHtml(u)}</code>`).join('') : '네트워크 주소를 찾지 못했습니다. 이 컴퓨터가 네트워크에 연결되어 있는지 확인하세요.'}</div>
      ${meta}`;
  }

  async startLan() {
    const g = this.g, btn = document.querySelector('[data-action="lan-start"]');
    const name = this.setPlayerName($('lan-name').value);
    btn.disabled = true;
    $('lan-msg').textContent = '멀티플레이를 여는 중...';
    try {
      await g.openLan(this.lanMode, name);
      this.chatLine(g.net.kind === 'room' ? `멀티플레이를 열었습니다. 방 코드: ${formatRoomCode(g.net.code)}` : 'LAN에 공개했습니다. 친구가 접속하면 여기에 표시됩니다.', 'sys');
      this.openLanScreen();
    } catch (e) {
      $('lan-msg').textContent = e.message;
    } finally { btn.disabled = false; }
  }

  updatePauseMenu() {
    const net = this.g.net, client = !!(net && net.isClient);
    const bw = !!this.g.bw;
    $('btn-bw').classList.toggle('hidden', !bw);
    $('btn-lan').classList.toggle('hidden', client || bw);
    $('btn-lan').textContent = net && net.isHost ? '멀티플레이 정보' : '멀티플레이 열기';
    document.querySelector('#screen-pause [data-action="save"]').classList.toggle('hidden', client || bw);
    document.querySelector('#screen-pause [data-action="quit"]').textContent = client || bw ? '나가기 (타이틀로)' : '저장하고 타이틀로';
    const names = net ? (net.isHost ? [net.name, ...[...net.remotes.values()].map(r => r.name)] : net.playerNames()) : [];
    const where = net ? (net.kind === 'room' ? (net.isHost ? `방 코드 ${formatRoomCode(net.code)}` : '멀티플레이') : (net.isHost ? 'LAN 공개 중' : 'LAN 게임')) : '';
    $('pause-lan').textContent = net ? `${where} · ${names.length}명: ${names.join(', ')}` : '';
  }

  // ---------- chat ----------
  chatLine(text, cls) {
    const box = $('chat'), el = document.createElement('div');
    el.className = 'chat-line' + (cls ? ' ' + cls : '');
    el.textContent = text;
    el.dataset.t = performance.now();
    box.appendChild(el);
    while (box.children.length > 12) box.removeChild(box.firstChild);
  }
  clearChat() { $('chat').innerHTML = ''; this.showChatInput(false); }
  chatText() { return $('chat-input').value; }
  showChatInput(on, prefix) {
    const input = $('chat-input');
    input.classList.toggle('hidden', !on);
    $('chat').classList.toggle('open', on);
    $('chat-wrap').classList.toggle('typing', on);
    this.tab = null;
    if (on) {
      this.histI = this.chatHist.length; this.histDraft = '';
      input.placeholder = this.g.touch.on ? '메시지 (/: 명령어, 화면 탭: 취소)' : '메시지를 입력하고 Enter (/: 명령어, ESC: 취소)';
      // focus at once (the opening key's default is prevented), so fast typing right after "/" isn't lost
      input.value = prefix || '';
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    } else input.blur();
    this.updateSuggest();
  }

  // ---------- command suggestions ----------
  // what is being typed: the command (part 0) or one of its arguments, and the choices for it
  commandContext(text) {
    if (!text.startsWith('/')) return null;
    const parts = text.slice(1).split(' ');
    const last = parts.length - 1, q = parts[last].toLowerCase();
    if (last === 0) {
      const list = COMMANDS.filter(c => c.name.startsWith(q) || (c.alias || []).some(a => a.startsWith(q)));
      return { parts, cmd: null, arg: -1, q, choices: list.map(c => c.name), list };
    }
    const cmd = findCommand(parts[0]), arg = last - 1;
    const opts = cmd && cmd.opts[arg] ? cmd.opts[arg](this.g) : [];
    return { parts, cmd, arg, q, choices: opts.filter(o => o.toLowerCase().startsWith(q)) };
  }

  updateSuggest() {
    const box = $('chat-suggest'), input = $('chat-input');
    const ctx = !input.classList.contains('hidden') && this.commandContext(input.value);
    if (!ctx) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const sel = this.tab ? this.tab.list[this.tab.i] : null;
    const row = (main, sub, on) => `<div class="sg-row${on ? ' on' : ''}"><span class="sg-main">${main}</span>${sub ? `<span class="sg-sub">${escapeHtml(sub)}</span>` : ''}</div>`;
    let h = '';
    if (ctx.arg < 0) {
      // the command list (all of them right after "/")
      for (const c of ctx.list) {
        const name = escapeHtml('/' + c.name), rest = escapeHtml(c.args.length ? ' ' + c.args.join(' ') : '');
        h += row(`<b>${name}</b>${rest}`, c.desc + (c.alias ? `  (${c.alias.map(a => '/' + a).join(', ')})` : ''), sel === c.name);
      }
      if (!ctx.list.length) h = row('알 수 없는 명령어', '/help 로 목록 보기');
    } else if (!ctx.cmd) {
      h = row(escapeHtml('/' + ctx.parts[0]), '알 수 없는 명령어 · Backspace로 지우고 다시 고르세요');
    } else {
      // usage with the argument being typed highlighted, then its choices
      const c = ctx.cmd;
      const usage = '/' + escapeHtml(c.name) + c.args.map((a, i) => ' ' + (i === ctx.arg ? `<b>${escapeHtml(a)}</b>` : escapeHtml(a))).join('');
      h += row(usage, ctx.arg >= c.args.length ? '입력 끝 · Enter로 실행' : c.desc);
      const MAXC = 12, at = Math.max(0, ctx.choices.indexOf(sel)), from = at >= MAXC ? at - MAXC + 1 : 0;   // long lists scroll with the selection
      for (const o of ctx.choices.slice(from, from + MAXC)) {
        const hint = COMMAND_HINTS[o] || (MOB_DEFS[o] ? MOB_DEFS[o].name : ENCH[o] ? ENCH[o].name : codeName(o));
        h += row(escapeHtml(o), hint, sel === o);
      }
      if (ctx.choices.length > MAXC) h += row('…', `후보 ${ctx.choices.length}개 · 더 입력해 좁히기`);
    }
    h += '<div class="sg-help">Tab: 자동완성 (계속 누르면 다음 후보, Shift+Tab: 이전) · Enter: 실행 · ESC: 닫기</div>';
    box.innerHTML = h;
    box.classList.remove('hidden');
  }

  // Tab: finish the word being typed. One choice: take it (and a space if more is expected);
  // several: first the part they all share, then each choice in turn on further presses.
  completeCommand(back) {
    const input = $('chat-input');
    if (this.tab && input.value === this.tab.text) {
      const t = this.tab;
      t.i = (t.i + (back ? -1 : 1) + t.list.length) % t.list.length;
      t.text = t.head + t.list[t.i];
      input.value = t.text;
      this.updateSuggest();
      return;
    }
    const ctx = this.commandContext(input.value);   // only commands complete; plain chat is left alone
    if (!ctx || !ctx.choices.length) return;
    const head = '/' + ctx.parts.slice(0, -1).map(p => p + ' ').join('');
    const L = ctx.choices;
    const more = c => {
      const cmd = ctx.arg < 0 ? findCommand(c) : ctx.cmd;
      return ctx.arg < 0 ? cmd.args.length > 0 : ctx.arg < cmd.args.length - 1;
    };
    if (L.length === 1) {
      input.value = head + L[0] + (more(L[0]) ? ' ' : '');
      this.tab = null;
    } else {
      let common = L[0];
      for (const c of L) while (!c.toLowerCase().startsWith(common.toLowerCase())) common = common.slice(0, -1);
      if (common.length > ctx.q.length) { input.value = head + common; this.tab = null; }
      else {
        const i = back ? L.length - 1 : 0;
        this.tab = { head, list: L, i, text: head + L[i] };
        input.value = this.tab.text;
      }
    }
    input.setSelectionRange(input.value.length, input.value.length);
    this.updateSuggest();
  }
  updateChat() {
    const now = performance.now(), open = $('chat').classList.contains('open');
    for (const el of $('chat').children) {
      const age = (now - +el.dataset.t) / 1000;
      el.style.opacity = open ? 1 : age < 9 ? 1 : Math.max(0, 1 - (age - 9));
    }
  }

  // ---------- HUD ----------
  slotHTML(s) {
    if (!s) return '';
    let h = `<img class="slot-icon" src="${ICON_URL[s.id]}">`;
    // enchanted items shimmer
    if (s.ench) h += `<div class="glint" style="-webkit-mask-image:url(${ICON_URL[s.id]});mask-image:url(${ICON_URL[s.id]})"></div>`;
    // a shield knocked aside by an axe: greyed until it can be used again (updateHUD)
    if (s.id === I.SHIELD) h += '<div class="slot-cool"></div>';
    if (s.count > 1) h += `<span class="slot-count">${s.count}</span>`;
    const full = toolDur(s.id);
    if (full && s.dur !== undefined && s.dur < full) {
      const f = s.dur / full;
      const col = `hsl(${Math.round(f * 120)},90%,45%)`;
      h += `<div class="slot-dur"><div style="width:${f * 100}%;background:${col}"></div></div>`;
    }
    return h;
  }

  updateHotbar() {
    const inv = this.g.inventory;
    if (!inv) return;
    for (let i = 0; i < 9; i++) {
      const el = this.hbSlots[i];
      const html = this.slotHTML(inv.slots[i]);
      if (el._html !== html) { el.innerHTML = html; el._html = html; }
      el.classList.toggle('selected', i === inv.selected);
    }
    // the shield on the left arm, beside the hotbar while there is one
    const off = $('offhand'), oh = this.slotHTML(inv.offhand);
    if (off._html !== oh) { off.innerHTML = oh; off._html = oh; off.classList.toggle('hidden', !oh); }
    if (this.g.state === 'inventory') this.renderInvSlots();
  }

  updateHUD(dt, underwater, inLava) {
    const g = this.g, p = g.player;
    if (this.itemNameTimer > 0) { this.itemNameTimer -= dt; if (this.itemNameTimer <= 0) $('item-name').style.opacity = 0; }
    if (this.toastTimer > 0) { this.toastTimer -= dt; if (this.toastTimer <= 0) $('toast').style.opacity = 0; }
    this.chatT = (this.chatT || 0) - dt;
    if (this.chatT <= 0) { this.chatT = 0.1; this.updateChat(); }
    $('water-overlay').style.opacity = underwater ? 1 : 0;
    $('water-overlay').style.background = inLava ? 'rgba(220,70,10,0.7)' : 'rgba(20,60,160,0.35)';
    if (inLava) $('water-overlay').style.opacity = 1;
    $('hurt-overlay').style.opacity = p.hurtTime > 0 ? Math.min(1, p.hurtTime * 2.5) : 0;
    $('fire-overlay').style.opacity = p.fire > 0 && g.mode === 'survival' ? 0.75 : 0;
    // a nether portal pulling the player in; the land on the other side loading
    $('portal-overlay').style.opacity = p.portalT > 0 ? Math.min(0.85, 0.15 + p.portalT / (g.mode === 'creative' ? 0.4 : 4) * 0.7) : 0;
    const tr = $('travel-overlay'), tw = g.travelWait > 0.3 && g.state !== 'dead';
    if (tw !== this._travelShown) { this._travelShown = tw; tr.classList.toggle('hidden', !tw); }
    if (tw) {
      const t = g.travelTo && performance.now() - g.travelTo.t < 20000 ? g.travelTo.kind : null;
      const msg = t === 'nether' ? 'X더로 들어가는 중...' : t === 'end' ? 'X드로 들어가는 중...' : t === 'overworld' ? '오버월드로 돌아가는 중...' : '지형을 불러오는 중...';
      if (tr._msg !== msg) { tr._msg = msg; tr.firstChild.textContent = msg; }
    }
    // falling asleep: the screen fades to dark
    const sl = $('sleep-overlay');
    if (p.sleep) {
      sl.style.opacity = Math.min(0.92, p.sleep.t / 2.5 * 0.92);
      const net = g.net, others = net ? (net.isHost ? [...net.remotes.values()].filter(r => r.ready && r.mode !== 'spectator') : null) : [];
      const msg = !g.canSleep ? '' : others === null ? '모든 플레이어가 잠들면 아침이 됩니다' : others.length ? `잠든 플레이어 ${1 + others.filter(r => r.sleeping).length} / ${1 + others.length}` : '';
      if (sl._msg !== msg) { sl._msg = msg; sl.firstChild.textContent = msg; }
    } else sl.style.opacity = 0;
    // experience bar and level
    const showXp = g.mode === 'survival' && !g.bw;
    const xk = showXp ? `${p.xpLevel}|${Math.round(p.xpProgress * 182)}` : '-';
    if (xk !== this._xpKey) {
      this._xpKey = xk;
      $('xp-row').style.visibility = showXp ? 'visible' : 'hidden';
      $('xp-fill').style.width = (clamp(p.xpProgress, 0, 1) * 100) + '%';
      $('xp-level').textContent = p.xpLevel > 0 ? p.xpLevel : '';
    }
    // down the pistol's sights: they take the crosshair's place
    const sights = g.hand.flash !== null && g.hand.aim > 0.6;
    if (sights !== this._sights) { this._sights = sights; $('hud').classList.toggle('sights', sights); }
    // the bullets in the pistol and the spare ones
    const gun = g.holdingGun ? g.inventory.held : null;
    const ammo = gun ? `${gun.ammo || 0}|${g.mode === 'creative' ? '∞' : g.inventory.count(I.BULLET)}` : '';
    if (ammo !== this._ammo) {
      this._ammo = ammo;
      const el = $('ammo'), [n, spare] = ammo.split('|');
      el.classList.toggle('hidden', !gun);
      if (gun) el.innerHTML = Array.from({ length: GUN_MAG }, (_, i) => `<img src="${ICON_URL[I.BULLET]}" class="${i < +n ? '' : 'spent'}" alt="">`).join('') + `<span>${spare}</span>`;
    }
    const cool = Math.ceil(g.shieldCool / SHIELD_DISABLE * 50) * 2;
    if (cool !== this._shieldCool) { this._shieldCool = cool; $('hud').style.setProperty('--shield-cool', cool + '%'); }
    // attack cooldown indicator under the crosshair
    const prog = g.attackProgress(), ai = $('attack-ind');
    const showAtk = prog < 1 && g.state === 'playing';
    if (showAtk !== this._atkShown) { ai.style.display = showAtk ? 'block' : 'none'; this._atkShown = showAtk; }
    if (showAtk) ai.firstChild.style.width = Math.round(prog * 100) + '%';

    const creative = g.mode !== 'survival';
    const showAir = !creative && (p.headInWater || p.air < 15);
    const poisoned = p.effects.poison > 0, hungry = p.effects.hunger > 0, withered = p.effects.wither > 0;
    const hp = Math.ceil(p.health), armor = g.inventory.armorPoints();
    const key = creative ? 'c' : `${hp}|${p.hunger}|${showAir ? Math.ceil(p.air / 1.5) : -1}|${poisoned}|${hungry}|${armor}|${withered}`;
    if (key !== this.lastStatus) {
      this.lastStatus = key;
      $('status-row').style.visibility = creative ? 'hidden' : 'visible';
      if (!creative) {
        const row = (val, set) => {
          let h = '';
          for (let i = 0; i < 10; i++) {
            const st = val >= (i + 1) * 2 ? 'full' : val === i * 2 + 1 ? 'half' : 'empty';
            h += `<img class="pix${val <= 4 && (set === this.icons.heart || set === this.icons.heartPoison || set === this.icons.heartWither) ? ' shake' : ''}" src="${set[st]}">`;
          }
          return h;
        };
        $('hearts').innerHTML = row(hp, withered ? this.icons.heartWither : poisoned ? this.icons.heartPoison : this.icons.heart);
        $('armor-bar').innerHTML = armor > 0 ? row(armor, this.icons.armor) : '';
        $('hunger').innerHTML = row(p.hunger, hungry ? this.icons.foodHunger : this.icons.food);
        let bh = '';
        if (showAir) for (let i = 0; i < Math.ceil(p.air / 1.5); i++) bh += `<img class="pix" src="${this.icons.bubble}">`;
        $('bubbles').innerHTML = bh;
      }
    }

    if (this.debugOn) {
      this.debugTimer -= dt;
      if (this.debugTimer <= 0) {
        this.debugTimer = 0.2;
        const w = g.world, pos = p.pos;
        const bx = Math.floor(pos.x), by = Math.floor(pos.y), bz = Math.floor(pos.z);
        const l = w.getLight(bx, by, bz);
        const dirs = ['북(-Z)', '서(-X)', '남(+Z)', '동(+X)'];
        const yawN = ((p.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const facing = dirs[Math.round(yawN / (Math.PI / 2)) % 4];
        let meshed = 0;
        for (const c of w.chunks.values()) if (c.meshed) meshed++;
        const hrs = Math.floor(((g.time * 24) + 6) % 24), mins = Math.floor((g.time * 24 * 60) % 60);
        const t = g.target;
        const dim = dimOf(pos.x), sx = shownX(pos.x), sbx = Math.floor(sx);
        const other = dim === 'nether' ? `  (오버월드 기준 ${Math.floor(sx * 8)} ${Math.floor(pos.z * 8)})` : dim === 'overworld' ? `  (X더 기준 ${Math.floor(pos.x / 8)} ${Math.floor(pos.z / 8)})` : '';
        $('debug').textContent =
          `Cube Frontier  ${g.fps} fps\n` +
          `차원: ${dim === 'nether' ? 'X더' : dim === 'end' ? 'X드' : '오버월드'}${other}\n` +
          `XYZ: ${sx.toFixed(2)} / ${pos.y.toFixed(2)} / ${pos.z.toFixed(2)}\n` +
          `블록: ${sbx} ${by} ${bz}  청크: ${sbx >> 4} ${bz >> 4}\n` +
          `방향: ${facing}\n` +
          `바이옴: ${w.biomeName(bx, bz)}\n` +
          `빛: 하늘 ${l >> 4}, 블록 ${l & 15}\n` +
          `시간: ${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}  날씨: ${g.weather.thunderTarget ? '뇌우' : g.weather.rainTarget ? '비' : '맑음'}  모드: ${MODE_NAMES[g.mode]}\n` +
          `청크: ${w.chunks.size} 로드, ${meshed} 메쉬\n` +
          `엔티티: ${g.entities.length}  몹: 동물 ${g.mobs.count(false)}, 몬스터 ${g.mobs.count(true)}  난이도: ${DIFF_NAMES[g.mobs.difficulty]}\n` +
          `시드: ${g.worldData.seed}${g.net ? (g.net.isHost ? `  멀티 방장 (친구 ${g.net.remotes.size}명)` : '  멀티 참가') : ''}\n` +
          (t ? `대상: ${BLOCKS[t.id].name} (${shownX(t.x)}, ${t.y}, ${t.z})` : '대상: 없음');
      }
    }
  }

  // ---------- inventory, crafting grid, furnace, recipe book ----------
  bindInventory() {
    this.bookOpen = true;
    this.bookCraftable = false;
    this.grid = null; this.size = 0; this.furnace = null; this.ghost = null; this.kind = null;
    this.bookIcon = drawTemplate(['................', '..aaaaaaaaaaa...', '..abbbbbbbbbba..', '..abbbbbbbbbba..', '..abbccccccbba..', '..abbbbbbbbbba..',
      '..abbccccbbbba..', '..abbbbbbbbbba..', '..abbbbbbbbbba..', '..abbbbbbbbbba..', '..abbbbbbbbbba..', '..adwwwwwwwwwa..', '..aaaaaaaaaaaa..',
      '................', '................', '................'], { a: [30, 60, 20], b: [70, 150, 50], c: [200, 230, 150], d: [40, 80, 30], w: [236, 232, 210] }).toDataURL();
    const scr = $('screen-inventory');
    // (in touch mode mouse events are only the browser's copies of taps: the touch handling below does those)
    scr.addEventListener('mousemove', e => {
      if (this.g.touch.on) return;
      const cs = $('cursor-stack');
      cs.style.left = e.clientX + 'px'; cs.style.top = e.clientY + 'px';
      const tt = $('tooltip');
      tt.style.left = (e.clientX + 16) + 'px'; tt.style.top = (e.clientY - 10) + 'px';
    });
    scr.addEventListener('mousedown', e => {
      if (e.target.tagName === 'INPUT' || this.g.touch.on) return;
      if (this.invClick(e.target, e.button, e.shiftKey)) e.preventDefault();
    });
    scr.addEventListener('contextmenu', e => e.preventDefault());
    scr.addEventListener('mouseover', e => { if (!this.g.touch.on) this.showTooltip(e); });
    this.bindInventoryTouch(scr);
    window.addEventListener('resize', () => this.fitInventory());
    $('creative-search').addEventListener('input', () => this.renderCreative());
    $('book-search').addEventListener('input', () => this.renderBook());
    $('book-craftable').addEventListener('change', e => { this.bookCraftable = e.target.checked; this.renderBook(); });
  }

  // a click (button 0 left, 2 right) on something in the inventory screen; false: nothing there to click
  invClick(t, button, shift) {
    const scr = $('screen-inventory');
    const slot = t.closest('[data-slot]');
    const cr = t.closest('[data-cid]');
    const bk = t.closest('[data-book]');
    const eo = t.closest('[data-eopt]'), tr = t.closest('[data-trade]');
    if (t.closest('#bw-shop')) return this.bw.click(t);
    if (eo) this.onEnchantClick(+eo.dataset.eopt);
    else if (tr) this.g.doTrade(+tr.dataset.trade, shift ? 64 : 1);
    else if (slot) this.onSlotClick(slot.dataset.slot, button, shift);
    else if (cr) this.onCreativeClick(+cr.dataset.cid, button, shift);
    else if (bk) this.onBookClick(+bk.dataset.book, shift);
    else if (t.closest('#book-btn')) { Sound.click(); this.bookOpen = !this.bookOpen; this.renderBook(); this.fitInventory(); }
    else if ((t.id === 'inv-trash' || t === scr) && this.cursor && this.g.bw && this.g.bw.bound(this.cursor.id)) this.toast('버릴 수 없는 아이템입니다');
    else if (t.id === 'inv-trash') { if (this.cursor) { this.cursor = null; Sound.click(); this.renderCursor(); } }
    else if (t.closest('#inv-quick')) { Sound.click(); this.setQuick(!this.quick); }
    else if (t.closest('#inv-close')) { Sound.click(); this.g.closeInventory(); }
    else if (t === scr && this.cursor) {
      // click outside the window: throw the held stack
      this.g.throwItem(this.cursor); this.cursor = null; this.renderCursor();
    } else return false;
    return true;
  }

  // ----- the inventory by touch -----
  // A tap clicks (when the finger lifts), holding still on a slot clicks with the right button (half a stack / one item),
  // and dragging a stack out of a slot picks it up and puts it down in the slot where the finger lifts.
  // With the quick move button switched on, a tap is a quick move. Lists (all items, recipes, trades) scroll by swiping.
  bindInventoryTouch(scr) {
    const HIT = '[data-slot],[data-cid],[data-book],[data-eopt],[data-trade],[data-shoptab],[data-shop],[data-up],[data-trap],#book-btn,#inv-trash,#inv-quick,#inv-close';
    const HOLD_MS = 450, MOVE = 10;
    const at = (e, sel) => { const el = document.elementFromPoint(e.clientX, e.clientY); return el && el.closest(sel); };
    const slotAt = e => at(e, '[data-slot]');
    const stackIn = el => el.dataset.cid !== undefined || (el.dataset.slot === 'o' ? this.craftResultStack() : this.slotGet(el.dataset.slot));
    this.tp = null;
    scr.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || e.target.tagName === 'INPUT' || this.tp) return;
      e.preventDefault();
      const el = e.target.closest(HIT) || (e.target === scr ? scr : null);
      const src = el && (el.dataset.slot !== undefined || el.dataset.cid !== undefined) ? el : null;   // can be held or dragged from
      const tp = this.tp = { id: e.pointerId, x0: e.clientX, y0: e.clientY, el, src, moved: false, held: false, drag: false };
      if (src) tp.timer = setTimeout(() => {
        if (this.tp !== tp || tp.moved || this.g.state !== 'inventory') return;
        tp.held = true;
        this.invClick(src, 2, false);
        if (navigator.vibrate) navigator.vibrate(12);
      }, HOLD_MS);
      this.touchPoint(e.clientX, e.clientY);
      this.touchTip(e.target, e.clientX, e.clientY);
    });
    window.addEventListener('pointermove', e => {
      const tp = this.tp;
      if (!tp || e.pointerId !== tp.id) return;
      this.touchPoint(e.clientX, e.clientY);
      if (!tp.moved && Math.hypot(e.clientX - tp.x0, e.clientY - tp.y0) > MOVE) {
        tp.moved = true;
        clearTimeout(tp.timer);
        $('tooltip').classList.add('hidden');
      }
      // dragged out of its slot: pick the stack up (in the item list only sideways: up and down scrolls it)
      const sideways = Math.abs(e.clientX - tp.x0) > Math.abs(e.clientY - tp.y0);
      if (tp.moved && tp.src && !tp.drag && !tp.held && !this.cursor && at(e, '[data-slot],[data-cid]') !== tp.src &&
        (tp.src.dataset.cid === undefined || sideways) && stackIn(tp.src) && this.g.state === 'inventory') {
        tp.drag = true;
        this.invClick(tp.src, 0, false);
      }
    });
    const end = (e, cancel) => {
      const tp = this.tp;
      if (!tp || e.pointerId !== tp.id) return;
      this.tp = null;
      clearTimeout(tp.timer);
      clearTimeout(this.tipTimer);
      this.tipTimer = setTimeout(() => { if (!this.tp) $('tooltip').classList.add('hidden'); }, 1200);
      if (cancel || this.g.state !== 'inventory') return;   // cancelled: the list scrolled
      if (!tp.moved) { if (!tp.held && tp.el) this.invClick(tp.el, 0, this.quick); return; }
      // lifted after a drag: put the stack down here
      const over = slotAt(e);
      if (over && this.cursor && (tp.drag || over !== tp.src)) this.invClick(over, 0, false);
    };
    window.addEventListener('pointerup', e => end(e, false));
    window.addEventListener('pointercancel', e => end(e, true));
  }

  // the quick move button: while it's on, a tap does what Shift+click does
  setQuick(on) { this.quick = on; $('inv-quick').classList.toggle('on', on); }

  // the held stack floats just above the finger, where it can be seen
  touchPoint(x, y) {
    const cs = $('cursor-stack');
    cs.style.left = x + 'px'; cs.style.top = (y - 44) + 'px';
  }

  // what is under the finger, above it (kept on screen)
  touchTip(target, x, y) {
    clearTimeout(this.tipTimer);
    const tt = $('tooltip');
    this.showTooltip({ target });
    if (tt.classList.contains('hidden')) return;
    const w = tt.offsetWidth, h = tt.offsetHeight;
    let top = y - h - 74;
    if (top < 4) top = y + 36;
    tt.style.left = clamp(x - w / 2, 4, Math.max(4, window.innerWidth - w - 4)) + 'px';
    tt.style.top = top + 'px';
  }

  // shrink the inventory to fit a narrow screen (a tablet held upright), so no part of it is out of reach or under a
  // phone's notch (the screen's padding keeps clear of that)
  fitInventory() {
    const scr = $('screen-inventory'), wrap = scr.querySelector('.inv-wrap');
    if (!wrap || scr.classList.contains('hidden')) return;
    wrap.style.zoom = '';
    const css = getComputedStyle(scr), px = (...sides) => sides.reduce((n, k) => n + parseFloat(css['padding' + k]), 12);
    const s = Math.min(1, (window.innerWidth - px('Left', 'Right')) / wrap.offsetWidth, (window.innerHeight - px('Top', 'Bottom')) / wrap.offsetHeight);
    if (s < 0.99) wrap.style.zoom = Math.max(0.5, s).toFixed(3);
  }

  showTooltip(e) {
    const el = e.target.closest('[data-slot],[data-cid],[data-book],[data-tstack],[data-eopt],[data-shop],[data-up],[data-trap]');
    const tt = $('tooltip');
    const offer = el && el.closest('#bw-shop') ? this.bw.tip(el) : null;
    if (offer) { tt.innerHTML = offer; tt.classList.remove('hidden'); return; }
    if (!el) { tt.classList.add('hidden'); return; }
    let id = null, extra = '', stack = null;
    if (el.dataset.eopt !== undefined) {
      // an enchanting table offer: what it costs and a hint of what it gives
      const o = this.enchOffers && this.enchOffers[+el.dataset.eopt];
      if (!o) { tt.classList.add('hidden'); return; }
      const k = Object.keys(o.ench)[0], lv = this.g.player.xpLevel, lap = this.ench.lapis ? this.ench.lapis.count : 0, cr = this.g.mode === 'creative';
      tt.innerHTML = `${escapeHtml(enchText(k, o.ench[k]))} . . . ?<div class="tt-sub">레벨 ${o.cost} 이상 필요 (${o.lapis}레벨 사용) · 청금석 ${o.lapis}개</div>` +
        (!cr && lv < o.cost ? `<div class="tt-bad">레벨이 부족합니다 (지금 ${lv})</div>` : '') + (!cr && lap < o.lapis ? '<div class="tt-bad">청금석이 부족합니다</div>' : '');
      tt.classList.remove('hidden');
      return;
    }
    if (el.dataset.tstack !== undefined) { stack = this.tradeStacks && this.tradeStacks[+el.dataset.tstack]; if (stack) id = stack.id; }
    else if (el.dataset.slot !== undefined) {
      const ref = el.dataset.slot;
      const s = ref === 'o' ? this.craftResultStack() : this.slotGet(ref);
      if (s) { id = s.id; stack = s; if (s.dur !== undefined && toolDur(s.id)) extra = (s.id === I.PISTOL ? `장전 ${s.ammo || 0} / ${GUN_MAG}발 · ` : '') + `내구도 ${s.dur} / ${toolDur(s.id)}`; }
      else if (this.ghost && el.dataset.ghost) { id = +el.dataset.ghost; extra = '재료가 부족합니다'; }
      else if (ref[0] === 'h') {
        tt.innerHTML = '왼손 칸<div class="tt-sub">방패를 여기에 놓으면, 오른손에 다른 것을 든 채로 우클릭해서 막을 수 있습니다</div>';
        tt.classList.remove('hidden');
        return;
      } else if (ref[0] === 'a') {
        tt.innerHTML = `${ARMOR_SLOT_NAMES[+ref.slice(1)]} 갑옷 칸<div class="tt-sub">갑옷을 여기에 놓거나, 들고 우클릭해서 입습니다</div>`;
        tt.classList.remove('hidden');
        return;
      }
    } else if (el.dataset.cid !== undefined) id = +el.dataset.cid;
    else if (el.dataset.book !== undefined) {
      const r = this.bookRecipes()[+el.dataset.book];
      if (r.smelt) { id = r.smelt.out; extra = `재료: ${ITEMS[r.smelt.in].name} (화로)`; }
      else {
        id = r.craft.out[0];
        const need = {};
        for (const l of recipeLayout(r.craft, 3)) { const nm = l.ids.map(i => ITEMS[i].name).join('/'); need[nm] = (need[nm] || 0) + 1; }
        extra = '재료: ' + Object.entries(need).map(([n, c]) => `${n} ×${c}`).join(', ');
      }
    }
    if (id === null) { tt.classList.add('hidden'); return; }
    const def = ITEMS[id];
    if (!extra) {
      if (def.food) extra = `허기 +${def.food.hunger}` + (def.food.heal ? `, 체력 +${def.food.heal}` : '');
      if (def.tool && def.tool.type === 'sword') extra = `공격력 ${def.tool.attack}`;
      else if (def.tool && def.tool.type === 'bow') extra = '우클릭을 눌러 당기고 떼서 발사 (화살 필요)';
      else if (def.tool && def.tool.type === 'gun') extra = `좌클릭: 발사 · 우클릭: 조준 · ${GUN_MAG}발을 다 쏘고 좌클릭: 재장전 (총알 필요) · 피해 ${GUN_DAMAGE}`;
      else if (def.tool && def.tool.type === 'shears') extra = '양에게 우클릭: 양털 깎기';
      else if (def.tool && def.tool.type === 'igniter') extra = '우클릭: 불 붙이기 · TNT 점화 · 흑요석 틀 안에서: X더 차원문 열기';
      else if (def.tool && def.tool.attack && !extra) extra = `채굴 속도 x${def.tool.speed} · 공격력 ${def.tool.attack}`;
      if (id === I.BONE_MEAL) extra = '잔디 블록에 우클릭: 풀과 꽃이 자람 · 작물에 우클릭: 빨리 자람';
      if (this.g.bw && BW_TIPS[id]) extra = BW_TIPS[id];
      else if (id === B.TNT) extra = '부싯돌과 부시로 점화 · 4초 후 폭발';
      if (id === B.MEGA_TNT) extra = '부싯돌과 부시로 점화 · 4초 후 폭발 · 폭발력과 반경이 TNT의 1.5배';
      if (def.armor) extra = `방어 +${def.armor.def}${def.armor.tough ? `, 방어 강도 +${def.armor.tough}` : ''} · ${ARMOR_SLOT_NAMES[def.armor.slot]} · 들고 우클릭: 착용`;
      if (def.shield) extra = '우클릭(누르고 있기): 앞에서 오는 공격 막기 · 왼손에 들 수 있음 (F)';
      if (def.egg) extra = `블록에 우클릭: ${MOB_DEFS[def.egg].name} 소환`;
      if (def.tool && def.tool.type === 'hoe') extra = '잔디·흙에 우클릭: 경작지 만들기';
      if (def.plant) extra = (def.food ? `허기 +${def.food.hunger} · ` : '') + '경작지에 우클릭: 심기';
      if (id === I.OAK_DOOR) extra = '설치 후 우클릭으로 열고 닫기';
      if (id === I.BED) extra = '우클릭: 밤에 잠자기 (모두 자면 아침) · 리스폰 지점 설정';
      if (id === B.CHEST) extra = '아이템 27칸 보관';
      if (id === B.ENCHANT_TABLE) extra = '경험치 레벨과 청금석으로 마법 부여 · 주변 책장이 많을수록 강해짐';
      if (id === I.BUCKET) extra = '물·용암 원천에 우클릭: 담기 · 소에게 우클릭: 우유';
      if (id === I.WATER_BUCKET || id === I.LAVA_BUCKET) extra = '우클릭: 붓기';
      if (id === I.MILK_BUCKET) extra = '마시면 모든 효과가 사라짐';
      if (id === I.FISHING_ROD) extra = '우클릭: 던지기 · 찌가 잠기면 우클릭으로 낚기';
      if (id === I.EGG) extra = '우클릭: 던지기 (가끔 병아리가 나옴)';
      if (id === I.EXP_BOTTLE) extra = '우클릭: 던지면 경험치가 나옴';
      if (id === I.ENCHANTED_BOOK) extra = '제작 칸에 아이템과 함께 놓으면 마법이 옮겨짐';
      if (id === I.BONE) extra = '늑대에게 우클릭: 길들이기 · 제작: 뼛가루';
      if (id === B.SUGAR_CANE) extra = '물가의 모래·흙·잔디에 심기 · 종이 재료';
      if (id === B.CACTUS) extra = '모래 위에 심기 (옆에 블록이 없어야 함) · 닿으면 따끔';
      if (id === B.DEAD_BUSH) extra = '모래 위에 심기 · 부수면 막대기가 나오기도 함';
      if (id === B.RAIL) extra = '옆의 레일과 저절로 이어짐 (곡선·경사) · 마인카트가 달리는 길';
      if (id === B.POWERED_RAIL) extra = '지나가는 마인카트를 빠르게 밀어 줌 · 우클릭: 켜기/끄기 (꺼지면 브레이크)';
      if (id === I.MINECART) extra = '레일에 우클릭: 놓기 · 우클릭: 타기 · W: 출발 · Shift: 내리기';
      if (id === I.BULLET) extra = `권총에 ${GUN_MAG}발씩 장전됨 (빈 권총을 들고 좌클릭)`;
      if (id === I.BOAT) extra = '물에 우클릭: 놓기 · 우클릭: 타기 · W/S: 노 젓기 · A/D: 방향 · Shift: 내리기';
      if (id === B.SANDSTONE_STAIRS) extra = '바라보는 방향으로 올라가게 놓입니다';
      if (id === I.LAPIS) extra = '마법 부여에 사용';
      if (id === I.EMERALD) extra = '주민과 거래할 때 쓰는 화폐';
      if (id === B.OAK_STAIRS || id === B.COBBLE_STAIRS || id === B.NETHER_STAIRS) extra = '바라보는 방향으로 올라가게 놓입니다';
      if (id === B.OBSIDIAN) extra = '가로 4 × 세로 5로 틀을 세우고 안쪽에 불을 붙이면 X더 차원문이 열림';
      if (id === I.FIRE_CHARGE) extra = '우클릭: 불 붙이기 (한 번 쓰면 사라짐) · 차원문 열기';
      if (id === I.NETHER_WART) extra = 'X혼 모래에 심기 · 성직자가 사들임';
      if (id === I.GOLD_INGOT) extra = 'X글린에게 우클릭: 물물교환';
      if (id === I.BLAZE_ROD) extra = '제작: X레이즈 가루';
      if (id === I.BLAZE_POWDER) extra = '제작: 화염구 (석탄·화약과 함께)';
      if (id === I.GHAST_TEAR) extra = 'X스트가 흘린 눈물 · 귀한 전리품';
      if (id === I.MAGMA_CREAM) extra = '제작: X그마 블록';
      if (id === I.GOLD_NUGGET) extra = '9개로 금 주괴 제작';
      if (id === B.SOUL_SAND) extra = '위를 걸으면 느려짐 · X더 사마귀를 심는 곳';
      if (id === B.MAGMA) extra = '위에 서 있으면 화상을 입음';
      if (id === B.CRIMSON_FUNGUS || id === B.WARPED_FUNGUS) extra = '같은 색 나일리움 위에서 뼛가루를 주면 거대한 균으로 자람';
      if (id === B.GLOWSTONE) extra = '가장 밝은 빛을 냄';
      if (def.food && def.food.effect === 'poison') extra += ' · 독';
      if (def.food && def.food.effect === 'hunger') extra += ' · 80% 확률로 허기 효과';
      if (FUEL[id] && !extra) extra = `연료: 아이템 ${FUEL[id] / SMELT_TIME}개 제련`;
    }
    const ench = stack && stack.ench ? enchLines(stack).map(t => `<div class="tt-ench">${escapeHtml(t)}</div>`).join('') : '';
    tt.innerHTML = `<span class="${stack && stack.ench ? 'tt-aqua' : ''}">${escapeHtml(def.name)}</span>${ench}${extra ? `<div class="tt-sub">${escapeHtml(extra)}</div>` : ''}`;
    tt.classList.remove('hidden');
  }

  // (in Bed Wars there is no crafting: 'bag' is the own inventory there, 'shop' and 'upgrades' are the shopkeepers)
  // kind: null (own inventory) | 'table' | 'furnace' | 'chest' | 'enchant' | 'trade'
  // data: the furnace / chest, the enchanting table ({ pos, shelves }) or the villager ({ mob, data, nid, remote })
  openInventory(kind, data, pos) {
    const g = this.g, creative = g.mode === 'creative';
    this.cursor = null; this.ghost = null;
    this.setQuick(false);
    this.kind = ['table', 'furnace', 'chest', 'enchant', 'trade', 'shop', 'upgrades'].includes(kind) ? kind : g.bw ? 'bag' : (creative ? 'creative' : 'player');
    this.size = this.kind === 'table' ? 3 : this.kind === 'player' ? 2 : 0;
    this.grid = this.size ? new Array(this.size * this.size).fill(null) : null;
    this.furnace = this.kind === 'furnace' ? data : null;
    this.chest = this.kind === 'chest' ? data : null;
    this.chestPos = this.kind === 'chest' ? pos : null;
    this.ench = this.kind === 'enchant' ? { item: null, lapis: null, pos: data.pos, shelves: data.shelves } : null;
    this.trade = this.kind === 'trade' ? data : null;
    $('creative-panel').classList.toggle('hidden', this.kind !== 'creative');
    $('creative-search').value = '';
    $('book-search').value = '';
    this.buildContainer();
    this.show('screen-inventory');
    this.renderInvSlots();
    if (this.kind === 'creative') this.renderCreative();
    this.renderContainer();
    this.renderBook();
    this.renderCursor();
    this.fitInventory();
  }

  closeInventory() {
    const g = this.g, inv = g.inventory;
    const giveBack = s => {
      const left = inv.addStack(s);
      if (left > 0) g.throwItem(Object.assign({}, s, { count: left }));
    };
    if (this.grid) for (const s of this.grid) if (s) giveBack(s);
    if (this.ench) for (const s of [this.ench.item, this.ench.lapis]) if (s) giveBack(s);
    if (this.cursor) giveBack(this.cursor);
    // hand a furnace or chest back to the host; let the villager go back to its business
    if (this.furnace && g.net && g.net.isClient) g.net.closeContainer(this.furnace);
    if (this.chest) {
      if (g.net && g.net.isClient) g.net.closeContainer(this.chest);
      if (this.chestPos) Sound.chest(false, this.chestPos.x + 0.5, this.chestPos.y + 0.5, this.chestPos.z + 0.5);
    }
    if (this.trade) {
      if (this.trade.remote) { if (g.net) g.net.send({ t: 'vclose', id: this.trade.nid }); }
      else if (this.trade.mob) this.trade.mob.busyT = 0;
    }
    this.grid = null; this.cursor = null; this.furnace = null; this.chest = null; this.ench = null; this.trade = null; this.ghost = null; this.kind = null;
    this.renderCursor();
    $('tooltip').classList.add('hidden');
  }

  buildContainer() {
    const box = $('container-area');
    const book = `<div id="book-btn" class="book-btn" title="레시피 북"><img src="${this.bookIcon}"></div>`;
    if (this.kind === 'player' || this.kind === 'table') {
      let cells = '';
      for (let i = 0; i < this.size * this.size; i++) cells += `<div class="slot" data-slot="c${i}"></div>`;
      box.innerHTML = `<div class="inv-title">${this.kind === 'table' ? '작업대' : '제작'}</div>
        <div class="craft-row">${book}<div class="craft-grid g${this.size}">${cells}</div>
        <div class="craft-arrow"><div></div></div><div class="slot out" data-slot="o"></div></div>`;
    } else if (this.kind === 'furnace') {
      box.innerHTML = `<div class="inv-title">화로</div>
        <div class="craft-row furnace">${book}<div class="fur-col"><div class="slot" data-slot="fi"></div>
        <div class="flame"><div id="fur-flame"></div></div><div class="slot" data-slot="ff"></div></div>
        <div class="craft-arrow"><div id="fur-arrow"></div></div><div class="slot out" data-slot="fo"></div></div>`;
    } else if (this.kind === 'chest') {
      let cells = '';
      for (let i = 0; i < 27; i++) cells += `<div class="slot" data-slot="k${i}"></div>`;
      box.innerHTML = `<div class="inv-title">상자</div><div class="slot-grid">${cells}</div>`;
    } else if (this.kind === 'enchant') {
      box.innerHTML = `<div class="inv-title">마법 부여</div>
        <div class="ench-row"><div class="ench-slots"><div class="slot" data-slot="ei"></div><div class="slot lapis-slot" data-slot="el"></div></div>
        <div class="ench-opts">${[0, 1, 2].map(i => `<div class="ench-opt" data-eopt="${i}"></div>`).join('')}</div></div>
        <div class="ench-info" id="ench-info"></div>`;
    } else if (this.kind === 'trade') {
      box.innerHTML = `<div class="inv-title" id="trade-title"></div><div class="vxp"><div id="trade-xp"></div></div>
        <div class="trade-list" id="trade-list"></div>
        <div class="inv-help">클릭: 한 번 거래 · Shift+클릭: 가능한 만큼 거래 · 거래할수록 주민의 레벨이 올라 새 거래가 열립니다</div>`;
    } else if (this.kind === 'shop' || this.kind === 'upgrades') {
      box.innerHTML = this.bw.shopFrame(this.kind);
      this.bw.renderShop();
    } else box.innerHTML = '';
    box.parentElement.classList.toggle('shop', !!box.querySelector('#bw-shop'));
    box.classList.toggle('hidden', !box.innerHTML);
  }

  // ---- slot access by reference: i0..i35 inventory, a0..a3 armour, h0 the left hand, c0..c8 grid, o craft output, fi/ff/fo furnace,
  // k0..k26 chest, ei/el enchanting table (item, lapis) ----
  slotGet(ref) {
    const t = ref[0];
    if (t === 'i') return this.g.inventory.slots[+ref.slice(1)];
    if (t === 'a') return this.g.inventory.armor[+ref.slice(1)];
    if (t === 'h') return this.g.inventory.offhand;
    if (t === 'c') return this.grid ? this.grid[+ref.slice(1)] : null;
    if (t === 'k') return this.chest ? this.chest.slots[+ref.slice(1)] : null;
    if (ref === 'ei') return this.ench ? this.ench.item : null;
    if (ref === 'el') return this.ench ? this.ench.lapis : null;
    const f = this.furnace;
    if (!f) return null;
    return ref === 'fi' ? f.input : ref === 'ff' ? f.fuel : ref === 'fo' ? f.output : null;
  }
  slotSet(ref, s) {
    if (s && s.count <= 0) s = null;
    const t = ref[0];
    if (t === 'i') this.g.inventory.slots[+ref.slice(1)] = s;
    else if (t === 'a') this.g.inventory.armor[+ref.slice(1)] = s;
    else if (t === 'h') this.g.inventory.offhand = s;
    else if (t === 'c') this.grid[+ref.slice(1)] = s;
    else if (t === 'k') this.chest.slots[+ref.slice(1)] = s;
    else if (ref === 'ei') this.ench.item = s;
    else if (ref === 'el') this.ench.lapis = s;
    else if (ref === 'fi') this.furnace.input = s;
    else if (ref === 'ff') this.furnace.fuel = s;
    else if (ref === 'fo') this.furnace.output = s;
  }
  accepts(ref, s) {
    if (!s) return true;
    if (this.g.bw && (ref[0] === 'a' || (ref[0] === 'k' && this.g.bw.bound(s.id)))) return false;   // what a Bed Wars player can't give away
    if (ref[0] === 'a') { const a = ITEMS[s.id].armor; return !!a && a.slot === +ref.slice(1) && s.count === 1; }
    if (ref[0] === 'h') return isShield(s) && s.count === 1;
    if (ref === 'el') return s.id === I.LAPIS;
    if (ref === 'ei') return !s.ench && enchantability(s.id) > 0;
    return ref !== 'ff' || !!FUEL[s.id];
  }

  // an enchanted book and an item in the grid: the item with the book's enchantments (the original's anvil)
  specialCraft() {
    if (!this.grid) return null;
    const used = this.grid.filter(Boolean);
    if (used.length !== 2) return null;
    const book = used.find(s => s.id === I.ENCHANTED_BOOK && s.ench), other = used.find(s => s !== book);
    const out = book && other ? applyBook(other, book) : null;
    return out ? { out } : null;
  }

  craftResultStack() {
    if (!this.grid) return null;
    const sp = this.specialCraft();
    if (sp) return sp.out;
    const r = matchCraft(this.grid, this.size);
    return r ? { id: r.out[0], count: r.out[1] } : null;
  }

  renderInvSlots() {
    const inv = this.g.inventory;
    const build = (el, from, to) => {
      if (el.children.length !== to - from) {
        el.innerHTML = '';
        for (let i = from; i < to; i++) { const d = document.createElement('div'); d.className = 'slot'; d.dataset.slot = 'i' + i; el.appendChild(d); }
      }
      for (let i = from; i < to; i++) {
        const d = el.children[i - from], html = this.slotHTML(inv.slots[i]);
        if (d._html !== html) { d.innerHTML = html; d._html = html; }
      }
    };
    build($('inv-main'), 9, 36);
    build($('inv-hotbar'), 0, 9);
    // armour: worn pieces, or a faint outline of what goes there
    const ar = $('inv-armor');
    if (ar.children.length !== 4) {
      ar.innerHTML = '';
      for (let i = 0; i < 4; i++) { const d = document.createElement('div'); d.className = 'slot'; d.dataset.slot = 'a' + i; ar.appendChild(d); }
    }
    for (let i = 0; i < 4; i++) {
      const d = ar.children[i], s = inv.armor[i];
      const html = s ? this.slotHTML(s) : `<img class="slot-icon ghost armor-ghost" src="${this.armorGhost[i]}">`;
      if (d._html !== html) { d.innerHTML = html; d._html = html; }
    }
    const oh = $('inv-offhand').firstElementChild;
    const html = inv.offhand ? this.slotHTML(inv.offhand) : `<img class="slot-icon ghost armor-ghost" src="${this.shieldGhost}">`;
    if (oh._html !== html) { oh.innerHTML = html; oh._html = html; }
    $('armor-points').textContent = `방어 ${inv.armorPoints()}`;
  }

  // the enchanting table's three offers for the item in it
  renderEnchant() {
    const e = this.ench;
    if (!e) return;
    const g = this.g, p = g.player, cr = g.mode === 'creative';
    this.enchOffers = e.item ? tableOffers(e.item.id, e.shelves, p.enchSeed) : [null, null, null];
    const lap = e.lapis ? e.lapis.count : 0;
    $('container-area').querySelectorAll('[data-eopt]').forEach(el => {
      const i = +el.dataset.eopt, o = this.enchOffers[i];
      const ok = !!o && (cr || (p.xpLevel >= o.cost && lap >= o.lapis));
      let html = '';
      if (o) {
        const k = Object.keys(o.ench)[0];
        html = `<span class="eo-lapis">${'◆'.repeat(o.lapis)}</span><span class="eo-name">${escapeHtml(enchText(k, o.ench[k]))} . . . ?</span><span class="eo-cost">${o.cost}</span>`;
      }
      if (el._html !== html) { el.innerHTML = html; el._html = html; }
      el.classList.toggle('ok', ok);
      el.classList.toggle('empty', !o);
    });
    $('ench-info').textContent = `주변 책장 ${e.shelves}개 (최대 15) · 내 레벨 ${p.xpLevel}` + (e.item ? '' : ' · 마법을 부여할 도구·무기·갑옷·책을 왼쪽 칸에, 청금석을 오른쪽 칸에 넣으세요');
  }

  onEnchantClick(i) {
    const e = this.ench, g = this.g, p = g.player, o = this.enchOffers && this.enchOffers[i];
    if (!e || !o || !e.item) return;
    const cr = g.mode === 'creative';
    if (!cr && (p.xpLevel < o.cost || !e.lapis || e.lapis.count < o.lapis)) { Sound.click(); return; }
    e.item = e.item.id === I.BOOK ? { id: I.ENCHANTED_BOOK, count: 1, ench: Object.assign({}, o.ench) } : Object.assign({}, e.item, { ench: Object.assign({}, o.ench) });
    if (!cr) {
      p.spendLevels(o.lapis);
      e.lapis.count -= o.lapis;
      if (e.lapis.count <= 0) e.lapis = null;
    }
    p.enchSeed = (Math.random() * 2 ** 31) | 0;   // new offers next time, like the original
    Sound.enchant();
    g.worldFx('enchant', e.pos.x + 0.5, e.pos.y + 1, e.pos.z + 0.5);
    this.refreshAfterChange();
  }

  // a villager's offers
  renderTrade() {
    const t = this.trade;
    if (!t) return;
    const d = t.data, job = VILLAGER_JOBS[t.mob ? t.mob.color : t.job] || VILLAGER_JOBS[0];
    $('trade-title').textContent = `주민 · ${job.name} (${TRADE_LEVELS[d.lvl - 1]})`;
    $('trade-xp').style.width = (Trading.progress(d) * 100) + '%';
    this.tradeStacks = [];
    const counts = this.itemCounts(false);
    const cell = s => { this.tradeStacks.push(s); return `<div class="tslot" data-tstack="${this.tradeStacks.length - 1}">${this.slotHTML(s)}</div>`; };
    let h = '';
    d.offers.forEach((o, i) => {
      const out = o.uses >= o.max;
      const has = (counts[o.buy[0]] || 0) >= o.buy[1] && (!o.buy2 || (counts[o.buy2[0]] || 0) >= o.buy2[1]);
      h += `<div class="trade-row${out ? ' out' : has ? '' : ' cant'}" data-trade="${i}">${cell({ id: o.buy[0], count: o.buy[1] })}` +
        (o.buy2 ? cell({ id: o.buy2[0], count: o.buy2[1] }) : '<div class="tslot empty"></div>') +
        `<div class="tarrow">${out ? '✕' : '➜'}</div>${cell(o.sell)}<div class="tuses">${out ? '품절' : `${o.max - o.uses}회`}</div></div>`;
    });
    if (t.pending) h += '<div class="book-empty">거래 중...</div>';
    $('trade-list').innerHTML = h;
  }

  refreshTrade() { if (!this.trade) return; this.renderInvSlots(); this.renderTrade(); }

  renderContainer() {
    const box = $('container-area');
    const ghostCells = {};
    if (this.ghost) for (const l of this.ghost.layout) ghostCells[l.cell] = l.ids[0];
    box.querySelectorAll('[data-slot]').forEach(el => {
      const ref = el.dataset.slot;
      let s = ref === 'o' ? this.craftResultStack() : this.slotGet(ref);
      let html = this.slotHTML(s), ghost = null;
      if (!s && this.ghost) {
        if (ref[0] === 'c' && ghostCells[+ref.slice(1)] !== undefined) ghost = ghostCells[+ref.slice(1)];
        else if (ref === 'o' || ref === 'fo') ghost = this.ghost.out;
        else if (ref === 'fi' && this.ghost.input) ghost = this.ghost.input;
      }
      if (ghost !== null) html = `<img class="slot-icon ghost" src="${ICON_URL[ghost]}">`;
      if (el._html !== html) { el.innerHTML = html; el._html = html; }
      el.classList.toggle('ghost-slot', ghost !== null);
      if (ghost !== null) el.dataset.ghost = ghost; else delete el.dataset.ghost;
    });
    this.renderEnchant();
    this.renderTrade();
    this.tickContainer(true);
  }

  // called every frame while the window is open (furnace keeps working)
  tickContainer(force) {
    const f = this.furnace;
    if (!f) return;
    const fl = $('fur-flame'), ar = $('fur-arrow');
    if (fl) fl.style.height = (f.burn > 0 ? Math.max(8, f.burn / f.burnMax * 100) : 0) + '%';
    if (ar) ar.style.width = (f.cook / SMELT_TIME * 100) + '%';
    if (!force) {
      const sig = JSON.stringify([f.input, f.fuel, f.output]);
      if (sig !== this._furSig) { this._furSig = sig; this.renderContainer(); this.renderBook(); }
    }
  }

  renderCursor() {
    const cs = $('cursor-stack');
    if (!this.cursor) { cs.classList.add('hidden'); cs.innerHTML = ''; return; }
    cs.classList.remove('hidden');
    cs.innerHTML = this.slotHTML(this.cursor);
  }

  refreshAfterChange() {
    this.g.inventory.changed();
    this.renderInvSlots();
    this.renderContainer();
    this.renderCursor();
    this.renderBook();
  }

  // merge a stack into a list of slot refs (same items first, then empty ones); returns leftover count
  moveInto(stack, refs) {
    const ms = maxStack(stack.id);
    let n = stack.count;
    if (ms > 1) for (const r of refs) {
      const t = this.slotGet(r);
      if (n > 0 && t && t.id === stack.id && t.count < ms) { const k = Math.min(ms - t.count, n); t.count += k; n -= k; }
    }
    for (const r of refs) {
      if (n <= 0) break;
      if (!this.slotGet(r) && this.accepts(r, stack)) { const k = Math.min(ms, n); this.slotSet(r, Object.assign({}, stack, { count: k })); n -= k; }
    }
    return n;
  }

  invRefs(from, to) { const a = []; for (let i = from; i < to; i++) a.push('i' + i); return a; }

  quickMove(ref) {
    const s = this.slotGet(ref);
    if (!s) return;
    let targets;
    if (ref[0] !== 'i') targets = [...this.invRefs(9, 36), ...this.invRefs(0, 9)];
    else {
      const idx = +ref.slice(1);
      targets = idx < 9 ? this.invRefs(9, 36) : this.invRefs(0, 9);
      const a = ITEMS[s.id].armor;
      if (a && !this.g.inventory.armor[a.slot]) targets = ['a' + a.slot];   // shift-click puts armour on
      if (isShield(s) && !this.g.inventory.offhand) targets = ['h0'];              // and a shield on the left arm
      if (this.kind === 'furnace') {
        if (smeltResult(s.id) !== null) targets = ['fi'];
        else if (FUEL[s.id]) targets = ['ff'];
      }
      if (this.kind === 'chest') { const k = []; for (let i = 0; i < 27; i++) k.push('k' + i); targets = k; }
      if (this.kind === 'enchant') {
        if (s.id === I.LAPIS) targets = ['el'];
        else if (this.accepts('ei', s) && !this.ench.item) {
          this.ench.item = Object.assign({}, s, { count: 1 });
          if (--s.count <= 0) this.slotSet(ref, null);
          return;
        }
      }
    }
    const left = this.moveInto(s, targets);
    if (left <= 0) this.slotSet(ref, null); else s.count = left;
  }

  // F over a slot: the shield there goes to the left hand, or the one in the left hand goes there
  swapHovered() {
    const el = document.querySelector('#screen-inventory [data-slot]:hover'), ref = el && el.dataset.slot;
    if (!ref || this.cursor || !['i', 'k'].includes(ref[0])) return;
    const s = this.slotGet(ref), off = this.slotGet('h0');
    if (!(s ? isShield(s) : off)) return;
    this.slotSet('h0', s); this.slotSet(ref, off);
    Sound.equip();
    this.refreshAfterChange();
  }

  onSlotClick(ref, button, shift) {
    const g = this.g, inv = g.inventory;
    Sound.click();
    this.ghost = null;
    if (g.bw && ref[0] === 'a') { this.toast('갑옷은 상점에서만 바꿀 수 있습니다'); return; }
    if (ref === 'o') { this.takeCraft(shift); this.refreshAfterChange(); return; }
    if (ref === 'fo') {
      const s = this.slotGet('fo'), before = s ? s.count : 0;
      if (s) {
        if (shift) { const left = inv.add(s.id, s.count); this.slotSet('fo', left > 0 ? { id: s.id, count: left } : null); }
        else if (!this.cursor) { this.cursor = s; this.slotSet('fo', null); }
        else if (this.cursor.id === s.id) {
          const k = Math.min(maxStack(s.id) - this.cursor.count, s.count);
          this.cursor.count += k; s.count -= k; this.slotSet('fo', s);
        }
      }
      // taking smelted things out gives the experience they earned
      const after = this.slotGet('fo');
      if (before && (after ? after.count : 0) < before) g.collectFurnaceXP(this.furnace);
      this.refreshAfterChange();
      return;
    }
    const s = this.slotGet(ref), c = this.cursor;
    // the enchanting table takes a single item
    if (ref === 'ei' && c && c.count > 1 && this.accepts('ei', c)) {
      if (!s) { this.slotSet('ei', Object.assign({}, c, { count: 1 })); c.count--; if (c.count <= 0) this.cursor = null; }
      this.refreshAfterChange();
      return;
    }
    if (shift && button === 0 && s && !c) this.quickMove(ref);
    else if (button === 0) {
      if (!c) { this.cursor = s; this.slotSet(ref, null); }
      else if (!s) { if (this.accepts(ref, c)) { this.slotSet(ref, c); this.cursor = null; } }
      else if (s.id === c.id && maxStack(s.id) > 1) {
        const n = Math.min(maxStack(s.id) - s.count, c.count);
        s.count += n; c.count -= n;
        if (c.count <= 0) this.cursor = null;
      } else if (this.accepts(ref, c)) { this.slotSet(ref, c); this.cursor = s; }
    } else if (button === 2) {
      if (!c && s) {
        const half = Math.ceil(s.count / 2);
        this.cursor = Object.assign({}, s, { count: half });
        s.count -= half;
        this.slotSet(ref, s.count > 0 ? s : null);
      } else if (c && this.accepts(ref, c)) {
        if (!s) { this.slotSet(ref, Object.assign({}, c, { count: 1 })); c.count--; }
        else if (s.id === c.id && s.count < maxStack(s.id)) { s.count++; c.count--; }
        if (c.count <= 0) this.cursor = null;
      }
    }
    this.refreshAfterChange();
  }

  roomFor(id, n) {
    const ms = maxStack(id);
    let room = 0;
    for (const s of this.g.inventory.slots) room += !s ? ms : (s.id === id ? ms - s.count : 0);
    return room >= n;
  }

  consumeGrid() { for (let i = 0; i < this.grid.length; i++) { const s = this.grid[i]; if (s) { s.count--; if (s.count <= 0) this.grid[i] = null; } } }

  takeCraft(shift) {
    if (!this.grid) return;
    const sp = this.specialCraft();
    if (sp) {
      // an enchanted book put on an item: both go, the enchanted item comes out
      if (shift) { if (this.g.inventory.addStack(sp.out)) return; }
      else if (!this.cursor) this.cursor = sp.out;
      else return;
      this.grid.fill(null);
      Sound.enchant();
      return;
    }
    const r = matchCraft(this.grid, this.size);
    if (!r) return;
    const [id, n] = r.out, inv = this.g.inventory;
    if (shift) {
      let crafted = 0;
      while (crafted < 64 && matchCraft(this.grid, this.size) === r && this.roomFor(id, n)) {
        inv.add(id, n); this.consumeGrid(); crafted++;
      }
      if (crafted) Sound.craft();
      return;
    }
    const c = this.cursor;
    if (!c) this.cursor = inv.makeStack(id, n);
    else if (c.id === id && c.count + n <= maxStack(id)) c.count += n;
    else return;
    this.consumeGrid();
    Sound.craft();
  }

  // ---------- creative item list ----------
  onCreativeClick(id, button, shift) {
    Sound.click();
    const inv = this.g.inventory;
    if (this.cursor) { this.cursor = null; }
    else if (shift) {
      let slot = inv.slots.findIndex((s, i) => i < 9 && !s);
      if (slot < 0) slot = inv.selected;
      inv.slots[slot] = inv.makeStack(id, maxStack(id));
    } else {
      this.cursor = inv.makeStack(id, button === 2 ? 1 : maxStack(id));
    }
    this.refreshAfterChange();
  }

  renderCreative() {
    const box = $('inv-left-content');
    const q = $('creative-search').value.trim();
    const ids = Object.keys(ITEMS).map(Number).filter(id => !ITEMS[id].hidden && (!q || ITEMS[id].name.includes(q)));
    let h = '<div class="creative-grid">';
    for (const id of ids) h += `<div class="slot" data-cid="${id}"><img class="slot-icon" src="${ICON_URL[id]}"></div>`;
    h += '</div>';
    box.innerHTML = h;
  }

  // ---------- recipe book ----------
  itemCounts(includeGrid) {
    const c = {};
    const addS = s => { if (s) c[s.id] = (c[s.id] || 0) + s.count; };
    for (const s of this.g.inventory.slots) addS(s);
    if (includeGrid && this.grid) for (const s of this.grid) addS(s);
    return c;
  }

  bookRecipes() {
    if (this._bookCache && this._bookCache.kind === this.kind) return this._bookCache.list;
    let list = [];
    if (this.kind === 'furnace') list = SMELT.map(r => ({ smelt: r }));
    else if (this.size) list = CRAFT.filter(r => recipeFits(r, this.size)).map(r => ({ craft: r }));
    this._bookCache = { kind: this.kind, list };
    return list;
  }

  renderBook() {
    const book = $('recipe-book');
    const show = this.bookOpen && (this.kind === 'player' || this.kind === 'table' || this.kind === 'furnace');
    book.classList.toggle('hidden', !show);
    const btn = $('book-btn');
    if (btn) btn.classList.toggle('on', this.bookOpen);
    if (!show) return;
    const counts = this.itemCounts(true);
    if (this.furnace && this.furnace.input) counts[this.furnace.input.id] = (counts[this.furnace.input.id] || 0) + this.furnace.input.count;
    const q = $('book-search').value.trim();
    const list = this.bookRecipes().map((r, i) => {
      const out = r.smelt ? [r.smelt.out, 1] : r.craft.out;
      const ok = r.smelt ? (counts[r.smelt.in] || 0) > 0 : recipeTimes(r.craft, counts, this.size, 1).times > 0;
      return { i, out, ok };
    }).filter(e => (!q || ITEMS[e.out[0]].name.includes(q)) && (!this.bookCraftable || e.ok));
    list.sort((a, b) => (b.ok - a.ok) || (a.i - b.i));
    let h = '';
    for (const e of list) {
      h += `<div class="book-item ${e.ok ? 'ok' : 'no'}" data-book="${e.i}"><img class="slot-icon" src="${ICON_URL[e.out[0]]}">` +
        (e.out[1] > 1 ? `<span class="slot-count">${e.out[1]}</span>` : '') + '</div>';
    }
    if (!list.length) h = '<div class="book-empty">표시할 레시피가 없습니다</div>';
    const box = $('book-list');
    if (box._html !== h) { const sc = box.scrollTop; box.innerHTML = h; box._html = h; box.scrollTop = sc; }
  }

  // clicking a recipe moves the ingredients from the inventory into the grid (shift: as many as possible)
  onBookClick(idx, shift) {
    const g = this.g, inv = g.inventory;
    const r = this.bookRecipes()[idx];
    if (!r) return;
    Sound.click();
    if (this.cursor) { const left = inv.addStack(this.cursor); if (left) return; this.cursor = null; }
    if (r.smelt) {
      const f = this.furnace, id = r.smelt.in;
      if (f.input && f.input.id !== id) {
        const left = inv.addStack(f.input);
        if (left) { f.input.count = left; this.refreshAfterChange(); return; }
        f.input = null;
      }
      const have = inv.count(id), cur = f.input ? f.input.count : 0;
      const n = Math.min(have, shift ? maxStack(id) - cur : 1);
      if (n <= 0) { this.ghost = have ? null : { layout: [], out: r.smelt.out, input: id }; this.refreshAfterChange(); return; }
      this.ghost = null;
      inv.remove(id, n);
      f.input = { id, count: cur + n };
      this.refreshAfterChange();
      return;
    }
    // put whatever is in the grid back first
    for (let i = 0; i < this.grid.length; i++) {
      const s = this.grid[i];
      if (!s) continue;
      const left = inv.addStack(s);
      if (left > 0) { s.count = left; g.ui.toast('인벤토리가 가득 찼습니다'); this.refreshAfterChange(); return; }
      this.grid[i] = null;
    }
    const res = recipeTimes(r.craft, this.itemCounts(false), this.size, shift ? 64 : 1);
    if (res.times === 0) {
      this.ghost = { layout: recipeLayout(r.craft, this.size), out: r.craft.out[0] };
    } else {
      this.ghost = null;
      res.layout.forEach((l, k) => {
        const id = res.pick[k];
        inv.remove(id, res.times);
        this.grid[l.cell] = inv.makeStack(id, res.times);
      });
    }
    this.refreshAfterChange();
  }
}
