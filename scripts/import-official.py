#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
用官方词表重建 data/*.js。

## 为什么要有这个脚本

data/*.js 原来的来源是「抓词 + 人工修补」，于是三件事同时错着：

  1. 词条与官方 PDF 对不上 —— 94 个官方词不在表里（pizza / vaccine / podcast /
     algorithm / because of …），另有 94 个不在官方表里的词（policeman / blank /
     CD / chairman …）被当成 3000/5000 收着；
  2. 19 个词的等级与官方不一致（audio 记 B2、官方 A2；bar 记 A2、官方 A1）；
  3. 词性只写成一个串，看不出「哪个词性是几级」。

现在唯一来源是 data/oxford/official-lists.json —— 从牛津官方 PDF 解析出来的
4955 个词头、各自的 CEFR 等级、词性与等级对应关系、以及是否属于 3000/5000。

## 释义怎么来

释义不重抓：以现有 data/*.js 里的中文为准，按单词匹配沿用（4862 条命中）。
官方新增的 93 个词在这里用 NEW_GLOSSES 逐条写死 —— 牛津义项快照里没有它们
（快照是按旧词表抓的），重抓要联网 25 分钟且会引入新一批待修的同义撞车，
而这 93 个词都是常用词，直接给一条能背的释义更省事。

改释义仍然直接改 data/*.js，不要改这个脚本 —— 脚本只在新增词上没有旧释义可取。

## 词性与等级

pos 是 [[词性, 等级], …]，按 PDF 里出现的顺序。写进词性串时，
与主等级（最低那个）相同的词性不加标注，其余标上自己的等级：

    light  n., adj., v.(A2)      三个词性，v. 是 A2、其余 A1
    about  prep., adv., adj.(B1)  adj. 是 B1

主等级同时决定这个词落在哪个板块（取最低，与 merge-words.py 的规则一致）。

用法：
  python3 scripts/import-official.py --dry-run   # 只打印差异
  python3 scripts/import-official.py --apply     # 写入 data/*.js
"""
import argparse, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OFFICIAL = os.path.join(ROOT, "data", "oxford", "official-lists.json")
LEVELS = ["A1", "A2", "B1", "B2", "C1"]
LEVEL_ORDER = {L: i for i, L in enumerate(LEVELS)}

# 牛津词性 → 项目里用的缩写。只映射官方 PDF 里真实出现的那几种。
POS_ABBR = {
    "n": "n.", "noun": "n.", "v": "v.", "adj": "adj.", "adv": "adv.",
    "prep": "prep.", "conj": "conj.", "pron": "pron.", "det": "det.",
    "number": "number", "ordinal number": "number", "exclam": "exclam.",
    "modal v": "modal v.", "auxiliary v": "auxiliary v.",
    "indefinite article": "indefinite article",
    "definite article": "definite article",
    "infinitive marker": "infinitive marker",
}

# 93 个官方新增词的中文释义。改这里任何一条都要顺手看一眼同义撞车
# （与别的词共用一句话时，中→英 自测就分不出是哪一个）。
NEW_GLOSSES = {
    "accessory": "配件；饰品",
    "AI": "人工智能",
    "algorithm": "算法；运算法则",
    "all-time": "空前的；创纪录的",
    "analytics": "数据分析；分析学",
    "bang": "猛撞；砰的一声",
    "because of": "因为；由于",
    "billionaire": "亿万富翁",
    "blaze": "烈火；熊熊燃烧",
    "bolster": "加强；支持",
    "bout": "一阵；一场（疾病）",
    "brake": "刹车；制动器",
    "buzz": "嗡嗡叫；热闹气氛",
    "cancellation": "取消；撤销",
    "caption": "说明文字；字幕",
    "chill": "寒意；使变冷",
    "comeback": "复出；东山再起",
    "comedian": "喜剧演员",
    "connectivity": "连通性；网络连接",
    "console": "控制台；游戏机",
    "cooperation": "合作；协作",
    "cryptocurrency": "加密货币",
    "dessert": "甜点；餐后甜食",
    "devastating": "毁灭性的；破坏力极强的",
    "diabetes": "糖尿病",
    "dividend": "股息；红利",
    "drone": "无人机；雄蜂",
    "e-commerce": "电子商务",
    "ecosystem": "生态系统",
    "equity": "公平；股权",
    "festive": "节日的；喜庆的",
    "follow-up": "后续的；跟进",
    "follower": "追随者；粉丝",
    "footprint": "脚印；足迹",
    "hack": "黑客入侵；砍",
    "hammer": "锤子；敲打",
    "hike": "徒步；远足",
    "hospitality": "好客；款待",
    "hub": "中心；枢纽",
    "hug": "拥抱；搂抱",
    "hybrid": "混合的；杂交品种",
    "immunity": "免疫力；豁免",
    "inclusive": "包容的；包括在内的",
    "infectious": "传染性的；有感染力的",
    "inquiry": "询问；调查",
    "instead of": "代替；而不是",
    "levy": "征税；征收",
    "migrant": "移民；移居的",
    "milestone": "里程碑；重大事件",
    "mindset": "心态；思维模式",
    "mitigate": "减轻；缓解",
    "navigate": "导航；航行",
    "notification": "通知；告知",
    "offset": "抵消；补偿",
    "offshore": "海外的；离岸的",
    "o'clock": "…点钟；整点",
    "pandemic": "大流行病；大规模流行的",
    "pharmaceutical": "制药的；药品",
    "pharmacy": "药房；药剂学",
    "pizza": "比萨饼",
    "podcast": "播客",
    "preview": "预览；预告",
    "prioritize": "优先处理；确定优先级",
    "refund": "退款；退还",
    "renewable": "可再生的；可续期的",
    "resilience": "韧性；恢复力",
    "safeguard": "保护；保障措施",
    "scam": "骗局；诈骗",
    "scrap": "废弃；碎片",
    "seasonal": "季节性的；随季节变化的",
    "sensor": "传感器；感应器",
    "sequel": "续集；后续",
    "spray": "喷雾；喷洒",
    "start-up": "初创公司；新创办的",
    "streaming": "流媒体；流式播放",
    "subscribe": "订阅；认捐",
    "sunny": "晴朗的；阳光充足的",
    "surpass": "超过；胜过",
    "sustainability": "可持续性",
    "tattoo": "纹身；刺青",
    "tease": "取笑；戏弄",
    "timeline": "时间线；时间表",
    "trafficking": "非法交易；贩运",
    "trans": "跨性别的；跨的",
    "vaccinate": "给…接种疫苗",
    "vaccination": "接种疫苗",
    "vaccine": "疫苗",
    "vegan": "纯素食者；纯素的",
    "vendor": "小贩；供应商",
    "villain": "反派；恶棍",
    "viral": "病毒性的；疯传的",
    "Wi-Fi": "无线网络",
    "wildfire": "野火；山火",
    "worsen": "恶化；使变糟",
}

# 读 data/*.js 的 node 片段。路径用字符串拼接而不是模板字面量：
# 这个脚本要被 python 与编辑器同时读懂，反引号只会添乱。
READ_JS = r'''
const fs=require("fs"),vm=require("vm");const out={};
for(const L of ["A1","A2","B1","B2","C1"]){
  const sb={window:{}};vm.createContext(sb);
  vm.runInContext(fs.readFileSync("data/"+L+".js","utf8"),sb);
  for(const r of sb.window.OX[L]) out[r[0]]={level:L,pos:r[1],cn:r[2],scope:r[3],seq:r[4]};
}
console.log(JSON.stringify(out));'''


def read_current():
    """读回 data/*.js：单词 → {level, pos, cn, scope, seq}"""
    res = subprocess.run(["node", "-e", READ_JS], capture_output=True, text=True, cwd=ROOT)
    if res.returncode != 0:
        sys.exit(f"读取 data/*.js 失败：{res.stderr[:300]}")
    return json.loads(res.stdout)


def pos_string(pos_levels, primary):
    """[[词性, 等级], …] → n., adj., v.(A2)；与主等级相同的词性不标注"""
    parts = []
    for pos, level in pos_levels:
        abbr = POS_ABBR.get(pos)
        if not abbr:
            sys.exit(f"未知词性 {pos!r}：请在 POS_ABBR 里补一条映射")
        parts.append(abbr if level == primary else f"{abbr}({level})")
    return ", ".join(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    apply = args.apply and not args.dry_run

    official = json.load(open(OFFICIAL, encoding="utf-8"))
    current = read_current()

    rows = {L: [] for L in LEVELS}
    missing_gloss = []
    for entry in official:
        word = entry["w"]
        primary = entry["lvl"]
        if primary not in LEVEL_ORDER:
            sys.exit(f"{word}: 未知等级 {primary!r}")
        if word in current and current[word]["cn"]:
            gloss = current[word]["cn"]
        elif word in NEW_GLOSSES:
            gloss = NEW_GLOSSES[word]
        else:
            missing_gloss.append(word)
            gloss = ""
        scope = entry["sense"][0] if entry.get("sense") else 0
        seq = current.get(word, {}).get("seq", 0) or 0
        # 五元组，与旧数据同形：[单词, 词性, 释义, 3000/5000, 义项范围]
        rows[primary].append([
            word,
            pos_string(entry["pos"], primary),
            gloss,
            "3000" if "3" in entry["in"] else "5000",
            scope if scope else (seq if seq != "" else 0),
        ])

    if missing_gloss:
        sys.exit(f"这些词既没有旧释义也不在 NEW_GLOSSES 里：{missing_gloss}")

    print(f"官方词条 {len(official)} → " + ", ".join(f"{L} {len(rows[L])}" for L in LEVELS))

    # 三个维度分开报，别把「等级变了」混进「增删」里 —— 一个词改级会同时
    # 出现在两边的集合差里，按 (词, 等级) 求差再读就会以为它既被删又被加。
    cur_level = {w: v["level"] for w, v in current.items()}
    new_level = {r[0]: L for L in LEVELS for r in rows[L]}
    removed = sorted(set(cur_level) - set(new_level))
    added = sorted(set(new_level) - set(cur_level))
    moved = sorted(w for w in set(cur_level) & set(new_level) if cur_level[w] != new_level[w])
    print(f"  删掉的词：{len(removed)}  {removed[:8]}")
    print(f"  新增的词：{len(added)}  {added[:8]}")
    print(f"  等级变了：{len(moved)}  " + ", ".join(f"{w} {cur_level[w]}→{new_level[w]}" for w in moved[:6]))

    if not apply:
        print("\n（--dry-run，未写入。加 --apply 生效）")
        return

    for level in LEVELS:
        path = os.path.join(ROOT, "data", f"{level}.js")
        header = ""
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                header = f.readline().rstrip("\n")
        if not header:
            header = "// 自动生成，请勿直接编辑 —— 见 scripts/import-official.py"
        body = json.dumps(rows[level], ensure_ascii=False, separators=(",", ":"))
        with open(path, "w", encoding="utf-8") as f:
            f.write(header + "\nwindow.OX = window.OX || {};\n")
            f.write(f"window.OX.{level} = {body};\n")
    print("\n已写入 data/*.js")


if __name__ == "__main__":
    main()
