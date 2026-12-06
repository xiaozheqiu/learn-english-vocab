import { useEffect, useState, type ReactNode } from "react";

export interface PageSlotProps {
  /** 该页是否是当前选中的那个 */
  active: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * 常驻页面槽（两个壳共用）。
 *
 * 为什么不是「切页就卸载」：手机上来回切「词表 / 短句」是常见动作，
 * 卸载会丢滚动位置，还会让短句页每次重挂时闪一帧「正在载入短句…」。
 * 所以第一次进入后一直挂着，只切换可见性。
 *
 * **用 `visibility` 而不是 `display: none`**：`display: none` 会让浏览器把
 * 滚动容器的 scrollTop 夹到 0，切回来就得重新往回滚；而隐藏的页只做
 * `position: absolute + visibility: hidden`，布局与滚动位置都原样保留。
 * `visibility: hidden` 同时把内容移出无障碍树、也让里面的东西不可聚焦，
 * 所以不会出现「Tab 键跑到看不见的那一页上」。
 */
export function PageSlot({ active, className, children }: PageSlotProps) {
  const [mounted, setMounted] = useState(active);

  useEffect(() => {
    if (active) setMounted(true);
  }, [active]);

  const visible = active && mounted;

  return (
    <div
      className={className}
      data-inactive={visible ? undefined : "true"}
      aria-hidden={visible ? undefined : true}
    >
      {mounted ? children : null}
    </div>
  );
}
