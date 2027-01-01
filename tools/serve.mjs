// Local preview server with byte-range support (needed for audio seeking).
//   node tools/serve.mjs            serves site/ exactly as it will be published (empty library)
//   node tools/serve.mjs --sample   swaps in the throwaway test book from dev/sample/
// /api/* is stubbed: events are logged to the console, the summary is empty.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(root, 'site');
const SAMPLE = path.join(root, 'dev', 'sample');
const sample = process.argv.includes('--sample');
const portArg = process.argv.indexOf('--port');
const PORT = Number(portArg > 0 ? process.argv[portArg + 1] : process.env.PORT || (sample ? 8131 : 8130));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.xml': 'application/rss+xml; charset=utf-8', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8',
};

function resolve(urlPath) {
  const p = decodeURIComponent(urlPath);
  if (sample) {
    if (p === '/books.json') return path.join(SAMPLE, 'books.json');
    if (p.startsWith('/feeds/')) return path.join(SAMPLE, 'feeds', p.slice(7));
    if (p.startsWith('/dev-audio/')) return path.join(SAMPLE, 'media', p.slice(11));
  }
  if (/^\/book\/[a-z0-9-]+$/.test(p)) return path.join(SITE, `${p}.html`); // as Cloudflare does
  return path.join(SITE, p === '/' ? 'index.html' : p);
}

function sendFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { stat = null; }
  if (!stat || !stat.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const base = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' };
  const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (range) {
    let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    end = Math.min(end, stat.size - 1);
    if (start >= stat.size || start > end) { res.writeHead(416, { 'content-range': `bytes */${stat.size}` }); res.end(); return; }
    res.writeHead(206, { ...base, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'content-length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...base, 'content-length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/event' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
    req.on('end', () => { console.log('[stats]', body); res.writeHead(204); res.end(); });
    return;
  }
  if (url.pathname === '/api/summary') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ books: {} }));
    return;
  }
  const file = resolve(url.pathname);
  if (!file.startsWith(SITE) && !file.startsWith(SAMPLE)) { res.writeHead(403); res.end(); return; }
  sendFile(req, res, file);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Listen ${sample ? '(with sample book) ' : ''}at http://localhost:${PORT}/`);
});
