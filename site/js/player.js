// The audio engine: one <audio> element, custom controls, resume, status rules,
// auto-advance, speed, sleep timer and Media Session (lock screen, headphones, car).
import * as store from './store.js';
import * as stats from './stats.js';
import { chapterName } from './util.js';

const STARTED_AFTER = 5;     // seconds played before a chapter counts as started
const FINISH_WINDOW = 15;    // reaching the last 15 s by playing through = finished
const HEARD_SHARE = 0.8;     // and at least 80% of it actually heard, so skipping to the end does not count
const EDGE = 3;              // within 3 s of either end, the start/end buttons change chapter
const PLAY_AFTER = 30;       // seconds in one sitting that count as a "play"

const audio = document.createElement('audio');
audio.preload = 'metadata';
audio.crossOrigin = 'anonymous'; // needed so offline copies (Cache API) can serve it
audio.setAttribute('playsinline', '');

const bus = new EventTarget();
export const on = (type, fn) => bus.addEventListener(type, fn);
const emit = (type) => bus.dispatchEvent(new Event(type));

let lib = null;
let bk = null;          // current book object
let idx = -1;           // index into bk.chapters
let lastT = 0;          // last seen currentTime, to measure natural playback
let sitting = 0;        // seconds heard in this sitting of this chapter
let sentPlay = false;
let pendingSeek = null;
let sleep = null;       // { mode: 'time', until } | { mode: 'end' }
let sleepTimer = null;

export function audioUrl(path) {
  return new URL(path, new URL(lib.site.audioBase, location.href)).href;
}

export function init(library) {
  lib = library;
  document.body.append(audio);
  wire();
  // Restore the last book and chapter, paused, so one tap resumes.
  const slug = store.last();
  const b = lib.books.find((x) => x.slug === slug);
  if (b) {
    const st = store.peekBook(slug);
    let i = b.chapters.findIndex((c) => c.number === st?.current);
    if (i < 0 || !b.chapters[i].file) i = firstPlayable(b);
    if (i >= 0) load(b, i, { autoplay: false });
  }
}

const firstPlayable = (b) => b.chapters.findIndex((c) => c.file);

function nextPlayable(from, dir = 1) {
  for (let i = from + dir; i >= 0 && i < bk.chapters.length; i += dir) if (bk.chapters[i].file) return i;
  return -1;
}

export function current() {
  const ch = bk?.chapters[idx];
  return {
    book: bk,
    index: idx,
    chapter: ch || null,
    time: pendingSeek ?? audio.currentTime ?? 0,
    duration: duration(),
    paused: audio.paused,
    rate: audio.playbackRate,
    sleep,
    loaded: !!ch,
  };
}

function duration() {
  const d = audio.duration;
  if (Number.isFinite(d) && d > 0) return d;
  return bk?.chapters[idx]?.duration || 0;
}

/** Load a chapter. position: seconds, or null to resume from saved position. */
export function load(b, i, { autoplay = true, position = null } = {}) {
  const ch = b.chapters[i];
  if (!ch || !ch.file) return;
  store.persist();
  bk = b;
  idx = i;
  const cs = store.chapter(b.slug, ch.number);
  let pos = position ?? cs.pos ?? 0;
  if (position == null && cs.status === 'finished' && pos >= (ch.duration || 0) - FINISH_WINDOW) pos = 0;
  if (position == null && ch.duration && pos >= ch.duration - EDGE) pos = 0; // left at the very end: start again
  pendingSeek = pos > 1 ? pos : null;
  lastT = pos;
  sitting = 0;
  sentPlay = false;
  audio.src = audioUrl(ch.file);
  applyRate();
  store.updateBook(b.slug, (s) => { s.current = ch.number; s.lastPlayed = Date.now(); });
  store.setLast(b.slug);
  setMetadata();
  emit('track');
  emit('time');
  if (autoplay) play();
}

/** Tap on a chapter row: toggle if it is the current one, else start it. */
export function playChapter(b, i) {
  if (bk === b && idx === i) return toggle();
  load(b, i, { autoplay: true });
}

export function play() {
  if (!bk) return;
  const p = audio.play();
  if (p) p.catch((err) => { if (err.name !== 'AbortError') emit('error'); });
}
export const pause = () => audio.pause();
export const toggle = () => (audio.paused ? play() : pause());

export function seekTo(t) {
  if (!bk) return;
  const d = duration();
  t = Math.max(0, Math.min(d ? d - 0.5 : t, t));
  if (pendingSeek != null) { pendingSeek = t; lastT = t; emit('time'); return; }
  lastT = t; // a jump, not natural playback
  audio.currentTime = t;
  store.updateChapter(bk.slug, bk.chapters[idx].number, (c) => { c.pos = t; c.updated = Date.now(); });
  emit('time');
}
export const skip = (sec) => seekTo(current().time + sec);

export function next() {
  if (!bk) return;
  const n = nextPlayable(idx, 1);
  if (n >= 0) load(bk, n, { autoplay: true });
}
export function prev() {
  if (!bk) return;
  const n = nextPlayable(idx, -1);
  if (n >= 0) load(bk, n, { autoplay: true });
  else seekTo(0);
}

/** Player buttons: go to the start or end of this chapter; already there, change chapter. */
export function toStart() {
  if (!bk) return;
  if (current().time > EDGE) seekTo(0);
  else prev();
}
export function toEnd() {
  if (!bk) return;
  const d = duration();
  if (!d || current().time >= d - EDGE) return next();
  pause(); // otherwise it would run straight on into the next chapter
  seekTo(d);
}

function applyRate() {
  const r = (bk && store.peekBook(bk.slug)?.speed) || 1;
  audio.defaultPlaybackRate = r;
  audio.playbackRate = r;
}

/** Each book remembers its own speed. */
export function setSpeed(r) {
  if (!bk) return;
  store.updateBook(bk.slug, (s) => { s.speed = r; });
  applyRate();
  emit('state');
}

/** minutes (number), 'end' for end of chapter, or null to cancel. */
export function setSleep(opt) {
  clearTimeout(sleepTimer);
  sleep = null;
  if (opt === 'end') sleep = { mode: 'end' };
  else if (opt) {
    sleep = { mode: 'time', until: Date.now() + opt * 60000 };
    sleepTimer = setTimeout(sleepNow, opt * 60000);
  }
  emit('state');
}
function sleepNow() {
  sleep = null;
  audio.pause();
  emit('state');
}

/** Long-press options. Manual marks never count toward public numbers. */
export function mark(b, ch, status) {
  store.updateChapter(b.slug, ch.number, (c) => {
    c.status = status;
    c.manual = status === 'finished';
    if (status === 'unplayed') { c.pos = 0; c.heard = 0; }
    else c.pos = 0;
    c.updated = Date.now();
  });
  if (bk === b && bk.chapters[idx] === ch && status === 'unplayed') seekTo(0);
  store.persist();
  emit('status');
}

function onTime() {
  if (!bk || pendingSeek != null) return;
  const ch = bk.chapters[idx];
  const t = audio.currentTime;
  const d = duration();
  const delta = t - lastT;
  lastT = t;
  const natural = !audio.seeking && delta > 0 && delta <= 2 + 1.5 * audio.playbackRate;
  if (natural) sitting += delta;
  let changed = false;
  let finishedNow = false;
  store.updateChapter(bk.slug, ch.number, (c) => {
    c.pos = t;
    c.updated = Date.now();
    if (natural) c.heard = Math.min((c.heard || 0) + delta, d * 1.5);
    if (c.status === 'unplayed' && t > STARTED_AFTER && sitting > 1) {
      c.status = 'started';
      changed = true;
      stats.send('chapter_start', { book: bk.slug, chapter: ch.number });
    }
    const nearEnd = d && t >= d - FINISH_WINDOW;
    if (natural && nearEnd && (c.status !== 'finished' || c.manual) && (c.heard || 0) >= HEARD_SHARE * d) {
      c.status = 'finished';
      c.manual = false;
      changed = finishedNow = true;
    }
  });
  if (!sentPlay && sitting >= PLAY_AFTER) {
    sentPlay = true;
    stats.send('play', { book: bk.slug, chapter: ch.number });
  }
  if (finishedNow) {
    const c = store.chapter(bk.slug, ch.number);
    stats.send('chapter_complete', { book: bk.slug, chapter: ch.number, heard: Math.round(c.heard), duration: Math.round(d) });
    checkBookComplete();
    store.persist();
  }
  if (sleep?.mode === 'time' && Date.now() >= sleep.until) sleepNow();
  if (changed) emit('status');
  emit('time');
  positionState();
}

function checkBookComplete() {
  const st = store.book(bk.slug);
  if (st.completedSent) return;
  const all = bk.chapters.every((c) => c.file && store.genuinelyFinished(store.chapter(bk.slug, c.number)));
  if (!all) return;
  st.completedSent = true;
  store.updateBook(bk.slug, () => {});
  stats.send('book_complete', { book: bk.slug });
}

function onEnded() {
  if (!bk) return;
  const ch = bk.chapters[idx];
  store.updateChapter(bk.slug, ch.number, (c) => { if (c.status === 'finished') c.pos = 0; });
  if (sleep?.mode === 'end') { sleep = null; emit('state'); return; }
  const n = nextPlayable(idx, 1);
  if (n >= 0) load(bk, n, { autoplay: true, position: null });
  else emit('state');
}

function setMetadata() {
  if (!('mediaSession' in navigator) || !bk) return;
  const ch = bk.chapters[idx];
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ch.head,
      artist: bk.author,
      album: `${bk.title} · ${chapterName(ch)}`,
      artwork: [{ src: audioUrl(bk.badge), sizes: '1400x1400', type: 'image/png' }],
    });
  } catch { /* old browsers */ }
}

function positionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = duration();
  if (!d) return;
  try {
    navigator.mediaSession.setPositionState({ duration: d, playbackRate: audio.playbackRate || 1, position: Math.min(audio.currentTime, d) });
  } catch { /* ignore */ }
}

function wire() {
  audio.addEventListener('loadedmetadata', () => {
    applyRate();
    if (pendingSeek != null) {
      const t = pendingSeek;
      pendingSeek = null;
      lastT = t;
      audio.currentTime = t;
    }
    emit('time');
    positionState();
  });
  audio.addEventListener('timeupdate', onTime);
  audio.addEventListener('seeked', () => { lastT = audio.currentTime; positionState(); });
  audio.addEventListener('ended', onEnded);
  audio.addEventListener('play', () => { emit('state'); setPlaybackState(); });
  audio.addEventListener('pause', () => { store.persist(); emit('state'); setPlaybackState(); });
  audio.addEventListener('ratechange', () => { emit('state'); positionState(); });
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) emit('error'); });

  if ('mediaSession' in navigator) {
    const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* unsupported */ } };
    set('play', play);
    set('pause', pause);
    set('previoustrack', prev);
    set('nexttrack', next);
    set('seekbackward', (e) => skip(-(e.seekOffset || 15)));
    set('seekforward', (e) => skip(e.seekOffset || 30));
    set('seekto', (e) => { if (e.seekTime != null) seekTo(e.seekTime); });
    set('stop', pause);
  }
}

function setPlaybackState() {
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
}
