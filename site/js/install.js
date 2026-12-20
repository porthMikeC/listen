// "Install app": the browser's own prompt on Android, Chrome and Edge; a Share hint on iPhone.
import { device, isStandalone } from './util.js';

let deferred = null;
const subs = new Set();
const notify = () => subs.forEach((fn) => fn());

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  notify();
});
addEventListener('appinstalled', () => { deferred = null; notify(); });

export const onChange = (fn) => subs.add(fn);

/** 'prompt' | 'ios-hint' | null */
export function mode() {
  if (isStandalone()) return null;
  if (deferred) return 'prompt';
  if (device() === 'ios') return 'ios-hint';
  return null;
}

export async function prompt() {
  if (!deferred) return;
  deferred.prompt();
  try { await deferred.userChoice; } catch { /* dismissed */ }
  deferred = null;
  notify();
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* site still works without it */ });
  });
}
