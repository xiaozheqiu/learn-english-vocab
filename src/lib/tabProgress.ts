/**
 * 板块进度登记处。
 *
 * 导航上的「词表 A1 232/900」这个数字，数据在**页面**里（`useWordList`
 * 算出来的 scopeProgress），而导航在**外壳**里。两者相隔三层，把 progress
 * 一层层往下传要把整个 store 再穿一遍，代价比收益大。
 *
 * 所以用一个极小的发布订阅：页面挂载/进度变化时 `publish`，导航订阅。
 * 两种状态都只是「一个对象 + 一个 setter」，不引入状态库。
 *
 * 约定：每个板块只在**自己可见或已加载**时发布；页面卸载时清空，
 * 免得导航显示上一个板块的陈旧数字。
 */

export interface TabProgress {
  /** 板块名，如 `A1` / `本组` / `全库` */
  scope: string;
  mastered: number;
  total: number;
}

type Listener = (next: TabProgress | null) => void;

const listeners = new Set<Listener>();
let current: TabProgress | null = null;

/** 发布当前板块进度；传 null 表示「暂时没有可显示的数」 */
export function publishTabProgress(next: TabProgress | null): void {
  current = next;
  for (const listener of listeners) listener(next);
}

/** 订阅（导航用）；返回取消订阅 */
export function subscribeTabProgress(listener: Listener): () => void {
  listeners.add(listener);
  // 立刻给一次当前值：订阅发生在页面发布之后时（例如切页重挂）也能拿到
  listener(current);
  return () => listeners.delete(listener);
}
