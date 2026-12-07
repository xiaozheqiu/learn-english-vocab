/** hash 路由（§3：GitHub Pages 无需 404 兜底，保持零依赖） */

/**
 * 四条路由。
 *
 * `phrases` 是 2026-12 加的第三栏：词组从短句里拆出来之后，它有了自己的
 * 页面。加在这里而不是做成短句页的第二个 tab，因为两者的筛选维度完全不同
 * （短句按来源 / 主题 / 单元，词组按类别 / 等级），合在一页只会让两边
 * 各写一段 `if (kind === "phrase")`。
 */
export type Route = "list" | "sentences" | "phrases" | "guide";

const PATHS: Record<Route, string> = {
  list: "#/",
  sentences: "#/sentences",
  phrases: "#/phrases",
  guide: "#/guide",
};

export function routeHref(route: Route): string {
  return PATHS[route];
}

/**
 * 解析 hash。
 *
 * 复习 / 测试 / 顽固词 / 锁屏 / 首次设置这些路由已随功能一起移除，
 * 旧书签与历史 hash 统一回落到词表，不做二次跳转。
 */
export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  switch (raw) {
    case "guide":
      return "guide";
    case "sentences":
      return "sentences";
    case "phrases":
      return "phrases";
    default:
      return "list";
  }
}

export function navigate(route: Route): void {
  const next = PATHS[route];
  if (window.location.hash === next) return;
  window.location.hash = next;
}
