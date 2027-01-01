// Listen: library and book pages, the player dock, downloads.
import { $, esc, fmtTime, fmtLong, fmtBytes, plural, setHeadings, chapterLabel, chapterName, chapterLine, toast, device, share } from './util.js';
import { I } from './icons.js';
import * as store from './store.js';
import * as stats from './stats.js';
import * as player from './player.js';
import * as offline from './offline.js';
import * as install from './install.js';
import * as full from './full.js';
import { openListenSheet, openMenu, openSpeed, feedUrl, openNote } from './sheet.js';

const main = $('#main');
const dock = $('#dock');
let lib = { site: {}, books: [] };
let route = { name: 'library' };
const dl = {};        // slug -> { saved, total, busy, current, error }
let dragging = false; // user is dragging the seek bar

// Shared links are /book/<slug>, so they can carry that book's title and cover.
const shared = location.pathname.match(/^\/book\/([a-z0-9-]+)\/?$/);
if (shared) history.replaceState(null, '', `/#/book/${shared[1]}`);

install.registerServiceWorker();
boot();

async function boot() {
  try {
    const r = await fetch('/books.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    lib = await r.json();
  } catch {
    lib = { site: {}, books: [], failed: true };
  }
  lib.site ||= {};
  lib.books = (lib.books || []).filter((b) => !b.hidden);
  lib.books.forEach(setHeadings);
  stats.init(lib.site);
  player.init(lib);

  player.on('track', () => { renderDock(); refreshBook(); refreshContinue(); });
  player.on('state', () => { renderDock(); refreshRowsState(); });
  player.on('status', () => { refreshBook(); });
  player.on('time', onTick);
  player.on('error', () => toast("Couldn't play this chapter. Check your connection and try again."));
  install.onChange(renderInstall);
  addEventListener('hashchange', () => navigate(true));
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--dock-h', dock.offsetHeight + 'px');
  }).observe(dock);

  main.addEventListener('click', onMainClick);
  wireLongPress();
  full.init({ controls, player, onClose: () => dock.querySelector('[data-act="expand"]')?.focus({ preventScroll: true }) });
  for (const el of [dock, full.el]) {
    el.addEventListener('click', onDockClick);
    el.addEventListener('input', onSeekInput);
    el.addEventListener('change', onSeekChange);
  }
  addEventListener('keydown', onKey);
  navigate(false);
}

/* ---------------- Routing ---------------- */

function parseRoute() {
  const m = location.hash.match(/^#\/book\/([a-z0-9-]+)/);
  return m ? { name: 'book', slug: m[1] } : { name: 'library' };
}

function navigate(moveFocus) {
  route = parseRoute();
  full.close();
  // Tint the phone's own bars to match the page: navy library header, charcoal book pages.
  $('meta[name="theme-color"]').content = route.name === 'book' ? '#2f2f2f' : '#1e2752';
  if (route.name === 'book') {
    const bk = findBook(route.slug);
    if (bk) renderBook(bk); else renderNotFound();
  } else {
    renderLibrary();
  }
  renderDock();
  if (moveFocus) {
    scrollTo(0, 0);
    main.querySelector('h1')?.setAttribute('tabindex', '-1');
    main.querySelector('h1')?.focus({ preventScroll: true });
  }
}

const findBook = (slug) => lib.books.find((b) => b.slug === slug);
const badgeUrl = (bk) => player.audioUrl(bk.badge);

/* ---------------- Library ---------------- */

function renderLibrary() {
  document.title = 'DayaWeb Listen';
  const books = lib.books;
  const soon = (lib.comingSoon || []).filter((s) => !findBook(s.slug)); // drops out once the book is loaded
  main.innerHTML = `
    <header class="lib-head">
      <img class="logo" src="/img/logo.png" alt="" width="96" height="96">
      <div>
        <div id="install"></div>
        <h1>Listen <small>a <a class="brand" href="https://www.dayaweb.org/">DayaWeb</a> production</small></h1>
        <p class="lede">Public-domain books, papers and articles read aloud. No sign-up required. Hassle&#8209;free.</p>
      </div>
      <button class="icon-btn share-app" data-act="share-app" aria-label="Share DayaWeb Listen" title="Share">${I.share}</button>
    </header>
    <div id="continue"></div>
    <section aria-labelledby="lib-h">
      <h2 id="lib-h" class="section-h">Library</h2>
      ${lib.failed
        ? `<div class="empty"><h3>Couldn't load the library</h3><p>Check your connection, then reload the page.</p></div>`
        : books.length
          ? `<ul class="grid">${books.map(bookCard).join('')}${soon.map(soonCard).join('')}</ul>`
          : `<div class="empty"><h3>No books yet</h3><p>The first audiobook is being prepared. Please check back soon.</p></div>`}
    </section>
    <footer class="site-foot">
      <p>Every book here is in the public domain. Narration is AI-generated.</p>
      <p>Your listening progress is kept only on this device. There are no accounts and no cookies.</p>
    </footer>`;
  renderInstall();
  refreshContinue();
  books.forEach(async (bk) => {
    const s = await offline.status(bk, player.audioUrl).catch(() => null);
    if (s && s.total && s.saved === s.total) {
      const wrap = main.querySelector(`[data-card="${bk.slug}"] .badge-wrap`);
      wrap?.insertAdjacentHTML('beforeend', '<span class="dl-flag">Downloaded</span>');
    }
  });
}

function bookCard(bk) {
  const s = store.summary(bk);
  const p = Math.round(s.fraction * 100);
  return `<li><a class="card" href="#/book/${esc(bk.slug)}" data-card="${esc(bk.slug)}">
    <span class="badge-wrap"><img src="${esc(badgeUrl(bk))}" alt="" loading="lazy" width="300" height="300">
      ${p > 0 ? `<span class="badge-bar"><i style="width:${p}%"></i></span>` : ''}</span>
    <span class="card-title">${esc(bk.title)}</span>
    <span class="card-meta">${esc(bk.author)} · ${esc(bk.year)}</span>
    ${p > 0 ? `<span class="visually-hidden">${p}% listened</span>` : ''}
  </a></li>`;
}

/** A cover for a book that isn't ready yet: nothing to open. */
function soonCard(s) {
  return `<li><div class="card soon">
    <span class="badge-wrap">${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy" width="300" height="300">` : `<span class="plain-cover" aria-hidden="true">${esc(s.title)}</span>`}</span>
    <span class="card-title">${esc(s.title)}</span>
    <span class="card-meta">${esc(s.author)} <b>Coming soon</b></span>
  </div></li>`;
}

function refreshContinue() {
  const box = $('#continue');
  if (!box) return;
  const cur = player.current();
  if (!cur.loaded) { box.innerHTML = ''; return; }
  const { book: bk, chapter: ch } = cur;
  const left = Math.max(0, cur.duration - cur.time);
  const pct = cur.duration ? Math.round((cur.time / cur.duration) * 100) : 0;
  box.innerHTML = `<h2 class="section-h">Continue listening</h2>
    <div class="continue">
      <img src="${esc(badgeUrl(bk))}" alt="" width="72" height="72">
      <div class="c-text">
        <a class="c-title" href="#/book/${esc(bk.slug)}">${esc(bk.title)}</a>
        <p class="c-sub">${esc(chapterLine(ch))}</p>
        <p class="c-sub" data-c-left>${fmtTime(left)} left</p>
      </div>
      <button class="play-btn" data-act="toggle" aria-label="${cur.paused ? 'Play' : 'Pause'} ${esc(bk.title)}">${cur.paused ? I.play : I.pause}</button>
      <span class="c-bar"><i style="width:${pct}%"></i></span>
    </div>`;
}

function renderInstall() {
  const box = $('#install');
  if (!box) return;
  box.innerHTML = install.mode()
    ? `<button class="btn install-btn" data-act="install" aria-label="Install app">${I.install}<span>Install<i> app</i></span></button>`
    : '';
}

/* ---------------- Book page ---------------- */

function renderNotFound() {
  document.title = 'Not found · Listen';
  main.innerHTML = `<a class="back" href="#/">${I.chevronLeft} Library</a>
    <h1>Book not found</h1><p class="lede">It may have moved. <a href="#/">Back to the library</a>.</p>`;
}

function renderBook(bk) {
  document.title = `${bk.title} · DayaWeb Listen`;
  const count = bk.chapters.length;
  const total = bk.chapters.reduce((t, c) => t + (c.duration || 0), 0);
  const dev = device();
  const feed = feedUrl(lib, bk);
  main.innerHTML = `
    <a class="back" href="#/"><img class="logo-sm" src="/img/logo.png" alt="" width="32" height="32">${I.chevronLeft} Library</a>
    <div class="book-layout">
      <div class="book-side">
        <div class="book-head">
          <img src="${esc(badgeUrl(bk))}" alt="Cover of ${esc(bk.title)}" width="400" height="400">
          <div>
            <div class="title-row">
              <h1>${esc(bk.title)}</h1>
              <button class="icon-btn" data-act="share-book" aria-label="Share ${esc(bk.title)}" title="Share">${I.share}</button>
            </div>
            <p class="author">${esc(bk.author)}</p>
            <p class="meta">${esc(bk.year)} · ${plural(count, 'chapter')} · ${fmtLong(total)} · ${esc(bk.narration || 'AI-narrated')}</p>
            <p class="listens" id="listens" hidden></p>
          </div>
        </div>
        <div class="overall" id="overall"></div>
        <div class="actions">
          <button class="btn" id="dl-btn" data-act="download">${I.download} Download for offline</button>
          <button class="btn" data-act="listen-app">${I.podcast} Open in podcast app</button>
        </div>
        <div class="dl-status" id="dl-status" aria-live="polite"></div>
      </div>
      <div class="book-main">
        <div id="chlist"></div>
        <section class="about" aria-labelledby="about-h">
          <h2 id="about-h">About this book</h2>
          ${bk.description ? `<p>${esc(bk.description)}</p>` : ''}
          <p><strong>Public domain.</strong> ${esc(bk.rights || `First published in ${bk.year}. This text is in the public domain.`)}</p>
          ${bk.source ? `<p>Text source: <a href="${esc(bk.source)}" rel="noopener">${esc(bk.sourceLabel || new URL(bk.source).hostname)}</a>.</p>` : ''}
          <p>Narration: ${esc(bk.narration || 'AI-generated')}. The voice is synthetic, not a human reader.</p>
          <h3>Listening in the car</h3>
          <p>This web app can't appear in CarPlay or Android Auto. For the car, choose <em>Open in podcast app</em> above: podcast apps work with both. Or download the files below and play them from your phone.</p>
          <h3>Files</h3>
          <ul>
            ${bk.zip ? `<li><a href="${esc(player.audioUrl(bk.zip))}" download>Whole book as a ZIP of MP3s${bk.zipBytes ? ` (${fmtBytes(bk.zipBytes)})` : ''}</a></li>` : ''}
            <li>Single chapters: use the ${I.more.replace('<svg', '<svg style="width:16px;height:16px;vertical-align:-3px"')} button beside a chapter.</li>
            <li><a href="${esc(feed)}">Podcast feed (RSS)</a></li>
          </ul>
          ${dev === 'ios' ? `<p>On iPhone, books saved for offline can be cleared by the system if you don't open Listen for a few weeks. If that happens, just download again.</p>` : ''}
        </section>
      </div>
    </div>`;
  refreshBook();
  refreshDownload(bk, true);
  stats.summary().then((s) => {
    const n = s?.books?.[bk.slug]?.complete;
    const el = $('#listens');
    if (el && n > 0) { el.textContent = `${n} complete ${n === 1 ? 'listen' : 'listens'}`; el.hidden = false; }
  });
}

function currentBook() {
  return route.name === 'book' ? findBook(route.slug) : null;
}

function refreshBook() {
  const bk = currentBook();
  if (!bk || !$('#chlist')) return;
  renderOverall(bk);
  renderList(bk);
}

function renderOverall(bk) {
  const s = store.summary(bk);
  const segs = bk.chapters.map((ch) => {
    if (!ch.file) return '<span class="seg none"></span>';
    const f = store.fraction(store.chapter(bk.slug, ch.number), ch.duration);
    return `<span class="seg" data-seg="${ch.number}"><i style="width:${(f * 100).toFixed(1)}%"></i></span>`;
  }).join('');
  const left = bk.chapters.reduce((t, c) => t + (c.duration || 0), 0) * (1 - s.fraction);
  const text = `${s.finished} of ${s.count} finished${s.finished < s.count ? ` · ${fmtLong(left)} left` : ''}`;
  $('#overall').innerHTML = `<p class="overall-text">${text}</p>
    <div class="segs" role="img" aria-label="${esc(text)}">${segs}</div>`;
}

function renderList(bk) {
  const cur = player.current();
  let html = '';
  // Group consecutive chapters by part. Chapters with no part (introduction,
  // appendix) sit in their own unheaded group.
  let key;
  bk.chapters.forEach((ch, i) => {
    const k = ch.part ?? null;
    if (i === 0 || k !== key) {
      if (i > 0) html += '</ul>';
      if (k != null) {
        const p = (bk.parts || []).find((x) => x.id === k);
        const named = p && p.title && p.title !== `Part ${k}`;
        html += `<h2 class="part-h">Part ${esc(k)}${named ? `<span>${esc(p.title)}</span>` : ''}</h2>`;
      }
      html += '<ul class="ch-list">';
      key = k;
    }
    html += row(bk, { ch, i, c: store.chapter(bk.slug, ch.number) }, cur);
  });
  if (bk.chapters.length) html += '</ul>';
  $('#chlist').innerHTML = html;
}

/** The three icons that open a chapter's words, plain English version and links. */
function trio(ch, i, act) {
  if (!ch.extras) return '';
  return `<div class="trio">${full.TABS.filter(([k]) => k === 'read' || ch.summary).map(([k, t, icon]) => `<button class="x-${k}" data-act="${act}" data-i="${i}" data-go="${k}" aria-label="${t}: ${esc(chapterName(ch))}" title="${t}">${icon}</button>`).join('')}</div>`;
}

function row(bk, { ch, i, c }, cur) {
  const isCur = cur.book === bk && cur.index === i;
  const missing = !ch.file;
  const pos = isCur ? cur.time : c.pos || 0;
  const showLeft = !missing && (c.status === 'started' || (isCur && pos > 0 && c.status !== 'finished'));
  let cls = '', icon = esc(chapterLabel(ch)), said = 'Not started';
  if (missing) { cls = 'is-missing'; said = 'Audio coming soon'; }
  else if (isCur) { cls = 'is-current' + (cur.paused ? '' : ' playing'); said = cur.paused ? 'Current chapter, paused' : 'Now playing'; }
  else if (c.status === 'finished') { cls = 'is-finished'; icon = I.tick; said = 'Finished'; }
  else if (c.status === 'started') { cls = 'is-started'; said = 'In progress'; }
  const dur = missing ? 'Coming soon' : showLeft ? `${fmtTime((ch.duration || 0) - pos)} left` : fmtTime(ch.duration);
  const pct = ch.duration ? Math.min(100, (pos / ch.duration) * 100) : 0;
  return `<li class="ch ${cls}" data-i="${i}">
    <button class="ch-main" data-act="${missing ? 'none' : 'play'}" data-i="${i}" ${missing ? 'aria-disabled="true"' : ''}>
      <span class="ch-icon">${icon}</span>
      <span class="ch-text">
        <span class="visually-hidden">${esc(chapterName(ch))}: </span>
        <span class="ch-title">${esc(ch.head)}</span>
        ${ch.sub ? `<span class="ch-sub">${esc(ch.sub)}</span>` : ''}
        ${showLeft ? `<span class="ch-bar"><i style="width:${pct.toFixed(1)}%"></i></span>` : ''}
        <span class="visually-hidden">. ${said}.</span>
      </span>
      ${isCur ? I.bars : ''}
      <span class="ch-dur">${dur}</span>
    </button>
    ${trio(ch, i, 'extra')}
    <button class="ch-more" data-act="menu" data-i="${i}" aria-label="Options for ${esc(chapterName(ch))}">${I.more}</button>
  </li>`;
}

/** Cheap update of the playing/paused look without rebuilding the list. */
function refreshRowsState() {
  const bk = currentBook();
  if (!bk) return;
  const cur = player.current();
  if (cur.book !== bk) return;
  const li = main.querySelector(`.ch[data-i="${cur.index}"]`);
  if (li) li.classList.toggle('playing', !cur.paused);
  if (!li) renderList(bk);
  refreshContinue();
}

function chapterMenu(bk, i) {
  const ch = bk.chapters[i];
  if (!ch) return;
  const c = store.chapter(bk.slug, ch.number);
  const items = [];
  if (ch.file) items.push({ label: 'Play from the start', action: () => player.load(bk, i, { autoplay: true, position: 0 }) });
  if (c.status !== 'finished') items.push({ label: 'Mark as finished', action: () => player.mark(bk, ch, 'finished') });
  if (c.status !== 'unplayed') items.push({ label: 'Mark as unplayed', action: () => player.mark(bk, ch, 'unplayed') });
  if (ch.file) items.push({ label: 'Download this chapter (MP3)', href: player.audioUrl(ch.file), download: true });
  openMenu(chapterLine(ch), items);
}

/* ---------------- Downloads ---------------- */

async function refreshDownload(bk, fetchStatus = false) {
  if (fetchStatus) {
    const s = await offline.status(bk, player.audioUrl).catch(() => ({ saved: 0, total: 0 }));
    dl[bk.slug] = { ...(dl[bk.slug] || {}), ...s, busy: offline.isDownloading(bk.slug) };
  }
  const d = dl[bk.slug] || { saved: 0, total: 0 };
  const btn = $('#dl-btn');
  const box = $('#dl-status');
  if (!btn || currentBook() !== bk) return;
  const complete = d.total > 0 && d.saved === d.total;
  const ios = device() === 'ios';
  if (d.busy) {
    const pct = d.total ? ((d.saved + (d.current || 0)) / d.total) * 100 : 0;
    btn.innerHTML = `${I.download} Downloading…`;
    btn.disabled = true;
    box.innerHTML = `<div class="meter" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct.toFixed(1)}%"></i></div>
      <div class="row"><span>Saving chapter ${Math.min(d.saved + 1, d.total)} of ${d.total}</span>
      <button class="link-btn" data-act="dl-cancel">Stop</button></div>`;
    return;
  }
  btn.disabled = false;
  if (complete) {
    btn.innerHTML = `${I.check} Downloaded`;
    box.innerHTML = `<div class="row"><span class="dl-badge">${I.check} Saved on this device</span>
      <button class="link-btn" data-act="dl-remove">Remove download</button></div>
      ${ios ? '<p class="hint">iPhone may clear saved books if Listen goes unused for a few weeks.</p>' : ''}`;
  } else if (d.saved > 0) {
    btn.innerHTML = `${I.download} Resume download`;
    box.innerHTML = `<div class="row"><span>${d.saved} of ${d.total} chapters saved${d.error ? ' · stopped' : ''}</span>
      <button class="link-btn" data-act="dl-remove">Remove</button></div>`;
  } else {
    btn.innerHTML = `${I.download} Download for offline`;
    box.innerHTML = d.error ? `<p>${esc(d.error)}</p>` : '';
  }
}

async function startDownload(bk) {
  if (!offline.isSupported()) {
    toast("This browser can't save books for offline. Try the ZIP download instead.");
    return;
  }
  stats.send('download_start', { book: bk.slug });
  dl[bk.slug] = { ...(dl[bk.slug] || {}), busy: true, error: null, current: 0 };
  refreshDownload(bk);
  let last = 0;
  try {
    await offline.download(bk, player.audioUrl, ({ done, total, current }) => {
      Object.assign(dl[bk.slug], { saved: done, total, current });
      const now = performance.now();
      if (now - last > 250 || current === 0) { last = now; refreshDownload(bk); }
    });
    await Promise.all(bk.chapters.filter((c) => c.extras).map((c) => fetch('/' + c.extras).catch(() => {}))); // the service worker keeps these
    dl[bk.slug].busy = false;
    toast(`${bk.title} is saved for offline listening`);
  } catch (err) {
    dl[bk.slug].busy = false;
    dl[bk.slug].error = err.name === 'AbortError' ? null : `Download stopped: ${err.message}. Tap Resume to carry on.`;
    if (err.name !== 'AbortError') toast('Download stopped. You can resume it.');
  }
  await refreshDownload(bk, true);
}

/* ---------------- Player dock ---------------- */

function renderDock() {
  const cur = player.current();
  if (!cur.loaded) { dock.innerHTML = ''; return; }
  dock.innerHTML = miniPlayer(cur);
  full.update(cur, badgeUrl(cur.book));
  onTick();
}

/** Thin bar on every page. Tapping it opens the full-screen player. */
function miniPlayer(cur) {
  const { book: bk, chapter: ch } = cur;
  return `<div class="player mini-wrap" role="region" aria-label="Player">
    <span class="mini-bar"><i data-mini-bar></i></span>
    <div class="mini${ch.extras ? ' has-trio' : ''}">
      <button class="bar-open" data-act="expand" aria-label="Open player: ${esc(chapterLine(ch))}">
        ${ch.extras ? '' : I.chevronUp}
        <img src="${esc(badgeUrl(bk))}" alt="" width="44" height="44">
        <span class="bar-text">
          <span class="m-title">${esc(ch.head)}</span>
          <span class="m-sub"><span data-bar-left></span> · ${esc(bk.title)}</span>
        </span>
      </button>
      ${trio(ch, cur.index, 'words')}
      <button class="play-btn" data-act="toggle" aria-label="${cur.paused ? 'Play' : 'Pause'}">${cur.paused ? I.play : I.pause}</button>
    </div>
  </div>`;
}

function sleepLabel(sleep) {
  if (!sleep) return { html: I.moon, label: 'Sleep timer: off' };
  if (sleep.mode === 'end') return { html: 'End', label: 'Sleep timer: end of chapter' };
  const m = Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000));
  return { html: `${m}m`, label: `Sleep timer: ${m} minutes left` };
}

/** Seek bar and buttons at the foot of the full-screen player. */
function controls(cur) {
  const sl = sleepLabel(cur.sleep);
  const rate = String(cur.rate);
  return `<div class="seek">
      <input type="range" id="seek" min="0" max="${Math.round(cur.duration) || 1}" step="1" value="0" aria-label="Position in chapter">
      <div class="times"><span id="t-el">0:00</span><span id="t-rem">-0:00</span></div>
    </div>
    <div class="controls">
      <button class="txt-btn" data-act="speed" aria-label="Playback speed ${rate} times. Change speed">${rate}×</button>
      <button class="icon-btn" data-act="prev" aria-label="Start of chapter, then previous chapter">${I.prev}</button>
      <button class="icon-btn skip-btn" data-act="back" aria-label="Back 15 seconds">${I.back}<small>15</small></button>
      <button class="play-btn lg" data-act="toggle" aria-label="${cur.paused ? 'Play' : 'Pause'}">${cur.paused ? I.play : I.pause}</button>
      <button class="icon-btn skip-btn" data-act="fwd" aria-label="Forward 30 seconds">${I.fwd}<small>30</small></button>
      <button class="icon-btn" data-act="next" aria-label="End of chapter, then next chapter">${I.next}</button>
      <button class="txt-btn sleep-btn${cur.sleep ? ' on' : ''}" data-act="sleep" aria-label="${sl.label}"><span data-sleep>${sl.html}</span><small>Sleep</small></button>
    </div>`;
}

let lastSleepPaint = 0;
function onTick() {
  const cur = player.current();
  if (!cur.loaded) return;
  const d = cur.duration || 0;
  const t = Math.min(cur.time, d || cur.time);
  const pct = d ? (t / d) * 100 : 0;
  const seek = $('#seek');
  if (seek && !dragging) {
    if (Math.round(d) && Number(seek.max) !== Math.round(d)) seek.max = Math.round(d);
    seek.value = Math.floor(t);
    seek.style.setProperty('--p', pct + '%');
    seek.setAttribute('aria-valuetext', `${fmtTime(t)} of ${fmtTime(d)}`);
    $('#t-el').textContent = fmtTime(t);
    $('#t-rem').textContent = '-' + fmtTime(d - t);
  }
  const mb = dock.querySelector('[data-mini-bar]');
  if (mb) mb.style.width = pct + '%';
  const bl = dock.querySelector('[data-bar-left]');
  if (bl) bl.textContent = `${fmtTime(d - t)} left`;
  if (cur.sleep?.mode === 'time' && performance.now() - lastSleepPaint > 5000) {
    lastSleepPaint = performance.now();
    const b = $('[data-sleep]');
    if (b) { const s = sleepLabel(cur.sleep); b.innerHTML = s.html; b.parentElement.setAttribute('aria-label', s.label); }
  }
  full.tick(t);
  // Continue card
  const left = main.querySelector('[data-c-left]');
  if (left) {
    left.textContent = `${fmtTime(d - t)} left`;
    const bar = main.querySelector('.continue .c-bar i');
    if (bar) bar.style.width = pct + '%';
  }
  // Current row and its segment on the book page
  if (currentBook() === cur.book) {
    const li = main.querySelector(`.ch[data-i="${cur.index}"]`);
    if (li) {
      const bar = li.querySelector('.ch-bar i');
      if (bar) bar.style.width = pct.toFixed(1) + '%';
      const durEl = li.querySelector('.ch-dur');
      const c = store.chapter(cur.book.slug, cur.chapter.number);
      if (bar && durEl && c.status !== 'finished') durEl.textContent = `${fmtTime(d - t)} left`;
      if (!bar && t > 1 && c.status !== 'finished') renderList(cur.book);
    }
    const seg = main.querySelector(`[data-seg="${cur.chapter.number}"] i`);
    if (seg) {
      const c = store.chapter(cur.book.slug, cur.chapter.number);
      seg.style.width = (c.status === 'finished' ? 100 : pct).toFixed(1) + '%';
    }
  }
}

function onSeekInput(e) {
  if (e.target.id !== 'seek') return;
  dragging = true;
  const cur = player.current();
  const t = Number(e.target.value);
  const d = cur.duration || 0;
  e.target.style.setProperty('--p', (d ? (t / d) * 100 : 0) + '%');
  $('#t-el').textContent = fmtTime(t);
  $('#t-rem').textContent = '-' + fmtTime(d - t);
}
function onSeekChange(e) {
  if (e.target.id !== 'seek') return;
  player.seekTo(Number(e.target.value));
  dragging = false;
}

function onDockClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const cur = player.current();
  switch (b.dataset.act) {
    case 'expand': full.open(); break;
    case 'words': full.open(b.dataset.go); break;
    case 'collapse': full.close(); break;
    case 'toggle': player.toggle(); break;
    case 'prev': player.toStart(); break;
    case 'next': player.toEnd(); break;
    case 'back': player.skip(-15); break;
    case 'fwd': player.skip(30); break;
    case 'speed': openSpeed(cur.rate, player.setSpeed); break;
    case 'sleep': {
      const s = cur.sleep;
      const opt = (label, val) => ({
        label, on: val === null ? !s : val === 'end' ? s?.mode === 'end' : false,
        action: () => { player.setSleep(val); if (val) toast(val === 'end' ? 'Stopping at the end of this chapter' : `Stopping in ${val} minutes`); },
      });
      openMenu('Sleep timer', [opt('Off', null), opt('15 minutes', 15), opt('30 minutes', 30), opt('45 minutes', 45), opt('60 minutes', 60), opt('End of chapter', 'end')]);
      break;
    }
  }
}

/* ---------------- Page clicks, long-press, keyboard ---------------- */

let suppressClick = false;
function onMainClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
  const bk = currentBook();
  const i = Number(b.dataset.i);
  switch (b.dataset.act) {
    case 'toggle': player.toggle(); break;
    case 'install':
      if (install.mode() === 'ios-hint') openNote('Install Listen', "Tap your browser's Share button, then Add to Home Screen.");
      else install.prompt();
      break;
    case 'share-app':
      share({ title: 'DayaWeb Listen', text: 'Free public-domain audiobooks. No sign-up.', url: `${location.origin}/` });
      break;
    case 'share-book':
      if (bk) share({ title: bk.title, text: `${bk.title} by ${bk.author}: listen free, no sign-up.`, url: `${location.origin}/book/${bk.slug}` });
      break;
    case 'play': { // start the chapter and show it full screen
      if (!bk) break;
      const cur = player.current();
      if (cur.book !== bk || cur.index !== i) player.load(bk, i); else if (cur.paused) player.play();
      full.open();
      break;
    }
    case 'menu': if (bk) chapterMenu(bk, i); break;
    case 'extra': {
      if (!bk) break;
      const cur = player.current();
      if (cur.book !== bk || cur.index !== i) player.load(bk, i, { autoplay: false });
      full.open(b.dataset.go);
      break;
    }
    case 'listen-app': if (bk) openListenSheet(lib, bk); break;
    case 'download': {
      if (!bk) break;
      const d = dl[bk.slug];
      if (d && d.total && d.saved === d.total) openMenu('Saved for offline', [{ label: 'Remove download', action: () => removeDownload(bk) }]);
      else startDownload(bk);
      break;
    }
    case 'dl-cancel': if (bk) offline.cancel(bk.slug); break;
    case 'dl-remove': if (bk) removeDownload(bk); break;
  }
}

async function removeDownload(bk) {
  await offline.remove(bk, player.audioUrl);
  dl[bk.slug] = { saved: 0, total: 0 };
  await refreshDownload(bk, true);
  toast('Download removed');
}

function wireLongPress() {
  let timer = null;
  let start = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  main.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.ch-main');
    if (!b || e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      timer = null;
      suppressClick = true;
      const bk = currentBook();
      if (bk) chapterMenu(bk, Number(b.dataset.i));
      navigator.vibrate?.(10);
    }, 550);
  });
  main.addEventListener('pointermove', (e) => {
    if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => main.addEventListener(t, cancel));
  main.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.ch-main');
    if (!b) return;
    e.preventDefault();
    cancel();
    const bk = currentBook();
    if (bk && !suppressClick) chapterMenu(bk, Number(b.dataset.i));
  });
  // A long-press that opened the menu should not also start playback on release.
  document.addEventListener('click', () => { setTimeout(() => { suppressClick = false; }, 0); }, true);
}

function onKey(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { full.close(); return; }
  const tag = (e.target.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select', 'button', 'a'].includes(tag) || document.querySelector('dialog[open]')) return;
  if (!player.current().loaded) return;
  if (e.key === ' ' || e.key === 'k') { e.preventDefault(); player.toggle(); }
  else if (e.key === 'ArrowLeft' || e.key === 'j') player.skip(-15);
  else if (e.key === 'ArrowRight' || e.key === 'l') player.skip(30);
}

// Expose for debugging in the console only.
window.__listen = { player, store, get lib() { return lib; } };
