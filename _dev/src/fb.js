// 大獅之夜：Firebase 資料層（打包成 public/fb.js，掛在 window.FB）
import { initializeApp } from 'firebase/app';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, signInAnonymously, signInWithCredential, signInWithEmailAndPassword, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, deleteDoc, collection, serverTimestamp, writeBatch, Timestamp, arrayUnion, arrayRemove, deleteField, query, limit } from 'firebase/firestore/lite';

// 報到碼：工作人員產生，賓客掃 QR 或輸入即可報到（避開 0/O、1/I 等易混字）
const JC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newJoinCode = () => 'J' + [...crypto.getRandomValues(new Uint8Array(5))].map(x => JC[x % JC.length]).join('');
import config from './config.js';

const app = initializeApp(config);
// 不預載 Google 登入彈窗元件（賓客用不到，省一次連線）；後台按 Google 登入時才載入
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
// 後台版會先設定 __lgMkDb（開啟本機離線快取）；前台用預設
const db = (globalThis.__lgMkDb || getFirestore)(app);
const EMU = config.projectId.startsWith('demo-');
if (config.projectId.startsWith('demo-') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

const SHARDS = ['s0', 's1'];
const shardOf = gid => SHARDS[[...String(gid)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % SHARDS.length];
const putCard = (gid, data) => setDoc(doc(db, 'dir', shardOf(gid)), { [gid]: data, last: gid, at: serverTimestamp() }, { merge: true });
const nq = v => String(v || '').replace(/[\s\-－]/g, '').toUpperCase();
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
// 匯入工具也用同一個公式產生查詢鍵
const lookupKey = (kind, v) => sha(kind + ':' + nq(v));

let readyP = null;
function ready() {
  if (!readyP) readyP = new Promise((res, rej) => {
    const off = onAuthStateChanged(auth, u => {
      if (u) { off(); res(u); }
      else signInAnonymously(auth).catch(e => { off(); readyP = null; rej(e); });
    });
  });
  return readyP;
}

const CARD_KEYS = ['name', 'brand', 'title', 'ind', 'bio', 'link', 'ph', 'em', 'pub', 'offer', 'seek'];

const FB = {
  nq,
  uid: () => auth.currentUser && auth.currentUser.uid,
  ready,
  // 全場名片的修改（只有被改過或被管理員處理過的才會在這裡）
  // 全場名片修改集中在 dir/s0、dir/s1 兩份文件，每次同步只讀 2 筆（免費額度夠用）
  async cards() {
    await ready();
    const out = [];
    const snaps = await Promise.all(SHARDS.map(sh => getDoc(doc(db, 'dir', sh))));
    for (const s of snaps) {
      if (!s.exists()) continue;
      const d = s.data();
      for (const [k, v] of Object.entries(d)) if (v && typeof v === 'object' && !(v instanceof Timestamp)) out.push({ id: k, ...v });
    }
    return out;
  },
  // 用完整手機或票券編號找賓客編號
  async lookup(kind, v) {
    await ready();
    const s = await getDoc(doc(db, 'lookup', await lookupKey(kind, v)));
    if (!s.exists()) return [];
    const d = s.data();
    return d.gids || (d.gid ? [d.gid] : []);
  },
  // 綁定：mine=已是這支手機；other=已被其他手機綁定；bad=驗證碼不符；ok=剛綁定
  async claim(gid, code) {
    const u = await ready();
    const ref = doc(db, 'claims', gid);
    const look = async () => {
      try { const s = await getDoc(ref); if (s.exists()) return s.data().uid === u.uid ? 'mine' : 'other'; return null; }
      catch (e) { if (e.code === 'permission-denied') return 'other'; throw e; }
    };
    if (!code) return (await look()) || 'bad';
    // 先直接寫入（一次連線就完成）；被拒才查原因，省掉一次來回
    try { await setDoc(ref, { uid: u.uid, code: nq(code), at: serverTimestamp() }); return 'ok'; }
    catch (e) { if (e.code !== 'permission-denied') throw e; }
    return (await look()) || 'bad';
  },
  // 共用報到：已被其他手機綁定時，用姓名＋手機驗證通過的手機也能改資料卡（主桌除外，由前台判斷）
  async share(gid, code) {
    const u = await ready();
    await setDoc(doc(db, 'shares', gid + '_' + u.uid), { gid, uid: u.uid, code: nq(code), at: serverTimestamp() });
  },
  async isMine(gid) {
    const u = await ready();
    try { const s = await getDoc(doc(db, 'claims', gid)); return s.exists() && s.data().uid === u.uid; }
    catch (e) { return false; }
  },
  async saveCard(gid, card) {
    const u = await ready();
    const d = {}; for (const k of CARD_KEYS) if (card[k] !== undefined) d[k] = card[k];
    d.uid = u.uid;
    await putCard(gid, d);
  },

  // ===== 管理後台 =====
  // 管理員：帳號 Lulu 對應到 Firebase 的 lulu@admin.liongala；輸入完整 Email（例如 happenglobal@gmail.com）就直接用該 Email 登入（密碼由 Firebase 伺服器驗證）
  async adminSignIn(user, pw) {
    if (EMU && user && !pw) await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: user, email: user, email_verified: true })));
    else if (user && pw) { const u = String(user).trim().toLowerCase(); await signInWithEmailAndPassword(auth, u.includes('@') ? u : u + '@admin.liongala', pw); }
    else await signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver);
    return auth.currentUser;
  },
  async adminSignOut() { await signOut(auth); readyP = null; },
  adminUser: () => auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null,
  async isAdmin() {
    const u = auth.currentUser; if (!u || u.isAnonymous) return false;
    try { await getDocs(query(collection(db, 'claims'), limit(1))); return true; } catch (e) { return false; }
  },
  async claims() {
    const s = await getDocs(collection(db, 'claims'));
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  },
  async notice() { await ready(); const s = await getDoc(doc(db, 'site', 'main')); return s.exists() ? (s.data().notice || '') : ''; },
  // 報到開關：site/main.open（後台切換；只有管理員能寫）
  async siteOpen() { await ready(); const s = await getDoc(doc(db, 'site', 'main')); return s.exists() && s.data().open === true; },
  setOpen: on => setDoc(doc(db, 'site', 'main'), { open: !!on, openAt: serverTimestamp() }, { merge: true }),
  setNotice: t => setDoc(doc(db, 'site', 'main'), { notice: String(t || ''), at: serverTimestamp() }, { merge: true }),
  adminSaveCard: (gid, d) => putCard(gid, d),
  unbind: gid => deleteDoc(doc(db, 'claims', gid)),
  hideCard: gid => putCard(gid, { removed: true }),
  whenAuth: () => new Promise(r => { const off = onAuthStateChanged(auth, u => { off(); r(u); }); }),
  restoreCard: gid => putCard(gid, { removed: false }),
  // 不再開放只憑姓名報到：沒有手機／票號的賓客只能用工作人員產生的報到碼（open 一律 false）
  // 匯入驗證資料：rows = [{id, phones:[], tickets:[]}]，每批 120 位
  async importSecrets(rows, onProgress) {
    for (let i = 0; i < rows.length; i += 120) {
      const b = writeBatch(db);
      for (const r of rows.slice(i, i + 120)) {
        const phones = (r.phones || []).map(p => String(p).replace(/\D/g, '')).filter(Boolean);
        const tickets = (r.tickets || []).map(nq).filter(Boolean);
        const codes = [...new Set([...phones, ...tickets])];  // 報到要輸入完整手機號碼（不再接受末四碼）
        b.set(doc(db, 'secrets', r.id), { codes, open: false });
        for (const p of new Set(phones)) b.set(doc(db, 'lookup', await lookupKey('p', p)), { gids: arrayUnion(r.id) }, { merge: true });
        for (const t of new Set(tickets)) b.set(doc(db, 'lookup', await lookupKey('t', t)), { gids: arrayUnion(r.id) }, { merge: true });
      }
      await b.commit();
      if (onProgress) onProgress(Math.min(i + 120, rows.length), rows.length);
    }
  },
  // 現場新增賓客（臨時報名）：桌號由後台決定，賓客自己改不到；一定產生報到碼，回傳給工作人員出示 QR
  async addGuest(g) {
    const b = writeBatch(db);
    const ph = String(g.ph || '').replace(/\D/g, ''), tk = nq(g.tk), join = newJoinCode();
    const card = {}; for (const k of CARD_KEYS) if (g[k] !== undefined) card[k] = g[k];
    Object.assign(card, { t: +g.t || 0, main: !!g.main, added: true, v: 1 });
    b.set(doc(db, 'dir', shardOf(g.id)), { [g.id]: card, last: g.id, at: serverTimestamp() }, { merge: true });
    const codes = [...new Set([ph, tk, join].filter(Boolean))];
    b.set(doc(db, 'secrets', g.id), { codes, open: false, join });
    if (ph) b.set(doc(db, 'lookup', await lookupKey('p', ph)), { gids: arrayUnion(g.id) }, { merge: true });
    if (tk) b.set(doc(db, 'lookup', await lookupKey('t', tk)), { gids: arrayUnion(g.id) }, { merge: true });
    await b.commit();
    return join;
  },
  // 名單核對註記：存在 secrets/__verify（只有管理員讀寫），{ 賓客編號: { by, at } }
  async verifs() {
    const s = await getDoc(doc(db, 'secrets', '__verify'));
    const out = {};
    if (s.exists()) for (const [k, v] of Object.entries(s.data())) if (v && typeof v === 'object' && !(v instanceof Timestamp)) out[k] = { by: v.by || '', at: v.at && v.at.toDate ? v.at.toDate() : null };
    return out;
  },
  async setVerify(gids, on) { return FB.setMark('__verify', gids, on); },
  // 人工報到註記：secrets/__arrive（斷網時後台先存本機，恢復網路自動補傳）
  async setArrive(gids, on) { return FB.setMark('__arrive', gids, on); },
  adminBy() { const u = auth.currentUser; return (u && (u.email || '').replace(/@admin\.liongala$/, '')) || ''; },
  async setMark(name, gids, on) {
    const by = FB.adminBy();
    const d = {};
    for (const g of gids) d[g] = on ? { by, at: serverTimestamp() } : deleteField();
    await setDoc(doc(db, 'secrets', name), d, { merge: true });
    return by;
  },
  // 報到驗證手機（存在 secrets，只有管理員讀得到，不公開）
  async adminPhones(gid) {
    const s = await getDoc(doc(db, 'secrets', gid));
    if (!s.exists()) return [];
    const d = s.data();
    if (Array.isArray(d.phones)) return d.phones;
    if (d.ph) return [String(d.ph)];
    return (d.codes || []).filter(c => c !== d.join && /^\d{8,12}$/.test(String(c)));
  },
  // 改驗證手機：換掉 secrets 的手機碼（票號、報到碼保留），並更新手機查詢表；已綁定的裝置不受影響
  async setPhones(gid, list) {
    const norm = p => { p = String(p || '').replace(/\D/g, ''); return p.startsWith('886') ? '0' + p.slice(3) : p; };
    const nw = [...new Set((list || []).map(norm).filter(p => p.length >= 8))];
    const ref = doc(db, 'secrets', gid), s = await getDoc(ref), d = s.exists() ? s.data() : {};
    const old = await FB.adminPhones(gid);
    const codes = [...new Set([...(d.codes || []).filter(c => !old.includes(String(c))), ...nw])];
    const b = writeBatch(db);
    b.set(ref, { codes, phones: nw, open: d.open === true }, { merge: true });
    for (const p of old) if (!nw.includes(p)) b.set(doc(db, 'lookup', await lookupKey('p', p)), { gids: arrayRemove(gid), gid: deleteField() }, { merge: true });
    for (const p of nw) b.set(doc(db, 'lookup', await lookupKey('p', p)), { gids: arrayUnion(gid) }, { merge: true });
    await b.commit();
    return nw;
  },
  // 任何賓客的報到碼（沒有就產生一組）：工作人員出示 QR，賓客掃了直接報到
  async joinCode(gid) {
    const ref = doc(db, 'secrets', gid), s = await getDoc(ref);
    const d = s.exists() ? s.data() : {};
    if (d.join && (d.codes || []).includes(d.join)) return d.join;
    const join = newJoinCode();
    await setDoc(ref, { codes: arrayUnion(join), join, open: d.open === true }, { merge: true });
    return join;
  },
};
if (EMU) FB._t = { db, doc, setDoc, serverTimestamp, shardOf };
window.FB = FB;
export { FB, db };
