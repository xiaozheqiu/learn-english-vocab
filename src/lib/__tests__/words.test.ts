import { describe, expect, it } from "vitest";
import { buildKeys } from "../words";
import type { RawRow } from "../types";

describe("词条主键", () => {
  it("主键是「板块|单词」", () => {
    const rows: RawRow[] = [["abandon", 0]];
    expect(buildKeys("A1", rows)[0]!.key).toBe("A1|abandon");
  });

  it("源数据里同一个词意外重复时，主键收敛成同一个", () => {
    const rows: RawRow[] = [
      ["lead", 0],
      ["lead", 0],
    ];
    const keys = buildKeys("B2", rows).map((w) => w.key);
    expect(keys).toEqual(["B2|lead", "B2|lead"]);
  });

  it("等级参与主键，同词不同级互不影响", () => {
    const a = buildKeys("A1", [["work", 0]])[0]!.key;
    const b = buildKeys("B1", [["work", 0]])[0]!.key;
    expect(a).not.toBe(b);
  });

  it("短语落在独立的 PHRASE 栏，不吃传入的等级", () => {
    const rows: RawRow[] = [["have to", 0]];
    const word = buildKeys("A1", rows)[0]!;
    expect(word.key).toBe("PHRASE|have to");
    expect(word.level).toBe("PHRASE");
  });

  it("含空格但含逗号的 a, an 不算短语", () => {
    const word = buildKeys("A1", [["a, an", 0]])[0]!;
    expect(word.key).toBe("A1|a, an");
    expect(word.level).toBe("A1");
  });

  /*
   * 行里只有四个字段：主键、板块、单词、词形数。
   *
   * rank / tier / ox3000 / ox5000 都随各自的筛选下线了 —— 词表不再依赖任何
   * 外部索引文件，加载一个等级拿到的就是完整的一行。这条用例钉住这点：
   * 谁将来想加回一个「台账字段」，先得说明它服务于哪个还在的界面。
   */
  it("行里只有单词与词形数，没有别的台账字段", () => {
    const row = buildKeys("C1", [["x", 3]])[0]!;
    expect(row.word).toBe("x");
    expect(row.familySize).toBe(3);
    expect(Object.keys(row).sort()).toEqual(["familySize", "key", "level", "word"]);
  });

  it("缺字段不抛错：没有词形数时按 0 处理", () => {
    const row = buildKeys("A2", [["only-word"]])[0]!;
    expect(row.word).toBe("only-word");
    expect(row.familySize).toBe(0);
    expect(row.level).toBe("A2");
  });
});
