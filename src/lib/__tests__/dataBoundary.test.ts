import { describe, expect, it } from "vitest";
// @ts-expect-error - 脚本是 .mjs，没有类型声明；这里只需要它读产物的两个函数
import { readBuiltRows } from "../../../scripts/build-data.mjs";
// @ts-expect-error - 同上
import { readBuiltSentences } from "../../../scripts/build-sentences.mjs";
// @ts-expect-error - 同上
import { readBuiltPhrases } from "../../../scripts/build-phrases.mjs";
import { PHRASE_KINDS } from "../phrases";
import { sentenceKey } from "../sentences";

/**
 * 三栏边界的结构审计。
 *
 * ## 为什么要有这个测试
 *
 * 「单词就是单词、短句就是短句、词组就是词组」是这个应用的数据契约，
 * 但它**没有任何一处代码在强制**：三份数据由三个独立的导入脚本产出，
 * 谁都不会检查另一份。历史上真实发生过这些破边界的事：
 *
 *   · 词表里混进 11 条含空格的多词条目（`because of` / `have to`）
 *   · 词组栏里混进 14 条单词语义条目（`oversleep` / `whereas`）
 *   · 词组栏里混进 8 条能独立成句的寒暄语（`How are you?`）
 *   · 短句主键只有三段，导致 656 行「同分片同英文不同单元」共享一个键
 *
 * 每一条都是靠人工审计发现的，而人工审计跑一次就过去了。这个测试把那套
 * 审计固化下来：以后任何一次数据更新只要破了边界，`npm test` 就会红。
 *
 * ## 断言只查结构，不查内容
 *
 * 「有多少条」会随语料更新变，写死就是每改一次数据红一次。所以这里断言的是
 * **关系**：有没有空格、前缀是否可区分、主键是否唯一。这些是契约，
 * 不会因为加了 100 条新词组而失效。
 */

const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;

type RawWord = [string, number, string, string];
type RawPhrase = [string, string, string, string, string, string];
type Sentence = { en: string; zh: string; unit: string; chunk: string };

const WORD_ROWS: Record<string, RawWord[]> = Object.fromEntries(
  LEVELS.map((level) => [level, readBuiltRows(level) as RawWord[]]),
);
const WORDS: string[] = LEVELS.flatMap((level) => WORD_ROWS[level]!.map((row) => row[0]));
const PHRASES = readBuiltPhrases() as RawPhrase[];

/*
 * 短句从 `src/data/sentences/` 读，走 `build-sentences.mjs` 导出的读取器 ——
 * 与另外两条链（`readBuiltRows` / `readBuiltPhrases`）对称。
 *
 * 不在测试里直接 `readFileSync`：tsconfig 的 `types` 只有 `vite/client`，
 * 没有 Node 类型，直接引 `node:fs` 会让 `tsc --noEmit` 失败。
 */
const SENT_READ = readBuiltSentences() as {
  manifest: { id: string }[];
  chunks: Record<string, [string, string, string][]>;
};
const MANIFEST = SENT_READ.manifest;
const SENTENCES: Sentence[] = MANIFEST.flatMap((chunk) =>
  (SENT_READ.chunks[chunk.id] ?? []).map(([en, zh, unit]) => ({ en, zh, unit, chunk: chunk.id })),
);

/** 去首尾标点与小写，用于跨栏比较（`Thank you.` 与 `thank you` 视为同一串） */
const loose = (text: string) =>
  String(text).toLowerCase().replace(/^[^a-z]+|[^a-z']+$/g, "").replace(/\s+/g, " ").trim();

describe("三栏边界", () => {
  it("三份数据都读到了内容", () => {
    expect(WORDS.length).toBeGreaterThan(4000);
    expect(PHRASES.length).toBeGreaterThan(4000);
    expect(SENTENCES.length).toBeGreaterThan(10000);
  });

  /*
   * 单词栏 = 单词。唯一的例外是 `a, an` —— 它是冠词的两个书写变体并列，
   * 不是词组。这条从词表存在起就成立，用它当白名单比放宽规则安全。
   */
  it("单词栏里只有 a, an 含空格", () => {
    const withSpace = WORDS.filter((word) => /\s/.test(word));
    expect(withSpace).toEqual(["a, an"]);
  });

  /* 词组栏 = 至少两个词。单条单词是本项目历史上最常出现的污染 */
  it("词组栏里每一条都含空格", () => {
    const singles = PHRASES.filter(([en]) => !/\s/.test(en)).map(([en]) => en);
    expect(singles).toEqual([]);
  });

  /*
   * 跨栏撞名：单词与词组不该有同一个词头。
   *
   * 注意比较用的是精确串（不去标点）—— `have to` 这种在词表里已经不存在了，
   * 如果哪天它回来，这条会立刻发现。
   */
  it("单词栏与词组栏没有同名条目", () => {
    const words = new Set(WORDS.map((word) => word.toLowerCase()));
    const dup = PHRASES.filter(([en]) => words.has(en.toLowerCase())).map(([en]) => en);
    expect(dup).toEqual([]);
  });

  /*
   * 主键必须三栏互不冲突。
   *
   * 这是「勾了 A 会不会连带勾上 B」的唯一判据。三套前缀是
   * `板块|单词` / `PHRASE|词组` / `SENT|分片|单元|英文`。
   */
  it("三栏主键没有任何冲突", () => {
    const keys: string[] = [
      ...LEVELS.flatMap((level) => WORD_ROWS[level]!.map((row) => `${level}|${row[0]}`)),
      ...PHRASES.map(([en]) => `PHRASE|${en}`),
      ...SENTENCES.map((row) => sentenceKey(row.chunk, row.unit, row.en)),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  /*
   * 短句主键必须唯一 —— 这条守的是 2026-12 修的那个 bug：
   * 主键只有三段时，656 行「同分片同英文不同单元」共享一个键，
   * 勾一句会连带把另外几段里同一个句子标成已掌握。
   */
  it("短句主键唯一（同分片同英文不同单元也算两条）", () => {
    const keys = SENTENCES.map((row) => sentenceKey(row.chunk, row.unit, row.en));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("短句里确实存在「同分片同英文但不同单元」的合法副本", () => {
    // 不是断言它「应该有」，而是确认测试数据覆盖了那个边界 ——
    // 如果语料哪天真的去重了，这条会红，提示把上面的唯一性测试重新审视。
    const seen = new Map<string, number>();
    for (const row of SENTENCES) {
      const key = `${row.chunk}|${row.en}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const multi = [...seen.values()].filter((n) => n > 1).length;
    expect(multi).toBeGreaterThan(0);
  });

  /*
   * 词组栏里不该有「主语 + 限定动词」的完整句子。
   *
   * 判据是 `keepEntry` 用的 `SENTENCE_HEADS` 那张白名单的反面：带空位的
   * 框架（`How about…?`）与 it/there 从句句型不算句子，其余主语开头的
   * 完整主谓结构都算。
   */
  it("词组栏里没有能独立成句的寒暄语", () => {
    const banned = [
      "How are you?",
      "I'm sorry",
      "You're welcome",
      "I don't care",
      "that's it",
      "Oh no!",
      "Come on!",
      "what's more",
    ].map(loose);
    const dup = PHRASES.filter(([en]) => banned.includes(loose(en))).map(([en]) => en);
    expect(dup).toEqual([]);
  });

  /*
   * pattern 的定义是「必须填东西才能用」。带 sb / sth / … 的显然算；
   * 不带字面空位但属于框架的（`have to` / `provided that` / `take care of` /
   * it-there 从句句型）也算 —— 它们都登记在导入脚本的 `FRAME_PATTERNS`
   * 与 `NOMINAL_CLAUSE_PATTERNS` 里。
   *
   * 这条守的是「pattern 里不该混进 chunk」：`because of` 如果被误判成
   * pattern，界面上会给它加一句「空位处填名词」，用户会以为得填东西才能用。
   */
  it("chunk 里没有需要填空的框架", () => {
    const SLOT = /\b(sb|sth)\b|…|\.\.\./;
    const FRAME =
      /^(have (got )?to|used to|ought to|would rather|had better|in order to|in order that|so that|as if|as though|as long as|as soon as|even if|even though|provided that|given that|take care of|take part in|pay attention to|make friends with|responsible for|reach out to|look forward to|get used to|be used to|at the end of|in addition to|owing to)$/i;
    const CLAUSE = /^(it|there)\s+((is|are|was|were)|(should|would|could|can|must|may|might)\s+be)\s.+\b(that|to)$/i;

    const wrong = PHRASES.filter(
      ([en, , , kind]) => kind === "chunk" && (SLOT.test(en) || FRAME.test(en.trim()) || CLAUSE.test(en)),
    ).map(([en]) => en);
    expect(wrong).toEqual([]);
  });

  /* 反过来：pattern 里每一条都得能说出「为什么它需要填空」 */
  it("pattern 里每条都带空位或属于已登记的框架", () => {
    const SLOT = /\b(sb|sth)\b|…|\.\.\./;
    const FRAME =
      /^(have (got )?to|used to|ought to|would rather|had better|in order to|in order that|so that|as if|as though|as long as|as soon as|even if|even though|provided that|given that|take care of|take part in|pay attention to|make friends with|responsible for|reach out to|look forward to|get used to|be used to|at the end of|in addition to|owing to)$/i;
    const CLAUSE = /^(it|there)\s+((is|are|was|were)|(should|would|could|can|must|may|might)\s+be)\s.+\b(that|to)$/i;

    const bad = PHRASES.filter(
      ([en, , , kind]) => kind === "pattern" && !SLOT.test(en) && !FRAME.test(en.trim()) && !CLAUSE.test(en),
    ).map(([en]) => en);
    expect(bad).toEqual([]);
  });

  it("kind 只有五个合法值", () => {
    const kinds = new Set(PHRASES.map(([, , , kind]) => kind));
    for (const kind of kinds) expect(PHRASE_KINDS).toContain(kind);
  });
});
