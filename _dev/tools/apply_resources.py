"""把「闊界年末聚」生態地圖的公司與資源，帶入 public/guests.json（只比對姓名，不改原網站）。
用法：python3 tools/apply_resources.py
資料：tools/grandlion-resources.json，每筆 [中文名, 英文名, 公司／職稱, 可提供[], 正在找[]]
"""
import json, re, os
D = os.path.dirname(os.path.abspath(__file__))
GL = json.load(open(os.path.join(D, 'grandlion-resources.json'), encoding='utf-8'))
GP = os.path.join(D, '..', 'public', 'guests.json')
G = json.load(open(GP, encoding='utf-8'))
# 她指定的改名（名單上的暱稱 → 正式姓名），(舊名, 桌號) → 新名
RENAME = {('小湘', 4): '鍾湘儒'}
for g in G:
    if (g['name'], g['t']) in RENAME: g['name'] = RENAME[(g['name'], g['t'])]
# 指定對應：地圖上的名字 → 名單上的（姓名, 桌號）
PIN = {'Jessie': ('黃千容Jessie', 2), 'Summer': ('Summer', 2), 'Lulu': ('許妙渝Lulu', 2), '徐暘智': ('徐暘智', 2), '林維婕': ('Rima', 10), '詹茹惠': ('Stephanie', 1), '鍾湘濡': ('鍾湘儒', 4)}
HAN = re.compile(r'[一-鿿]')
n = lambda s: re.sub(r'\s+', '', s or '').lower()
done, miss = [], []
for name, en, co, offer, seek in GL:
    if name in PIN:
        c = [g for g in G if (g['name'], g['t']) == PIN[name]]
    elif HAN.search(name):
        c = [g for g in G if n(name) in n(g['name'])]
    else:
        keys = {n(x) for x in (name, en) if x and not HAN.search(x)}
        c = [g for g in G if HAN.sub('', n(g['name'])) in keys]
    if not c and en:
        c = [g for g in G if n(en) in n(g['name'])]
    if c and len({(x['name'], x['t']) for x in c}) == 1: c = c[:1]  # 同名同桌多個座位：資源放第一位
    if len(c) != 1:
        miss.append(name); continue
    g = c[0]
    brand, _, title = co.rpartition('／') if '／' in co else (co, '', '')
    g['brand'] = brand[:80]; g['title'] = title[:60]
    off = [x for x in offer if '待本人' not in x][:14]; sk = seek[:14]
    # 12/15 她決定：預先帶入的「可提供／正在找」只保留許妙渝Lulu，其他人由賓客自己填
    if name == 'Lulu':
        if off: g['offer'] = off
        if sk: g['seek'] = sk
    done.append(g['id'])
json.dump(G, open(GP, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'帶入 {len(done)} 位；名單中找不到 {len(miss)} 位：', '、'.join(miss))
