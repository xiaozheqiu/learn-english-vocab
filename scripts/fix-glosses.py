#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
修复 data/*.js 里被「同一条牛津英文定义」连带撞车的中文释义。

## 为什么会有这个文件

抓取时 `<span class="def">` 里还可能嵌着内层 span，`fetch-oxford.py` 正则取到
的英文定义会被截断。最典型的一处：ankle / knee / elbow / wrist 的首义都是
`the joint`（原文分别是 "the joint connecting the foot with the leg" 之类），
而翻译阶段按「同一句英文 → 同一句中文」做去重，于是膝盖、手肘、手腕全成了踝。

一共 26 组、58 条。逐条改成人能背的释义，顺手修 `him`（释义写成了「她」）。

## 与 scripts/fix-phrases.py 的关系

那个脚本只修「按首词误查」的多词短语，这个只修「同英文定义连带撞车」的单词，
两边的词表不重叠 —— 唯一的交集是 `no one`：这里保留「没有人；无人」，
那边写「没有人」，任一版都不与 `nobody` 撞车，谁后跑都不会把结果改回撞车状态。

## 用法

  python3 scripts/fix-glosses.py --dry-run   # 只看会改什么
  python3 scripts/fix-glosses.py --apply     # 真正写入 data/*.js
"""
import argparse, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LEVELS = ["A1", "A2", "B1", "B2", "C1"]

# 组别注释写明「为什么这样分」：同组内必须互不撞车，且每条都要能和同组其他词区分开。
# 顺序对齐 data/*.js 里的出现顺序，方便对照。
FIX = {
    # 1. 公寓：apartment 美式，flat 英式且兼形容词
    "apartment": "公寓；一套房间",
    "flat": "（英式）公寓；平的",
    # 2. 每个人：everyone 略正式
    "everybody": "每个人；大家",
    "everyone": "每个人；人人",
    # 3. 极好：outstanding 另有「未付款/未解决」义
    "fantastic": "极好的；（口语）棒极了",
    "outstanding": "杰出的；未解决的",
    # 4. 花园 / 院子：yard 是美式「院子」
    "garden": "花园；菜园",
    "yard": "院子；庭院（美式）",
    # 5. 问候：welcome 的核心是「欢迎」不是「你好」
    "hello": "你好；喂",
    "welcome": "欢迎；受欢迎的",
    # 6. 无人：nobody 另有「小人物」义
    "no one": "没有人；无人",
    "nobody": "没有人；小人物",
    # 7. 程度副词：quite 英式可表「完全」，somewhat 只到「有点儿」
    "quite": "相当；完全地",
    "somewhat": "有点儿；稍微",
    # 8. 能力：competence 指「胜任某职务的能力」
    "skill": "技能；技巧",
    "competence": "能力；胜任",
    # 9. 某人：somebody 另有「大人物」义
    "somebody": "某人；有人",
    "someone": "某人（略正式）；某人",
    # 10. 关节：这一组的英文定义全被截成 "the joint"，是本次最硬的错
    "ankle": "脚踝；踝",
    "knee": "膝盖；膝关节",
    "elbow": "肘部；手肘",
    "wrist": "手腕；腕关节",
    # 11. 糟糕：awful 更偏「极坏」，nasty 偏「恶劣伤人」
    "awful": "糟糕的；极坏的",
    "nasty": "恶劣的；令人不快的",
    # 12. 罪犯：offender 泛指违法/冒犯者，未必定罪
    "criminal": "罪犯；犯罪的",
    "offender": "违法者；冒犯者",
    # 13. 极好三兄弟：fabulous 源自「寓言般」，super 是「超级」
    "excellent": "优秀的；极好的",
    "fabulous": "极好的；神话般的",
    "super": "超级的；极好的",
    # 14. 卡车：英式 lorry / 美式 truck
    "lorry": "卡车（英式）；货车",
    "truck": "卡车（美式）；货车",
    # 15. 声音大：loud 指音量，noisy 指吵杂
    "loud": "响亮的；大声的",
    "noisy": "吵闹的；嘈杂的",
    # 16. 关系：relation 更常指「关联 / 亲属」
    "relationship": "关系；恋爱关系",
    "relation": "关联；亲属",
    # 17. 运输：transportation 是美式的「运输系统」
    "transport": "运输；交通工具",
    "transportation": "运输系统；运输业",
    # 18. 当…时：whilst 是英式书面变体
    "while": "当…时；然而",
    "whilst": "当…时（英式书面）",
    # 19. 布：fabric 另有「结构」义
    "cloth": "布；布料",
    "fabric": "织物；结构",
    # 20. 人们：humanity 是「人类 / 人性」
    "folk": "人们；民间的",
    "humanity": "人类；人性",
    # 21. 明显：apparent 有「表面上的」这一层，恰好与 obvious 相反
    "obvious": "明显的；显而易见的",
    "apparent": "表面上的；明显的",
    # 22. 完全：五个副词各有搭配偏好，释义必须能分开
    "perfectly": "完全地；完美地",
    "totally": "完全；彻底地",
    "fully": "充分地；完全地",
    "utterly": "极其；彻底地",
    "wholly": "完全；全部地",
    # 23. 指控：accused 是名词「被告」
    "accuse": "指控；控告",
    "accused": "被告；被指控的",
    # 24. 发言人：spokesman 特指男性
    "spokesman": "男发言人",
    "spokesperson": "发言人（不分性别）",
    # 25. 足够：sufficiently 是副词
    # sufficiently 已不在词表里（官方表只有 sufficient）——脚本此前因此直接退出，
    # 与「脚本是数据血缘的一部分」这件事一起漂移了。留一条注释而不是删掉整组的理由。
    "sufficient": "足够的；充分的",
    # 26. 残暴：brutal 偏「残忍」，vicious 偏「恶毒 / 凶猛」
    "brutal": "残忍的；野蛮的",
    "vicious": "恶毒的；凶猛的",
    # 附：不属于上面任何一组，但同属「释义指向了别的词」的硬错
    "him": "他（宾格）；祂（指上帝）",
    # ── 第二轮：释义进列表之后逐条过出来的硬错 ─────────────────────
    # 判据统一是「这个词在牛津词表里的主力义 + 对学习者有没有用」。
    # 凡第二义与第一义近义重复、或指向牛津里对初学者无用的冷僻义，都改掉。

    # 27. justice：与 fairness 撞车，且 justice 的核心是「正义 / 司法」
    "justice": "正义；司法",
    # 28. sensitive：原文写成「体贴的」（那是 considerate），是错译
    "sensitive": "敏感的；易受影响的",
    # 29. carbon：carbon 不等于二氧化碳，第二义是化学式简称的误植
    "carbon": "碳",
    # 30. per cent：「在各方面」是牛津该词条第 2 义 "in every way" 的直译，
    #     与「百分比」毫无关系；只留主力义
    "per cent": "百分之…",
    # 31. 不定代词：anyone / anything 的括号前注在行里太吵，且「某人」是误译
    "anyone": "任何人",
    "anything": "任何事物",
    "any": "任何；一些",
    # 32. no / not：原来完全同句，看不出区别。no 是否定回答 + 限定词，
    #     not 是副词
    "no": "不；没有（表否定）",
    "not": "不；并非",
    # 33. much：与 many 区分（much 只接不可数）
    "much": "许多（不可数）",
    # 34. state / like / form / free / serve / should / well：第二义与第一义同句，
    #     或漏掉了真正的主力义
    "state": "状态；状况",
    "like": "像；喜欢",
    "form": "形式；表格",
    "free": "空闲的；免费的",
    "serve": "服务；供应（食物）",
    "should": "应该；应当",
    "well": "好；顺利地",
    # 35. 一词多义但只给了冷僻义的
    "bank": "银行；河岸",
    "capital": "首都；资本",
    "board": "木板；董事会",
    "get": "得到；获得",
    "iron": "铁；熨斗",
    "mine": "我的（东西）；矿",
    "own": "自己的；拥有",
    "deal": "交易；协议",
    "index": "索引；指数",
    "cycle": "自行车；循环",
    # 36. 第二义是牛津收录但对 A1 学习者无用的专名 / 冷门用法
    "TV": "电视",
    "university": "大学",
    "Friday": "星期五",
    "eight": "八",
    "airport": "机场",
    "euro": "欧元",
    "empire": "帝国",
    "miner": "矿工",
    "lord": "贵族；勋爵",
    "breast": "胸部；乳房",
    "bedroom": "卧室",
    "nod": "点头",
    # 37. 短语：all right 的主力义是「还好 / 没问题」，any more 是「不再」
    "all right": "还好；没问题",
    "any more": "不再；再也（不）",
    # 38. activity：括号嵌套（活动（娱乐）；行动）在行里读不出来
    "activity": "活动；行动",
    # 39. speak：与 conversation 同句，且漏掉「说某种语言」
    "speak": "说话；讲（某种语言）",
}


def read_rows(path):
    """把 data/X.js 读成 JS 数组（用 node 求值，保证与运行时同一份）"""
    code = f'''
const fs=require("fs"),vm=require("vm");
const sb={{window:{{}}}};vm.createContext(sb);
vm.runInContext(fs.readFileSync({json.dumps(path)},"utf8"),sb);
const L=Object.keys(sb.window.OX)[0];
console.log(JSON.stringify(sb.window.OX[L]));
'''
    res = subprocess.run(["node", "-e", code], capture_output=True, text=True)
    if res.returncode != 0:
        sys.exit(f"读取 {path} 失败：{res.stderr[:300]}")
    return json.loads(res.stdout)


def write_rows(path, rows, header):
    body = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    with open(path, "w", encoding="utf-8") as f:
        f.write(header + "\nwindow.OX = window.OX || {};\n")
        level = os.path.basename(path).split(".")[0]
        f.write(f"window.OX.{level} = {body};\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    apply = args.apply and not args.dry_run

    seen = set()
    changed_total = 0
    for L in LEVELS:
        path = os.path.join(ROOT, "data", f"{L}.js")
        with open(path, encoding="utf-8") as f:
            header = f.readline().rstrip("\n")
        rows = read_rows(path)
        changed = []
        for r in rows:
            w = str(r[0]).strip()
            if w not in FIX:
                continue
            seen.add(w)
            if str(r[2]).strip() != FIX[w]:
                changed.append((w, r[2], FIX[w]))
                r[2] = FIX[w]
        if changed:
            changed_total += len(changed)
            print(f"{L}: {len(changed)} 条")
            for w, old, new in changed:
                print(f"   {w:14} {old[:24]:26} → {new}")
            if apply:
                write_rows(path, rows, header)
        else:
            print(f"{L}: 无变化")

    missing = sorted(set(FIX) - seen)
    if missing:
        sys.exit(f"\n词表里找不到这些词，检查拼写：{', '.join(missing)}")

    print(f"\n合计 {changed_total} 条{'（已写入）' if apply else '（dry-run，未写入）'}")


if __name__ == "__main__":
    main()
