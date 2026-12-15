#!/usr/bin/env python3
"""報到名單 xlsx（欄位：票號、姓名、手機、信箱、桌號）→ public/guests.json（只含姓名、桌號）
與 驗證資料 CSV（給後台匯入，含手機與票號，不公開）。一列＝一位，同名也分開列（例如團隊 10 位就 10 筆）。可加「報名人手機」欄，幫別人報名者的手機也能驗證。
用法：python3 -I tools/xlsx_import.py 名單.xlsx public/guests.json 驗證資料.csv [舊的 guests.json]
給了舊的 guests.json 時，沿用舊編號（先比對 姓名＋桌號 的第幾個座位，再比對同名換桌），
新座位接在最大編號之後，並保留舊資料的公司／職稱／資源欄位，已報到綁定與名片不會錯位。"""
import sys, re, json, csv, collections
import openpyxl
src, out_json, out_csv = sys.argv[1:4]
old_json = sys.argv[4] if len(sys.argv) > 4 else None
RENAME = {('小湘', '4'): '鍾湘儒'}  # 她指定的改名：(名單姓名, 桌號) → 正式姓名
# 她另外指定的手機：放在名單 xlsx 同一個資料夾的「補充手機.csv」（欄位：姓名,桌號,手機），不進公開 repo
import os
_ap = os.path.join(os.path.dirname(os.path.abspath(src)), '補充手機.csv')
ADD_PHONE = {(r['姓名'].strip(), r['桌號'].replace(' ', '')): r['手機'] for r in csv.DictReader(open(_ap, encoding='utf-8-sig'))} if os.path.exists(_ap) else {}
ws = openpyxl.load_workbook(src, read_only=True, data_only=True).worksheets[0]
rows = list(ws.iter_rows(values_only=True))
head = [str(h or '').strip() for h in rows[0]]
col = lambda *names: next((head.index(n) for n in names if n in head), None)
ci = dict(tk=col('票號', '票券編號'), name=col('姓名'), ph=col('手機'), rp=col('報名人手機'), em=col('信箱', 'Email'), t=col('桌號', '桌次'))
g = []
for r in rows[1:]:
    if not r or not any(r): continue
    val = lambda k: '' if ci[k] is None or r[ci[k]] is None else str(r[ci[k]]).strip()
    name, table = val('name'), val('t').replace(' ', '')
    if not name: continue
    extra = ADD_PHONE.get((name, table), '')
    name = RENAME.get((name, table), name)
    e = dict(name=name, table=table, n=1, phones=[], tickets=[]); g.append(e)
    for k in ('ph', 'rp', 'add'):  # 本人手機、報名人手機（幫別人報名的人）、她另外指定的手機都可驗證
        ph = re.sub(r'\D', '', extra if k == 'add' else val(k))
        if ph.startswith('886'): ph = '0' + ph[3:]
        if ph and ph not in e['phones']: e['phones'].append(ph)
    tk = re.sub(r'\s', '', val('tk')).upper()
    if tk and tk not in e['tickets']: e['tickets'].append(tk)
# 名單外另外加的賓客（例如測試帳號）：名單旁的「加入賓客.csv」（欄位：姓名,桌號,手機），不進公開 repo
_xp = os.path.join(os.path.dirname(os.path.abspath(src)), '加入賓客.csv')
if os.path.exists(_xp):
    for r in csv.DictReader(open(_xp, encoding='utf-8-sig')):
        ph = re.sub(r'\D', '', r.get('手機') or '')
        g.append(dict(name=r['姓名'].strip(), table=r['桌號'].replace(' ', ''), n=1, phones=[ph] if ph else [], tickets=[]))
# 同名同桌、自己沒有手機／票號的座位：用同組報名人的手機驗證（同一人幫其他人一起報名）
grp = collections.defaultdict(list)
for e in g: grp[(re.sub(r'團隊$', '', e['name']).strip(), e['table'])].append(e)  # 「王小明團隊」與「王小明」同桌視為同一組
for l in grp.values():
    ph = [p for e in l for p in e['phones']]
    for e in l:
        if not (e['phones'] or e['tickets']) and ph:
            e['phones'] = list(dict.fromkeys(ph)); print(f'沿用報名人手機：{e["name"]} 桌 {e["table"]}')
def tnum(tb):
    m = re.match(r'^主\s*(\d+)$', tb)
    return int(m.group(1)) if m else (int(tb) if tb.isdigit() else 0)
ids, keep = [None] * len(g), {}
if old_json:
    old = json.load(open(old_json, encoding='utf-8'))
    pool = collections.defaultdict(list)
    for o in old: pool[(o['name'], o['t'])].append(o)
    for i, e in enumerate(g):  # 同名同桌：依出現順序對應
        q = pool.get((e['name'], tnum(e['table'])))
        if q: o = q.pop(0); ids[i], keep[i] = o['id'], o
    left = collections.defaultdict(list)  # 同名換桌
    for q in pool.values():
        for o in q: left[o['name']].append(o)
    for i, e in enumerate(g):
        if ids[i] is None and left.get(e['name']):
            o = left[e['name']].pop(0); ids[i], keep[i] = o['id'], o
            print(f'換桌：{e["name"]} {o["t"]} → {tnum(e["table"])}（沿用 {o["id"]}）')
    gone = [f'{o["id"]} {o["name"]}' for q in left.values() for o in q]
    if gone: print('名單已移除：', '、'.join(gone))
nxt = max([int(x[1:]) for x in ids if x] + [0]) + 1
for i in range(len(g)):
    if ids[i] is None:
        ids[i] = f'P{nxt:03d}'; nxt += 1
        print(f'新增：{ids[i]} {g[i]["name"]} 桌 {g[i]["table"]}')
EXTRA = ('brand', 'title', 'ind', 'bio', 'link', 'offer', 'seek')
pub, sec = [], []
for i, e in enumerate(g):
    gid = ids[i]  # P 開頭：與舊版（合併同名）的 L 編號區隔
    m = re.match(r'^主\s*(\d+)$', e['table'])
    t, main = (int(m.group(1)), True) if m else (int(e['table']) if e['table'].isdigit() else 0, False)
    o = dict(id=gid, name=e['name'], t=t)
    if main: o['main'] = 1
    if not (e['phones'] or e['tickets']): o['v'] = 0
    o.update({k: keep[i][k] for k in EXTRA if k in keep.get(i, {})})
    pub.append(o)
    sec.append([gid, e['name'], '|'.join(e['phones']), '|'.join(e['tickets'])])
json.dump(pub, open(out_json, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
with open(out_csv, 'w', encoding='utf-8-sig', newline='') as f:
    w = csv.writer(f); w.writerow(['編號', '姓名', '手機', '票號']); w.writerows(sec)
print(f'{len(g)} 個座位 → {len(pub)} 位賓客；{sum(1 for o in pub if o.get("v") == 0)} 位沒有手機或票號（需由工作人員出示報到 QR）')
