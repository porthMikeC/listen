// One page per book at /book/<slug>, so a shared link shows that book's title and cover.
// Each is a copy of index.html with its own preview tags; app.js then opens the book.
//   node tools/build-pages.mjs      run after changing index.html or books.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const lib = JSON.parse(fs.readFileSync(path.join(site, 'books.json'), 'utf8'));
const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = path.join(site, 'book');
fs.mkdirSync(out, { recursive: true });

for (const b of lib.books.filter((x) => !x.hidden)) {
  const tags = {
    'og:title': `${b.title} by ${b.author}`,
    'og:description': b.description,
    'og:image': new URL(b.badge, lib.site.audioBase).href,
    'og:url': `${lib.site.siteUrl}book/${b.slug}`,
  };
  let page = html;
  for (const [k, v] of Object.entries(tags)) {
    const re = new RegExp(`(<meta property="${k}" content=")[^"]*`);
    if (!re.test(page)) throw new Error(`index.html has no ${k} tag`);
    page = page.replace(re, (_, a) => a + esc(v));
  }
  fs.writeFileSync(path.join(out, `${b.slug}.html`), page);
  console.log(`site/book/${b.slug}.html`);
}
