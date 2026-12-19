// 後台專用：完整版 Firestore（可即時監聽），build 時把 firebase/firestore/lite 換成 firebase/firestore
import './persist.js';
import { FB, db } from './fb.js';
import { onSnapshot, doc, collection, Timestamp } from 'firebase/firestore';

// 即時同步：dir/s0、dir/s1（名片）、claims（報到）、secrets/__verify（核對）
// 只有「有變動的文件」才計讀取次數，比按重新整理更省免費額度
FB.watch = (h) => {
  const offs = [], shard = {};
  const pendSet = new Set();
  const pend = (k, on) => { const was = pendSet.size; on ? pendSet.add(k) : pendSet.delete(k); if (h.pending && (was > 0) !== (pendSet.size > 0)) h.pending(pendSet.size > 0); };
  const emitCards = () => {
    const out = [];
    for (const d of Object.values(shard)) for (const [k, v] of Object.entries(d)) if (v && typeof v === 'object' && !(v instanceof Timestamp)) out.push({ id: k, ...v });
    h.cards(out);
  };
  for (const sh of ['s0', 's1']) offs.push(onSnapshot(doc(db, 'dir', sh), { includeMetadataChanges: true }, s => { pend('dir' + sh, s.metadata.hasPendingWrites); shard[sh] = s.exists() ? s.data() : {}; if (Object.keys(shard).length === 2) emitCards(); }, h.error));
  offs.push(onSnapshot(collection(db, 'claims'), s => h.claims(s.docs.map(d => ({ id: d.id, ...d.data() }))), h.error));
  const marks = (name, cb) => offs.push(onSnapshot(doc(db, 'secrets', name), { includeMetadataChanges: true }, s => {
    const out = {};
    if (s.exists()) for (const [k, v] of Object.entries(s.data({ serverTimestamps: 'estimate' }))) if (v && typeof v === 'object' && !(v instanceof Timestamp)) out[k] = { by: v.by || '', at: v.at && v.at.toDate ? v.at.toDate() : null };
    pend(name, s.metadata.hasPendingWrites); cb(out, s.metadata.fromCache);
  }, e => { console.warn(e); cb({}); }));
  marks('__verify', h.verifs);
  marks('__arrive', h.arrive || (() => {}));
  return () => offs.forEach(f => f());
};

// 報到開關即時狀態（後台顯示用）
FB.watchOpen = (cb, err) => onSnapshot(doc(db, 'site', 'main'), { includeMetadataChanges: true }, s => cb(s.exists() && s.data().open === true, s.metadata.hasPendingWrites), err);
