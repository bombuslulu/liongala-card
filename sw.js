// 大獅之夜：離線快取。本站檔案一律「先連網、連不上才用快取」，所以有網路時永遠是最新版；
// 斷網時用上次看到的版本打開網頁。Firebase 資料不經過這裡（由頁面自己暫存與補傳）。
const CACHE = 'lg26-v1';
const SHELL = ['./', 'index.html', 'admin.html', 'guests.json', 'kv.jpg', 'kv-wide.jpg', 'seatmap.jpg'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const timeout = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 字型：有快取就先用（字型不會變）
  if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === 'opaque') c.put(req, r.clone());
      return r;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  if (url.searchParams.has('ping')) return;  // 後台網速測試：一定要真的連網
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
    try {
      return await timeout(net, 6000);
    } catch (err) {
      const hit = await c.match(req) || await c.match(req, { ignoreSearch: true }) ||
        (req.mode === 'navigate' ? await c.match(url.pathname.endsWith('admin.html') ? 'admin.html' : 'index.html') : null);
      if (hit) return hit;
      return net;  // 沒有快取：網路慢就繼續等
    }
  })());
});
