#!/usr/bin/env python3
"""報到名單 xlsx（欄位：票號、姓名、手機、信箱、桌號）→ public/guests.json（只含姓名、桌號）
與 驗證資料 CSV（給後台匯入，含手機與票號，不公開）。同名同桌合併成一位，n = 座位數。
用法：python3 -I tools/xlsx_import.py 名單.xlsx public/guests.json 驗證資料.csv"""
import sys, re, json, csv, collections
import openpyxl
src, out_json, out_csv = sys.argv[1:4]
ws = openpyxl.load_workbook(src, read_only=True, data_only=True).worksheets[0]
rows = list(ws.iter_rows(values_only=True))
head = [str(h or '').strip() for h in rows[0]]
col = lambda *names: next((head.index(n) for n in names if n in head), None)
ci = dict(tk=col('票號', '票券編號'), name=col('姓名'), ph=col('手機'), em=col('信箱', 'Email'), t=col('桌號', '桌次'))
g = collections.OrderedDict()
for r in rows[1:]:
    if not r or not any(r): continue
    val = lambda k: '' if ci[k] is None or r[ci[k]] is None else str(r[ci[k]]).strip()
    name, table = val('name'), val('t').replace(' ', '')
    if not name: continue
    e = g.setdefault((name, table), dict(name=name, table=table, n=0, phones=[], tickets=[]))
    e['n'] += 1
    ph = re.sub(r'\D', '', val('ph'))
    if ph.startswith('886'): ph = '0' + ph[3:]
    if ph and ph not in e['phones']: e['phones'].append(ph)
    tk = re.sub(r'\s', '', val('tk')).upper()
    if tk and tk not in e['tickets']: e['tickets'].append(tk)
pub, sec = [], []
for i, e in enumerate(g.values(), 1):
    gid = f'L{i:03d}'
    m = re.match(r'^主\s*(\d+)$', e['table'])
    t, main = (int(m.group(1)), True) if m else (int(e['table']) if e['table'].isdigit() else 0, False)
    o = dict(id=gid, name=e['name'], t=t)
    if main: o['main'] = 1
    if e['n'] > 1: o['n'] = e['n']
    if not (e['phones'] or e['tickets']): o['v'] = 0
    pub.append(o)
    sec.append([gid, e['name'], '|'.join(e['phones']), '|'.join(e['tickets'])])
json.dump(pub, open(out_json, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
with open(out_csv, 'w', encoding='utf-8-sig', newline='') as f:
    w = csv.writer(f); w.writerow(['編號', '姓名', '手機', '票號']); w.writerows(sec)
print(f'{sum(e["n"] for e in g.values())} 個座位 → {len(pub)} 位賓客；{sum(1 for o in pub if o.get("v") == 0)} 位沒有手機或票號（直接用姓名報到）')
