// Builds one podcast RSS feed (and a QR code of its address) per book from books.json.
//   node tools/build-feeds.mjs                  site/books.json -> site/feeds/
//   node tools/build-feeds.mjs --in X --out Y   other files (used for the sample book)
//   node tools/build-feeds.mjs --check          validate books.json only
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { readLibrary, validateLibrary } from './lib/books.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const IN = path.resolve(arg('--in', path.join(root, 'site', 'books.json')));
const OUT = path.resolve(arg('--out', path.join(root, 'site', 'feeds')));
const checkOnly = process.argv.includes('--check');

const lib = readLibrary(IN);
const { errors, warnings } = validateLibrary(lib);
warnings.forEach((w) => console.warn('warning:', w));
if (errors.length) {
  errors.forEach((e) => console.error('error:', e));
  process.exit(1);
}
console.log(`${path.relative(root, IN)}: ${lib.books.length} book(s), OK`);
if (checkOnly) process.exit(0);

const x = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = (p, base) => new URL(p, base).href;
const name = (c) => c.label || (c.number === 0 ? 'Introduction' : `Chapter ${c.number}`);

function seasons(book) {
  // Serial order with parts as seasons. Chapters outside any part take the nearest part.
  const out = book.chapters.map((c) => c.part ?? null);
  let lastSeen = null;
  for (let i = 0; i < out.length; i++) { if (out[i] != null) lastSeen = out[i]; else if (lastSeen != null) out[i] = lastSeen; }
  const first = out.find((p) => p != null) ?? null;
  return out.map((p) => p ?? first);
}

function feed(book) {
  const site = { ...lib.site, audioBase: abs(lib.site.audioBase, lib.site.siteUrl) };
  const feedPath = book.feed || `feeds/${book.slug}.xml`;
  const feedUrl = abs(feedPath, site.siteUrl);
  const page = `${site.siteUrl}#/book/${book.slug}`;
  const art = abs(book.badge, site.audioBase);
  const rights = book.rights || `First published in ${book.year}. This text is in the public domain.`;
  const desc = [
    book.description,
    `Public domain: ${rights}`,
    book.source ? `Text source: ${book.source}` : null,
    `Narration: ${book.narration || 'AI-generated'}. The voice is synthetic, not a human reader.`,
    `Free from Listen (listen.dayaweb.org). No sign-up.`,
  ].filter(Boolean).join('\n\n');
  const base = Date.parse(book.added || '2026-01-01T00:00:00Z');
  const seas = seasons(book);
  let ep = 0;
  const items = book.chapters.map((c, i) => {
    if (!c.file) return '';
    ep++;
    const title = `${name(c) === c.title ? '' : `${name(c)}: `}${c.title}${c.subtitle ? ` (${c.subtitle})` : ''}`;
    const part = (book.parts || []).find((p) => p.id === c.part);
    return `
    <item>
      <title>${x(title)}</title>
      <itunes:title>${x(title)}</itunes:title>
      <itunes:episode>${ep}</itunes:episode>
      ${seas[i] != null ? `<itunes:season>${seas[i]}</itunes:season>` : ''}
      <itunes:episodeType>full</itunes:episodeType>
      <description>${x(`${book.title}, ${name(c)}${part ? ` (Part ${part.id}${part.title && part.title !== `Part ${part.id}` ? `: ${part.title}` : ''})` : ''}. ${c.title}. Read by an AI voice.`)}</description>
      <guid isPermaLink="false">listen.dayaweb.org/${x(book.slug)}/${c.number}</guid>
      <pubDate>${new Date(base + ep * 60000).toUTCString()}</pubDate>
      <enclosure url="${x(abs(c.file, site.audioBase))}" length="${c.bytes || 0}" type="audio/mpeg"/>
      <itunes:duration>${Math.round(c.duration)}</itunes:duration>
      <itunes:explicit>false</itunes:explicit>
      <link>${x(page)}</link>
    </item>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${x(book.title)}</title>
    <link>${x(page)}</link>
    <atom:link href="${x(feedUrl)}" rel="self" type="application/rss+xml"/>
    <language>en</language>
    <copyright>${x(`Text: public domain. ${rights}`)}</copyright>
    <description>${x(desc)}</description>
    <itunes:summary>${x(desc)}</itunes:summary>
    <itunes:author>${x(book.author)}</itunes:author>
    <itunes:type>serial</itunes:type>
    <itunes:image href="${x(art)}"/>
    <image><url>${x(art)}</url><title>${x(book.title)}</title><link>${x(page)}</link></image>
    <itunes:category text="Arts"><itunes:category text="Books"/></itunes:category>
    <itunes:explicit>false</itunes:explicit>
    <itunes:owner><itunes:name>Dayaweb</itunes:name></itunes:owner>
    <generator>Listen feed builder</generator>${items}
  </channel>
</rss>
`;
}

fs.mkdirSync(OUT, { recursive: true });
for (const book of lib.books.filter((b) => !b.hidden)) {
  const file = path.join(OUT, path.basename(book.feed || `${book.slug}.xml`));
  fs.writeFileSync(file, feed(book));
  const url = abs(book.feed || `feeds/${book.slug}.xml`, lib.site.siteUrl);
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2f2f2f', light: '#ffffff' } });
  fs.writeFileSync(file.replace(/\.xml$/, '-qr.svg'), svg);
  console.log('wrote', path.relative(root, file));
}
