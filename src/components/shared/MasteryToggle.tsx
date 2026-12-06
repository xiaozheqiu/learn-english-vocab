import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MasteryToggleProps {
  mastered: boolean;
  /** 无障碍名：`已掌握 abandon` */
  label: string;
  onToggle: () => void;
  className?: string;
}

/**
 * 「已掌握」开关。
 *
 * 两个壳共用这一份语义（`aria-pressed` + 同一个可点名标签），外观完全交给
 * 各自壳的 CSS：移动端是 44px 触控热区里的 20px 方框，桌面端是表格里的一格。
 * 尺寸差一个量级，但「点下去会发生什么」必须一模一样。
 */
export function MasteryToggle({ mastered, label, onToggle, className }: MasteryToggleProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={mastered}
      aria-label={label}
      title={mastered ? "取消标记已掌握" : "标记已掌握"}
      className={cn("mastery", className)}
    >
      <span className="mastery-box" aria-hidden="true">
        <Check size={14} strokeWidth={2.5} />
      </span>
    </button>
  );
}
