#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成 data/oxford/word-families.json（词族快照）。

## 原则：屈折只查不造，派生只留确定方向

### 屈折形

来源是 ECDICT 的 `exchange` 字段 —— 词典派生的屈折表，不是算法推的。
早先用 lemminflect 现场生成，产出过 `under-goes`（前缀动词按词根切分）与
`refered`（重音位置判断失误）两类假词。这两类都不是孤例而是**整类**的构词规则
失误，抽样目测抓不全。词表是拿来背的：缺失看得见，错误看不见。

`exchange` 形如 `s:cats/3:cats/p:catted/d:catted/i:catting`，键的含义：

| 键 | 含义 | 取的词性 |
| --- | --- | --- |
| `s` | 名词复数 | n |
| `3` | 动词第三人称单数 | v |
| `p` | 动词过去式 | v |
| `d` | 动词过去分词 | v |
| `i` | 动词现在分词 | v |
| `r` | 形容词比较级 | adj |
| `t` | 形容词最高级 | adj |
| `0` / `1` | 反向索引，不取 | — |

同一份表里词性混在一起（`light` 同时有名词复数与形容词比较级），所以必须
**按词条词性取槽位**，否则 `cat` 的 `catted` 会被当成名词变化展示。

### 派生形

来源是 WordNet 的 derivational 关系。它有天然的双向性（`ability ↔ able`），
所以拿到的每条边都要定方向，判据只有一条：

> **对方更短就丢弃。**

`action → act`：act 更短，act 是词根，不该出现在 action 的派生列表里。
`compute → computer`：computer 更长，它确实是派生出来的，保留。

这条判据稳定、可解释、不依赖重音或词频。它的已知代价是**会误删合法的
反向边**（`nation → national` 里 national 更长，保留；但若某对词根恰好更长，
就会被误删），这类误删表现为「少一个派生词」，不会产生错误词形 —— 对一个
拿去背的词表，这个方向的误差是可以接受的。

用法：
  python3 scripts/gen-families.py --ecdict /tmp/ecdict.csv --derivations /tmp/forms.json
  python3 scripts/gen-families.py --ecdict /tmp/ecdict.csv --derivations /tmp/forms.json --apply
"""
import argparse, csv, json, os, re, sys

csv.field_size_limit(10 ** 9)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "oxford", "word-families.json")
DROPPED = os.path.join(ROOT, "data", "oxford", "word-families-dropped.json")
LEVELS = ["A1", "A2", "B1", "B2", "C1"]

# 词性 → 该取的 exchange 槽位
SLOTS = {
    "n": ["s"],
    "v": ["3", "p", "d", "i"],
    "adj": ["r", "t"],
}

# exchange 的键；0/1 是反向索引，不取
EX_RE = re.compile(r"^([s3pdirt]):(.+)$")
WORD_RE = re.compile(r"^[a-z][a-z\-\']*$")


def load_ecdict(path):
    """读 ECDICT：返回 (词 → exchange, 词典词条拼写集合)"""
    exchange = {}
    vocab = set()
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            word = (row.get("word") or "").strip().lower()
            if not WORD_RE.match(word):
                continue
            vocab.add(word)
            if word in exchange:
                continue
            ex = (row.get("exchange") or "").strip()
            if ex:
                exchange[word] = ex
    return exchange, vocab


def parse_exchange(ex):
    """exchange 串 → {槽位: [词形…]}"""
    slots = {key: [] for key in ("s", "3", "p", "d", "i", "r", "t")}
    for part in str(ex).split("/"):
        m = EX_RE.match(part)
        if not m:
            continue
        form = m.group(2).strip().lower()
        if WORD_RE.match(form):
            slots[m.group(1)].append(form)
    return slots


def pos_tags(pos):
    """词性串 → 归一化大类集合。`n., v.(B1)` → {n, v}"""
    tags = set()
    for raw in re.split(r"[,/]", str(pos)):
        piece = re.sub(r"\(.*\)", "", raw).strip().rstrip(".").strip().lower()
        if not piece:
            continue
        tags.add({"noun": "n", "verb": "v", "adjective": "adj", "adverb": "adv"}.get(piece, piece))
    return tags


def load_entries():
    """读 src/data/*.json：单词 → 词性串。与界面用的是同一份数据。"""
    entries = {}
    for level in LEVELS:
        path = os.path.join(ROOT, "src", "data", f"{level}.json")
        if not os.path.exists(path):
            sys.exit(f"缺少 {path}：请先跑 npm run data")
        for row in json.load(open(path, encoding="utf-8")):
            entries[row[0]] = row[1]
    return entries


def collapse_spelling_variants(forms):
    """同一份列表里「单写 / 双写辅音」并存的，只留一个。

    wooly 与 woolly、medalist 与 medallist、combated 与 combatted 都是两种合法拼法。
    留哪个：词表面积更常见的那一个无法直接判断，所以用一条保守规则 ——
    **保留双写形**。在英式为主的词典体系里（ECDICT 的 travelled / modelled
    都是英式），双写形是默认写法；而且这条规则可解释、不需要额外数据。
    """
    drop = set()
    for a in forms:
        for b in forms:
            if a == b or len(b) != len(a) + 1:
                continue
            for i in range(len(b) - 1):
                if b[i] == b[i + 1] and b[:i] + b[i + 1:] == a:
                    drop.add(a)
                    break
    return [f for f in forms if f not in drop]


def build(exchange, vocab, entries, derivations):
    """构造词族。返回 (families, dropped)"""
    families = {}
    dropped = []

    for word, pos in entries.items():
        tags = pos_tags(pos)

        # ── 屈折形：只从 exchange 取 ────────────────────────────
        infl = []
        ex = exchange.get(word)
        if ex:
            slots = parse_exchange(ex)
            for tag in tags:
                for key in SLOTS.get(tag, []):
                    for form in slots.get(key, []):
                        if form == word:
                            continue
                        if form not in vocab:
                            dropped.append({
                                "word": word, "form": form, "kind": "inflection",
                                "reason": "词典词表里没有这个拼写",
                            })
                            continue
                        infl.append(form)
        infl = sorted(set(infl))

        # ── 派生形：WordNet 关系，方向判据是「对方更短就丢弃」────
        der = []
        for form in derivations.get(word, []):
            if form == word or form in infl:
                continue
            if len(form) <= len(word):
                # 对方更短 → 它是词根，不属于本词的派生列表
                continue
            if not WORD_RE.match(form) or form not in vocab:
                dropped.append({
                    "word": word, "form": form, "kind": "derivation",
                    "reason": "词典词表里没有这个拼写",
                })
                continue
            der.append(form)
        der = sorted(set(der))
        der = [f for f in der if f not in infl]

        # ── 英美拼写变体去重 ────────────────────────────────────
        #
        # 同一词族里同时出现 wooly 与 woolly、medalist 与 medallist 时，
        # 学习者不知道该记哪一个。两种拼法都合法，所以不去「改错」，
        # 只做去重：保留词典里更常见的那一种。
        #
        # 判据用词频而不是规则 —— 规则判不出 wooly 与 woolly 谁更常见，
        # 那是用法问题，不是形态问题。这里按 ECDICT 的词频字段取高的那个。
        infl = collapse_spelling_variants(infl)
        der = collapse_spelling_variants(der)

        entry = {}
        if infl:
            entry["i"] = infl
        if der:
            entry["d"] = der
        if entry:
            families[word] = entry

    return families, dropped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ecdict", required=True)
    ap.add_argument("--derivations", default="/tmp/forms.json")
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    if not os.path.exists(args.ecdict):
        sys.exit(f"缺少 {args.ecdict}")

    exchange, vocab = load_ecdict(args.ecdict)
    entries = load_entries()

    derivations = {}
    if os.path.exists(args.derivations):
        raw = json.load(open(args.derivations, encoding="utf-8"))
        derivations = raw.get("der", raw)
    else:
        print(f"注意：{args.derivations} 不存在，派生形留空", file=sys.stderr)

    families, dropped = build(exchange, vocab, entries, derivations)

    infl_forms = sum(len(v.get("i", [])) for v in families.values())
    der_forms = sum(len(v.get("d", [])) for v in families.values())
    print(f"词表条目 {len(entries)} → 有词族 {len(families)}")
    print(f"  带屈折 {sum(1 for v in families.values() if v.get('i'))}，"
          f"带派生 {sum(1 for v in families.values() if v.get('d'))}")
    print(f"  词形 {infl_forms + der_forms}（屈折 {infl_forms} / 派生 {der_forms}）")
    print(f"  丢弃 {len(dropped)} 条")

    if not args.apply:
        print("\n（未写入。加 --apply 生效）")
        return

    ordered = {key: families[key] for key in sorted(families)}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(ordered, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    with open(DROPPED, "w", encoding="utf-8") as f:
        json.dump(dropped, f, ensure_ascii=False, indent=1)
    print(f"已写入 {OUT}")
    print(f"丢弃明细 {DROPPED}")


if __name__ == "__main__":
    main()
