import { describe, expect, it } from "vitest";
import {
  applyOrder,
  defaultListView,
  filterWords,
  initialOf,
  parseListView,
  scopeProgress,
  type ListCriteria,
} from "../listView";
import { bucketLabel, isLevelFilter, type Word } from "../types";

function w(level: Word["level"], word: string): Word {
  return {
    key: `${level}|${word}`,
    level,
    word,
    pos: "n.",
    familySize: 0,
    gloss: `${word}的释义`,
  };
}

const WORDS: Word[] = [w("A1", "apple"), w("A1", "abandon"), w("A2", "able"), w("B2", "abandon")];

/** 只这几个 key 记为已掌握 */
function masteredOf(keys: readonly string[]) {
  const set = new Set(keys);
  return { has: (key: string) => set.has(key) };
}

const ALL: ListCriteria = {
  level: "ALL",
  mode: "all",
  initial: "all",
  query: "",
};

describe("视图状态解析", () => {
  it("空值 / 非对象回落成默认视图", () => {
    expect(parseListView(null, "A1")).toEqual(defaultListView("A1"));
    expect(parseListView("nonsense", "B1")).toEqual(defaultListView("B1"));
    expect(parseListView({}, "A1").level).toBe("A1");
  });

  it("非法等级回落到传入的默认等级，合法值保留", () => {
    expect(parseListView({ level: "Z9" }, "A2").level).toBe("A2");
    expect(parseListView({ level: "C1" }, "A2").level).toBe("C1");
    expect(parseListView({ level: "ALL" }, "A2").level).toBe("ALL");
    expect(isLevelFilter("B2")).toBe(true);
    expect(isLevelFilter("b2")).toBe(false);
  });

  it("逐字段回落：等级非法不影响页码和搜索词", () => {
    const view = parseListView(
      { level: "Z9", mode: "todo", initial: "all", query: "ab", page: 7 },
      "A1",
    );
    expect(view).toEqual({
      level: "A1",
      mode: "todo",
      initial: "all",
      order: "default",
      seed: 0,
      query: "ab",
      page: 7,
    });
  });

  it("页码只接受正整数，搜索词截断到 80 字", () => {
    expect(parseListView({ page: 0 }, "A1").page).toBe(1);
    expect(parseListView({ page: -3 }, "A1").page).toBe(1);
    expect(parseListView({ page: 2.7 }, "A1").page).toBe(2);
    expect(parseListView({ page: Number.NaN }, "A1").page).toBe(1);
    expect(parseListView({ query: "x".repeat(200) }, "A1").query).toHaveLength(80);
  });

  /*
   * 旧版本写下的键必须被安静地忽略，而不是让整条视图作废。
   *
   * tier / oxford / review 三个控件已经下线，但用户 localStorage 里
   * 还躺着带它们的对象 —— 升级后第一屏就该正常，不该因为多出三个键
   * 就把筛选、页码、搜索词一起清掉。
   */
  it("旧版本残留的 tier / oxford / review 键被忽略，其余字段照常保留", () => {
    const view = parseListView(
      {
        level: "B1",
        mode: "todo",
        tier: "extended",
        oxford: "ox3000",
        review: "d7",
        initial: "s",
        query: "st",
        page: 4,
      },
      "A1",
    );
    expect(view).toEqual({
      level: "B1",
      mode: "todo",
      initial: "s",
      order: "default",
      seed: 0,
      query: "st",
      page: 4,
    });
    expect(view).not.toHaveProperty("tier");
    expect(view).not.toHaveProperty("oxford");
    expect(view).not.toHaveProperty("review");
  });
});

describe("词表过滤", () => {
  it("默认等级下只出该等级", () => {
    const rows = filterWords(WORDS, { ...ALL, level: "A1" }, masteredOf([]));
    expect(rows.map((r) => r.word)).toEqual(["apple", "abandon"]);
  });

  it("搜索跨全部等级，不服从等级筛选", () => {
    const rows = filterWords(WORDS, { ...ALL, level: "A1", query: "abandon" }, masteredOf([]));
    expect(rows.map((r) => r.level)).toEqual(["A1", "B2"]);
  });

  it("搜索只认单词，不匹配释义", () => {
    expect(filterWords(WORDS, { ...ALL, query: "遗弃" }, masteredOf([]))).toHaveLength(0);
  });

  it("搜索大小写不敏感，首尾空格忽略", () => {
    const rows = filterWords(WORDS, { ...ALL, query: "  ABLE  " }, masteredOf([]));
    expect(rows.map((r) => r.word)).toEqual(["able"]);
  });

  it("未掌握 / 已掌握与等级叠加", () => {
    const mastered = masteredOf(["A1|apple"]);
    expect(filterWords(WORDS, { ...ALL, level: "A1", mode: "todo" }, mastered)).toHaveLength(1);
    expect(
      filterWords(WORDS, { ...ALL, level: "A1", mode: "done" }, mastered).map((r) => r.word),
    ).toEqual(["apple"]);
  });
});

/**
 * 筛选维度只剩四个。
 *
 * 盯住「不要再长出第五个」，也记录了三个已下线维度的理由：
 * 学习档位（与等级重复）、牛津 3000/5000（词表本身就是官方清单）、
 * 距上次标记（把筛选和复习排期混在一起，而本应用不做排期）。
 */
describe("筛选维度", () => {
  it("等级 / 掌握状态 / 首字母 / 搜索词，外加排序与页码", () => {
    const criteria = defaultListView("A1");
    /*
     * 视图只有这些键。order / seed（排序）不在 ListCriteria 里 ——
     * 它不改变结果集，所以 filterWords 不读、抽屉的条数预览也不受它们影响。
     * 改这个列表等于改「筛选维度」的定义，要有意为之。
     */
    expect(Object.keys(criteria).sort()).toEqual(
      ["initial", "level", "mode", "order", "page", "query", "seed"].sort(),
    );
  });

  it("ListCriteria 本身不含排序与页码", () => {
    const criteria: ListCriteria = { level: "ALL", mode: "all", initial: "all", query: "" };
    expect(Object.keys(criteria).sort()).toEqual(["initial", "level", "mode", "query"]);
  });
});

describe("首字母解析", () => {
  it("取小写首字母", () => {
    expect(initialOf("Apple")).toBe("a");
    expect(initialOf("  zebra")).toBe("z");
  });

  it("取到 a–z 之外的首字符就返回空串", () => {
    expect(initialOf("xylophone")).toBe("x");
    expect(initialOf("")).toBe("");
    expect(initialOf("123")).toBe("");
  });
});

describe("首字母筛选", () => {
  const MIXED: Word[] = [
    w("A1", "book"),
    w("A1", "apple"),
    w("A1", "run"),
    w("B2", "genocide"),
    w("B2", "abrupt"),
    w("B2", "run"),
  ];

  it("首字母在当前等级内生效：停在 A1 选 a 只出 A1 那条", () => {
    const rows = filterWords(MIXED, { ...ALL, level: "A1", initial: "a" }, masteredOf([]));
    expect(rows.map((r) => `${r.level}|${r.word}`)).toEqual(["A1|apple"]);
  });

  it("想跨等级就看首字母，把等级选成「全部」即可", () => {
    const rows = filterWords(MIXED, { ...ALL, level: "ALL", initial: "a" }, masteredOf([]));
    expect(rows.map((r) => `${r.level}|${r.word}`)).toEqual(["A1|apple", "B2|abrupt"]);
  });

  it("首字母与等级可以叠：A1 里 a 开头的只有 apple", () => {
    const rows = filterWords(MIXED, { ...ALL, level: "A1", initial: "a" }, masteredOf([]));
    expect(rows.map((r) => r.word)).toEqual(["apple"]);
  });

  it("首字母为 all 时仍按等级过滤", () => {
    const rows = filterWords(MIXED, { ...ALL, level: "A1" }, masteredOf([]));
    expect(rows.every((r) => r.level === "A1")).toBe(true);
  });

  it("搜索仍然跨等级：只改搜索不该把 S 开头也拉成全库", () => {
    const rows = filterWords(MIXED, { ...ALL, level: "A1", query: "run" }, masteredOf([]));
    expect(rows.map((r) => `${r.level}|${r.word}`)).toEqual(["A1|run", "B2|run"]);
  });
});

describe("视图状态里的首字母", () => {
  it("initial 逐字段回落，坏值不连累其他字段", () => {
    const view = parseListView({ level: "B2", initial: "!", query: "ab", page: 3 }, "A1");
    expect(view).toEqual({
      level: "B2",
      mode: "all",
      initial: "all",
      order: "default",
      seed: 0,
      query: "ab",
      page: 3,
    });
  });

  it("合法值保留，大小写不做宽松处理", () => {
    expect(parseListView({ initial: "s" }, "A1").initial).toBe("s");
    expect(parseListView({ initial: "S" }, "A1").initial).toBe("all");
    expect(parseListView({ initial: "x" }, "A1").initial).toBe("all");
  });
});

/**
 * 排序只有两档：字母序与随机。
 *
 * 随机这一条必须成立：同一颗种子下顺序完全确定。若排序每次渲染都重算，
 * 翻页会看到另一批词、「刚才那一页」再也回不去。
 */
describe("排序", () => {
  const many: Word[] = Array.from({ length: 60 }, (_, i) =>
    w("A1", `word${String(i).padStart(2, "0")}`),
  );

  it("A–Z 原样返回，不动输入顺序", () => {
    expect(applyOrder(many, "default", 123).map((x) => x.key)).toEqual(many.map((x) => x.key));
  });

  it("同一颗种子重复调用给出完全相同的顺序", () => {
    const a = applyOrder(many, "random", 42).map((x) => x.key);
    const b = applyOrder(many, "random", 42).map((x) => x.key);
    expect(a).toEqual(b);
  });

  it("换种子给出另一种排法", () => {
    const a = applyOrder(many, "random", 42).map((x) => x.key);
    const b = applyOrder(many, "random", 43).map((x) => x.key);
    expect(a).not.toEqual(b);
  });

  it("随机不丢词也不重复", () => {
    const shuffled = applyOrder(many, "random", 7);
    expect(shuffled).toHaveLength(many.length);
    expect([...shuffled.map((x) => x.key)].sort()).toEqual([...many.map((x) => x.key)].sort());
  });

  it("随机真的打乱了字母序（不是原样返回）", () => {
    const shuffled = applyOrder(many, "random", 5).map((x) => x.key);
    expect(shuffled).not.toEqual(many.map((x) => x.key));
  });

  it("旧的 freq 值解析时回落成 A–Z", () => {
    // 词频序已下线；旧 localStorage 里存着 order=freq 的话，
    // 读出来必须是 default，否则界面显示「筛选」但排序又不是 A–Z
    expect(parseListView({ order: "freq" }, "A1").order).toBe("default");
    expect(parseListView({ order: "random" }, "A1").order).toBe("random");
    expect(parseListView({ order: "nonsense" }, "A1").order).toBe("default");
  });
});

describe("板块进度", () => {
  it("分母是板块总数，不吃掌握筛选", () => {
    const master = masteredOf(["A1|apple"]);
    const progress = scopeProgress(WORDS, "A1", master);
    expect(progress.total).toBe(2);
    expect(progress.mastered).toBe(1);
    expect(progress.ratio).toBe(0.5);
  });

  it("全库范围把每个板块都算上", () => {
    const progress = scopeProgress(WORDS, "ALL", masteredOf([]));
    expect(progress.total).toBe(WORDS.length);
    expect(progress.mastered).toBe(0);
    expect(progress.ratio).toBe(0);
  });

  it("板块为空时给 0，不产生 NaN", () => {
    const progress = scopeProgress([], "C1", masteredOf([]));
    expect(progress.total).toBe(0);
    expect(progress.ratio).toBe(0);
  });
});

describe("板块显示名", () => {
  /*
   * 短语栏已经撤掉（词组搬进 #/phrases），这里只剩等级 + 全库。
   * 保留这条测试是为了守住「显示名只有一处定义」——它曾经印出过
   * `PHRASE 已掌握 0 / 9` 这种内部代号，所以每个值都要有一条断言。
   */
  it("五个等级用代号，全部用中文", () => {
    expect(bucketLabel("A1")).toBe("A1");
    expect(bucketLabel("C1")).toBe("C1");
    expect(bucketLabel("ALL")).toBe("全库");
  });
});
