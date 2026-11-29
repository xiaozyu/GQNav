// 離線快取：自己網站的檔案「網路優先、失敗用快取」；地圖圖磚不存
const CACHE = 'gqnav2-v2';
const SHELL = ['./', './index.html', './css/app.css', './js/main.js', './manifest.json', './icon-192.png', './apple-touch-icon.png'];
const LIBS = ['unpkg.com', 'cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url), lib = LIBS.includes(u.hostname);
  if (u.origin !== location.origin && !lib) return;
  if (/\.pdf$/i.test(u.pathname)) return;          // 圖資 PDF 交給圖層自己的快取（gq2-pdf-v*），這裡不重複存
  if (lib) { e.respondWith(caches.match(r).then(h => h || fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); return res; }))); return; }
  e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); return res; }).catch(() => caches.match(r)));
});
