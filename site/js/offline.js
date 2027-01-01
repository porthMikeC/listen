// "Download for offline": saves every chapter into the Cache API. The service worker
// then serves those copies, including the byte-range requests audio seeking makes.
export const AUDIO_CACHE = 'listen-audio-v1';

const supported = () => 'caches' in window && 'serviceWorker' in navigator;
export const isSupported = supported;

const playable = (bk) => bk.chapters.filter((c) => c.file);

/** { saved, total } chapters already in the cache. */
export async function status(bk, urlFor) {
  const chs = playable(bk);
  if (!supported()) return { saved: 0, total: chs.length };
  const cache = await caches.open(AUDIO_CACHE);
  let saved = 0;
  for (const c of chs) if (await cache.match(urlFor(c.file))) saved++;
  return { saved, total: chs.length };
}

const active = new Map(); // slug -> AbortController
export const isDownloading = (slug) => active.has(slug);
export function cancel(slug) {
  active.get(slug)?.abort();
}

/**
 * Download every chapter not yet saved. Resumable: chapters already saved are skipped.
 * onProgress({ done, total, current }) where current is 0..1 for the chapter in flight.
 */
export async function download(bk, urlFor, onProgress) {
  if (!supported()) throw new Error('Offline saving is not supported in this browser.');
  if (active.has(bk.slug)) return;
  const ctrl = new AbortController();
  active.set(bk.slug, ctrl);
  try {
    try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
    const cache = await caches.open(AUDIO_CACHE);
    const chs = playable(bk);
    let done = 0;
    for (const c of chs) {
      const url = urlFor(c.file);
      if (await cache.match(url)) { done++; onProgress({ done, total: chs.length, current: 0 }); continue; }
      const res = await fetch(url, { mode: 'cors', signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`Chapter ${c.number}: server said ${res.status}`);
      const size = Number(res.headers.get('content-length')) || c.bytes || 0;
      const type = res.headers.get('content-type') || 'audio/mpeg';
      const reader = res.body.getReader();
      const parts = [];
      let got = 0;
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        parts.push(value);
        got += value.length;
        onProgress({ done, total: chs.length, current: size ? Math.min(1, got / size) : 0 });
      }
      const blob = new Blob(parts, { type });
      await cache.delete(url, { ignoreSearch: true }); // drop an older version of this recording
      await cache.put(url, new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' } }));
      done++;
      onProgress({ done, total: chs.length, current: 0 });
    }
  } finally {
    active.delete(bk.slug);
  }
}

export async function remove(bk, urlFor) {
  if (!supported()) return;
  cancel(bk.slug);
  const cache = await caches.open(AUDIO_CACHE);
  await Promise.all(playable(bk).map((c) => cache.delete(urlFor(c.file), { ignoreSearch: true })));
}
