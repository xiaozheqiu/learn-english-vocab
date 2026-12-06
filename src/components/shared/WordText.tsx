import { isMobile, transUrl } from "@/lib/trans";
import type { Word } from "@/lib/types";
import type { WordFamily } from "@/lib/words";

/**
 * 词条的文本部分：词头（外链）、释义、词形。
 *
 * 三块拆成三个组件而不是一个 `WordText`，因为两个壳的排版结构不同：
 *
 * - 移动端「单词（释义）」在同一行内流动（长释义要在词后接着折行），
 *   词形另起一行；
 * - 桌面端是表格，单词、释义、词形分属三列，各自独立截断 / 折行。
 *
 * 共用的是**内容与语义**（链接、lang、testid），不是位置。壳自己决定怎么摆。
 */
export function WordHeadword({ word }: { word: Word }) {
  return (
    <a
      href={transUrl(word.word)}
      target={isMobile ? undefined : "_blank"}
      rel="noopener noreferrer"
      lang="en"
      data-testid="word-headword"
      className="headword word-serif"
    >
      {word.word}
    </a>
  );
}

/**
 * 释义。
 *
 * 括号用全角（U+FF08/U+FF09）而不是 CSS 画的：中文语境里半角括号贴英文太紧，
 * 全角才是排版习惯，而且复制出去的文本自带正确标点。
 *
 * 桌面端表格里释义独立成列，此时不该再带括号 —— 由 `bare` 控制。
 */
export function WordGloss({ gloss, bare = false }: { gloss: string; bare?: boolean }) {
  if (!gloss) return null;
  return (
    <span lang="zh-CN" data-testid="word-gloss" className="gloss">
      {bare ? gloss : `（${gloss}）`}
    </span>
  );
}

/**
 * 词性（`n.` / `adj., v.(B2)`）。
 *
 * 桌面表格里它夹在单词与释义之间：先认出「这个词」，再知道「它是哪一种词」，
 * 然后读释义 —— 离开词性，`action → 行动；行为` 与 `action → 作用` 分不出场合。
 *
 * 原样印源数据的写法，不做归一化：`(B2)` 是「这个义项到 B2 才出现」的标记，
 * 拆掉就丢了信息。也不加括号 —— 它自己就是一段标签，加括号会和释义混在一起。
 *
 * 单行不折：列宽由桌面壳按当前页最长的词性量出来（见 DesktopWordList 的
 * `--pos-col`），宽度刚好装下最长的那个，所以这里不需要折行；折行反而会让
 * 行高在表里高低不齐，扫视时失去基线。
 */
export function WordPos({ pos }: { pos: string }) {
  if (!pos) return null;
  return (
    <span lang="en" data-testid="word-pos" className="pos">
      {pos}
    </span>
  );
}

export function WordForms({ forms }: { forms: readonly string[] }) {
  if (forms.length === 0) return null;
  return (
    <span lang="en" data-testid="word-forms" className="forms">
      {forms.map((form, position) => (
        <span key={`${position}-${form}`}>
          <a
            href={transUrl(form)}
            target={isMobile ? undefined : "_blank"}
            rel="noopener noreferrer"
          >
            {form}
          </a>
          {position < forms.length - 1 && ", "}
        </span>
      ))}
    </span>
  );
}

/** 一个词的屈折形 + 派生形，按数据顺序拼起来 */
export function formsOf(family: WordFamily | undefined): string[] {
  if (!family) return [];
  return [...(family.i ?? []), ...(family.d ?? [])];
}
