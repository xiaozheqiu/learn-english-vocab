/**
 * 词组：类型、分类规则、数据加载。
 *
 * ## 为什么词组要有自己的类型
 *
 * 它既不是 `Word` 也不是 `Sentence`，三者差在三处结构性的东西上：
 *
 * | | 主键 | 等级 | 一行里有什么 |
 * |---|---|---|---|
 * | 单词 | `A1|abandon` | 五级，主筛选 | 单词 · 词性 · 释义 · 词形 |
 * | 短句 | `SENT|conv-1|Hi.` | 没有（已删） | 英文整句 · 中文整句 · 出处 |
 * | 词组 | `PHRASE|because of` | 五级，但**不分级学** | 词组 · 释义 · 类别 · 例句 |
 *
 * ## 等级：全部 5564 条都有，但它不是主筛选
 *
 * 一开始这里写的是 `level: Level | null` —— 基于「只有牛津那 750 条有 CEFR 标注」
 * 的判断。**那个判断是错的**：查一遍产物就知道，VUI 三本书的 TSV 第 4 列是
 * 逐条等级（搭配 1152 B1 / 720 B2 / 532 C1，短语动词 556/694/301，
 * 习语 1056/480/64），5564 条里没有一条缺等级。
 *
 * 所以 `level: Level` 是必填的，界面上也没有「未分级」这一档。
 *
 * 但它仍然**不是主筛选**，理由与「有没有等级」无关：词组的难度不按 CEFR 排 ——
 * `make a decision` 是 B1、`at the end of the day` 是 B2，而学哪一个取决于
 * 「今天要写什么」，不是「B1 学完了吗」。类别才是那个每条都能回答的维度。
 *
 * ## 词性：5564 条里只有 16 条有
 *
 * 牛津短语表不带词性、VUI 的 TSV 也不带，只有手工补充的那批（`have to` 的
 * `modal v.`、`ice cream` 的 `n.`）写了。所以它**不进表格列** ——
 * 一列 99.7% 是空的，读起来像数据缺了；有值的那 16 条把词性跟在词组后面小字显示。
 */
import type { Level } from "./types";

/**
 * 词组的五种类别。
 *
 * 这五个值不是设计出来的分类学，是**来源自己带的标签**：
 *
 * | kind | 来源 | 例子 | 条数 |
 * |---|---|---|---|
 * | `chunk` | 牛津短语表里不带空位的 | `because of` / `at home` | 349 |
 * | `pattern` | 牛津短语表里带 `sb` / `sth` / `…` 的 | `agree with sb` / `It takes …` | 391 |
 * | `collocation` | English Vocabulary in Use 第 1 卷 | `make a decision` / `heavy rain` | 2380 |
 * | `phrasal` | 同书第 2 卷（短语动词） | `wake up` / `put off` | 989 |
 * | `idiom` | 同书第 3 卷（习语） | `at the end of the day` / `make sense` | 1455 |
 *
 * 前两个是**派生**的（按有没有空位二分），后三个是语料目录自带的 ——
 * 那里一本书就是一个类别，不需要再从内容猜。
 *
 * 条数是 2026-12 拆分后的实测值（`node scripts/stats-phrases.mjs` 可复算）。
 *
 * ## 为什么 chunk 与 pattern 必须分开
 *
 * `because of` 直接接名词就能用；`agree with sb` 得先把 sb 换成具体的人。
 * 混在一栏里，用户看到 `a lot of sth` 会以为「sth 也得背下来」——
 * 这个误解的成本比多一个筛选按钮高得多。分开之后 pattern 那一栏可以
 * 统一提示「方括号处填名词或动词」。
 */
export const PHRASE_KINDS = ["chunk", "pattern", "collocation", "phrasal", "idiom"] as const;
export type PhraseKind = (typeof PHRASE_KINDS)[number];

/**
 * 类别的中文名与一句解释。
 *
 * `hint` 只出现在筛选按钮的 title 上：五个类别名对非英语专业的人不是自明的，
 * 「搭配」和「短语动词」尤其容易混（`make a decision` 是搭配、
 * `wake up` 是短语动词 —— 区别在后者整体像一个动词、能带宾语换位置）。
 * 解释放在 title 里而不是列表里：它是**选之前**要看的，选完就不需要了。
 */
export const PHRASE_KIND_LABELS: Record<PhraseKind, { label: string; hint: string }> = {
  chunk: { label: "固定词组", hint: "整体记、直接就能用，如 because of、at home" },
  pattern: { label: "句型框架", hint: "带空位，要把 sb / sth / … 换成具体内容" },
  collocation: { label: "搭配", hint: "词与词的固定组合，如 make a decision、heavy rain" },
  phrasal: {
    label: "短语动词",
    hint: "动词 + 介词/副词，意思常与动词本身不同，如 wake up、put off",
  },
  idiom: { label: "习语", hint: "字面意思与实际意思不同，如 at the end of the day、make sense" },
};

export function isPhraseKind(value: unknown): value is PhraseKind {
  return typeof value === "string" && (PHRASE_KINDS as readonly string[]).includes(value);
}

/**
 * 一条词组。
 *
 * 五个字段全部来自产物 `src/data/phrases.json` 的同一行 —— 不像词表那样
 * 还要拼词族、也不像短句那样要从 `unit` 里拆主题。词组是最简单的一种：
 * 一行的内容就是它自己。
 */
export interface Phrase {
  /** 主键：`PHRASE|because of` */
  key: string;
  en: string;
  zh: string;
  /** 词性；5564 条里只有 16 条有（见文件头），空串表示没有 */
  pos: string;
  kind: PhraseKind;
  level: Level;
  /** 例句；47% 有（短语动词书与习语书逐条带），空串表示没有 */
  example: string;
}

/** 产物的行形状：`[英文, 中文, 词性, kind, 等级, 例句]` */
export type RawPhrase = [string, string, string, string, string, string];

/**
 * 词组主键。
 *
 * 前缀沿用 `PHRASE|`，不是新起的 `PH|`。理由只有一条：**已经标过掌握的那 11 条
 * 不用迁移**。
 *
 * 旧版词表里有一个「短语栏」，装的是 `because of` / `have to` / `used to` 那 11 条
 * 含空格的多词条目，主键是 `PHRASE|have to`。这一版把它们从词表搬进了词组栏 ——
 * 如果用 `PH|` 前缀，这 11 个标记会全部落空（词表里没有这个词了、词组栏里
 * 也认不出这个 key），用户会看到自己的进度凭空少了一截。
 *
 * 而 `PHRASE|` 现在**不会被别人占用**：词表只剩 A1–C1 五个板块，短语栏已经取消。
 * 于是旧 key 天然就是新 key，一条数据都不用动。
 *
 * 代价是 `keyKind()` 要多认一种前缀 —— 但它本来就是「所有 key 形状判断的
 * 唯一入口」，多一种正是它存在的意义。
 */
export const PHRASE_KEY_PREFIX = "PHRASE|";

/**
 * 词组的板块代号。
 *
 * 只用于**读旧 key**：`A1|have to|modal v.` 换算出来的 `PHRASE|have to` 里那段
 * `PHRASE` 就是它。词组栏自己不用「板块」这个概念（`Phrase` 上只有可空的
 * level，没有 bucket），所以要这个常量而不是一个 `Bucket` 类型成员 ——
 * 往 `Bucket` 里加回 PHRASE 就等于把刚刚拆掉的那一栏又装回去。
 */
export const PHRASE_BUCKET = "PHRASE";

export function phraseKey(en: string): string {
  return `${PHRASE_KEY_PREFIX}${en}`;
}

const LEVEL_SET: ReadonlySet<string> = new Set(["A1", "A2", "B1", "B2", "C1"]);

/**
 * 从产物行建词条。
 *
 * 两处不合规时的降级取向，都是为了「一条脏数据不该让整页白屏」：
 *
 * - kind 不认识 → 落到 `chunk`。分类错的那一条仍能显示、仍能标掌握。
 * - level 不认识 → 落到 `B1`。产物构建时已经校验过等级合法
 *   （见 `scripts/build-phrases.mjs`），所以走到这里说明手改过产物；
 *   给一个合法的中等档比抛错好 —— 排序时它不会跳到最前或最后。
 */
export function buildPhrases(rows: readonly RawPhrase[]): Phrase[] {
  const out: Phrase[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const en = String(row[0] ?? "").trim();
    if (!en) continue;
    const key = phraseKey(en);
    // 产物已经去过重，这里再挡一次：主键重复会让 React 的 key 撞车
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      en,
      zh: String(row[1] ?? "").trim(),
      pos: String(row[2] ?? "").trim(),
      kind: isPhraseKind(row[3]) ? row[3] : "chunk",
      level: LEVEL_SET.has(row[4]) ? (row[4] as Level) : "B1",
      example: String(row[5] ?? "").trim(),
    });
  }
  return out;
}

/* ── 加载 ──────────────────────────────────────────────────────── */

let cache: Phrase[] | null = null;
let pending: Promise<Phrase[]> | null = null;

/**
 * 载入全部词组（幂等）。
 *
 * 一次全下而不是分片：5564 条、376KB（gzip 约 122KB），比「按 kind 切五片
 * 再拼」少四次往返。分片的判据是「单包超过 200KB」，现在离那条线还远
 * （见 scripts/build-phrases.mjs 的文件头）。
 *
 * 拿不到就当空：词组页显示「这一栏还是空的」，词表与短句不受影响 ——
 * 与 `loadSentenceChunk` 的降级取向一致。
 */
export function loadPhrases(): Promise<Phrase[]> {
  if (cache) return Promise.resolve(cache);
  if (pending) return pending;

  pending = (async () => {
    try {
      const mod = (await import("../data/phrases.json")) as unknown as { default: RawPhrase[] };
      cache = buildPhrases(mod.default ?? []);
    } catch {
      cache = [];
    }
    pending = null;
    return cache;
  })();
  return pending;
}

/** 已经载入的词组（同步读；没载入时是空数组） */
export function cachedPhrases(): Phrase[] {
  return cache ?? [];
}

export function isPhrasesLoaded(): boolean {
  return cache !== null;
}
