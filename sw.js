// 서비스워커 (v2): 앱 파일은 "네트워크 우선"으로 받아서, 새 버전을 올리면 폰에서도 곧바로 새 화면이 뜹니다.
// 인터넷이 안 될 때만 저장해 둔 이전 화면을 보여줍니다. 급식소/일지 등 실제 데이터는 항상 Google Sheets에서 새로 불러옵니다.
const CACHE_NAME = 'cat-patrol-shell-v15';
const SHELL_FILES = ['./', './index.html', './manifest.json', './config.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)).catch(()=>{})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Google Sheets API, 폰트 등 외부 요청은 건드리지 않음
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(()=>{});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
