import { describe, expect, it } from "vitest";
import { buildPhrases, phraseKey, type RawPhrase } from "../phrases";

/** 造一条产物行，省得每个用例都把六列写全 */
function only<T>(rows: T[]): T {
  const [first] = rows;
  if (!first) throw new Error("buildPhrases 没有产出任何一条");
  return first;
}

function row(over: Partial<Record<number, string>> = {}): RawPhrase {
  const base = ["pick up", "拾起；接人", "", "phrasal", "B1", "I'll pick you up at eight."];
  for (const [index, value] of Object.entries(over)) base[Number(index)] = value as string;
  return base as RawPhrase;
}

describe("buildPhrases", () => {
  it("六列都读得出来，例句进 example 字段", () => {
    const phrase = only(buildPhrases([row()]));
    expect(phrase).toEqual({
      key: "PHRASE|pick up",
      en: "pick up",
      zh: "拾起；接人",
      pos: "",
      kind: "phrasal",
      level: "B1",
      example: "I'll pick you up at eight.",
    });
  });

  /*
   * 例句是后加的一列，47% 的条目没有。缺例句必须是空串而不是 undefined ——
   * `PhraseExample` 靠 `if (!example) return null` 判断要不要渲染，
   * undefined 也能过，但那样 `Phrase` 的类型就名不副实了。
   */
  it("没有例句时是空串，不是 undefined", () => {
    const phrase = only(buildPhrases([row({ 5: "" })]));
    expect(phrase.example).toBe("");
  });

  /* 产物是 JSON 来的，理论上一行只有五列也不该崩（老产物、手改产物） */
  it("行短于六列时例句退化成空串", () => {
    const short = ["because of", "因为", "", "chunk", "A1"] as unknown as RawPhrase;
    const phrase = only(buildPhrases([short]));
    expect(phrase.example).toBe("");
    expect(phrase.kind).toBe("chunk");
  });

  it("主键带 PHRASE| 前缀，同一词组只有一条", () => {
    const phrases = buildPhrases([row(), row()]);
    expect(phrases).toHaveLength(1);
    expect(only(phrases).key).toBe(phraseKey("pick up"));
  });

  it("kind 不认识落到 chunk，level 不认识落到 B1", () => {
    const phrase = only(buildPhrases([row({ 3: "nonsense", 4: "Z9" })]));
    expect(phrase.kind).toBe("chunk");
    expect(phrase.level).toBe("B1");
  });
});
