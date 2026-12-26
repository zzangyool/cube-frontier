'use strict';
// ===== The game as an app: installing it on the home screen, and full screen =====
// Installed from a web address (https), the game opens from its own icon without the browser's bars (manifest.json) and
// also without internet (sw.js). Android's browsers hand the page an install prompt to show; on an iPhone or iPad, and in
// browsers without one, the player has to use the browser's own menu, so the install screen explains how.
// In the browser, a button turns full screen on where the browser allows it (not on an iPhone).

const APP_GUIDE = {
  done: `<p>설치했습니다! 이제 홈 화면의 <b>큐브 프론티어</b> 아이콘으로 열면 전체화면으로 플레이할 수 있습니다.</p>
    <p class="lan-meta">아이콘이 나타나기까지 잠시 걸릴 수 있습니다. 여기서 만든 월드는 앱에도 그대로 있습니다.</p>`,
  ios: `<ol><li>브라우저의 <b>공유</b> 버튼(네모에서 화살표가 위로 나가는 모양)을 누릅니다. 안 보이면 <b>⋯</b> 메뉴 안에 있습니다.</li>
    <li><b>홈 화면에 추가</b>를 고릅니다. <b>웹 앱으로 열기</b>가 보이면 켜 둡니다.</li>
    <li><b>추가</b>를 누르고, 홈 화면의 <b>큐브 프론티어</b> 아이콘으로 엽니다.</li></ol>
    <p class="lan-meta">아이폰·아이패드에서는 앱의 저장 공간이 브라우저와 따로입니다. 여기서 만든 월드는 <b>월드 불러오기 → 내보내기</b>로 파일을 만든 뒤, 앱의 <b>월드 가져오기</b>로 옮기세요.</p>`,
  menu: `<ol><li>브라우저의 메뉴(<b>⋮</b> 또는 <b>≡</b>)를 엽니다.</li>
    <li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 고르고 <b>설치</b>를 누릅니다.</li>
    <li>홈 화면의 <b>큐브 프론티어</b> 아이콘으로 엽니다.</li></ol>
    <p class="lan-meta">메뉴에 없으면 이미 설치되어 있는지 확인하거나, Chrome으로 이 주소를 여세요.</p>`,
  inapp: `<p>지금은 카카오톡 같은 앱 안의 브라우저라서 설치할 수 없습니다.</p>
    <p>메뉴에서 <b>다른 브라우저로 열기</b>를 골라 <b>Chrome</b>(아이폰·아이패드는 <b>Safari</b>)으로 연 뒤, <b>앱 설치</b>를 다시 누르세요.</p>`,
  insecure: `<p>앱 설치는 <b>https</b>로 시작하는 주소에서만 됩니다.</p>
    <p>웹에 올린 게임의 주소를 휴대폰의 Chrome이나 Safari로 열어 설치하세요. LAN 서버 주소나 파일로 연 게임은 설치할 수 없습니다.</p>`,
};

const App = {
  // opened from the home screen? (asked at the start: full screen in the browser looks the same later)
  installed: navigator.standalone === true || window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches,
  prompt: null,   // the browser's install prompt, once it offers one

  start() {
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); this.prompt = e; });
    window.addEventListener('appinstalled', () => {
      this.installed = true;
      this.update();
      const ui = window.game && window.game.ui;
      if (ui && window.game.state === 'title') this.guide(ui, 'done');
    });
    document.addEventListener('fullscreenchange', () => this.update());
    this.update();
    // the LAN server's pages do without: they need that server anyway
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.CUBE_LAN_SERVER)
      window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('no offline copy', e)));
  },

  // show the buttons that do something here
  update() {
    const full = !!document.fullscreenElement;
    const can = full || (document.fullscreenEnabled && !window.matchMedia('(display-mode: fullscreen)').matches);
    document.querySelectorAll('[data-action="install"]').forEach(b => b.classList.toggle('hidden', this.installed));
    document.querySelectorAll('[data-action="fullscreen"]').forEach(b => {
      b.classList.toggle('hidden', !can);
      b.textContent = full ? '전체화면 끄기' : '전체화면';
    });
  },

  toggleFullscreen() {
    const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (p && p.catch) p.catch(e => console.warn('full screen refused', e));
  },

  install(ui) {
    const p = this.prompt;
    if (p) { this.prompt = null; p.prompt(); return; }   // (it can be shown once; the browser offers a new one later)
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\//i.test(ua)) this.guide(ui, 'inapp');
    else if (ios) this.guide(ui, 'ios');
    else this.guide(ui, window.isSecureContext && location.protocol !== 'file:' ? 'menu' : 'insecure');
  },

  guide(ui, which) { $('install-text').innerHTML = APP_GUIDE[which]; ui.show('screen-install'); },
};

App.start();
