// Anonymous listening events. No cookies, no identifiers: each event stands alone.
// The Worker adds only a coarse country and device class, then counts it.

let base = null;
const ref = classifyReferrer();

export function init(site) {
  base = site?.statsBase || null;
}

function classifyReferrer() {
  try {
    if (!document.referrer) return 'direct';
    const host = new URL(document.referrer).hostname;
    if (host === location.hostname) return 'direct';
    if (/(^|\.)dayaweb\.org$/.test(host)) return 'dayaweb';
    if (/google\.|bing\.|duckduckgo\.|yahoo\.|ecosia\.|brave\.|startpage\./.test(host)) return 'search';
    if (/facebook\.|fb\.|twitter\.|t\.co$|x\.com|linkedin\.|lnkd\.|reddit\.|bsky\.|mastodon|threads\.|instagram\./.test(host)) return 'social';
    return 'other';
  } catch {
    return 'other';
  }
}

export function send(type, data = {}) {
  if (!base) return;
  const body = JSON.stringify({ type, ref, ...data });
  try {
    const blob = new Blob([body], { type: 'application/json' });
    if (navigator.sendBeacon && navigator.sendBeacon(base + 'event', blob)) return;
    fetch(base + 'event', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true }).catch(() => {});
  } catch { /* stats must never break playback */ }
}

let summaryPromise = null;
/** Public counts, e.g. { books: { slug: { complete: 12, plays: 340 } } }, or null. */
export function summary() {
  if (!base) return Promise.resolve(null);
  summaryPromise ||= fetch(base + 'summary')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return summaryPromise;
}
