/* 뷰티캠 서비스워커 v3.2.1 — 정적 파일만 다룸 (카메라 스트림·getUserMedia는 건드리지 않음)
 * 캐시 v6: HTML·JS·CSS·manifest는 네트워크 우선(HTTP 캐시도 no-store로 우회) → 새 배포가 첫 실행에 바로 반영,
 * 네트워크가 끊겼을 때만 캐시 폴백. 아이콘(icons/)만 캐시 우선 유지. */
const CACHE = 'beautycam-v6';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/favicon-64.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // HTTP 캐시까지 우회(cache: 'no-store')해 설치 시점의 최신 바이트로 채움
      .then((cache) => Promise.all(ASSETS.map((u) =>
        fetch(u, { cache: 'no-store' }).then((res) => {
          if (!res || !res.ok) throw new Error('precache failed: ' + u);
          return cache.put(u, res);
        })
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function remember(key, res) {
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // 아이콘만 캐시 우선(거의 안 바뀌는 이미지)
  if (url.pathname.indexOf('/icons/') !== -1) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => remember(req, res)))
    );
    return;
  }

  // 문서·HTML·JS·CSS·manifest: 네트워크 우선(HTTP 캐시 우회) → 실패 시에만 캐시 폴백
  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => remember(req.mode === 'navigate' ? './index.html' : req, res))
      .catch(() =>
        caches.match(req)
          .then((hit) => hit || caches.match(req, { ignoreSearch: true }))
          .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : null))
          .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./') : null))
          .then((hit) => hit || Response.error())
      )
  );
});
