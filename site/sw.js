// Listen service worker.
// - App shell and books.json: network first, cached copy when offline.
// - Book badges and feed QR codes: cached copy at once, refreshed in the background.
// - Audio: served from the offline cache when the book was downloaded, with proper
//   byte-range (206) responses so seeking works; otherwise straight from the network.
const VERSION = 'v9';
const SHELL = `listen-shell-${VERSION}`;
const IMAGES = 'listen-images-v2';
const AUDIO = 'listen-audio-v1'; // must match js/offline.js

const SHELL_FILES = [
  '/', '/index.html', '/books.json', '/manifest.webmanifest', '/css/app.css',
  '/js/app.js', '/js/util.js', '/js/icons.js', '/js/store.js', '/js/stats.js',
  '/js/player.js', '/js/offline.js', '/js/install.js', '/js/sheet.js', '/js/full.js',
  '/icons/favicon-48.png', '/img/logo.png', '/icons/icon-192.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = new Set([SHELL, IMAGES, AUDIO]);
    for (const k of await caches.keys()) if (k.startsWith('listen-') && !keep.has(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isAudio = (req, url) => req.destination === 'audio' || /\.(mp3|m4a|wav|ogg)$/i.test(url.pathname);
const isImage = (req, url) => req.destination === 'image' || /\.(png|jpe?g|webp|svg)$/i.test(url.pathname);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;
  if (isAudio(req, url)) { e.respondWith(audio(req)); return; }
  if (url.origin === location.origin && url.pathname.startsWith('/feeds/') && url.pathname.endsWith('.xml')) return;
  if (isImage(req, url)) { e.respondWith(cachedThenRefresh(e, IMAGES)); return; }
  if (url.origin === location.origin) { e.respondWith(networkFirst(req)); }
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const key = req.mode === 'navigate' ? '/index.html' : req;
  try {
    const res = await fetch(req);
    // /book/<slug> is the same page with that book's link preview: don't keep it as the home page.
    const keep = req.mode !== 'navigate' || new URL(req.url).pathname === '/';
    if (keep && res.ok && res.type === 'basic') cache.put(key, res.clone());
    return res;
  } catch {
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    throw new Error('offline');
  }
}

async function cachedThenRefresh(e, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(e.request);
  const fresh = fetch(e.request).then(async (res) => {
    if (res.ok || res.type === 'opaque') await cache.put(e.request, res.clone());
    return res;
  });
  if (!hit) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return hit;
}

async function audio(req) {
  const cache = await caches.open(AUDIO);
  let hit = await cache.match(req.url);
  if (!hit) {
    // A corrected recording has a new ?v=. Use it when online; offline, the older saved copy will do.
    try { return await fetch(req); } catch (err) {
      hit = await cache.match(req.url, { ignoreSearch: true });
      if (!hit) throw err;
    }
  }
  const range = req.headers.get('range');
  if (!range) return hit;
  const blob = await hit.blob();
  const size = blob.size;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? Number(m[1]) : NaN;
  let end = m && m[2] ? Number(m[2]) : NaN;
  if (Number.isNaN(start)) { start = size - (Number.isNaN(end) ? size : end); end = size - 1; } // suffix range
  if (Number.isNaN(end) || end >= size) end = size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': hit.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}
