import { useEffect, type RefObject } from "react";

/**
 * `/` 聚焦搜索框。
 *
 * 两个壳都要，但触发条件不同：移动端只在页面可见时挂（键盘出现与否取决于
 * 有没有外接键盘）；桌面端永远挂，且要避开「已经焦点在输入框 / 弹窗里」的情况。
 * 判定条件相同，所以抽成一条 —— 复制两份迟早出现一边忘了排除 contentEditable。
 */
export function useSearchShortcut(
  target: RefObject<HTMLInputElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        const tag = active.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          active.isContentEditable ||
          active.closest('[role="dialog"]')
        ) {
          return;
        }
      }
      event.preventDefault();
      target.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, target]);
}
