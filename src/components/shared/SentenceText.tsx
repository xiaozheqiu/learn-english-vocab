import { isMobile, transUrl } from "@/lib/trans";
import type { Sentence } from "@/lib/sentences";

/**
 * 短句文本：英文整句、中文整句、来源元信息。
 *
 * 与词条一样，共用的只是内容与语义；摆位由壳决定 ——
 * 移动端是「英文一行 + 中文一行 + 元信息一行」的堆叠，桌面端是三列。
 */
export function SentenceEnglish({ sentence }: { sentence: Sentence }) {
  return (
    <a
      href={transUrl(sentence.en)}
      target={isMobile ? undefined : "_blank"}
      rel="noopener noreferrer"
      lang="en"
      data-testid="sentence-en"
      className="sentence-en"
    >
      {sentence.en}
    </a>
  );
}

export function SentenceChinese({ sentence }: { sentence: Sentence }) {
  return (
    <span lang="zh-CN" data-testid="sentence-zh" className="sentence-zh">
      {sentence.zh}
    </span>
  );
}

/**
 * 单元出处（桌面表格的「出处」列）。
 *
 * **只显示单元，不显示主题。** 主题已经在筛选里选定了 —— 一屏 20 行若每行都
 * 印一遍「日常生活 一」，那 20 次里 19 次是同一句话（实测首页主题只有 1 个值）。
 * 真正需要的是「这一句属于哪一段对话」，也就是单元。
 *
 * 移动端不用它：那边改成单元切换处分组标题，行内完全不带这段信息。
 */
export function SentenceMeta({ sentence }: { sentence: Sentence }) {
  if (!sentence.title) return null;
  return (
    <span className="sentence-meta" data-testid="sentence-meta">
      <span className="sentence-title" data-testid="sentence-title">
        {sentence.title}
      </span>
    </span>
  );
}
