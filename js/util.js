// 小物

export function lsGet(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
export function lsSet(k, v) {
  try {
    if (v === null || v === '') localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch { /* 保存できない環境では何もしない */ }
}

export const pad = (n) => String(n).padStart(2, '0');

export function stamp(t) {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const device = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iphone' : 'pc';
export function newId() {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${device}-${Math.random().toString(36).slice(2, 6)}`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// https で始まるURLだけをリンクにする
export const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');

export const $ = (sel, root = document) => root.querySelector(sel);
