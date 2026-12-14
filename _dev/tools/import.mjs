// 匯入賓客名單：node tools/import.mjs guests.csv
// 產生 public/guests.json（公開欄位）並寫入 Firestore 的 secrets／lookup（驗證用，不公開）
// 需要環境變數 GOOGLE_APPLICATION_CREDENTIALS 指向服務帳戶金鑰
import fs from 'node:fs';
import crypto from 'node:crypto';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const COL = { '編號': 'id', '姓名': 'name', '手機': 'ph', 'Email': 'em', '票券編號': 'tk', '桌次': 't', '主桌': 'main', '公司品牌': 'brand',
  '職稱': 'title', '產業': 'ind', '一句話介紹': 'bio', '能提供': 'offer', '正在尋找': 'seek', '網址': 'link', '公開名片': 'pub' };
const YES = new Set(['是', 'Y', 'y', 'yes', '1', 'TRUE', 'true', 'V', 'v']);
const nq = v => String(v || '').replace(/[\s\-－]/g, '').toUpperCase();
const key = (k, v) => crypto.createHash('sha256').update(k + ':' + nq(v)).digest('hex');

function parseCSV(t) {
  t = t.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

const [, , src, ...flags] = process.argv;
const dry = flags.includes('--dry');
const rows = parseCSV(fs.readFileSync(src, 'utf8'));
const head = rows.shift().map(h => COL[h.trim()]);
const seen = new Set(), pub = [], sec = [];
rows.forEach((r, i) => {
  const g = {}; head.forEach((k, j) => { if (k) g[k] = (r[j] || '').trim(); });
  if (!g.name) return;
  g.id = g.id || 'G' + String(i + 1).padStart(4, '0');
  if (seen.has(g.id)) throw new Error(`第 ${i + 2} 列編號重複：${g.id}`);
  seen.add(g.id);
  let ph = (g.ph || '').replace(/\D/g, ''); if (ph.startsWith('886')) ph = '0' + ph.slice(3);
  const tk = nq(g.tk);
  const isPub = !g.pub || YES.has(g.pub);
  const split = v => String(v || '').split(/[、,，/;；]/).map(x => x.trim()).filter(Boolean);
  const out = { id: g.id, name: g.name, t: +(String(g.t || '').replace(/\D/g, '')) || 0, main: YES.has(g.main || ''), pub: isPub };
  if (isPub) Object.assign(out, { brand: g.brand || '', title: g.title || '', ind: g.ind || '', bio: g.bio || '', link: g.link || '', ph, em: g.em || '', offer: split(g.offer), seek: split(g.seek) });
  for (const k of Object.keys(out)) if (out[k] === '' || (Array.isArray(out[k]) && !out[k].length)) delete out[k];
  pub.push(out);
  sec.push({ id: g.id, ph, tk });
});
fs.writeFileSync(new URL('../public/guests.json', import.meta.url), JSON.stringify(pub));
console.log(`${pub.length} 位賓客 → public/guests.json（${pub.filter(g => g.pub).length} 位公開名片）`);
const noKey = sec.filter(s => !s.ph && !s.tk).map(s => s.id);
if (noKey.length) console.log(`注意：${noKey.length} 位沒有手機也沒有票券，只能由服務台協助報到：${noKey.slice(0, 20).join(', ')}`);
if (dry) process.exit(0);

initializeApp({ credential: applicationDefault() });
const db = getFirestore();
for (let i = 0; i < sec.length; i += 200) {
  const b = db.batch();
  for (const s of sec.slice(i, i + 200)) {
    b.set(db.doc(`secrets/${s.id}`), { ph: s.ph, ph4: s.ph.slice(-4), tk: s.tk });
    if (s.ph) b.set(db.doc(`lookup/${key('p', s.ph)}`), { gid: s.id });
    if (s.tk) b.set(db.doc(`lookup/${key('t', s.tk)}`), { gid: s.id });
  }
  await b.commit();
}
console.log(`已寫入 ${sec.length} 筆驗證資料`);
