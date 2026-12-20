// Generates the app icons in site/icons: an amber disc with a charcoal play mark.
// Run: npm run icons
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paint, circle, ring, triangle } from './lib/png.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'site', 'icons');
fs.mkdirSync(out, { recursive: true });

const CHARCOAL = '#2f2f2f', AMBER = '#e0a458', CREAM = '#f3e9d2';

function icon(size, scale) {
  // scale shrinks the artwork for maskable icons (safe zone is the central 80%).
  const r = 0.36 * scale;
  const t = 0.13 * scale;
  return paint(size, CHARCOAL, [
    { color: AMBER, inside: circle(0.5, 0.5, r) },
    { color: CREAM, inside: ring(0.5, 0.5, r * 0.86, r * 0.9) },
    { color: CHARCOAL, inside: triangle(0.5 - t * 0.7, 0.5 - t, 0.5 - t * 0.7, 0.5 + t, 0.5 + t * 1.05, 0.5) },
  ]);
}

const files = {
  'icon-192.png': icon(192, 1),
  'icon-512.png': icon(512, 1),
  'icon-maskable-512.png': icon(512, 0.8),
  'apple-touch-icon.png': icon(180, 0.9),
};
for (const [name, buf] of Object.entries(files)) fs.writeFileSync(path.join(out, name), buf);

fs.writeFileSync(path.join(out, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="${CHARCOAL}"/>
  <circle cx="32" cy="32" r="24" fill="${AMBER}"/>
  <path d="M26 22v20l17-10z" fill="${CHARCOAL}"/>
</svg>
`);
console.log('Icons written to', path.relative(root, out));
