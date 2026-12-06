import { useCallback, useEffect, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { MasteryToggle } from "@/components/shared/MasteryToggle";
import { SentenceChinese, SentenceEnglish, SentenceMeta } from "@/components/shared/SentenceText";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pager } from "@/components/shared/Pager";
import { SentenceSidebar } from "./SentenceSidebar";
import { useSentenceList } from "@/hooks/useSentenceList";
import type { VocabStore } from "@/hooks/useVocabStore";
import { PAGE_SIZES } from "@/lib/types";
import { publishTabProgress } from "@/lib/tabProgress";

export interface DesktopSentenceListProps {
  store: VocabStore;
}

/**
 * 桌面端短句页。
 *
 * 每行一列一件事：英文 / 中文 / 出处（等级 · 主题 · 单元）/ 勾选。
 * 移动端那种三行堆叠在大屏上会让每条句子占掉 90px，一屏只有 8 条；
 * 换成一列一行后同样高度能看 20 条，而且中英刚好左右对照 —— 这正是
 * 「中英对照学句子」最想要的排版。
 */
export function DesktopSentenceList({ store }: DesktopSentenceListProps) {
  const list = useSentenceList(store);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(-1);

  const scopeKey = `${list.view.group}|${list.view.topic}|${list.view.title}|${list.view.mode}|${list.view.order}|${list.current}`;
  const lastScope = useRef(scopeKey);
  useEffect(() => {
    if (lastScope.current === scopeKey) return;
    lastScope.current = scopeKey;
    setCursor(-1);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scopeKey]);

  const moveCursor = useCallback(
    (next: number) => {
      const bounded = Math.min(Math.max(0, next), list.rows.length - 1);
      setCursor(bounded);
      document
        .querySelector(`li[data-row-cursor-index="${bounded}"]`)
        ?.scrollIntoView({ block: "nearest" });
    },
    [list.rows.length],
  );

  const toggleAt = useCallback(
    (index: number) => {
      const sentence = list.rows[index];
      if (!sentence) return;
      list.toggleMastery(sentence.key, !store.mastered.has(sentence.key));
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

  useEffect(() => {
    publishTabProgress({
      scope: list.view.group ? "本组" : "全库",
      mastered: list.progress.mastered,
      total: list.progress.total,
    });
    return () => publishTabProgress(null);
  }, [list.progress.mastered, list.progress.total, list.view.group]);

  return (
    <>
      <SentenceSidebar controller={list} />

      <div className="desktop-main">
        <div className="desktop-columns desktop-columns-sentences" aria-hidden="true">
          <span>英文</span>
          <span>中文</span>
          <span>出处</span>
          <span>掌握</span>
        </div>

        <div ref={scrollRef} className="desktop-scroll">
          {list.loading ? (
            <p className="desktop-status" role="status">
              正在载入短句…
            </p>
          ) : list.empty ? (
            <EmptyState
              className="desktop-empty"
              icon={<ListFilter aria-hidden="true" />}
              reason={
                list.view.mode === "done"
                  ? "这一组还没有标记已掌握的句子"
                  : "这一组里没有符合条件的句子"
              }
              hint="换个来源或主题再看。"
              onReset={list.reset}
            />
          ) : (
            <ol
              className="desktop-entries"
              role="list"
              aria-label="短句"
              start={list.pageStart + 1}
              data-testid="sentence-entries"
              data-total={list.filtered.length}
            >
              {list.rows.map((sentence, index) => {
                const mastered = store.mastered.has(sentence.key);
                return (
                  <li
                    key={sentence.key}
                    data-key={sentence.key}
                    data-row-index={list.pageStart + index + 1}
                    data-row-cursor-index={index}
                    data-cursor={index === cursor ? "true" : undefined}
                    data-mastered={mastered ? "true" : "false"}
                    className="desktop-sentence"
                    onMouseEnter={() => setCursor(index)}
                  >
                    <SentenceEnglish sentence={sentence} />
                    <SentenceChinese sentence={sentence} />
                    <SentenceMeta sentence={sentence} />
                    <MasteryToggle
                      mastered={mastered}
                      label={`已掌握 ${sentence.en}`}
                      onToggle={() => list.toggleMastery(sentence.key, !mastered)}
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
                aria-pressed={list.view.order === "default"}
                onClick={() => list.setOrder("default")}
              >
                原序
              </button>
              <button
                type="button"
                className="filter-chip"
                aria-pressed={list.view.order === "random"}
                onClick={() => list.setOrder("random")}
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
              inputId="sentence-page-jump"
            />
          </footer>
        )}
      </div>
    </>
  );
}
