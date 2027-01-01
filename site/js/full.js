// The full-screen player: cover or read-along text, summary and links above the controls.
// A chapter with "extras" in books.json gets the tabs; any other shows its cover.
import { $, esc, chapterName } from './util.js';
import { I } from './icons.js';
import { openNote } from './sheet.js';

export const el = document.createElement('section');
const SIZES = [21, 25, 30, 18];
/** The three extras: key, name and icon. */
export const TABS = [['read', 'Read along', I.read], ['summary', 'In plain English', I.idea], ['links', 'Go deeper', I.deep]];
const SIZE_KEY = 'listen:text-size';

let opts;
let shown = null;       // the chapter on screen
let extras = null;      // its text, summary and links
let tab = 'read';
let isOpen = false;
let now = -1;           // sentence being read
let follow = true;      // false while the reader has scrolled away
let size = 0;
const has = (k) => k === 'read' || !!extras?.[k]; // summary and links are optional
try { size = Math.max(0, SIZES.indexOf(Number(localStorage.getItem(SIZE_KEY)))); } catch { /* default */ }

export function init(o) {
  opts = o;
  el.className = 'full';
  el.inert = true;
  el.setAttribute('aria-label', 'Full-screen player');
  el.innerHTML = `<div class="full-top" id="f-top"><div class="grabber" aria-hidden="true"></div><div class="full-in full-head" id="f-head"></div></div>
    <div class="full-in" id="f-tabs"></div><div class="full-view" id="f-view"></div>
    <div class="full-ctl"><button class="btn follow" id="f-follow" hidden>Back to the current line</button><div class="full-in" id="f-ctl"></div></div>`;
  document.getElementById('dock').after(el);
  el.addEventListener('click', onClick);
  const view = $('#f-view');
  const away = () => { if (tab === 'read' && extras?.times) setFollow(false); };
  view.addEventListener('wheel', away, { passive: true });
  view.addEventListener('touchmove', away, { passive: true });
  // Swipe down on the top strip to close.
  let y = null;
  $('#f-top').addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) y = e.clientY; });
  addEventListener('pointerup', (e) => { if (y != null && e.clientY - y > 50) close(); y = null; });
  // The phone's Back button closes the player instead of leaving the page.
  addEventListener('popstate', () => { if (isOpen) hide(); });
}

export function open(which) {
  if (which) tab = which;
  follow = true;
  if (!isOpen) {
    isOpen = true;
    history.pushState({ full: true }, '');
    el.classList.add('open');
    el.inert = false;
    $('#main').inert = $('#dock').inert = true;
    $('[data-act="collapse"]', el)?.focus({ preventScroll: true });
  }
  paint();
}

export function close() {
  if (!isOpen) return;
  hide();
  if (history.state?.full) history.back();
}

function hide() {
  isOpen = false;
  el.classList.remove('open');
  el.inert = true;
  $('#main').inert = $('#dock').inert = false;
  opts.onClose();
}

/** Called when the chapter, or playing and paused, changes. */
export function update(cur, cover) {
  const held = document.activeElement?.closest?.('#f-ctl [data-act]')?.dataset.act;
  $('#f-ctl').innerHTML = opts.controls(cur);
  if (held) $(`#f-ctl [data-act="${held}"]`)?.focus({ preventScroll: true });
  if (shown === cur.chapter) return;
  const ch = shown = cur.chapter;
  extras = null;
  const name = chapterName(ch);
  $('#f-head').innerHTML = `<button class="icon-btn" data-act="collapse" aria-label="Back to chapters">${I.chevronDown}</button>
    <img src="${esc(cover)}" alt="" width="52" height="52">
    <div><h2>${esc(ch.head)}</h2><p>${esc(name === ch.head ? cur.book.title : `${name} · ${cur.book.title}`)}</p></div>
    <button class="icon-btn size" data-f="size" aria-label="Change text size" hidden>Aa</button>`;
  $('#f-view').innerHTML = `<div class="big-cover"><img src="${esc(cover)}" alt="Cover of ${esc(cur.book.title)}"></div>`;
  paint();
  if (!ch.extras) return;
  fetch('/' + ch.extras).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((x) => {
    if (shown !== ch) return; // moved on while it loaded
    extras = x;
    now = -1;
    paint();
    tick(opts.player.current().time);
  }).catch(() => { /* the cover and controls still work */ });
}

function paint() {
  if (extras && !has(tab)) tab = 'read';
  const tabs = TABS.filter(([k]) => has(k));
  $('#f-tabs').innerHTML = extras && tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(([k, t, icon]) => `<button role="tab" class="x-${k}" data-tab="${k}" aria-selected="${k === tab}" aria-label="${t}" title="${t}">${icon}<span>${t}</span></button>`).join('')}</div>` : '';
  $('[data-f="size"]', el)?.toggleAttribute('hidden', !extras || tab !== 'read');
  if (!extras) { $('#f-follow').hidden = true; return; }
  const view = $('#f-view');
  view.innerHTML = { read, summary, links }[tab](extras);
  view.scrollTop = 0;
  view.style.setProperty('--read', SIZES[size] + 'px');
  now = -1;
  setFollow(true);
  if (isOpen) tick(opts.player.current().time, true);
}

/** Words written {key|words} carry a note. */
const marked = (s) => esc(s).replace(/\{(\w+)\|([^}]+)\}/g, '<button class="word" data-note="$1">$2</button>');

function read(x) {
  let i = 0;
  return `<div class="full-in read${x.times ? ' timed' : ''}">${x.times ? '' : '<p class="hint">The words don\'t follow the audio yet. You can read at your own pace.</p>'}${x.paragraphs.map((p) => `<p>${p.map((s) => `<span class="s" data-s="${i++}">${marked(s)}</span>`).join(' ')}</p>`).join('')}</div>`;
}

function summary(x) {
  return `<article class="full-in pane"><h2>${esc(x.summary.headline)}</h2>
    ${x.summary.draft ? '<p class="hint">First draft, still to be checked.</p>' : ''}
    ${x.summary.sections.map((s) => (s.title ? `<h3>${esc(s.title)}</h3>` : '') + s.text.map((t) => `<p>${esc(t)}</p>`).join('')).join('')}
    <h3>Her words, today's words</h3><dl>${Object.values(x.notes).map((n) => `<dt>${esc(n.title)}</dt><dd>${esc(n.text)}</dd>`).join('')}</dl></article>`;
}

function links(x) {
  return `<article class="full-in pane"><h2>Go deeper</h2><p class="hint">These open separately, so the audio keeps playing.</p>
    ${x.links.map((g) => `<h3>${esc(g.title)}</h3>${g.items.map(([t, url, why]) => `<a class="go-link" href="${esc(url)}" target="_blank" rel="noopener"><span><b>${esc(t)}</b><small>${esc(why)}</small></span>${I.out}</a>`).join('')}`).join('')}</article>`;
}

function setFollow(on) {
  follow = on;
  $('#f-follow').hidden = on;
}

/** Which sentence is being read at time t: the last one that has started. */
export function sentenceAt(times, t) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t + 0.05) lo = mid; else hi = mid - 1; }
  return lo;
}

export function tick(t, jump = false) {
  if (!isOpen || tab !== 'read' || !extras?.times) return;
  const i = sentenceAt(extras.times, t);
  if (i === now) return;
  $('.s.now', el)?.classList.remove('now');
  now = i;
  $(`[data-s="${i}"]`, el)?.classList.add('now');
  if (follow) centre(jump);
}

function centre(jump) {
  const s = $('.s.now', el), view = $('#f-view');
  if (!s) return;
  const top = s.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop - view.clientHeight * 0.3;
  view.scrollTo({ top, behavior: jump || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function onClick(e) {
  const t = e.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; paint(); $(`[data-tab="${tab}"]`, el).focus({ preventScroll: true }); return; }
  const w = e.target.closest('[data-note]');
  if (w) { const n = extras.notes[w.dataset.note]; openNote(n.title, n.text); return; }
  if (e.target.closest('#f-follow')) { setFollow(true); centre(); return; }
  if (e.target.closest('[data-f="size"]')) {
    size = (size + 1) % SIZES.length;
    try { localStorage.setItem(SIZE_KEY, SIZES[size]); } catch { /* not kept */ }
    $('#f-view').style.setProperty('--read', SIZES[size] + 'px');
    if (follow) centre(true);
    return;
  }
  const s = e.target.closest('[data-s]');
  if (s && extras.times && getSelection().isCollapsed) {
    setFollow(true);
    opts.player.seekTo(extras.times[Number(s.dataset.s)]);
    opts.player.play();
  }
}
