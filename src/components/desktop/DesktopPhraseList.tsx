import { useCallback, useEffect, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { MasteryToggle } from "@/components/shared/MasteryToggle";
import {
  PhraseExample,
  PhraseGloss,
  PhraseHeadword,
  PhraseKindTag,
  PhraseLevelTag,
  PhrasePos,
} from "@/components/shared/PhraseText";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pager } from "@/components/shared/Pager";
import { PhraseSidebar } from "./PhraseSidebar";
import { useRegisterSearch } from "./searchFocus";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import { usePhraseList } from "@/hooks/usePhraseList";
import type { VocabStore } from "@/hooks/useVocabStore";
import { PHRASE_KIND_LABELS } from "@/lib/phrases";
import { PAGE_SIZES } from "@/lib/types";
import { publishTabProgress } from "@/lib/tabProgress";

export interface DesktopPhraseListProps {
  store: VocabStore;
}

/**
 * 桌面端词组页。
 *
 * 四列：词组 · 释义 · 类别 · 掌握。与词表那一页刻意不同：
 *
 * - **没有词形列**：`wake up` 没有屈折变化，词组整体不变形；
 * - **没有词性列**：5564 条里只有 16 条有词性（牛津与 VUI 的源都不带），
 *   单列一列会是 99.7% 空白的格子。有值的那几条把词性小字跟在词组后面；
 * - **等级跟在词组后面**（`at home` `A1`）而不是独立成列：它不是这一页的
 *   主筛选（类别才是），单列会让人以为它和词表的「等级」同等权重；
 * - **类别独立成列**：扫一列 `短语动词 / 搭配 / 习语` 能立刻看出「这一屏都是哪一类」。
 */
export function DesktopPhraseList({ store }: DesktopPhraseListProps) {
  const list = usePhraseList(store);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(-1);

  useRegisterSearch(searchRef);
  useSearchShortcut(searchRef, true);

  const scopeKey = `${list.view.kind}|${list.view.level}|${list.view.mode}|${list.view.order}|${list.view.query}|${list.current}`;
  const lastScope = useRef(scopeKey);
  useEffect(() => {
    if (lastScope.current === scopeKey) return;
    lastScope.current = scopeKey;
    setCursor(-1);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scopeKey]);

  const rowRefs = useRef(new Map<number, HTMLLIElement>());

  const moveCursor = useCallback(
    (next: number) => {
      const bounded = Math.min(Math.max(0, next), list.rows.length - 1);
      setCursor(bounded);
      rowRefs.current.get(bounded)?.scrollIntoView({ block: "nearest" });
    },
    [list.rows.length],
  );

  const toggleAt = useCallback(
    (index: number) => {
      const phrase = list.rows[index];
      if (!phrase) return;
      list.toggleMastery(phrase.key, !store.mastered.has(phrase.key));
    },
    [list, store.mastered],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        const tag = active.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable)
          return;
      }
      if (event.key === "j" || event.key === "ArrowDown") {
        event.preventDefault();
        moveCursor(cursor + 1);
      } else if (event.key === "k" || event.key === "ArrowUp") {
        event.preventDefault();
        moveCursor(cursor - 1);
      } else if (event.key === " " && cursor >= 0) {
        event.preventDefault();
        toggleAt(cursor);
      } else if (event.key === "Escape") {
        setCursor(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cursor, moveCursor, toggleAt]);

  /*
   * 把进度发布给顶栏页签（「词组 · 短语动词 12/955」）。
   *
   * 与词表 / 短句同一套：内容区不单独占一行显示进度，它要说的和页签上
   * 那串数字是同一件事。
   */
  useEffect(() => {
    publishTabProgress({
      scope: list.view.kind ? PHRASE_KIND_LABELS[list.view.kind].label : "全部类别",
      mastered: list.progress.mastered,
      total: list.progress.total,
    });
    return () => publishTabProgress(null);
  }, [list.progress.mastered, list.progress.total, list.view.kind]);

  const reason = list.view.query
    ? `没有匹配「${list.view.query}」的词组`
    : list.view.mode === "done"
      ? "这个词组范围里还没有标记已掌握的"
      : "这个词组范围里没有符合条件的条目";

  return (
    <>
      <PhraseSidebar controller={list} searchRef={searchRef} />

      <div className="desktop-main">
        <div className="desktop-columns desktop-columns-phrases" aria-hidden="true">
          <span>词组</span>
          <span>释义</span>
          <span>类别</span>
          <span>掌握</span>
        </div>

        <div ref={scrollRef} className="desktop-scroll">
          {list.loading ? (
            <p className="desktop-status" role="status">
              正在载入词组…
            </p>
          ) : list.empty ? (
            <EmptyState
              className="desktop-empty"
              icon={<ListFilter aria-hidden="true" />}
              reason={reason}
              hint={list.view.query ? "换个关键词，或清空筛选继续找。" : "换个类别或等级再看。"}
              onReset={list.reset}
            />
          ) : (
            <ol
              className="desktop-entries"
              role="list"
              aria-label="词组"
              start={list.pageStart + 1}
              data-testid="phrase-entries"
              data-total={list.filtered.length}
            >
              {list.rows.map((phrase, index) => {
                const mastered = store.mastered.has(phrase.key);
                return (
                  <li
                    key={phrase.key}
                    ref={(node) => {
                      if (node) rowRefs.current.set(index, node);
                      else rowRefs.current.delete(index);
                    }}
                    data-key={phrase.key}
                    data-row-index={list.pageStart + index + 1}
                    data-kind={phrase.kind}
                    data-level={phrase.level}
                    data-cursor={index === cursor ? "true" : undefined}
                    data-mastered={mastered ? "true" : "false"}
                    className="desktop-phrase"
                    onMouseEnter={() => setCursor(index)}
                  >
                    <span className="phrase-cell">
                      <span className="phrase-head">
                        <PhraseHeadword phrase={phrase} />
                        <PhraseLevelTag level={phrase.level} />
                        <PhrasePos pos={phrase.pos} />
                      </span>
                      <PhraseExample example={phrase.example} />
                    </span>
                    <PhraseGloss gloss={phrase.zh} />
                    <PhraseKindTag phrase={phrase} />
                    <MasteryToggle
                      mastered={mastered}
                      label={`已掌握 ${phrase.en}`}
                      onToggle={() => list.toggleMastery(phrase.key, !mastered)}
                    />
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {!list.loading && !list.empty && (
          <footer className="desktop-footer">
            <div className="desktop-footer-group" role="group" aria-label="排序">
              <span className="desktop-footer-label">排序</span>
              <button
                type="button"
                className="filter-chip"
                aria-pressed={list.view.order === "level"}
                onClick={() => list.setOrder("level")}
              >
                等级
              </button>
              <button
                type="button"
                className="filter-chip"
                aria-pressed={list.view.order === "az"}
                onClick={() => list.setOrder("az")}
                title="把同一个词根开头的词组排在一起"
              >
                A–Z
              </button>
              <button
                type="button"
                className="filter-chip"
                aria-pressed={list.view.order === "random"}
                onClick={() => list.setOrder("random")}
                title="再点一次换一种排法"
              >
                随机
              </button>
            </div>

            <div className="desktop-footer-group" role="group" aria-label="每页条数">
              <span className="desktop-footer-label">每页</span>
              {PAGE_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  className="filter-chip tnum"
                  aria-pressed={list.pageSize === size}
                  onClick={() => list.setPageSize(size)}
                >
                  {size}
                </button>
              ))}
            </div>

            <Pager
              page={list.current}
              pages={list.pages}
              onPage={list.setPage}
              pageStart={list.pageStart}
              pageSize={list.pageSize}
              total={list.filtered.length}
              compact
              inputId="phrase-page-jump"
            />
          </footer>
        )}
      </div>
    </>
  );
}
