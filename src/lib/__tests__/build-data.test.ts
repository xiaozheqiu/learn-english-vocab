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
    // 每板块两行：词表 + 词族。释义与易混词两个产物已删（见 build-data.mjs 头部说明）
    expect(out.report).toHaveLength(BUCKETS.length * 2);
    for (const line of out.report) expect(line).toMatch(/KB/);
  });
});

/**
 * 产物只留 [单词, 词形数]。
 *
 * 源数据是 5 元组 [单词, 词性, 中文释义, 3000/5000, 序号]，前端只读单词。
 * 曾经整包搬进分包，占了六成体积还进 PWA 预缓存。这组断言盯住它不得被搬回来：
 * 谁把字段加回去，体积和缓存都要重算一遍，必须是有意的决定。
 *
 * 词性也在这一轮删掉了 —— 它不参与筛选、不进主键、不在行里显示，
 * 留着只是让每个用户多下一段用不到的字节。
 */
describe("build-data 裁剪产物字段", () => {
  it("每个板块的产物都恰好两列：单词、词形数", () => {
    buildData({ force: true });
    for (const level of BUCKETS) {
      const rows = readBuiltRows(level);
      for (const row of rows) {
        expect(row).toHaveLength(ROW_WIDTH);
        expect(typeof row[0]).toBe("string");
        expect(typeof row[1]).toBe("number");
        expect(row[1]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("产物既不夹带释义也不夹带词性", () => {
    buildData({ force: true });
    // A1 首条源数据是 ["a, an","indefinite article","一个；一名","3000",0]，
    // 产物里只剩单词与词形数（a, an 没有词形，所以是 0）
    expect(readBuiltRows("A1")[0]).toEqual(["a, an", 0]);
  });

  it("形状变窄后老产物不会被当成最新而跳过", () => {
    buildData({ force: true });
    // 伪造一份「mtime 更新但仍是 5 元组」的旧产物
    writeBuiltRowsForTest("A1", [["a, an", "indefinite article", "一个；一名", "3000", 0]]);

    expect(buildData().built).toContain("A1");
    expect(readBuiltRows("A1")[0]).toEqual(["a, an", 0]);
  });

  /*
   * 第二列缺了也要重写。这条独立于「列数不对」：一份两列但第二列是字符串的产物，
   * 列数检查会通过、渲染时 familySize 变成 NaN，于是那一行的词形永远不出现 ——
   * 这正是 isFreshAt 里单独查 typeof first[1] 的理由。
   */
  it("第二列类型不对的老产物同样会被重写", () => {
    buildData({ force: true });
    writeBuiltRowsForTest("A1", [["a, an", "0"]]);

    expect(buildData().built).toContain("A1");
    expect(typeof readBuiltRows("A1")[0][1]).toBe("number");
  });
});
