'use strict';
// ===== DOM UI: screens, HUD, hotbar, inventory & crafting =====

const $ = id => document.getElementById(id);
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class UI {
  constructor(game) {
    this.g = game;
    this.screens = ['screen-title', 'screen-new', 'screen-load', 'screen-controls', 'screen-loading', 'screen-pause', 'screen-settings', 'screen-inventory', 'screen-death', 'screen-join', 'screen-lan'];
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
      foodHunger: { full: hudIcon('food', 'full', 'Hunger'), half: hudIcon('food', 'half', 'Hunger'), empty: hudIcon('food', 'empty', 'Hunger') },
      armor: { full: hudIcon('armor', 'full'), half: hudIcon('armor', 'half'), empty: hudIcon('armor', 'empty') },
    };
    // outlines shown in empty armour slots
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
  }

  // ---------- screens ----------
  show(name) {
    for (const s of this.screens) $(s).classList.toggle('hidden', s !== name);
    if (name !== 'screen-inventory') { $('tooltip').classList.add('hidden'); }
  }
  isSettingsOpen() { return !$('screen-settings').classList.contains('hidden'); }
  showHUD() { this.hudVisible = true; $('hud').classList.remove('hidden'); this.updateModeUI(); }
  // mode badge; spectators see no hotbar, bars or crosshair
  updateModeUI() {
    const m = this.g.mode;
    $('mode-badge').textContent = (MODE_NAMES[m] || '') + '  (G: 모드 변경)';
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
      if (e.key === 'Enter') { e.preventDefault(); const v = input.value; input.value = ''; this.g.closeChat(v); }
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
        <div class="room-code">${escapeHtml(net.code)}</div>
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
      this.chatLine(g.net.kind === 'room' ? `멀티플레이를 열었습니다. 방 코드: ${g.net.code}` : 'LAN에 공개했습니다. 친구가 접속하면 여기에 표시됩니다.', 'sys');
      this.openLanScreen();
    } catch (e) {
      $('lan-msg').textContent = e.message;
    } finally { btn.disabled = false; }
  }

  updatePauseMenu() {
    const net = this.g.net, client = !!(net && net.isClient);
    $('btn-lan').classList.toggle('hidden', client);
    $('btn-lan').textContent = net && net.isHost ? '멀티플레이 정보' : '멀티플레이 열기';
    document.querySelector('#screen-pause [data-action="save"]').classList.toggle('hidden', client);
    document.querySelector('#screen-pause [data-action="quit"]').textContent = client ? '나가기 (타이틀로)' : '저장하고 타이틀로';
    const names = net ? (net.isHost ? [net.name, ...[...net.remotes.values()].map(r => r.name)] : net.playerNames()) : [];
    const where = net ? (net.kind === 'room' ? (net.isHost ? `방 코드 ${net.code}` : '멀티플레이') : (net.isHost ? 'LAN 공개 중' : 'LAN 게임')) : '';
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
  showChatInput(on, prefix) {
    const input = $('chat-input');
    input.classList.toggle('hidden', !on);
    $('chat').classList.toggle('open', on);
    this.tab = null;
    if (on) {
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
      for (const o of ctx.choices) {
        const hint = COMMAND_HINTS[o] || (MOB_DEFS[o] ? MOB_DEFS[o].name : '');
        h += row(escapeHtml(o), hint, sel === o);
      }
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
    // attack cooldown indicator under the crosshair
    const prog = g.attackProgress(), ai = $('attack-ind');
    const showAtk = prog < 1 && g.state === 'playing';
    if (showAtk !== this._atkShown) { ai.style.display = showAtk ? 'block' : 'none'; this._atkShown = showAtk; }
    if (showAtk) ai.firstChild.style.width = Math.round(prog * 100) + '%';

    const creative = g.mode !== 'survival';
    const showAir = !creative && (p.headInWater || p.air < 15);
    const poisoned = p.effects.poison > 0, hungry = p.effects.hunger > 0;
    const hp = Math.ceil(p.health), armor = g.inventory.armorPoints();
    const key = creative ? 'c' : `${hp}|${p.hunger}|${showAir ? Math.ceil(p.air / 1.5) : -1}|${poisoned}|${hungry}|${armor}`;
    if (key !== this.lastStatus) {
      this.lastStatus = key;
      $('status-row').style.visibility = creative ? 'hidden' : 'visible';
      if (!creative) {
        const row = (val, set) => {
          let h = '';
          for (let i = 0; i < 10; i++) {
            const st = val >= (i + 1) * 2 ? 'full' : val === i * 2 + 1 ? 'half' : 'empty';
            h += `<img class="pix${val <= 4 && (set === this.icons.heart || set === this.icons.heartPoison) ? ' shake' : ''}" src="${set[st]}">`;
          }
          return h;
        };
        $('hearts').innerHTML = row(hp, poisoned ? this.icons.heartPoison : this.icons.heart);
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
        $('debug').textContent =
          `Cube Frontier  ${g.fps} fps\n` +
          `XYZ: ${pos.x.toFixed(2)} / ${pos.y.toFixed(2)} / ${pos.z.toFixed(2)}\n` +
          `블록: ${bx} ${by} ${bz}  청크: ${bx >> 4} ${bz >> 4}\n` +
          `방향: ${facing}\n` +
          `바이옴: ${w.biomeName(bx, bz)}\n` +
          `빛: 하늘 ${l >> 4}, 블록 ${l & 15}\n` +
          `시간: ${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}  날씨: ${g.weather.thunderTarget ? '뇌우' : g.weather.rainTarget ? '비' : '맑음'}  모드: ${MODE_NAMES[g.mode]}\n` +
          `청크: ${w.chunks.size} 로드, ${meshed} 메쉬\n` +
          `엔티티: ${g.entities.length}  몹: 동물 ${g.mobs.count(false)}, 몬스터 ${g.mobs.count(true)}  난이도: ${DIFF_NAMES[g.mobs.difficulty]}\n` +
          `시드: ${g.worldData.seed}${g.net ? (g.net.isHost ? `  멀티 방장 (친구 ${g.net.remotes.size}명)` : '  멀티 참가') : ''}\n` +
          (t ? `대상: ${BLOCKS[t.id].name} (${t.x}, ${t.y}, ${t.z})` : '대상: 없음');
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
    scr.addEventListener('mousemove', e => {
      const cs = $('cursor-stack');
      cs.style.left = e.clientX + 'px'; cs.style.top = e.clientY + 'px';
      const tt = $('tooltip');
      tt.style.left = (e.clientX + 16) + 'px'; tt.style.top = (e.clientY - 10) + 'px';
    });
    scr.addEventListener('mousedown', e => {
      if (e.target.tagName === 'INPUT') return;
      const slot = e.target.closest('[data-slot]');
      const cr = e.target.closest('[data-cid]');
      const bk = e.target.closest('[data-book]');
      if (slot) { e.preventDefault(); this.onSlotClick(slot.dataset.slot, e.button, e.shiftKey); }
      else if (cr) { e.preventDefault(); this.onCreativeClick(+cr.dataset.cid, e.button, e.shiftKey); }
      else if (bk) { e.preventDefault(); this.onBookClick(+bk.dataset.book, e.shiftKey); }
      else if (e.target.closest('#book-btn')) { e.preventDefault(); Sound.click(); this.bookOpen = !this.bookOpen; this.renderBook(); }
      else if (e.target.id === 'inv-trash') { e.preventDefault(); if (this.cursor) { this.cursor = null; Sound.click(); this.renderCursor(); } }
      else if (e.target === scr && this.cursor) {
        // click outside the window: throw the held stack
        this.g.throwItem(this.cursor); this.cursor = null; this.renderCursor();
      }
    });
    scr.addEventListener('contextmenu', e => e.preventDefault());
    scr.addEventListener('mouseover', e => this.showTooltip(e));
    $('creative-search').addEventListener('input', () => this.renderCreative());
    $('book-search').addEventListener('input', () => this.renderBook());
    $('book-craftable').addEventListener('change', e => { this.bookCraftable = e.target.checked; this.renderBook(); });
  }

  showTooltip(e) {
    const el = e.target.closest('[data-slot],[data-cid],[data-book]');
    const tt = $('tooltip');
    if (!el) { tt.classList.add('hidden'); return; }
    let id = null, extra = '';
    if (el.dataset.slot !== undefined) {
      const ref = el.dataset.slot;
      const s = ref === 'o' ? this.craftResultStack() : this.slotGet(ref);
      if (s) { id = s.id; if (s.dur !== undefined && toolDur(s.id)) extra = `내구도 ${s.dur} / ${toolDur(s.id)}`; }
      else if (this.ghost && el.dataset.ghost) { id = +el.dataset.ghost; extra = '재료가 부족합니다'; }
      else if (ref[0] === 'a') {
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
      else if (def.tool && def.tool.type === 'shears') extra = '양에게 우클릭: 양털 깎기';
      else if (def.tool && def.tool.type === 'igniter') extra = 'TNT에 우클릭: 점화';
      else if (def.tool && def.tool.attack && !extra) extra = `채굴 속도 x${def.tool.speed} · 공격력 ${def.tool.attack}`;
      if (id === I.BONE_MEAL) extra = '잔디 블록에 우클릭: 풀과 꽃이 자람 · 작물에 우클릭: 빨리 자람';
      if (id === B.TNT) extra = '부싯돌과 부시로 점화 · 4초 후 폭발';
      if (def.armor) extra = `방어 +${def.armor.def}${def.armor.tough ? `, 방어 강도 +${def.armor.tough}` : ''} · ${ARMOR_SLOT_NAMES[def.armor.slot]} · 들고 우클릭: 착용`;
      if (def.egg) extra = `블록에 우클릭: ${MOB_DEFS[def.egg].name} 소환`;
      if (def.tool && def.tool.type === 'hoe') extra = '잔디·흙에 우클릭: 경작지 만들기';
      if (def.plant) extra = (def.food ? `허기 +${def.food.hunger} · ` : '') + '경작지에 우클릭: 심기';
      if (id === I.OAK_DOOR) extra = '설치 후 우클릭으로 열고 닫기';
      if (id === B.OAK_STAIRS || id === B.COBBLE_STAIRS) extra = '바라보는 방향으로 올라가게 놓입니다';
      if (def.food && def.food.effect === 'poison') extra += ' · 독';
      if (def.food && def.food.effect === 'hunger') extra += ' · 80% 확률로 허기 효과';
      if (FUEL[id] && !extra) extra = `연료: 아이템 ${FUEL[id] / SMELT_TIME}개 제련`;
    }
    tt.innerHTML = `${escapeHtml(def.name)}${extra ? `<div class="tt-sub">${escapeHtml(extra)}</div>` : ''}`;
    tt.classList.remove('hidden');
  }

  // kind: null (own inventory) | 'table' | 'furnace'
  openInventory(kind, furnace) {
    const g = this.g, creative = g.mode === 'creative';
    this.cursor = null; this.ghost = null;
    this.kind = kind === 'table' ? 'table' : kind === 'furnace' ? 'furnace' : (creative ? 'creative' : 'player');
    this.size = this.kind === 'table' ? 3 : this.kind === 'player' ? 2 : 0;
    this.grid = this.size ? new Array(this.size * this.size).fill(null) : null;
    this.furnace = this.kind === 'furnace' ? furnace : null;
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
  }

  closeInventory() {
    const g = this.g, inv = g.inventory;
    const giveBack = s => {
      const left = inv.add(s.id, s.count, s.dur);
      if (left > 0) g.throwItem(Object.assign({}, s, { count: left }));
    };
    if (this.grid) for (const s of this.grid) if (s) giveBack(s);
    if (this.cursor) giveBack(this.cursor);
    if (this.furnace && g.net && g.net.isClient) g.net.closeFurnace(this.furnace);   // hand the furnace back to the host
    this.grid = null; this.cursor = null; this.furnace = null; this.ghost = null; this.kind = null;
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
    } else box.innerHTML = '';
    box.classList.toggle('hidden', !box.innerHTML);
  }

  // ---- slot access by reference: i0..i35 inventory, a0..a3 armour, c0..c8 grid, o craft output, fi/ff/fo furnace ----
  slotGet(ref) {
    const t = ref[0];
    if (t === 'i') return this.g.inventory.slots[+ref.slice(1)];
    if (t === 'a') return this.g.inventory.armor[+ref.slice(1)];
    if (t === 'c') return this.grid ? this.grid[+ref.slice(1)] : null;
    const f = this.furnace;
    if (!f) return null;
    return ref === 'fi' ? f.input : ref === 'ff' ? f.fuel : ref === 'fo' ? f.output : null;
  }
  slotSet(ref, s) {
    if (s && s.count <= 0) s = null;
    const t = ref[0];
    if (t === 'i') this.g.inventory.slots[+ref.slice(1)] = s;
    else if (t === 'a') this.g.inventory.armor[+ref.slice(1)] = s;
    else if (t === 'c') this.grid[+ref.slice(1)] = s;
    else if (ref === 'fi') this.furnace.input = s;
    else if (ref === 'ff') this.furnace.fuel = s;
    else if (ref === 'fo') this.furnace.output = s;
  }
  accepts(ref, s) {
    if (!s) return true;
    if (ref[0] === 'a') { const a = ITEMS[s.id].armor; return !!a && a.slot === +ref.slice(1) && s.count === 1; }
    return ref !== 'ff' || !!FUEL[s.id];
  }

  craftResultStack() {
    if (!this.grid) return null;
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
    $('armor-points').textContent = `방어 ${inv.armorPoints()}`;
  }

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
      if (this.kind === 'furnace') {
        if (smeltResult(s.id) !== null) targets = ['fi'];
        else if (FUEL[s.id]) targets = ['ff'];
      }
    }
    const left = this.moveInto(s, targets);
    if (left <= 0) this.slotSet(ref, null); else s.count = left;
  }

  onSlotClick(ref, button, shift) {
    const g = this.g, inv = g.inventory;
    Sound.click();
    this.ghost = null;
    if (ref === 'o') { this.takeCraft(shift); this.refreshAfterChange(); return; }
    if (ref === 'fo') {
      const s = this.slotGet('fo');
      if (s) {
        if (shift) { const left = inv.add(s.id, s.count); this.slotSet('fo', left > 0 ? { id: s.id, count: left } : null); }
        else if (!this.cursor) { this.cursor = s; this.slotSet('fo', null); }
        else if (this.cursor.id === s.id) {
          const k = Math.min(maxStack(s.id) - this.cursor.count, s.count);
          this.cursor.count += k; s.count -= k; this.slotSet('fo', s);
        }
      }
      this.refreshAfterChange();
      return;
    }
    const s = this.slotGet(ref), c = this.cursor;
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
    if (this.cursor) { const left = inv.add(this.cursor.id, this.cursor.count, this.cursor.dur); if (left) return; this.cursor = null; }
    if (r.smelt) {
      const f = this.furnace, id = r.smelt.in;
      if (f.input && f.input.id !== id) {
        const left = inv.add(f.input.id, f.input.count, f.input.dur);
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
      const left = inv.add(s.id, s.count, s.dur);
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
