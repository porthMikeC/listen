// Small helpers shared by every module.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** 0:00 / 1:02:03 */
export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** "1 hr 5 min" style, for totals */
export function fmtLong(sec) {
  sec = Math.round(Number(sec) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h && m) return `${h} hr ${m} min`;
  if (h) return `${h} hr`;
  return `${Math.max(1, m)} min`;
}

export function fmtBytes(n) {
  if (!n) return '';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** The short label for a chapter: its label, "Intro" for 0, else its number. */
export function chapterLabel(ch) {
  if (ch.label) return ch.label.length > 5 ? ch.label.slice(0, 3) + '.' : ch.label;
  return ch.number === 0 ? 'Intro' : String(ch.number);
}

/** "Chapter 8" / "Introduction" style name for the player and feeds. */
export function chapterName(ch) {
  if (ch.label) return ch.label;
  return ch.number === 0 ? 'Introduction' : `Chapter ${ch.number}`;
}

/** Chapters that share a title lead with their subtitle, which is what tells them apart. */
export function setHeadings(bk) {
  const seen = {};
  for (const ch of bk.chapters) seen[ch.title] = (seen[ch.title] || 0) + 1;
  for (const ch of bk.chapters) {
    const swap = ch.subtitle && seen[ch.title] > 1;
    ch.head = swap ? ch.subtitle : ch.title;
    ch.sub = swap ? ch.title : ch.subtitle;
  }
}

/** "Chapter 8 · Who Is the Free Man?", without repeating "Introduction · Introduction". */
export function chapterLine(ch) {
  const n = chapterName(ch);
  return n === ch.head ? n : `${n} · ${ch.head}`;
}

let toastTimer;
export function toast(msg, ms = 3200) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function device() {
  const ua = navigator.userAgent;
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** Phones and tablets open their own share menu; computers copy the link. */
export async function share({ title, text, url }) {
  if (device() !== 'desktop' && navigator.share) {
    try { await navigator.share({ title, text, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; /* closed the menu; anything else: copy instead */ }
  }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); }
  catch { toast(`Copy this link: ${url}`, 8000); }
}

export function isStandalone() {
  return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
