import { describe, expect, it } from "vitest";
import { QUIET_WINDOW_MS, decideSync, type SyncDecisionInput } from "../syncPolicy";

/**
 * 这层判断只决定「跑不跑」，判错的代价两种：多打一次网络（轻），
 * 或者把该推的标记漏掉（重）。所以两边都要钉住。
 */
describe("同步触发判断", () => {
  const base: SyncDecisionInput = {
    inFlight: false,
    force: false,
    pending: 0,
    lastOkAt: 1_000_000,
    now: 1_000_000 + 60_000,
  };

  it("冷启动（从没成功过）一定跑", () => {
    expect(decideSync({ ...base, lastOkAt: 0 })).toBe("run");
  });

  it("刚成功过、又没有待推的 → 静默窗口内不拉", () => {
    expect(decideSync({ ...base, now: base.lastOkAt + 1_000 })).toBe("quiet-window");
    expect(decideSync({ ...base, now: base.lastOkAt + QUIET_WINDOW_MS - 1 })).toBe("quiet-window");
  });

  it("窗口一过照常拉", () => {
    expect(decideSync({ ...base, now: base.lastOkAt + QUIET_WINDOW_MS })).toBe("run");
  });

  it("有待推的不受窗口限制 —— 该推的不能被「刚同步过」挡掉", () => {
    expect(decideSync({ ...base, pending: 3, now: base.lastOkAt + 1_000 })).toBe("run");
  });

  it("显式触发永远跑", () => {
    expect(decideSync({ ...base, force: true, now: base.lastOkAt })).toBe("run");
  });

  it("已有一次在飞 → 不叠第二次，哪怕这次是显式触发", () => {
    expect(decideSync({ ...base, inFlight: true, force: true })).toBe("in-flight");
  });

  it("上一次失败过 → 不压，立刻重试（红色提示不能一直挂着）", () => {
    expect(decideSync({ ...base, hasError: true, now: base.lastOkAt + 1_000 })).toBe("run");
  });

  it("窗口可覆盖（测试与将来的调参入口）", () => {
    expect(decideSync({ ...base, now: base.lastOkAt + 5_000, windowMs: 4_000 })).toBe("run");
  });
});
