// Read and check books.json. Returns a list of problems rather than throwing,
// so the loader and feed builder can report everything at once.
import fs from 'node:fs';

export function readLibrary(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function validateLibrary(lib) {
  const errors = [];
  const warnings = [];
  if (!lib || typeof lib !== 'object') return { errors: ['books.json is not an object'], warnings };
  const site = lib.site || {};
  if (!site.siteUrl || !site.siteUrl.endsWith('/')) errors.push('site.siteUrl must be set and end with /');
  if (!site.audioBase || !site.audioBase.endsWith('/')) errors.push('site.audioBase must be set and end with /');
  if (!Array.isArray(lib.books)) { errors.push('books must be an array'); return { errors, warnings }; }
  const slugs = new Set();
  for (const b of lib.books) {
    const at = `book "${b.slug || b.title || '?'}"`;
    for (const k of ['slug', 'title', 'author', 'year', 'badge']) if (b[k] == null || b[k] === '') errors.push(`${at}: missing ${k}`);
    if (b.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.slug)) errors.push(`${at}: slug must be lowercase words joined by hyphens`);
    if (slugs.has(b.slug)) errors.push(`${at}: duplicate slug`);
    slugs.add(b.slug);
    if (!Array.isArray(b.chapters) || !b.chapters.length) { errors.push(`${at}: no chapters`); continue; }
    const partIds = new Set((b.parts || []).map((p) => p.id));
    const nums = new Set();
    for (const c of b.chapters) {
      const cat = `${at} chapter ${c.number}`;
      if (!Number.isInteger(c.number)) errors.push(`${at}: a chapter has no integer number`);
      if (nums.has(c.number)) errors.push(`${cat}: duplicate number`);
      nums.add(c.number);
      if (!c.title) errors.push(`${cat}: missing title`);
      if (c.part != null && !partIds.has(c.part)) errors.push(`${cat}: part ${c.part} is not in parts`);
      if (c.file && !(c.duration > 0)) errors.push(`${cat}: missing duration`);
      if (c.file && !c.bytes) warnings.push(`${cat}: no bytes (feed enclosure length will be 0)`);
      if (!c.file) warnings.push(`${cat}: no audio yet`);
      if (c.titleSource && c.titleSource !== 'markdown' && c.titleSource !== 'manual') warnings.push(`${cat}: title came from ${c.titleSource}, please check`);
    }
  }
  return { errors, warnings };
}
