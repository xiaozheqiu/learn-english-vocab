/**
 * 筛选维度的控件形态选择。
 *
 * ## 两端不同策
 *
 * **移动端：收进下拉（select）。**
 * 触摸屏一次能精确点中的区域有限，chip 一多，误触率与视觉噪声都上来了。
 * 抽屉又只有 85vh，铺开五六个维度就会顶到「确定」按钮下面。
 * 原生 picker 在这两件事上都更好：一次列全、点中即选。
 *
 * **桌面端：全部铺开（chips）。**
 * 鼠标精度不是问题，而铺开的价值是「一眼看完所有选项、一次点击就切换」——
 * 这是下拉做不到的：下拉必须先点开、再在列表里找、再点一次。侧栏有纵向空间
 * 且能自己滚，所以选项多、名字长也照样铺开。
 *
 * ## 名字长度对桌面仍然重要
 *
 * 名字长了 chip 会折成多行、彼此看不出边界。所以桌面的 chip 网格用
 * `auto-fill + minmax`（见 Facet 的 `columns="auto"`）：容器宽时一排放更多个，
 * 名字长的自动少放几个，不会因为「一律 3 列」把 43 字符的主题名挤成三行。
 */

export type FacetControl = "chips" | "select";

export interface FacetRule {
  /** 选项数超过这个值就换下拉 */
  maxChips: number;
  /** 最长选项名超过这个字符数就换下拉（名字长了 chips 会折成多行） */
  maxNameLength: number;
}

export const FACET_RULES: Record<"mobile" | "desktop", FacetRule> = {
  /*
   * 移动端 4：一个 3 列网格在一屏宽度里最多放两行还有余；
   * 再多就得滚动抽屉去找，那还不如让系统 picker 一次列全。
   * 名字 10 字符：超过之后一格里放不下，会折行撑高抽屉。
   */
  mobile: { maxChips: 4, maxNameLength: 10 },
  /*
   * 桌面不设上限 —— 铺开是桌面的默认形态，由侧栏的滚动与自动列数兜住。
   * 保留 `Infinity` 而不是删掉这两个字段：规则函数保持「两端同一套判断」，
   * 将来想给桌面也设阈值时只改这两个数，不必改逻辑。
   */
  desktop: { maxChips: Number.POSITIVE_INFINITY, maxNameLength: Number.POSITIVE_INFINITY },
};

/** 选项集合的形状：数量 + 最长名字 */
export interface FacetShape {
  count: number;
  longest: number;
}

/**
 * 量一组选项。
 *
 * 用 `[...name].length` 而不是 `name.length`：`length` 数的是 UTF-16 码元，
 * 一个中文字符算 1、一个 emoji 算 2，会让阈值在中英混排的名字上飘。
 */
export function facetShape(options: readonly string[]): FacetShape {
  let longest = 0;
  for (const option of options) {
    const length = [...option].length;
    if (length > longest) longest = length;
  }
  return { count: options.length, longest };
}

/**
 * 选控件。
 *
 * 0 个选项时返回 `"chips"`（调用方本来就不该渲染这一栏，返回值只用于
 * 避免调用处多写一个分支）。
 */
export function chooseFacetControl(
  options: readonly string[],
  shell: "mobile" | "desktop",
): FacetControl {
  const { count, longest } = facetShape(options);
  const rule = FACET_RULES[shell];
  if (count === 0) return "chips";
  if (count > rule.maxChips) return "select";
  if (longest > rule.maxNameLength) return "select";
  return "chips";
}
