import { describe, expect, it } from "vitest";
import { parseRoute, routeHref, type Route } from "../route";

describe("hash 路由", () => {
  it("解析现存路由", () => {
    expect(parseRoute("#/guide")).toBe("guide");
    expect(parseRoute("#/sentences")).toBe("sentences");
    expect(parseRoute("#/")).toBe("list");
    expect(parseRoute("")).toBe("list");
  });

  it("已移除功能的路由回落到词表", () => {
    for (const gone of ["#/review", "#/quiz", "#/leech", "#/lock", "#/setup", "#/triage"]) {
      expect(parseRoute(gone)).toBe("list");
    }
  });

  it("未知路由回落词表", () => {
    expect(parseRoute("#/nope")).toBe("list");
    expect(parseRoute("#/guide/deep")).toBe("list");
    // 短句是独立板块，它的子路径也不该被误认成某个已存在的路由
    expect(parseRoute("#/sentences/1")).toBe("list");
  });

  it("href 与 parse 互逆", () => {
    const routes: Route[] = ["list", "sentences", "guide"];
    for (const route of routes) {
      expect(parseRoute(routeHref(route))).toBe(route);
    }
  });

  it("短句是独立路由，不与词表共用 hash", () => {
    expect(routeHref("sentences")).toBe("#/sentences");
    expect(routeHref("sentences")).not.toBe(routeHref("list"));
  });
});
