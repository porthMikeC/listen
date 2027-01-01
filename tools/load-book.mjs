// Book loader. Safe by default: with no flags it only reads and reports.
//   node tools/load-book.mjs books/the-new-state.json            report only (dry run)
//   ... --encode     re-encode to 64 kbps mono with ID3 tags + cover, build badge and ZIP into out/<slug>/
//   ... --upload     upload out/<slug>/ to R2 (bucket from --bucket, default listen-audio)
//   ... --write      write the entry into site/books.json and rebuild the feed
// Titles come from the first line of each Markdown file, never invented; or from "chapters" in
// the book's config when the text is one file (audio is then paired by input.audioPattern).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const cfgPath = args.find((a) => a.endsWith('.json'));
if (!cfgPath) { console.error('usage: node tools/load-book.mjs books/<slug>.json [--encode] [--upload] [--write]'); process.exit(1); }
const cfg = JSON.parse(fs.readFileSync(path.resolve(root, cfgPath), 'utf8'));
const inp = cfg.input;
const textDir = cfg.chapters ? null : path.resolve(root, inp.text);
const audioDir = path.resolve(root, inp.audio);
const out = path.join(root, 'out', cfg.slug);
const bucket = opt('--bucket', 'listen-audio');

const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
function roman(s) {
  if (!/^[IVXLC]+$/.test(s)) return null;
  let n = 0;
  for (let i = 0; i < s.length; i++) { const v = ROMAN[s[i]], w = ROMAN[s[i + 1]] || 0; n += v < w ? -v : v; }
  return n;
}

// ---- Text: one Markdown file per chapter, NN_..._PartN_...md
const report = { notes: [], problems: [] };
const partNames = {};
const mdFiles = !textDir ? [] : fs.readdirSync(textDir).filter((f) => /^\d+_.*\.md$/i.test(f)).sort();
const chapters = mdFiles.map((f) => {
  const num = Number(f.match(/^(\d+)/)[1]);
  const part = Number((f.match(/_Part(\d+)_/i) || [])[1]) || null;
  const lines = fs.readFileSync(path.join(textDir, f), 'utf8').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const isIntro = /introduction/i.test(f) && num === 0;
  const isAppendix = /_Appendix_/i.test(f);
  // The opening lines can hold a book title, "Part One" + part name, or a section heading
  // before the chapter title. The chapter title is the heading line that matches the
  // file name (file names lose punctuation, so compare letters only).
  const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
  const nameKey = norm(f.replace(/^\d+_[A-Za-z]+_(Part\d+_)?/, '').replace(/\.md$/i, ''));
  const heads = lines.slice(0, 6).map((l) => l.replace(/^#+\s*/, '')).filter((l) => l.length <= 120);
  for (let i = 0; i < heads.length - 1; i++) {
    if (/^Part (One|Two|Three|Four|Five|Six|\d+)$/i.test(heads[i]) && part) partNames[part] ||= heads[i + 1];
  }
  const skip = (l) => (isAppendix && /^appendix$/i.test(l)) || /^Part (One|Two|Three|Four|Five|Six|\d+)$/i.test(l);
  const ti = heads.findIndex((l) => !skip(l) && norm(l).length > 2 && nameKey.includes(norm(l)));
  let title, subtitle = null, titleSource = 'markdown';
  if (ti >= 0) {
    title = heads[ti];
    const next = heads[ti + 1];
    if (next && nameKey.includes(norm(next))) subtitle = next;
  } else {
    title = f.replace(/^\d+_[A-Za-z]+_(Part\d+_)?/, '').replace(/\.md$/i, '').replace(/_/g, ' ');
    titleSource = 'filename';
  }
  return { number: num, part, title, subtitle, titleSource, md: f, label: isAppendix ? 'Appendix' : null, key: isIntro ? 'INTRODUCTION' : isAppendix ? 'APPENDIX' : num };
});
for (const x of cfg.chapters || []) chapters.push({ part: null, subtitle: null, label: null, ...x, titleSource: 'manual', md: null, key: x.number });
for (const x of cfg.extraTracks || []) chapters.push({ number: x.number, part: null, title: x.title, subtitle: null, titleSource: 'manual', md: null, label: x.label, key: x.key });

// ---- Audio: The-New-State-<ROMAN|INTRODUCTION|APPENDIX|ENDNOTES>-...-<hash>.mp3
const mp3s = fs.readdirSync(audioDir).filter((f) => /\.mp3$/i.test(f));
const byKey = new Map();
for (const f of mp3s) {
  if ((inp.ignoreAudio || []).some((s) => f.includes(s))) { report.notes.push(`ignored audio: ${f}`); continue; }
  if (inp.audioPattern) {
    const m = f.match(new RegExp(inp.audioPattern, 'i'));
    if (!m) { report.problems.push(`audio not matched (unexpected name): ${f}`); continue; }
    const k = Number(m[1] || 0);
    if (byKey.has(k)) report.problems.push(`two audio files for ${k}: ${byKey.get(k)} and ${f}`);
    byKey.set(k, f);
    continue;
  }
  if (!f.startsWith(inp.audioPrefix)) { report.problems.push(`audio not matched (unexpected name): ${f}`); continue; }
  const tok = f.slice(inp.audioPrefix.length).split('-')[0];
  const key = roman(tok) ?? tok.toUpperCase();
  if (byKey.has(key)) report.problems.push(`two audio files for ${tok}: ${byKey.get(key)} and ${f}`);
  byKey.set(key, f);
}
const used = new Set();
for (const c of chapters) {
  c.src = byKey.get(c.key) || null;
  if (c.src) used.add(c.src);
  else report.problems.push(`no audio for ${c.label || (c.number === 0 ? 'Introduction' : 'Chapter ' + c.number)}: ${c.title}`);
}
for (const f of byKey.values()) if (!used.has(f)) report.problems.push(`audio with no chapter: ${f}`);
chapters.sort((a, b) => a.number - b.number);

// ---- Report
const ffprobe = which('ffprobe');
const dur = (file) => {
  if (!ffprobe) return null;
  const r = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration:format=bit_rate', '-of', 'default=nw=1', file], { encoding: 'utf8' });
  const d = Number((r.stdout.match(/duration=([\d.]+)/) || [])[1]);
  const br = Number((r.stdout.match(/bit_rate=(\d+)/) || [])[1]);
  return { d, br };
};
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
console.log(`\n${cfg.title} (${cfg.year}): ${chapters.length} tracks`);
for (const p of cfg.parts) console.log(`  Part ${p.id}: ${partNames[p.id] || p.title}`);
console.log('');
let total = 0;
for (const c of chapters) {
  const name = c.label || (c.number === 0 ? 'Intro' : `Ch ${c.number}`);
  let info = 'NO AUDIO';
  if (c.src) {
    const p = dur(path.join(audioDir, c.src));
    c.srcInfo = p;
    if (p?.d) { total += p.d; info = `${fmt(p.d).padStart(6)}  ${Math.round(p.br / 1000)} kbps`; } else info = 'audio ok';
  }
  const flagSrc = c.titleSource !== 'markdown' && c.titleSource !== 'manual' ? `  [title from ${c.titleSource}: please check]` : '';
  console.log(`${name.padEnd(9)} P${c.part ?? '-'}  ${info.padEnd(18)} ${c.title}${c.subtitle ? ` / ${c.subtitle}` : ''}${flagSrc}`);
}
if (total) console.log(`\nTotal listening time: ${Math.floor(total / 3600)} h ${Math.round((total % 3600) / 60)} min`);
report.notes.forEach((n) => console.log('note:', n));
report.problems.forEach((p) => console.log('CHECK:', p));

// ---- Encode
if (flag('--encode')) {
  const ffmpeg = which('ffmpeg');
  if (!ffmpeg) { console.error('ffmpeg not found'); process.exit(1); }
  fs.mkdirSync(path.join(out, 'covers'), { recursive: true });
  const badge = path.join(out, 'covers', `${cfg.slug}.png`);
  const coverJpg = path.join(out, 'cover-600.jpg');
  run(ffmpeg, ['-y', '-v', 'error', '-i', path.resolve(root, inp.badge), '-vf', 'scale=1400:1400:flags=lanczos', badge]);
  run(ffmpeg, ['-y', '-v', 'error', '-i', badge, '-vf', 'scale=600:600', '-q:v', '3', coverJpg]);
  const playable = chapters.filter((c) => c.src);
  await pool(4, playable.entries(), async ([i, c]) => {
    const dst = path.join(out, `${String(c.number).padStart(2, '0')}.mp3`);
    if (fs.existsSync(dst) && fs.statSync(dst).size > 0) { console.log('exists, skipped', path.basename(dst)); return; }
    const t = `${c.label || (c.number === 0 ? 'Introduction' : 'Chapter ' + c.number)}${c.title !== (c.label || 'Introduction') ? ': ' + c.title : ''}${c.subtitle ? `: ${c.subtitle}` : ''}`;
    const gain = inp.gainDb ? ['-af', `volume=${inp.gainDb}dB,alimiter=limit=0.95:level=false`] : [];
    await runAsync(ffmpeg, ['-y', '-v', 'error', '-i', path.join(audioDir, c.src), '-i', coverJpg,
      '-map', '0:a', '-map', '1:v', ...gain, '-c:a', 'libmp3lame', '-b:a', '64k', '-ac', '1', '-ar', '44100',
      '-c:v', 'copy', '-disposition:v', 'attached_pic', '-id3v2_version', '3', '-map_metadata', '-1',
      '-metadata', `title=${t}`, '-metadata', `artist=${cfg.author}`, '-metadata', `album=${cfg.title}`,
      '-metadata', `track=${i + 1}/${playable.length}`, '-metadata', `date=${cfg.year}`, '-metadata', 'genre=Audiobook',
      '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', dst + '.part.mp3']);
    fs.renameSync(dst + '.part.mp3', dst);
    console.log('encoded', path.basename(dst));
  });
  // ZIP with readable names
  if (cfg.zip !== false) {
  const stage = path.join(root, 'out', `${cfg.slug}-zip`, cfg.title);
  fs.rmSync(path.dirname(stage), { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const c of playable) {
    const nice = `${String(c.number).padStart(2, '0')} ${(c.label ? c.label + ' - ' : '') + c.title}`.replace(/[\\/:*?"<>|]/g, '').slice(0, 90);
    fs.copyFileSync(path.join(out, `${String(c.number).padStart(2, '0')}.mp3`), path.join(stage, `${nice}.mp3`));
  }
  fs.copyFileSync(badge, path.join(stage, 'cover.png'));
  const zip = path.join(out, `${cfg.slug}.zip`);
  fs.rmSync(zip, { force: true });
  run('tar', ['-a', '-c', '-f', zip, '-C', path.dirname(stage), cfg.title]);
  fs.rmSync(path.dirname(stage), { recursive: true, force: true });
  console.log('ZIP', Math.round(fs.statSync(zip).size / 1e6), 'MB');
  }
}

// ---- Entry for books.json (from encoded files)
function entry() {
  const enc = (c) => path.join(out, `${String(c.number).padStart(2, '0')}.mp3`);
  return {
    slug: cfg.slug, title: cfg.title, author: cfg.author, year: cfg.year,
    badge: `covers/${cfg.slug}.png`, description: cfg.description,
    ...(cfg.source ? { source: cfg.source } : {}), ...(cfg.sourceLabel ? { sourceLabel: cfg.sourceLabel } : {}),
    rights: cfg.rights, narration: cfg.narration, added: new Date().toISOString().slice(0, 10),
    parts: cfg.parts.map((p) => ({ id: p.id, title: partNames[p.id] || p.title })),
    chapters: chapters.map((c) => {
      const e = { number: c.number, part: c.part, title: c.title };
      if (c.label) e.label = c.label;
      if (c.subtitle) e.subtitle = c.subtitle;
      if (c.src && fs.existsSync(enc(c))) {
        const p = dur(enc(c));
        Object.assign(e, { file: `${cfg.slug}/${String(c.number).padStart(2, '0')}.mp3`, duration: Math.round(p.d), bytes: fs.statSync(enc(c)).size });
      } else Object.assign(e, { file: null, duration: 0 });
      e.titleSource = c.titleSource;
      return e;
    }),
    zip: null, // whole-book ZIP (320 MB) is over wrangler's 300 MB upload limit; not published for now
    feed: `feeds/${cfg.slug}.xml`,
  };
}

// ---- Upload to R2 (skips objects that already exist)
if (flag('--upload')) {
  const files = [
    [path.join(out, 'covers', `${cfg.slug}.png`), `covers/${cfg.slug}.png`, 'image/png'],
    ...chapters.filter((c) => c.src).map((c) => [path.join(out, `${String(c.number).padStart(2, '0')}.mp3`), `${cfg.slug}/${String(c.number).padStart(2, '0')}.mp3`, 'audio/mpeg']),
  ];
  await pool(3, files, async ([file, key, type]) => {
    if (!fs.existsSync(file)) { console.error('missing (run --encode first):', file); process.exit(1); }
    await runAsync('npx', ['wrangler', 'r2', 'object', 'put', `${bucket}/${key}`, '--file', file, '--content-type', type, '--cache-control', 'public,max-age=31536000', '--remote'], true);
    console.log('uploaded', key);
  });
}

// ---- Write books.json + feed
if (flag('--write')) {
  const libFile = path.join(root, 'site', 'books.json');
  const lib = JSON.parse(fs.readFileSync(libFile, 'utf8'));
  const e = entry();
  const i = lib.books.findIndex((b) => b.slug === cfg.slug);
  if (i >= 0 && lib.books[i].added) e.added = lib.books[i].added;
  for (const c of e.chapters) { // keep the read-along text when a book is loaded again
    const old = lib.books[i]?.chapters.find((x) => x.number === c.number);
    if (old?.extras) Object.assign(c, { extras: old.extras, summary: old.summary });
  }
  if (i >= 0) lib.books[i] = e; else lib.books.push(e);
  fs.writeFileSync(libFile, JSON.stringify(lib, null, 2) + '\n');
  for (const t of ['build-feeds.mjs', 'build-pages.mjs']) execFileSync(process.execPath, [path.join(root, 'tools', t)], { stdio: 'inherit' });
}

if (!flag('--encode') && !flag('--upload') && !flag('--write')) console.log('\nDry run: nothing changed.');

function run(cmd, a, shell = false) {
  const r = spawnSync(cmd, a, { stdio: ['ignore', 'pipe', 'pipe'], shell, encoding: 'utf8' });
  if (r.status !== 0) { console.error(`\nfailed: ${cmd} ${a.join(' ')}\n${r.stderr}`); process.exit(1); }
  return r.stdout;
}
function runAsync(cmd, a, shell = false) {
  return new Promise((resolve) => {
    const p = spawn(cmd, a, { stdio: ['ignore', 'ignore', 'pipe'], shell });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      if (code !== 0) { console.error(`\nfailed: ${cmd} ${a.join(' ')}\n${err}`); process.exit(1); }
      resolve();
    });
  });
}
/** Runs fn over items, n at a time. */
async function pool(n, items, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}
function which(name) {
  const r = spawnSync('where', [name], { encoding: 'utf8', shell: true });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : null;
}
