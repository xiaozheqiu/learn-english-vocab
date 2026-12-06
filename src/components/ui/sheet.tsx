import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
/** 与 Dialog 同义；抽屉 / 弹窗统一叫 Sheet 更贴近用法 */
export const Sheet = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;
/** 同义的 Sheet 命名，供抽屉式调用点使用 */
export const SheetTitle = DialogPrimitive.Title;
export const SheetDescription = DialogPrimitive.Description;

export interface SheetContentProps extends React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> {
  /**
   * 三个外形，各对应一种真实用法：
   * - `bottom`：移动端底部抽屉（筛选、关于）
   * - `center`：居中弹窗（更新中的遮罩）
   * - `card`：桌面端贴边浮层（关于）—— 它不是模态，背景不该被压黑
   */
  shape?: "bottom" | "center" | "card";
  /**
   * 这个浮层属于哪个壳。
   *
   * **必须显式传**：Radix 把内容渲染进 Portal，挂到 `document.body` 下，
   * 已经不在 `.mobile-shell` / `.desktop-shell` 里了。于是所有
   * `.mobile-shell .filter-chip` 这类后代选择器对浮层内容全部失效 ——
   * 表现就是「抽屉里的按钮比外面小一圈」（实测 chip 25px 而非 44px）。
   *
   * 写上 `data-shell` 后，壳的样式表用 `[data-shell="mobile"] .filter-chip`
   * 就能命中浮层内部，不必写成 `.mobile-shell, .sheet-bottom` 这种双写。
   */
  shell?: "mobile" | "desktop";
  hideClose?: boolean;
}

/**
 * 模态浮层外壳（Radix Dialog 只负责行为：焦点锁定、Esc、遮罩点击、aria）。
 *
 * 外形由两个壳的 CSS 决定 —— 移动端 `.sheet-bottom` 贴底上滑，
 * 桌面端 `.sheet-center` 居中。以前这里是同一串 Tailwind 类按 `side` 拼出来的，
 * 于是「桌面端也要 85vh 限高」这种补丁不断堆进来；现在各写一份，读起来是
 * 两个东西而不是一个带开关的东西。
 */
export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ className, children, shape = "bottom", shell, hideClose, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className={shape === "card" ? "about-overlay" : "sheet-overlay"} />
    <DialogPrimitive.Content
      ref={ref}
      data-shell={shell}
      className={cn(
        shape === "bottom" ? "sheet-bottom" : shape === "center" ? "sheet-center" : "about-card",
        className,
      )}
      /*
       * 下拉开着时，Esc 只收起下拉，不关抽屉。
       *
       * Radix 的下拉与抽屉都基于 DismissableLayer，两边的 Esc 监听都挂在
       * document 上，所以在下拉里 stopPropagation 拦不住抽屉那一层 ——
       * 实测（e2e 与手点都确认）用户在抽屉里打开一个下拉再按 Esc，
       * 抽屉会跟着一起关掉，正在改的整组条件全部丢弃。
       *
       * 这里改成显式判断：DOM 里还挂着一个 listbox（Radix Select 展开时
       * 渲染的 `[role="listbox"]`）就说明有下拉开着，那这一下 Esc 归它。
       */
      onEscapeKeyDown={(event) => {
        if (document.querySelector('[role="listbox"]')) {
          event.preventDefault();
          return;
        }
        props.onEscapeKeyDown?.(event);
      }}
      {...props}
    >
      {shape === "bottom" && (
        <div className="sheet-handle" aria-hidden="true">
          <span />
        </div>
      )}
      {!hideClose && (
        <DialogPrimitive.Close
          className="mobile-icon-button"
          style={{ position: "absolute", right: 4, top: 4 }}
          aria-label="关闭"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </DialogPrimitive.Close>
      )}
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = "SheetContent";
