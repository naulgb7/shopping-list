// 画面。追加 → 価格調査 → (AIが勧めたら)比較するか聞く → 比較。チェックで購入済みへ
import { APP_VERSION } from '../config.js';
import { $, esc, safeUrl, stamp, newId, lsGet, lsSet } from './util.js';
import { items, put, get, remove, onChange, sync, getSync } from './store.js';
import { isSignedIn, signIn, signOut, onAuthChange } from './auth.js';
import { lookupPrice, compareProducts, getKey, setKey } from './gemini.js';

const openList = $('#openList');
const doneList = $('#doneList');
const msg = $('#msg');

function say(text, err) {
  msg.textContent = text;
  msg.classList.toggle('err', !!err);
}

// ---- 一覧 ----
const yen = (n) => (typeof n === 'number' && isFinite(n) ? `${Math.round(n).toLocaleString('ja-JP')}円` : '');
const STALE = 3 * 60000; // 調査中のまま3分たったものは止まったとみなす

function priceHtml(it) {
  const p = it.price;
  if (!p) return '';
  if (p.state === 'loading' && Date.now() - (p.at || 0) < STALE) return '<p class="price sub"><span class="spin"></span>価格を調べています</p>';
  if (p.state !== 'done') {
    const why = p.state === 'error' ? esc(p.error) : '調べている途中で止まりました';
    return `<p class="price sub">${why}</p><div class="row"><button class="btn ghost small" data-act="retry">調べ直す</button></div>`;
  }
  const d = p.data || {};
  const range = d.min != null || d.max != null ? `<b>${esc(yen(d.min))}${d.max != null && d.max !== d.min ? ` 〜 ${esc(yen(d.max))}` : ''}</b> ` : '';
  const sp = d.storePrice && d.storePrice !== '不明' ? `<br>${esc(it.store)}: ${esc(d.storePrice)}` : '';
  return `<p class="price">${range}${esc(d.price || '')}${sp}</p>` +
    `<p class="sub">${esc(stamp(p.at))} 時点 <button class="link" data-act="retry">調べ直す</button></p>` + srcHtml(p.sources);
}

function srcHtml(list) {
  const a = (list || []).map((s) => (safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : '')).join('');
  return a ? `<p class="src">${a}</p>` : '';
}

const ROWS = [['main', 'メイン機能'], ['sub', 'サブ機能'], ['weight', '重量'], ['size', 'サイズ'], ['price', '価格'], ['stock', '在庫']];

function compareHtml(it) {
  const c = it.compare;
  if (!c || c.state === 'none' || c.state === 'no') return '';
  if (c.state === 'ask') {
    return `<div class="ask"><p>比較しますか?<br><span class="sub">${esc(c.reason || '')}</span></p>` +
      '<button class="btn small" data-act="cmpYes">する</button><button class="btn ghost small" data-act="cmpNo">しない</button></div>';
  }
  if (c.state === 'loading' && Date.now() - (c.at || 0) < STALE) return '<p class="sub"><span class="spin"></span>候補を2つ選んで比べています</p>';
  if (c.state !== 'done') {
    const why = c.state === 'error' ? esc(c.error) : '比較の途中で止まりました';
    return `<div class="ask"><p>${why}</p><button class="btn small" data-act="cmpYes">比較し直す</button></div>`;
  }
  const ps = (c.data?.products || []).slice(0, 2);
  if (!ps.length) return '<p class="sub">比べられる候補が見つかりませんでした</p>';
  const cell = (v) => esc(v == null || v === '' ? '不明' : v);
  const head = ps.map((p) => `<th scope="col">${cell(p.name)}</th>`).join('');
  const body = ROWS.map(([k, label]) => `<tr><th scope="row">${label}</th>${ps.map((p) =>
    `<td>${cell(p[k])}${k === 'sub' && p.subLevel ? `<br><span class="sub">豊富さ: ${cell(p.subLevel)}</span>` : ''}</td>`).join('')}</tr>`).join('');
  return `<details open><summary>比較(${esc(stamp(c.at))} 時点)</summary>` +
    `<table class="cmp"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table>` +
    (c.data?.summary ? `<p>${esc(c.data.summary)}</p>` : '') + srcHtml(c.sources) +
    '<button class="link" data-act="cmpYes">比べ直す</button></details>';
}

function itemHtml(it) {
  const done = !!it.bought;
  const store = it.store ? `<span class="store">${esc(it.store)}</span>` : '';
  return `<li class="item" data-id="${esc(it.id)}">` +
    `<button class="check" data-act="toggle" role="checkbox" aria-checked="${done}" aria-label="${esc(it.name)}を${done ? '未購入に戻す' : '購入済みにする'}">${done ? '✓' : ''}</button>` +
    `<span class="name">${esc(it.name)}${store}</span>` +
    `<button class="del" data-act="del" aria-label="${esc(it.name)}を消す">×</button>` +
    `<div class="body">${priceHtml(it)}${compareHtml(it)}</div></li>`;
}

function render() {
  const all = items();
  // 未購入は追加した順、購入済みは買った順に新しいものから。購入済みは必ず未購入の下
  const open = all.filter((x) => !x.bought).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const done = all.filter((x) => x.bought).sort((a, b) => (b.boughtAt || 0) - (a.boughtAt || 0));
  openList.innerHTML = open.map(itemHtml).join('');
  doneList.innerHTML = done.map(itemHtml).join('');
  $('#empty').hidden = open.length > 0;
  $('#doneHead').hidden = done.length === 0;
  const stores = [...new Set(all.map((x) => x.store).filter(Boolean))];
  $('#stores').innerHTML = stores.map((s) => `<option value="${esc(s)}"></option>`).join('');
  renderSync();
}

function renderSync() {
  const s = getSync();
  const btn = $('#syncBtn');
  btn.classList.remove('warn');
  let t;
  if (!isSignedIn()) { t = 'Googleに接続'; btn.classList.add('warn'); }
  else if (s.busy) t = '同期中';
  else if (s.error === 'auth') { t = 'Googleに接続し直す'; btn.classList.add('warn'); }
  else if (s.error) { t = '同期できず(押して再試行)'; btn.classList.add('warn'); btn.title = s.error; }
  else if (!navigator.onLine) t = '電波なし';
  else t = s.at ? `同期 ${stamp(s.at)}` : '同期する';
  $('#syncText').textContent = t;
  $('#authLine').textContent = isSignedIn() ? 'Googleに接続しています' : 'Googleに接続していません。接続すると、PCとiPhoneで同じリストを使えます。';
  $('#signInBtn').hidden = isSignedIn();
  $('#signOutBtn').hidden = !isSignedIn();
}

// ---- 調査 ----
async function research(id) {
  const it = get(id);
  if (!it || it.deleted) return;
  put({ ...it, price: { state: 'loading', at: Date.now() } });
  try {
    const { data, sources } = await lookupPrice(it.name, it.store);
    const cur = get(id);
    if (!cur || cur.deleted) return;
    const compare = cur.compare && cur.compare.state !== 'ask' ? cur.compare
      : data.compare === true ? { state: 'ask', reason: String(data.reason || '') } : { state: 'none' };
    put({ ...cur, price: { state: 'done', at: Date.now(), data, sources }, compare });
  } catch (e) {
    const cur = get(id);
    if (cur && !cur.deleted) put({ ...cur, price: { state: 'error', at: Date.now(), error: e.message } });
  }
}

async function runCompare(id) {
  const it = get(id);
  if (!it) return;
  put({ ...it, compare: { state: 'loading', at: Date.now() } });
  try {
    const { data, sources } = await compareProducts(it.name, it.store);
    const cur = get(id);
    if (cur && !cur.deleted) put({ ...cur, compare: { state: 'done', at: Date.now(), data, sources } });
  } catch (e) {
    const cur = get(id);
    if (cur && !cur.deleted) put({ ...cur, compare: { state: 'error', at: Date.now(), error: e.message } });
  }
}

// ---- 操作 ----
$('#addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  stopMic();
  const store = $('#storeIn').value.trim();
  const names = $('#nameIn').value.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean);
  if (!names.length) { say('買う物を入れてください', true); $('#nameIn').focus(); return; }
  const now = Date.now();
  const ids = names.map((name, i) => {
    const id = newId() + i;
    put({ id, name, store, createdAt: now + i, bought: false });
    return id;
  });
  $('#nameIn').value = '';
  lsSet('shop.lastStore', store);
  say(getKey() ? `${names.length}件追加しました。価格を調べています` : `${names.length}件追加しました。価格調査には設定でGemini APIキーを入れてください`);
  if (getKey()) ids.forEach((id) => research(id));
});

function onListClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const id = b.closest('.item')?.dataset.id;
  const it = id && get(id);
  if (!it) return;
  const act = b.dataset.act;
  if (act === 'toggle') put({ ...it, bought: !it.bought, boughtAt: it.bought ? null : Date.now() });
  else if (act === 'del') remove(id);
  else if (act === 'retry') research(id);
  else if (act === 'cmpYes') runCompare(id);
  else if (act === 'cmpNo') put({ ...it, compare: { state: 'no' } });
}
openList.addEventListener('click', onListClick);
doneList.addEventListener('click', onListClick);

$('#clearDone').addEventListener('click', () => {
  items().filter((x) => x.bought).forEach((x) => remove(x.id));
});

$('#syncBtn').addEventListener('click', async () => {
  if (!isSignedIn() || getSync().error === 'auth') await connect();
  else sync();
});

async function connect() {
  try { await signIn(); await sync(); } catch (e) { say(e.message, true); }
}
$('#signInBtn').addEventListener('click', connect);
$('#signOutBtn').addEventListener('click', () => { signOut(); render(); });

$('#setBtn').addEventListener('click', () => {
  const p = $('#settings');
  p.hidden = !p.hidden;
  $('#setBtn').setAttribute('aria-expanded', String(!p.hidden));
});
$('#keySave').addEventListener('click', () => {
  setKey($('#keyIn').value);
  $('#keyIn').value = '';
  keyNote();
});
function keyNote() {
  const k = getKey();
  $('#keyNote').textContent = k ? `保存済み(末尾 ${k.slice(-4)})` : '未設定です。Google AI Studio で無料のキーを作れます。';
}

// ---- 声で入力(使えないブラウザでは、キーボードのマイクを使う) ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function stopMic() {
  if (rec) { try { rec.stop(); } catch { /* 止まっていれば何もしない */ } }
}
if (SR) {
  document.querySelectorAll('.mic').forEach((btn) => {
    btn.hidden = false;
    btn.addEventListener('click', () => {
      if (rec) { stopMic(); return; }
      const input = $('#' + btn.dataset.for);
      const base = input.value ? input.value.replace(/、?$/, '、') : '';
      rec = new SR();
      rec.lang = 'ja-JP';
      rec.interimResults = true;
      rec.onresult = (ev) => {
        const text = [...ev.results].map((r) => r[0].transcript).join('').replace(/ +/g, '');
        input.value = base + text;
      };
      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') say('マイクか音声認識が許可されていません。キーボードのマイクで入力できます', true);
        else if (ev.error !== 'no-speech' && ev.error !== 'aborted') say('声を聞き取れませんでした', true);
      };
      rec.onend = () => { btn.classList.remove('on'); btn.textContent = '声'; rec = null; };
      btn.classList.add('on');
      btn.textContent = '止';
      try { rec.start(); } catch { rec = null; btn.classList.remove('on'); btn.textContent = '声'; }
    });
  });
}

// ---- 起動 ----
$('#storeIn').value = lsGet('shop.lastStore') || '';
$('#ver').textContent = `版 ${APP_VERSION}`;
keyNote();
onChange(render);
onAuthChange(() => { render(); if (isSignedIn()) sync(); });
render();
sync();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sync(); render(); } });
window.addEventListener('online', () => sync());
window.addEventListener('offline', renderSync);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
