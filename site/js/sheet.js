// "Open in podcast app" bottom sheet and the small option menus.
// Subscribe links differ between apps and platforms: test each one on real devices.
import { esc, device, toast } from './util.js';
import { I } from './icons.js';
import * as stats from './stats.js';

const strip = (u) => u.replace(/^https?:\/\//, '');
const enc = encodeURIComponent;

const APPS = {
  apple: { name: 'Apple Podcasts', letter: 'A', href: (u) => `podcast://${strip(u)}` },
  overcast: { name: 'Overcast', letter: 'O', href: (u) => `overcast://x-callback-url/add?url=${enc(u)}` },
  pocketcasts: { name: 'Pocket Casts', letter: 'P', href: (u) => `pktc://subscribe/${strip(u)}` },
  antennapod: { name: 'AntennaPod', letter: 'A', href: (u, t) => `https://antennapod.org/deeplink/subscribe?url=${enc(u)}&title=${enc(t)}` },
  podcastaddict: { name: 'Podcast Addict', letter: 'P', href: (u) => `podcastaddict://${strip(u)}` },
};
const BY_DEVICE = {
  ios: ['apple', 'overcast', 'pocketcasts'],
  android: ['pocketcasts', 'antennapod', 'podcastaddict'],
  desktop: [],
};

export function feedUrl(lib, bk) {
  return new URL(bk.feed || `feeds/${bk.slug}.xml`, lib.site.siteUrl).href;
}

function appRows(keys, url, bk) {
  return `<ul class="app-list">${keys.map((k) => {
    const a = APPS[k];
    return `<li><a class="app-row" href="${esc(a.href(url, bk.title))}" data-app="${k}">
      <span class="tile" aria-hidden="true">${a.letter}</span><span class="a-name">${esc(a.name)}</span><span class="a-go" aria-hidden="true">›</span></a></li>`;
  }).join('')}</ul>`;
}

export function openListenSheet(lib, bk) {
  const dlg = document.getElementById('sheet');
  const url = feedUrl(lib, bk);
  const dev = device();
  const qr = '/' + (bk.feed || `feeds/${bk.slug}.xml`).replace(/\.xml$/, '-qr.svg');
  const primary = BY_DEVICE[dev];
  const others = Object.keys(APPS).filter((k) => !primary.includes(k));

  dlg.innerHTML = `<div class="sheet-in">
    <div class="grabber" aria-hidden="true"></div>
    <button class="icon-btn sheet-close" data-close aria-label="Close">${I.close}</button>
    <h2 id="sheet-title">Open in podcast app</h2>
    <p class="sub">Choose an app. Each chapter arrives as an episode.</p>
    ${dev === 'desktop'
      ? `<img class="qr" src="${esc(qr)}" alt="QR code for the podcast feed of ${esc(bk.title)}" width="180" height="180">
         <p class="qr-cap">Scan with your phone's camera to open it there.</p>
         <details><summary>Open in an app on this computer</summary>${appRows(Object.keys(APPS), url, bk)}</details>`
      : `${appRows(primary, url, bk)}
         <details><summary>Other apps</summary>${appRows(others, url, bk)}</details>`}
    <div class="feed-box">
      <p>Another app? Paste this link in it.</p>
      <div class="feed-row">
        <input type="text" readonly value="${esc(url)}" aria-label="Podcast feed address">
        <button class="btn primary small" data-copy>Copy link</button>
      </div>
    </div>
  </div>`;

  dlg.querySelector('[data-copy]').addEventListener('click', async () => {
    const input = dlg.querySelector('.feed-row input');
    try { await navigator.clipboard.writeText(url); }
    catch { input.select(); document.execCommand?.('copy'); }
    stats.send('app_tap', { book: bk.slug, app: 'copy' });
    toast('Feed link copied');
  });
  dlg.onclick = (e) => {
    const a = e.target.closest('[data-app]');
    if (a) stats.send('app_tap', { book: bk.slug, app: a.dataset.app });
  };
  wireClose(dlg);
  dlg.showModal();
}

/** A simple list menu. items: [{ label, action?, href?, on?, download? }] */
export function openMenu(title, items) {
  const dlg = document.getElementById('menu');
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<div class="sheet-in">
    <div class="grabber" aria-hidden="true"></div>
    <p class="menu-title">${esc(title)}</p>
    <ul class="menu-list">${items.map((it, i) => `<li>${it.href
      ? `<a class="menu-item" href="${esc(it.href)}" ${it.download ? 'download' : ''} data-i="${i}">${esc(it.label)}</a>`
      : `<button class="menu-item${it.on ? ' on' : ''}" data-i="${i}" ${it.on ? 'aria-current="true"' : ''}>${esc(it.label)}</button>`}</li>`).join('')}
      <li><button class="menu-item" data-close>Cancel</button></li></ul>
  </div>`;
  dlg.onclick = (e) => {
    const el = e.target.closest('[data-i]');
    if (!el) return;
    const it = items[Number(el.dataset.i)];
    if (it.action) { e.preventDefault(); it.action(); }
    dlg.close();
  };
  wireClose(dlg);
  dlg.showModal();
}

/** A short note on a word. */
export function openNote(title, text) {
  const dlg = document.getElementById('menu');
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<div class="sheet-in"><div class="grabber" aria-hidden="true"></div>
    <h2>${esc(title)}</h2><p>${esc(text)}</p><button class="btn speed-done" data-close>Done</button></div>`;
  dlg.onclick = null;
  wireClose(dlg);
  dlg.showModal();
}

const SPEED_MIN = 0.5, SPEED_MAX = 3, SPEED_PRESETS = [0.7, 0.8, 0.9, 1, 1.2, 1.5, 1.7, 2];

/** Speed panel: slider, - and + in steps of 0.1, and presets. Changes apply at once. */
export function openSpeed(rate, onChange) {
  const dlg = document.getElementById('menu');
  const at = (r) => (r - SPEED_MIN) / (SPEED_MAX - SPEED_MIN);
  const show = (r) => (Number.isInteger(r * 10) ? r.toFixed(1) : String(r));
  dlg.setAttribute('aria-label', 'Playback speed');
  dlg.innerHTML = `<div class="sheet-in speed">
    <div class="grabber" aria-hidden="true"></div>
    <div class="speed-head"><h2>Speed</h2><output data-val></output></div>
    <div class="speed-row">
      <button class="speed-step" data-step="-0.1" aria-label="Slower">${I.minus}</button>
      <div class="speed-slide" style="--one:${at(1)}">
        <input type="range" min="${SPEED_MIN}" max="${SPEED_MAX}" step="0.1" aria-label="Playback speed">
      </div>
      <button class="speed-step" data-step="0.1" aria-label="Faster">${I.plus}</button>
    </div>
    <div class="speed-presets">${SPEED_PRESETS.map((r) => `<div><button data-rate="${r}">${show(r)}</button>${r === 1 ? '<small>Default</small>' : ''}</div>`).join('')}</div>
    <button class="btn speed-done" data-close>Done</button>
  </div>`;
  const input = dlg.querySelector('input');
  const paint = () => {
    input.value = rate;
    input.style.setProperty('--at', at(rate));
    input.setAttribute('aria-valuetext', `${show(rate)} times`);
    dlg.querySelector('[data-val]').textContent = `${show(rate)}×`;
    dlg.querySelector('[data-step="-0.1"]').disabled = rate <= SPEED_MIN;
    dlg.querySelector('[data-step="0.1"]').disabled = rate >= SPEED_MAX;
    dlg.querySelectorAll('[data-rate]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.rate) === rate));
  };
  const set = (r) => {
    rate = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(r * 10) / 10));
    paint();
    onChange(rate);
  };
  input.addEventListener('input', () => set(Number(input.value)));
  dlg.onclick = (e) => {
    const b = e.target.closest('[data-step], [data-rate]');
    if (b) set(b.dataset.rate ? Number(b.dataset.rate) : rate + Number(b.dataset.step));
  };
  paint();
  wireClose(dlg);
  dlg.showModal();
}

function wireClose(dlg) {
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
  // Tap on the backdrop closes.
  dlg.onpointerdown = (e) => { if (e.target === dlg) dlg.close(); };
}
