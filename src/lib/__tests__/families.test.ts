import { describe, expect, it } from "vitest";
// @ts-expect-error - 脚本是 .mjs，没有类型声明；这里只需要它读产物的两个函数
import { readBuiltFamilies, readBuiltRows } from "../../../scripts/build-data.mjs";

/**
 * 词族数据的契约。
 *
 * 每一条都是踩过的坑，不是假想的风险：
 *
 * 1. **屈折形只查不造**。早先用 lemminflect 现场生成，产出过 `under-goes`
 *    （前缀动词按词根切分）与 `refered`（重音位置判断失误）。这两类错都不是
 *    孤例而是整类，抽样目测抓不全 —— 所以现在屈折形只能来自词典屈折表。
 * 2. **派生形方向**。WordNet 的派生关系是双向的，`action` 底下列出 `act` 就是
 *    把从属关系搞反了。判据：对方更短就丢弃。
 * 3. **familySize 与实际词形一致**。词表第二列是「这一行有没有词形」的唯一依据，
 *    两者对不上时词形会在没有词形的行上出现，或反过来消失。
 */

type Families = Record<string, { i?: string[]; d?: string[] }>;

const BUCKETS = ["A1", "A2", "B1", "B2", "C1"] as const;

function load() {
  return BUCKETS.map((bucket) => ({
    bucket,
    rows: readBuiltRows(bucket) as [string, number][],
    families: readBuiltFamilies(bucket) as Families,
  }));
}

describe("词族数据", () => {
  it("派生形不比词头短（方向正确）", () => {
    const wrong: string[] = [];
    for (const part of load()) {
      for (const [head, value] of Object.entries(part.families)) {
        for (const form of value.d ?? []) {
          if (form.length <= head.length) wrong.push(`${head}→${form}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("没有畸形拼写：无连字符残留、无自身引用、无英美拼法并存", () => {
    const problems: string[] = [];
    for (const part of load()) {
      for (const [head, value] of Object.entries(part.families)) {
        const forms = [...(value.i ?? []), ...(value.d ?? [])];
        for (const form of forms) {
          if (form === head) problems.push(`${head}: 词形等于词头`);
          if (form.includes("-") && !head.includes("-"))
            problems.push(`${head}: 连字符残留 ${form}`);
        }
        for (const a of forms) {
          for (const b of forms) {
            if (a === b || b.length !== a.length + 1) continue;
            for (let k = 0; k < b.length - 1; k += 1) {
              if (b[k] === b[k + 1] && b.slice(0, k) + b.slice(k + 1) === a) {
                problems.push(`${head}: ${a} 与 ${b} 并存`);
              }
            }
          }
        }
      }
    }
    expect([...new Set(problems)]).toEqual([]);
  });

  it("词表的词形数与词族数据一致", () => {
    const mismatched: string[] = [];
    for (const part of load()) {
      for (const row of part.rows) {
        const value = part.families[row[0]];
        const expected = (value?.i?.length ?? 0) + (value?.d?.length ?? 0);
        if (row[1] !== expected) mismatched.push(`${row[0]}: 词表 ${row[1]} vs 实际 ${expected}`);
      }
    }
    expect(mismatched).toEqual([]);
  });

  /*
   * 钉住 docs/vocab-tally.md 里的数字。目的不是「数字好看」，而是让任何改动
   * 词表或词族的行为都必须显式更新文档 —— 否则文档会安静地变成谎话，
   * 而它正是被用来解释「为什么不是 4955」的那份材料。
   */
  it("文档里的计数与数据一致", () => {
    const parts = load();
    const heads = new Set<string>();
    const infl = new Set<string>();
    const der = new Set<string>();
    const words = new Set<string>();
    let withFamily = 0;
    let total = 0;

    for (const part of parts) {
      for (const row of part.rows) {
        total += 1;
        words.add(row[0]);
        if (row[1] > 0) withFamily += 1;
      }
      for (const [head, value] of Object.entries(part.families)) {
        heads.add(head);
        for (const f of value.i ?? []) infl.add(f);
        for (const f of value.d ?? []) der.add(f);
      }
    }

    const formSet = new Set([...infl, ...der]);
    const extra = [...formSet].filter((f) => !words.has(f)).length;

    /*
     * 4955 → 4944：11 条含空格的多词条目（because of / have to / ice cream …）
     * 在这版迁进了词组栏，不再是词表条目。词族那几个数没变 ——
     * 那 11 条本来就没有词形（`have to` 的屈折是 to have，不是同一个词头），
     * 所以只是分母少了 11。
     */
    expect(total).toBe(4944);
    expect(heads.size).toBe(3827);
    expect(withFamily).toBe(3827);
    expect(infl.size).toBe(6272);
    expect(der.size).toBe(2253);
    expect(formSet.size).toBe(8524);
    expect(extra).toBe(7645);
    expect(total + extra).toBe(12589);
  });
});
