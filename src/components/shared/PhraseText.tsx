import { isMobile, transUrl } from "@/lib/trans";
import { PHRASE_KIND_LABELS, type Phrase } from "@/lib/phrases";

/**
 * 词组的文本部分：词组（外链）、词性、释义、类别。
 *
 * 四块拆成四个组件，与 `WordText.tsx` 同一个理由：两个壳的排版结构不同 ——
 * 移动端是「词组 + 词性」一行、释义一行、类别一枚小标签；桌面端是四列对齐的表格。
 * 共用的是**内容与语义**（链接、lang、testid），不是位置。
 */
export function PhraseHeadword({ phrase }: { phrase: Phrase }) {
  return (
    <a
      href={transUrl(phrase.en)}
      target={isMobile ? undefined : "_blank"}
      rel="noopener noreferrer"
      lang="en"
      data-testid="phrase-en"
      className="headword word-serif phrase-headword"
    >
      {phrase.en}
    </a>
  );
}

/**
 * 词性。
 *
 * `have to` 是 `modal v.`、`ice cream` 是 `n.` —— 与词表那一栏同一套写法，
 * 所以复用 `.pos` 样式，不再造一套。
 *
 * 5564 条里只有 16 条有（见 `lib/phrases.ts` 的文件头），所以它**不占表格里
 * 独立一列**：那会是一列 99.7% 空白的格子。渲染位置是词组后面一小段，
 * 空串直接不渲染。
 */
export function PhrasePos({ pos }: { pos: string }) {
  if (!pos) return null;
  return (
    <span lang="en" data-testid="phrase-pos" className="pos">
      {pos}
    </span>
  );
}

/**
 * 释义。
 *
 * 与词表不同：**不加全角括号**。词表里括号是为了把释义挤在单词后面同一行
 * （「单词（释义）」），而词组这一栏释义独立成列 —— 加括号是多余的噪声。
 */
export function PhraseGloss({ gloss }: { gloss: string }) {
  if (!gloss) return null;
  return (
    <span lang="zh-CN" data-testid="phrase-gloss" className="gloss">
      {gloss}
    </span>
  );
}

/**
 * 类别标签。
 *
 * 五个类别里只有 `pattern` 需要额外提示「空位处填名词 / 动词」——
 * 那是用户看到 `agree with sb` 时唯一的疑问。其余四个名字本身就够清楚，
 * 再补一句解释只是让每一行都多一段小字。
 */
export function PhraseKindTag({ phrase }: { phrase: Phrase }) {
  const meta = PHRASE_KIND_LABELS[phrase.kind];
  return (
    <span
      lang="zh-CN"
      data-testid="phrase-kind"
      data-kind={phrase.kind}
      className="phrase-kind"
      title={meta.hint}
    >
      {meta.label}
      {phrase.kind === "pattern" && (
        <span className="phrase-kind-note" aria-hidden="true">
          填空
        </span>
      )}
    </span>
  );
}

/**
 * 等级标签。
 *
 * 跟在词组后面小字显示（`at home` `A1`）。**不占独立一列**：等级不是这一页的
 * 主筛选（类别才是），单列一列会让它看起来和词表的「等级」同等重要。
 *
 * 5564 条全都有等级 —— 早期以为只有牛津那 750 条有，那个判断是错的
 * （见 `lib/phrases.ts` 文件头），所以这里不会出现空值。
 */
export function PhraseLevelTag({ level }: { level: Phrase["level"] }) {
  return (
    <span className="phrase-level tnum" data-testid="phrase-level" data-level={level}>
      {level}
    </span>
  );
}

/**
 * 例句。
 *
 * 47% 的条目有（短语动词书与习语书逐条带一句，牛津与搭配书不带），
 * 所以没有时**整块不渲染**，不占位、也不印「暂无例句」——
 * 那个提示对近一半的行都会出现，等于噪声。
 *
 * 为什么要上屏：词组的价值在用法上。`put off / 推迟` 背十遍记不住，
 * 看一遍 `The meeting was put off until Friday.` 就记住了 ——
 * 例句是这一栏唯一能把「知道」变成「会用」的东西。
 *
 * 不翻译例句：源里没有译文，机器翻译会把一个本来只需要「扫一眼语境」的
 * 成本，换成「怀疑翻译对不对」的成本。
 */
export function PhraseExample({ example }: { example: string }) {
  if (!example) return null;
  return (
    <span lang="en" data-testid="phrase-example" className="phrase-example">
      {example}
    </span>
  );
}
