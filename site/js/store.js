// Listening progress, kept only in this browser (localStorage). No cookies, no account.
// If storage is cleared or unreadable, everything still works and progress starts again.

const KEY = 'listen:v1';
let s = read();
let dirty = false;

function blank() {
  return { v: 1, books: {}, last: null };
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && v.v === 1 && v.books && typeof v.books === 'object') return v;
  } catch { /* fall through */ }
  return blank();
}

export function persist() {
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or full */ }
}

const newChapter = () => ({ pos: 0, status: 'unplayed', manual: false, heard: 0, updated: 0 });

/** Book state, created on first use. */
export function book(slug) {
  return (s.books[slug] ||= { current: null, speed: 1, chapters: {}, completedSent: false, lastPlayed: 0 });
}

export function peekBook(slug) {
  return s.books[slug] || null;
}

/** Read-only view of one chapter's state. */
export function chapter(slug, num) {
  return s.books[slug]?.chapters?.[num] || newChapter();
}

export function updateChapter(slug, num, fn) {
  const b = book(slug);
  const c = (b.chapters[num] ||= newChapter());
  fn(c);
  dirty = true;
  return c;
}

export function updateBook(slug, fn) {
  fn(book(slug));
  dirty = true;
}

export function setLast(slug) {
  s.last = slug;
  dirty = true;
}

export const last = () => s.last;

/** Finished by genuinely playing through (not marked by hand). */
export const genuinelyFinished = (c) => c.status === 'finished' && !c.manual;

/** 0..1 for progress bars. */
export function fraction(c, duration) {
  if (c.status === 'finished') return 1;
  if (c.status === 'unplayed' || !duration) return 0;
  return Math.min(1, Math.max(0, (c.pos || 0) / duration));
}

export function summary(bk) {
  let finished = 0, started = 0, total = 0, done = 0;
  for (const ch of bk.chapters) {
    const c = chapter(bk.slug, ch.number);
    total += ch.duration || 0;
    if (c.status === 'finished') { finished++; done += ch.duration || 0; }
    else if (c.status === 'started') { started++; done += Math.min(c.pos || 0, ch.duration || 0); }
  }
  return { finished, started, count: bk.chapters.length, fraction: total ? done / total : 0 };
}

setInterval(persist, 5000);
addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persist(); });
// Another tab changed progress: take its copy unless we have unsaved changes.
addEventListener('storage', (e) => { if (e.key === KEY && !dirty) s = read(); });
