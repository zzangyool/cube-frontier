'use strict';
// ===== Service worker: keeps a copy of the game, so the installed app also opens without internet =====
// (registered by js/app.js.) The network always comes first, so an update to the game shows up at the next start and
// there is no version number to raise here. The copy is only used when the network doesn't answer.

const CACHE = 'cube-frontier';
const HOME = self.registration.scope;   // the page, under one name whatever ?room=... it was opened with
const SLOW = 6000;                      // ms the page may take before the copy opens instead
const offline = new Set();              // pages opened from the copy: their scripts come from it too, so old and new never mix

// the first visit: copy the page and every file it names (read from the page itself, so there is no list to keep)
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const page = await fetch(HOME, { cache: 'no-cache' });
    if (!page.ok) throw new Error('page: ' + page.status);
    const names = [...(await page.clone().text()).matchAll(/\b(?:src|href)="([^":]+)"/g)].map(m => m[1]);
    const cache = await caches.open(CACHE);
    await cache.addAll([...new Set(names)].map(n => new Request(n, { cache: 'no-cache' })));
    await cache.put(HOME, page);
  })());
});

self.addEventListener('fetch', e => {
  const r = e.request, url = r.url.split(/[?#]/)[0];
  if (r.method !== 'GET' || !url.startsWith(HOME)) return;
  if (r.mode !== 'navigate') e.respondWith(file(e));
  else if (url === HOME || url === HOME + 'index.html') e.respondWith(page(e));
});

async function page(e) {
  const saved = await caches.match(HOME, { cacheName: CACHE });
  const ctl = new AbortController(), timer = saved && setTimeout(() => ctl.abort(), SLOW);
  try {
    const res = await fetch(HOME, { cache: 'no-cache', signal: ctl.signal });
    clearTimeout(timer);
    if (res.ok) { keep(e, HOME, res); return res; }
    if (!saved) return res;
  } catch (err) { if (!saved) throw err; }
  offline.add(e.resultingClientId);
  return saved;
}

async function file(e) {
  const saved = await caches.match(e.request, { cacheName: CACHE });
  if (saved && offline.has(e.clientId)) return saved;
  try {
    const res = await fetch(e.request, { cache: 'no-cache' });
    if (res.ok) keep(e, e.request, res);
    return res.ok || !saved ? res : saved;
  } catch (err) { if (saved) return saved; throw err; }
}

function keep(e, key, res) {
  const copy = res.clone();
  e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)).catch(() => { /* no room: play on without a copy */ }));
}
