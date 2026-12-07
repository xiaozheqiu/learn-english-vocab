#!/usr/bin/env node
/**
 * 词表口径统计：把三层数字一次算清，供 docs/vocab-tally.md 与人工核对使用。
 *
 *   node scripts/stats-vocab.mjs            # 打印全部统计
 *   node scripts/stats-vocab.mjs --md       # 输出可直接贴进文档的 Markdown 表
 *
 * ## 为什么要有这个脚本
 *
 * 这些数字被问过两次「为什么和我记的不一样」，两次都是因为口算/记忆里的旧值
 * 混进了回答。凡是要出现在文档、关于页、回答里的计数，都必须能一条命令复算，
 * 否则过一周就没人知道哪个是对的。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUCKETS = ["A1", "A2", "B1", "B2", "C1"];

const readJson = (p) => JSON.parse(readFileSync(path.join(ROOT, p), "utf8"));

const families = readJson("data/oxford/word-families.json");
const official = readJson("data/oxford/official-lists.json");

/**
 * 产物 `src/data/*.json` 是 `[单词, 词形数, 释义, 词性]`，四列都要读。
 *
 * 这里仍然保留产物列推断源文件的断言，因为错位一旦发生是静默的：脚本原来按
 * `[单词, 词性, 词形数]` 读，`row[1]` 拿到词形数、`row[2]` 是 undefined，于是
 * 「有词族的条目」永远统计成 0，文档里的数字全错还没人发现。列数或类型一变，
 * 这里必须当场炸。
 */
const entries = [];
for (const bucket of BUCKETS) {
  for (const row of readJson(`src/data/${bucket}.json`)) {
    if (row.length !== 4) throw new Error(`${bucket}.json 的行不是四列：${JSON.stringify(row)}`);
    if (typeof row[1] !== "number" || typeof row[3] !== "string") {
      throw new Error(`${bucket}.json 的列类型不对：${JSON.stringify(row)}`);
    }
    entries.push({
      bucket,
      word: row[0],
      familySize: row[1],
      gloss: row[2],
      pos: row[3],
    });
  }
}

/** 词性串 → 归一化大类集合（与 src/lib/listView.ts 的 POS_ALIASES 同一套口径） */
const CANON = {
  n: "n",
  v: "v",
  adj: "adj",
  adv: "adv",
  pron: "pron",
  prep: "prep",
  det: "det",
  conj: "conj",
  number: "number",
  exclam: "exclam",
  "modal v": "modal v",
  "auxiliary v": "auxiliary v",
  "indefinite article": "article",
  "definite article": "article",
  "infinitive marker": "infinitive marker",
};
function posTags(pos) {
  const tags = new Set();
  for (const raw of String(pos).split(/[,/]/)) {
    const key = raw
      .trim()
      .replace(/\(.*\)/, "")
      .replace(/\.+$/, "")
      .trim()
      .toLowerCase();
    if (key) tags.add(CANON[key] ?? key);
  }
  return tags;
}

const entryWords = new Set(entries.map((e) => e.word));

// ── 词形池 ────────────────────────────────────────────────────
const inflSet = new Set();
const derSet = new Set();
let inflAccum = 0;
let derAccum = 0;
for (const value of Object.values(families)) {
  for (const f of value.i ?? []) {
    inflSet.add(f);
    inflAccum += 1;
  }
  for (const f of value.d ?? []) {
    derSet.add(f);
    derAccum += 1;
  }
}
const formSet = new Set([...inflSet, ...derSet]);
const extraForms = new Set([...formSet].filter((f) => !entryWords.has(f)));

// ── 按板块 ────────────────────────────────────────────────────
const perBucket = BUCKETS.map((bucket) => {
  const rows = entries.filter((e) => e.bucket === bucket);
  let infl = 0;
  let der = 0;
  for (const r of rows) {
    const v = families[r.word];
    if (!v) continue;
    infl += (v.i ?? []).length;
    der += (v.d ?? []).length;
  }
  const seen = new Set();
  for (const r of rows) {
    const v = families[r.word];
    if (!v) continue;
    for (const f of [...(v.i ?? []), ...(v.d ?? [])]) if (!entryWords.has(f)) seen.add(f);
  }
  const withFamily = rows.filter((r) => r.familySize > 0).length;
  return {
    bucket,
    entries: rows.length,
    withFamily,
    withoutFamily: rows.length - withFamily,
    infl,
    der,
    clickable: rows.length + seen.size,
  };
});

// ── 词族构成 ──────────────────────────────────────────────────
let onlyInfl = 0;
let onlyDer = 0;
let bothFam = 0;
let noneFam = 0;
const sizeDist = new Map();
for (const e of entries) {
  const v = families[e.word];
  const hasI = Boolean(v?.i?.length);
  const hasD = Boolean(v?.d?.length);
  if (hasI && hasD) bothFam += 1;
  else if (hasI) onlyInfl += 1;
  else if (hasD) onlyDer += 1;
  else noneFam += 1;
  sizeDist.set(e.familySize, (sizeDist.get(e.familySize) ?? 0) + 1);
}

/** 无词形条目按词性归类。判据是「有没有可屈折的词性」，不是具体是哪一个。 */
function noFamilyCategory(entry) {
  const tags = posTags(entry.pos);
  if (tags.has("v")) return "含动词";
  if (tags.has("n")) return "含名词";
  if (tags.has("adj")) return "含形容词";
  if (tags.has("adv")) return "含副词";
  return "纯虚词";
}
const noFamily = entries.filter((e) => e.familySize === 0);
const noFamilyByPos = {};
for (const e of noFamily) {
  const key = noFamilyCategory(e);
  noFamilyByPos[key] = (noFamilyByPos[key] ?? 0) + 1;
}

// ── 官方表 / 词性 / 首字母 ─────────────────────────────────────
const membership = new Map(official.map((e) => [e.w, e.in]));
const officialCount = { only3000: 0, only5000: 0, both: 0 };
for (const e of entries) {
  const lists = membership.get(e.word) ?? "";
  if (lists.includes("3") && lists.includes("5")) officialCount.both += 1;
  else if (lists.includes("3")) officialCount.only3000 += 1;
  else if (lists.includes("5")) officialCount.only5000 += 1;
}

const posCount = {};
let multiPos = 0;
for (const e of entries) {
  const tags = posTags(e.pos);
  if (tags.size > 1) multiPos += 1;
  for (const tag of tags) posCount[tag] = (posCount[tag] ?? 0) + 1;
}

const initialCount = {};
for (const e of entries) {
  const c = e.word[0].toLowerCase();
  initialCount[c] = (initialCount[c] ?? 0) + 1;
}

// ── 释义 ─────────────────────────────────────────────────────
/*
 * 释义质量的可复算指标。
 *
 * 释义现在印在每一行上，所以「它有多少条是重复的 / 多义的」必须能一条命令算出来，
 * 否则讨论「要不要收窄」时又只能靠抽样目测。
 */
const glossList = entries.map((e) => e.gloss);
const byGloss = new Map();
for (const e of entries) {
  const list = byGloss.get(e.gloss) ?? [];
  list.push(e.word);
  byGloss.set(e.gloss, list);
}
const collisionGroups = [...byGloss.values()].filter(
  (words) => new Set(words.map((w) => w.toLowerCase())).size > 1,
);
const senseCount = (gloss) => gloss.split("；").filter((s) => s.trim()).length;

const gloss = {
  /** 释义为空的条目（构建期已经拦过，这里只作交叉验证） */
  empty: glossList.filter((g) => !g.trim()).length,
  /** 单义 / 双义的条目数 */
  senseCounts: {
    one: glossList.filter((g) => senseCount(g) === 1).length,
    two: glossList.filter((g) => senseCount(g) === 2).length,
  },
  avgLength: Number((glossList.reduce((s, g) => s + g.length, 0) / glossList.length).toFixed(1)),
  maxLength: Math.max(...glossList.map((g) => g.length)),
  /** 两个不同词共用同一句释义的组数（真同义词居多，不该硬造区分） */
  collisionGroups: collisionGroups.length,
  collisionEntries: collisionGroups.reduce((n, words) => n + words.length, 0),
};

const result = {
  entries: entries.length,
  gloss,
  perBucket,
  families: {
    heads: Object.keys(families).length,
    withFamily: entries.filter((e) => e.familySize > 0).length,
    withoutFamily: entries.filter((e) => e.familySize === 0).length,
  },
  forms: {
    inflectionDistinct: inflSet.size,
    derivationDistinct: derSet.size,
    distinct: formSet.size,
    extra: extraForms.size,
    clickable: entries.length + extraForms.size,
    inflectionAccumulated: inflAccum,
    derivationAccumulated: derAccum,
  },
  composition: { onlyInfl, onlyDer, bothFam, noneFam },
  sizeDist: [...sizeDist.entries()].sort((a, b) => a[0] - b[0]),
  noFamilyByPos,
  official: officialCount,
  pos: Object.entries(posCount).sort((a, b) => b[1] - a[1]),
  multiPos,
  initials: Object.entries(initialCount).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
};

console.log(JSON.stringify(result, null, 2));

const sumClickable = perBucket.reduce((s, b) => s + b.clickable, 0);
console.error(
  `\n自检：逐板块相加 ${sumClickable}，全局 ${result.forms.clickable}，` +
    `差 ${sumClickable - result.forms.clickable}（跨板块重复的词形）`,
);
/*
 * 条数是「官方词头数 − 多词条目数」。
 *
 * 4955 是牛津官方 PDF 解析出的词头总数，其中 11 条含空格（because of / have to /
 * ice cream …）2026-12 起归词组栏（`data/phrases/extra.js` 的注释里有完整说明），
 * 所以词表条目是 4944。这里不写死 4944：官方清单若再更新（增删词头），
 * 断言仍然成立，只有「多词条目的条数」会随着人手动的那几条变。
 */
const OFFICIAL_HEADS = official.length;
const MULTIWORD = 11;
if (result.entries !== OFFICIAL_HEADS - MULTIWORD)
  console.error(
    `注意：条目数 ${result.entries} ≠ 官方 ${OFFICIAL_HEADS} − 多词 ${MULTIWORD}，` +
      `文档里的数字需要同步（多词条目的条数在 data/phrases/extra.js 里）`,
  );
