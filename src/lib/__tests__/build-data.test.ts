import { describe, expect, it } from "vitest";
// @ts-expect-error - 脚本是 .mjs，没有类型声明；这里只需要它的纯逻辑
import * as dataScript from "../../../scripts/build-data.mjs";

const { buildData, BUCKETS, ROW_WIDTH, readBuiltRows, writeBuiltRowsForTest } = dataScript;

/**
 * 数据脚本的增量行为（`npm run dev` 不再每次重转 5 个等级）：
 * 产物比源文件新就必须整批跳过，否则每次启动都要重写 JSON 并让 Vite 失效缓存。
 */
describe("build-data 增量转换", () => {
  it("已经是最新时全部跳过", () => {
    // 先强制转一次，把产物 mtime 推到源文件之后
    const forced = buildData({ force: true });
    expect(forced.built).toEqual(BUCKETS);
    expect(forced.skipped).toEqual([]);

    const second = buildData();
    expect(second.built).toEqual([]);
    expect(second.skipped).toEqual(BUCKETS);
    expect(second.total).toBeGreaterThan(0);
  });

  it("强制模式下每个板块与每个词族各一行", () => {
    const out = buildData({ force: true });
    // 每板块两行：词表 + 词族。
    expect(out.report).toHaveLength(BUCKETS.length * 2);
    for (const line of out.report) expect(line).toMatch(/KB/);
  });
});

/**
 * 产物是 [单词, 词形数, 中文释义, 词性]。
 *
 * 释义这一列删过一轮又加回来（见 build-data.mjs 头部说明）：行内要显示，
 * 而释义必须和单词同一行 —— 单独成包靠下标对齐，一旦错位就是把 A 的答案
 * 挂到 B 上，每个词都有释义、格式也正常，没人会一眼看出来。
 *
 * 词性进第四列：桌面表格按「单词 · 词性 · 释义 · 词形」排列，行里要印它。
 * 但它仍然**不参与筛选、不进主键** —— 认不认得一个词，与它属于哪个词类无关。
 */
describe("build-data 产物字段", () => {
  it("每个板块的产物都恰好四列：单词、词形数、释义、词性", () => {
    buildData({ force: true });
    for (const level of BUCKETS) {
      const rows = readBuiltRows(level);
      for (const row of rows) {
        expect(row).toHaveLength(ROW_WIDTH);
        expect(typeof row[0]).toBe("string");
        expect(typeof row[1]).toBe("number");
        expect(row[1]).toBeGreaterThanOrEqual(0);
        expect(typeof row[2]).toBe("string");
        expect(row[2].length).toBeGreaterThan(0);
        // 词性列也不允许为空：空串会让桌面上那一格整块消失，行看起来像掉了一列
        expect(typeof row[3]).toBe("string");
        expect(row[3].length).toBeGreaterThan(0);
      }
    }
  });

  it("产物夹带释义与词性", () => {
    buildData({ force: true });
    // A1 首条源数据是 ["a, an","indefinite article","一个；一名","3000",0]，
    // 产物里是单词、词形数（a, an 没有词形，所以是 0）、释义、词性
    expect(readBuiltRows("A1")[0]).toEqual(["a, an", 0, "一个；一名", "indefinite article"]);
  });

  it("释义与词条同序一对一对齐，不是另一份按序对齐的旁表", () => {
    buildData({ force: true });
    // 抽查几个多义词：释义必须落在它自己那一行上
    const rows = readBuiltRows("C1") as [string, number, string, string][];
    const byWord = new Map(rows.map((row) => [row[0], row[2]]));
    if (byWord.has("abuse")) expect(byWord.get("abuse")).toContain("滥用");
  });

  it("形状变窄后老产物不会被当成最新而跳过", () => {
    buildData({ force: true });
    // 伪造一份「mtime 更新但仍是两元组」的旧产物
    writeBuiltRowsForTest("A1", [["a, an", 0]]);

    expect(buildData().built).toContain("A1");
    expect(readBuiltRows("A1")[0]).toEqual(["a, an", 0, "一个；一名", "indefinite article"]);
  });

  /*
   * 第二列缺了也要重写。这条独立于「列数不对」：一份三列但第二列是字符串的
   * 产物，列数检查会通过、渲染时 familySize 变成 NaN，于是那一行的词形永远
   * 不出现 —— 这正是 isFreshAt 里逐列查 typeof 的理由。
   */
  it("第二列类型不对的老产物同样会被重写", () => {
    buildData({ force: true });
    writeBuiltRowsForTest("A1", [["a, an", "0", "一个；一名", "indefinite article"]]);

    expect(buildData().built).toContain("A1");
    expect(typeof readBuiltRows("A1")[0][1]).toBe("number");
  });

  /*
   * 第三列缺了（老的两元组产物、或被写成 null）也得重写。
   *
   * 这一条是释义加回来之后最容易漏的：只查前两列的话，一份 `[词, 数]` 的旧
   * 产物会一路通过形状检查，行内释义永远空着，而且没有任何报错。
   */
  it("第三列缺失的老产物会被重写", () => {
    buildData({ force: true });
    writeBuiltRowsForTest("A1", [["a, an", 0, null, "indefinite article"]]);

    expect(buildData().built).toContain("A1");
    expect(readBuiltRows("A1")[0][2]).toBe("一个；一名");
  });

  /*
   * 第四列（词性）缺失同样要重写。
   *
   * 这条和上面三条是同一类：三列的老产物列数就不对，会被拦下；但一份「列数
   * 是四、第四列是 undefined」的产物会一路通过列数检查，桌面上那一格整块
   * 消失而没有任何报错 —— 看起来像某些词天生没有词性。
   */
  it("第四列缺失的老产物会被重写", () => {
    buildData({ force: true });
    writeBuiltRowsForTest("A1", [["a, an", 0, "一个；一名", null]]);

    expect(buildData().built).toContain("A1");
    expect(readBuiltRows("A1")[0][3]).toBe("indefinite article");
  });
});
