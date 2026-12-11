'use strict';
// ===== Bootstrap =====
(function () {
  try {
    initRegistry();
    window.game = new Game();
    // an invite link (?room=CODE) opens the join screen with the code filled in
    const room = new URLSearchParams(location.search).get('room');
    if (room) window.game.ui.openJoin('', room);
  } catch (e) {
    console.error(e);
    document.body.innerHTML = `<div style="padding:40px;color:#fff;font-family:sans-serif">
      <h2>게임을 시작할 수 없습니다</h2><p>WebGL을 지원하는 최신 브라우저(Chrome, Edge, Firefox)에서 실행해 주세요.</p>
      <pre style="color:#f88">${String(e && e.stack || e)}</pre></div>`;
  }
})();
