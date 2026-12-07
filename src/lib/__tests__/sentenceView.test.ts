import { describe, expect, it } from "vitest";
import { buildSentences, sentenceKey, type RawSentence, type Sentence } from "../sentences";
import {
  defaultSentenceView,
  filterSentences,
  orderSentences,
  parseSentenceView,
  sentenceProgress,
  titlesFor,
  topicsFor,
  type SentenceCriteria,
  type SentenceMasteredLookup,
} from "../sentenceView";

/** 假的掌握表：按 key 命中 */
function masteredOf(keys: readonly string[]): SentenceMasteredLookup {
  const set = new Set(keys);
  return { has: (key) => set.has(key) };
}

const RAW: RawSentence[] = [
  ["Where do you live?", "你住哪儿", "日常生活 一 · I Live in Pasadena"],
  ["I live in Pasadena.", "我住在帕萨迪纳", "日常生活 一 · I Live in Pasadena"],
  ["Open a checking account.", "开一个支票账户", "银行 · Opening an Account"],
  ["What's the interest rate?", "利率是多少", "银行 · Opening an Account"],
  ["I'd like to open a savings account.", "我想开一个储蓄账户", "银行 · Savings"],
  ["make a decision", "做决定", "搭配 / 搭配 · Unit 1"],
];

const ROWS: Sentence[] = buildSentences("conv-1", RAW);

const ALL: SentenceCriteria = {
  group: "",
  mode: "all",
  topic: "",
  title: "",
};

describe("句子行", () => {
  /*
   * 主键是 `SENT|分片|单元|英文` 四段。
   *
   * 第三段 unit 是 2026-12 加的：全量 33400 行里有 656 行属于「同分片内
   * 同英文但不同单元」（`Why not?` 在 eslfast-1 里出现在 5 段对话中）。
   * 主键只有三段时，这 656 行共享一个键 —— 勾一句会连带把另外几段的
   * 同一句一起标成已掌握。
   */
  it("主键带分片与单元，不带等级", () => {
    const row = ROWS[0]!;
    expect(row.key).toBe("SENT|conv-1|日常生活 一 · I Live in Pasadena|Where do you live?");
    // 等级变了主键不变：升级语料的等级标注不该让进度丢失
    expect(sentenceKey("conv-1", "日常生活 一 · I Live in Pasadena", "Where do you live?")).toBe(
      row.key,
    );
  });

  it("同一句在不同分片里主键不同", () => {
    expect(sentenceKey("conv-1", "单位", "Hi")).not.toBe(sentenceKey("conv-2", "单位", "Hi"));
  });

  /*
   * 这一条守的是这次修的 bug 本身：同一分片、同一英文、不同单元 ——
   * 语料里真实存在 656 行，它们必须各有各的键。
   */
  it("同一分片内同一句在不同单元里主键不同", () => {
    const a = sentenceKey("eslfast-1", "日常生活 一 · Do You Have a Girlfriend?", "Why not?");
    const b = sentenceKey("eslfast-1", "约会交友 · Ask Her Out", "Why not?");
    expect(a).not.toBe(b);
  });

  /*
   * 等级已经从短句里删掉了。
   *
   * 这条守的是「它真的没了」：`Sentence` 上没有 level 字段，
   * 三元组里也不再有第四格。删掉的理由见 lib/sentences.ts 的 Sentence 注释。
   */
  it("行里没有等级字段", () => {
    const [row] = buildSentences("x", [["Hi", "嗨", "u"]]);
    expect(row).not.toHaveProperty("level");
    expect(Object.keys(row!).sort()).toEqual([
      "chunk",
      "en",
      "key",
      "title",
      "topic",
      "unit",
      "zh",
    ]);
  });
});

describe("短句筛选", () => {
  it("默认不过滤", () => {
    expect(filterSentences(ROWS, ALL, masteredOf([]))).toHaveLength(6);
  });

  it("按主题筛（unit 的第一段）", () => {
    const rows = filterSentences(ROWS, { ...ALL, topic: "银行" }, masteredOf([]));
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.topic === "银行")).toBe(true);
  });

  it("按单元筛（unit 的第二段）只出那一段的句子", () => {
    const rows = filterSentences(
      ROWS,
      { ...ALL, topic: "银行", title: "Opening an Account" },
      masteredOf([]),
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.title === "Opening an Account")).toBe(true);
  });

  it("主题与单元是两级，单元比主题更窄", () => {
    const byTopic = filterSentences(ROWS, { ...ALL, topic: "银行" }, masteredOf([]));
    const byTitle = filterSentences(
      ROWS,
      { ...ALL, topic: "银行", title: "Savings" },
      masteredOf([]),
    );
    expect(byTitle.length).toBeLessThan(byTopic.length);
    expect(byTitle).toHaveLength(1);
    expect(byTitle[0]!.en).toBe("I'd like to open a savings account.");
  });

  it("主题与掌握状态叠加", () => {
    const bank = ROWS.filter((row) => row.topic === "银行");
    const rows = filterSentences(
      ROWS,
      { ...ALL, topic: "银行", mode: "done" },
      masteredOf([bank[0]!.key]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.key).toBe(bank[0]!.key);
  });

  /*
   * 关键字搜索已经删掉了。
   *
   * 它不只是「用不上」：搜索必须跨全库才能答得准，而短句是按主题分片
   * 按需加载的 —— 于是它是唯一还能把 34 片 / 39701 条全部拉下来的路径，
   * 直接推翻了「界面上最大加载量就是一个主题那一片」这条约束。
   * 筛选能到「来源 → 主题 → 单元」，最深的单元只有十几条，够用了。
   *
   * 这条断言查的是「它真的没了」：criteria 上没有 query 维度，
   * 传进去也不会过滤。
   */
  it("没有关键字搜索这一维", () => {
    expect(ALL).not.toHaveProperty("query");
    expect(filterSentences(ROWS, ALL, masteredOf([]))).toHaveLength(6);
  });

  it("按掌握状态筛", () => {
    const done = filterSentences(
      ROWS,
      { ...ALL, mode: "done" },
      masteredOf([ROWS[0]!.key, ROWS[2]!.key]),
    );
    expect(done).toHaveLength(2);
    const todo = filterSentences(
      ROWS,
      { ...ALL, mode: "todo" },
      masteredOf([ROWS[0]!.key, ROWS[2]!.key]),
    );
    expect(todo).toHaveLength(4);
  });

  it("按来源组筛，组匹配所有同名分片", () => {
    const rows = filterSentences(ROWS, { ...ALL, group: "conv" }, masteredOf([]));
    expect(rows).toHaveLength(6);
    const none = filterSentences(ROWS, { ...ALL, group: "reading" }, masteredOf([]));
    expect(none).toHaveLength(0);
  });
});

describe("短句排序", () => {
  it("原序不动输入", () => {
    const before = ROWS.map((row) => row.key);
    expect(orderSentences(ROWS, "default", 0).map((row) => row.key)).toEqual(before);
    expect(ROWS.map((row) => row.key)).toEqual(before);
  });

  it("同一种子给出稳定顺序", () => {
    const a = orderSentences(ROWS, "random", 42).map((row) => row.key);
    const b = orderSentences(ROWS, "random", 42).map((row) => row.key);
    expect(a).toEqual(b);
    expect(a.slice().sort()).toEqual(ROWS.map((row) => row.key).sort());
  });

  it("换种子换顺序（不同种子不该总给出同一排列）", () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const layouts = new Set(
      seeds.map((seed) =>
        orderSentences(ROWS, "random", seed)
          .map((row) => row.key)
          .join("|"),
      ),
    );
    expect(layouts.size).toBeGreaterThan(1);
  });
});

describe("短句进度", () => {
  it("空范围（搜索态）时算全部已加载行", () => {
    const progress = sentenceProgress(ROWS, { group: "", topic: "" }, masteredOf([ROWS[0]!.key]));
    expect(progress.total).toBe(6);
    expect(progress.mastered).toBe(1);
  });

  /*
   * 分母按**主题**算，不按来源组。
   *
   * 加载粒度已经从「一组」下沉到「一个主题」，所以进度分母必须跟着走 ——
   * 「已掌握 0 / 16889」（整组）不再是用户能一次翻完的范围。
   */
  it("按主题算时只数该主题", () => {
    // ROWS 里「银行」有 3 条、「日常生活 一」2 条、「搭配 / 搭配」1 条
    expect(sentenceProgress(ROWS, { group: "", topic: "银行" }, masteredOf([])).total).toBe(3);
    expect(sentenceProgress(ROWS, { group: "", topic: "日常生活 一" }, masteredOf([])).total).toBe(
      2,
    );
  });

  it("主题与已掌握的交叉", () => {
    const bank = ROWS.filter((row) => row.topic === "银行");
    const progress = sentenceProgress(
      ROWS,
      { group: "", topic: "银行" },
      masteredOf([bank[0]!.key, bank[1]!.key]),
    );
    expect(progress.total).toBe(3);
    expect(progress.mastered).toBe(2);
  });

  /*
   * 组必须一起参与收窄。
   *
   * 主题名**跨组会重名**：`饮食` / `餐厅` / `购物` / `旅行` / `投票选举` 同时在
   * 「日常对话」与「场景会话」，`Book 1` / `Book 2` 同时在「功能会话」与
   * 「英语900句」。只按主题算的话，选「日常对话 → 饮食」的分母会把会话组
   * 那 737 条也算进来 —— 界面上就是「列表 132 条，进度说 869」。
   */
  it("同名主题按组隔离", () => {
    const rows = [
      ...buildSentences("a-1", [["Eat well.", "好好吃", "饮食 · 一"]]),
      ...buildSentences("b-1", [
        ["Order now.", "现在点", "饮食 · 二"],
        ["More soup.", "再来点汤", "饮食 · 二"],
      ]),
    ];
    expect(sentenceProgress(rows, { group: "a", topic: "饮食" }, masteredOf([])).total).toBe(1);
    expect(sentenceProgress(rows, { group: "b", topic: "饮食" }, masteredOf([])).total).toBe(2);
  });

  it("空集不产生 NaN", () => {
    const progress = sentenceProgress([], { group: "", topic: "" }, masteredOf([]));
    expect(progress.total).toBe(0);
    expect(progress.ratio).toBe(0);
  });
});

describe("主题列表", () => {
  it("随组与等级收敛", () => {
    expect(topicsFor(ROWS, ALL)).toEqual(
      ["日常生活 一", "搭配 / 搭配", "银行"].sort((a, b) => a.localeCompare(b, "zh")),
    );
    expect(topicsFor(ROWS, { ...ALL, group: "conv-1" })).toEqual(
      ["日常生活 一", "搭配 / 搭配", "银行"].sort((a, b) => a.localeCompare(b, "zh")),
    );
  });

  it("unit 没有分隔符时整串当主题、单元留空", () => {
    const [row] = buildSentences("x", [["a few", "几个", "Oxford Phrase List A1"]]);
    expect(row!.topic).toBe("Oxford Phrase List A1");
    expect(row!.title).toBe("");
  });

  it("单元列表只在选定主题时给出，且按数据顺序", () => {
    expect(titlesFor(ROWS, ALL)).toEqual([]);
    expect(titlesFor(ROWS, { ...ALL, topic: "银行" })).toEqual(["Opening an Account", "Savings"]);
  });
});

describe("视图持久化", () => {
  it("默认视图", () => {
    const view = defaultSentenceView();
    expect(view.group).toBe("");
    expect(view.page).toBe(1);
    // 等级已从视图里删除：留着这个断言是为了让「它又回来了」当场变红
    expect(view).not.toHaveProperty("level");
  });

  it("坏值逐字段回落", () => {
    const view = parseSentenceView({
      group: 123,
      mode: "nope",
      topic: null,
      order: "freq",
      seed: -5,
      page: 0,
    });
    expect(view.group).toBe("");
    expect(view.mode).toBe("all");
    expect(view.topic).toBe("");
    expect(view.order).toBe("default");
    expect(view.seed).toBe(0);
    expect(view.page).toBe(1);
    // query 是已删除的能力，旧存储里带着它也不该被读回来
    expect(view).not.toHaveProperty("query");
  });

  it("合法值原样保留", () => {
    const view = parseSentenceView({
      group: "conv",
      mode: "todo",
      topic: "银行",
      title: "",
      order: "random",
      seed: 7,
      page: 3,
    });
    expect(view).toEqual({
      group: "conv",
      mode: "todo",
      topic: "银行",
      title: "",
      order: "random",
      seed: 7,
      page: 3,
    });
  });
});
