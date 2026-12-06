import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 下拉选择器（Radix Select 的薄封装）。
 *
 * ## 为什么不用原生 `<select>`
 *
 * 原生 select 的**收起态**可以被 CSS 完全控制，但一旦点开，弹出的那是一层
 * **操作系统/浏览器自己画的**列表：字号、行高、圆角、选中色全都是系统的
 * （iOS 上是一块居中的滚轮或白底列表，桌面 Chrome 上是系统菜单）。
 * 结果是抽屉里其他控件都是这套设计语言，唯独展开的选项列表不是 ——
 * 用户看到的就是「还是原生的样子」。
 *
 * Radix 把列表画在 DOM 里（Portal），于是它和抽屉里的 chip、按钮是同一套
 * 字体、同一套配色、同一套间距，也能跟着 `--touch-target` 走。
 *
 * ## 无障碍不是附带品
 *
 * Radix 负责 role=listbox/option、方向键、Home/End、typeahead、焦点回填；
 * 这些如果自己写，几乎必然漏掉一半。这里只负责长相。
 */

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;

export const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> & { placeholder?: string }
>(({ className, children, placeholder, ...props }, ref) => (
  <SelectPrimitive.Trigger ref={ref} className={cn("facet-select-trigger", className)} {...props}>
    <span className="facet-select-value">
      {children ?? <SelectPrimitive.Value placeholder={placeholder} />}
    </span>
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="facet-select-arrow" aria-hidden="true" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = "SelectTrigger";

export const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", sideOffset = 4, ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      position={position}
      sideOffset={sideOffset}
      /*
       * 最大高度按可视区算，不写死 px：手机上键盘弹起后可视区会缩，
       * 写死 300px 会让列表伸到屏幕外。`--radix-select-content-available-height`
       * 是 Radix 量出来的真实剩余空间，配合 collisionPadding 才不会被顶出边界。
       */
      className={cn("facet-select-content", className)}
      /*
       * Esc 只收起下拉，不继续往上冒。
       *
       * Radix 的下拉与抽屉都是 Dialog 系；不拦这一下的话，用户在抽屉里
       * 打开一个下拉再按 Esc，**抽屉会跟着一起关掉**，正在改的条件全部丢弃
       * （实测确认）。收起下拉是这一层的动作，不该把上层也关掉。
       */
      onEscapeKeyDown={(event) => event.stopPropagation()}
      {...props}
    >
      <SelectPrimitive.Viewport className="facet-select-viewport">
        {children}
      </SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = "SelectContent";

export const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item ref={ref} className={cn("facet-select-item", className)} {...props}>
    {/*
      勾选标记占固定宽度、不参与布局位移：没有它的话，选中项与未选中项的
      文字左边缘会差一格，滚动时看起来像在抖。
    */}
    <span className="facet-select-item-check" aria-hidden="true">
      <SelectPrimitive.ItemIndicator>
        <Check />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = "SelectItem";
