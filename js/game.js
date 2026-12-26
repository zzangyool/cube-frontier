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
  { name: 'locate', args: ['<구조물>'], desc: '가장 가까운 마을·유적·사막 신전·폐광(X더에서는 요새) 좌표 찾기', opts: [() => ['village', 'stronghold', 'fortress', 'temple', 'mineshaft']] },
  {
    name: 'tp', args: ['<x>', '<y>', '<z>'], desc: '순간이동 (~ = 지금 위치, ~5 = 지금 위치 + 5)',
    opts: [0, 1, 2].map(k => g => ['~', String(Math.floor(k === 0 ? shownX(g.player.pos.x) : g.player.pos.getComponent(k)))]),
  },
  { name: 'summon', args: ['<몹>'], desc: '바라보는 앞에 몹 소환', opts: [() => MOB_TYPES] },
  { name: 'xp', args: ['<레벨>'], desc: '경험치 레벨 얻기 (예: /xp 30)', opts: [() => ['5', '10', '30']] },
  {
    name: 'fill', args: ['<x1>', '<y1>', '<z1>', '<x2>', '<y2>', '<z2>', '<블록>'], desc: '두 좌표 사이를 블록으로 채우기 (~ = 지금 위치, 최대 32768칸)',
    opts: [0, 1, 2, 0, 1, 2].map(k => g => ['~', String(Math.floor(k === 0 ? shownX(g.player.pos.x) : g.player.pos.getComponent(k)))]).concat([() => blockCodes()]),
  },
  { name: 'give', args: ['<아이템>', '[개수]'], desc: '아이템 받기 (예: /give diamond_pickaxe 1)', opts: [() => itemCodes(), () => ['1', '16', '64']] },
  {
    name: 'enchant', args: ['<마법>', '[레벨]'], desc: '오른손에 든 도구에 마법 부여 (레벨 생략 시 최대)',
    opts: [g => { const h = g.inventory.held; return Object.keys(ENCH).filter(k => h && enchApplies(k, h.id)); },
      g => { const d = ENCH[(g.ui.chatText().split(' ')[1] || '').toLowerCase()]; return d ? Array.from({ length: d.max }, (_, i) => String(i + 1)) : []; }],
  },
  { name: 'help', alias: ['?'], args: [], desc: '명령어 목록 보기', opts: [] },
];
// item/block codes: the registry names in lower case (diamond_pickaxe, stone, ...)
let CODE_MAP = null;
function codeMap() {
  if (CODE_MAP) return CODE_MAP;
  CODE_MAP = new Map();
  for (const tbl of [B, I]) for (const k of Object.keys(tbl)) {
    const id = tbl[k], code = k.toLowerCase();
    if (typeof id === 'number' && !CODE_MAP.has(code) && (id === 0 || ITEMS[id])) CODE_MAP.set(code, id);
  }
  return CODE_MAP;
}
function itemCodes() { return [...codeMap()].filter(([, id]) => id > 0 && ITEMS[id] && !ITEMS[id].hidden).map(([c]) => c); }
function blockCodes() { return [...codeMap()].filter(([, id]) => id === 0 || (BLOCKS[id] && !ITEMS[id].hidden)).map(([c]) => c); }
function codeName(code) { const id = codeMap().get(code); return id === 0 ? '공기' : id && ITEMS[id] ? ITEMS[id].name : ''; }
// Korean labels shown next to the choices
const COMMAND_HINTS = {
  survival: '서바이벌', creative: '크리에이티브', spectator: '관전', set: '정하기', day: '아침', noon: '정오', sunset: '해 질 녘', night: '밤',
  midnight: '자정', 0: '아침', 6000: '정오', 12000: '해 질 녘', 18000: '자정', clear: '맑음', rain: '비', thunder: '뇌우', village: '마을', fortress: 'X더 요새',
  stronghold: '유적 (X더 포탈)', '~': '지금 위치',
};
function findCommand(name) {
  name = (name || '').toLowerCase();
  return COMMANDS.find(c => c.name === name || (c.alias || []).includes(name)) || null;
}
function commandUsage(c) { return '/' + c.name + (c.args.length ? ' ' + c.args.join(' ') : ''); }

// fluids: true also stops at water and lava sources (filling a bucket)
function raycastVoxel(world, ox, oy, oz, dx, dy, dz, maxDist, fluids) {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0, sy = dy > 0 ? 1 : dy < 0 ? -1 : 0, sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tdx = sx ? Math.abs(1 / dx) : Infinity, tdy = sy ? Math.abs(1 / dy) : Infinity, tdz = sz ? Math.abs(1 / dz) : Infinity;
  let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity;
  let tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity;
  let tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;
  for (let i = 0; i < 200 && t <= maxDist; i++) {
    const b = world.getBlock(x, y, z);
    if (b > 0 && (B_TARGET[b] || (fluids && (b === B.WATER || b === B.LAVA)))) {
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
    this.fluids = new Fluids(this);
    this.cropT = 0; this.fxT = 0;
    this.hook = null;   // fishing bobber
    this.chests = new Map();
    this.portals = new Portals(this);
    this.endFight = new EndFight(this);
    this.travelWait = 0;   // > 0: just came through a portal, waiting for the land around to load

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
    this.clickSeen = [true, true, true];   // per mouse button: has a tick seen it down since it was pressed?
    this.lateUp = [false, false, false];   // let go before that: let go after the next tick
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
    this.bw = null;    // the Bed Wars match, in that template's world
    this.net = null;   // NetHost while this world is open to LAN, NetClient while playing in a friend's world

    this.ui = new UI(this);
    this.touch = new TouchControls(this);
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
    if (this.bw) return 2;   // Bed Wars is always played at normal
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
      version: 1, gen: GEN_VERSION, id: SaveManager.newId(), name: name || '새로운 월드', seed, seedText: seedText || String(seed),
      mode, created: Date.now(), time: 0.03,
    };
    this.startWorld(data);
  }

  // a ready-made multiplayer game ('bedwars'): its own map, nothing of it is saved
  startTemplate(kind) {
    this.startWorld({
      version: 1, gen: GEN_VERSION, id: 'template-' + kind, name: '배드워즈', seed: 20131, seedText: kind, mode: 'survival', created: Date.now(), time: 0.22,
      template: kind, spawnAt: { x: 0, z: 0 },
    });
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
    // (worlds saved before deserts, mines and the new caves keep the land they were made with: gen 1)
    this.world = new World(data.seed, World.deserializeMods(data.mods), data.gen);
    if (data.template === 'bedwars') this.world.template = BedWarsMap.get();
    this.mobs = new MobManager(this);
    this.mobs.deserialize(data.mobs);
    this.vehicles = new VehicleManager(this);
    this.vehicles.load(data.vehicles);
    this.riding = null;   // the minecart or boat this player sits in
    this.attackTimer = 10; this.bowCharge = 0; this.gunCool = 0; this.gunClick = false; this.reloadGun = null; this.reloadT = 0; this.lowerShield(); this.shieldCool = 0; this.targetMob = null; this.targetPlayer = null;
    this.furnaces = new Map(Object.entries(data.furnaces || {}));
    this.chests = new Map(Object.entries(data.chests || {}));
    this.fluids.clear();
    this.portals.load(data.portals);
    this.endFight.load(data.end);
    this.portalPending = false; this.travelWait = 0; this.travelTo = null;
    this.world.onChange = (x, y, z, id) => {
      this.fluids.onChange(x, y, z);
      if (this.bw) { this.bw.onBlock(x, y, z, id); return; }
      if (!this.net || this.net.isHost) this.portals.onChange(x, y, z, id);
    };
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
    if (data.template === 'bedwars') { this.bw = new BedWars(this); this.inventory.lasting = true; }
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
    if (this.bw) { this.bw.dispose(); this.bw = null; }
    if (this.mobs) { this.mobs.dispose(); this.mobs = null; }
    if (this.vehicles) { this.vehicles.dispose(); this.vehicles = null; }
    this.riding = null;
    if (this.net) this.net.disposeProxies();
    this.ui.clearChat();
    this.particles.clear();
    this.bigParticles.clear();
    this.weather.clear();
    for (const f of this.flashes) { this.scene.remove(f.mesh); f.mesh.material.dispose(); }
    this.flashes = [];
    this.furnaces = new Map();
    this.chests = new Map();
    this.fluids.clear();
    this.portals.load(null);
    this.endFight.clear();
    this.ui.setBoss(null);
    this.travelWait = 0;
    this.dropHook();
    this.world = null;
  }

  disposeChunkMesh(c) {
    if (c.meshOpaque) { this.chunkGroup.remove(c.meshOpaque); c.meshOpaque.geometry.dispose(); c.meshOpaque = null; }
    if (c.meshTrans) { this.chunkGroup.remove(c.meshTrans); c.meshTrans.geometry.dispose(); c.meshTrans = null; }
  }

  buildSaveData() {
    const d = this.worldData;
    return {
      version: 1, gen: d.gen || 1, id: d.id, name: d.name, seed: d.seed, seedText: d.seedText, mode: this.mode, created: d.created,
      time: this.time, player: this.player.toJSON(), inventory: this.inventory.toJSON(), mods: this.world.serializeMods(),
      mobs: this.mobs.serialize(), furnaces: Object.fromEntries(this.furnaces), chests: Object.fromEntries(this.chests),
      lanPlayers: d.lanPlayers || {}, weather: this.weather.toJSON(), portals: this.portals.toJSON(), end: this.endFight.toJSON(),
      vehicles: this.vehicles.serialize(),
    };
  }

  // this player's name (tamed wolves remember their owner by it)
  localName() { return this.net ? this.net.name : this.ui.playerName(); }

  saveWorld(showMsg) {
    if (!this.world || this.state === 'loading') return false;
    if (this.bw) return true;   // a Bed Wars match isn't kept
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
      remote: true, name: w.world, seed: w.seed, seedText: w.seedText, gen: w.gen || 1, mode: w.mode, time: w.time, mods: w.mods,
      player: saved.player, inventory: saved.inventory, spawnAt: w.spawn, template: w.template,
    });
    if (this.bw) this.bw.applyState(w.bw);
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
    if (text.startsWith('/') && this.bw) this.ui.chatLine('배드워즈에서는 명령어를 쓸 수 없습니다', 'sys');
    else if (text.startsWith('/')) this.runCommand(text);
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
    if (mode === 'spectator') { this.dismount(false); p.flying = true; p.vel.y = 0; this.mouse.left = this.mouse.right = false; this.bowCharge = 0; this.hand.pull = 0; }
    else {
      if (was === 'spectator') p.unstick();          // don't end up inside a wall
      if (mode === 'survival') { p.flying = false; p.fallPeak = null; }
    }
    p.invuln = 0.5;
    this.breakProgress = 0; this.eatTimer = 0;
    this.ui.updateModeUI();
    if (!quiet) this.ui.toast(`게임 모드: ${MODE_NAMES[mode]}`);
  }

  cycleMode() { if (!this.bw) this.setMode(MODE_ORDER[(MODE_ORDER.indexOf(this.mode) + 1) % MODE_ORDER.length]); }

  // ---------- chat commands ----------
  // three coordinates as typed (~ = where the player is, ~5 = five further; x as the debug screen shows it) -> world coordinates
  parseXYZ(t) {
    const p = this.player, off = dimOrigin(p.pos.x);
    const base = [Math.floor(p.pos.x) - off, Math.floor(p.pos.y), Math.floor(p.pos.z)];
    if (t.length < 3) return null;
    const n = t.map((s, k) => (s.startsWith('~') ? base[k] + (s.length > 1 ? Number(s.slice(1)) : 0) : Number(s)));
    if (n.some(x => !Number.isFinite(x))) return null;
    return [Math.floor(n[0]) + off, Math.floor(n[1]), Math.floor(n[2])];
  }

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
        const what = (a[1] || (inNether(p.pos.x) ? 'fortress' : 'village')).toLowerCase();
        if (what === 'stronghold') {
          if (dimOf(p.pos.x) !== 'overworld') { say('유적은 오버월드에만 있습니다.'); return; }
          const s = this.world.strongholds.locate(Math.floor(p.pos.x), Math.floor(p.pos.z));
          say(s ? `가장 가까운 유적의 X더 포탈 방: X ${s.x}, Y ${s.y}, Z ${s.z} (약 ${s.dist}블록)  /tp ${s.entry.x} ${s.entry.y} ${s.entry.z}` : '가까운 곳에 유적이 없습니다.');
          return;
        }
        if (what === 'fortress') {
          if (!inNether(p.pos.x)) { say('X더 요새는 X더에서만 찾을 수 있습니다.'); return; }
          const f = this.world.nether.locateFortress(Math.floor(p.pos.x), Math.floor(p.pos.z));
          say(f ? `가장 가까운 X더 요새: X ${shownX(f.x)}, Z ${f.z} (약 ${f.dist}블록)  /tp ${shownX(f.x)} ${f.y} ${f.z}` : '가까운 곳에 X더 요새가 없습니다.');
          return;
        }
        if (what === 'temple' || what === 'mineshaft') {
          if (!hasWeather(p.pos.x)) { say(what === 'temple' ? '사막 신전은 오버월드에만 있습니다.' : '폐광은 오버월드에만 있습니다.'); return; }
          if (this.world.gen < 2) { say('이 월드는 사막·폐광이 생기기 전에 만들어졌습니다. 새 월드에서 찾아보세요.'); return; }
          if (what === 'temple') {
            const t = this.world.deserts.locate(Math.floor(p.pos.x), Math.floor(p.pos.z));
            say(t ? `가장 가까운 사막 신전: X ${t.x}, Z ${t.z} (약 ${t.dist}블록)  /tp ${t.entry.x} ${t.entry.y} ${t.entry.z}` : '가까운 곳에 사막 신전이 없습니다.');
          } else {
            const m = this.world.mineshafts.locate(Math.floor(p.pos.x), Math.floor(p.pos.z));
            say(m ? `가장 가까운 폐광의 중앙 홀: X ${m.x}, Y ${m.y}, Z ${m.z} (약 ${m.dist}블록)  /tp ${m.x} ${m.y} ${m.z}` : '가까운 곳에 폐광이 없습니다.');
          }
          return;
        }
        if (what !== 'village') { say('사용법: /locate village | stronghold | fortress | temple | mineshaft'); return; }
        if (inNether(p.pos.x)) { say('X더에는 마을이 없습니다.'); return; }
        if (inEnd(p.pos.x)) { say('X드에는 마을이 없습니다.'); return; }
        const v = this.world.villages.locate(Math.floor(p.pos.x), Math.floor(p.pos.z));
        say(v ? `가장 가까운 마을: X ${v.x}, Z ${v.z} (약 ${v.dist}블록)  /tp ${v.x} ${v.y + 1} ${v.z - 6}` : '가까운 곳에 마을이 없습니다.');
        return;
      }
      case 'tp': {
        // "~" is where the player is now, "~5" five blocks further
        // in the Nether and the End, x counts from the dimension's own origin (as the debug screen shows it)
        const off = dimOrigin(p.pos.x), range = dimRange(p.pos.x);
        const base = [Math.floor(p.pos.x) - off, Math.floor(p.pos.y), Math.floor(p.pos.z)];
        const n = a.slice(1, 4).map((s, k) => (s.startsWith('~') ? base[k] + (s.length > 1 ? Number(s.slice(1)) : 0) : Number(s)));
        if (n.length < 3 || n.some(x => !Number.isFinite(x))) { say('사용법: /tp x y z  (~ = 지금 위치)'); return; }
        const tx = clamp(n[0] + off, range[0], range[1]);
        p.pos.set(tx + 0.5, clamp(n[1], 1, CH + 20), n[2] + 0.5);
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
      case 'xp': {
        const n = parseInt(a[1], 10);
        if (!(n > 0 && n <= 1000)) { say('사용법: /xp <레벨>  (예: /xp 30)'); return; }
        p.xpLevel += n;
        Sound.levelUp();
        say(`경험치 ${n}레벨을 얻었습니다 (지금 ${p.xpLevel}레벨)`);
        return;
      }
      case 'fill': {
        const A = this.parseXYZ(a.slice(1, 4)), Bp = this.parseXYZ(a.slice(4, 7));
        const id = codeMap().get((a[7] || '').toLowerCase());
        if (!A || !Bp || a.length < 8 || id === undefined || (id > 0 && !BLOCKS[id])) { say('사용법: /fill x1 y1 z1 x2 y2 z2 <블록>  (~ = 지금 위치)'); return; }
        const lo = A.map((v, k) => Math.min(v, Bp[k])), hi = A.map((v, k) => Math.max(v, Bp[k]));
        lo[1] = Math.max(0, lo[1]); hi[1] = Math.min(CH - 1, hi[1]);
        const vol = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1);
        if (vol <= 0) { say('범위가 월드 높이를 벗어났습니다.'); return; }
        if (vol > 32768) { say(`한 번에 32768칸까지만 채울 수 있습니다 (지금 ${vol}칸).`); return; }
        let n = 0;
        for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) if (this.world.setBlockAnywhere(x, y, z, id)) n++;
        say(`${n}칸을 ${id === 0 ? '공기' : ITEMS[id].name}(으)로 채웠습니다`);
        return;
      }
      case 'give': {
        const id = codeMap().get((a[1] || '').toLowerCase());
        const n = a[2] === undefined ? 1 : parseInt(a[2], 10);
        if (!id || !ITEMS[id] || !(n >= 1 && n <= 2304)) { say('사용법: /give <아이템코드> [개수]  (예: /give diamond 16)'); return; }
        const left = this.inventory.add(id, n);
        say(`${ITEMS[id].name} ${n - left}개를 받았습니다` + (left ? ` (가방이 가득 차 ${left}개는 못 받음)` : ''));
        return;
      }
      case 'enchant': {
        const key = (a[1] || '').toLowerCase(), d = ENCH[key], h = this.inventory.held;
        if (!h) { say('오른손에 마법을 부여할 도구를 들고 있어야 합니다.'); return; }
        if (!d) { say('사용법: /enchant <마법코드> [레벨]  (Tab으로 들고 있는 도구에 가능한 마법 보기)'); return; }
        if (!enchApplies(key, h.id)) { say(`${ITEMS[h.id].name}에는 ${d.name} 마법을 부여할 수 없습니다.`); return; }
        const lvl = a[2] === undefined ? d.max : parseInt(a[2], 10);
        if (!(lvl >= 1 && lvl <= d.max)) { say(`${d.name}은(는) 1~${d.max}레벨까지 가능합니다.`); return; }
        const have = Object.assign({}, h.ench || {}); delete have[key];
        if (!enchCompatible(key, have)) { say(`${d.name}은(는) 이미 붙은 마법과 함께 쓸 수 없습니다.`); return; }
        h.ench = Object.assign(have, { [key]: lvl });
        say(`${ITEMS[h.id].name}에 ${enchText(key, lvl)} 마법을 부여했습니다`);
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
    if (this.bw && this.bw.host) extra.push([-4, 0], [0, 0], [3, 0], [0, -3], [0, 2]);   // the whole arena: its forges never stop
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
    if (this.bw) this.bw.loaded();
    this.state = 'playing';
    this.ui.show(null);
    this.ui.showHUD();
    this.ui.updateHotbar();
    this.hand.setItem(this.inventory.held ? this.inventory.held.id : 0);
    if (this.bw) this.ui.bw.entered(); else this.requestLock();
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
    // in touch mode (a tablet without a mouse) the game has the input without pointer lock
    if (this.noLock || this.touch.on) { this.locked = true; this.ui.clickToPlay(false); return; }
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => this.ui.clickToPlay(true));
    } catch (e) { this.ui.clickToPlay(true); }
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.mouse.left = this.mouse.right = this.gunClick = false;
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

  // kind: null (own inventory: 2x2 grid, or the item list in creative), 'table' (3x3 grid), 'furnace' / 'chest' (pos = block),
  // 'enchant' (pos = enchanting table), 'trade' (obj = { mob, data } of a villager)
  // obj: a LAN friend gets a furnace's or chest's contents (or a villager's offers) from the host first
  openInventory(kind, pos, obj) {
    if (this.state !== 'playing') return false;
    let data = null;
    if (kind === 'furnace' || kind === 'chest') {
      if (this.net && this.net.isClient && !obj) { this.net.requestContainer(pos); return false; }
      if (this.net && this.net.isHost && this.net.locks.has(pos.x + ',' + pos.y + ',' + pos.z)) { this.ui.toast('다른 플레이어가 쓰고 있습니다'); return false; }
      data = obj || (kind === 'furnace' ? this.getFurnace(pos.x, pos.y, pos.z) : this.getChest(pos.x, pos.y, pos.z));
      if (kind === 'chest') Sound.chest(true, pos.x + 0.5, pos.y + 0.5, pos.z + 0.5);
    } else if (kind === 'enchant') data = { pos, shelves: countBookshelves(this.world, pos.x, pos.y, pos.z) };
    else if (kind === 'trade') data = obj;
    this.state = 'inventory';
    this.mouse.left = this.mouse.right = false;
    this.keys = {};
    this.bowCharge = 0; this.hand.pull = 0; this.gunClick = false;
    this.ui.openInventory(kind, data, pos);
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
    if (this.bw) { this.bw.died(cause); return; }
    if (this.state === 'inventory') this.ui.closeInventory();
    if (this.state === 'chat') this.ui.showChatInput(false);
    if (this.net) this.net.onLocalDeath(cause);
    this.dismount(false, true);
    this.player.sleep = null;
    this.dropHook();
    this.state = 'dead';
    Sound.death();
    const p = this.player.pos;
    for (const s of [...this.inventory.slots, ...this.inventory.armor, this.inventory.offhand]) {
      if (s) this.spawnItem(s, p.x, p.y + 1, p.z, (Math.random() - 0.5) * 6, 3 + Math.random() * 3, (Math.random() - 0.5) * 6);
    }
    this.inventory.clear();
    // experience is dropped as orbs (7 per level, up to 100)
    if (this.mode === 'survival') this.spawnOrbs(p.x, p.y + 0.5, p.z, this.player.deathXP);
    this.mouse.left = this.mouse.right = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.showDeath(cause);
  }

  respawn() {
    const p = this.player, bed = p.bed;
    p.respawn();
    p.bed = bed;
    // back at the bed when it's still there (and has room beside it)
    if (bed) {
      const b = this.world.getBlock(bed[0], bed[1], bed[2]);
      const spot = b > 0 && BLOCKS[b].bed ? this.bedSpot(bed[0], bed[1], bed[2]) : b < 0 ? { x: bed[0] + 0.5, y: bed[1] + 0.6, z: bed[2] + 0.5 } : null;
      if (spot) p.pos.set(spot.x, spot.y, spot.z);
      else { p.bed = null; this.ui.toast('침대가 없거나 막혀 있어서 처음 장소에서 다시 시작합니다'); }
    }
    this.state = 'playing';
    this.ui.show(null);
    this.requestLock();
  }

  // ---------- beds and sleeping ----------
  // a free spot to stand next to a bed (either half), or on top of it
  bedSpot(x, y, z) {
    const w = this.world, b = w.getBlock(x, y, z), d = BLOCKS[b];
    const cells = [[x, z]];
    if (d && d.bed) { const [dx, dz] = FACE_DIRS[d.facing]; cells.push(d.bed.head ? [x - dx, z - dz] : [x + dx, z + dz]); }
    for (const [cx, cz] of cells) for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      if (!ox && !oz) continue;
      for (const yy of [y, y + 1, y - 1]) {
        if (PF.standable(w, cx + ox, yy, cz + oz, 2) && !isWater(w.getBlock(cx + ox, yy, cz + oz))) return { x: cx + ox + 0.5, y: yy, z: cz + oz + 0.5 };
      }
    }
    return PF.clear(w, x, y + 1, z, 2) ? { x: x + 0.5, y: y + 9 / 16, z: z + 0.5 } : null;
  }

  // can a player sleep now? (at night, or in a thunderstorm, like the original)
  get canSleep() { return (this.time > 0.52 && this.time < 0.98) || this.weather.thunderTarget > 0; }

  useBed(hit) {
    const w = this.world, d = BLOCKS[hit.id], p = this.player;
    const [dx, dz] = FACE_DIRS[d.facing];
    const hx = d.bed.head ? hit.x : hit.x + dx, hz = d.bed.head ? hit.z : hit.z + dz;
    // in the Nether and the End a bed blows up (like the original)
    if (!hasWeather(hit.x)) {
      this.hand.doSwing();
      if (this.net && this.net.isClient) this.net.send({ t: 'bedboom', x: hit.x, y: hit.y, z: hit.z });
      else this.bedBoom(hit.x, hit.y, hit.z);
      return true;
    }
    const isNew = !p.bed || p.bed[0] !== hx || p.bed[1] !== hit.y || p.bed[2] !== hz;
    p.bed = [hx, hit.y, hz];
    if (this.mode !== 'survival' && this.mode !== 'creative') return true;
    if (!this.canSleep) { this.ui.toast(isNew ? '리스폰 지점을 설정했습니다 · 밤이나 뇌우 때만 잘 수 있습니다' : '밤이나 뇌우 때만 잘 수 있습니다'); return true; }
    if (this.mode === 'survival' && this.mobs.nearest(new THREE.Vector3(hx + 0.5, hit.y, hz + 0.5), m => m.def.hostile && Math.abs(m.pos.y - hit.y) < 5, 8)) {
      this.ui.toast('주변에 몬스터가 있어서 잘 수 없습니다');
      return true;
    }
    // lie down on the bed, head on the pillow
    const fx = (hit.x + hx) / 2 + 0.5, fz = (hit.z + hz) / 2 + 0.5;
    p.sleep = { x: fx, y: hit.y + 9 / 16, z: fz, t: 0, yaw: Math.atan2(dx, dz) };
    p.pos.set(fx, hit.y + 9 / 16, fz); p.vel.set(0, 0, 0);
    this.dropHook();
    this.ui.toast(isNew ? '리스폰 지점을 설정했습니다 · 잠자는 중... (움직이면 일어납니다)' : '잠자는 중... (움직이면 일어납니다)');
    return true;
  }

  bedBoom(x, y, z) {
    const w = this.world, b = w.getBlock(x, y, z), d = BLOCKS[b];
    if (!(b > 0 && d.bed) || hasWeather(x)) return;
    const [dx, dz] = FACE_DIRS[d.facing], ox = d.bed.head ? -dx : dx, oz = d.bed.head ? -dz : dz;
    if (BLOCKS[w.getBlock(x + ox, y, z + oz)] && BLOCKS[w.getBlock(x + ox, y, z + oz)].bed) w.setBlock(x + ox, y, z + oz, B.AIR);
    w.setBlock(x, y, z, B.AIR);
    explode(this, x + 0.5 + ox / 2, y + 0.5, z + 0.5 + oz / 2, 5, 'bed', { fire: true });
  }

  // get out of bed (beside it)
  wake() {
    const p = this.player, s = p.sleep;
    if (!s) return;
    p.sleep = null;
    const bed = p.bed;
    const spot = bed ? this.bedSpot(bed[0], bed[1], bed[2]) : null;
    if (spot) p.pos.set(spot.x, spot.y, spot.z); else p.pos.y = s.y + 0.5;
    p.vel.set(0, 0, 0); p.fallPeak = null;
  }

  // everyone (not watching as a spectator) asleep for a moment: morning comes and the weather clears
  checkSleepers() {
    if (this.net && this.net.isClient) return;
    // (players in the Nether or the End don't count: there is no night there)
    const players = this.allPlayers().filter(pl => hasWeather(pl.pos.x) && (pl === this.player ? this.mode !== 'spectator' && this.state !== 'dead' : pl.mode !== 'spectator' && pl.alivePlayer));
    if (!players.length) return;
    const asleep = pl => (pl === this.player ? pl.sleep && pl.sleep.t >= 2.5 : pl.sleeping && performance.now() - pl.sleepSince >= 2500);
    if (!players.every(asleep)) return;
    this.time = 0.005;
    if (this.weather.rainTarget || this.weather.thunderTarget) this.weather.set('clear');
    this.wake();
    if (this.net && this.net.isHost) this.net.broadcast({ t: 'wake' });
    this.ui.chatLine('아침이 밝았습니다', 'sys');
  }

  // ---------- chests (block entities) ----------
  // a chest the world made (dungeon, blacksmith) fills with loot the first time it is opened or broken
  getChest(x, y, z) {
    const k = x + ',' + y + ',' + z;
    let c = this.chests.get(k);
    if (!c) {
      const natural = this.world.isNatural(x, y, z);
      const over = !inNether(x) && !inEnd(x), w = this.world;
      const sh = over ? w.strongholds.pieceAt(x, y, z) : null;
      const temple = over && !sh ? w.deserts.templeAt(x, z) : null;
      const kind = inNether(x) ? 'fortress' : sh ? (sh.kind === 'library' ? 'library' : 'stronghold')
        : temple && y < temple.G ? 'desert_temple' : over && w.mineshafts.pieceAt(x, y, z) ? 'mineshaft' : w.villages.at(x, z) ? 'village' : 'dungeon';
      c = { slots: natural ? chestLoot(kind, mulberry32(hash3i(this.world.seed, x, y * 31 + 7, z))) : new Array(27).fill(null) };
      this.chests.set(k, c);
    }
    return c;
  }

  removeChest(x, y, z) {
    const k = x + ',' + y + ',' + z;
    const c = this.chests.get(k) || (this.world.isNatural(x, y, z) ? this.getChest(x, y, z) : null);
    if (!c) return;
    this.chests.delete(k);
    if (this.net && this.net.isHost) this.net.containerRemoved(k);
    if (this.state === 'inventory' && this.ui.chest === c) this.closeInventory();
    for (const s of c.slots) if (s) this.spawnItem(s, x + 0.5, y + 0.5, z + 0.5);
  }

  // a container block (furnace, chest) is going away: its contents spill out
  removeContainer(x, y, z, id) {
    if (id === B.FURNACE || id === B.FURNACE_LIT) this.removeFurnace(x, y, z);
    else if (id > 0 && BLOCKS[id].container === 'chest') this.removeChest(x, y, z);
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
    if (this.net && this.net.isHost) this.net.containerRemoved(k);
    if (this.state === 'inventory' && this.ui.furnace === f) this.closeInventory();
    for (const s of [f.input, f.fuel, f.output]) if (s) this.spawnItem(s, x + 0.5, y + 0.5, z + 0.5);
  }

  // taking smelted items out of a furnace gives the experience they earned
  collectFurnaceXP(f) {
    const xp = f.xp || 0;
    f.xp = 0;
    const n = Math.floor(xp) + (Math.random() < xp % 1 ? 1 : 0);
    if (n > 0) this.gainXP(n);
  }

  // ---------- experience ----------
  // spawn orbs worth n experience (a LAN friend asks the host to)
  spawnOrbs(x, y, z, n) {
    n = Math.floor(n);
    if (n <= 0 || this.bw) return;
    if (this.net && this.net.isClient) { this.net.send({ t: 'orbs', x: r2(x), y: r2(y), z: r2(z), n: Math.min(n, 2000) }); return; }
    for (const v of splitXP(n)) this.entities.push(new XPOrb(this, x, y, z, v));
  }

  // this player picked up experience: mending repairs worn or held gear first (2 durability per point)
  gainXP(n) {
    const inv = this.inventory, p = this.player;
    const menders = [inv.held, inv.offhand, ...inv.armor].filter(s => s && enchLevel(s, 'mending') && s.dur !== undefined && s.dur < toolDur(s.id));
    if (menders.length) {
      const s = menders[Math.floor(Math.random() * menders.length)], full = toolDur(s.id);
      const fix = Math.min(n * 2, full - s.dur);
      s.dur += fix; n -= Math.ceil(fix / 2);
      inv.changed();
    }
    const lvl = p.xpLevel;
    if (n > 0) p.addXP(n);
    if (p.xpLevel > lvl && p.xpLevel % 5 === 0) Sound.levelUp(); else Sound.orb();
  }

  // ---------- effects everyone sees (sent to LAN friends by the host) ----------
  worldFx(kind, x, y, z) {
    playWorldFx(this, kind, x, y, z);
    if (this.net && this.net.isHost) this.net.fx([kind, r2(x), r2(y), r2(z)]);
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
    const id = this.world.getBlock(x, y, z);
    this.world.setBlock(x, y, z, B.AIR);
    this.onBlockRemoved(x, y, z, false);
    const t = new PrimedTNT(this, x + 0.5, y, z + 0.5, fuse === undefined ? 4 : fuse, id);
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
      if (this.touch.on) return;   // touch mode doesn't use pointer lock (it was let go when touch mode began)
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
    window.addEventListener('keyup', e => { this.keys[e.code] = false; if (e.code === 'KeyW') this.wSprint = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.wSprint = false; this.mouse.left = this.mouse.right = false; });
    // in touch mode mouse events are only the browser's copies of taps (a real mouse button turns touch mode off first)
    this.canvas.addEventListener('mousedown', e => { if (!this.touch.on) this.onMouseDown(e); });
    window.addEventListener('mouseup', e => { if (!this.touch.on) this.releaseMouse(e.button); });
    window.addEventListener('mousemove', e => {
      if (this.state !== 'playing' || !this.locked || this.noLock || this.touch.on) return;
      const s = 0.0022 * this.settings.sensitivity * this.lookScale;
      this.player.yaw -= e.movementX * s;
      this.player.pitch = clamp(this.player.pitch - e.movementY * s, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    });
    window.addEventListener('wheel', e => {
      if (this.state !== 'playing') return;
      const d = Math.sign(e.deltaY);
      this.selectSlot((this.inventory.selected + d + 9) % 9);
    }, { passive: true });
    window.addEventListener('contextmenu', e => e.preventDefault());
    // a phone's app that isn't in front can be closed at any moment without a word: save, and wait in the pause menu
    // (with a mouse, losing pointer lock does that)
    document.addEventListener('visibilitychange', () => {
      if (!this.touch.on) return;
      Sound.hush(document.hidden);
      if (!document.hidden) return;
      if (this.state === 'playing') this.pause(); else if (this.world) this.saveWorld(false);
    });
    window.addEventListener('beforeunload', e => {
      if (!this.world || this.state === 'loading' || this.state === 'title') return;
      this.saveWorld(false);
      // in a world, closing the tab (a stray X or Ctrl+W) or reloading asks first; the browser shows its own
      // "leave this site?" box (it doesn't allow a page's own wording). Not when driven by tests (?nolock).
      if (this.noLock) return;
      e.preventDefault();
      e.returnValue = '';
    });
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
      if (code === 'KeyW') {   // W twice quickly: sprint (or fly fast) until W is let go
        const now = performance.now();
        if (now - (this.lastWTap || 0) < 300) this.wSprint = true;
        this.lastWTap = now;
      }
      const spec = this.mode === 'spectator';
      if ((code === 'ShiftLeft' || code === 'ShiftRight') && this.riding) this.dismount(false);
      if (code.startsWith('Digit')) { const n = +code.slice(5); if (n >= 1 && n <= 9) this.selectSlot(n - 1); }
      else if (code === 'KeyE') { if (!spec) this.openInventory(null); }
      else if (code === 'KeyQ') { if (!spec) this.dropHeld(e.ctrlKey); }
      else if (code === 'KeyG') this.cycleMode();
      else if (code === 'KeyB' && this.bw) this.ui.bw.openLobby();
      else if (code === 'F3') this.ui.toggleDebug();
      else if (code === 'KeyT' || code === 'Enter') { e.preventDefault(); this.openChat(); }
      else if (code === 'Slash' || code === 'NumpadDivide') { e.preventDefault(); this.openChat('/'); }
      else if (code === 'KeyF') { if (this.mode === 'creative') this.toggleFly(); else if (!spec) this.swapShield(); }
      else if (code === 'Space') this.tapJump();
      else if (code === 'Escape' && (!this.locked || this.noLock || this.touch.on)) this.pause();
    } else if (st === 'chat') {
      if (code === 'Escape') this.closeChat('');   // chat box lost focus
    } else if (st === 'inventory') {
      if (code === 'KeyE' || code === 'Escape') this.closeInventory();
      else if (code === 'KeyF' && !e.repeat) this.ui.swapHovered();
    } else if (st === 'paused') {
      if (code === 'Escape' && !this.ui.isSettingsOpen()) this.resume();
    }
  }

  onMouseDown(e) {
    if (this.state === 'chat') { this.closeChat(''); return; }
    if (this.state !== 'playing') return;
    if (!this.locked) { this.requestLock(); return; }
    if (e.button === 1) e.preventDefault();
    this.pressMouse(e.button);
  }

  // a mouse button pressed (0 left, 1 middle, 2 right), by the mouse or by the touch buttons
  pressMouse(button) {
    Sound.init();
    if (this.mode === 'spectator') return;   // spectators only watch
    if (button === 0 && this.shieldUp) return;   // no hitting or digging from behind a raised shield
    this.clickSeen[button] = false;
    this.lateUp[button] = false;
    if (button === 0 && this.holdingGun) this.gunClick = true;   // fires at the next tick: a pistol doesn't hit or dig
    else if (button === 0) {
      this.mouse.left = true;
      this.hand.doSwing();
      if (this.hitFireball()) { this.mouse.left = false; return; }
      if (this.targetPlayer) { this.attackPlayer(this.targetPlayer); this.mouse.left = false; return; }
      if (this.targetMob) { this.attackMob(this.targetMob); this.mouse.left = false; return; }
      if (this.targetVehicle) { this.hitVehicle(this.targetVehicle); this.mouse.left = false; return; }
      // hit in survival, the dragon egg teleports away (like the original)
      if (this.target && this.target.id === B.DRAGON_EGG && this.mode === 'survival') { this.teleportEgg(this.target); this.mouse.left = false; return; }
      this.attackTimer = 0;
      if (!this.target) Sound.swing();
      if (this.mode === 'creative') this.breakCooldown = 0;
    } else if (button === 2) {
      this.mouse.right = true;
      this.placeCooldown = 0;
    } else if (button === 1) this.pickBlock();
  }

  releaseMouse(button) {
    // a click quicker than a frame (a short tap) still counts: the button is let go once a tick has seen it down
    if (!this.clickSeen[button] && this.state === 'playing') { this.lateUp[button] = true; return; }
    this.lateUp[button] = false;
    if (button === 0) this.mouse.left = false;
    if (button === 2) { this.mouse.right = false; this.eatTimer = 0; if (this.bowCharge > 0) this.releaseBow(); }
  }

  // jump pressed (the key or the touch button): twice quickly in creative turns flying on and off
  tapJump() {
    if (this.mode !== 'creative') return;
    const now = performance.now();
    if (now - this.lastSpace < 300) { this.toggleFly(); this.lastSpace = 0; } else this.lastSpace = now;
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
    if (this.bw && this.bw.bound(s.id)) { this.ui.toast('버릴 수 없는 아이템입니다'); return; }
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
    const st = { id: stack.id, count: stack.count, dur: stack.dur };
    if (stack.ench) st.ench = stack.ench;
    if (stack.ammo) st.ammo = stack.ammo;
    const e = new ItemEntity(this, st, x, y, z, vx, vy, vz);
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
    const eff = enchLevel(this.inventory.held, 'efficiency');
    let speed = correct ? tool.speed + (eff ? eff * eff + 1 : 0) : 1;
    if (def.web && tool && (tool.type === 'sword' || tool.type === 'shears')) speed = 15;   // a blade cuts a cobweb
    let t = def.hardness * (this.canHarvest(def, tool) ? 1.5 : 5) / speed;
    if (this.player.headInWater) t *= 3;
    if (this.bw) t /= this.bw.digFactor;
    return Math.max(0.05, t);
  }

  dropsFor(id, explosion) {
    const def = BLOCKS[id];
    const tool = explosion ? null : this.heldTool();
    const held = explosion ? null : this.inventory.held;
    if (tool && tool.type === 'shears' && (id === B.LEAVES || id === B.TALL_GRASS || id === B.DEAD_BUSH)) return [[id, 1]];
    // silk touch keeps the block itself
    if (def.silk && enchLevel(held, 'silk_touch')) return [[id === B.FURNACE_LIT ? B.FURNACE : id, 1]];
    if (def.bed) return def.bed.head ? [] : [[I.BED, 1]];
    if (def.spawner) return [];
    // a cobweb: kept with shears, string with a sword, nothing otherwise
    if (def.web) return tool && tool.type === 'shears' ? [[B.COBWEB, 1]] : tool && tool.type === 'sword' ? [[I.STRING, 1]] : [];
    if (id === B.CHORUS_PLANT) return Math.random() < 0.5 ? [[I.CHORUS_FRUIT, 1]] : [];
    const fortune = enchLevel(held, 'fortune');
    if (id === B.GRAVEL && Math.random() < [0.1, 0.14, 0.25, 1][Math.min(3, fortune)]) return [[I.FLINT, 1]];
    if (def.dropN || def.fortune) {
      let n = def.dropN ? rnd(def.dropN[0], def.dropN[1]) : 1;
      if (fortune && def.fortune) n *= Math.max(0, rnd(0, fortune + 1) - 1) + 1;   // the original's fortune bonus
      return n > 0 ? [[def.drop, n]] : [];
    }
    if (id === B.TALL_GRASS) return Math.random() < 0.125 ? [[I.SEEDS, 1]] : [];
    if (def.crop) {
      const c = def.crop, ripe = c.stage === 3;
      if (c.base === B.WHEAT0) return ripe ? [[I.WHEAT, 1], [I.SEEDS, rnd(1, 3)]] : [[I.SEEDS, 1]];
      return [[c.seed, ripe ? rnd(2, 4) : 1]];
    }
    if (def.door) return def.door.top ? [] : [[I.OAK_DOOR, 1]];
    if (id === B.LEAVES) {
      const out = [];
      if (Math.random() < 0.08 + fortune * 0.02) out.push([I.APPLE, 1]);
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
    // a bed goes as a whole, from its foot
    if (BLOCKS[hit.id].bed) {
      const bd = BLOCKS[hit.id], [dx, dz] = FACE_DIRS[bd.facing];
      const ox = bd.bed.head ? -dx : dx, oz = bd.bed.head ? -dz : dz, other = this.world.getBlock(hit.x + ox, hit.y, hit.z + oz);
      if (other > 0 && BLOCKS[other].bed) {
        this.world.setBlock(hit.x + ox, hit.y, hit.z + oz, B.AIR);
        if (bd.bed.head) hit = Object.assign({}, hit, { x: hit.x + ox, z: hit.z + oz, id: other });
      }
    }
    const { x, y, z, id } = hit;
    const def = BLOCKS[id];
    // punching a fire puts it out
    if (def.fire) { this.world.setBlock(x, y, z, B.AIR); Sound.extinguish(x + 0.5, y + 0.5, z + 0.5); return; }
    this.removeContainer(x, y, z, id);
    this.world.setBlock(x, y, z, B.AIR);
    const br = lightBrightness(this.world, x + 0.5, y + 0.5, z + 0.5, this.sky.daylight);
    this.particles.burst(id, x, y, z, B_RENDER[id] === R_CUBE ? 26 : 10, br);
    Sound.break(def.mat);
    if (def.chorus) this.collapseChorus(x, y, z, survival);
    if (survival) {
      const tool = this.heldTool();
      if (this.canHarvest(def, tool)) {
        for (const [did, n] of this.dropsFor(id)) this.spawnItem({ id: did, count: n }, x + 0.5, y + 0.4, z + 0.5);
        // ores (unless silk-touched) and spawners give experience
        if (def.xp && !(def.silk && enchLevel(this.inventory.held, 'silk_touch'))) this.spawnOrbs(x + 0.5, y + 0.5, z + 0.5, rnd(def.xp[0], def.xp[1]));
      }
      if (tool && def.hardness > 0 && tool.type !== 'bow' && tool.type !== 'rod') {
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
    const above = w.getBlock(x, y + 1, z);
    if (above > 0 && BLOCKS[above].needsSupport) {
      w.setBlock(x, y + 1, z, B.AIR);
      if (survival) for (const [did, n] of this.dropsFor(above, true)) this.spawnItem({ id: did, count: n }, x + 0.5, y + 1.3, z + 0.5);
      this.particles.burst(above, x, y + 1, z, 8, 1);
      this.onBlockRemoved(x, y + 1, z, survival, depth + 1);
    } else if (above > 0 && BLOCKS[above].falls) {
      this.fallBlock(x, y + 1, z, survival, depth + 1);
    }
    // torches (and ladders) on the sides of the removed block fall off
    for (let f = 0; f < 4; f++) {
      const tx = x - FACE_DIRS[f][0], tz = z - FACE_DIRS[f][1];
      const b = w.getBlock(tx, y, tz), id = b === B.WALL_TORCH + f ? B.TORCH : b === B.LADDER + f ? B.LADDER : 0;
      if (!id) continue;
      w.setBlock(tx, y, tz, B.AIR);
      if (survival) this.spawnItem({ id, count: 1 }, tx + 0.5, y + 0.4, tz + 0.5);
      this.particles.burst(id, tx, y, tz, 5, 1);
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
    // landing on a torch (or anything else that isn't a full block) it breaks and drops as an item, like the original
    const under = w.getBlock(x, land - 1, z);
    if (under > 0 && !B_SOLID[under] && !B_LIQ[under]) this.spawnItem({ id, count: 1 }, x + 0.5, land + 0.2, z + 0.5);
    else w.setBlock(x, land, z, id);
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

  // seeds, carrots and potatoes go onto farmland, nether wart onto soul sand
  plant(hit, held) {
    const w = this.world, soil = ITEMS[held.id].plant === B.NETHER_WART0 ? B.SOUL_SAND : B.FARMLAND;
    if (hit.id !== soil || hit.ny !== 1 || w.getBlock(hit.x, hit.y + 1, hit.z) !== B.AIR) return false;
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

  // a block that does something when right-clicked (whatever is held)
  isInteractive(id) {
    const d = BLOCKS[id];
    return id === B.CRAFTING_TABLE || id === B.FURNACE || id === B.FURNACE_LIT || id === B.ENCHANT_TABLE || B_DOOR[id] || (!!d.bed && !this.bw) || d.container === 'chest' || id === B.DRAGON_EGG ||
      !!(d.rail && d.rail.powered);
  }

  tryPlace() {
    const hit = this.target;
    const w = this.world, p = this.player;
    const held0 = this.inventory.held;
    if (held0 && (held0.id === I.BUCKET || held0.id === I.WATER_BUCKET || held0.id === I.LAVA_BUCKET) && !(hit && this.isInteractive(hit.id))) return this.useBucket(held0);
    // a minecart goes on a rail (a powered one too), a boat on water or the ground
    if (held0 && ITEMS[held0.id].vehicle && !(hit && this.isInteractive(hit.id) && !railOf(hit.id))) return this.placeVehicle(held0);
    if (!hit) return false;
    if (hit.id === B.CRAFTING_TABLE) { this.openInventory('table'); return true; }
    if (hit.id === B.FURNACE || hit.id === B.FURNACE_LIT) { this.openInventory('furnace', hit); return true; }
    if (BLOCKS[hit.id].container === 'chest') { this.openInventory('chest', hit); return true; }
    if (hit.id === B.ENCHANT_TABLE) { this.openInventory('enchant', hit); return true; }
    if (BLOCKS[hit.id].bed && !this.bw) return this.useBed(hit);
    if (hit.id === B.DRAGON_EGG) { this.teleportEgg(hit); return true; }
    if (B_DOOR[hit.id]) {
      const open = !BLOCKS[hit.id].door.open;
      if (w.setDoor(hit.x, hit.y, hit.z, open)) { Sound.door(open, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5); this.hand.doSwing(); }
      return true;
    }
    // a powered rail switches on and off
    if (togglePoweredRail(w, hit.x, hit.y, hit.z)) { Sound.click(); this.hand.doSwing(); return true; }
    const held = this.inventory.held;
    const hd = held && ITEMS[held.id];
    if (hd && hd.armor) return this.equipHeld();
    if (hd && hd.egg) return this.useSpawnEgg(hit, held);
    if (hd && hd.tool && hd.tool.type === 'hoe') return this.useHoe(hit);
    if (hd && hd.plant && (hit.id === B.FARMLAND || hit.id === B.SOUL_SAND)) return this.plant(hit, held);
    if (held && held.id === I.OAK_DOOR) return this.placeDoor(hit);
    if (held && held.id === I.BED) return this.placeBed(hit);
    if (held && (held.id === I.FLINT_AND_STEEL || held.id === I.FIRE_CHARGE)) return this.useIgniter(hit, held);
    if (held && held.id === I.BONE_MEAL) return this.useBoneMeal(hit);
    if (held && held.id === I.END_CRYSTAL) return this.placeCrystal(hit);
    if (!held || !isBlockId(held.id)) return false;
    let px = hit.x, py = hit.y, pz = hit.z;
    if (!BLOCKS[hit.id].replaceable) { px += hit.nx; py += hit.ny; pz += hit.nz; }
    if (py < 1 || py >= CH) return false;
    const cur = w.getBlock(px, py, pz);
    if (cur < 0 || !this.isReplaceable(cur)) return false;
    let id = held.id;
    // stairs face away from the player, a chest towards them; a torch on the side of a block hangs on the wall
    if (B_RENDER[id] === R_STAIRS) id += this.lookFacing();
    if (id === B.CHEST) id += (this.lookFacing() + 2) & 3;
    // an X더 포탈 틀 faces the player (its portal goes on that side)
    if (id === B.END_FRAME) id += (this.lookFacing() + 2) & 3;
    // a rail starts off running the way the player looks; once laid it joins up with the rails around it
    const newRail = railOf(id);
    if (newRail) id = railShapeId(newRail.powered, newRail.on, this.lookFacing(), oppFace(this.lookFacing()), -1);
    // a cactus grows on sand or more cactus, with nothing solid beside it
    if (id === B.CACTUS) {
      const below = w.getBlock(px, py - 1, pz);
      if (below !== B.SAND && below !== B.CACTUS) return false;
      if (DIRS4.some(([dx, dz]) => { const n = w.getBlock(px + dx, py, pz + dz); return n > 0 && B_SOLID[n]; })) return false;
    }
    // chorus grows on end stone or more chorus
    if (BLOCKS[id].chorus) {
      const below = w.getBlock(px, py - 1, pz);
      if (below !== B.END_STONE && !(below > 0 && BLOCKS[below].chorus)) return false;
    }
    // sugar cane grows on sand, grass or dirt beside water, or on more sugar cane
    if (id === B.SUGAR_CANE) {
      const below = w.getBlock(px, py - 1, pz);
      if (!(below === B.SUGAR_CANE || ((below === B.GRASS || below === B.DIRT || below === B.SAND) && DIRS4.some(([dx, dz]) => isWater(w.getBlock(px + dx, py - 1, pz + dz)))))) return false;
    }
    if (id === B.TORCH && hit.ny === 0 && !BLOCKS[hit.id].replaceable) {
      const f = FACE_DIRS.findIndex(d => d[0] === -hit.nx && d[1] === -hit.nz);
      if (!B_OPAQUE[hit.id]) return false;
      id = B.WALL_TORCH + f;
    }
    // a ladder hangs on the side of a block
    if (id === B.LADDER) {
      if (hit.ny !== 0 || BLOCKS[hit.id].replaceable || !B_OPAQUE[hit.id]) return false;
      id += FACE_DIRS.findIndex(d => d[0] === -hit.nx && d[1] === -hit.nz);
    }
    if (this.bw && !this.bw.mayPlace(px, py, pz)) return false;
    const nd = BLOCKS[id];
    if (nd.solid && (p.intersectsBlock(px, py, pz) || this.mobs.intersectsBlock(px, py, pz) || (this.net && this.net.playerAt(px, py, pz)))) return false;
    if (nd.needsSupport && id !== B.SUGAR_CANE && id !== B.CACTUS) {
      const below = w.getBlock(px, py - 1, pz);
      if (!(below > 0 && B_OPAQUE[below])) return false;
      // nether roots and fungi grow on nylium and soul soil too; a dead bush on sand
      const soil = nd.netherPlant ? [B.GRASS, B.DIRT, B.CRIMSON_NYLIUM, B.WARPED_NYLIUM, B.SOUL_SOIL] : id === B.DEAD_BUSH ? [B.SAND, B.DIRT, B.GRASS] : [B.GRASS, B.DIRT];
      if (nd.render === R_CROSS && id !== B.MUSHROOM_RED && id !== B.MUSHROOM_BROWN && !soil.includes(below)) return false;
    }
    w.setBlock(px, py, pz, id);
    if (newRail) shapeNewRail(w, px, py, pz, this.lookFacing());
    if (nd.solid && w.getBlock(px, py - 1, pz) === B.FARMLAND) w.setBlock(px, py - 1, pz, B.DIRT);
    this.spawnPlaceFx(px, py, pz, id);
    Sound.place(nd.mat);
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    if (id === B.SPONGE && this.bw) this.bw.soak(px, py, pz);
    if (nd.falls) this.fallBlock(px, py, pz, this.mode !== 'creative');
    return true;
  }

  // a bed: its foot where the player clicks, its head one block further in the direction they look
  placeBed(hit) {
    const w = this.world, p = this.player;
    const x = hit.x, z = hit.z;
    let y = hit.y;
    if (!BLOCKS[hit.id].replaceable) { if (hit.ny !== 1) return false; y++; }
    const f = this.lookFacing(), hx = x + FACE_DIRS[f][0], hz = z + FACE_DIRS[f][1];
    if (y >= CH) return false;
    for (const [cx, cz] of [[x, z], [hx, hz]]) {
      const b = w.getBlock(cx, y, cz), below = w.getBlock(cx, y - 1, cz);
      if (!(b === B.AIR || (b > 0 && BLOCKS[b].replaceable)) || !(below > 0 && B_SOLID[below])) return false;
      if (p.intersectsBlock(cx, y, cz) || this.mobs.intersectsBlock(cx, y, cz) || (this.net && this.net.playerAt(cx, y, cz))) return false;
    }
    w.setBlock(x, y, z, B.BED + f);
    w.setBlock(hx, y, hz, B.BED + f + 4);
    Sound.place('cloth');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  // flint and steel or a fire charge: lights TNT, a portal (inside an obsidian frame) or a fire
  useIgniter(hit, held) {
    const charge = held.id === I.FIRE_CHARGE;
    if (isTNTBlock(hit.id)) this.igniteTNT(hit.x, hit.y, hit.z);
    else {
      let x = hit.x, y = hit.y, z = hit.z;
      if (!BLOCKS[hit.id].replaceable) { x += hit.nx; y += hit.ny; z += hit.nz; }
      if (!this.placeFire(x, y, z)) return false;
    }
    if (charge) Sound.fireball(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5); else Sound.ignite();
    this.hand.doSwing();
    if (this.mode !== 'creative') {
      if (charge) this.inventory.consumeHeld();
      else if (this.inventory.damageHeld()) { Sound.break('metal'); this.ui.toast('도구가 부서졌습니다!'); }
    }
    return true;
  }

  // set the cell (x, y, z) on fire: inside an obsidian frame that lights a nether portal; otherwise fire needs a
  // block under it (soul fire on soul sand and soul soil)
  placeFire(x, y, z) {
    const w = this.world, cur = w.getBlock(x, y, z);
    if (cur < 0 || y < 1 || y >= CH - 1) return false;
    if (!(cur === B.AIR || (BLOCKS[cur].replaceable && !B_LIQ[cur] && !BLOCKS[cur].fire))) return false;
    if (cur === B.AIR && this.portals.tryLight(x, y, z)) return true;
    const below = w.getBlock(x, y - 1, z);
    if (!(below > 0 && B_SOLID[below] && B_OPAQUE[below])) return false;
    w.setBlock(x, y, z, below === B.SOUL_SAND || below === B.SOUL_SOIL ? B.SOUL_FIRE : B.FIRE);
    return true;
  }

  // load (generate) the chunks around (x, z) right away: a portal's other end must exist before anyone arrives
  ensureChunks(x, z, r) {
    const w = this.world, cx0 = Math.floor(x) >> 4, cz0 = Math.floor(z) >> 4;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (w.getChunk(cx0 + dx, cz0 + dz)) continue;
      const c = new Chunk(cx0 + dx, cz0 + dz);
      w.generate(c);
      w.chunks.set(c.key, c);
      this.mobs.onChunkGenerated(c);
    }
  }

  // ---------- portals ----------
  // standing in a nether portal for 4 seconds (a moment in creative) takes the player to the other dimension;
  // an X더 포탈 or an X드 관문 takes them at once
  updatePortal(dt) {
    const p = this.player;
    if (this.mode === 'spectator' || this.state === 'dead' || p.sleep || this.portalPending) { p.portalT = Math.max(0, p.portalT - dt); return; }
    if (p.inEndPortal || p.inGateway) {
      if (!p.portalCool) this.travel(p.inGateway ? 'gateway' : inEnd(p.pos.x) ? 'exit' : 'end');
      return;
    }
    if (!p.inPortal) { p.portalT = Math.max(0, p.portalT - dt * 2); p.portalCool = false; return; }
    if (p.portalCool) return;
    if (p.portalT === 0) Sound.portalTrigger();
    p.portalT += dt;
    if (p.portalT >= (this.mode === 'creative' ? 0.4 : 4)) this.travel('nether');
  }

  // kind: 'nether' (a nether portal), 'end' (an X더 포탈 in the overworld), 'exit' (the X더 포탈 home from the End),
  // 'gateway' (an X드 관문)
  travel(kind) {
    const p = this.player;
    p.portalT = 0;
    // from the End, home: this player's bed, or the world's spawn
    if (kind === 'exit') { this.arrive(this.homeDest()); return; }
    // in a friend's world the host finds (or builds) the portal on the other side
    if (this.net && this.net.isClient) { this.portalPending = true; this.net.send({ t: 'portal', x: r2(p.pos.x), y: r2(p.pos.y), z: r2(p.pos.z) }); return; }
    const d = this.portalDest(p.pos.x, p.pos.y, p.pos.z);
    if (d) this.arrive(d); else p.portalCool = true;
  }

  // where the portal the body at (x, y, z) stands in leads (the world's owner decides)
  portalDest(x, y, z) {
    const kind = this.portalKindAt(x, y, z);
    if (kind === 'end') return inEnd(x) ? null : this.endFight.arrival();
    if (kind === 'gateway') return this.endFight.gatewayDest(x, y, z);
    if (kind === 'nether') return this.portals.destination(x, y, z);
    return null;
  }

  portalKindAt(x, y, z) {
    let kind = null;
    for (let dy = 0; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const b = this.world.getBlock(Math.floor(x) + dx, Math.floor(y) + dy, Math.floor(z) + dz), d = BLOCKS[b];
      if (!(b > 0)) continue;
      if (d.gateway) return 'gateway';
      if (d.endPortal) kind = 'end';
      else if (d.portal && !kind) kind = 'nether';
    }
    return kind;
  }

  // home from the End: on this player's bed (if it's still there when the land loads), or at the world's spawn
  homeDest() {
    const p = this.player;
    if (p.bed) return { x: p.bed[0] + 0.5, y: p.bed[1] + 0.6, z: p.bed[2] + 0.5, home: true };
    return { x: p.spawn.x, y: p.spawn.y, z: p.spawn.z, home: true };
  }

  // come out of a portal at dest { x, y, z, yaw }
  arrive(dest) {
    const p = this.player, dim = dimOf(dest.x);
    this.portalPending = false;
    p.pos.set(dest.x, dest.y, dest.z); p.vel.set(0, 0, 0); p.fallPeak = null;
    if (dest.yaw !== undefined) p.yaw = dest.yaw;
    p.portalCool = true; p.portalT = 0;
    this.dropHook();
    this.travelTo = { kind: dim, t: performance.now() };
    this.genListDirty = true;
    Sound.portalTravel();
    this.ui.toast(dim === 'nether' ? 'X더에 왔습니다' : dim === 'end' ? (dest.far ? 'X드의 바깥 섬에 왔습니다' : 'X드에 왔습니다') : '오버월드로 돌아왔습니다');
  }

  // a friend stepped into a portal (the host's game): where do they come out?
  portalFor(rp, x, y, z) {
    if (!rp.alivePlayer || !this.portalKindAt(x, y, z)) return null;
    return this.portalDest(x, y, z);
  }

  // send a player (this one, or a LAN friend from the host's game) to dest
  sendPlayer(pl, dest) {
    if (!dest) return;
    if (pl === this.player) this.arrive(dest);
    else if (this.net && this.net.isHost && pl.alivePlayer) { this.net.flushBlocks(); this.net.send({ t: 'portal', to: pl.id, d: { x: r2(dest.x), y: r2(dest.y), z: r2(dest.z), yaw: r2(dest.yaw || 0), far: dest.far ? 1 : 0 } }); }
  }

  // ---------- the End's things ----------
  // an X더 진주 landed: its thrower appears there (and takes 5 damage, like a fall)
  pearlLand(owner, x, y, z) {
    this.worldFx('ender', x, y + 0.5, z);
    const pl = owner || this.player;
    if (this.bw && !pl.targetable) return;   // (its thrower has died since)
    if (pl === this.player) { if (this.state !== 'dead') this.teleportPlayer(x, y, z, true); }
    else if (this.net && this.net.isHost && pl.alivePlayer) this.net.send({ t: 'tp', to: pl.id, x: r2(x), y: r2(y), z: r2(z) });
  }

  // a pearl flew into a gateway: its thrower goes through
  pearlGateway(owner, x, y, z) {
    const pl = owner || this.player;
    this.sendPlayer(pl, this.endFight.gatewayDest(x, y, z));
  }

  // move this player to (x, y, z) at once (a pearl, chorus fruit): out of any block, with fall-like damage for a pearl
  teleportPlayer(x, y, z, pearl) {
    const p = this.player, w = this.world;
    p.sleep = null;
    // where a pearl stopped against a wall or a ceiling the body may not fit: settle it into the cell the pearl
    // was in (lower first, under a ceiling), so it isn't left inside the blocks
    const y0 = Math.max(y, 0);
    p.pos.set(x, y0, z);
    if (p.stuck()) {
      let ok = false;
      for (const dy of [0, -1, 1, -2, 2]) {
        p.pos.set(Math.floor(x) + 0.5, dy ? Math.floor(y0) + dy : y0, Math.floor(z) + 0.5);
        if (!p.stuck()) { ok = true; break; }
      }
      if (!ok) p.pos.set(x, y0, z);
    }
    p.vel.set(0, 0, 0); p.fallPeak = null;
    this.genListDirty = true;
    Sound.enderTp(p.pos.x, p.pos.y + 1, p.pos.z);
    if (pearl) p.damage(5, 'X더 진주로 순간이동하다 다쳤습니다', null, 0, { raw: true, type: 'fall' });
    if (!w.getChunk(Math.floor(p.pos.x) >> 4, Math.floor(p.pos.z) >> 4)) this.travelTo = { kind: dimOf(p.pos.x), t: performance.now() };
  }

  // eating chorus fruit: somewhere random within 8 blocks with room to stand
  chorusTeleport() {
    const p = this.player, w = this.world;
    for (let t = 0; t < 16; t++) {
      const x = Math.floor(p.pos.x) + rnd(-8, 8), z = Math.floor(p.pos.z) + rnd(-8, 8);
      for (let y = Math.min(CH - 3, Math.floor(p.pos.y) + 8); y >= Math.max(1, Math.floor(p.pos.y) - 8); y--) {
        if (!PF.standable(w, x, y, z, 2) || B_LIQ[w.getBlock(x, y, z)]) continue;
        this.worldFx('ender', p.pos.x, p.pos.y + 1, p.pos.z);
        this.teleportPlayer(x + 0.5, y, z + 0.5, false);
        return;
      }
    }
  }

  // the dragon egg slips away to somewhere near (as it does when touched in the original)
  teleportEgg(hit) {
    const w = this.world;
    this.hand.doSwing();
    for (let t = 0; t < 64; t++) {
      const x = hit.x + rnd(-15, 15), y = hit.y + rnd(-7, 7), z = hit.z + rnd(-15, 15);
      if (y < 1 || y >= CH - 1 || w.getBlock(x, y, z) !== B.AIR) continue;
      const below = w.getBlock(x, y - 1, z);
      if (!(below > 0 && B_SOLID[below])) continue;
      w.setBlock(hit.x, hit.y, hit.z, B.AIR);
      w.setBlock(x, y, z, B.DRAGON_EGG);
      this.worldFx('ender', hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      this.worldFx('ender', x + 0.5, y + 0.5, z + 0.5);
      return true;
    }
    return false;
  }

  // an X드 수정 set on obsidian or bedrock
  placeCrystal(hit) {
    const w = this.world;
    if (hit.id !== B.OBSIDIAN && hit.id !== B.BEDROCK) return false;
    const x = hit.x, y = hit.y + 1, z = hit.z;
    if (w.getBlock(x, y, z) !== B.AIR || w.getBlock(x, y + 1, z) !== B.AIR) return false;
    if (this.mobs.nearest(new THREE.Vector3(x + 0.5, y, z + 0.5), m => m.def.crystal, 1.6)) return false;
    this.mobs.placeCrystal(x + 0.5, y, z + 0.5);
    Sound.place('glass');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  // breaking a chorus stem brings down whatever it was holding up (with its drops)
  collapseChorus(x, y, z, survival) {
    const w = this.world, seen = new Set(), comp = [], start = [];
    const isC = (x, y, z) => { const b = w.getBlock(x, y, z); return b > 0 && BLOCKS[b].chorus; };
    for (const [dx, dy, dz] of NB7) if ((dx || dy || dz) && isC(x + dx, y + dy, z + dz)) start.push([x + dx, y + dy, z + dz]);
    for (const s of start) {
      const k0 = s.join(',');
      if (seen.has(k0)) continue;
      // everything joined to this piece: does any of it stand on end stone?
      const stack = [s], part = [];
      let grounded = false;
      seen.add(k0);
      while (stack.length && part.length < 400) {
        const [px, py, pz] = stack.pop();
        part.push([px, py, pz]);
        if (w.getBlock(px, py - 1, pz) === B.END_STONE) grounded = true;
        for (const [dx, dy, dz] of NB7) {
          if (!dx && !dy && !dz) continue;
          const k = (px + dx) + ',' + (py + dy) + ',' + (pz + dz);
          if (seen.has(k) || !isC(px + dx, py + dy, pz + dz)) continue;
          seen.add(k); stack.push([px + dx, py + dy, pz + dz]);
        }
      }
      if (!grounded) comp.push(...part);
    }
    for (const [cx, cy, cz] of comp) {
      const b = w.getBlock(cx, cy, cz);
      w.setBlock(cx, cy, cz, B.AIR);
      this.particles.burst(b, cx, cy, cz, 6, 1);
      if (survival) for (const [did, n] of this.dropsFor(b, true)) this.spawnItem({ id: did, count: n }, cx + 0.5, cy + 0.3, cz + 0.5);
    }
  }

  // an X더의 눈: into an empty X더 포탈 틀, or thrown (in the overworld) to show the way to a stronghold
  useEye(hit) {
    const w = this.world;
    const d = hit && BLOCKS[hit.id];
    if (d && d.frame) {
      if (d.frame.eye) return false;
      w.setBlock(hit.x, hit.y, hit.z, hit.id + 4);
      Sound.eyePlace(hit.x + 0.5, hit.y + 1, hit.z + 0.5);
      for (let i = 0; i < 10; i++) this.particles.emit(hit.x + 0.3 + Math.random() * 0.4, hit.y + 0.9 + Math.random() * 0.3, hit.z + 0.3 + Math.random() * 0.4, 0.4, 0.9, 0.6, 0, 0.8, 0, 0.6, 0.5);
      this.hand.doSwing();
      if (this.mode !== 'creative') this.inventory.consumeHeld();
      if (tryOpenEndPortal(this, hit.x, hit.y, hit.z)) this.ui.toast('X더 포탈이 열렸습니다!');
      return true;
    }
    if (dimOf(this.player.pos.x) !== 'overworld') { this.ui.toast('이곳에서는 X더의 눈이 날아가지 않습니다'); return false; }
    const c = this.camera.position, dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.spawnThrown(I.ENDER_EYE, c.x + dir.x * 0.5, c.y - 0.2, c.z + dir.z * 0.5, 0, 0, 0);
    Sound.throw();
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  // punching a ghast's fireball sends it back where the player looks
  hitFireball() {
    const cam = this.camera.position, dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const client = this.net && this.net.isClient;
    const list = client ? [...this.net.items.entries()].filter(([, it]) => it.fireball).map(([nid, it]) => ({ nid, pos: it.pos, r: it.radius }))
      : this.entities.filter(e => e.isFireball && !e.removed).map(e => ({ e, pos: e.pos, r: e.small ? 0.3 : 0.6 }));
    let best = null, bt = 4.5;
    for (const f of list) {
      const ox = f.pos.x - cam.x, oy = f.pos.y - cam.y, oz = f.pos.z - cam.z, t = ox * dir.x + oy * dir.y + oz * dir.z;
      if (t < 0 || t > bt) continue;
      const r = f.r + 0.25;
      if (ox * ox + oy * oy + oz * oz - t * t <= r * r) { bt = t; best = f; }
    }
    if (!best) return false;
    if (best.e) best.e.deflect(dir, this.player);
    else { this.net.send({ t: 'deflect', id: best.nid, d: [r2(dir.x), r2(dir.y), r2(dir.z)] }); Sound.hit(false); }
    this.hand.doSwing();
    return true;
  }

  // buckets: an empty one scoops up a water or lava source; a full one pours it out
  useBucket(held) {
    const w = this.world, cam = this.camera, dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    if (held.id === I.BUCKET) {
      const h = raycastVoxel(w, cam.position.x, cam.position.y, cam.position.z, dir.x, dir.y, dir.z, REACH, true);
      if (!h || (h.id !== B.WATER && h.id !== B.LAVA)) return false;
      const lava = h.id === B.LAVA;
      w.setBlock(h.x, h.y, h.z, B.AIR);
      Sound.bucket(true, lava);
      this.swapHeld(lava ? I.LAVA_BUCKET : I.WATER_BUCKET);
      this.hand.doSwing();
      return true;
    }
    const hit = this.target;
    if (!hit) return false;
    let x = hit.x, y = hit.y, z = hit.z;
    if (!BLOCKS[hit.id].replaceable) { x += hit.nx; y += hit.ny; z += hit.nz; }
    const cur = w.getBlock(x, y, z);
    if (cur < 0 || y < 1 || y >= CH) return false;
    if (!(cur === B.AIR || BLOCKS[cur].replaceable || BLOCKS[cur].fluidBreaks || (B_LIQ[cur] && !isFluidSource(cur)))) return false;
    // water poured out in the Nether boils away
    if (held.id === I.WATER_BUCKET && inNether(x)) {
      this.worldFx('fizz', x + 0.5, y + 0.5, z + 0.5);
      this.worldFx('smoke', x + 0.5, y + 0.6, z + 0.5);
      this.swapHeld(I.BUCKET);
      this.hand.doSwing();
      return true;
    }
    if (this.bw && !this.bw.mayPlace(x, y, z)) return false;
    if (cur > 0 && BLOCKS[cur].fluidBreaks && this.mode !== 'creative') for (const [did, n] of this.dropsFor(cur, true)) this.spawnItem({ id: did, count: n }, x + 0.5, y + 0.3, z + 0.5);
    w.setBlock(x, y, z, ITEMS[held.id].places);
    Sound.bucket(false, held.id === I.LAVA_BUCKET);
    if (this.bw) this.inventory.consumeHeld(); else this.swapHeld(I.BUCKET);
    this.hand.doSwing();
    return true;
  }

  // replace one of the held items with another (buckets, milk); creative keeps what it holds
  swapHeld(id) {
    if (this.mode === 'creative') return;
    const inv = this.inventory, h = inv.held;
    if (h.count === 1) { inv.slots[inv.selected] = inv.makeStack(id, 1); inv.changed(); return; }
    inv.consumeHeld();
    if (inv.add(id, 1)) this.throwItem({ id, count: 1 });
  }

  // bone meal on a grass block grows tall grass and flowers around it
  useBoneMeal(hit) {
    const w = this.world, crop = BLOCKS[hit.id].crop, hd = BLOCKS[hit.id];
    if (crop && crop.nether) return false;   // nether wart only grows on its own
    // a crimson or warped fungus on its own nylium may grow into a huge fungus
    if (hd.fungus) {
      const warped = hd.fungus === 'warped', below = w.getBlock(hit.x, hit.y - 1, hit.z);
      if (below !== (warped ? B.WARPED_NYLIUM : B.CRIMSON_NYLIUM)) return false;
      for (let i = 0; i < 8; i++) this.particles.emit(hit.x + Math.random(), hit.y + 0.3 + Math.random() * 0.6, hit.z + Math.random(), 0.45, 0.9, 0.35, 0, 0.6, 0, 0.8, -0.5);
      if (Math.random() < 0.4) growHugeFungus((x, y, z) => w.getBlock(x, y, z), (x, y, z, id) => w.setBlock(x, y, z, id), hit.x, hit.y, hit.z, warped, Math.random);
      Sound.place('grass');
      this.hand.doSwing();
      if (this.mode !== 'creative') this.inventory.consumeHeld();
      return true;
    }
    // nylium sprouts roots and fungi around
    if (hd.nylium) {
      if (w.getBlock(hit.x, hit.y + 1, hit.z) !== B.AIR) return false;
      const warped = hd.nylium === 'warped';
      for (let i = 0; i < 30; i++) {
        const x = hit.x + rnd(-3, 3), z = hit.z + rnd(-3, 3);
        for (let dy = 1; dy >= -1; dy--) {
          const y = hit.y + dy;
          if (w.getBlock(x, y, z) !== hit.id || w.getBlock(x, y + 1, z) !== B.AIR) continue;
          const r = Math.random();
          w.setBlock(x, y + 1, z, r < 0.85 ? (warped ? B.WARPED_ROOTS : B.CRIMSON_ROOTS) : (warped ? B.WARPED_FUNGUS : B.CRIMSON_FUNGUS));
          break;
        }
      }
      for (let i = 0; i < 16; i++) this.particles.emit(hit.x + Math.random() * 3 - 1, hit.y + 1.2 + Math.random() * 0.5, hit.z + Math.random() * 3 - 1, 0.45, 0.9, 0.35, 0, 0.6, 0, 0.8, -0.5);
      Sound.place('grass');
      this.hand.doSwing();
      if (this.mode !== 'creative') this.inventory.consumeHeld();
      return true;
    }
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

  // ---------- minecarts and boats ----------
  // set one down: a minecart on the rail aimed at, a boat on the water (or ground) aimed at, facing the way the player looks
  placeVehicle(held) {
    const kind = ITEMS[held.id].vehicle, cam = this.camera, dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    let x, y, z, yaw = this.player.yaw;
    if (kind === 'minecart') {
      const hit = this.target, r = hit && railOf(hit.id);
      if (!r) { this.ui.toast('마인카트는 레일 위에 놓아야 합니다'); return false; }
      x = hit.x + 0.5; y = hit.y + (r.up >= 0 ? 0.5 : 0); z = hit.z + 0.5;
      yaw = Math.atan2(FACE_DIRS[r.ends[0]][0], FACE_DIRS[r.ends[0]][1]);
    } else {
      const reach = this.mode === 'creative' ? REACH + 1 : REACH;
      const hit = raycastVoxel(this.world, cam.position.x, cam.position.y, cam.position.z, dir.x, dir.y, dir.z, reach, true);
      if (!hit || isLava(hit.id)) return false;
      x = hit.x + 0.5; z = hit.z + 0.5;
      if (isWater(hit.id)) y = hit.y + 0.8;
      else if (hit.ny === 1 || !B_SOLID[hit.id]) { const top = this.world.solidTop(hit.x, hit.y, hit.z); y = top >= 0 ? top : hit.y; }
      else return false;
    }
    if (this.vehicles.list.some(v => Math.hypot(v.pos.x - x, v.pos.y - y, v.pos.z - z) < 0.8)) return false;
    this.vehicles.place(kind, x, y, z, yaw);
    Sound.place(kind === 'boat' ? 'wood' : 'metal');
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
    return true;
  }

  hitVehicle(v) {
    const h = this.meleeHit(null);
    this.vehicles.hitBy(v, h.dmg, this.mode === 'creative');
  }

  // get in (a friend's game asks the host first)
  mount(v) {
    if (this.riding || v.removed || this.mode === 'spectator' || this.player.sleep) return false;
    if (v.rider !== null && v.rider !== undefined) { this.ui.toast('다른 플레이어가 타고 있습니다'); return false; }
    if (this.vehicles.remote) { this.net.send({ t: 'vride', id: v.nid }); return true; }
    this.startRide(v);
    return true;
  }

  startRide(v) {
    const p = this.player;
    this.riding = v;
    if (!this.vehicles.remote) v.rider = p;
    p.flying = false; p.sprinting = false; p.fallPeak = null;
    this.seatPlayer();
    Sound.place(v.kind === 'boat' ? 'wood' : 'metal');
    const boat = v.kind === 'boat';
    if (this.touch.on) this.ui.toast(boat ? '보트: 조이스틱으로 노 젓기·방향 바꾸기 · 내리기 버튼' : '마인카트: 조이스틱을 앞으로 밀어 출발 · 내리기 버튼');
    else this.ui.toast(boat ? '보트: W/S 노 젓기 · A/D 방향 바꾸기 · Shift 내리기' : '마인카트: W 출발 · Shift 내리기');
  }

  // get off. gone: the vehicle broke or vanished; stay: leave the player where they are (a teleport, death)
  dismount(gone, stay) {
    const v = this.riding;
    if (!v) return;
    this.riding = null;
    const p = this.player;
    if (this.vehicles.remote) {
      if (!gone && this.net) this.net.send({ t: 'vleave', id: v.nid, s: [r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.yaw), r2(v.vel.x), r2(v.vel.z)] });
      // (from now on it's the host's again: shown where it was left until the host says otherwise)
      v.netPos.copy(v.pos); v.netYaw = v.yaw; v.netPitch = v.pitch;
    } else if (v.rider === p) v.rider = null;
    if (stay) return;
    const spot = this.vehicles.dismountSpot(v);
    p.pos.set(spot.x, spot.y, spot.z);
    p.vel.set(0, 0, 0); p.fallPeak = null;
  }

  // the rider sits in the seat (their feet below it, their eyes above it), going along with the vehicle
  seatPlayer() {
    const v = this.riding, p = this.player;
    p.pos.set(v.pos.x, v.seatY - SIT_DROP, v.pos.z);
    p.vel.copy(v.vel);
  }

  // ---------- combat ----------
  weaponStats() {
    const t = this.heldTool();
    if (this.bw) return { attack: (this.inventory.held && BW_ATTACK[this.inventory.held.id]) || 1, speed: 20, tool: t };
    return { attack: t && t.attack ? t.attack : 1, speed: t && t.atkSpeed ? t.atkSpeed : 4, tool: t };
  }

  // (in Bed Wars every hit is a full one, however soon after the last)
  attackProgress() { return this.bw ? 1 : clamp(this.attackTimer * this.weaponStats().speed, 0, 1); }

  // damage and knockback of a melee hit right now (charge, critical jump hits, sprint knockback), with the
  // weapon's enchantments: sharpness (or smite against the undead, bane against spiders), knockback, fire aspect
  meleeHit(m) {
    const p = this.player, ws = this.weaponStats(), held = this.inventory.held;
    const prog = this.attackProgress();
    let dmg = ws.attack * (0.2 + prog * prog * 0.8);
    const crit = prog > 0.9 && p.vel.y < -0.5 && !p.onGround && !p.inWater && !p.flying;
    if (crit) dmg *= 1.5;
    let bonus = 0;
    const sh = enchLevel(held, 'sharpness'), sm = enchLevel(held, 'smite'), ba = enchLevel(held, 'bane');
    if (sh) bonus += 0.5 * sh + 0.5;
    if (sm && m && m.def.undead) bonus += 2.5 * sm;
    if (ba && m && m.type === 'spider') bonus += 2.5 * ba;
    dmg += bonus * (0.2 + prog * 0.8);
    let kb = prog > 0.9 ? 5.5 : 3;
    if (p.sprinting && prog > 0.9) kb += 4;
    kb += 4 * enchLevel(held, 'knockback');
    this.attackTimer = 0;
    return { dmg, crit, kb, ws, ench: bonus > 0, fire: 4 * enchLevel(held, 'fire_aspect'), loot: enchLevel(held, 'looting') };
  }

  attackMob(m) {
    if (this.bw && m.team !== undefined && m.team === this.bw.myTeam) { Sound.swing(); return; }
    const h = this.meleeHit(m);
    if (h.loot) m.looting = h.loot;
    if (!m.hurt(h.dmg, this.player.pos, h.kb, true, null, h.fire)) { Sound.swing(); return; }
    if (h.fire && !m.mgr.remote) m.fire = Math.max(m.fire, h.fire);
    this.afterHit(h, m.pos.x, m.pos.y + m.bh * 0.6, m.pos.z);
  }

  // PvP: hit another player in a multiplayer world (players in creative or spectator mode can't be hurt)
  attackPlayer(t) {
    const h = this.meleeHit(null);
    if (!this.net || !this.net.hitPlayer(t, h.dmg, h.kb, h.fire)) { Sound.swing(); return; }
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
    // enchanted weapons throw blue-green sparks
    if (h.ench) for (let i = 0; i < 8; i++) this.particles.emit(cx + (Math.random() - 0.5) * 0.7, cy + (Math.random() - 0.5) * 0.7, cz + (Math.random() - 0.5) * 0.7,
      0.4, 0.85, 1, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, 0.5, 4);
    if (this.mode !== 'creative' && ws.tool && ws.tool.type !== 'bow' && ws.tool.type !== 'shears' && ws.tool.type !== 'rod') {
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
    // power adds damage; punch knockback; flame sets on fire; infinity keeps the arrow (needs one to shoot)
    const power = enchLevel(held, 'power'), inf = enchLevel(held, 'infinity') > 0;
    this.mobs.spawnArrow(cam.x + dir.x * 0.5, cam.y - 0.1 + dir.y * 0.5, cam.z + dir.z * 0.5,
      dir.x * sp + this.player.vel.x, dir.y * sp + (this.player.onGround ? 0 : this.player.vel.y), dir.z * sp + this.player.vel.z,
      true, 2 + (power ? 0.5 * power + 0.5 : 0), pow >= 1, null,
      { fire: enchLevel(held, 'flame') > 0, punch: enchLevel(held, 'punch'), noPickup: inf });
    Sound.bow();
    this.hand.doSwing();
    if (!creative) {
      if (!inf) this.inventory.remove(I.ARROW, 1);
      if (this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('활이 부서졌습니다!'); }
    }
  }

  // ---------- the pistol (js/gun.js) ----------
  get holdingGun() { const h = this.inventory && this.inventory.held; return !!h && h.id === I.PISTOL; }
  // the right mouse button held with the pistol in hand: down the sights, closer up and dead on
  get aiming() { return this.mouse.right && this.state === 'playing' && this.holdingGun && !this.reloadGun; }
  get lookScale() { return this.aiming ? GUN_ZOOM : 1; }

  shootGun() {
    const inv = this.inventory, held = inv.held, creative = this.mode === 'creative', aim = this.hand.aim;
    if (!(held.ammo > 0)) { this.startReload(); return; }
    this.gunCool = GUN_GAP;
    const dir = new THREE.Vector3(), a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * GUN_SPREAD * (1 - aim);
    dir.set(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(this.camera.quaternion);
    fireBullet(this, this.camera.position, dir, enchLevel(held, 'advanced_communication'), aim);
    this.hand.kick = 1;
    held.ammo--;
    inv.changed();
    if (!creative && inv.damageHeld()) {
      Sound.break('metal'); this.ui.toast('권총이 부서졌습니다!');
      if (held.ammo > 0) inv.add(I.BULLET, held.ammo);   // what was left in it
    }
  }

  // a click with the magazine empty
  startReload() {
    if (this.mode !== 'creative' && this.inventory.count(I.BULLET) <= 0) { Sound.dryFire(); this.ui.toast('총알이 없습니다'); return; }
    this.reloadGun = this.inventory.held; this.reloadT = 0;
  }

  // the bullets go from the inventory into the pistol as the new magazine clicks in; putting the pistol away before that
  // stops the reload and costs nothing
  updateReload(dt) {
    const gun = this.reloadGun, inv = this.inventory;
    if (!gun) return;
    if (inv.held !== gun || this.mode === 'spectator') { this.reloadGun = null; return; }
    const was = this.reloadT / GUN_RELOAD, p = (this.reloadT += dt) / GUN_RELOAD;
    reloadSounds(was, p);
    if (was < GUN_LOADED && p >= GUN_LOADED) {
      const want = GUN_MAG - (gun.ammo || 0);
      gun.ammo = (gun.ammo || 0) + (this.mode === 'creative' ? want : inv.remove(I.BULLET, want));
      inv.changed();
    }
    if (p >= 1) this.reloadGun = null;
  }

  // ---------- the shield (js/shield.js) ----------
  // shieldT: seconds since it went up (0: down); shieldUse: the shield that is up; shieldCool: seconds an axe blow still keeps it down
  get shieldUp() { return this.shieldT > 0; }
  get blocking() { return this.shieldT >= SHIELD_RAISE; }

  // the right mouse button, when it has nothing else to do
  raiseShield() {
    const s = this.inventory.shield;
    if (!s || this.shieldCool > 0 || this.shieldUp || this.player.sleep) return;
    this.shieldUse = s; this.shieldT = 1e-6;
    this.breakProgress = 0;
  }

  lowerShield() { this.shieldT = 0; this.shieldUse = null; }

  // it stays up while the button is held and the shield is in hand (a bow or a pistol in the main hand takes the button over)
  updateShield(dt) {
    this.shieldCool = Math.max(0, this.shieldCool - dt);
    if (!this.shieldUp) return;
    const inv = this.inventory, held = inv.held;
    if (this.mouse.right && this.state === 'playing' && !this.player.sleep && (held === this.shieldUse ||
      (inv.offhand === this.shieldUse && !(held && (held.id === I.BOW || held.id === I.PISTOL))))) this.shieldT += dt;
    else this.lowerShield();
  }

  // a hit of n damage from `at` met the raised shield: true, and the shield takes it (opt as for Player.damage)
  blockHit(n, at, opt) {
    const p = this.player;
    if (!p.shields(at)) return false;
    if (opt && opt.by) {
      this.mobs.ownerHurt(p, opt.by);
      if (!opt.type) shieldPush(opt.by, p.pos);
    }
    this.worldFx('shield', ...shieldSpot(p));
    this.wearShield(n, opt && opt.axe);
    return true;
  }

  wearShield(n, axe) {
    const p = this.player, s = this.shieldUse;
    this.hand.shieldKick = 1;
    if (!s) return;
    const broke = this.inventory.damageShield(s, shieldWear(n));
    if (!broke && !axe) return;
    this.lowerShield();
    if (axe) this.shieldCool = SHIELD_DISABLE;
    this.worldFx('shieldbreak', ...shieldSpot(p));
    this.ui.toast(broke ? '방패가 부서졌습니다!' : `도끼에 맞아 ${SHIELD_DISABLE}초 동안 방패를 쓸 수 없습니다`);
  }

  // F: the shield onto the left arm, from the main hand or else from anywhere in the inventory; and off it again, into the
  // main hand when that is empty (or holds another shield), or else into the inventory
  swapShield() {
    const inv = this.inventory, held = inv.held, off = inv.offhand;
    let i = inv.selected;
    if (off ? held && !isShield(held) : !isShield(held)) i = inv.slots.findIndex(off ? s => !s : isShield);
    if (i < 0) { this.ui.toast(off ? '방패를 넣을 빈칸이 없습니다' : '방패가 없습니다'); return; }
    this.lowerShield();
    inv.offhand = inv.slots[i]; inv.slots[i] = off;
    inv.changed();
    Sound.equip();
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
      this.target = null; this.targetMob = null; this.targetPlayer = null; this.targetVehicle = null;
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
    // minecarts and boats (not the one being ridden)
    const vh = this.vehicles.raycast(cam.position, dir, mobReach, this.riding);
    const vFirst = !!vh && (!mh || vh.dist < mh.dist);
    // other players (multiplayer) in front of all of them
    const ph = this.net ? this.net.raycastPlayers(cam.position, dir, vFirst ? vh.dist : mh ? mh.dist : mobReach) : null;
    this.targetPlayer = ph ? ph.target : null;
    this.targetVehicle = vFirst && !ph ? vh.vehicle : null;
    this.targetMob = mh && !ph && !vFirst ? mh.mob : null;
    // Bed Wars: a shopkeeper in front of everything else
    const npc = this.bw ? this.bw.npcAt(cam.position, dir, ph ? ph.dist : mh ? mh.dist : hit ? hit.dist : REACH) : null;
    if (npc) this.targetMob = this.targetPlayer = null;
    if (this.targetMob || this.targetPlayer || this.targetVehicle || npc) hit = null;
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
    this.gunCool = Math.max(0, this.gunCool - dt);

    // ----- breaking -----
    if (this.mouse.left && hit && !this.holdingGun && !this.shieldUp) {
      const key = hit.x + ',' + hit.y + ',' + hit.z;
      if (key !== this.breakKey) { this.breakKey = key; this.breakProgress = 0; }
      const def = BLOCKS[hit.id];
      if ((def.hardness >= 0 || creative) && this.breakCooldown <= 0 && (!this.bw || this.bw.mayBreak(hit))) {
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

    // ----- placing / eating / bow / pistol / shears / shield -----
    if (this.bw && this.mouse.right && this.placeCooldown <= 0) {
      if (npc) { this.mouse.right = false; this.bw.openShop(npc); return; }
      if (this.bw.useItem(this.inventory.held, hit)) { this.placeCooldown = 0.25; this.mouse.right = false; return; }
    }
    if (this.shieldUp) { this.bowCharge = 0; this.hand.pull = 0; this.gunClick = false; this.eatTimer = 0; return; }
    const held = this.inventory.held;
    const food = held && ITEMS[held.id].food;
    if (held && held.id === I.BOW) {
      if (this.mouse.right && (creative || this.inventory.count(I.ARROW) > 0)) {
        this.bowCharge += dt;
        this.hand.pull = this.bowPower();
      } else if (this.bowCharge > 0 && !this.mouse.right) this.releaseBow();
      else { this.bowCharge = 0; this.hand.pull = 0; }
      if (this.mouse.right && !this.bowCharge) this.raiseShield();   // no arrows
      return;
    }
    this.bowCharge = 0; this.hand.pull = 0;
    if (this.holdingGun) {
      // a bullet for each click; one made too soon after the last shot goes off as soon as it can, one while reloading is lost
      if (this.reloadGun) this.gunClick = false;
      if (this.gunClick && this.gunCool <= 0) { this.gunClick = false; this.shootGun(); }
      return;
    }
    this.gunClick = false;
    if (this.mouse.right && this.targetMob && this.placeCooldown <= 0) {
      this.placeCooldown = 0.25;
      const m = this.targetMob;
      if (held && held.id === I.SHEARS && m.shear()) {
        this.hand.doSwing();
        if (!creative && this.inventory.damageHeld()) { Sound.break('wood'); this.ui.toast('도구가 부서졌습니다!'); }
        this.mouse.right = false;
        return;
      }
      if (m.def.villager && !m.baby) { this.openTrade(m); this.mouse.right = false; return; }
      if (this.interactMob(m, held)) { this.mouse.right = false; return; }
    }
    // right-click a minecart or a boat: get in
    if (this.mouse.right && this.targetVehicle && this.placeCooldown <= 0) {
      this.placeCooldown = 0.25;
      this.mouse.right = false;
      if (this.mount(this.targetVehicle)) this.hand.doSwing();
      return;
    }
    const interactive = hit && this.isInteractive(hit.id);
    // fishing rod: cast, then reel in
    if (held && held.id === I.FISHING_ROD && !interactive) {
      if (this.mouse.right && this.placeCooldown <= 0) { this.useRod(); this.mouse.right = false; this.placeCooldown = 0.3; }
      return;
    }
    // an X더의 눈 goes into a portal frame, or flies off towards a stronghold
    if (held && held.id === I.ENDER_EYE && !interactive) {
      if (this.mouse.right && this.placeCooldown <= 0) { this.useEye(hit); this.mouse.right = false; this.placeCooldown = 0.3; }
      return;
    }
    // eggs, bottles o' enchanting and pearls are thrown (a pearl once a second)
    if (held && ITEMS[held.id].throwable && !interactive) {
      if (this.mouse.right && this.placeCooldown <= 0) { const pearl = held.id === I.ENDER_PEARL; this.throwHeld(held); this.placeCooldown = pearl ? 1 : 0.25; }
      return;
    }
    if (this.mouse.right) {
      const hd = held && ITEMS[held.id];
      const interactTarget = interactive || (hit && hd && hd.plant && hit.id === B.FARMLAND);
      if (food && (!creative || food.milk) && !interactTarget && (p.hunger < 20 || ITEMS[held.id].golden || food.always)) {
        this.eatTimer = (this.eatTimer || 0) + dt;
        this.eatSoundT = (this.eatSoundT || 0) - dt;
        if (this.eatSoundT <= 0) { this.eatSoundT = 0.22; Sound.eat(); this.hand.doSwing(); }
        if (this.eatTimer >= 1.2) {
          p.eat(food);
          if (this.bw) this.bw.drank(held.id);
          if (food.milk) Sound.drink();
          if (!creative) this.inventory.consumeHeld();
          if (food.returns && !creative) {
            const inv = this.inventory;
            if (!inv.held) { inv.slots[inv.selected] = { id: food.returns, count: 1 }; inv.changed(); }
            else { const left = inv.add(food.returns, 1); if (left) this.throwItem({ id: food.returns, count: 1 }); }
          }
          Sound.burp();
          this.eatTimer = 0;
          this.mouse.right = false;
        }
      } else if (this.placeCooldown <= 0) {
        const once = interactive || (hd && (hd.armor || hd.egg || hd.places || hd.vehicle || held.id === I.BUCKET || held.id === I.BED || held.id === I.FIRE_CHARGE || held.id === I.FLINT_AND_STEEL || held.id === I.END_CRYSTAL));   // one use per click
        if (this.tryPlace()) { this.placeCooldown = 0.22; if (once) this.mouse.right = false; }
        else { this.placeCooldown = 0.1; this.raiseShield(); }
        if (this.state !== 'playing') this.mouse.right = false;
      } else if (this.targetMob) this.raiseShield();   // a mob the item in hand does nothing to
    } else this.eatTimer = 0;
  }

  // ---------- right-clicking mobs, fishing, throwing, trading ----------
  // could right-clicking this mob with this item do something? (a LAN friend asks the host only then)
  mobUseful(m, id) {
    return m.def.wolf || (m.def.food && m.def.food.includes(id)) || (m.type === 'cow' && id === I.BUCKET) || (m.def.creeper && id === I.FLINT_AND_STEEL) ||
      (m.def.piglin && id === I.GOLD_INGOT);
  }

  interactMob(m, held) {
    const id = held ? held.id : 0;
    if (!this.mobUseful(m, id)) return false;
    if (this.net && this.net.isClient) {
      this.net.send({ t: 'mobuse', id: m.nid, item: id });
      this.hand.doSwing();
      return true;
    }
    const r = this.mobs.useOn(m, this.player, id, this.mode === 'creative');
    if (!r) return false;
    this.applyMobUse(r, id);
    return true;
  }

  // what using an item on a mob did to the inventory (also for a LAN friend, from the host's answer)
  applyMobUse(r, id) {
    const inv = this.inventory;
    this.hand.doSwing();
    if (r.wear && this.mode !== 'creative' && inv.held && inv.held.id === id && inv.damageHeld()) { Sound.break('metal'); this.ui.toast('도구가 부서졌습니다!'); }
    if (r.consume) { if (inv.held && inv.held.id === id) inv.consumeHeld(r.consume); else inv.remove(id, r.consume); }
    if (r.give) {
      if (!inv.held) { inv.slots[inv.selected] = inv.makeStack(r.give.id, r.give.count, r.give.dur, r.give.ench); inv.changed(); }
      else { const left = inv.addStack(r.give); if (left) this.throwItem(Object.assign({}, r.give, { count: left })); }
    }
    if (r.msg) this.ui.toast(r.msg);
  }

  openTrade(m) {
    const p = this.player;
    m.lookAt(p.pos.x, p.eyeY, p.pos.z);
    if (this.net && this.net.isClient) { this.net.send({ t: 'vopen', id: m.nid }); return; }
    Trading.ensure(m);
    m.busyT = 600; m.trader = p;
    Sound.mob('villager', 'idle', m.pos.x, m.eyeY, m.pos.z);
    this.openInventory('trade', null, { mob: m, data: m.trade });
  }

  // trade with the open villager up to `times` times
  doTrade(i, times) {
    const t = this.ui.trade;
    if (!t || t.pending) return;
    const o = t.data.offers[i], inv = this.inventory;
    if (!o) return;
    const need = id => (o.buy[0] === id ? o.buy[1] : 0) + (o.buy2 && o.buy2[0] === id ? o.buy2[1] : 0);
    let n = 0;
    while (n < times && o.uses + n < o.max && inv.count(o.buy[0]) >= need(o.buy[0]) * (n + 1) && (!o.buy2 || inv.count(o.buy2[0]) >= need(o.buy2[0]) * (n + 1))) n++;
    if (!n) { Sound.click(); return; }
    if (t.remote) { t.pending = true; this.net.send({ t: 'vtrade', id: t.nid, i, n }); return; }
    const m = t.mob, up = this.villagerTraded(m, o, n);
    this.completeTrade(o, n);
    this.spawnOrbs(this.player.pos.x, this.player.pos.y + 0.5, this.player.pos.z, n * rnd(3, 6) + (up ? 5 : 0));
    this.ui.refreshTrade();
  }

  // the villager's side of n trades (uses, its experience and level); returns true on a level-up
  villagerTraded(m, o, n) {
    o.uses += n;
    let up = false;
    for (let k = 0; k < n; k++) up = Trading.addXP(m, o.xp) || up;
    Sound.mob('villager', 'yes', m.pos.x, m.eyeY, m.pos.z);
    if (up) this.worldFx('happy', m.pos.x, m.pos.y + 1.8, m.pos.z);
    return up;
  }

  // the player's side of n trades: pay, and take what was bought
  completeTrade(o, n) {
    const inv = this.inventory;
    inv.remove(o.buy[0], o.buy[1] * n);
    if (o.buy2) inv.remove(o.buy2[0], o.buy2[1] * n);
    for (let k = 0; k < n; k++) {
      const left = inv.addStack(o.sell);
      if (left) this.throwItem(Object.assign({}, o.sell, { count: left }));
    }
    Sound.trade();
  }

  useRod() {
    const inv = this.inventory, p = this.player;
    this.hand.doSwing();
    if (this.hook) {
      const wear = this.hook.reel();
      this.dropHook();
      if (wear && this.mode !== 'creative') for (let i = 0; i < wear; i++) if (inv.damageHeld()) { Sound.break('wood'); this.ui.toast('낚싯대가 부서졌습니다!'); break; }
      return;
    }
    const dir = new THREE.Vector3(), c = this.camera.position;
    this.camera.getWorldDirection(dir);
    this.hook = new FishingHook(this, c.x + dir.x * 0.6, c.y - 0.1 + dir.y * 0.6, c.z + dir.z * 0.6,
      dir.x * 14 + p.vel.x, dir.y * 14 + 3, dir.z * 14 + p.vel.z, inv.held);
  }

  dropHook() { if (this.hook) { this.hook.dispose(); this.hook = null; } }

  // where the fishing line leaves the rod (the tip of the rod in the first-person view)
  rodTip() {
    const cam = this.camera, q = cam.quaternion;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), r = new THREE.Vector3(1, 0, 0).applyQuaternion(q), u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    return cam.position.clone().addScaledVector(f, 0.9).addScaledVector(r, 0.42).addScaledVector(u, 0.05);
  }

  throwHeld(held) {
    const dir = new THREE.Vector3(), c = this.camera.position, p = this.player;
    this.camera.getWorldDirection(dir);
    const bottle = held.id === I.EXP_BOTTLE, sp = bottle ? 14 : 30;
    this.spawnThrown(held.id, c.x + dir.x * 0.4, c.y - 0.1 + dir.y * 0.4, c.z + dir.z * 0.4, dir.x * sp + p.vel.x, dir.y * sp + (bottle ? 4 : 1), dir.z * sp + p.vel.z);
    Sound.throw();
    this.hand.doSwing();
    if (this.mode !== 'creative') this.inventory.consumeHeld();
  }

  spawnThrown(id, x, y, z, vx, vy, vz, owner) {
    if (this.net && this.net.isClient) { this.net.send({ t: 'throw', id, p: [r2(x), r2(y), r2(z)], v: [r2(vx), r2(vy), r2(vz)] }); return; }
    if (this.bw && this.bw.thrown(id, x, y, z, vx, vy, vz, owner)) return;
    // an X더의 눈 flies towards the nearest stronghold
    if (id === I.ENDER_EYE) {
      const s = this.world.strongholds.locate(Math.floor(x), Math.floor(z));
      if (s && dimOf(x) === 'overworld') this.entities.push(new EyeOfEnder(this, x, y, z, s));
      else this.spawnItem({ id, count: 1 }, x, y, z);
      return;
    }
    this.entities.push(new Thrown(this, id, x, y, z, vx, vy, vz, owner));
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
    this.touch.update();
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
    const running = st === 'playing' || st === 'inventory' || st === 'dead' || st === 'chat' || (st === 'paused' && !!(this.net || this.bw));
    // chunk streaming continues except when paused (so the world fills in), faster while the land around the
    // player is still missing (after a portal, a respawn, a teleport)
    this.updateChunks(st === 'paused' ? 4 : this.travelWait > 0.1 ? 24 : 8, p.pos);

    if (running) {
      this.time = (this.time + dt / DAY_LENGTH) % 1;
      const pc = this.world.getChunk(Math.floor(p.pos.x / CS), Math.floor(p.pos.z / CS));
      const ready = pc && pc.meshed;
      this.travelWait = ready ? 0 : this.travelWait + dt;
      if (ready && st !== 'dead') {
        const k = this.keys;
        const input = st === 'playing' ? this.touch.addInput({
          forward: k.KeyW || k.ArrowUp, back: k.KeyS || k.ArrowDown, left: k.KeyA || k.ArrowLeft, right: k.KeyD || k.ArrowRight,
          jump: k.Space, sprint: (this.wSprint && k.KeyW) || ((k.ShiftLeft || k.ShiftRight) && !p.flying), down: k.ShiftLeft || k.ShiftRight || k.KeyC,
        }) : {};
        if (p.sleep) {
          // lying in bed: moving gets the player up
          if (this.riding) this.dismount(false, true);
          p.sleep.t += dt;
          p.pos.set(p.sleep.x, p.sleep.y, p.sleep.z); p.vel.set(0, 0, 0);
          if (p.hurtTime > 0) p.hurtTime -= dt;
          if (input.forward || input.back || input.left || input.right || input.jump || input.sprint) this.wake();
        } else if (this.riding) {
          // sitting in a minecart or a boat: it moves, the player goes along (a teleport or a portal gets them out)
          const v = this.riding;
          if (Math.hypot(p.pos.x - v.pos.x, p.pos.y - (v.seatY - SIT_DROP), p.pos.z - v.pos.z) > 2.5) this.dismount(false, true);
          else {
            this.vehicles.stepRidden(dt, input);
            if (this.riding) { this.seatPlayer(); p.ride(dt); }
          }
        } else {
          const wasWater = p.inWater;
          p.update(dt, input);
          if (!wasWater && p.inWater && p.vel.y < -4) Sound.splash();
        }
        this.updatePortal(dt);
      }
      if (!this.net || this.net.isHost) { this.portals.tick(); this.endFight.tick(dt); }
      if (st !== 'dead') this.checkSleepers();
      // the fishing bobber goes when the rod is put away
      if (this.hook) {
        const h = this.inventory.held;
        if (!h || h.id !== I.FISHING_ROD || st === 'dead' || !this.hook.update(dt, this.rodTip())) this.dropHook();
      }
      this.updateReload(dt);
      this.updateShield(dt);
      if (st === 'playing') {
        this.updateInteraction(dt);
        for (const b of [0, 1, 2]) { this.clickSeen[b] = true; if (this.lateUp[b]) this.releaseMouse(b); }
      } else { this.crack.visible = false; }
      // entities
      for (let i = this.entities.length - 1; i >= 0; i--) {
        if (!this.entities[i].update(dt)) { this.entities[i].dispose(); this.entities.splice(i, 1); }
      }
      this.attackTimer += dt;
      Sound.setListener(p.pos.x, p.eyeY, p.pos.z, p.yaw);
      if (this.bw) this.bw.tick(dt);
      this.mobs.update(dt);
      this.vehicles.update(dt);
      if (this.net) this.net.tick(dt);
      if (this.entities.length > 300) { this.entities[0].dispose(); this.entities.shift(); }
      this.particles.update(dt, this.world);
      this.bigParticles.update(dt, this.world);
      this.updateFlashes(dt);
      this.tickFurnaces(dt);
      this.weather.update(dt);
      this.fluids.tick(dt);
      if (!this.net || this.net.isHost) this.tickCrops(dt);
      this.tickBlockFx(dt);
      if (st === 'inventory') this.ui.tickContainer();
      this.updateFx(dt);
      this.autosaveTimer += dt;
      if (this.autosaveTimer > 45 && (st === 'playing' || (this.net && st !== 'dead'))) { this.autosaveTimer = 0; this.saveWorld(false); }
    }

    // camera
    const cam = this.camera;
    const moving = p.onGround && Math.hypot(p.vel.x, p.vel.z) > 0.5;
    const bob = moving && !p.flying ? Math.sin(p.walkDist * 2.2) * 0.035 : 0;
    cam.position.set(p.pos.x, p.pos.y + (p.sleep ? 0.3 : P_EYE + Math.abs(bob)), p.pos.z);
    cam.rotation.set(p.pitch, p.yaw, p.hurtTime > 0 ? Math.sin(p.hurtTime * 20) * 0.04 : 0);
    cam.rotation.x += 0.03 * this.hand.kick * this.hand.kick;   // a shot throws the view up for a moment
    // the world swims while a portal pulls the player in
    if (p.portalT > 0) { const k = Math.min(1, p.portalT / 4); cam.rotation.z += Math.sin(performance.now() / 300) * 0.06 * k; cam.rotation.x += Math.sin(performance.now() / 410) * 0.03 * k; }
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.12;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      cam.rotation.x += (Math.random() - 0.5) * s * 0.3;
      this.shake = Math.max(0, this.shake - dt * 1.2);
    }
    let targetFov = this.settings.fov + (p.sprinting ? 10 : 0) + (p.flying && p.sprinting ? 6 : 0);
    if (this.bowCharge > 0) targetFov *= 1 - 0.15 * this.bowPower();
    if (this.aiming) targetFov *= GUN_ZOOM;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 8);
    if (Math.abs(cam.fov - this.currentFov) > 0.05) { cam.fov = this.currentFov; cam.updateProjectionMatrix(); }
    const R = this.settings.renderDist;
    cam.far = Math.max(400, R * CS * 2);
    cam.updateProjectionMatrix();

    // sky / fog / light
    const headBlock = this.world.getBlock(Math.floor(cam.position.x), Math.floor(cam.position.y), Math.floor(cam.position.z));
    const underwater = isWater(headBlock), inLava = isLava(headBlock);
    const wx = this.weather;
    // the Nether: no sky, thick fog in the colour of the biome, a dim light everywhere
    // the End: its own dark sky, no day or night, a fixed dim light
    const dim = dimOf(cam.position.x), nether = dim === 'nether', end = dim === 'end';
    if (dim !== this.dimView) { this.dimView = dim; Sound.setDimension(dim); }
    const nfog = nether ? this.world.nether.fogColor(Math.floor(cam.position.x), Math.floor(cam.position.z)) : null;
    this.sky.update(this.time, cam.position, dt, R, underwater, wx, nfog, end);
    const u = this.mats.shared;
    u.daylight.value = end ? END_LIGHT : this.sky.daylight;
    u.ambient.value = nether ? 0.3 : end ? 0.26 : 0.035;
    WORLD_AMBIENT = nether ? 0.3 : end ? 0.26 : 0.06;
    // the same fog for the land and for everything on it (mobs, items, players, particles)
    let fogCol = this.sky.fogColor, fogFar = (R * CS - 6) * (1 - 0.3 * wx.rain), fogNear = fogFar * (0.55 - 0.25 * wx.rain);
    if (nether) { fogFar = Math.min(R * CS - 6, 88); fogNear = 6; }
    if (underwater) { fogNear = 1; fogFar = 26; }
    if (inLava) { fogCol = new THREE.Color(0xd04010); fogNear = 0.2; fogFar = 2.5; }
    u.fogColor.value.copy(fogCol);
    u.fogNear.value = fogNear; u.fogFar.value = fogFar;
    this.scene.fog.color.copy(fogCol);
    this.scene.fog.near = fogNear;
    this.scene.fog.far = fogFar;
    this.renderer.setClearColor(fogCol);
    wx.updateVisuals(dt, cam.position, underwater || nether || end);
    this.endFight.visuals(dt);

    // hand
    const held = this.inventory.held;
    this.hand.setItem(held ? held.id : 0);
    this.hand.setShield(!!this.inventory.offhand);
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

  // blocks near players that act over time, once a second: crops grow a stage now and then (about 1.5 minutes a
  // stage in daylight or torchlight), sugar cane grows up to 3 tall, monster spawners make monsters
  tickCrops(dt) {
    this.cropT += dt;
    if (this.cropT < 1) return;
    this.cropT = 0;
    this.fireBudget = 40;   // how many blocks fire may burn or spread to this second
    const w = this.world, players = this.allPlayers();
    for (const c of w.chunks.values()) {
      if (!c.ticks.size || !c.light) continue;
      const mx = c.cx * CS + 8, mz = c.cz * CS + 8;
      if (!players.some(p => Math.abs(p.pos.x - mx) < SIM_DIST && Math.abs(p.pos.z - mz) < SIM_DIST)) continue;
      for (const i of c.ticks) {
        const id = c.blocks[i], d = BLOCKS[id];
        if (!d || !d.tick) { c.ticks.delete(i); continue; }
        const x = c.cx * CS + (i & 15), y = i >> 8, z = c.cz * CS + ((i >> 4) & 15);
        if (d.fire) { this.tickFire(x, y, z, id); continue; }
        if (d.crop && d.crop.nether) {
          // nether wart: slowly, in any light (about 4 minutes a stage)
          if (d.crop.stage < 3 && Math.random() < 1 / 240) w.setBlock(x, y, z, id + 1);
          continue;
        }
        if (d.crop) {
          if (d.crop.stage >= 3 || Math.random() > 1 / 90) continue;
          const l = c.light[i];
          if (Math.max((l >> 4) * this.sky.daylight, l & 15) < 8) continue;
          w.setBlock(x, y, z, id + 1);
        } else if (id === B.SUGAR_CANE) {
          if (Math.random() > 1 / 120 || w.getBlock(x, y + 1, z) !== B.AIR) continue;
          let h = 1;
          while (h < 3 && w.getBlock(x, y - h, z) === B.SUGAR_CANE) h++;
          if (h < 3) w.setBlock(x, y + 1, z, B.SUGAR_CANE);
        } else if (id === B.CACTUS) {
          // a little slower than sugar cane, and only into a cell with nothing solid beside it
          if (Math.random() > 1 / 160 || w.getBlock(x, y + 1, z) !== B.AIR) continue;
          let h = 1;
          while (h < 3 && w.getBlock(x, y - h, z) === B.CACTUS) h++;
          if (h < 3 && !DIRS4.some(([dx, dz]) => B_SOLID[Math.max(0, w.getBlock(x + dx, y + 1, z + dz))])) w.setBlock(x, y + 1, z, B.CACTUS);
        } else if (d.spawner && Math.random() < 1 / 20) this.mobs.runSpawner(x, y, z, d.spawner);
      }
    }
  }

  // fire: on netherrack or magma (soul fire: soul sand, soul soil) it burns for ever; anywhere else it goes out
  // after a while, sooner in the rain. It burns flammable blocks next to it and spreads to the air around them.
  tickFire(x, y, z, id) {
    const w = this.world, below = w.getBlock(x, y - 1, z);
    const eternal = id === B.SOUL_FIRE ? below === B.SOUL_SAND || below === B.SOUL_SOIL : below === B.NETHERRACK || below === B.MAGMA;
    if (eternal) return;
    if (this.weather.rain > 0.3 && hasWeather(x) && this.weather.columnTop(x, z).y <= y + 1 && !this.weather.columnTop(x, z).dry && Math.random() < 0.6) { w.setBlock(x, y, z, B.AIR); return; }
    let fuel = B_FLAM[below] === 1;
    for (const [dx, dy, dz] of NB7) {
      if (!dx && !dy && !dz) continue;
      const nb = w.getBlock(x + dx, y + dy, z + dz);
      if (!(nb > 0 && B_FLAM[nb])) continue;
      fuel = true;
      if (Math.random() < 0.15 && this.fireBudget-- > 0) this.burnBlock(x + dx, y + dy, z + dz, nb);
    }
    if (Math.random() < (fuel ? 0.08 : 0.3)) { w.setBlock(x, y, z, B.AIR); return; }
    // jump to a cell close by that touches something that burns
    if (fuel && Math.random() < 0.35 && this.fireBudget-- > 0) {
      const nx = x + rnd(-1, 1), ny = y + rnd(-1, 2), nz = z + rnd(-1, 1);
      if (w.getBlock(nx, ny, nz) === B.AIR && this.flammableNear(nx, ny, nz)) w.setBlock(nx, ny, nz, B.FIRE);
    }
  }

  flammableNear(x, y, z) {
    for (const [dx, dy, dz] of NB7) { const b = this.world.getBlock(x + dx, y + dy, z + dz); if (b > 0 && B_FLAM[b]) return true; }
    return false;
  }

  // fire eats a block (TNT goes off instead); the flames may stay where it was
  burnBlock(x, y, z, id) {
    const w = this.world;
    if (isTNTBlock(id)) { this.igniteTNT(x, y, z, 0.5 + Math.random()); return; }
    w.setBlock(x, y, z, B.AIR);
    this.onBlockRemoved(x, y, z, false);
    const below = w.getBlock(x, y - 1, z);
    if (Math.random() < 0.5 && (B_SOLID[below] || this.flammableNear(x, y, z))) w.setBlock(x, y, z, B.FIRE);
  }

  // little effects around blocks near this player: flames in spawner cages, glyphs drifting from
  // bookshelves into an enchanting table, purple sparks around portals, smoke over fires
  tickBlockFx(dt) {
    this.fxT += dt;
    this.portalHumT = (this.portalHumT || 0) - dt; this.fireSoundT = (this.fireSoundT || 0) - dt;
    if (this.fxT < 0.1) return;
    this.fxT = 0;
    const w = this.world, p = this.player.pos, pcx = Math.floor(p.x) >> 4, pcz = Math.floor(p.z) >> 4;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = w.getChunk(pcx + dx, pcz + dz);
      if (!c || !c.ticks.size) continue;
      for (const i of c.ticks) {
        const id = c.blocks[i], d = BLOCKS[id];
        if (!d || (!d.spawner && id !== B.ENCHANT_TABLE && !d.portal && !d.fire && !d.endPortal && !d.gateway)) continue;
        const x = c.cx * CS + (i & 15), y = i >> 8, z = c.cz * CS + ((i >> 4) & 15);
        if (Math.abs(x - p.x) > 16 || Math.abs(y - p.y) > 12 || Math.abs(z - p.z) > 16) continue;
        if (d.endPortal || d.gateway) {
          // dark specks rising from an X더 포탈; a gateway sends a purple beam up into the sky
          if (Math.random() < 0.3) this.particles.emit(x + Math.random(), y + (d.gateway ? Math.random() : 0.8), z + Math.random(), 0.05, 0.05, 0.08, 0, 0.5, 0, 1, -0.3);
          if (d.gateway) for (let k = 0; k < 3; k++) this.particles.emit(x + 0.5 + (Math.random() - 0.5) * 0.3, y + 1 + Math.random() * 6, z + 0.5 + (Math.random() - 0.5) * 0.3, 0.75, 0.45, 1, 0, 3, 0, 0.6, -2);
        } else if (d.portal) {
          if (Math.random() < 0.2) {
            const ox = Math.random(), oz = Math.random();
            this.particles.emit(x + ox, y + Math.random(), z + oz, 0.55 + Math.random() * 0.3, 0.2, 0.9, (ox - 0.5) * 1.4, (Math.random() - 0.5) * 0.8, (oz - 0.5) * 1.4, 0.9, 0);
          }
          const dd = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y, z + 0.5 - p.z);
          if (dd < 6 && (this.portalHumT || 0) <= 0) { this.portalHumT = 3 + Math.random() * 4; Sound.portalHum(x + 0.5, y + 0.5, z + 0.5); }
        } else if (d.fire) {
          if (Math.random() < 0.35) this.particles.emit(x + 0.2 + Math.random() * 0.6, y + 0.8 + Math.random() * 0.4, z + 0.2 + Math.random() * 0.6, 0.32, 0.3, 0.3, 0, 1, 0, 0.9, -0.6);
          if (Math.random() < 0.25) this.particles.emit(x + 0.2 + Math.random() * 0.6, y + 0.3, z + 0.2 + Math.random() * 0.6, 1, d.fire === 2 ? 0.9 : 0.55, d.fire === 2 ? 1 : 0.1, 0, 1.2, 0, 0.35, -1.5);
          const dd = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y, z + 0.5 - p.z);
          if (dd < 10 && (this.fireSoundT || 0) <= 0) { this.fireSoundT = 0.8 + Math.random() * 1.5; Sound.fireCrackle(x + 0.5, y + 0.5, z + 0.5); }
        } else if (d.spawner) {
          this.particles.emit(x + 0.2 + Math.random() * 0.6, y + 0.2 + Math.random() * 0.6, z + 0.2 + Math.random() * 0.6, 1, 0.45 + Math.random() * 0.4, 0.1, 0, 0.6, 0, 0.35, -1);
          if (Math.random() < 0.5) this.particles.emit(x + Math.random(), y + 0.8, z + Math.random(), 0.3, 0.3, 0.32, 0, 0.8, 0, 0.6, -0.6);
        } else if (Math.random() < 0.6) {
          // a glyph from a random bookshelf two blocks away
          const ox = rnd(-2, 2), oz = rnd(-2, 2), oy = rnd(0, 1);
          if ((Math.abs(ox) === 2 || Math.abs(oz) === 2) && w.getBlock(x + ox, y + oy, z + oz) === B.BOOKSHELF) {
            const sx = x + ox + 0.5, sy = y + oy + 0.7, sz = z + oz + 0.5;
            this.particles.emit(sx, sy, sz, 0.75, 0.6, 1, (x + 0.5 - sx) * 1.4, 0.9, (z + 0.5 - sz) * 1.4, 0.7, 0.6);
          } else if (Math.random() < 0.15) this.particles.emit(x + Math.random(), y + 0.8, z + Math.random(), 0.75, 0.6, 1, 0, 0.6, 0, 0.6, 0);
        }
      }
    }
  }
}

// short effects at a spot in the world (played by every player)
function playWorldFx(g, kind, x, y, z) {
  const P = g.particles, R = Math.random, burst = (n, c, sp, up, life, grav) => {
    for (let i = 0; i < n; i++) {
      const col = typeof c === 'function' ? c() : c;
      P.emit(x + (R() - 0.5) * 0.6, y + (R() - 0.5) * 0.4, z + (R() - 0.5) * 0.6, col[0], col[1], col[2], (R() - 0.5) * sp, up * (0.5 + R()), (R() - 0.5) * sp, life * (0.7 + R() * 0.6), grav);
    }
  };
  switch (kind) {
    case 'fizz': Sound.fizz(x, y, z); burst(10, () => { const v = 0.6 + R() * 0.3; return [v, v, v]; }, 1, 1.5, 0.9, -1); break;
    case 'heart': burst(7, [1, 0.22, 0.32], 0.8, 1.2, 1, -0.4); break;
    case 'smoke': burst(8, [0.45, 0.45, 0.45], 0.8, 1, 0.9, -0.5); break;
    case 'happy': burst(10, [0.35, 1, 0.35], 1.5, 1, 0.9, -0.3); break;
    case 'xpsplash': Sound.glass(x, y, z); burst(24, () => [0.4 + R() * 0.3, 0.3, 0.9 + R() * 0.1], 5, 2.5, 0.7, 6); break;
    case 'egg': Sound.eggBreak(x, y, z); burst(10, [0.95, 0.92, 0.82], 3, 2, 0.5, 14); break;
    case 'spawn': burst(12, [0.5, 0.5, 0.5], 1.2, 1, 0.8, -0.6); burst(6, [1, 0.6, 0.15], 1, 1, 0.4, -1); break;
    case 'enchant': burst(20, () => [0.7 + R() * 0.3, 0.5 + R() * 0.3, 1], 2, 1.5, 1, -0.2); break;
    // an X더맨 (or a pearl's thrower, or the dragon egg) vanishing or appearing
    case 'ender': Sound.enderTp(x, y, z); for (let i = 0; i < 24; i++) P.emit(x + (R() - 0.5) * 0.8, y + (R() - 0.5) * 2.4, z + (R() - 0.5) * 0.8, 0.6 + R() * 0.3, 0.15, 0.85, (R() - 0.5) * 2, (R() - 0.5) * 2, (R() - 0.5) * 2, 0.7 + R() * 0.4, 0); break;
    case 'eyebreak': Sound.glass(x, y, z); burst(16, () => [0.3, 0.7 + R() * 0.3, 0.5], 3, 2, 0.7, 8); break;
    // a hit stopped by a shield; a shield broken, or knocked aside by an axe
    case 'shield': Sound.shieldBlock(x, y, z); burst(5, () => [1, 0.8 + R() * 0.2, 0.45], 4, 1.2, 0.25, 8); break;
    case 'shieldbreak': Sound.shieldBreak(x, y, z); burst(14, () => (R() < 0.5 ? [0.5, 0.35, 0.2] : [0.13, 0.48, 0.5]), 4, 2.5, 0.7, 14); break;
    case 'fireball': Sound.fireball(x, y, z); break;
    case 'build': {
      const vol = 0.7 * (1 - g.player.pos.distanceTo(new THREE.Vector3(x, y, z)) / 16);
      if (vol > 0.01) Sound.matSound('cloth', 1.1, vol);
      burst(3, [0.9, 0.9, 0.9], 0.8, 0.6, 0.4, 2);
      break;
    }
    case 'breath': Sound.fireball(x, y, z); burst(24, () => [0.7 + R() * 0.3, 0.2, 0.85], 4, 1.5, 0.8, -0.3); break;
  }
}
