'use strict';
// ===== Game: renderer, loop, chunk streaming, block interaction, saving =====

const REACH = 5;
const MODE_ORDER = ['survival', 'creative', 'spectator'];
const MODE_NAMES = { survival: '서바이벌', creative: '크리에이티브', spectator: '관전' };

// chat commands: shown while typing after "/", completed with Tab. opts[i](game) lists choices for argument i.
const COMMANDS = [
  { name: 'gamemode', alias: ['gm'], args: ['<모드>'], desc: '게임 모드 바꾸기 (G키와 같음)', opts: [() => ['survival', 'creative', 'spectator']] },
  { name: 'time', args: ['set', '<시간>'], desc: '시간 바꾸기 (방장만)', opts: [() => ['set'], () => ['day', 'noon', 'sunset', 'night', 'midnight', '0', '6000', '12000', '18000']] },
  { name: 'weather', args: ['<날씨>'], desc: '날씨 바꾸기 (방장만)', opts: [() => ['clear', 'rain', 'thunder']] },
  { name: 'locate', args: ['village'], desc: '가장 가까운 마을 좌표 찾기', opts: [() => ['village']] },
  {
    name: 'tp', args: ['<x>', '<y>', '<z>'], desc: '순간이동 (~ = 지금 위치, ~5 = 지금 위치 + 5)',
    opts: [0, 1, 2].map(k => g => ['~', String(Math.floor(g.player.pos.getComponent(k)))]),
  },
  { name: 'summon', args: ['<몹>'], desc: '바라보는 앞에 몹 소환', opts: [() => MOB_TYPES] },
  { name: 'help', alias: ['?'], args: [], desc: '명령어 목록 보기', opts: [] },
];
// Korean labels shown next to the choices
const COMMAND_HINTS = {
  survival: '서바이벌', creative: '크리에이티브', spectator: '관전', set: '정하기', day: '아침', noon: '정오', sunset: '해 질 녘', night: '밤',
  midnight: '자정', 0: '아침', 6000: '정오', 12000: '해 질 녘', 18000: '자정', clear: '맑음', rain: '비', thunder: '뇌우', village: '마을', '~': '지금 위치',
};
function findCommand(name) {
  name = (name || '').toLowerCase();
  return COMMANDS.find(c => c.name === name || (c.alias || []).includes(name)) || null;
}
function commandUsage(c) { return '/' + c.name + (c.args.length ? ' ' + c.args.join(' ') : ''); }

function raycastVoxel(world, ox, oy, oz, dx, dy, dz, maxDist) {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0, sy = dy > 0 ? 1 : dy < 0 ? -1 : 0, sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tdx = sx ? Math.abs(1 / dx) : Infinity, tdy = sy ? Math.abs(1 / dy) : Infinity, tdz = sz ? Math.abs(1 / dz) : Infinity;
  let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity;
  let tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity;
  let tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;
  for (let i = 0; i < 200 && t <= maxDist; i++) {
    const b = world.getBlock(x, y, z);
    if (b > 0 && B_TARGET[b]) {
      const box = B_BOX[b];
      if (box) {
        if (rayBox(ox - x, oy - y, oz - z, dx, dy, dz, box, maxDist)) return { x, y, z, nx, ny, nz, id: b, dist: t };
      } else return { x, y, z, nx, ny, nz, id: b, dist: t };
    }
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
    else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
  }
  return null;
}

function rayBox(ox, oy, oz, dx, dy, dz, b, maxDist) {
  let tmin = 0, tmax = maxDist;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < b[a] || o[a] > b[a + 3]) return false; continue; }
    let t1 = (b[a] - o[a]) / d[a], t2 = (b[a + 3] - o[a]) / d[a];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }
  return true;
}

class Game {
  constructor() {
    this.settings = SaveManager.loadSettings();
    const params = new URLSearchParams(location.search);
    this.noLock = params.has('nolock');
    // fog by straight-line distance from the eye (like the terrain shader), not by depth, so mobs,
    // items and players fade out exactly where the land around them does
    THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace('- mvPosition.z', 'length( mvPosition.xyz )');

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('test') });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.setSize(window.innerWidth, window.innerHeight);
    r.autoClear = false;
    document.getElementById('game-root').appendChild(r.domElement);
    this.canvas = r.domElement;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xb4d2ff, 100, 300);
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.05, 1000);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    const tex = this.atlasTex = new THREE.CanvasTexture(Tex.canvas);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
    this.mats = makeVoxelMaterials(tex);
    this.chunkGroup = new THREE.Group();
    this.scene.add(this.chunkGroup);
    this.sky = new Sky(this.scene);
    this.particles = new Particles(this.scene);
    this.bigParticles = new Particles(this.scene, 0.7);
    this.flashes = [];
    this.shake = 0;
    this.hand = new Hand(this);
    this.weather = new Weather(this);
    this.cropT = 0;

    // selection outline + crack overlay
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
    this.selection = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55 }));
    this.selection.visible = false;
    this.scene.add(this.selection);
    this.crackTex = new THREE.CanvasTexture(Tex.crackCanvas);
    this.crackTex.magFilter = THREE.NearestFilter; this.crackTex.minFilter = THREE.NearestFilter;
    this.crackTex.repeat.set(1, 0.1);
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.006, 1.006, 1.006),
      new THREE.MeshBasicMaterial({ map: this.crackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.crack.visible = false;
    this.scene.add(this.crack);

    this.state = 'title';
    this.keys = {};
    this.mouse = { left: false, right: false };
    this.world = null;
    this.entities = [];
    this.fx = [];
    this.fps = 0; this.frameCount = 0; this.fpsTime = 0;
    this.time = 0.05;
    this.animTimer = 0;
    this.autosaveTimer = 0;
    this.lastSpace = 0;
    this.currentFov = this.settings.fov;
    this.locked = false;
    this.net = null;   // NetHost while this world is open to LAN, NetClient while playing in a friend's world

    this.ui = new UI(this);
    this.applySettings();
    this.bindEvents();
    this.last = performance.now();
    requestAnimationFrame(t => this.frame(t));
  }

  // ---------- settings ----------
  applySettings() {
    const s = this.settings;
    Sound.sfxVol = s.sfx; Sound.musicVol = s.music; Sound.musicOn = s.musicOn;
    Sound.applyVolumes();
    this.sky.showClouds = s.clouds;
    if (this.world) this.genListDirty = true;
    if (Sound.ctx && this.state !== 'title') { if (s.musicOn) Sound.startMusic(); else Sound.stopMusic(); }
  }

  // a LAN friend plays at the host's difficulty
  get difficulty() {
    if (this.net && this.net.isClient) return this.net.difficulty;
    return this.settings.difficulty === undefined ? 2 : this.settings.difficulty;
  }

  // this player plus, on a LAN host, the friends in the world
  allPlayers() {
    const out = [this.player];
    if (this.net && this.net.isHost) for (const rp of this.net.remotes.values()) if (rp.ready) out.push(rp);
    return out;
  }

  nearestPlayer(pos, attackableOnly) {
    let best = null, bd = Infinity;
    for (const p of this.allPlayers()) {
      if (attackableOnly && !p.targetable) continue;
      const d = p.pos.distanceToSquared(pos);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---------- world lifecycle ----------
  newWorld(name, seedText, mode) {
    let seed;
    if (!seedText) seed = (Math.random() * 2 ** 31) | 0;
    else if (/^-?\d+$/.test(seedText)) seed = parseInt(seedText, 10) | 0;
    else seed = hashString(seedText) | 0;
    const data = {
      version: 1, id: SaveManager.newId(), name: name || '새로운 월드', seed, seedText: seedText || String(seed),
      mode, created: Date.now(), time: 0.03,
    };
    this.startWorld(data);
  }

  loadWorld(id) {
    const data = SaveManager.load(id);
    if (!data) { this.ui.toast('월드를 불러올 수 없습니다'); return; }
    this.startWorld(data);
  }

  startWorld(data) {
    Sound.init();
    this.disposeWorld();
    this.worldData = data;
    this.mode = data.mode;
    this.world = new World(data.seed, World.deserializeMods(data.mods));
    this.mobs = new MobManager(this);
    this.mobs.deserialize(data.mobs);
    this.attackTimer = 10; this.bowCharge = 0; this.targetMob = null; this.targetPlayer = null;
    this.furnaces = new Map(Object.entries(data.furnaces || {}));
    this.player = new Player(this);
    this.inventory = new Inventory();
    this.inventory.onChange = () => this.ui.updateHotbar();
    this.time = data.time ?? 0.03;
    this.weather.reset(data.weather);
    this.needSpawn = !data.player;
    if (data.player) {
      this.player.fromJSON(data.player);
      this.loadCenter = { x: Math.floor(this.player.pos.x), z: Math.floor(this.player.pos.z) };
    } else {
      this.loadCenter = data.spawnAt || this.world.findSpawn();
      this.player.pos.set(this.loadCenter.x + 0.5, 100, this.loadCenter.z + 0.5);
    }
    if (data.inventory) this.inventory.fromJSON(data.inventory);
    else if (this.mode === 'creative') {
      [B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.GLASS, B.BRICKS, B.TORCH]
        .forEach((id, i) => { this.inventory.slots[i] = { id, count: 64 }; });
    }
    this.lastPcx = null;
    this.genListDirty = true;
    this.state = 'loading';
    this.loadStart = performance.now();
    this.ui.show('screen-loading');
    this.ui.setLoading(0, data.remote ? `${data.name}에 접속하는 중...` : data.player ? '월드 불러오는 중...' : '지형 생성 중...');
    this.ui.updateHotbar();
  }

  disposeWorld() {
    if (!this.world) return;
    for (const c of this.world.chunks.values()) this.disposeChunkMesh(c);
    this.world.chunks.clear();
    for (const e of this.entities) e.dispose();
    this.entities = [];
    if (this.mobs) { this.mobs.dispose(); this.mobs = null; }
    if (this.net) this.net.disposeProxies();
    this.ui.clearChat();
    this.particles.clear();
    this.bigParticles.clear();
    this.weather.clear();
    for (const f of this.flashes) { this.scene.remove(f.mesh); f.mesh.material.dispose(); }
    this.flashes = [];
    this.furnaces = new Map();
    this.world = null;
  }

  disposeChunkMesh(c) {
    if (c.meshOpaque) { this.chunkGroup.remove(c.meshOpaque); c.meshOpaque.geometry.dispose(); c.meshOpaque = null; }
    if (c.meshTrans) { this.chunkGroup.remove(c.meshTrans); c.meshTrans.geometry.dispose(); c.meshTrans = null; }
  }

  buildSaveData() {
    const d = this.worldData;
    return {
      version: 1, id: d.id, name: d.name, seed: d.seed, seedText: d.seedText, mode: this.mode, created: d.created,
      time: this.time, player: this.player.toJSON(), inventory: this.inventory.toJSON(), mods: this.world.serializeMods(),
      mobs: this.mobs.serialize(), furnaces: Object.fromEntries(this.furnaces), lanPlayers: d.lanPlayers || {},
      weather: this.weather.toJSON(),
    };
  }

  saveWorld(showMsg) {
    if (!this.world || this.state === 'loading') return false;
    // in a friend's world the host keeps the save; send it our player and inventory
    if (this.net && this.net.isClient) { this.net.sendSave(); return true; }
    const res = SaveManager.save(this.buildSaveData());
    if (showMsg) this.ui.pauseInfo(res.ok ? `저장 완료 (${(res.bytes / 1024).toFixed(1)} KB)` : `저장 실패: ${res.error}`);
    return res.ok;
  }

  quitToTitle() {
    if (this.world && this.state !== 'loading') this.saveWorld(false);
    if (this.net) { this.net.close(); this.net = null; }
    this.disposeWorld();
    Sound.stopMusic();
    this.state = 'title';
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.hideHUD();
    this.ui.show('screen-title');
  }

  // ---------- LAN ----------
  async openLan(mode, name) {
    if (this.net || !this.world) return this.net;
    const net = new NetHost(this, mode, name);
    await net.start();
    this.net = net;
    this.startBackgroundTicks();
    this.genListDirty = true;
    return net;
  }

  closeLan() {
    if (!this.net || !this.net.isHost) return;
    this.net.close();
    this.net = null;
    this.ui.chatLine('멀티플레이를 닫았습니다', 'sys');
  }

  // code: a room code (WebRTC); empty: the LAN server this page was opened from
  async joinLan(name, code) {
    if (this.net) return;
    const net = new NetClient(this, name);
    this.net = net;   // set first: the world built on welcome must know it's a copy
    try { await net.join(code); }
    catch (e) { if (this.net === net) this.net = null; net.close(); throw e; }
  }

  // welcome from the host: build the shared world locally
  startRemoteWorld(w) {
    const saved = w.saved || {};
    this.startWorld({
      remote: true, name: w.world, seed: w.seed, seedText: w.seedText, mode: w.mode, time: w.time, mods: w.mods,
      player: saved.player, inventory: saved.inventory, spawnAt: w.spawn,
    });
  }

  // connection to the LAN server or the host was lost
  onNetLost(msg) {
    const net = this.net;
    if (!net) return;
    this.net = null;
    if (net.isHost) {
      net.close();
      this.ui.chatLine(msg, 'sys');
      this.ui.toast('멀티플레이 연결이 끊어졌습니다');
      return;
    }
    net.close();
    this.disposeWorld();
    Sound.stopMusic();
    this.state = 'title';
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.hideHUD();
    this.ui.openJoin(msg);
  }

  // ---------- chat ----------
  // prefix: text already in the box ("/" opens it ready for a command)
  openChat(prefix) {
    if (this.state !== 'playing') return;
    this.state = 'chat';
    this.keys = {};
    this.mouse.left = this.mouse.right = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.clickToPlay(false);
    this.ui.showChatInput(true, prefix);
  }

  closeChat(text) {
    if (this.state !== 'chat') return;
    this.ui.showChatInput(false);
    this.state = 'playing';
    text = (text || '').trim();
    if (text.startsWith('/')) this.runCommand(text);
    else if (text) {
      if (this.net) this.net.chat(text);
      else this.ui.chatLine(`<${this.settings.playerName || '나'}> ${text}`);
    }
    this.requestLock();
  }

  // ---------- game modes ----------
  // G: survival -> creative -> spectator -> survival, right where the player is
  setMode(mode, quiet) {
    if (!MODE_NAMES[mode] || mode === this.mode) return;
    const p = this.player, was = this.mode;
    this.mode = mode;
    if (mode === 'spectator') { p.flying = true; p.vel.y = 0; this.mouse.left = this.mouse.right = false; this.bowCharge = 0; this.hand.pull = 0; }
    else {
      if (was === 'spectator') p.unstick();          // don't end up inside a wall
      if (mode === 'survival') { p.flying = false; p.fallPeak = null; }
    }
    p.invuln = 0.5;
    this.breakProgress = 0; this.eatTimer = 0;
    this.ui.updateModeUI();
    if (!quiet) this.ui.toast(`게임 모드: ${MODE_NAMES[mode]}`);
  }

  cycleMode() { this.setMode(MODE_ORDER[(MODE_ORDER.indexOf(this.mode) + 1) % MODE_ORDER.length]); }

  // ---------- chat commands ----------
  runCommand(text) {
    const ui = this.ui, a = text.slice(1).trim().split(/\s+/), cmd = (a[0] || '').toLowerCase();
    const say = t => ui.chatLine(t, 'sys');
    const authority = !this.net || this.net.isHost;
    const hostOnly = () => { if (!authority) say('방장만 쓸 수 있는 명령어입니다.'); return authority; };
    const p = this.player;
    switch (cmd) {
      case 'gamemode': case 'gm': {
        const m = { survival: 'survival', s: 'survival', 0: 'survival', creative: 'creative', c: 'creative', 1: 'creative', spectator: 'spectator', sp: 'spectator', 3: 'spectator' }[(a[1] || '').toLowerCase()];
        if (!m) { say('사용법: /gamemode survival | creative | spectator'); return; }
        this.setMode(m);
        return;
      }
      case 'time': {
        if (!hostOnly()) return;
        const v = (a[1] === 'set' ? a[2] : a[1]) || '';
        const t = { day: 0.02, morning: 0.02, noon: 0.25, sunset: 0.48, night: 0.55, midnight: 0.75 }[v.toLowerCase()];
        const n = t !== undefined ? t : /^\d+$/.test(v) ? (parseInt(v, 10) % 24000) / 24000 : null;
        if (n === null) { say('사용법: /time set day | noon | night | midnight | 0~24000'); return; }
        this.time = n;
        say(`시간을 바꿨습니다 (하루 ${DAY_LENGTH / 60}분)`);
        return;
      }
      case 'weather': {
        if (!hostOnly()) return;
        const k = (a[1] || '').toLowerCase();
        if (!['clear', 'rain', 'thunder'].includes(k)) { say('사용법: /weather clear | rain | thunder'); return; }
        this.weather.set(k);
        say({ clear: '날씨: 맑음', rain: '날씨: 비', thunder: '날씨: 뇌우' }[k]);
        return;
      }
      case 'locate': {
        const v = this.world.villages.locate(Math.floor(p.pos.x), Math.floor(p.pos.z));
        say(v ? `가장 가까운 마을: X ${v.x}, Z ${v.z} (약 ${v.dist}블록)  /tp ${v.x} ${v.y + 1} ${v.z - 6}` : '가까운 곳에 마을이 없습니다.');
        return;
      }
      case 'tp': {
        // "~" is where the player is now, "~5" five blocks further
        const base = [Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z)];
        const n = a.slice(1, 4).map((s, k) => (s.startsWith('~') ? base[k] + (s.length > 1 ? Number(s.slice(1)) : 0) : Number(s)));
        if (n.length < 3 || n.some(x => !Number.isFinite(x))) { say('사용법: /tp x y z  (~ = 지금 위치)'); return; }
        p.pos.set(n[0] + 0.5, clamp(n[1], 1, CH + 20), n[2] + 0.5);
        p.vel.set(0, 0, 0); p.fallPeak = null;
        say(`${n[0]}, ${n[1]}, ${n[2]}(으)로 이동했습니다`);
        return;
      }
      case 'summon': {
        const type = a[1];
        if (!MOB_DEFS[type]) { say(`사용법: /summon ${MOB_TYPES.join(' | ')}`); return; }
        this.mobs.spawnMob(type, p.pos.x - Math.sin(p.yaw) * 2, p.pos.y, p.pos.z - Math.cos(p.yaw) * 2);
        return;
      }
      case 'help': case '?':
        say('명령어 (/ 키로 바로 입력, Tab으로 자동완성):');
        for (const c of COMMANDS) say(`  ${commandUsage(c)} : ${c.desc}`);
        return;
    }
    say(`알 수 없는 명령어: /${cmd}  (/help)`);
  }

  // ---------- chunk streaming ----------
  chunkDist2(c, pcx, pcz) { const dx = c.cx - pcx, dz = c.cz - pcz; return dx * dx + dz * dz; }

  neighborsReady(c) {
    const w = this.world;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
      if (!w.getChunk(c.cx + dx, c.cz + dz)) return false;
    return true;
  }

  remesh(c) {
    const res = meshChunk(this.world, c);
    this.disposeChunkMesh(c);
    const x = c.cx * CS, z = c.cz * CS;
    if (res.opaque) {
      c.meshOpaque = new THREE.Mesh(res.opaque, this.mats.opaque);
      c.meshOpaque.position.set(x, 0, z);
      c.meshOpaque.matrixAutoUpdate = false; c.meshOpaque.updateMatrix();
      this.chunkGroup.add(c.meshOpaque);
    }
    if (res.trans) {
      c.meshTrans = new THREE.Mesh(res.trans, this.mats.trans);
      c.meshTrans.position.set(x, 0, z);
      c.meshTrans.matrixAutoUpdate = false; c.meshTrans.updateMatrix();
      c.meshTrans.renderOrder = 2;
      this.chunkGroup.add(c.meshTrans);
    }
    c.dirty = false;
    c.meshed = true;
  }

  updateChunks(budgetMs, center) {
    const t0 = performance.now();
    const w = this.world, R = this.settings.renderDist;
    const pcx = Math.floor(center.x / CS), pcz = Math.floor(center.z / CS);
    // a LAN host also keeps the land around each friend loaded (generated and lit, not drawn)
    const extra = this.net && this.net.isHost ? this.net.remoteCenters() : [];
    const extraKey = extra.join(';');
    const SR = REMOTE_CHUNK_R;
    const nearExtra = (c, r) => extra.some(e => (c.cx - e[0]) * (c.cx - e[0]) + (c.cz - e[1]) * (c.cz - e[1]) <= r * r);
    if (pcx !== this.lastPcx || pcz !== this.lastPcz || this.genListDirty || extraKey !== this.lastExtraKey) {
      this.lastPcx = pcx; this.lastPcz = pcz; this.genListDirty = false; this.lastExtraKey = extraKey;
      const list = [], G = R + 1, seen = new Set();
      const addAround = (cx0, cz0, g) => {
        for (let dz = -g; dz <= g; dz++) for (let dx = -g; dx <= g; dx++) {
          const d2 = dx * dx + dz * dz;
          if (d2 > (g + 0.5) * (g + 0.5)) continue;
          const k = (cx0 + dx) + ',' + (cz0 + dz);
          if (seen.has(k)) continue;
          seen.add(k);
          if (!w.getChunk(cx0 + dx, cz0 + dz)) list.push([cx0 + dx, cz0 + dz, d2]);
        }
      };
      addAround(pcx, pcz, G);
      for (const e of extra) addAround(e[0], e[1], SR + 1);
      list.sort((a, b) => a[2] - b[2]);
      this.genList = list;
      // unload far chunks
      const U = (R + 3) * (R + 3);
      for (const c of [...w.chunks.values()]) {
        if (this.chunkDist2(c, pcx, pcz) > U && !nearExtra(c, SR + 3)) {
          this.mobs.onChunkUnload(c);
          this.disposeChunkMesh(c);
          w.chunks.delete(c.key);
          w.urgent.delete(c);
          if (w._last === c) w._last = null;
        }
      }
    }
    // urgent remeshes (player edits) – always immediately
    if (w.urgent.size) {
      for (const c of w.urgent) if (w.chunks.has(c.key) && this.neighborsReady(c)) this.remesh(c);
      w.urgent.clear();
    }
    // generate
    while (this.genList.length && performance.now() - t0 < budgetMs * 0.5) {
      const [cx, cz] = this.genList.shift();
      if (w.getChunk(cx, cz)) continue;
      const c = new Chunk(cx, cz);
      w.generate(c);
      w.chunks.set(c.key, c);
      this.mobs.onChunkGenerated(c);
    }
    // mesh nearest dirty chunks
    const R2 = (R + 0.5) * (R + 0.5);
    const cand = [];
    for (const c of w.chunks.values()) {
      if (!c.dirty) continue;
      const d2 = this.chunkDist2(c, pcx, pcz);
      if (d2 <= R2 && this.neighborsReady(c)) cand.push([c, d2]);
    }
    cand.sort((a, b) => a[1] - b[1]);
    let n = 0;
    for (const [c] of cand) {
      if (n > 0 && performance.now() - t0 > budgetMs) break;
      this.remesh(c); n++;
    }
    // light (without meshes) for the chunks only friends are near, so mobs can live and spawn there
    if (extra.length) {
      for (const c of w.chunks.values()) {
        if (performance.now() - t0 > budgetMs) break;
        if (c.light && !c.lightStale) continue;
        if (this.chunkDist2(c, pcx, pcz) <= R2 || !nearExtra(c, SR + 0.5) || !this.neighborsReady(c)) continue;
        lightChunk(w, c);
      }
    }
    return cand.length - n;
  }

  loadingStep() {
    const center = this.loadCenter;
    this.updateChunks(45, center);
    const pcx = Math.floor(center.x / CS), pcz = Math.floor(center.z / CS);
    const L = Math.min(this.settings.renderDist, 4);
    let total = 0, done = 0;
    for (let dz = -L; dz <= L; dz++) for (let dx = -L; dx <= L; dx++) {
      if (dx * dx + dz * dz > (L + 0.5) * (L + 0.5)) continue;
      total++;
      const c = this.world.getChunk(pcx + dx, pcz + dz);
      if (c && c.meshed) done++;
    }
    this.ui.setLoading(done / total, null, `${done} / ${total} 청크`);
    if (done >= total) this.finishLoading();
  }

  finishLoading() {
    if (this.needSpawn) {
      const sp = this.findSafeSurface(this.loadCenter.x, this.loadCenter.z);
      this.player.pos.set(sp.x + 0.5, sp.y, sp.z + 0.5);
      this.player.spawn.copy(this.player.pos);
      this.needSpawn = false;
    }
    this.state = 'playing';
    this.ui.show(null);
    this.ui.showHUD();
    this.ui.updateHotbar();
    this.hand.setItem(this.inventory.held ? this.inventory.held.id : 0);
    this.requestLock();
    if (this.settings.musicOn) Sound.startMusic();
    this.saveWorld(false);
  }

  findSafeSurface(x0, z0) {
    const w = this.world;
    for (let r = 0; r < 12; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const x = x0 + dx, z = z0 + dz;
      const y = w.topSolidY(x, z);
      const b = w.getBlock(x, y, z);
      if (b === B.GRASS || b === B.SAND || b === B.DIRT || b === B.SNOW || b === B.STONE) return { x, y: y + 1, z };
    }
    return { x: x0, y: w.topSolidY(x0, z0) + 1, z: z0 };
  }

  // ---------- pointer lock / states ----------
  requestLock() {
    if (this.noLock) { this.locked = true; this.ui.clickToPlay(false); return; }
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => this.ui.clickToPlay(true));
    } catch (e) { this.ui.clickToPlay(true); }
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.mouse.left = this.mouse.right = false;
    this.keys = {};
    this.ui.show('screen-pause');
    this.ui.pauseInfo('');
    this.ui.updatePauseMenu();
    this.ui.clickToPlay(false);
    this.saveWorld(false);
  }

  resume() {
    if (this.state !== 'paused' && this.state !== 'inventory') return;
    this.state = 'playing';
    this.ui.show(null);
    this.requestLock();
  }

  // kind: null (own inventory: 2x2 grid, or the item list in creative), 'table' (3x3 grid), 'furnace' (pos = block)
  // furnaceObj: a LAN friend gets the furnace's contents from the host first
  openInventory(kind, pos, furnaceObj) {
    if (this.state !== 'playing') return false;
    let furnace = null;
    if (kind === 'furnace') {
      if (this.net && this.net.isClient && !furnaceObj) { this.net.requestFurnace(pos); return false; }
      if (this.net && this.net.isHost && this.net.locks.has(pos.x + ',' + pos.y + ',' + pos.z)) { this.ui.toast('다른 플레이어가 이 화로를 쓰고 있습니다'); return false; }
      furnace = furnaceObj || this.getFurnace(pos.x, pos.y, pos.z);
    }
    this.state = 'inventory';
    this.mouse.left = this.mouse.right = false;
    this.keys = {};
    this.bowCharge = 0; this.hand.pull = 0;
    this.ui.openInventory(kind, furnace);
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.clickToPlay(false);
    return true;
  }

  closeInventory() {
    if (this.state !== 'inventory') return;
    this.ui.closeInventory();
    this.state = 'playing';
    this.ui.show(null);
    this.requestLock();
  }

  onDeath(cause) {
    if (this.state === 'dead') return;
    if (this.state === 'inventory') this.ui.closeInventory();
    if (this.state === 'chat') this.ui.showChatInput(false);
    if (this.net) this.net.onLocalDeath(cause);
    this.state = 'dead';
    Sound.death();
    const p = this.player.pos;
    for (const s of [...this.inventory.slots, ...this.inventory.armor]) {
      if (s) this.spawnItem(s, p.x, p.y + 1, p.z, (Math.random() - 0.5) * 6, 3 + Math.random() * 3, (Math.random() - 0.5) * 6);
    }
    this.inventory.slots.fill(null);
    this.inventory.armor.fill(null);
    this.inventory.changed();
    this.mouse.left = this.mouse.right = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.showDeath(cause);
  }

  respawn() {
    this.player.respawn();
    this.state = 'playing';
    this.ui.show(null);
    this.requestLock();
  }

  // ---------- furnaces (block entities) ----------
  getFurnace(x, y, z) {
    const k = x + ',' + y + ',' + z;
    if (!this.furnaces.has(k)) this.furnaces.set(k, newFurnace());
    return this.furnaces.get(k);
  }

  removeFurnace(x, y, z) {
    const k = x + ',' + y + ',' + z, f = this.furnaces.get(k);
    if (!f) return;
    this.furnaces.delete(k);
    if (this.net && this.net.isHost) this.net.furnaceRemoved(k);
    if (this.state === 'inventory' && this.ui.furnace === f) this.closeInventory();
    for (const s of [f.input, f.fuel, f.output]) if (s) this.spawnItem(s, x + 0.5, y + 0.5, z + 0.5);
  }

  tickFurnaces(dt) {
    const w = this.world;
    for (const [k, f] of this.furnaces) {
      if (this.net && this.net.isHost && this.net.locks.has(k)) continue;   // a friend's game runs it while open
      const [x, y, z] = k.split(',').map(Number);
      const b = w.getBlock(x, y, z);
      if (b < 0) continue;                       // chunk not loaded: paused, like the original
      if (b !== B.FURNACE && b !== B.FURNACE_LIT) { this.furnaces.delete(k); continue; }
      tickFurnace(f, dt);
      const lit = f.burn > 0;
      if (lit !== (b === B.FURNACE_LIT)) w.setBlock(x, y, z, lit ? B.FURNACE_LIT : B.FURNACE);
      if (!f.input && !f.fuel && !f.output && !lit && f.cook <= 0 && this.ui.furnace !== f) this.furnaces.delete(k);
    }
  }

  // ---------- TNT ----------
  igniteTNT(x, y, z, fuse) {
    if (this.net && this.net.isClient) { this.net.send({ t: 'ignite', x, y, z }); return null; }
    this.world.setBlock(x, y, z, B.AIR);
    this.onBlockRemoved(x, y, z, false);
    const t = new PrimedTNT(this, x + 0.5, y, z + 0.5, fuse === undefined ? 4 : fuse);
    this.entities.push(t);
    return t;
  }

  addFlash(x, y, z, power) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(x, y, z);
    this.scene.add(m);
    this.flashes.push({ mesh: m, t: 0, power });
  }

  updateFlashes(dt) {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      const k = f.t / 0.35;
      f.mesh.scale.setScalar(f.power * (0.4 + k * 0.9));
      f.mesh.material.opacity = 0.9 * (1 - k);
      if (k >= 1) { this.scene.remove(f.mesh); f.mesh.geometry.dispose(); f.mesh.material.dispose(); this.flashes.splice(i, 1); }
    }
  }

  // ---------- events ----------
  bindEvents() {
    window.addEventListener('resize', () => {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) this.ui.clickToPlay(false);
      else if (this.state === 'playing' && !this.noLock) this.pause();
    });
    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'playing') this.ui.clickToPlay(true);
    });
    document.getElementById('click-to-play').addEventListener('mousedown', e => {
      e.preventDefault();
      if (this.state === 'playing') this.requestLock();
    });

    window.addEventListener('keydown', e => this.onKeyDown(e));
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.mouse.left = this.mouse.right = false; });
    this.canvas.addEventListener('mousedown', e => this.onMouseDown(e));
    window.addEventListener('mouseup', e => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) { this.mouse.right = false; this.eatTimer = 0; if (this.bowCharge > 0) this.releaseBow(); }
    });
    window.addEventListener('mousemove', e => {
      if (this.state !== 'playing' || !this.locked || this.noLock) return;
      const s = 0.0022 * this.settings.sensitivity;
      this.player.yaw -= e.movementX * s;
      this.player.pitch = clamp(this.player.pitch - e.movementY * s, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    });
    window.addEventListener('wheel', e => {
      if (this.state !== 'playing') return;
      const d = Math.sign(e.deltaY);
      this.selectSlot((this.inventory.selected + d + 9) % 9);
    }, { passive: true });
    window.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('beforeunload', () => { if (this.world && this.state !== 'loading' && this.state !== 'title') this.saveWorld(false); });
  }

  onKeyDown(e) {
    const code = e.code;
    if (e.target && (e.target.tagName === 'INPUT') && e.target.type === 'text') {
      if (code === 'Escape' && this.state === 'inventory') this.closeInventory();
      return;
    }
    if (['Space', 'Tab', 'F3', 'ArrowUp', 'ArrowDown', 'F1'].includes(code)) e.preventDefault();
    const st = this.state;
    if (st === 'playing') {
      this.keys[code] = true;
      if (e.repeat) return;
      const spec = this.mode === 'spectator';
      if (code.startsWith('Digit')) { const n = +code.slice(5); if (n >= 1 && n <= 9) this.selectSlot(n - 1); }
      else if (code === 'KeyE') { if (!spec) this.openInventory(null); }
      else if (code === 'KeyQ') { if (!spec) this.dropHeld(e.ctrlKey); }
      else if (code === 'KeyG') this.cycleMode();
      else if (code === 'F3') this.ui.toggleDebug();
      else if (code === 'KeyT' || code === 'Enter') { e.preventDefault(); this.openChat(); }
      else if (code === 'Slash' || code === 'NumpadDivide') { e.preventDefault(); this.openChat('/'); }
      else if (code === 'KeyF' && this.mode === 'creative') this.toggleFly();
      else if (code === 'Space' && this.mode === 'creative') {
        const now = performance.now();
        if (now - this.lastSpace < 300) { this.toggleFly(); this.lastSpace = 0; } else this.lastSpace = now;
      } else if (code === 'Escape' && (!this.locked || this.noLock)) this.pause();
    } else if (st === 'chat') {
      if (code === 'Escape') this.closeChat('');   // chat box lost focus
    } else if (st === 'inventory') {
      if (code === 'KeyE' || code === 'Escape') this.closeInventory();
    } else if (st === 'paused') {
      if (code === 'Escape' && !this.ui.isSettingsOpen()) this.resume();
    }
  }

  onMouseDown(e) {
    if (this.state === 'chat') { this.closeChat(''); return; }
    if (this.state !== 'playing') return;
    if (!this.locked) { this.requestLock(); return; }
    Sound.init();
    if (this.mode === 'spectator') return;   // spectators only watch
    if (e.button === 0) {
      this.mouse.left = true;
      this.hand.doSwing();
      if (this.targetPlayer) { this.attackPlayer(this.targetPlayer); this.mouse.left = false; return; }
      if (this.targetMob) { this.attackMob(this.targetMob); this.mouse.left = false; return; }
      this.attackTimer = 0;
      if (!this.target) Sound.swing();
      if (this.mode === 'creative') this.breakCooldown = 0;
    } else if (e.button === 2) {
      this.mouse.right = true;
      this.placeCooldown = 0;
    } else if (e.button === 1) {
      e.preventDefault();
      this.pickBlock();
    }
  }

  toggleFly() {
    this.player.flying = !this.player.flying;
    if (this.player.flying) this.player.vel.y = 0;
    this.ui.toast(this.player.flying ? '비행 모드 켜짐' : '비행 모드 꺼짐');
  }

  selectSlot(i) {
    this.inventory.selected = i;
    this.ui.updateHotbar();
    const h = this.inventory.held;
    this.ui.showItemName(h ? ITEMS[h.id].name : '');
    this.breakProgress = 0;
    this.eatTimer = 0;
  }

  pickBlock() {
    if (this.mode !== 'creative' || !this.target) return;
    const id = BLOCKS[this.target.id].pick || (this.target.id === B.FURNACE_LIT ? B.FURNACE : this.target.id);
    const inv = this.inventory;
    for (let i = 0; i < 9; i++) if (inv.slots[i] && inv.slots[i].id === id) { this.selectSlot(i); return; }
    let slot = inv.selected;
    if (inv.slots[slot]) { for (let i = 0; i < 9; i++) if (!inv.slots[i]) { slot = i; break; } }
    inv.slots[slot] = { id, count: 64 };
    inv.changed();
    this.selectSlot(slot);
  }

  dropHeld(all) {
    const s = this.inventory.held;
    if (!s) return;
    const n = all ? s.count : 1;
    const stack = Object.assign({}, s, { count: n });
    this.inventory.consumeHeld(n);
    this.throwItem(stack);
    this.hand.doSwing();
  }

  throwItem(stack) {
    const p = this.player, dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.spawnItem(stack, p.pos.x + dir.x * 0.4, p.eyeY - 0.3, p.pos.z + dir.z * 0.4, dir.x * 6, dir.y * 6 + 2, dir.z * 6, 1.5);
  }

  spawnItem(stack, x, y, z, vx, vy, vz, pickupDelay) {
    vx = vx ?? (Math.random() - 0.5) * 3; vy = vy ?? 3; vz = vz ?? (Math.random() - 0.5) * 3;
    // in a friend's world every dropped item lives in the host's game
    if (this.net && this.net.isClient) { this.net.spawnItem(stack, x, y, z, vx, vy, vz, pickupDelay); return null; }
    const e = new ItemEntity(this, { id: stack.id, count: stack.count, dur: stack.dur }, x, y, z,
      vx, vy, vz);
    if (pickupDelay !== undefined) e.pickupDelay = pickupDelay;
    this.entities.push(e);
    return e;
  }

  // ---------- mining & placing ----------
  heldTool() {
    const h = this.inventory.held;
    return h && ITEMS[h.id] && ITEMS[h.id].tool ? ITEMS[h.id].tool : null;
  }

  canHarvest(def, tool) {
    if (!def.needsTool) return true;
    return !!(tool && tool.type === def.tool && tool.tier >= def.tier);
  }

  breakTime(id) {
    const def = BLOCKS[id];
    if (def.hardness <= 0) return 0.05;
    const tool = this.heldTool();
    const correct = tool && def.tool && tool.type === def.tool;
    const speed = correct ? tool.speed : 1;
    let t = def.hardness * (this.canHarvest(def, tool) ? 1.5 : 5) / speed;
    if (this.player.headInWater) t *= 3;
    return Math.max(0.05, t);
  }

  dropsFor(id, explosion) {
    const def = BLOCKS[id];
    const tool = explosion ? null : this.heldTool();
    if (tool && tool.type === 'shears' && (id === B.LEAVES || id === B.TALL_GRASS)) return [[id, 1]];
    if (id === B.GRAVEL && Math.random() < 0.1) return [[I.FLINT, 1]];
    if (id === B.TALL_GRASS) return Math.random() < 0.125 ? [[I.SEEDS, 1]] : [];
    if (def.crop) {
      const c = def.crop, ripe = c.stage === 3;
      if (c.base === B.WHEAT0) return ripe ? [[I.WHEAT, 1], [I.SEEDS, rnd(1, 3)]] : [[I.SEEDS, 1]];
      return [[c.seed, ripe ? rnd(2, 4) : 1]];
    }
    if (def.door) return def.door.top ? [] : [[I.OAK_DOOR, 1]];
    if (id === B.LEAVES) {
      const out = [];
      if (Math.random() < 0.08) out.push([I.APPLE, 1]);
      if (Math.random() < 0.05) out.push([I.STICK, 1]);
      return out;
    }
    if (def.drop === null) return [];
    return [[def.drop, 1]];
  }

  breakBlock(hit, survival) {
    // a door is broken from its lower half (the upper half goes with it)
    if (B_DOOR[hit.id] && BLOCKS[hit.id].door.top) {
      const below = this.world.getBlock(hit.x, hit.y - 1, hit.z);
      if (below > 0 && B_DOOR[below]) hit = Object.assign({}, hit, { y: hit.y - 1, id: below });
    }
    const { x, y, z, id } = hit;
    const def = BLOCKS[id];
    if (id === B.FURNACE || id === B.FURNACE_LIT) this.removeFurnace(x, y, z);
    this.world.setBlock(x, y, z, B.AIR);
    const br = lightBrightness(this.world, x + 0.5, y + 0.5, z + 0.5, this.sky.daylight);
    this.particles.burst(id, x, y, z, B_RENDER[id] === R_CUBE ? 26 : 10, br);
    Sound.break(def.mat);
    if (survival) {
      const tool = this.heldTool();
      if (this.canHarvest(def, tool)) {
        for (const [did, n] of this.dropsFor(id)) this.spawnItem({ id: did, count: n }, x + 0.5, y + 0.4, z + 0.5);
      }
      if (tool && def.hardness > 0 && tool.type !== 'bow') {
        // swords wear twice as fast when used for digging, like the original
        const wear = tool.type === 'sword' ? 2 : 1;
        for (let i = 0; i < wear; i++) if (this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('도구가 부서졌습니다!'); break; }
      }
      this.player.addExhaustion(0.005);
    }
    this.onBlockRemoved(x, y, z, survival);
  }

  onBlockRemoved(x, y, z, survival, depth = 0) {
    if (depth > 140) return;
    const w = this.world;
    // fluids flow into the hole
    const ns = [w.getBlock(x + 1, y, z), w.getBlock(x - 1, y, z), w.getBlock(x, y, z + 1), w.getBlock(x, y, z - 1), w.getBlock(x, y + 1, z)];
    if (w.getBlock(x, y, z) === B.AIR) {
      if (ns.includes(B.WATER)) w.setBlock(x, y, z, B.WATER);
      else if (ns.includes(B.LAVA)) w.setBlock(x, y, z, B.LAVA);
    }
    const above = w.getBlock(x, y + 1, z);
    if (above > 0 && BLOCKS[above].needsSupport) {
      w.setBlock(x, y + 1, z, B.AIR);
      if (survival) for (const [did, n] of this.dropsFor(above, true)) this.spawnItem({ id: did, count: n }, x + 0.5, y + 1.3, z + 0.5);
      this.particles.burst(above, x, y + 1, z, 8, 1);
      this.onBlockRemoved(x, y + 1, z, survival, depth + 1);
    } else if (above > 0 && BLOCKS[above].falls) {
      this.fallBlock(x, y + 1, z, survival, depth + 1);
    }
    // torches on the sides of the removed block fall off
    for (let f = 0; f < 4; f++) {
      const tx = x - FACE_DIRS[f][0], tz = z - FACE_DIRS[f][1];
      if (w.getBlock(tx, y, tz) !== B.WALL_TORCH + f) continue;
      w.setBlock(tx, y, tz, B.AIR);
      if (survival) this.spawnItem({ id: B.TORCH, count: 1 }, tx + 0.5, y + 0.4, tz + 0.5);
      this.particles.burst(B.TORCH, tx, y, tz, 5, 1);
    }
  }

  isReplaceable(b) { return b === B.AIR || (b > 0 && (BLOCKS[b].fluid || BLOCKS[b].replaceable)); }

  fallBlock(x, y, z, survival, depth = 0) {
    const w = this.world, id = w.getBlock(x, y, z);
    let ny = y - 1;
    while (ny > 0 && this.isReplaceable(w.getBlock(x, ny, z))) ny--;
    const land = ny + 1;
    if (land >= y) return;
    w.setBlock(x, y, z, B.AIR);
    w.setBlock(x, land, z, id);
    this.onBlockRemoved(x, y, z, survival, depth + 1);
  }

  // the horizontal direction the player looks in, as a facing (0 -Z, 1 +X, 2 +Z, 3 -X)
  lookFacing() {
    const dx = -Math.sin(this.player.yaw), dz = -Math.cos(this.player.yaw);
    return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 2 : 0);
  }

  // armour: right-click puts it on (swapping with what's worn)
  equipHeld() {
    const inv = this.inventory, held = inv.held, a = ITEMS[held.id].armor;
    const worn = inv.armor[a.slot];
    inv.armor[a.slot] = held;
    inv.slots[inv.selected] = worn;
    inv.changed();
    Sound.equip();
    this.hand.doSwing();
    return true;
  }

  useSpawnEgg(hit, held) {
    const type = ITEMS[held.id].egg, def = MOB_DEFS[type];
    let x = hit.x + 0.5, y = hit.y, z = hit.z + 0.5;
    if (!BLOCKS[hit.id].replaceable) { x += hit.nx; y += hit.ny; z += hit.nz; }
    if (hit.ny < 0) y -= Math.ceil(def.h) - 1;
    this.mobs.spawnMob(type, x, y, z);
    if (def.hostile && this.difficulty === 0) this.ui.toast('평화로움 난이도에서는 몬스터가 바로 사라집니다');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  useHoe(hit) {
    const w = this.world;
    if ((hit.id !== B.GRASS && hit.id !== B.DIRT) || hit.ny < 0) return false;
    const up = w.getBlock(hit.x, hit.y + 1, hit.z);
    if (up !== B.AIR && up !== B.TALL_GRASS) return false;
    if (up === B.TALL_GRASS) w.setBlock(hit.x, hit.y + 1, hit.z, B.AIR);
    w.setBlock(hit.x, hit.y, hit.z, B.FARMLAND);
    Sound.place('dirt');
    this.particles.burst(B.DIRT, hit.x, hit.y + 0.6, hit.z, 6, lightBrightness(w, hit.x + 0.5, hit.y + 1.2, hit.z + 0.5, this.sky.daylight), 0.9);
    this.hand.doSwing();
    if (this.mode !== 'creative' && this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('도구가 부서졌습니다!'); }
    return true;
  }

  // seeds, carrots and potatoes go onto farmland
  plant(hit, held) {
    const w = this.world;
    if (hit.id !== B.FARMLAND || hit.ny !== 1 || w.getBlock(hit.x, hit.y + 1, hit.z) !== B.AIR) return false;
    w.setBlock(hit.x, hit.y + 1, hit.z, ITEMS[held.id].plant);
    Sound.place('grass');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  // two blocks of door, hinged towards the player
  placeDoor(hit) {
    const w = this.world, p = this.player;
    if (hit.ny !== 1 && !BLOCKS[hit.id].replaceable) return false;
    const x = hit.x, z = hit.z, y = BLOCKS[hit.id].replaceable ? hit.y : hit.y + 1;
    const below = w.getBlock(x, y - 1, z);
    if (!(below > 0 && B_SOLID[below]) || y + 1 >= CH) return false;
    if (!this.isReplaceable(w.getBlock(x, y, z)) || !this.isReplaceable(w.getBlock(x, y + 1, z))) return false;
    if (p.intersectsBlock(x, y, z) || p.intersectsBlock(x, y + 1, z) || this.mobs.intersectsBlock(x, y, z) || this.mobs.intersectsBlock(x, y + 1, z)) return false;
    const f = (this.lookFacing() + 2) & 3;
    w.setBlock(x, y, z, doorId(f, false, false));
    w.setBlock(x, y + 1, z, doorId(f, false, true));
    Sound.place('wood');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  tryPlace() {
    const hit = this.target;
    if (!hit) return false;
    const w = this.world, p = this.player;
    if (hit.id === B.CRAFTING_TABLE) { this.openInventory('table'); return true; }
    if (hit.id === B.FURNACE || hit.id === B.FURNACE_LIT) { this.openInventory('furnace', hit); return true; }
    if (B_DOOR[hit.id]) {
      const open = !BLOCKS[hit.id].door.open;
      if (w.setDoor(hit.x, hit.y, hit.z, open)) { Sound.door(open, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5); this.hand.doSwing(); }
      return true;
    }
    const held = this.inventory.held;
    const hd = held && ITEMS[held.id];
    if (hd && hd.armor) return this.equipHeld();
    if (hd && hd.egg) return this.useSpawnEgg(hit, held);
    if (hd && hd.tool && hd.tool.type === 'hoe') return this.useHoe(hit);
    if (hd && hd.plant && hit.id === B.FARMLAND) return this.plant(hit, held);
    if (held && held.id === I.OAK_DOOR) return this.placeDoor(hit);
    if (held && held.id === I.FLINT_AND_STEEL) {
      if (hit.id !== B.TNT) return false;
      this.igniteTNT(hit.x, hit.y, hit.z);
      Sound.ignite();
      this.hand.doSwing();
      if (this.mode !== 'creative' && this.inventory.damageHeld()) { Sound.break('metal'); this.ui.toast('도구가 부서졌습니다!'); }
      return true;
    }
    if (held && held.id === I.BONE_MEAL) return this.useBoneMeal(hit);
    if (!held || !isBlockId(held.id)) return false;
    let px = hit.x, py = hit.y, pz = hit.z;
    if (!BLOCKS[hit.id].replaceable) { px += hit.nx; py += hit.ny; pz += hit.nz; }
    if (py < 1 || py >= CH) return false;
    const cur = w.getBlock(px, py, pz);
    if (cur < 0 || !this.isReplaceable(cur)) return false;
    let id = held.id;
    // stairs face away from the player; a torch on the side of a block hangs on the wall
    if (B_RENDER[id] === R_STAIRS) id += this.lookFacing();
    if (id === B.TORCH && hit.ny === 0 && !BLOCKS[hit.id].replaceable) {
      const f = FACE_DIRS.findIndex(d => d[0] === -hit.nx && d[1] === -hit.nz);
      if (!B_OPAQUE[hit.id]) return false;
      id = B.WALL_TORCH + f;
    }
    const nd = BLOCKS[id];
    if (nd.solid && (p.intersectsBlock(px, py, pz) || this.mobs.intersectsBlock(px, py, pz) || (this.net && this.net.playerAt(px, py, pz)))) return false;
    if (nd.needsSupport) {
      const below = w.getBlock(px, py - 1, pz);
      if (!(below > 0 && B_OPAQUE[below])) return false;
      if (nd.render === R_CROSS && id !== B.MUSHROOM_RED && id !== B.MUSHROOM_BROWN && below !== B.GRASS && below !== B.DIRT) return false;
    }
    w.setBlock(px, py, pz, id);
    if (nd.solid && w.getBlock(px, py - 1, pz) === B.FARMLAND) w.setBlock(px, py - 1, pz, B.DIRT);
    this.spawnPlaceFx(px, py, pz, id);
    Sound.place(nd.mat);
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    if (nd.falls) this.fallBlock(px, py, pz, this.mode !== 'creative');
    return true;
  }

  // bone meal on a grass block grows tall grass and flowers around it
  useBoneMeal(hit) {
    const w = this.world, crop = BLOCKS[hit.id].crop;
    if (crop) {
      // crops grow a stage or two
      if (crop.stage >= 3) return false;
      w.setBlock(hit.x, hit.y, hit.z, crop.base + Math.min(3, crop.stage + rnd(1, 2)));
      for (let i = 0; i < 8; i++) this.particles.emit(hit.x + Math.random(), hit.y + 0.3 + Math.random() * 0.6, hit.z + Math.random(), 0.45, 0.9, 0.35, 0, 0.6, 0, 0.8, -0.5);
      Sound.place('grass');
      this.hand.doSwing();
      if (this.mode !== 'creative') this.inventory.consumeHeld();
      return true;
    }
    if (hit.id !== B.GRASS || w.getBlock(hit.x, hit.y + 1, hit.z) !== B.AIR) return false;
    let grown = 0;
    for (let i = 0; i < 40; i++) {
      const x = hit.x + Math.round((Math.random() - 0.5) * 7), z = hit.z + Math.round((Math.random() - 0.5) * 7);
      for (let dy = 1; dy >= -1; dy--) {
        const y = hit.y + dy;
        if (w.getBlock(x, y, z) === B.GRASS && w.getBlock(x, y + 1, z) === B.AIR) {
          const r = Math.random();
          w.setBlock(x, y + 1, z, r < 0.82 ? B.TALL_GRASS : r < 0.91 ? B.FLOWER_RED : B.FLOWER_YELLOW);
          grown++;
          break;
        }
      }
    }
    for (let i = 0; i < 16; i++) {
      this.particles.emit(hit.x + Math.random() * 3 - 1, hit.y + 1.2 + Math.random() * 0.5, hit.z + Math.random() * 3 - 1,
        0.45, 0.9, 0.35, 0, 0.6, 0, 0.8, -0.5);
    }
    Sound.place('grass');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  // ---------- combat ----------
  weaponStats() {
    const t = this.heldTool();
    return { attack: t && t.attack ? t.attack : 1, speed: t && t.atkSpeed ? t.atkSpeed : 4, tool: t };
  }

  attackProgress() { return clamp(this.attackTimer * this.weaponStats().speed, 0, 1); }

  // damage and knockback of a melee hit right now (charge, critical jump hits, sprint knockback)
  meleeHit() {
    const p = this.player, ws = this.weaponStats();
    const prog = this.attackProgress();
    let dmg = ws.attack * (0.2 + prog * prog * 0.8);
    const crit = prog > 0.9 && p.vel.y < -0.5 && !p.onGround && !p.inWater && !p.flying;
    if (crit) dmg *= 1.5;
    let kb = prog > 0.9 ? 5.5 : 3;
    if (p.sprinting && prog > 0.9) kb += 4;
    this.attackTimer = 0;
    return { dmg, crit, kb, ws };
  }

  attackMob(m) {
    const h = this.meleeHit();
    if (!m.hurt(h.dmg, this.player.pos, h.kb, true)) { Sound.swing(); return; }
    this.afterHit(h, m.pos.x, m.pos.y + m.def.h * 0.6, m.pos.z);
  }

  // PvP: hit another player in a multiplayer world (players in creative or spectator mode can't be hurt)
  attackPlayer(t) {
    const h = this.meleeHit();
    if (!this.net || !this.net.hitPlayer(t, h.dmg, h.kb)) { Sound.swing(); return; }
    const a = t.avatar;
    this.afterHit(h, a.pos.x, a.pos.y + P_H * 0.6, a.pos.z);
  }

  // sound, blood / critical sparks and weapon wear after a melee hit landed
  afterHit(h, cx, cy, cz) {
    const p = this.player, ws = h.ws, crit = h.crit;
    Sound.hit(crit);
    const n = crit ? 14 : 5;
    for (let i = 0; i < n; i++) {
      const c = crit ? [1, 0.95, 0.6] : [0.6, 0.1, 0.1];
      this.particles.emit(cx + (Math.random() - 0.5) * 0.6, cy + (Math.random() - 0.5) * 0.6, cz + (Math.random() - 0.5) * 0.6,
        c[0], c[1], c[2], (Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3, 0.4 + Math.random() * 0.3, 8);
    }
    if (this.mode !== 'creative' && ws.tool && ws.tool.type !== 'bow' && ws.tool.type !== 'shears') {
      const wear = ws.tool.type === 'sword' ? 1 : 2;
      for (let i = 0; i < wear; i++) if (this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('도구가 부서졌습니다!'); break; }
    }
    p.addExhaustion(0.1);
  }

  bowPower() {
    const f = Math.min(1, this.bowCharge / 1.0);
    return Math.min(1, (f * f + f * 2) / 3);
  }

  releaseBow() {
    const pow = this.bowPower();
    this.bowCharge = 0;
    this.hand.pull = 0;
    const held = this.inventory.held;
    if (!held || held.id !== I.BOW || this.state !== 'playing') return;
    if (pow < 0.1) return;
    const creative = this.mode === 'creative';
    if (!creative && this.inventory.count(I.ARROW) <= 0) return;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const cam = this.camera.position, sp = pow * 60;
    this.mobs.spawnArrow(cam.x + dir.x * 0.5, cam.y - 0.1 + dir.y * 0.5, cam.z + dir.z * 0.5,
      dir.x * sp + this.player.vel.x, dir.y * sp + (this.player.onGround ? 0 : this.player.vel.y), dir.z * sp + this.player.vel.z,
      true, 2, pow >= 1);
    Sound.bow();
    this.hand.doSwing();
    if (!creative) {
      this.inventory.remove(I.ARROW, 1);
      if (this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('활이 부서졌습니다!'); }
    }
  }

  // short "pop" when a block is placed: a slightly larger ghost cube shrinking onto the block
  spawnPlaceFx(x, y, z, id) {
    const br = lightBrightness(this.world, x + 0.5, y + 1.2, z + 0.5, this.sky.daylight);
    if (B_RENDER[id] === R_CUBE || B_RENDER[id] === R_FLUID) {
      const m = makeItemMesh(id, this.atlasTex);
      m.material.transparent = true; m.material.depthWrite = false; m.material.alphaTest = 0;
      m.material.color.setRGB(br * 1.3, br * 1.3, br * 1.3);
      m.position.set(x + 0.5, y + 0.5, z + 0.5);
      m.renderOrder = 3;
      this.scene.add(m);
      this.fx.push({ mesh: m, t: 0, dur: 0.18 });
    }
    const below = this.world.getBlock(x, y - 1, z);
    this.particles.burst(below > 0 ? below : id, x, y - 0.45, z, 6, br, 0.9);
  }

  updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      f.mesh.scale.setScalar(1.22 - 0.2 * k);
      f.mesh.material.opacity = 0.65 * (1 - k);
      if (k >= 1) { this.scene.remove(f.mesh); f.mesh.material.dispose(); this.fx.splice(i, 1); }
    }
  }

  updateInteraction(dt) {
    const p = this.player, cam = this.camera;
    if (this.mode === 'spectator') {
      this.target = null; this.targetMob = null; this.targetPlayer = null;
      this.selection.visible = false; this.crack.visible = false;
      this.breakProgress = 0; this.eatTimer = 0;
      return;
    }
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const reach = this.mode === 'creative' ? REACH + 1 : REACH;
    let hit = raycastVoxel(this.world, cam.position.x, cam.position.y, cam.position.z, dir.x, dir.y, dir.z, reach);
    // entities in front of the block under the crosshair take priority (reach 3 in survival, like the original)
    const mobReach = Math.min(this.mode === 'creative' ? 5 : 3, hit ? hit.dist + 0.01 : 99);
    const mh = this.mobs.raycast(cam.position.x, cam.position.y, cam.position.z, dir.x, dir.y, dir.z, mobReach);
    // other players (multiplayer) in front of both
    const ph = this.net ? this.net.raycastPlayers(cam.position, dir, mh ? mh.dist : mobReach) : null;
    this.targetPlayer = ph ? ph.target : null;
    this.targetMob = mh && !ph ? mh.mob : null;
    if (this.targetMob || this.targetPlayer) hit = null;
    this.target = hit;
    if (hit) {
      const bx = B_BOX[hit.id] || [0, 0, 0, 1, 1, 1];
      this.selection.visible = true;
      this.selection.scale.set(bx[3] - bx[0], bx[4] - bx[1], bx[5] - bx[2]);
      this.selection.position.set(hit.x + (bx[0] + bx[3]) / 2, hit.y + (bx[1] + bx[4]) / 2, hit.z + (bx[2] + bx[5]) / 2);
    } else this.selection.visible = false;

    const creative = this.mode === 'creative';
    this.breakCooldown = Math.max(0, (this.breakCooldown || 0) - dt);
    this.placeCooldown = Math.max(0, (this.placeCooldown || 0) - dt);

    // ----- breaking -----
    if (this.mouse.left && hit) {
      const key = hit.x + ',' + hit.y + ',' + hit.z;
      if (key !== this.breakKey) { this.breakKey = key; this.breakProgress = 0; }
      const def = BLOCKS[hit.id];
      if ((def.hardness >= 0 || creative) && this.breakCooldown <= 0) {
        if (creative) {
          this.breakBlock(hit, false);
          this.breakCooldown = 0.22;
          this.hand.doSwing();
        } else {
          const t = this.breakTime(hit.id);
          this.breakProgress += dt / t;
          if (!this.hand.swinging) this.hand.doSwing();
          this.digTimer = (this.digTimer || 0) - dt;
          if (this.digTimer <= 0) {
            this.digTimer = 0.24;
            Sound.dig(def.mat);
            const br = lightBrightness(this.world, hit.x + 0.5, hit.y + 1, hit.z + 0.5, this.sky.daylight);
            this.particles.burst(hit.id, hit.x, hit.y, hit.z, 3, br, 1.05);
          }
          if (this.breakProgress >= 1) {
            this.breakBlock(hit, true);
            this.breakProgress = 0; this.breakKey = null;
            this.breakCooldown = 0.12;
          }
        }
      }
    } else { this.breakProgress = 0; this.breakKey = null; }

    if (this.breakProgress > 0 && hit) {
      const stage = Math.min(9, Math.floor(this.breakProgress * 10));
      this.crackTex.offset.y = 0.9 - stage * 0.1;
      this.crack.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      this.crack.visible = true;
    } else this.crack.visible = false;

    // ----- placing / eating / bow / shears -----
    const held = this.inventory.held;
    const food = held && ITEMS[held.id].food;
    if (held && held.id === I.BOW) {
      if (this.mouse.right && (creative || this.inventory.count(I.ARROW) > 0)) {
        this.bowCharge += dt;
        this.hand.pull = this.bowPower();
      } else if (this.bowCharge > 0 && !this.mouse.right) this.releaseBow();
      else { this.bowCharge = 0; this.hand.pull = 0; }
      return;
    }
    this.bowCharge = 0; this.hand.pull = 0;
    if (this.mouse.right && this.targetMob && this.placeCooldown <= 0) {
      this.placeCooldown = 0.25;
      const m = this.targetMob;
      if (held && held.id === I.SHEARS && m.shear()) {
        this.hand.doSwing();
        if (!creative && this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('도구가 부서졌습니다!'); }
        this.mouse.right = false;
        return;
      }
      if (m.def.villager) {
        // villagers look at you and grumble (there's nothing to trade)
        m.lookAt(p.pos.x, p.eyeY, p.pos.z); m.lookT = 2;
        Sound.mob('villager', 'no', m.pos.x, m.eyeY, m.pos.z);
        this.ui.showItemName(`${MOB_DEFS.villager.name} (${(VILLAGER_JOBS[m.color] || VILLAGER_JOBS[0]).name})`);
        this.mouse.right = false;
        return;
      }
    }
    if (this.mouse.right) {
      const hd = held && ITEMS[held.id];
      const interactTarget = hit && (hit.id === B.CRAFTING_TABLE || hit.id === B.FURNACE || hit.id === B.FURNACE_LIT || B_DOOR[hit.id] ||
        (hd && hd.plant && hit.id === B.FARMLAND));
      if (food && !creative && !interactTarget && (p.hunger < 20 || ITEMS[held.id].golden)) {
        this.eatTimer = (this.eatTimer || 0) + dt;
        this.eatSoundT = (this.eatSoundT || 0) - dt;
        if (this.eatSoundT <= 0) { this.eatSoundT = 0.22; Sound.eat(); this.hand.doSwing(); }
        if (this.eatTimer >= 1.2) {
          p.eat(food);
          this.inventory.consumeHeld();
          if (food.returns) {
            const inv = this.inventory;
            if (!inv.held) { inv.slots[inv.selected] = { id: food.returns, count: 1 }; inv.changed(); }
            else { const left = inv.add(food.returns, 1); if (left) this.throwItem({ id: food.returns, count: 1 }); }
          }
          Sound.burp();
          this.eatTimer = 0;
          this.mouse.right = false;
        }
      } else if (this.placeCooldown <= 0) {
        const once = (hit && B_DOOR[hit.id]) || (hd && (hd.armor || hd.egg));   // one use per click
        if (this.tryPlace()) { this.placeCooldown = 0.22; if (once) this.mouse.right = false; }
        else this.placeCooldown = 0.1;
        if (this.state !== 'playing') this.mouse.right = false;
      }
    } else this.eatTimer = 0;
  }

  // ---------- main loop ----------
  // Browsers stop drawing hidden tabs. A LAN host's world must keep running for friends anyway,
  // so a worker timer (not throttled like page timers) steps the game while the tab is hidden.
  startBackgroundTicks() {
    if (this.bgWorker) return;
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' }));
      this.bgWorker = new Worker(url);
      this.bgWorker.onmessage = () => {
        if (!document.hidden || !this.net || !this.world) return;
        const now = performance.now();
        if (now - this.last < 40) return;
        const dt = Math.min(0.1, (now - this.last) / 1000);
        this.last = now;
        try { this.tick(dt); } catch (err) { console.error(err); }
      };
    } catch (e) { this.bgWorker = null; }
  }

  frame(now) {
    requestAnimationFrame(t => this.frame(t));
    now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.1) dt = 0.1;
    this.frameCount++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) { this.fps = Math.round(this.frameCount / this.fpsTime); this.frameCount = 0; this.fpsTime = 0; }

    // animate water/lava texture
    this.animTimer += dt;
    if (this.animTimer > 0.15) { this.animTimer = 0; animateTiles(now / 1000); this.atlasTex.needsUpdate = true; }

    if (this.state === 'title') { this.renderer.setClearColor(0x000000); this.renderer.clear(); return; }
    if (this.state === 'loading') {
      this.loadingStep();
      return;
    }
    if (!this.world) return;
    try {
      this.tick(dt);
    } catch (err) {
      console.error(err);
    }
    this.render();
  }

  tick(dt) {
    const p = this.player, st = this.state;
    // with LAN friends the world never stops, even in the pause menu
    const running = st === 'playing' || st === 'inventory' || st === 'dead' || st === 'chat' || (st === 'paused' && !!this.net);
    // chunk streaming continues except when paused (so the world fills in)
    this.updateChunks(st === 'paused' ? 4 : 8, p.pos);

    if (running) {
      this.time = (this.time + dt / DAY_LENGTH) % 1;
      const pc = this.world.getChunk(Math.floor(p.pos.x / CS), Math.floor(p.pos.z / CS));
      const ready = pc && pc.meshed;
      if (ready && st !== 'dead') {
        const k = this.keys;
        const input = st === 'playing' ? {
          forward: k.KeyW || k.ArrowUp, back: k.KeyS || k.ArrowDown, left: k.KeyA || k.ArrowLeft, right: k.KeyD || k.ArrowRight,
          jump: k.Space, sprint: k.ShiftLeft || k.ShiftRight, down: k.KeyC,
        } : {};
        const wasWater = p.inWater;
        p.update(dt, input);
        if (!wasWater && p.inWater && p.vel.y < -4) Sound.splash();
      }
      if (st === 'playing') this.updateInteraction(dt);
      else { this.crack.visible = false; }
      // entities
      for (let i = this.entities.length - 1; i >= 0; i--) {
        if (!this.entities[i].update(dt)) { this.entities[i].dispose(); this.entities.splice(i, 1); }
      }
      this.attackTimer += dt;
      Sound.setListener(p.pos.x, p.eyeY, p.pos.z, p.yaw);
      this.mobs.update(dt);
      if (this.net) this.net.tick(dt);
      if (this.entities.length > 300) { this.entities[0].dispose(); this.entities.shift(); }
      this.particles.update(dt, this.world);
      this.bigParticles.update(dt, this.world);
      this.updateFlashes(dt);
      this.tickFurnaces(dt);
      this.weather.update(dt);
      if (!this.net || this.net.isHost) this.tickCrops(dt);
      if (st === 'inventory') this.ui.tickContainer();
      this.updateFx(dt);
      this.autosaveTimer += dt;
      if (this.autosaveTimer > 45 && (st === 'playing' || (this.net && st !== 'dead'))) { this.autosaveTimer = 0; this.saveWorld(false); }
    }

    // camera
    const cam = this.camera;
    const moving = p.onGround && Math.hypot(p.vel.x, p.vel.z) > 0.5;
    const bob = moving && !p.flying ? Math.sin(p.walkDist * 2.2) * 0.035 : 0;
    cam.position.set(p.pos.x, p.pos.y + P_EYE + Math.abs(bob), p.pos.z);
    cam.rotation.set(p.pitch, p.yaw, p.hurtTime > 0 ? Math.sin(p.hurtTime * 20) * 0.04 : 0);
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.12;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      cam.rotation.x += (Math.random() - 0.5) * s * 0.3;
      this.shake = Math.max(0, this.shake - dt * 1.2);
    }
    let targetFov = this.settings.fov + (p.sprinting ? 10 : 0) + (p.flying && p.sprinting ? 6 : 0);
    if (this.bowCharge > 0) targetFov *= 1 - 0.15 * this.bowPower();
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 8);
    if (Math.abs(cam.fov - this.currentFov) > 0.05) { cam.fov = this.currentFov; cam.updateProjectionMatrix(); }
    const R = this.settings.renderDist;
    cam.far = Math.max(400, R * CS * 2);
    cam.updateProjectionMatrix();

    // sky / fog / light
    const headBlock = this.world.getBlock(Math.floor(cam.position.x), Math.floor(cam.position.y), Math.floor(cam.position.z));
    const underwater = headBlock === B.WATER, inLava = headBlock === B.LAVA;
    const wx = this.weather;
    this.sky.update(this.time, cam.position, dt, R, underwater, wx);
    const u = this.mats.shared;
    u.daylight.value = this.sky.daylight;
    // the same fog for the land and for everything on it (mobs, items, players, particles)
    let fogCol = this.sky.fogColor, fogFar = (R * CS - 6) * (1 - 0.3 * wx.rain), fogNear = fogFar * (0.55 - 0.25 * wx.rain);
    if (underwater) { fogNear = 1; fogFar = 26; }
    if (inLava) { fogCol = new THREE.Color(0xd04010); fogNear = 0.2; fogFar = 2.5; }
    u.fogColor.value.copy(fogCol);
    u.fogNear.value = fogNear; u.fogFar.value = fogFar;
    this.scene.fog.color.copy(fogCol);
    this.scene.fog.near = fogNear;
    this.scene.fog.far = fogFar;
    this.renderer.setClearColor(fogCol);
    wx.updateVisuals(dt, cam.position, underwater);

    // hand
    const held = this.inventory.held;
    this.hand.setItem(held ? held.id : 0);
    const hb = lightBrightness(this.world, p.pos.x, p.pos.y + 1.5, p.pos.z, this.sky.daylight);
    this.hand.update(dt, hb, moving, p.sprinting);

    this.ui.updateHUD(dt, underwater, inLava);
  }

  render() {
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.state !== 'dead' && this.ui.hudVisible && this.mode !== 'spectator') this.hand.render(r, this.camera.aspect);
  }

  // crops near players grow a stage now and then (about 1.5 minutes a stage in daylight or torchlight)
  tickCrops(dt) {
    this.cropT += dt;
    if (this.cropT < 1) return;
    this.cropT = 0;
    const w = this.world, players = this.allPlayers();
    for (const c of w.chunks.values()) {
      if (!c.crops.size || !c.light) continue;
      const mx = c.cx * CS + 8, mz = c.cz * CS + 8;
      if (!players.some(p => Math.abs(p.pos.x - mx) < SIM_DIST && Math.abs(p.pos.z - mz) < SIM_DIST)) continue;
      for (const i of c.crops) {
        const id = c.blocks[i], d = BLOCKS[id];
        if (!d || !d.crop) { c.crops.delete(i); continue; }
        if (d.crop.stage >= 3 || Math.random() > 1 / 90) continue;
        const l = c.light[i];
        if (Math.max((l >> 4) * this.sky.daylight, l & 15) < 8) continue;
        w.setBlock(c.cx * CS + (i & 15), i >> 8, c.cz * CS + ((i >> 4) & 15), id + 1);
      }
    }
  }
}
