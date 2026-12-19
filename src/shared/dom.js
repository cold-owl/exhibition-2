const QUEUE_KEY = 'exhibition_offline_queue';
let flushing = false;

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

import { syncSceneTheme } from './effects.js';

export function applyTheme(exp) {
  document.documentElement.dataset.theme = exp?.themePreset || 'cyber';
  syncSceneTheme();
}

export function formUrl(slug, kiosk = false) {
  const q = [`form=${encodeURIComponent(slug)}`];
  if (kiosk) q.push('kiosk=1');
  return `${location.origin}/survey.html?${q.join('&')}`;
}

export function getDeviceType() {
  const w = window.innerWidth;
  return w < 768 ? 'Mobile' : w < 1024 ? 'Tablet' : 'Desktop';
}

export function getQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}

export async function enqueueOrSend(url, body) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) return { sent: true, offline: false };
    if (res.status >= 400 && res.status < 500) {
      const err = await res.json().catch(() => ({}));
      throw Object.assign(new Error(err.error || 'Validation failed'), { isValidation: true });
    }
    throw new Error('Server unavailable');
  } catch (err) {
    if (err.isValidation) throw err;
    const q = getQueue();
    q.push({ url, body });
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
    return { sent: false, offline: true };
  }
}

export async function flushQueue() {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    const remaining = [];
    for (const item of getQueue()) {
      try {
        const res = await fetch(item.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.body) });
        if (!res.ok && res.status >= 500) remaining.push(item);
      } catch { remaining.push(item); }
    }
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  } finally { flushing = false; }
}
export function getDeviceId() {
  const key = 'exhibition_device_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = uid();
    localStorage.setItem(key, id);
  }
  return id;
}