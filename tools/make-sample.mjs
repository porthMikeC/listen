// Creates a throwaway test book in dev/sample/ (never published) so the player can be
// tried locally before any real book is loaded. Chapters are short tones, not speech.
// Run: npm run dev:sample
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { paint, circle, ring } from './lib/png.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'dev', 'sample');
const media = path.join(dir, 'media');
fs.mkdirSync(path.join(media, 'sample-book'), { recursive: true });
fs.mkdirSync(path.join(media, 'covers'), { recursive: true });

function wav(seconds, freq) {
  const rate = 8000, n = seconds * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const beep = (t % 1) < 0.08 ? ((Math.floor(t) % 10 === 0) ? 0.5 : 0.25) : 0; // tick each second, louder every 10 s
    const v = 0.05 * Math.sin(2 * Math.PI * freq * t) + beep * Math.sin(2 * Math.PI * 880 * t);
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

// A realistic-looking preview: real chapter titles, realistic lengths, no progress.
// The audio files are short placeholder tones; only the listed lengths are realistic.
const chapters = [
  { number: 0, part: null, title: 'Introduction', listed: 21 * 60 + 32 },
  { number: 1, part: 1, title: 'The Group and the New Psychology', listed: 8 * 60 + 2 },
  { number: 2, part: 1, title: 'The Group Process: The Collective Idea', listed: 13 * 60 + 47 },
  { number: 3, part: 1, title: 'The Group Process: The Collective Idea (Continued)', listed: 16 * 60 + 51 },
  { number: 4, part: 1, title: 'The Group Process: The Collective Feeling', listed: 6 * 60 + 55 },
];

const out = [];
for (const c of chapters) {
  const rel = `sample-book/${String(c.number).padStart(2, '0')}.wav`;
  const data = wav(20, 262 + c.number * 30);
  fs.writeFileSync(path.join(media, rel), data);
  out.push({ number: c.number, part: c.part, title: c.title, file: rel, duration: c.listed, bytes: data.length, titleSource: 'manual' });
}
// Use the real badge for the preview if one has been dropped at dev/preview-badge.png.
const realBadge = path.join(root, 'dev', 'preview-badge.png');
if (fs.existsSync(realBadge)) fs.copyFileSync(realBadge, path.join(media, 'covers', 'sample-book.png'));
else fs.writeFileSync(path.join(media, 'covers', 'sample-book.png'), paint(600, '#2f2f2f', [
  { color: '#f3e9d2', inside: circle(0.5, 0.5, 0.46) },
  { color: '#e0a458', inside: ring(0.5, 0.5, 0.36, 0.4) },
  { color: '#2f2f2f', inside: circle(0.5, 0.5, 0.12) },
]));

const lib = {
  site: { siteUrl: 'http://localhost:8131/', audioBase: '/dev-audio/', statsBase: '/api/' },
  books: [{
    slug: 'sample-book',
    title: 'The New State (preview)',
    author: 'Mary Parker Follett',
    year: 1918,
    badge: 'covers/sample-book.png',
    description: 'Layout preview only. Placeholder audio; never published.',
    source: 'https://example.org/',
    sourceLabel: 'example.org',
    narration: 'AI-generated',
    added: '2026-12-20T00:00:00Z',
    parts: [{ id: 1, title: 'Part 1' }],
    chapters: out,
    zip: null,
    feed: 'feeds/sample-book.xml',
  }],
};
fs.writeFileSync(path.join(dir, 'books.json'), JSON.stringify(lib, null, 2));
execFileSync(process.execPath, [path.join(root, 'tools', 'build-feeds.mjs'), '--in', path.join(dir, 'books.json'), '--out', path.join(dir, 'feeds')], { stdio: 'inherit' });
console.log('Sample book ready in', path.relative(root, dir));
