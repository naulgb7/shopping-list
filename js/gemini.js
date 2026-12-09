// 価格調査と比較(Gemini API + Google検索)。送るのは品物名と店名だけ
import { lsGet, lsSet } from './util.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export const getKey = () => lsGet('geminiKey') || '';
export const setKey = (v) => lsSet('geminiKey', (v || '').trim());

async function request(path, options = {}, timeoutMs = 60000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${path}`, {
      ...options,
      signal: ctrl.signal,
      headers: { 'x-goog-api-key': getKey(), 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);
      if (res.status === 429) throw new Error('Geminiの無料枠の回数を超えました。時間をおいて「調べ直す」を押してください');
      if (res.status === 400 && /API key/i.test(body)) throw new Error('Gemini APIキーが正しくありません。設定で入れ直してください');
      throw new Error(`Gemini ${res.status}: ${body}`);
    }
    return res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('調べるのに時間がかかりすぎました。「調べ直す」を押してください');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// 使えるモデルから Flash 系の安定版を選んで覚えておく(Google検索つきで使える)
async function model() {
  const cached = lsGet('geminiModel');
  if (cached) return cached;
  const r = await request('models?pageSize=1000', {}, 10000);
  const usable = (r.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /flash/.test(m.name));
  const stable = usable.filter((m) => !/lite|image|tts|live|audio|exp|thinking|preview|latest/.test(m.name));
  const pick = (stable.length ? stable : usable).map((m) => m.name).sort().reverse()[0];
  if (!pick) throw new Error('使えるGeminiのモデルが見つかりません');
  lsSet('geminiModel', pick);
  return pick;
}

async function ask(prompt) {
  if (!getKey()) throw new Error('Gemini APIキーが未設定のため、価格を調べられません(設定で入れられます)');
  const name = await model();
  let r;
  try {
    r = await request(`${name}:generateContent`, {
      method: 'POST',
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2 },
      }),
    });
  } catch (e) {
    if (/Gemini 404/.test(e.message)) lsSet('geminiModel', null); // モデルが廃止されたら次回選び直す
    throw e;
  }
  const cand = r.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('調べた結果を読み取れませんでした。「調べ直す」を押してください');
  let data;
  try { data = JSON.parse(text.slice(s, e + 1)); } catch { throw new Error('調べた結果を読み取れませんでした。「調べ直す」を押してください'); }
  const sources = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c.web).filter((w) => w && w.uri)
    .slice(0, 5).map((w) => ({ title: String(w.title || 'リンク').slice(0, 60), url: w.uri }));
  return { data, sources };
}

const RULES = '推測で数字を作らない。検索で確かめられなかった項目は「不明」と書く(数値欄はnull)。前置きや説明を付けず、JSONだけを返す。';

export async function lookupPrice(name, store) {
  const prompt =
    `日本で「${name}」を買おうとしています。` + (store ? `購入予定の店は「${store}」です。` : '') +
    'Google検索で現在の販売価格(税込)を調べ、次の形のJSONを返してください。\n' +
    '{"price":"代表的な店や通販での価格の要約。60字以内","min":最も安い価格の円(数値),"max":一般的な上限の円(数値),' +
    '"storePrice":"購入予定の店での価格(店の指定がない、または分からなければnull)",' +
    '"compare":機能や性能で選ぶ品(家電・道具・機器など)で、比較してから買う価値があればtrue。食品・日用消耗品・銘柄が決まっている品ならfalse,' +
    '"reason":"compareの判断理由。25字以内"}\n' + RULES;
  return ask(prompt);
}

export async function compareProducts(name, store) {
  const prompt =
    `日本で「${name}」を買おうとしています。` + (store ? `購入予定の店は「${store}」です。` : '') +
    'Google検索で、いま日本で買える代表的な候補を2つ選び、比べてください。次の形のJSONを返してください。\n' +
    '{"products":[{"name":"メーカーと商品名・型番","main":"メイン機能の性能(数値を含めて40字以内)","sub":"主なサブ機能(40字以内)",' +
    '"subLevel":"サブ機能の豊富さ。多い/普通/少ない のどれか","weight":"重量","size":"サイズ(幅×奥行×高さなど)",' +
    '"price":"税込の価格","stock":"在庫状況(店や通販で在庫あり/取り寄せ/品切れ など。分からなければ不明)"}],' +
    '"summary":"どちらがどんな人に向くか。60字以内"}\n' + RULES;
  return ask(prompt);
}

export function resetModel() {
  lsSet('geminiModel', null);
}
