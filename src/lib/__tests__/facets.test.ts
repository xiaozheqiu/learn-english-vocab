import { describe, expect, it } from "vitest";
import { chooseFacetControl, facetShape } from "../facets";

/** 造一组指定名字的选项 */
function opts(...names: string[]): string[] {
  return names;
}

describe("维度控件形态", () => {
  it("按字符数（不是码元数）量最长名字", () => {
    expect(facetShape(["饮食", "银行", "犯罪与治安"]).longest).toBe(5);
    expect(facetShape([]).longest).toBe(0);
    // 组合字符与代理对按 1 个字符算
    expect(facetShape(["👩‍🏫"]).longest).toBe(3);
  });

  /* ── 移动端：收进下拉 ─────────────────────────────────────── */

  it("移动端：超过 4 个选项换下拉", () => {
    expect(chooseFacetControl(opts("a", "b", "c", "d"), "mobile")).toBe("chips");
    expect(chooseFacetControl(opts("a", "b", "c", "d", "e"), "mobile")).toBe("select");
  });

  it("移动端：短名字也照样按数量换下拉", () => {
    const six = ["Book 1", "Book 2", "Book 3", "Book 4", "Book 5", "Book 6"];
    expect(chooseFacetControl(six, "mobile")).toBe("select"); // 6 > 4
    expect(chooseFacetControl(six.slice(0, 3), "mobile")).toBe("chips"); // 3 ≤ 4
  });

  it("移动端：名字过长时即使数量少也换下拉", () => {
    expect(
      chooseFacetControl(opts("Oxford Phrase List A1", "Oxford Phrase List A2"), "mobile"),
    ).toBe("select");
  });

  /* ── 桌面端：一律铺开 ─────────────────────────────────────── */

  /*
   * 桌面端**一律铺开**，这是产品决定而不是兜底。
   *
   * 鼠标精度不是问题，而铺开的价值是「一眼看完所有选项、一次点击就切换」——
   * 下拉要先点开、再在列表里找、再点一次。侧栏能自己滚，选项多也不是问题；
   * 名字长了靠 Facet 的自动列数（auto-fill）兜住，不是靠换成下拉。
   */
  it("桌面端：无论多少个选项都铺开", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `项${i}`);
    expect(chooseFacetControl(ten, "desktop")).toBe("chips");
    const sixty = Array.from({ length: 60 }, (_, i) => `项${i}`);
    expect(chooseFacetControl(sixty, "desktop")).toBe("chips");
    // 搭配习语的单元有 100 个
    const units = Array.from({ length: 100 }, (_, i) => `Unit ${i} something long`);
    expect(chooseFacetControl(units, "desktop")).toBe("chips");
  });

  it("桌面端：名字再长也铺开", () => {
    // 会话策略 14 个 36–43 字符的主题名
    const pmp = ["Chapter 1 Greetings and Introductions", "Chapter 2 Talking about Yourself"];
    expect(chooseFacetControl(pmp, "desktop")).toBe("chips");
    // 分级阅读 19 个 43–46 字符
    expect(
      chooseFacetControl(opts("gradedread5 / 分级阅读 五·科学 (New Graded Reading 5)"), "desktop"),
    ).toBe("chips");
  });

  it("来源固定 9 个：桌面铺开、移动下拉", () => {
    const sources = [
      "日常对话",
      "场景会话",
      "分级阅读",
      "牛津短语",
      "句型基础",
      "英语900句",
      "功能会话",
      "会话策略",
      "搭配习语",
    ];
    expect(chooseFacetControl(sources, "desktop")).toBe("chips");
    expect(chooseFacetControl(sources, "mobile")).toBe("select"); // 9 > 4
  });

  it("空集合不炸，回落到 chips", () => {
    expect(chooseFacetControl([], "mobile")).toBe("chips");
    expect(chooseFacetControl([], "desktop")).toBe("chips");
  });
});
