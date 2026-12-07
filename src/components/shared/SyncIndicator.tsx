import { Loader2, CloudOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 顶栏里的同步状态。
 *
 * ## 为什么是浮层，而不是横幅
 *
 * 之前这块是 `<p class="desktop-banner">`：一条插在顶栏和主体之间的全宽横条。
 * 它一出现就把主体整块往下挤 24px，消失时再弹回来 —— 一次同步就是一次页面
 * 抖动，而且这个抖是**周期性**的（打开、切回标签页、登录都触发）。内容一个
 * 字都没变，界面却自己跳了两下，用户自然觉得「用起来有干扰」。
 *
 * 现在改成绝对定位、挂在顶栏右侧「关于」按钮左边：
 *
 *   - 绝对定位让它**不占布局**，出现与消失都不动任何别的元素；
 *   - 只有真的在同步时才渲染，且 400ms 内结束的同步根本不出现
 *     （延时在 store 里，见 `SYNC_INDICATOR_DELAY`）—— 大多数同步在用户
 *     眼里等于没发生；
 *   - 失败不弹红色横条占领整行，而是同一个位置变红、`title` 写清原因，
 *     想看完整说明点它进「关于」，那里一直有一整段。
 *
 * 无障碍不退化：`role="status"` + `aria-live="polite"`；失败态是可点的按钮，
 * 带 `aria-label`，键盘也够得着。
 */
export interface SyncIndicatorProps {
  /** 是否正在同步（由 store 的延时阈值决定，不是原始状态） */
  busy: boolean;
  /** 失败原因；空串 = 没失败 */
  error?: string;
  /** 失败时点它进「关于」看完整原因 */
  onOpenAbout?: () => void;
  className?: string;
}

export function SyncIndicator({ busy, error, onOpenAbout, className }: SyncIndicatorProps) {
  const failed = !busy && Boolean(error);
  if (!busy && !failed) return null;

  const icon = failed ? (
    <CloudOff className="h-3 w-3 shrink-0" aria-hidden="true" />
  ) : (
    <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
  );

  /*
   * 失败态用按钮：它有一个真实动作（看原因）。同步中只是状态，用 span ——
   * 一个点了没反应的按钮比一段文字更让人困惑。
   */
  if (failed) {
    return (
      <button
        type="button"
        className={cn("sync-indicator sync-indicator-failed", className)}
        onClick={onOpenAbout}
        disabled={!onOpenAbout}
        title={error}
        aria-label={`同步失败：${error}${onOpenAbout ? "。打开关于查看详情" : ""}`}
        data-testid="sync-indicator"
        data-state="error"
      >
        {icon}
        <span>同步失败</span>
      </button>
    );
  }

  return (
    <span
      className={cn("sync-indicator", className)}
      role="status"
      aria-live="polite"
      title="正在与云端对齐，本地进度不受影响"
      data-testid="sync-indicator"
      data-state="syncing"
    >
      {icon}
      <span>同步中</span>
    </span>
  );
}
