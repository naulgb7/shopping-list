// Googleドライブの読み書き(権限 drive.file = このアプリが作ったファイルだけ)
// マイドライブ/買い物リスト/list.json の1ファイルにリスト全体を置く
import { FOLDER_NAME, FILE_NAME } from '../config.js';
import { getToken, clearToken, AuthError } from './auth.js';
import { lsGet, lsSet } from './util.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function call(url, options = {}, as = 'json') {
  const token = getToken();
  if (!token) throw new AuthError('Googleに接続していません');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
    });
    if (res.status === 401) {
      clearToken();
      throw new AuthError('Googleの接続が切れました');
    }
    if (res.status === 404) throw new NotFound();
    if (!res.ok) throw new Error(`ドライブ ${res.status}: ${(await res.text()).slice(0, 200)}`);
    if (as === 'text') return await res.text();
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('ドライブの応答がありません。電波を確かめてください');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

class NotFound extends Error {}

const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const list = (query) => call(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)&orderBy=createdTime`).then((r) => r.files);

async function folderId() {
  const cached = lsGet('shop.folderId');
  if (cached) return cached;
  const found = await list(`name='${q(FOLDER_NAME)}' and mimeType='${FOLDER_MIME}' and 'root' in parents and trashed=false`);
  let id = found[0]?.id;
  if (!id) {
    id = (await call(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME, parents: ['root'] }),
    })).id;
  }
  lsSet('shop.folderId', id);
  return id;
}

async function fileId(create) {
  const cached = lsGet('shop.fileId');
  if (cached) return cached;
  const parent = await folderId();
  const found = await list(`name='${q(FILE_NAME)}' and '${parent}' in parents and trashed=false`);
  let id = found[0]?.id;
  if (!id && create) {
    const boundary = 'sl' + Math.random().toString(36).slice(2);
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name: FILE_NAME, parents: [parent], mimeType: 'application/json' }) +
      `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"items":[]}\r\n--${boundary}--`;
    id = (await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    })).id;
  }
  if (id) lsSet('shop.fileId', id);
  return id || null;
}

// ファイルやフォルダが消されたら、覚えたidを捨てて探し直す
function forget() {
  lsSet('shop.fileId', null);
  lsSet('shop.folderId', null);
}

export async function readList() {
  for (let i = 0; i < 2; i++) {
    const id = await fileId(false);
    if (!id) return null;
    try {
      return JSON.parse(await call(`${API}/files/${id}?alt=media`, {}, 'text'));
    } catch (e) {
      if (!(e instanceof NotFound)) throw e;
      forget();
    }
  }
  return null;
}

export async function writeList(data) {
  for (let i = 0; i < 2; i++) {
    const id = await fileId(true);
    try {
      await call(`${UPLOAD}/files/${id}?uploadType=media&fields=id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(data),
      });
      return;
    } catch (e) {
      if (!(e instanceof NotFound)) throw e;
      forget();
    }
  }
}
