/**
 * 等级加载：一个板块一份 JSON，没有「索引补齐」这一步。
 *
 * 这条边界曾经存在过 —— 首屏快路径只建主键，索引（rank / oxford）随后才到，
 * 于是任何读这些字段的筛选都必须先等一份 228KB 的 JSON。学习档位与牛津筛选
 * 下线之后，索引整体消失了，loadLevel 也就只剩下「import + 建主键」。
 *
 * 单独一个文件是为了拿到干净的模块状态：cache 与 familyCache 都是模块级变量，
 * vitest 默认按文件隔离模块注册表，同文件内先后顺序会互相污染。
 */
import { describe, expect, it } from "vitest";
import { cachedAll, isLoaded, loadAll, loadLevel } from "../words";

describe("等级加载", () => {
  it("载入一个等级就给出完整的主键与单词", async () => {
    const words = await loadLevel("A1");
    expect(words.length).toBeGreaterThan(0);
    expect(words[0]!.key).toBe("A1|a, an");
    expect(words.every((w) => w.word.length > 0)).toBe(true);
  });

  it("再载入一次返回同一个数组引用，不重建", async () => {
    const before = await loadLevel("A1");
    const after = await loadLevel("A1");
    expect(after).toBe(before);
  });
});

describe("全量加载", () => {
  it("覆盖全部等级，且总量与缓存一致", async () => {
    const all = await loadAll();
    expect(isLoaded(["A1", "A2", "B1", "B2", "C1"])).toBe(true);
    expect(all.length).toBe(cachedAll().length);
  });

  /* 短语栏撤掉之后只剩五个包；回调的进度条数跟着板块数走 */
  it("进度回调依次报告 1..5（五个等级）", async () => {
    const seen: number[] = [];
    await loadAll((done) => seen.push(done));
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });
});
