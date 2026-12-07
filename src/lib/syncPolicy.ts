/**
 * 「这一下到底值不值得再同步一次」。
 *
 * ## 为什么要有这层判断
 *
 * 同步的触发点是「回到前台 / 窗口获得焦点」。一个人读词表时会反复切出来看一眼
 * 别的应用，半分钟里切三次就是三次全量拉取 —— 而其中绝大多数次数云端一个字都
 * 没变。多打的那几次网络上没人在意，真正的问题是**界面**：每同步一次就要亮一次
 * 「正在同步」，用户看到的是一件一直在发生、却什么都没改变的事。
 *
 * 所以规则定成三条，都在纯函数里，测试逐条钉住：
 *
 *   1. **没有待推的、且刚成功过 → 不拉**（`quiet-window`）。窗口内云端即便被
 *      别的设备改过，晚几十秒看到也不影响使用；反过来，每隔几秒闪一次状态
 *      天天都在影响使用。
 *   2. **有待推的不受窗口限制**。队列非空说明本机有尚未落云的标记，
 *      那是「必须推」的语义，不是「顺便拉一下」。
 *   3. **显式触发（登录、关于面板）永远跑**。那是用户明确要的结果，
 *      不能被他自己的「刚同步过」挡掉。
 *   4. **上一次失败过就别压**。失败态是用户看得见的（顶栏变红），
 *      压着不重试等于让红色一直挂着，比多打一次请求糟得多。
 *
 * 冷启动不特殊处理：`lastOkAt` 初值是 0，天然命中第 1 条的例外，一定会跑。
 */

/** 静默窗口：距上次成功不足这么久、且没待推的，就不再拉 */
export const QUIET_WINDOW_MS = 30_000;

export interface SyncDecisionInput {
  /** 已经有一次同步在飞 —— 它比任何判断都优先，绝不能叠第二次 */
  inFlight: boolean;
  /** 显式触发（登录成功、用户在关于里点了什么） */
  force: boolean;
  /** 待推队列长度 */
  pending: number;
  /** 上次成功完成的时刻（epoch ms）；0 = 从没成功过 */
  lastOkAt: number;
  /** 上一次同步失败过（错误提示仍挂在界面上） */
  hasError?: boolean;
  now: number;
  windowMs?: number;
}

export type SyncDecision = "in-flight" | "run" | "quiet-window";

export function decideSync({
  inFlight,
  force,
  pending,
  lastOkAt,
  hasError = false,
  now,
  windowMs = QUIET_WINDOW_MS,
}: SyncDecisionInput): SyncDecision {
  if (inFlight) return "in-flight";
  if (force) return "run";
  if (hasError) return "run";
  if (pending > 0) return "run";
  if (lastOkAt === 0) return "run";
  if (now - lastOkAt < windowMs) return "quiet-window";
  return "run";
}
