// Listen stats Worker: anonymous, aggregate-only listening counts.
// Routes (mounted at listen.dayaweb.org/api/*):
//   POST /api/event    one event from the player
//   GET  /api/summary  public counts per book, cached for 5 minutes
// Stored per row: day, hour, event, book, chapter, app, country, device class, referrer
// category, and a count. No IPs, no user agents, no identifiers, no cookies.

const EVENTS = new Set(['chapter_start', 'play', 'chapter_complete', 'book_complete', 'app_tap', 'download_start']);
const APPS = new Set(['apple', 'overcast', 'pocketcasts', 'antennapod', 'podcastaddict', 'copy']);
const REFS = new Set(['direct', 'search', 'social', 'dayaweb', 'other']);
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|curl|wget|python|httpclient|go-http|java\//i;
const RATE_LIMIT = 120;          // events per source per 10 minutes
const RATE_WINDOW = 10 * 60e3;

// Short-lived, in-memory only (per Worker instance). Keys are salted hashes, never stored.
const buckets = new Map();
let catalog = null, catalogAt = 0;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/api/event' && req.method === 'POST') return await handleEvent(req, env);
      if (url.pathname === '/api/summary' && req.method === 'GET') return await handleSummary(req, env, ctx);
    } catch (err) {
      console.error(err);
      return new Response('Error', { status: 500 });
    }
    return new Response('Not found', { status: 404 });
  },
};

const noContent = () => new Response(null, { status: 204 });
const bad = (msg) => new Response(msg, { status: 400 });

async function handleEvent(req, env) {
  const origin = req.headers.get('origin');
  const allowed = [new URL(env.SITE_URL).origin, ...(env.EXTRA_ORIGINS || '').split(',').filter(Boolean)];
  if (origin && !allowed.includes(origin)) return new Response('Forbidden', { status: 403 });

  const ua = req.headers.get('user-agent') || '';
  if (!ua || BOT.test(ua)) return noContent(); // ignore quietly

  if (await limited(req)) return new Response('Too many', { status: 429 });

  const text = await req.text();
  if (text.length > 2048) return bad('Too large');
  let e;
  try { e = JSON.parse(text); } catch { return bad('Bad JSON'); }
  if (!e || !EVENTS.has(e.type)) return bad('Unknown event');

  const books = await getCatalog(env);
  const book = books.get(e.book);
  if (!book) return bad('Unknown book');

  let chapter = -1;
  if (['chapter_start', 'play', 'chapter_complete'].includes(e.type)) {
    const ch = book.chapters.get(Number(e.chapter));
    if (!ch) return bad('Unknown chapter');
    chapter = Number(e.chapter);
    if (e.type === 'chapter_complete') {
      // Reject impossible completions: must have heard most of the chapter.
      const heard = Number(e.heard);
      if (!(heard >= 0.75 * ch.duration) || heard > 3 * ch.duration) return bad('Implausible');
    }
  }
  let app = '';
  if (e.type === 'app_tap') {
    if (!APPS.has(e.app)) return bad('Unknown app');
    app = e.app;
  }

  const now = new Date();
  const row = {
    day: now.toISOString().slice(0, 10),
    hour: now.getUTCHours(),
    event: e.type,
    book: e.book,
    chapter,
    app,
    country: /^[A-Z]{2}$/.test(req.cf?.country || '') ? req.cf.country : 'XX',
    device: deviceClass(ua),
    ref: REFS.has(e.ref) ? e.ref : 'other',
  };
  await env.DB.prepare(
    `INSERT INTO counts (day, hour, event, book, chapter, app, country, device, ref, n)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1)
     ON CONFLICT (day, hour, event, book, chapter, app, country, device, ref) DO UPDATE SET n = n + 1`
  ).bind(row.day, row.hour, row.event, row.book, row.chapter, row.app, row.country, row.device, row.ref).run();
  return noContent();
}

function deviceClass(ua) {
  if (/iPad|Tablet|Nexus (7|9|10)|SM-T|Kindle|Silk/i.test(ua)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'mobile';
  return 'desktop';
}

async function limited(req) {
  const ip = req.headers.get('cf-connecting-ip') || '';
  // Salted with the hour so the key cannot be linked across hours. Held in memory only.
  const salt = new Date().toISOString().slice(0, 13);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ip));
  const key = btoa(String.fromCharCode(...new Uint8Array(digest).slice(0, 8)));
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.start > RATE_WINDOW) { buckets.set(key, { start: now, n: 1 }); prune(now); return false; }
  b.n++;
  return b.n > RATE_LIMIT;
}
function prune(now) {
  if (buckets.size < 5000) return;
  for (const [k, b] of buckets) if (now - b.start > RATE_WINDOW) buckets.delete(k);
}

async function getCatalog(env) {
  if (catalog && Date.now() - catalogAt < 5 * 60e3) return catalog;
  const res = await fetch(new URL('books.json', env.SITE_URL), { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new Error(`books.json ${res.status}`);
  const lib = await res.json();
  catalog = new Map(lib.books.map((b) => [b.slug, { chapters: new Map(b.chapters.map((c) => [c.number, c])) }]));
  catalogAt = Date.now();
  return catalog;
}

async function handleSummary(req, env, ctx) {
  const cache = caches.default;
  const key = new Request(new URL('/api/summary', req.url).href);
  const hit = await cache.match(key);
  if (hit) return hit;
  const { results } = await env.DB.prepare(
    `SELECT book, event, SUM(n) AS n FROM counts WHERE event IN ('book_complete', 'play') GROUP BY book, event`
  ).all();
  const books = {};
  for (const r of results) {
    books[r.book] ||= { complete: 0, plays: 0 };
    if (r.event === 'book_complete') books[r.book].complete = r.n;
    if (r.event === 'play') books[r.book].plays = r.n;
  }
  const res = new Response(JSON.stringify({ books, updated: new Date().toISOString() }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
