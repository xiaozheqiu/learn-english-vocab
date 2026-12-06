import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PagerProps {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** 当前页起止与总条数，只用于桌面端的「第 21–40 条 / 共 4955 条」 */
  pageStart?: number;
  pageSize?: number;
  total?: number;
  /** 桌面端紧凑排版 */
  compact?: boolean;
  className?: string;
  /**
   * 页码输入框的 id。
   *
   * 必须由调用方给且全局唯一：`PageSlot` 让词表与短句两页**同时挂载**，
   * 两个分页器都在文档里，写死 `page-jump` 就是重复 id —— `htmlFor` 只能
   * 指到第一个，屏读器念的标签和实际焦点会错位。
   */
  inputId: string;
}

/**
 * 翻页器。
 *
 * 两个壳共用语义（按钮 aria-label、页码输入框的 id），外观各写一份：
 * 移动端是底部一条居中、按钮 44px 的控件；桌面端是紧凑的行内控件，
 * 并额外显示「第 21–40 条 / 共 4955 条」—— 大屏上完全没必要把一页当成
 * 唯一的一屏来数，但知道自己处在整个词表的哪个位置是有用的。
 */
export function Pager({
  page,
  pages,
  onPage,
  pageStart = 0,
  pageSize = 0,
  total = 0,
  compact = false,
  className,
  inputId,
}: PagerProps) {
  const go = (next: number) => {
    const target = Math.min(Math.max(1, Math.round(next) || 1), Math.max(1, pages));
    if (target !== page) onPage(target);
  };

  /*
   * 页码输入框用本地草稿，失焦或回车才提交。
   *
   * 直接受控于 `page` 并在 onChange 里 go() 会截断输入：「12」的第一个字符是 1，
   * go(1) 把页码改成 1，重渲染又把 value 约束回可见值，第二位的 2 就丢了。
   * 改成草稿后：输入过程不受外部值干扰，提交时机明确。
   */
  const [draft, setDraft] = useState(String(page));
  useEffect(() => setDraft(String(page)), [page]);

  const commit = () => {
    go(Number(draft));
    // 提交后回到真实页码：输入 999 会被夹到最后一页，草稿也要跟着收敛
    setDraft(String(page));
  };

  return (
    <nav className={cn("pager", compact && "pager-compact", className)} aria-label="分页">
      <button
        type="button"
        className="pager-step"
        aria-label="上一页"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      >
        <ChevronLeft aria-hidden="true" />
      </button>

      <label className="sr-only" htmlFor={inputId}>
        跳到页码
      </label>
      <input
        id={inputId}
        type="number"
        inputMode="numeric"
        min={1}
        max={Math.max(1, pages)}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        className="pager-input tnum"
      />
      <span className="pager-total tnum">/ {pages}</span>

      <button
        type="button"
        className="pager-step"
        aria-label="下一页"
        disabled={page >= pages}
        onClick={() => go(page + 1)}
      >
        <ChevronRight aria-hidden="true" />
      </button>

      {pageSize > 0 && total > 0 && (
        <span className="pager-range tnum">
          第 {pageStart + 1}–{Math.min(pageStart + pageSize, total)} 条 · 共 {total}
        </span>
      )}
    </nav>
  );
}
