import type { ReactNode } from "react";

/**
 * 空态。两个壳共用同一句「为什么空」与同一个动作。
 *
 * 文案逻辑必须共用：它解释的是**数据为什么没出来**（搜索没命中 / 这一档没有
 * 已掌握的词 / 首字母这一档没有词），与屏幕宽度无关。外观各自给。
 */
export function EmptyState({
  icon,
  reason,
  hint,
  onReset,
  className,
}: {
  icon: ReactNode;
  reason: string;
  hint: string;
  onReset: () => void;
  className: string;
}) {
  return (
    <div className={className}>
      {icon}
      <strong>{reason}</strong>
      <p>{hint}</p>
      <button type="button" onClick={onReset}>
        清空筛选
      </button>
    </div>
  );
}
