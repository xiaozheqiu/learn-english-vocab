import { describe, expect, it } from "vitest";
import { DB_NAME } from "../types";
import { LIST_VIEW_KEY } from "../listView";
import { SENTENCE_VIEW_KEY } from "../sentenceView";
import { LEGACY_MASTERED_KEY } from "../types";

/**
 * 持久化标识的稳定性。
 *
 * 应用对外叫「拾词」，但这些指向**用户浏览器里既有数据**的字符串不能跟着改：
 * 一改，数据库与视图状态就都指向了新的空位置，所有「已掌握」标记在界面上
 * 凭空消失（数据还在旧库里，代码再也够不着）。
 *
 * 想做无损迁移也做不到：探测旧库是否存在只能靠 `indexedDB.databases()`，
 * 而 Firefox 长期不支持它 —— 没有可靠探测就没有可靠迁移。
 *
 * 所以这组断言钉死当前值。将来真要改，必须同时写好迁移，并在这里显式更新。
 */
describe("持久化标识不得随改名漂移", () => {
  it("IndexedDB 库名", () => {
    expect(DB_NAME).toBe("ox5000");
  });

  it("localStorage 视图键", () => {
    expect(LIST_VIEW_KEY).toBe("ox5000-list-view-v2");
    expect(SENTENCE_VIEW_KEY).toBe("ox5000-sentence-view-v2");
  });

  it("旧版进度备份键", () => {
    expect(LEGACY_MASTERED_KEY).toBe("ox5000-mastered-v1");
  });
});
