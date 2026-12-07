import { describe, expect, it } from "vitest";
import { buildKeys } from "../words";
import type { RawRow } from "../types";

describe("词条主键", () => {
  it("主键是「板块|单词」", () => {
    const rows: RawRow[] = [["abandon", 0, "放弃；抛弃"]];
    expect(buildKeys("A1", rows)[0]!.key).toBe("A1|abandon");
  });

  it("源数据里同一个词意外重复时，主键收敛成同一个", () => {
    const rows: RawRow[] = [
      ["lead", 0, "带领；引领"],
      ["lead", 0, "带领；引领"],
    ];
    const keys = buildKeys("B2", rows).map((w) => w.key);
    expect(keys).toEqual(["B2|lead", "B2|lead"]);
  });

  it("等级参与主键，同词不同级互不影响", () => {
    const a = buildKeys("A1", [["work", 0, "工作；干活"]])[0]!.key;
    const b = buildKeys("B1", [["work", 0, "工作；干活"]])[0]!.key;
    expect(a).not.toBe(b);
  });

  /*
   * 「多词条目落 PHRASE 栏」这条规则已删除：源数据里没有多词条目了。
   * 现在的主键只由调用方给的板块决定，不做二次分流。
   * 这条测试守住那个**简化本身** —— 万一有人把 isPhrase 分流加回来，
   * 它会立刻发现 `have to` 又跑到 PHRASE 去了。
   */
  it("主键只由传入的板块决定，不再按空格分流", () => {
    const rows: RawRow[] = [["have to", 0, "必须；不得不"]];
    const word = buildKeys("A1", rows)[0]!;
    expect(word.key).toBe("A1|have to");
    expect(word.level).toBe("A1");
  });

  it("含空格但含逗号的 a, an 是词表条目", () => {
    const word = buildKeys("A1", [["a, an", 0, "一个；一名"]])[0]!;
    expect(word.key).toBe("A1|a, an");
    expect(word.level).toBe("A1");
  });

  /*
   * 行里只有五个字段：主键、板块、单词、词形数、释义。
   *
   * rank / tier / ox3000 / ox5000 都随各自的筛选下线了 —— 词表不再依赖任何
   * 外部索引文件，加载一个等级拿到的就是完整的一行。这条用例钉住这点：
   * 谁将来想加回一个「台账字段」，先得说明它服务于哪个还在的界面。
   */
  /*
   * 行里只有这六个字段，没有别的台账字段。
   *
   * `pos` 是后来加上的（桌面表格要印词性），它的定位是**只用于显示**：
   * 不参与筛选、不进主键。所以这条断言仍然钉住「字段集是封闭的」——
   * 想再加一个字段，就必须先回答它给谁用。
   */
  it("行里只有单词、词形数、释义、词性，没有别的台账字段", () => {
    const row = buildKeys("C1", [["x", 3, "某物", "n."]])[0]!;
    expect(row.word).toBe("x");
    expect(row.familySize).toBe(3);
    expect(row.gloss).toBe("某物");
    expect(row.pos).toBe("n.");
    expect(Object.keys(row).sort()).toEqual(["familySize", "gloss", "key", "level", "pos", "word"]);
  });

  it("缺词性时是空串，不是 undefined", () => {
    const row = buildKeys("A1", [["y", 0, "某释义"]])[0]!;
    expect(row.pos).toBe("");
  });

  it("缺字段不抛错：没有词形数时按 0 处理", () => {
    const row = buildKeys("A2", [["only-word"]])[0]!;
    expect(row.word).toBe("only-word");
    expect(row.familySize).toBe(0);
    expect(row.level).toBe("A2");
  });

  /*
   * 词性只用于显示，缺列时给空串 —— 桌面上那一格随之整块不渲染，
   * 而不是印出「undefined」。
   */
  it("词性缺列时是空串，不是 undefined", () => {
    expect(buildKeys("A1", [["x", 1, "某物"]])[0]!.pos).toBe("");
  });

  /*
   * 释义缺列时给空串，不给 undefined。
   *
   * 行里直接渲染 `（{gloss}）`，undefined 会印出「（undefined）」。空串则让
   * 那个括号整块不渲染（见 WordRow 的 `word.gloss &&`）。构建期已经拦住了
   * 空释义（build-data 里逐板块断言），这里是最后一道兜底。
   */
  it("释义缺列时是空串，不是 undefined", () => {
    const row = buildKeys("A1", [["x", 1]])[0]!;
    expect(row.gloss).toBe("");
  });
});
