import { useId } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FacetControl } from "@/lib/facets";

export interface FacetOption {
  value: string;
  label: string;
  /** 条数；不传就不显示 */
  count?: number;
  /** 置灰不可选（例如这个主题里没有的等级） */
  disabled?: boolean;
}

export interface FacetProps {
  /** 可见标题在父级 section 里，这里只用于无障碍名与 select 的 label */
  ariaLabel: string;
  control: FacetControl;
  options: readonly FacetOption[];
  value: string;
  onChange: (value: string) => void;
  /** 挂到根节点上的 data-testid，端到端按它定位 */
  testId: string;
  /** 额外的 data-* 透传（例如等级那一栏的分布快照） */
  data?: Record<string, string>;
  /**
   * chips 的列数。
   *
   * - 数字：固定列数（移动抽屉里用，格子等宽好对齐）
   * - `"auto"`：按容器宽度与内容自动决定（桌面侧栏用）—— CSS 的
   *   `auto-fill + minmax` 会让名字长的一排少放几个、短的多放几个，
   *   不必为每一栏猜一个列数
   */
  columns?: number | "auto";
  className?: string;
}

/**
 * 一个筛选维度。
 *
 * 同一份数据、两种形态，由 `lib/facets.ts` 的规则决定用哪种：
 *
 * - **chips**：选项少且名字短时，把所有选项铺开 —— 一眼看完、一次点击就切换。
 *   短句的来源（9 个 4 字名）与英语900句的主题（6 个 `Book N`）属于这种。
 * - **select**：选项多或名字长时收进下拉。分级阅读的主题名有 46 个字符，
 *   铺成 chips 会折成三行、彼此看不出边界；搭配习语的单元有 100 个，
 *   铺开就是在侧边栏里造一个几屏高的网格。
 *
 * 两种形态用**同一个 `<select>` 语义**（原生元素），所以键盘、屏读器、
 * 移动端的系统 picker 全都直接可用 —— 自定义下拉要重做这一整套，
 * 而这个应用没有任何需要它的理由。
 *
 * 形态由调用方算好后传入，组件自己不判断 —— 判断规则必须是可单测的纯函数，
 * 而不是散在两个壳的 JSX 里。
 */
export function Facet({
  ariaLabel,
  control,
  options,
  value,
  onChange,
  testId,
  data,
  columns = 3,
  className,
}: FacetProps) {
  const selectId = useId();

  if (control === "select") {
    /*
     * Radix Select 不接受空字符串作为 item 值（它把 "" 当成「未选中」），
     * 而「全部单元」这类选项的合法值恰好是空串。所以过一道哨兵映射：
     * 对外的 value 语义完全不变，只在 Radix 那一层往返转换。
     */
    const EMPTY = "__all__";
    const toRadix = (raw: string) => (raw === "" ? EMPTY : raw);
    const fromRadix = (raw: string) => (raw === EMPTY ? "" : raw);

    /*
     * Radix Select 而不是原生 `<select>`。
     *
     * 原生 select 的收起态可以完全由 CSS 控制，但展开的列表是浏览器/系统
     * 自己画的（iOS 上一块白底列表、桌面 Chrome 上是系统菜单），于是
     * 抽屉里其他控件都是这套设计，唯独选项列表不是。Radix 把列表画进 DOM。
     *
     * 数据属性挂在**根节点**上，外层再包一层：
     *  · `data-testid` 必须在根节点，端到端才能按它找到触发器与选项；
     *  · `data-counts` 是等级分布之类的快照，同样放根节点。
     */
    return (
      <div className={["facet facet-select", className].filter(Boolean).join(" ")}>
        <Select value={toRadix(value)} onValueChange={(next) => onChange(fromRadix(next))}>
          <SelectTrigger id={selectId} data-testid={testId} aria-label={ariaLabel} {...data}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem
                key={option.value}
                value={toRadix(option.value)}
                disabled={option.disabled}
                data-value={option.value}
              >
                {option.label}
                {option.count !== undefined && option.count > 0 ? ` · ${option.count}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  const auto = columns === "auto";

  return (
    <div
      className={["facet", auto ? "facet-chips-auto" : "facet-chips", className]
        .filter(Boolean)
        .join(" ")}
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      style={auto ? undefined : { ["--facet-columns" as string]: String(columns ?? 3) }}
      {...data}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="filter-chip"
          aria-pressed={value === option.value}
          disabled={option.disabled}
          data-value={option.value}
          /*
           * `title` 是名字被省略时的兜底：分级阅读有 5 个主题名超过 40 字符
           * （`gradedread1 / 分级阅读 一 (New Graded Reading 1)`），320px 的
           * 侧栏里物理放不下，省略号会切掉括号里的英文全名。悬停就能看全，
           * 比为了它把整个网格撑成每格两行要好。
           */
          title={option.label}
          onClick={() => onChange(option.value)}
        >
          <span className="filter-chip-label">{option.label}</span>
          {option.count !== undefined && option.count > 0 ? (
            <span className="filter-chip-count">{option.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
