// リストの保持と同期。端末に写しを置き(電波がなくても見られる)、ドライブの list.json と品物ごとに新しい方を採る
import { lsGet, lsSet } from './util.js';
import { readList, writeList } from './drive.js';
import { isSignedIn, AuthError } from './auth.js';

let data = load();
const listeners = new Set();
let syncState = { busy: false, error: '', at: Number(lsGet('shop.syncedAt') || 0) };

function load() {
  try {
    const d = JSON.parse(lsGet('shop.data') || '{"items":[]}');
    return Array.isArray(d.items) ? d : { items: [] };
  } catch { return { items: [] }; }
}

export const items = () => data.items.filter((x) => !x.deleted);
export const onChange = (fn) => listeners.add(fn);
export const getSync = () => syncState;
const notify = () => listeners.forEach((fn) => fn());

function saveLocal() {
  lsSet('shop.data', JSON.stringify(data));
  lsSet('shop.dirty', '1');
}

// 品物を書き換える。updatedAt で端末間の新旧を決める
export function put(item) {
  item.updatedAt = Date.now();
  const i = data.items.findIndex((x) => x.id === item.id);
  if (i >= 0) data.items[i] = item;
  else data.items.push(item);
  saveLocal();
  notify();
  schedule();
}

export const get = (id) => data.items.find((x) => x.id === id);

// 消した品物は印だけ残す(もう一方の端末の古い写しで生き返らないように)。30日たった印は捨てる
export function remove(id) {
  const it = get(id);
  if (!it) return;
  put({ id, deleted: true });
}

function merge(a, b) {
  const map = new Map();
  for (const x of [...(a?.items || []), ...(b?.items || [])]) {
    const cur = map.get(x.id);
    if (!cur || (x.updatedAt || 0) > (cur.updatedAt || 0)) map.set(x.id, x);
  }
  const limit = Date.now() - 30 * 86400000;
  return { items: [...map.values()].filter((x) => !(x.deleted && (x.updatedAt || 0) < limit)) };
}

let timer = null;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => sync(), 1500);
}

let running = null;
export function sync() {
  if (!isSignedIn() || !navigator.onLine) return Promise.resolve();
  if (running) return running.then(() => (lsGet('shop.dirty') ? sync() : undefined));
  running = (async () => {
    syncState = { ...syncState, busy: true, error: '' };
    notify();
    try {
      const remote = await readList();
      const merged = merge(remote, data);
      const changed = JSON.stringify(merged) !== JSON.stringify(remote);
      // 同期の最中に書き換えられた分を消さないよう、手元の最新とももう一度合わせる
      data = merge(merged, data);
      lsSet('shop.data', JSON.stringify(data));
      lsSet('shop.dirty', null);
      if (changed) await writeList(data);
      syncState = { busy: false, error: '', at: Date.now() };
      lsSet('shop.syncedAt', String(syncState.at));
    } catch (e) {
      syncState = { ...syncState, busy: false, error: e instanceof AuthError ? 'auth' : e.message };
    } finally {
      running = null;
      notify();
    }
  })();
  return running;
}
