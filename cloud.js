// PetaCar beta: login gate + Firestore-backed storage for the app in index.html.
// The app itself stays a plain script; it starts once window.__cloud is ready (window.__startApp()).
import { firebaseConfig } from './firebase-config.js';
window.__cloudLoaded = true;

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
// アプリ版（Capacitor）ではブラウザのポップアップが使えないので、OS標準のログイン画面を使う
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const IOS = NATIVE && window.Capacitor.getPlatform() === 'ios';
const FA = NATIVE ? window.Capacitor.registerPlugin('FirebaseAuthentication') : null;
async function nativeCred(A, kind) {
  if (kind === 'apple') { const r = await FA.signInWithApple({ skipNativeAuth: true }); return new A.OAuthProvider('apple.com').credential({ idToken: r.credential.idToken, rawNonce: r.credential.nonce }) }
  const r = await FA.signInWithGoogle({ skipNativeAuth: true }); return A.GoogleAuthProvider.credential(r.credential.idToken);
}
const gate = document.getElementById('gate');
const LOCAL_KEYS = ['colv2', 'sort2', 'rtPend', 'sfKeep', 'wxpos1']; // wxpos1＝天気に使う現在地（2026-11-18・別の端末にスマホの現在地の天気が出ていた）。sfKeep＝閉じている間に押した印の控え（2026-11-17・クラウドに保存できないまま読み込み直すと消えていた）                 // per-device view preferences
const PROFILE_SYNC = ['me2', 'log2', 'spot2', 'pins2', 'set2']; // keys that change what others see
const people = (window.__people = window.__people || []);
const peopleCbs = [];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOGO = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" rx="22" fill="#e8551c"/><text x="44" y="60" text-anchor="middle" font-size="22" textLength="64" lengthAdjust="spacingAndGlyphs" fill="#fff" transform="rotate(-8 50 50)" font-family="Dela Gothic One,Hiragino Sans,sans-serif">ペタカー</text><text x="77" y="60" font-size="22" fill="#121820" transform="rotate(-8 50 50)" font-family="Dela Gothic One,sans-serif">!</text><path d="M18 74h64" stroke="#121820" stroke-width="4" stroke-linecap="round" stroke-dasharray="2 8"/></svg>`;
// 圏外で開いたとき（2026-12-26）。true になったら、裏で続いているログイン・読み込みは画面に触らない
let offMode = false, SNAP = null, snapGone = false;
const offTries = () => { try { return +sessionStorage.getItem('offn') || 0 } catch (e) { return 0 } };
function showGate(html) { gate.hidden = false; gate.innerHTML = `<div class="gbox"><div class="glogo">${LOGO}</div>${html}</div>`; }
// ストア審査（投稿のあるアプリ）：ログインの前に利用規約への同意を明示する
const AGREE = '<p class="ghelp">ログインすると、<a href="https://seraphixjp.github.io/petacar-beta/terms.html" target="_blank" rel="noopener">利用規約</a>と<a href="https://seraphixjp.github.io/petacar-beta/privacy.html" target="_blank" rel="noopener">プライバシーポリシー</a>に同意したものとします。不快な写真や名前は禁止です。見つけた場合は削除します。</p>';
const step = t => showGate(`<p>${esc(t)}</p><div class="gspin"></div>`);
// ロゴを5回続けてタップすると、審査用のメール／パスワードのログイン欄が出る
function bindReviewLogin(A, auth, onUser) {
  const logo = gate.querySelector('.glogo'); if (!logo) return;
  let n = 0, t = null;
  logo.onclick = () => {
    n++; clearTimeout(t); t = setTimeout(() => n = 0, 1500);
    if (n < 5 || document.getElementById('rvf')) return;
    const f = document.createElement('form'); f.id = 'rvf'; f.className = 'rvf';
    f.innerHTML = '<p class="ghelp">審査用ログイン</p><input type="email" id="rvm" placeholder="メールアドレス" autocomplete="username" required><input type="password" id="rvp" placeholder="パスワード" autocomplete="current-password" required><button class="gbtn sub" type="submit">ログイン</button><p class="gerr" id="rve" hidden></p>';
    gate.querySelector('.gbox').appendChild(f);
    f.onsubmit = e => {
      e.preventDefault();
      A.signInWithEmailAndPassword(auth, document.getElementById('rvm').value.trim(), document.getElementById('rvp').value).then(r => { if (onUser && r && r.user) onUser(r.user) }).catch(er => {
        const el = document.getElementById('rve'); if (!el) return; el.hidden = false; el.textContent = 'ログインできませんでした（' + (er.code || er.message) + '）';
      });
    };
  };
}
function showError(where, e) { console.error(where, e); logErr('fail', where + ' / ' + ((e && (e.code || e.message)) || e), ''); showGate(`<h1>アプリを読み込めませんでした</h1><p>${esc(where)}</p><details class="ghelp"><summary>エラーの詳細</summary><p class="gerr">${esc((e && (e.code || e.message)) || e)}</p></details><p>お手数ですが、この画面のスクリーンショットをサポート（<a href="mailto:info@seraphix-jp.com" style="color:var(--accent)">info@seraphix-jp.com</a>）へお送りください。</p><button class="gbtn" onclick="location.reload()">開き直す</button>`) }
// 赤い帯は1本だけ・6秒で消す（押しても消える）。前は出るたびに重なり、開き直すまで残っていた（2026-12-20）
let errBarT = null;
function errBar(text) {
  let b = document.getElementById('errmsg');
  if (!b) { b = document.createElement('div'); b.id = 'errmsg'; b.className = 'errbar'; b.onclick = () => b.remove(); document.body.appendChild(b) }
  b.textContent = 'エラー: ' + text; clearTimeout(errBarT); errBarT = setTimeout(() => b.remove(), 6000);
}
addEventListener('error', e => { if (gate.hidden) errBar((e.message || '') + (e.lineno ? ' @' + e.lineno : '')) });
addEventListener('unhandledrejection', e => { if (gate.hidden && !/Indexed ?Database server lost/i.test(String((e.reason && e.reason.message) || e.reason))) errBar((e.reason && (e.reason.code || e.reason.message)) || e.reason) });
/* ---------- エラーの記録（2026-12-13）：起きたエラーを運営だけが読める errlog に送る ----------
   送るのは エラーの文・場所・起動の段階・版・端末の種類 だけ（位置・写真・入力した文字は送らない。メールアドレスと URL の ? 以降は消す）。
   ログイン前や電波がないときは端末に貯め（最大30件）、次にログインできたときに送る。1回の起動で送るのは最大20件、同じエラーは1回だけ。90日で自動で消える（exp）。 */
const APPVER = window.__appver || 'web-0102';
const ERRQ_KEY = 'errq1', ERR_MAX = 20;
let errSink = null, errSent = 0, errT = null, errBusy = false;
const errSeen = new Set();
const errClean = (x, n) => String(x ?? '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<mail>').replace(/(https?:\/\/[^\s?#]*)[?#][^\s)]*/g, '$1').replace(/data:[^\s,]*,[^\s]{8,}/g, 'data:…').slice(0, n);
const errQ = () => { try { const q = JSON.parse(localStorage.getItem(ERRQ_KEY) || '[]'); return Array.isArray(q) ? q : [] } catch (e) { return [] } };
const errPut = q => { try { q.length ? localStorage.setItem(ERRQ_KEY, JSON.stringify(q.slice(-30))) : localStorage.removeItem(ERRQ_KEY) } catch (e) { } };
function logErr(k, m, w) {
  try {
    m = errClean(m, 300); w = errClean(w, 120);
    if (!m || /ResizeObserver loop/i.test(m)) return;
    if (/^Script error\.?$/i.test(m)) w = 'muted' + (document.getElementById('smapc') ? ' map' : ''); // 中身が隠されたエラーも、起きたことは残す（2026-12-20）
    const key = k + '|' + m + '|' + w; if (errSeen.has(key) || errSeen.size >= 60) return; errSeen.add(key);
    const q = errQ(); q.push({ at: Date.now(), v: APPVER, pf: NATIVE ? window.Capacitor.getPlatform() : 'web', k, m, w, st: errClean((document.visibilityState === 'hidden' ? '[裏]' : '') + (window.__stage || ''), 60), ua: errClean(navigator.userAgent, 160) }); errPut(q);
    errFlushSoon();
  } catch (e) { }
}
const errFlushSoon = () => { if (errSink && !errT) errT = setTimeout(() => { errT = null; errFlush() }, 3000) };
const errId = b => Number(b.at).toString(36) + '_' + h32([b.k, b.m, b.w].join('|'), 2166136261);
async function errFlush() {
  if (!errSink || errBusy || errSent >= ERR_MAX) return;
  const q = errQ(); if (!q.length) return;
  const batch = q.slice(0, ERR_MAX - errSent); errBusy = true;
  // 1件ずつ結果を見て、届いた分はすぐ消す（前は1件でも失敗・中断すると全部残り、次の起動でまた送っていた）。
  // 文書のIDは中身から決めるので、届いたのに返事を受け取れなかった分を送り直しても増えない（2回目は変更扱いで permission-denied＝届いている）
  try {
    await Promise.all(batch.map(b => (async () => errSink(b, errId(b)))().catch(e => { if (!e || e.code !== 'permission-denied') throw e })
      .then(() => { errSent++; errPut(errQ().filter(x => errId(x) !== errId(b))) }).catch(e => console.warn('errlog', e))));
  } finally { errBusy = false }
}
addEventListener('error', e => logErr('error', e.message || (e.error && e.error.message) || 'error', String(e.filename || '').split('/').pop() + ':' + (e.lineno || '') + ':' + (e.colno || '')));
addEventListener('unhandledrejection', e => { const r = e.reason; logErr('promise', (r && (r.code ? r.code + ' ' : '') + (r.message || '')) || String(r), r && r.stack ? String(r.stack).split('\n').slice(0, 2).join(' ') : '') });
// cloud.js より前に起きたエラー（diag.js が控えたもの）も送る
(window.__errs || []).slice(0, 6).forEach(x => logErr('early', x, ''));
// .now() は書き込み待ちがあるときだけ走る（何も変えていない古い画面が、閉じるときに上書きしないように）
const debounce = (fn, ms) => { let t = null; const f = () => { clearTimeout(t); t = setTimeout(() => { t = null; fn() }, ms) }; f.now = () => { if (t === null) return; clearTimeout(t); t = null; fn() }; f.cancel = () => { clearTimeout(t); t = null }; return f };

/* ---------- 画像：プロフィールから分けて img/{uid_hash} に置き、端末（IndexedDB）に残す ----------
   同じ画像は同じ名前になるので、どの端末でも一度読めば二度と読まない（無料枠に収めるため） */
const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const REF_RE = /^im:[A-Za-z0-9_-]{1,128}_[0-9a-f]{16}$/;
const DEMO_RE = /^cars\/[A-Za-z0-9_-]{1,40}\.jpg$/;
// 交換モードのマス目（約5km）を文字にしたもの。前後2マス＝交換の判定と同じ範囲
const ckOf = c => Array.isArray(c) && c.length === 2 ? c[0].toFixed(2) + ',' + c[1].toFixed(2) : 'none';
const cellsNear = c => { const out = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) out.push(ckOf([Math.round(c[0] * 20 + i) / 20, Math.round(c[1] * 20 + j) / 20])); return out };
const imgMem = new Map();      // 'im:..' -> data URL
const imgMiss = new Set();     // この起動中に見つからなかった参照（何度も読みに行かない）
const imgWant = new Set();
let imgBe = null, imgT = null, imgsChanged = () => { };
// 端末の保存場所が開けない（プライベートモード等）ときは2秒であきらめて、毎回読む動きにする
let idbP = null;
const idbOpen = () => idbP || (idbP = new Promise((ok, ng) => { const r = indexedDB.open('petacar', 1); r.onupgradeneeded = () => r.result.createObjectStore('img'); r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); idbP = null }; db.onclose = () => { idbP = null }; ok(db) }; r.onerror = () => ng(r.error); r.onblocked = () => ng(new Error('idb blocked')); setTimeout(() => ng(new Error('idb timeout')), 2000) }));
async function idbLoadAll() {
  try {
    const db = await idbOpen();
    await new Promise((ok, ng) => { const c = db.transaction('img').objectStore('img').openCursor(); c.onsuccess = () => { const k = c.result; if (!k) return ok(); if (typeof k.value === 'string') imgMem.set(k.key, k.value); k.continue() }; c.onerror = () => ng(c.error); setTimeout(ok, 3000) });
  } catch (e) { console.warn('idb', e) }
}
// iPhoneでは裏に回っている間に接続が切れることがある。切れていたら1度だけ開き直す（前は開き直すまで控えが残らず、次の起動でまた読みに行っていた・2026-12-23）。最初から開けない端末ではやり直さない
const idbPut = (k, v, again) => idbOpen().then(db => new Promise((ok, ng) => { const t = db.transaction('img', 'readwrite'); t.objectStore('img').put(v, k); t.oncomplete = () => ok(); t.onerror = t.onabort = () => ng(t.error) }).catch(() => { if (again) return; idbP = null; return idbPut(k, v, true) })).catch(() => { });
const idbGet = k => idbOpen().then(db => new Promise((ok, ng) => { const r = db.transaction('img').objectStore('img').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error) }));
/* ---------- 圏外でも開けるように、最後にサーバーと合っていた自分の記録を端末に1つ残す（2026-12-26） ----------
   文字列ではなく物として入れるので、画像の読み込み（idbLoadAll）には混ざらない。ログアウト・退会で消す */
let snapT = null;
function snapKeep(o) { if (snapGone || offMode) return; SNAP = { ...(SNAP || {}), ...o, at: Date.now() }; clearTimeout(snapT); snapT = setTimeout(() => { if (!snapGone && SNAP && SNAP.uid) try { idbPut('snap1', JSON.parse(JSON.stringify(SNAP))) } catch (e) { console.warn('snap', e) } }, 500) }
function snapDrop() { snapGone = true; SNAP = null; clearTimeout(snapT); return idbPut('snap1', 0) }
function keepImg(ref, v) { imgMem.set(ref, v); idbPut(ref, v) }
// 画面が描くときに呼ぶ。手元になければ null を返して、まとめて読みに行く（届いたら描き直す）
function imgOf(r) {
  if (!r || typeof r !== 'string') return null;
  if (r.startsWith('data:')) return IMG_RE.test(r) ? r : null;
  if (DEMO_RE.test(r)) return r;
  if (!REF_RE.test(r)) return null;
  const v = imgMem.get(r); if (v) return v;
  if (!imgMiss.has(r)) { imgWant.add(r); if (!imgT) imgT = setTimeout(pullImgs, 40) }
  return null;
}
async function pullImgs() {
  imgT = null; const refs = [...imgWant].filter(r => !imgMem.has(r) && !imgMiss.has(r)); imgWant.clear();
  if (!refs.length || !imgBe) return;
  refs.forEach(r => imgMiss.add(r));   // 読み込み中・失敗は同じ起動の間は再要求しない
  let got = {};
  try { got = await imgBe.getImgs(refs.map(r => r.slice(3))) } catch (e) { console.warn('img', e); refs.forEach(r => imgMiss.delete(r)); return }
  let n = 0;
  for (const [id, d] of Object.entries(got)) { const v = d && typeof d.d === 'string' && IMG_RE.test(d.d) ? d.d : null; if (v) { keepImg('im:' + id, v); imgMiss.delete('im:' + id); n++ } }
  if (n) imgsChanged();
}
// 起動前に必要な画像（自分のスタンプなど）を待って読む
async function needImgs(refs) {
  const miss = [...new Set(refs)].filter(r => typeof r === 'string' && REF_RE.test(r) && !imgMem.has(r));
  if (!miss.length || !imgBe) return;
  const got = await imgBe.getImgs(miss.map(r => r.slice(3))).catch(e => { console.warn('img', e); return {} });
  for (const [id, d] of Object.entries(got)) if (d && typeof d.d === 'string' && IMG_RE.test(d.d)) keepImg('im:' + id, d.d);
}
// 画像の名前（中身から決まる16桁）。crypto.subtle が無い環境では簡易ハッシュ2本で代用
const h32 = (t, seed) => { let h = seed >>> 0; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return h.toString(16).padStart(8, '0') };
const sha16 = async t => window.crypto && crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('') : h32(t, 2166136261) + h32(t, 374761393);
// data URL を参照に変える（初めての画像だけ書き込む）。PNGは自動の仮スタンプなので保存しない
async function toRef(v, uid, mine) {
  if (!v || typeof v !== 'string') return null;
  if (REF_RE.test(v) || DEMO_RE.test(v)) return v;
  if (!IMG_RE.test(v) || v.startsWith('data:image/png')) return null;
  const ref = 'im:' + uid + '_' + await sha16(v);
  if (!mine.has(ref)) { await imgBe.putImg(ref.slice(3), v); mine.add(ref); await imgBe.addMine(ref.slice(3)) }
  if (!imgMem.has(ref)) keepImg(ref, v);
  return ref;
}

// Firestore が受け付けない値（undefined・NaN・Infinity）を書く前に取り除く。配列の中の undefined は null になる
const fsSafe = o => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' && !isFinite(v) ? null : v));
const mailRid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join(''); // 手紙のID末尾（通数の制限はなし）
const MAX_DOC = 1000000; // 1文書の上限（約1MB）の手前
const sizeCheck = (o, what) => { const n = JSON.stringify(o).length; if (n > MAX_DOC) { const e = new Error(what + ' too large: ' + n); e.code = 'invalid-argument'; throw e } return o };

/* ---------- データを消さないための守り ---------- */
const DEV = Math.random().toString(36).slice(2, 10); // この画面を開いた1回ごとの印
const LOADED_AT = Date.now();
let frozen = null;            // 'maint' | 'stale' | 'guard' のとき、クラウドへは書かない
const bar = (id, text, color) => {
  let b = document.getElementById(id);
  if (!text) { if (b) b.remove(); return }
  if (!b) { b = document.createElement('div'); b.id = id; b.className = 'errbar'; document.body.appendChild(b) }
  b.textContent = text; if (color) b.style.background = color;
};

// サポーターの期限（ms）。課金サーバーだけが users/{uid}.sup に書く。プロフィールの保存では、サーバーにある値をそのまま書き戻す（rules で変更禁止）
let SUPV = 0;
const supVal = v => typeof v === 'number' && isFinite(v) && v > 0 ? v : 0;
// プロフィールを書くときは、どの経路（通常の保存・バックアップからの復元）でも sup をサーバーの値にそろえる
const withSup = d => { const o = { ...d }; delete o.sup; if (SUPV) o.sup = SUPV; return o };
/* ---------- まだクラウドに届いていない記録の控え（2026-12-23） ----------
   圏外で付けた印・交換は、電波が戻る前にアプリが終了すると消えていた（SDK の送信待ちはメモリの中だけ）。
   足した分だけを端末に控え、クラウドに届いたと分かったら消す。次に開いたとき、控えにあってクラウドに無いものを足し直す。
   控えるのは直近14日の分だけ（古い記録は番号の付け替えがあり、二重になるおそれがあるため） */
const KEEP = { log2: x => x.pid + '|' + x.d, spot2: x => x.id + '|' + x.d, shop2: x => x.id + '|' + x.d, pho1: x => x.id, mail1: x => x.id, nzl1: x => x.n + '|' + x.d };
const PEND = uid => 'pend1:' + uid;
const objs = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
function makeStore(backend, profDoc, privDoc, mine) {
  SUPV = supVal((profDoc || {}).sup);
  const priv = { ...(privDoc || {}) };
  const p0 = privDoc || {}, okKeys = {};
  for (const k in KEEP) okKeys[k] = new Set(objs(p0[k]).map(KEEP[k]));
  const writePend = () => { try {
    const t = Date.now() - 14 * 864e5, lim = new Date(t).toLocaleDateString('sv'), o = {};
    for (const k in KEEP) { const a = objs(priv[k]).filter(x => !okKeys[k].has(KEEP[k](x)) && ((+x.at || +x.t || 0) > t || String(x.d || '') >= lim)); if (a.length) o[k] = a }
    Object.keys(o).length ? localStorage.setItem(PEND(backend.uid), JSON.stringify(o)) : localStorage.removeItem(PEND(backend.uid));
  } catch (e) { console.warn('pend', e) } };
  let prof = profDoc || null;
  const ME_SKIP = ['sns', 'vers', 'stats', 'showStats', 'showRewards', 'pubEvents', 'upd', 'dev', 'wv'];
  const pickMe = p => { const o = {}; for (const k in p) if (!ME_SKIP.includes(k)) o[k] = p[k]; return o };
  // 交換とスポットの記録はアプリの操作では減らない。減った内容を書こうとしたら不具合なので書かない
  const cnt = p => ({ log2: Array.isArray(p.log2) ? p.log2.length : 0, spot2: Array.isArray(p.spot2) ? p.spot2.length : 0 });
  const base = { ...cnt(priv), real: !!(prof && !prof.def) };
  let back = 0; // 前回届かなかった分を足し直す（件数の守り base は、足す前のサーバーの件数）
  try { const q = JSON.parse(localStorage.getItem(PEND(backend.uid)) || 'null') || {}; for (const k in KEEP) { const a = objs(q[k]).filter(x => !okKeys[k].has(KEEP[k](x))); if (a.length) { priv[k] = [...(Array.isArray(priv[k]) ? priv[k] : []), ...a]; back += a.length } } } catch (e) { console.warn('pend', e) }
  writePend();
  // 止めるのはおかしかった方だけ（プロフィールの異常で交換の記録まで止めない）
  const blocked = { priv: false, prof: false };
  const guardTrip = (kind, what) => {
    if (!blocked[kind]) console.error('save blocked:', kind, what);
    blocked[kind] = true;
    bar('savebar', kind === 'priv' ? '記録の保護のため保存を停止しました。この画面のスクリーンショットを添えて、サポート（info@seraphix-jp.com）へご連絡ください。' : 'プロフィールの保護のため保存を停止しました。この画面のスクリーンショットを添えて、サポート（info@seraphix-jp.com）へご連絡ください。');
  };
  const authRetried = {};
  const retry = (f, e, what) => {
    if (e && e.code === 'permission-denied' && !authRetried[what] && backend.refreshAuth) {
      authRetried[what] = true; setTimeout(() => { authRetried[what] = false }, 60000);
      backend.refreshAuth().then(() => f(), () => f()); return }
    if (e && (e.code === 'invalid-argument' || e.code === 'permission-denied')) { bar('savebar', '保存できませんでした（' + (what || '') + '・' + e.code + '：' + String(e.message || '').replace(/^.*?:\s*/, '').slice(0, 90) + '）。お手数ですが、この画面のスクリーンショットをサポート（info@seraphix-jp.com）へお送りください'); return }
    // 記録は端末に控えてあるので、電波がないだけのときは騒がず待つ。つながっているはずなのに1分以上だめなら知らせる（2026-12-23）
    const net = what === '記録' && e && (e.code === 'unavailable' || e.code === 'deadline-exceeded');
    if (!net || (++netFail >= 6 && navigator.onLine !== false)) bar('savebar', '保存できませんでした。通信環境を確認してください。接続が戻ると自動で再試行します。'); setTimeout(f, 5000) };
  // 2026-12-23 書く直前にサーバーの版を確かめる。別の端末・画面が先に書いていたら、書かずに読み込み直す（裏で止まっていた古い画面が、新しい記録を上書きして消していた）
  const mineOrLoaded = cur => !cur || cur._dev === DEV || (cur._dev === p0._dev && cur._at === p0._at);
  let netFail = 0, lastAt = 0, privP = null, onStale = () => { };
  const savePriv = () => {
    if (backend.offline) return Promise.resolve(false); // 圏外で開いた画面からは書かない。足した印は控え（pend1）に残り、つながって読み直したときに足される
    if (frozen || blocked.priv) return Promise.resolve(false);
    const n = cnt(priv);
    if (n.log2 < base.log2 || n.spot2 < base.spot2) { guardTrip('priv', `log ${base.log2}->${n.log2}, spot ${base.spot2}->${n.spot2}`); return Promise.resolve(false) }
    const sent = {}; for (const k in KEEP) sent[k] = objs(priv[k]).map(KEEP[k]);
    lastAt = Math.max(Date.now(), lastAt + 1); // 時計が戻っても、後から書いた方が新しいと分かるように
    const body = { ...priv, _dev: DEV, _at: lastAt };
    return privP = backend.setPriv(body, mineOrLoaded).then(() => {
      snapKeep({ priv: body });
      for (const k in KEEP) sent[k].forEach(x => okKeys[k].add(x)); writePend(); netFail = 0;
      base.log2 = Math.max(base.log2, n.log2); base.spot2 = Math.max(base.spot2, n.spot2); if (!blocked.prof) bar('savebar', ''); return true;
    }, e => { if (e && e.code === 'stale') onStale(); else { console.warn('priv', e); retry(flushPriv, e, '記録') } return false });
  };
  const flushPriv = debounce(savePriv, 800);
  // プロフィールの画像は参照（im:）にしてから書く。書き込みは1つずつ順番に
  let profQ = Promise.resolve();
  const R = v => toRef(v, backend.uid, mine);
  const flushProf = debounce(() => {
    if (backend.offline || frozen || blocked.prof) return;
    const a = window.__app; if (!a) return;
    if (base.real && a.me.def) return guardTrip('prof', 'profile reset to default');
    const me = { ...a.me }; delete me.sample; delete me.official; delete me.sup;
    const s = a.settings;
    const run = async () => {
      if (privP) await Promise.race([privP, new Promise(r => setTimeout(r, 8000))]); // 記録の保存で「古い画面」と分かったら、プロフィールも書かない（2026-12-23）
      if (frozen || blocked.prof) return;
      // 以前の「版」の一覧は、昔の交換の記録を描くためだけに残す（新しい記録はスタンプの控え im を持つ）
      const vers = await Promise.all(((prof && prof.vers) || []).map(async x => x && typeof x === 'object' ? { ring: x.ring, img: await R(x.img) } : x));
      const garage = await Promise.all((Array.isArray(me.garage) ? me.garage : []).map(async c => c && typeof c === 'object' ? { ...c, img: await R(c.img) } : c));
      const bg = me.bg && me.bg.kind === 'photo' ? { ...me.bg, src: await R(me.bg.src) } : me.bg;
      const img = await R(me.img);
      if (frozen || blocked.prof) return;
      prof = { ...me, img, bg: bg && bg.kind === 'photo' && !bg.src ? { kind: 'preset', id: 'night' } : bg, garage, sns: s.showSns ? (s.sns || []).filter(Boolean).slice(0, 2) : [], vers, stats: s.pubStats || s.pubRewards ? { ...a.myStats(), pins: s.pubRewards ? a.myPins() : [] } : { pins: [] }, showStats: !!s.pubStats, showRewards: !!s.pubRewards, pubEvents: !!s.pubEvents, dev: DEV, wv: Math.random().toString(36).slice(2, 10) };
      if (!me.def) base.real = true;
      await backend.setProfile(prof); snapKeep({ prof: SUPV ? { ...prof, sup: SUPV } : prof, mine: [...mine].map(r => r.slice(3)) });
      if (!blocked.priv) bar('savebar', '');
    };
    profQ = profQ.then(run).catch(e => { console.warn('profile', e); retry(flushProf, e, 'プロフィール') });
  }, 1000);
  const flushAll = () => { flushPriv.now(); flushProf.now() };
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll() });
  if (back) flushPriv();
  return {
    flushAll, cancelAll: () => { flushPriv.cancel(); flushProf.cancel() }, setStale: f => { onStale = f },
    canSave: () => !frozen && !blocked.priv && !backend.offline,                                   // 止まっている画面では、手紙を受け取らない
    saveNow: () => { flushPriv.cancel(); return savePriv() },                  // クラウドに届いたら true
    kept: (k, x) => !!okKeys[k] && okKeys[k].has(KEEP[k](x)),                  // クラウドに届いたと確かめた記録か
    get(k, d) {
      if (LOCAL_KEYS.includes(k) || /^tr(Run|Lv)_/.test(k)) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d } }
      if (k === 'me2') return prof ? pickMe(prof) : d;
      return k in priv ? priv[k] : d;
    },
    set(k, v) {
      if (LOCAL_KEYS.includes(k) || /^tr(Run|Lv)_/.test(k)) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } return }
      if (k !== 'me2') { priv[k] = v; if (KEEP[k]) writePend(); flushPriv() }
      if (PROFILE_SYNC.includes(k)) flushProf();
    },
  };
}

// 他の人のプロフィールは誰でも書けるので、形を確かめてから使う（壊れた1件で全員のアプリが止まらないように）
const okImg = v => typeof v === 'string' && (IMG_RE.test(v) || REF_RE.test(v)) ? v : null;
const okCol = v => typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : '#e8551c';
const str = (v, n, d = '') => typeof v === 'string' && v ? v.slice(0, n) : d;
const num = (v, lo, hi, d) => typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const BAD_KEY = k => k === '__proto__' || k === 'constructor' || k === 'prototype';
function cleanBg(b) {
  if (!b || typeof b !== 'object') return undefined;
  if (b.kind === 'photo') { const src = okImg(b.src); return src ? { kind: 'photo', src, y: num(b.y, 0, 100, 50), dim: num(b.dim, 0, 1, .35) } : undefined }
  return { kind: 'preset', id: typeof b.id === 'string' && /^[a-z]{1,12}$/.test(b.id) ? b.id : 'night' };
}
function cleanStats(st) {
  const o = { pins: [] }; if (!st || typeof st !== 'object') return o;
  for (const [k, v] of Object.entries(st)) {
    if (k === 'pins') o.pins = Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.length < 24).slice(0, 12) : [];
    else if (/^[A-Za-z0-9_]{1,16}$/.test(k) && typeof v === 'number' && isFinite(v)) o[k] = v;
  }
  return o;
}
// 協力店（ストアスタンプ）：運営がコンソールで shops/{id} を作る。期間外・止めた店・おかしな値は出さない
function cleanShop(id, d) {
  if (!d || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || d.active === false) return null;
  const num = (v, a, b) => typeof v === 'number' && isFinite(v) && v >= a && v <= b ? v : null;
  const la = num(d.la, 20, 46), lo = num(d.lo, 122, 154); if (la == null || lo == null) return null;
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  // イベント（kind:'event'）は開催の45日前から一覧に出して告知し、終わったあとも集めた人のコレクションに残す。もらえるのは開催日だけ（アプリ側の evOpen）
  const ev = d.kind === 'event', soon = new Date(Date.now() + (9 * 3600 + 45 * 86400) * 1000).toISOString().slice(0, 10);
  if (typeof d.from === 'string' && d.from > (ev ? soon : day)) return null;
  if (typeof d.until === 'string' && d.until < day && !ev) return null;
  const col = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null;
  const img = typeof d.img === 'string' && d.img.length <= 400000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.img) ? d.img : undefined;
  return { id, name: str(d.name, 24, '協力店'), short: str(d.short, 28).replace(/[^ -~]/g, '').toUpperCase(), pref: str(d.pref, 4), ad: str(d.ad, 60), la, lo,
    r: num(d.r, 30, 300) || 100, c1: col(d.c1) || '#6b2a17', c2: col(d.c2) || '#f4d7a1', hours: str(d.hours, 40), note: str(d.note, 80), mark: str(d.mark, 1), img,
    kind: ev ? 'event' : 'shop', from: /^\d{4}-\d{2}-\d{2}$/.test(d.from) ? d.from : '', until: /^\d{4}-\d{2}-\d{2}$/.test(d.until) ? d.until : '' };
}
function toPerson(id, d) {
  const sns = Array.isArray(d.sns) ? d.sns.filter(u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 200).slice(0, 2) : [];
  const ring = okCol(d.ring), img = okImg(d.img);
  const maker = str(d.maker, 30, 'その他');
  const vers = (Array.isArray(d.vers) && d.vers.length ? d.vers : [{ img, ring }]).slice(0, 30)
    .map(v => v && typeof v === 'object' ? { ring: okCol(v.ring), img: okImg(v.img) || img } : { ring, img });
  return { id, official: !!OFF[id], sns, msg: str(d.msg, 30), name: str(d.name, 24, '名無し'), maker: BAD_KEY(maker) ? 'その他' : maker, car: str(d.car, 40, '—'), pref: str(d.pref, 4), ring,
    img, bg: cleanBg(d.bg), ver: num(d.ver, 1, 99, 1) | 0, vers,
    frame: typeof d.frame === 'string' && /^(t[1-4]:(run|trip|faith|expl|charm|luck)|sp:1)$/.test(d.frame) ? d.frame : '', // クラスの縁・サポーターの縁（sp:1）
    stats: cleanStats(d.stats), showStats: d.showStats !== false, showRewards: d.showRewards !== false, sup: supVal(d.sup) };
}
// 公式アカウント：運営がコンソールで official/{uid} を作ったときだけ付く。本人のプロフィールの値は信用しない
let OFF = {};
const DAY = 86400000, PEOPLE_TTL = 2 * DAY;   // 交換した人のプロフィールは2日に1回だけ読み直す
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
let pcache = {}, pkey = '', pmeId = '', pfetch = null;  // id -> { d, at }（d が null は退会済み）
const inflight = new Set();
const pSave = () => { try { localStorage.setItem(pkey, JSON.stringify(Object.fromEntries(Object.entries(pcache).filter(([, x]) => !x.big)))) } catch (e) { } };
const pMap = () => { const m = {}; for (const [id, x] of Object.entries(pcache)) if (x && x.d) m[id] = x.d; return m };
// ids の人を読めるようにする。fresh は交換の直前など、今のスタンプが必要なとき
async function need(ids, fresh) {
  const now = Date.now();
  const list = [...new Set(ids)].filter(id => typeof id === 'string' && UID_RE.test(id) && id !== pmeId && !inflight.has(id) && (fresh || !pcache[id] || now - pcache[id].at > PEOPLE_TTL));
  if (!list.length || !pfetch) return;
  list.forEach(id => inflight.add(id));
  try {
    const got = await pfetch(list);
    for (const id of list) {
      const d = got[id] || null;
      // 古い形（画像入り）の大きなプロフィールは端末に残さない（この起動の間だけ持つ）
      pcache[id] = { d, at: Date.now(), ...(JSON.stringify(d).length >= 60000 ? { big: 1 } : {}) };
    }
    pSave(); setPeople(pMap(), pmeId);
  } catch (e) { console.warn('people', e) }
  finally { list.forEach(id => inflight.delete(id)) }
}
function setPeople(map, me) {
  people.length = 0;
  for (const [id, d] of Object.entries(map)) if (id !== me && d && typeof d === 'object') { // スタンプ未作成（def）の人も入れる。外すと交換した相手が「退会したユーザー」になる（2026-11-08）
     try { people.push(toPerson(id, d)) } catch (e) { console.warn('skip profile', id, e) } }
  peopleCbs.forEach(f => { try { f() } catch (e) { console.warn(e) } });
}
imgsChanged = () => peopleCbs.forEach(f => { try { f() } catch (e) { console.warn(e) } });

/* ---------- 起動の読み込みのやり直し（2026-12-20） ----------
   getDoc は、つながらないと1回で 'unavailable' を返す。前はそこで起動が止まっていた。
   画面が裏にある間（位置情報でOSに起こされたときなど）は数えずに待ち、表にある間は3回までつなぎ直す */
const whenVisible = () => document.visibilityState !== 'hidden' ? Promise.resolve() : new Promise(ok => { const f = () => { if (document.visibilityState !== 'hidden') { document.removeEventListener('visibilitychange', f); ok() } }; document.addEventListener('visibilitychange', f) });
async function retryNet(fn, reconnect, waits = [1000, 2000, 4000]) {
  let denied = false;
  for (let n = 0; ;) {
    try { return await fn() }
    catch (e) {
      if (e && e.code === 'permission-denied' && !denied) { denied = true; try { await reconnect(true) } catch (x) { console.warn('reconnect', x) } continue } // 2026-12-23 ログイン直後に通らないことがあるので、1度だけ認証を取り直す
      if (!e || e.code !== 'unavailable') throw e;
      if (document.visibilityState === 'hidden') await whenVisible();
      else { if (n >= waits.length) throw e; stepF('電波を待っています…'); await new Promise(r => setTimeout(r, waits[n++])) }
      try { await reconnect() } catch (x) { console.warn('reconnect', x) }
    }
  }
}

const stepF = t => { if (!offMode) step(t) };

/* ---------- 圏外で開く（2026-12-26 鈴木さん「電波のない所でスポットが取れない」） ----------
   前は、サーバーから記録を読めないとアプリが開かず、印を押せなかった。端末の控えがあれば、それで開く。
   この画面からはサーバーに何も書かない（古い控えで新しい記録を上書きしないため）。押した印は pend1 に残り、つながったら読み直して足す */
function offBackend(s) {
  const no = () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })), un = () => () => { }, all = (o, f) => Object.fromEntries(o.split(' ').map(k => [k, f]));
  return {
    offline: true, uid: s.uid, demo: !!s.demo, profDoc: s.prof || null, privDoc: s.priv || null, mine: Array.isArray(s.mine) ? s.mine : [],
    ...all('setProfile setPriv getProfiles getImgs putImg addMine bakGet bakPut report refreshAuth idToken link signOut deleteAccount', no), ...all('subMyProf subMine official shops', un),
    config: cb => { setTimeout(() => cb({}), 0); return () => { } }, providers: () => [],
    live: { set: no, clear: () => Promise.resolve(), watch: un }, ex: { ...all('create update setSide', no), ...all('sub subSides', un) }, party: { ...all('create join leave update setSide', no), ...all('sub subSides', un) },
    here: { add: no, sub: un }, pass: all('mark get unmark', no), nice: { send: no, mine: () => Promise.resolve({}) }, phoFix: all('get done', no),
    relay: { xfer: all('put exists get del', no), mail: { ...all('setBox send body del', no), sub: un }, cb: all('idx put addIdx get delAll', no) },
  };
}
const netErr = e => !!e && (['unavailable', 'deadline-exceeded', 'auth/network-request-failed'].includes(e.code) || /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(String(e.message || '')));
async function openBackend() {
  SNAP = await Promise.race([idbGet('snap1').catch(() => null), new Promise(r => setTimeout(() => r(null), 2500))]);
  if (!SNAP || typeof SNAP !== 'object' || !SNAP.uid || !SNAP.priv || params.has('restore')) { SNAP = null; return firebaseBackend() }
  return new Promise((ok, ng) => {
    let fin = false, n = 0, t = null; const wait = offTries() ? 30 : 12; // つながったと見て読み直した直後は、長めに待つ
    const end = f => { if (fin) return; fin = true; clearInterval(t); f() };
    const off = () => { if (!snapGone && SNAP) end(() => { offMode = true; ok(offBackend(SNAP)) }) };
    t = setInterval(() => { if (document.visibilityState === 'hidden') return; n++; if (n >= wait || (n >= 2 && navigator.onLine === false)) off() }, 1000);
    firebaseBackend().then(b => end(() => ok(b)), e => { if (netErr(e)) off(); end(() => ng(e)) });
  });
}
// 圏外で開いた画面：帯で知らせ、つながったら読み直す。シート・地図・入力の途中では待つ
function offWatch() {
  const busy = () => document.getElementById('sh') || document.getElementById('smapc') || document.querySelector('.onb') || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
  const say = (x, on) => { bar('offbar', x, '#46566e'); const b = document.getElementById('offbar'); if (b) { b.style.fontFamily = 'inherit'; b.onclick = on || null } };
  say('圏外のため、この端末の控えで開いています。押した印は端末に残り、つながると保存されます');
  let back = false, last = 0, going = false; const go = () => { if (going) return; going = true; try { sessionStorage.setItem('offn', offTries() + 1) } catch (e) { } location.reload() };
  const look = async () => {
    if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
    if (!back && Date.now() - last >= Math.min(300, 15 * 2 ** offTries()) * 1000) { last = Date.now(); try { await fetch('https://firestore.googleapis.com/', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }); back = true; say('電波が戻りました。ここを押すと、記録を読み直して保存します', go) } catch (e) { } }
    if (back && !busy()) go();
  };
  setInterval(look, 3000);
}

/* ---------- Firebase backend ---------- */
async function firebaseBackend() {
  window.__stage = '起動に必要なデータを読み込んでいます';
  const [{ initializeApp }, A, F] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig), auth = NATIVE ? A.initializeAuth(app, { persistence: A.indexedDBLocalPersistence }) : A.getAuth(app), db = F.getFirestore(app);
  const provider = new A.GoogleAuthProvider();
  const appleProvider = new A.OAuthProvider('apple.com'); appleProvider.addScope('email'); appleProvider.addScope('name'); appleProvider.setCustomParameters({ locale: 'ja_JP' });
  window.__stage = 'ログイン状態を確認中';
  const user = await new Promise(res => {
    let done = false, shown = false;
    const finish = u => { if (done) return; done = true; res(u) };
    const showNativeLogin = () => {
        if (shown || offMode) return; shown = true;
        showGate(`<h1>ペタカー!</h1><p>実際に会った人とだけ、車のスタンプを交換できます。</p>
          ${IOS ? '<button class="gbtn apple" id="napple">Appleでサインイン</button>' : ''}<button class="gbtn${IOS ? ' sub' : ''}" id="ngoogle">Googleでログイン</button><p class="gerr" id="gerr" hidden></p>${AGREE}`);
        const go = kind => { window.__stage = 'Googleログイン中'; nativeCred(A, kind).then(c => { if (done) return null; /* 2026-12-23 先に保存済みのログインが戻って読み込みが始まっていたら、後からの切り替えはしない（読み込みの途中で別のアカウントになり permission-denied で止まっていた） */ window.__stage = 'アカウントを確認しています'; return A.signInWithCredential(auth, c) }).then(r => { if (r && r.user) finish(r.user) }).catch(e => {
          const el = document.getElementById('gerr'); if (!el) return; el.hidden = false; // 2026-12-20 二度押しの片方が、ログインが済んだ後に失敗で返ることがある
          const why = String((e && (e.code || e.message)) || e);
          // Appleの画面がエラー1000で閉じる＝iPhoneがApple IDにサインインしていない・2ファクタ認証が無い・制限付きのApple IDなど、端末側の事情
          el.textContent = /cancel|error 1001/i.test(why) ? 'ログインがキャンセルされました。'
            : kind === 'apple' && /AuthorizationError|error 1000|unknown/i.test(why) ? 'Appleでサインインできませんでした。iPhoneの「設定」の一番上でApple IDにサインインしているか、2ファクタ認証がオンになっているかをご確認ください。Googleでログインしても同じように使えます。（' + why + '）'
            : 'ログインできませんでした（' + why + '）';
        }) };
        document.getElementById('ngoogle').onclick = () => go('google');
        if (IOS) document.getElementById('napple').onclick = () => go('apple');
        bindReviewLogin(A, auth, finish);
    };
    // アプリ版：ログイン状態の確認が返ってこない端末があるので、6秒待っても来なければログイン画面を出す
    if (NATIVE) setTimeout(() => { if (!done && !shown && !(SNAP && !offTries())) { window.__stage = 'ログイン状態の確認が返らない→ログイン画面'; showNativeLogin() } }, 6000);
    const un = A.onAuthStateChanged(auth, u => {
      if (u) { un(); finish(u); return }
      if (offMode) return;
      snapDrop(); // ログアウトしている端末では、前の人の控えで開かない
      if (NATIVE) { showNativeLogin(); return }
      // LINEなどアプリ内のブラウザではGoogleログインが戻ってこない。LINEは外部ブラウザで開き直せる
      const ua = navigator.userAgent, inApp = /\bLine\/|FBAN|FBAV|Instagram|; wv\)/i.test(ua);
      if (/\bLine\//i.test(ua) && !/openExternalBrowser=1/.test(location.search)) {
        location.replace(location.pathname + (location.search ? location.search + '&' : '?') + 'openExternalBrowser=1'); return }
      showGate(`<h1>ペタカー!</h1><p>AppleアカウントかGoogleアカウントでログインしてください。記録はアカウントごとに保存されるので、次からも同じアカウントでログインしてください。</p>
        ${inApp ? '<p class="gerr">アプリの中のブラウザではログインできません。下のボタンでURLをコピーして、ChromeやSafariに貼り付けて開いてください。</p>' : ''}
        <button class="gbtn apple" id="alogin">Appleでサインイン</button><button class="gbtn sub" id="glogin">Googleでログイン</button><p class="gerr" id="gerr" hidden></p>${AGREE}
        <p class="ghelp">ログインのあと白い画面で止まるときは、メールやLINEのリンクから開いている可能性があります。URLをコピーして、Chrome（iPhoneはSafari）で直接開いてください。</p>
        <button class="gbtn sub" id="gcopy">URLをコピー</button>`);
      document.getElementById('gcopy').onclick = e => {
        const url = location.origin + location.pathname;
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => e.target.textContent = 'コピーしました', () => prompt('このURLをコピーしてください', url));
      };
      bindReviewLogin(A, auth);
      const webLogin = pv => A.signInWithPopup(auth, pv).catch(e => {
        const el = document.getElementById('gerr'); if (!el) return; el.hidden = false; // 2026-12-20 二度押しの片方が、ログインが済んだ後に失敗で返ることがある
        el.textContent = e.code === 'auth/popup-blocked' ? 'ログイン画面が開けませんでした。ブラウザのポップアップを許可してください。' : e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request' ? 'ログインがキャンセルされました。' : e.code === 'auth/account-exists-with-different-credential' ? 'このメールアドレスは別の方法（Google）で登録済みです。前回と同じボタンでログインしてください。' : 'ログインできませんでした（' + e.code + '）';
      });
      document.getElementById('glogin').onclick = () => webLogin(provider);
      document.getElementById('alogin').onclick = () => webLogin(appleProvider);
    });
  });
  window.__stage = 'アカウントを確認中';
  stepF('アカウントを確認しています…');
  const email = (user.email || '').toLowerCase();

  let demo = false;
  const reconnect = async fresh => { if (fresh && auth.currentUser) await auth.currentUser.getIdToken(true); await F.disableNetwork(db); await F.enableNetwork(db) };
  // 2026-12-30 読んで確かめてから書く処理。ログイン証の更新に失敗すると（電波が弱い時の auth/network-request-failed）、
  // Firestore 10.12.2 の中で止まって返事が来ず、書く直前だと開き直すまで全部の保存が止まる。先にログイン証を確かめ、返事がなければ失敗にして、いつもの再試行に回す
  const runTx = async (fn, wait) => {
    if (auth.currentUser) await auth.currentUser.getIdToken().catch(e => { throw e && e.code === 'auth/network-request-failed' ? Object.assign(new Error('token'), { code: 'unavailable' }) : e });
    let t = 0; const p = F.runTransaction(db, fn); if (!wait) return p;
    return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error('tx timeout'), { code: 'deadline-exceeded' })), wait) })]).finally(() => clearTimeout(t));
  };
  // 招待制のスイッチ：config/app の open が true なら、Google・Appleでログインした人は招待リストなしで使える
  // （メール／パスワードは審査用だけなので、招待リストに入っている人に限る）
  const social = (user.providerData || []).some(p => p.providerId === 'google.com' || p.providerId === 'apple.com');
  // 2つの確認は同時に問い合わせる（順番に待つと起動が遅くなる）
  const allowed = await retryNet(async () => {
  let allowErr = null, openErr = null;
  const [open, listed] = await Promise.all([
    social ? F.getDoc(F.doc(db, 'config', 'app')).then(s => s.exists() && s.data().open === true).catch(e => { openErr = e; return false }) : false,
    email ? F.getDoc(F.doc(db, 'allow', email)).then(s => { demo = !!(s.exists() && s.data().demo); return s.exists() }).catch(e => { allowErr = e; return false }) : false]);
  if (allowErr && allowErr.code !== 'permission-denied' && !open) throw allowErr;
  if (openErr && openErr.code === 'unavailable' && !listed) throw openErr; // 設定が読めないだけの人を「登録されていません」にしない
  return listed || open;
  }, reconnect);
  if (offMode) return null;
  if (!allowed) {
    snapDrop();
    showGate(`<h1>このアカウントではご利用いただけません</h1><p><b>${esc(email)}</b> は、ペタカー!のアカウントとして登録されていません。ご不明な点は、このアドレスを添えてサポート（<a href="mailto:info@seraphix-jp.com" style="color:var(--accent)">info@seraphix-jp.com</a>）へお送りください。</p><button class="gbtn sub" id="gout">別のアカウントでログイン</button>`);
    document.getElementById('gout').onclick = () => A.signOut(auth).then(() => location.reload());
    return null;
  }
  const uid = user.uid, D = (...p) => F.doc(db, ...p), Col = (...p) => F.collection(db, ...p);
  stepF('データを読み込んでいます…');
  const [profSnap, privSnap, mineSnap] = await retryNet(() => Promise.all([F.getDoc(D('users', uid)), F.getDoc(D('users', uid, 'priv', 'state')), F.getDoc(D('users', uid, 'priv', 'imgs'))]), reconnect);
  const snapMap = qs => { const m = {}; qs.forEach(d => m[d.id] = d.data()); return m };
  const byIds = async (col, ids) => { const m = {}; for (let i = 0; i < ids.length; i += 30) { const qs = await F.getDocs(F.query(Col(col), F.where(F.documentId(), 'in', ids.slice(i, i + 30)))); qs.forEach(d => m[d.id] = d.data()) } return m };
  // 近くの人：約5kmのマス目の前後2マス（交換の判定と同じ範囲）だけを見る。位置なしの人も見る
  const liveQs = c => c ? [F.query(Col('live'), F.where('ck', 'in', cellsNear(c))), F.query(Col('live'), F.where('ck', '==', 'none'))] : [F.query(Col('live'), F.where('until', '>', Date.now() - 60000))];
  const hereId = spot => encodeURIComponent(spot).slice(0, 700);
  const passId = (spot, d) => encodeURIComponent(spot).slice(0, 600) + '_' + d;
  return {
    uid, demo, profDoc: profSnap.exists() ? profSnap.data() : null, privDoc: privSnap.exists() ? privSnap.data() : null,
    mine: mineSnap.exists() && Array.isArray(mineSnap.data().ids) ? mineSnap.data().ids : [],
    setProfile: d => Promise.resolve().then(() => F.setDoc(D('users', uid), sizeCheck(fsSafe(withSup(d)), 'profile'))),
    // fits：サーバーの今の版が、この画面の知っている版かを確かめる関数（復元のときは渡さない＝そのまま書く）
    setPriv: (d, fits) => Promise.resolve().then(() => {
      const ref = D('users', uid, 'priv', 'state'), body = sizeCheck(fsSafe(d), 'state');
      if (!fits) return F.setDoc(ref, body);
      return runTx(async t => {
        const s = await t.get(ref), cur = s.exists() ? s.data() : null;
        if (!fits(cur)) throw Object.assign(new Error('newer on server'), { code: 'stale' });
        if (cur && cur._dev === d._dev && cur._at > d._at) return; // この画面が後から書いた分が先に届いている
        t.set(ref, body);
      }, 45000);
    }),
    getProfiles: ids => byIds('users', ids),
    subMyProf: cb => F.onSnapshot(D('users', uid), s => cb(s.exists() ? s.data() : null), e => console.warn('myprof', e)),
    getImgs: ids => byIds('img', ids),
    putImg: (id, d) => F.setDoc(D('img', id), { d, by: uid }),
    addMine: id => F.setDoc(D('users', uid, 'priv', 'imgs'), { ids: F.arrayUnion(id) }, { merge: true }),
    live: {
      set: d => F.setDoc(D('live', uid), d),
      clear: () => F.deleteDoc(D('live', uid)).catch(() => { }),
      // 交換モードの間だけ、自分のマス目の近くだけを見る
      watch: (cell, cb) => { const parts = liveQs(cell).map(() => ({})); const uns = liveQs(cell).map((q, i) => F.onSnapshot(q, qs => { parts[i] = snapMap(qs); cb(Object.assign({}, ...parts)) }, e => console.warn('live', e))); return () => uns.forEach(u => u()) },
    },
    ex: {
      create: async peer => { const r = F.doc(Col('ex')); await F.setDoc(r, { a: uid, b: peer, state: 'asked', at: Date.now() }); return r.id },
      update: (id, d) => F.updateDoc(D('ex', id), d),
      sub: cb => {
        let A1 = {}, B1 = {}; const fire = () => { const m = {}; for (const [k, v] of Object.entries({ ...A1, ...B1 })) m[k] = { ...v, id: k }; cb(m) };
        // 申し込みは2分で切れるので、直近30分の分だけを見る（過去の分を毎回読まない）
        const since = Date.now() - 1800000;
        const u1 = F.onSnapshot(F.query(Col('ex'), F.where('a', '==', uid), F.where('at', '>', since)), qs => { A1 = snapMap(qs); fire() }, e => console.warn('exA', e));
        const u2 = F.onSnapshot(F.query(Col('ex'), F.where('b', '==', uid), F.where('at', '>', since)), qs => { B1 = snapMap(qs); fire() }, e => console.warn('exB', e));
        return () => { u1(); u2() };
      },
      subSides: (id, cb) => F.onSnapshot(Col('ex', id, 'side'), qs => cb(snapMap(qs)), e => console.warn('side', e)),
      setSide: (id, d) => F.setDoc(D('ex', id, 'side', uid), d),
    },
    // みんなで交換の部屋
    party: {
      create: async () => { const r = F.doc(Col('party')); await F.setDoc(r, { host: uid, members: [uid], state: 'open', r: 0, at: Date.now() }); return r.id },
      join: id => F.updateDoc(D('party', id), { members: F.arrayUnion(uid) }),
      leave: id => F.updateDoc(D('party', id), { members: F.arrayRemove(uid) }),
      update: (id, d) => F.updateDoc(D('party', id), d),
      sub: (id, cb) => F.onSnapshot(D('party', id), s => cb(s.exists() ? s.data() : null), e => { console.warn('party', e); cb(null) }),
      subSides: (id, cb) => F.onSnapshot(Col('party', id, 'side'), qs => cb(snapMap(qs)), e => console.warn('pside', e)),
      setSide: (id, d) => F.setDoc(D('party', id, 'side', uid), d),
    },
    // スポットの「いま◯人」：誰が記録したかは書かない（spot と期限だけ）
    // スポットごとに1枚：期限の数字だけを並べる（誰かは書かない）。今にぎわっているスポットだけを読む
    here: {
      add: spot => runTx(async tx => {
        const r = D('here', hereId(spot)), s = await tx.get(r), now = Date.now();
        const until = Math.ceil((now + 7200000) / 600000) * 600000 + Math.floor(Math.random() * 1000);
        const t = [...(s.exists() && Array.isArray(s.data().t) ? s.data().t : []).filter(x => typeof x === 'number' && x > now), until].slice(-150);
        tx.set(r, { t, last: Math.max(...t) });
      }),
      sub: cb => F.onSnapshot(F.query(Col('here'), F.where('last', '>', Date.now()), F.limit(200)), qs => cb(qs.docs.flatMap(d => { const x = d.data(); let spot = ''; try { spot = decodeURIComponent(d.id) } catch (e) { } return Array.isArray(x.t) ? x.t.map(until => ({ spot, until })) : [] })), e => console.warn('here', e)),
    },
    // スポットのすれ違い：スポット×日ごとに1枚、{uid: 記録した時刻} だけ。記録したときと開いたときに1回読むだけ（見張らない）
    pass: {
      mark: (spot, d, t) => F.setDoc(D('pass', passId(spot, d)), { v: { [uid]: t }, exp: F.Timestamp.fromMillis(Date.parse(d + 'T00:00:00+09:00') + 2 * 86400000) }, { merge: true }),
      get: (spot, d) => F.getDoc(D('pass', passId(spot, d))).then(x => x.exists() && x.data().v && typeof x.data().v === 'object' ? x.data().v : {}),
      unmark: keys => Promise.all(keys.map(k => F.setDoc(D('pass', k), { v: { [uid]: F.deleteField() } }, { merge: true }).catch(() => { }))),
    },
    nice: {
      send: to => F.setDoc(D('nice', to), { v: { [uid]: Date.now() } }, { merge: true }),
      mine: () => F.getDoc(D('nice', uid)).then(x => x.exists() && x.data().v && typeof x.data().v === 'object' ? x.data().v : {}).catch(() => ({})),
    },
    official: cb => F.onSnapshot(Col('official'), qs => { const m = {}; qs.forEach(d => m[d.id] = true); cb(m) }, e => console.warn('official', e)),
    shops: cb => F.onSnapshot(Col('shops'), qs => { const a = []; qs.forEach(d => { const x = cleanShop(d.id, d.data()); if (x) a.push(x) }); cb(a) }, e => { console.warn('shops', e); cb([]) }),
    // メンテナンスのスイッチ（運営がコンソールで config/app を書き換える）。読めないときはスイッチなし扱い
    config: cb => F.onSnapshot(D('config', 'app'), s => cb(s.exists() ? s.data() : {}), e => { console.warn('config', e); cb({}) }),
    subMine: cb => F.onSnapshot(D('users', uid, 'priv', 'state'), s => cb(s.exists() ? s.data() : null), e => console.warn('mine', e)),
    // バックアップ：曜日ごとの7枠（b0〜b6）と、復元の直前の状態（bpre）。自分しか読めない場所に置く
    bakGet: (slot, withProf) => Promise.all([F.getDoc(D('users', uid, 'priv', 'b' + slot)), withProf ? F.getDoc(D('users', uid, 'priv', 'bp' + slot)) : null]).then(([a, b]) => a.exists() ? { ...a.data(), prof: b && b.exists() ? b.data().data : null } : null),
    // 運営が届けるフォトスタンプの写真（端末から消えた分）。コンソールで priv/phofix に {ph:{写真ID:dataURL}} を置く→アプリが書き込んで消す
    phoFix: { get: () => F.getDoc(D('users', uid, 'priv', 'phofix')).then(s => s.exists() ? s.data() : null), done: () => F.deleteDoc(D('users', uid, 'priv', 'phofix')) },
    bakPut: (slot, day, privD, profD) => Promise.all([F.setDoc(D('users', uid, 'priv', 'b' + slot), { day, at: Date.now(), data: privD }), profD ? F.setDoc(D('users', uid, 'priv', 'bp' + slot), { day, at: Date.now(), data: profD }) : null]),
    // 引き継ぎ・手紙・クラウドバックアップ（写真は受け渡しの間だけ、または本人が選んだときだけサーバーに置く）
    relay: (() => {
      const ts = ms => F.Timestamp.fromMillis(ms), denied = e => e && e.code === 'permission-denied';
      const mb = id => D('mail', id, 'mailbody', 'b');
      return {
        xfer: {
          put: async (sid, parts, prog) => { const exp = ts(Date.now() + 86400000); await F.setDoc(D('xfer', sid), { by: uid, n: parts.length, at: Date.now(), exp }); for (let i = 0; i < parts.length; i++) { prog && prog(i, parts.length); await F.setDoc(D('xfer', sid, 'xferp', String(i)), { by: uid, d: parts[i], exp }) } },
          exists: sid => F.getDoc(D('xfer', sid)).then(x => x.exists(), e => !denied(e)),
          get: async (sid, prog) => { const m = await F.getDoc(D('xfer', sid)); if (!m.exists()) throw new Error('no xfer'); const n = m.data().n; let o = ''; for (let i = 0; i < n; i++) { prog && prog(i + 1, n); o += (await F.getDoc(D('xfer', sid, 'xferp', String(i)))).data().d } return o },
          del: async sid => { const m = await F.getDoc(D('xfer', sid)).catch(() => null), n = m && m.exists() ? m.data().n : 0; for (let i = 0; i < n; i++) await F.deleteDoc(D('xfer', sid, 'xferp', String(i))).catch(() => { }); await F.deleteDoc(D('xfer', sid)) },
        },
        mail: {
          setBox: v => F.setDoc(D('users', uid, 'priv', 'mb'), v),
          send: (to, m, body) => { const id = uid + '_' + to + '_' + mailRid(), exp = ts(Date.now() + 7 * 86400000), b = F.writeBatch(db); b.set(D('mail', id), { from: uid, to, day: m.day, at: Date.now(), deliverAt: m.deliverAt, exp }); b.set(mb(id), { ...body, exp }); return b.commit() },
          sub: cb => F.onSnapshot(F.query(Col('mail'), F.where('to', '==', uid), F.limit(30)), qs => { if (qs.size) cb(qs.docs.map(d => ({ ...d.data(), id: d.id }))) }, e => console.warn('mail', e)),
          body: id => F.getDoc(mb(id)).then(x => x.exists() ? x.data() : null),
          del: id => { const b = F.writeBatch(db); b.delete(mb(id)); b.delete(D('mail', id)); return b.commit() },
        },
        cb: {
          idx: () => F.getDoc(D('users', uid, 'cb', '_idx')).then(x => x.exists() && Array.isArray(x.data().ids) ? x.data().ids : []),
          put: (id, d) => F.setDoc(D('users', uid, 'cb', id), d),
          addIdx: ids => F.setDoc(D('users', uid, 'cb', '_idx'), { ids: F.arrayUnion(...ids) }, { merge: true }),
          get: id => F.getDoc(D('users', uid, 'cb', id)).then(x => x.exists() ? x.data() : null),
          delAll: async () => { const qs = await F.getDocs(Col('users', uid, 'cb')); for (const d of qs.docs) await F.deleteDoc(d.ref) },
        },
      };
    })(),
    report: d => F.addDoc(Col('reports'), { ...d, by: uid, at: Date.now() }),
    errlog: (d, id) => F.setDoc(D('errlog', uid + '_' + id), { ...d, by: uid, exp: F.Timestamp.fromMillis(Date.now() + 90 * 86400000) }),
    refreshAuth: () => (auth.currentUser ? auth.currentUser.getIdToken(true) : Promise.reject(new Error('no user'))),
    idToken: () => (auth.currentUser ? auth.currentUser.getIdToken() : Promise.reject(new Error('no user'))),
    providers: () => (auth.currentUser ? auth.currentUser.providerData.map(p => p.providerId) : []),
    // いまのアカウントに Apple／Google をつなぐ（どちらで入っても同じアカウントになる）
    link: async kind => { const u = auth.currentUser; if (NATIVE) await A.linkWithCredential(u, await nativeCred(A, kind)); else await A.linkWithPopup(u, kind === 'apple' ? appleProvider : provider); await u.reload().catch(() => { }) },
    signOut: () => (NATIVE ? FA.signOut().catch(() => { }) : Promise.resolve()).then(() => A.signOut(auth)).then(() => location.reload()),
    deleteAccount: async () => {
      // 2026-12-23 前は全部消した後に本人確認を求めていて、そこでやめると、データだけ消えてアカウントが残った。先に確かめてから消す
      const me = auth.currentUser, prov = me.providerData.map(p => p.providerId), last = Date.parse((me.metadata || {}).lastSignInTime) || 0;
      if (Date.now() - last > 240000) {
        const apple = prov.includes('apple.com');
        if (!apple && !prov.includes('google.com')) throw Object.assign(new Error('requires recent login'), { code: 'auth/requires-recent-login' });
        if (NATIVE) await A.reauthenticateWithCredential(me, await nativeCred(A, apple ? 'apple' : 'google')); else await A.reauthenticateWithPopup(me, apple ? appleProvider : provider);
      }
      const baks = ['pre', 0, 1, 2, 3, 4, 5, 6].flatMap(k => ['b' + k, 'bp' + k]).concat(['phofix']).map(k => F.deleteDoc(D('users', uid, 'priv', k)));
      // 手紙（自分宛て・未配達の自分発）・受信設定・クラウドの写真
      const mq = await Promise.all(['to', 'from'].map(k => F.getDocs(F.query(Col('mail'), F.where(k, '==', uid))).catch(() => null)));
      for (const qs of mq.filter(Boolean)) for (const d of qs.docs) { const b = F.writeBatch(db); b.delete(D('mail', d.id, 'mailbody', 'b')); b.delete(d.ref); await b.commit().catch(() => { }) }
      const cbq = await F.getDocs(Col('users', uid, 'cb')).catch(() => null);
      if (cbq) for (const d of cbq.docs) await F.deleteDoc(d.ref).catch(() => { });
      await F.deleteDoc(D('users', uid, 'priv', 'mb')).catch(() => { });
      const ms = await F.getDoc(D('users', uid, 'priv', 'imgs')).catch(() => null);
      const imgs = (ms && ms.exists() && Array.isArray(ms.data().ids) ? ms.data().ids : []).map(id => F.deleteDoc(D('img', id)).catch(() => { }));
      // 交換の申し込みの記録（自分が入っているもの）も消す。自分の side も先に消す
      const exs = await Promise.all(['a', 'b'].map(k => F.getDocs(F.query(Col('ex'), F.where(k, '==', uid))).catch(() => null)));
      const exDel = exs.filter(Boolean).flatMap(qs => qs.docs.map(d => F.deleteDoc(D('ex', d.id, 'side', uid)).catch(() => { }).then(() => F.deleteDoc(D('ex', d.id)).catch(() => { }))));
      let pk = []; try { pk = JSON.parse(localStorage.getItem('passk:' + uid) || '[]') } catch (e) { }
      await Promise.all([F.deleteDoc(D('live', uid)).catch(() => { }), F.deleteDoc(D('nice', uid)).catch(() => { }), ...pk.map(k => F.setDoc(D('pass', k), { v: { [uid]: F.deleteField() } }, { merge: true }).catch(() => { })), ...baks, ...imgs, ...exDel]);
      await Promise.all([F.deleteDoc(D('users', uid, 'priv', 'imgs')), F.deleteDoc(D('users', uid, 'priv', 'state')), F.deleteDoc(D('users', uid))]);
      try { await A.deleteUser(auth.currentUser) }
      catch (e) { if (e.code === 'auth/requires-recent-login') { if (NATIVE) { const apple = auth.currentUser.providerData.some(p => p.providerId === 'apple.com'); await A.reauthenticateWithCredential(auth.currentUser, await nativeCred(A, apple ? 'apple' : 'google')) } else await A.reauthenticateWithPopup(auth.currentUser, auth.currentUser.providerData.some(p => p.providerId === 'apple.com') ? appleProvider : provider); await A.deleteUser(auth.currentUser) } else throw e }
    },
  };
}

/* ---------- local mock backend (two-frame testing on localhost only) ---------- */
function mockBackend(uid) {
  const M = window.parent.__mock;   // { docs: Map, subs: Set }
  const notify = () => setTimeout(() => M.subs.forEach(f => { try { f() } catch (e) { M.subs.delete(f) } }), 20);  // 閉じた画面の購読は捨てる
  const put = (p, d) => { M.docs.set(p, JSON.parse(JSON.stringify(d))); notify(); return Promise.resolve() };
  const coll = (prefix, filter = () => true) => { const m = {}; for (const [k, v] of M.docs) { const rest = k.slice(prefix.length + 1); if (k.startsWith(prefix + '/') && !rest.includes('/') && filter(v)) m[rest] = JSON.parse(JSON.stringify(v)) } return m };
  const sub = (fn) => { const f = () => fn(); M.subs.add(f); setTimeout(f, 10); return () => M.subs.delete(f) };
  let n = 0;
  return {
    uid, demo: !!params.get('demo'), profDoc: M.docs.get('users/' + uid) || null, privDoc: M.docs.get('users/' + uid + '/priv/state') || null,
    mine: ((M.docs.get('users/' + uid + '/priv/imgs') || {}).ids || []).slice(),
    setProfile: d => put('users/' + uid, withSup(d)), setPriv: (d, fits) => { const cur = M.docs.get('users/' + uid + '/priv/state') || null; return fits && !fits(cur) ? Promise.reject(Object.assign(new Error('newer on server'), { code: 'stale' })) : cur && cur._dev === d._dev && cur._at > d._at ? Promise.resolve() : put('users/' + uid + '/priv/state', d) },
    getProfiles: ids => { M.reads = (M.reads || 0) + ids.length; const m = {}; ids.forEach(id => { const d = M.docs.get('users/' + id); if (d) m[id] = JSON.parse(JSON.stringify(d)) }); return Promise.resolve(m) },
    subMyProf: cb => sub(() => cb(JSON.parse(JSON.stringify(M.docs.get('users/' + uid) || null)))),
    getImgs: ids => { M.imgReads = (M.imgReads || 0) + ids.length; const m = {}; ids.forEach(id => { const d = M.docs.get('img/' + id); if (d) m[id] = { ...d } }); return Promise.resolve(m) },
    putImg: (id, d) => { M.imgWrites = (M.imgWrites || 0) + 1; return put('img/' + id, { d, by: uid }) },
    addMine: id => { const k = 'users/' + uid + '/priv/imgs', o = M.docs.get(k) || { ids: [] }; if (!o.ids.includes(id)) o.ids.push(id); return put(k, o) },
    live: {
      set: d => put('live/' + uid, d), clear: () => { M.docs.delete('live/' + uid); notify(); return Promise.resolve() },
      watch: (cell, cb) => sub(() => { const ok = cell ? [...cellsNear(cell), 'none'] : null; cb(coll('live', v => !ok || ok.includes(v.ck))) }),
    },
    ex: {
      create: async peer => { const id = 'x' + Date.now() + (n++); await put('ex/' + id, { a: uid, b: peer, state: 'asked', at: Date.now() }); return id },
      update: (id, d) => put('ex/' + id, { ...M.docs.get('ex/' + id), ...d }),
      sub: cb => sub(() => { const m = coll('ex', v => v.a === uid || v.b === uid); for (const k in m) m[k].id = k; cb(m) }),
      subSides: (id, cb) => sub(() => cb(coll('ex/' + id + '/side'))),
      setSide: (id, d) => put('ex/' + id + '/side/' + uid, d),
    },
    party: {
      create: async () => { const id = 'pt' + Date.now() + (n++); await put('party/' + id, { host: uid, members: [uid], state: 'open', r: 0, at: Date.now() }); return id },
      join: id => { const o = M.docs.get('party/' + id); if (!o || o.state !== 'open' || o.members.length >= 12) return Promise.reject(new Error('closed')); return put('party/' + id, { ...o, members: [...new Set([...o.members, uid])] }) },
      leave: id => { const o = M.docs.get('party/' + id); return o ? put('party/' + id, { ...o, members: o.members.filter(x => x !== uid) }) : Promise.resolve() },
      update: (id, d) => put('party/' + id, { ...M.docs.get('party/' + id), ...d }),
      sub: (id, cb) => sub(() => cb(JSON.parse(JSON.stringify(M.docs.get('party/' + id) || null)))),
      subSides: (id, cb) => sub(() => cb(coll('party/' + id + '/side'))),
      setSide: (id, d) => put('party/' + id + '/side/' + uid, d),
    },
    here: {
      add: spot => { const k = 'here/' + encodeURIComponent(spot), o = M.docs.get(k) || { t: [] }, now = Date.now(); const t = [...o.t.filter(x => x > now), now + 7200000 + Math.floor(Math.random() * 1000)]; return put(k, { t, last: Math.max(...t) }) },
      sub: cb => sub(() => { const out = []; for (const [k, v] of M.docs) if (k.startsWith('here/') && v.last > Date.now()) v.t.forEach(until => out.push({ spot: decodeURIComponent(k.slice(5)), until })); cb(out) }),
    },
    pass: {
      mark: (spot, d, t) => { const k = 'pass/' + encodeURIComponent(spot) + '_' + d, o = M.docs.get(k) || { v: {} }; return put(k, { v: { ...o.v, [uid]: t } }) },
      get: (spot, d) => { M.reads = (M.reads || 0) + 1; return Promise.resolve({ ...((M.docs.get('pass/' + encodeURIComponent(spot) + '_' + d) || {}).v || {}) }) },
      unmark: keys => { keys.forEach(k => { const o = M.docs.get('pass/' + k); if (o) { const v = { ...o.v }; delete v[uid]; put('pass/' + k, { v }) } }); return Promise.resolve() },
    },
    nice: {
      send: to => { const k = 'nice/' + to, o = M.docs.get(k) || { v: {} }; return put(k, { v: { ...o.v, [uid]: Date.now() } }) },
      mine: () => Promise.resolve({ ...((M.docs.get('nice/' + uid) || {}).v || {}) }),
    },
    official: cb => sub(() => { const m = {}; Object.keys(coll('official')).forEach(k => m[k] = true); cb(m) }),
    shops: cb => sub(() => cb(Object.entries(coll('shops')).map(([k, v]) => cleanShop(k, v)).filter(Boolean))),
    config: cb => sub(() => cb(JSON.parse(JSON.stringify(M.docs.get('config/app') || {})))),
    subMine: cb => sub(() => cb(JSON.parse(JSON.stringify(M.docs.get('users/' + uid + '/priv/state') || null)))),
    bakGet: slot => { const a = M.docs.get('users/' + uid + '/priv/b' + slot), b = M.docs.get('users/' + uid + '/priv/bp' + slot); return Promise.resolve(a ? JSON.parse(JSON.stringify({ ...a, prof: b ? b.data : null })) : null) },
    phoFix: { get: () => Promise.resolve(JSON.parse(JSON.stringify(M.docs.get('users/' + uid + '/priv/phofix') || null))), done: () => { M.docs.delete('users/' + uid + '/priv/phofix'); return Promise.resolve() } },
    bakPut: (slot, day, privD, profD) => { put('users/' + uid + '/priv/b' + slot, { day, at: Date.now(), data: privD }); if (profD) put('users/' + uid + '/priv/bp' + slot, { day, at: Date.now(), data: profD }); return Promise.resolve() },
    relay: (() => {
      const rm = k => { M.docs.delete(k); notify() };
      const deny = () => Object.assign(new Error('denied'), { code: 'permission-denied' });
      return {
        xfer: {
          put: async (sid, parts, prog) => { await put('xfer/' + sid, { by: uid, n: parts.length }); for (let i = 0; i < parts.length; i++) { prog && prog(i, parts.length); await put('xfer/' + sid + '/xferp/' + i, { by: uid, d: parts[i] }) } },
          exists: async sid => { const x = M.docs.get('xfer/' + sid); return !!x && x.by === uid },
          get: async (sid, prog) => { const m = M.docs.get('xfer/' + sid); if (!m || m.by !== uid) throw deny(); let o = ''; for (let i = 0; i < m.n; i++) { prog && prog(i + 1, m.n); o += M.docs.get('xfer/' + sid + '/xferp/' + i).d } return o },
          del: async sid => { const m = M.docs.get('xfer/' + sid); if (m) for (let i = 0; i < m.n; i++) rm('xfer/' + sid + '/xferp/' + i); rm('xfer/' + sid) },
        },
        mail: {
          setBox: v => put('users/' + uid + '/priv/mb', v),
          send: async (to, m, body) => { const id = uid + '_' + to + '_' + mailRid(), box = M.docs.get('users/' + to + '/priv/mb'); if (M.docs.has('mail/' + id) || (box && (box.off || (box.block || []).includes(uid)))) throw deny(); await put('mail/' + id, { from: uid, to, day: m.day, at: Date.now(), deliverAt: m.deliverAt }); await put('mail/' + id + '/mailbody/b', body) },
          sub: cb => sub(() => { const a = Object.entries(coll('mail', v => v.to === uid)).map(([id, v]) => ({ ...v, id })); if (a.length) cb(a) }),
          body: async id => { const x = M.docs.get('mail/' + id); if (!x || x.to !== uid) throw deny(); return M.docs.get('mail/' + id + '/mailbody/b') || null },
          del: async id => { rm('mail/' + id + '/mailbody/b'); rm('mail/' + id) },
        },
        cb: {
          idx: async () => (M.docs.get('users/' + uid + '/cb/_idx') || { ids: [] }).ids.slice(),
          put: (id, d) => { const u = M.docs.get('users/' + uid) || {}; if (!(u.sup > Date.now())) return Promise.reject(deny()); return put('users/' + uid + '/cb/' + id, d) },
          addIdx: ids => { const k = 'users/' + uid + '/cb/_idx', o = M.docs.get(k) || { ids: [] }; return put(k, { ids: [...new Set([...o.ids, ...ids])] }) },
          get: async id => M.docs.get('users/' + uid + '/cb/' + id) || null,
          delAll: async () => { for (const k of [...M.docs.keys()]) if (k.startsWith('users/' + uid + '/cb/')) rm(k) },
        },
      };
    })(),
    report: d => put('reports/r' + Date.now(), { ...d, by: uid }),
    errlog: (d, id) => { (window.__errlogMock = window.__errlogMock || []).push({ ...d, by: uid, id: uid + '_' + id }); return Promise.resolve() },
    providers: () => ['google.com'],
    link: () => Promise.resolve(),
    signOut: () => Promise.resolve(location.reload()),
    deleteAccount: async () => { const mine = (M.docs.get('users/' + uid + '/priv/imgs') || {}).ids || []; for (const k of [...M.docs.keys()]) if (k === 'users/' + uid || k.startsWith('users/' + uid + '/') || k === 'live/' + uid || mine.includes(k.slice(4)) && k.startsWith('img/')) M.docs.delete(k); notify() },
  };
}

/* ---------- boot ---------- */
const params = new URLSearchParams(location.search);
const mockId = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && params.get('mock');
let be = null;
try { be = mockId ? mockBackend(mockId) : await openBackend() }
catch (e) { showError('ログインまたは読み込みの途中で止まりました。', e) }
if (be && be.errlog) { errSink = be.errlog; errFlush() }
const ymdL = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const counts = d => ({ log: d && Array.isArray(d.log2) ? d.log2.length : 0, spot: d && Array.isArray(d.spot2) ? d.spot2.length : 0 });

// 1日1回、読み込んだ直後（まだ何も変えていない状態）を曜日の枠に残す
async function dailyBackup() {
  if (be.offline) return;
  if (!be.privDoc) return;
  const day = ymdL(), slot = new Date().getDay();
  const cur = await be.bakGet(slot, false);
  if (cur && cur.day === day) return;
  await be.bakPut(slot, day, be.privDoc, be.profDoc);
}

// ?restore を付けて開くと、バックアップから戻す画面になる
async function showRestore() {
  SUPV = supVal((be.profDoc || {}).sup); // 2026-12-23 入れていなかったので、サポーターの人は permission-denied で戻せなかった
  step('バックアップを探しています…');
  const slots = ['pre', 0, 1, 2, 3, 4, 5, 6];
  const got = (await Promise.all(slots.map(s => be.bakGet(s, false).then(b => b && { ...b, slot: s }).catch(() => null)))).filter(Boolean).sort((a, b) => b.at - a.at);
  const now = counts(be.privDoc), name = b => b.slot === 'pre' ? '戻す前の状態' : b.day + ' の状態';
  const back = () => location.replace(location.pathname + (mockId ? '?mock=' + mockId : ''));
  showGate(`<h1>バックアップから戻す</h1><p>いまのデータ：交換${now.log}件・スポット${now.spot}件</p>
    <p>アプリを開いた日ごとに、最大7日分を自動で保存しています。戻す直前の状態も残るので、やり直せます。</p>
    ${got.length ? got.map(b => { const n = counts(b.data); return `<button class="gbtn sub" data-slot="${b.slot}">${esc(name(b))}<br><small>交換${n.log}件・スポット${n.spot}件</small></button>` }).join('') : '<p class="gerr">まだバックアップがありません。</p>'}
    <button class="gbtn" id="rback">戻さずにアプリを開く</button>`);
  document.getElementById('rback').onclick = back;
  gate.querySelectorAll('[data-slot]').forEach(btn => btn.onclick = async () => {
    const b = got.find(x => String(x.slot) === btn.dataset.slot);
    if (!confirm(`${name(b)}に戻しますか？`)) return;
    step('戻しています…');
    try {
      const full = await be.bakGet(b.slot, true);
      if (b.slot !== 'pre') await be.bakPut('pre', ymdL(), be.privDoc || {}, be.profDoc);
      await be.setPriv({ ...full.data, _dev: DEV, _at: Date.now() });
      if (full.prof) await be.setProfile({ ...full.prof, dev: DEV, upd: Date.now() });
      showGate(`<h1>戻しました</h1><p>${esc(name(b))}に戻りました。</p><button class="gbtn" id="rdone">アプリを開く</button>`);
      document.getElementById('rdone').onclick = back;
    } catch (e) { showError('戻せませんでした。', e) }
  });
}

if (be && params.has('restore')) showRestore().catch(e => showError('バックアップを読み込めませんでした。', e));
else if (be) {
  imgBe = be;
  // 同じスマホで別のアカウントに入り直したとき、閉じている間の印とルートの控えを混ぜない。前の人の分は取っておき、戻ったら使う（2026-12-23）
  try {
    const lu = localStorage.getItem('lastuid1');
    if (lu && lu !== be.uid) for (const k of ['sfKeep', 'rtPend']) {
      const v = localStorage.getItem(k), w = localStorage.getItem(k + ':' + be.uid);
      if (v) localStorage.setItem(k + ':' + lu, v);
      if (w) localStorage.setItem(k, w); else localStorage.removeItem(k);
      localStorage.removeItem(k + ':' + be.uid);
    }
    localStorage.setItem('lastuid1', be.uid);
  } catch (e) { console.warn('uid', e) }
  const mine = new Set((be.mine || []).map(id => 'im:' + id));
  const store = makeStore(be, be.profDoc, be.privDoc, mine);
  // 交換モード中だけ近くの人を見る（それ以外の時間は読み取りゼロ）
  let liveCb = () => { }, liveUn = null, liveCell = undefined;
  const live = {
    set: async d => { d = { ...d, ck: ckOf(d.cell) }; await be.live.set(d); const c = d.cell || null; if (!liveUn || JSON.stringify(c) !== JSON.stringify(liveCell)) { if (liveUn) liveUn(); liveCell = c; liveUn = be.live.watch(c, m => { need(Object.keys(m)); liveCb(m) }) } },
    clear: () => { if (liveUn) { liveUn(); liveUn = null } liveCell = undefined; liveCb({}); return be.live.clear() },
    sub: cb => { liveCb = cb },
  };
  window.__cloud = {
    uid: be.uid, demo: !!be.demo, offline: !!be.offline, store, people,
    onPeople: f => peopleCbs.push(f), isOfficial: id => !!OFF[id],
    img: imgOf, need, phoFix: be.phoFix,
    live, ex: { ...be.ex, sub: cb => be.ex.sub(m => { need(Object.values(m).flatMap(x => [x.a, x.b])); cb(m) }) }, party: be.party, here: be.here, pass: be.pass, nice: be.nice, shops: be.shops, relay: be.relay, report: be.report, signOut: async () => { if (!be.offline) await snapDrop(); return be.signOut() }, providers: be.providers, link: be.link, idToken: be.idToken, sup: () => SUPV,
    deleteAccount: async () => { store.cancelAll(); const was = frozen; frozen = 'deleting'; try { await be.deleteAccount(); await snapDrop(); try { localStorage.removeItem(PEND(be.uid)) } catch (e) { } } catch (e) { frozen = was; throw e } },
  };
  if (!be.offline) { try { sessionStorage.removeItem('offn') } catch (e) { } if (be.privDoc) snapKeep({ uid: be.uid, demo: !!be.demo, prof: be.profDoc, priv: be.privDoc, mine: be.mine || [] }) }
  let started = false, gotPeople = false, gotCfg = false, wait = '', cfg = {}, maintShown = false;
  step('参加者を読み込んでいます…');
  // 手元に残しておいた人と画像ですぐ開き、交換した相手だけを（古いものだけ）読み直す
  pkey = 'ppl3:' + be.uid; pmeId = be.uid; pfetch = be.getProfiles;
  try { pcache = JSON.parse(localStorage.getItem(pkey) || '{}') || {} } catch (e) { pcache = {} }
  for (const k of Object.keys(pcache)) if (!UID_RE.test(k) || !pcache[k] || typeof pcache[k] !== 'object') delete pcache[k];
  const pf = be.profDoc || {};
  const myRefs = [pf.img, pf.bg && pf.bg.src, ...(Array.isArray(pf.garage) ? pf.garage.map(c => c && c.img) : [])];
  const logIds = objs(store.get('log2', [])).map(l => l.pid);
  (async () => {
    wait = '端末の保存場所'; await idbLoadAll();
    // 自分の画像は待ちすぎない（電波が弱いと止まるので、5秒で先に開いて、届いたら描き直す）
    wait = '自分の画像'; await Promise.race([needImgs(myRefs), new Promise(r => setTimeout(r, 5000))]);
    wait = '交換した相手';
    const firstTime = !Object.keys(pcache).length;
    const p = need(logIds);
    if (firstTime) await Promise.race([p, new Promise(r => setTimeout(r, 6000))]);
    setPeople(pMap(), be.uid);
    gotPeople = true; wait = gotCfg ? '' : '運営の設定'; start();
  })().catch(e => { clearInterval(slow); showError('参加者の一覧を読み込めませんでした。', e) });
  // 15秒は、画面が表にあって動いている時間だけ数える（裏で止まっていた時間まで数え、戻った瞬間に時間切れにしていた・2026-12-20）
  let slowN = 0;
  const slow = setInterval(() => { if (document.visibilityState === 'hidden' || ++slowN < 15) return; clearInterval(slow); if (!started && !frozen) showError('データの読み込みに時間がかかっています。通信環境を確認して、もう一度お試しください。', 'timeout（' + (wait || '?') + '）') }, 1000);
  // 運営の設定（メンテナンス）が8秒たっても届かないときは、届いていないまま開く（届いたらその時点で止める）
  setTimeout(() => { if (!gotCfg) { gotCfg = true; start() } }, 8000);
  function start() {
    if (started || !gotPeople || !gotCfg || frozen) return;
    started = true; clearInterval(slow);
    try { window.__startApp(); window.__stage = '利用中'; gate.hidden = true; gate.innerHTML = ''; if (be.offline) offWatch(); dailyBackup().catch(e => console.warn('backup', e)) }
    catch (e) { showError('画面の準備中にエラーが起きました。', e) }
  }

  // メンテナンス：config/app の maint が true の間は、運営（staff に uid がある人）以外は止める
  const isStaff = c => String(c.staff || '').split(/[\s,]+/).includes(be.uid);
  be.config(c => {
    cfg = c || {}; gotCfg = true;
    const staff = isStaff(cfg);
    bar('maintbar', cfg.maint && staff ? 'メンテナンス中（運営だけ使えます）' : '', '#6d4fd8');
    if (cfg.maint && !staff) {
      if (maintShown) return;
      if (started) store.flushAll();   // 押した直後の記録は先に保存してから止める
      store.cancelAll(); frozen = frozen || 'maint'; maintShown = true; clearInterval(slow);
      showGate(`<h1>ただいまメンテナンス中です</h1><p>${esc(cfg.msg || 'アプリの更新作業をしています。終わると自動で開き直します。')}</p><p>これまでの記録はそのまま残っています。</p><div class="gspin"></div>`);
      return;
    }
    if (maintShown) { location.reload(); return }
    start();
  });

  // 別の端末・タブが新しい内容を書いたら、この画面の古い内容で上書きしないように止めて読み込み直す
  const stale = () => {
    if (frozen === 'stale' || frozen === 'maint') return;
    store.cancelAll(); frozen = 'stale';
    const go = () => location.reload();
    if (document.visibilityState === 'hidden') { addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') go() }); return }
    // 引き継ぎコードを出している間は、コードが隠れないよう待つ（保存はもう止まっている・2026-12-23）
    if (document.getElementById('xfBody')) { const t = setInterval(() => { if (!document.getElementById('xfBody')) { clearInterval(t); ask() } }, 500); return }
    ask();
  };
  const ask = () => {
    const go = () => location.reload();
    showGate(`<h1>別の画面で記録が更新されました</h1><p>ほかのスマホやタブで、ペタカー! の記録が変わりました。古い内容で上書きしないように、最新の状態を読み込み直します。</p><button class="gbtn" id="sreload">読み込み直す</button>`);
    document.getElementById('sreload').onclick = go;
  };
  store.setStale(stale);
  const p0 = be.privDoc || {}, f0 = be.profDoc || {};
  be.subMine(d => { if (d && d._dev !== DEV && !(d._dev === p0._dev && d._at === p0._at)) stale() });

  be.official(m => { OFF = m; setPeople(pMap(), be.uid) });
  be.subMyProf(d => {
    // サーバーがサポーターの期限を書いたら、画面の自分にも反映する（ほかの項目は変わらないので stale にはしない）
    const v = supVal(d && d.sup); if (v !== SUPV) { SUPV = v; const a = window.__app; if (a && a.me) { a.me.sup = v; a.rerender && a.rerender() } window.dispatchEvent(new CustomEvent('petacar-sup', { detail: v })) }
    if (d && d.dev !== DEV && !(d.dev === f0.dev && d.wv === f0.wv && d.upd === f0.upd)) stale() });
}
