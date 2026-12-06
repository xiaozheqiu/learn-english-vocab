import { useEffect, useRef } from "react";
import { ListFilter, Search, X } from "lucide-react";
import { MasteryToggle } from "@/components/shared/MasteryToggle";
import { WordForms, WordGloss, WordHeadword, formsOf } from "@/components/shared/WordText";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pager } from "@/components/shared/Pager";
import { MobileWordFilterSheet } from "./MobileWordFilterSheet";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import { useWordList } from "@/hooks/useWordList";
import type { VocabStore } from "@/hooks/useVocabStore";
import { bucketLabel } from "@/lib/types";
import { publishTabProgress } from "@/lib/tabProgress";

export interface MobileWordListProps {
  store: VocabStore;
  /**
   * 这一页当前是否可见。
   *
   * `PageSlot` 让两页都常驻（保住滚动位置），于是两个搜索框同时挂在文档里。
   * `useSearchShortcut` 若无条件注册，按 `/` 会两边都抢焦点 —— 后注册的那个赢，
   * 表现为「在词表按 / 结果焦点跑到短句的搜索框」。所以显式传可见性。
   */
  active: boolean;
}

/**
 * 移动端词表。
 *
 * 形态：工具行（搜索 + 筛选按钮）→ 进度 → 滚动列表 → 固定底部分页。
 * 筛选走底部抽屉，抽屉里改的是草稿，点「确定」才生效 —— 这是为手指设计的：
 * 抽屉盖住列表、条件改动不惊动列表，避免「选到一半整页已经变空」。
 */
export function MobileWordList({ store, active }: MobileWordListProps) {
  const list = useWordList(store, active);
  const input = useRef<HTMLInputElement>(null);

  useSearchShortcut(input, active);

  /*
   * 翻页 / 换筛选后回到列表顶部。
   *
   * 否则从第 3 页翻到第 4 页，人还停在上一页中间的位置。切到短句再切回来
   * 不触发这里（滚动位置由 PageSlot 保住），只有「内容换了」才归零。
   */
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = `${list.view.level}|${list.view.mode}|${list.view.initial}|${list.view.order}|${list.view.query}|${list.current}`;
  const lastKey = useRef(scrollKey);
  useEffect(() => {
    if (lastKey.current === scrollKey) return;
    lastKey.current = scrollKey;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scrollKey]);

  /*
   * 把板块进度发布给导航。
   *
   * 「A1 232/900」这行从页面里挪到 tab 标签右侧之后，中间的进度行就空了 ——
   * 一屏能多放一条词。数据仍然由这里算（它知道当前等级、搜索态、掌握表），
   * 导航只是显示者。
   */
  useEffect(() => {
    publishTabProgress({
      scope: list.progress.scope === "ALL" ? "全库" : bucketLabel(list.progress.scope),
      mastered: list.progress.mastered,
      total: list.progress.total,
    });
    return () => publishTabProgress(null);
  }, [list.progress.mastered, list.progress.scope, list.progress.total]);

  const emptyHint = list.view.query
    ? "换个关键词，或清空筛选继续找。"
    : list.view.initial !== "all"
      ? "首字母这一档可能没有词，换个条件再看。"
      : "换个筛选条件，或回到全库继续找。";

  const reason = list.view.query
    ? `没有匹配「${list.view.query}」的词`
    : list.view.mode === "done"
      ? `${list.view.level === "ALL" ? "全库" : bucketLabel(list.view.level)} 还没有标记已掌握的词`
      : `${list.view.level === "ALL" || list.view.query ? "全库" : bucketLabel(list.view.level)} 里没有符合条件的词`;

  return (
    <div className="mobile-page">
      <div>
        <div className="mobile-tools">
          <div className="mobile-search">
            <Search aria-hidden="true" />
            <label className="sr-only" htmlFor="word-search">
              搜索单词
            </label>
            <input
              id="word-search"
              ref={input}
              type="search"
              value={list.view.query}
              onChange={(event) => list.setQuery(event.target.value)}
              placeholder="搜索单词"
              autoComplete="off"
              spellCheck={false}
            />
            {list.view.query && (
              <button
                type="button"
                className="mobile-search-clear"
                onClick={() => {
                  list.setQuery("");
                  input.current?.focus();
                }}
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <MobileWordFilterSheet controller={list} />
        </div>
      </div>

      <div ref={scrollRef} className="mobile-list">
        {store.loadError && (
          <p
            className="m-3 rounded-card border border-danger/25 bg-danger-wash px-3 py-2 text-[13px] text-danger"
            role="alert"
          >
            {store.loadError}
          </p>
        )}

        {list.loading ? (
          <p className="desktop-status" role="status">
            正在加载
            {list.searching || list.view.level === "ALL"
              ? "全部等级"
              : bucketLabel(list.view.level)}
            …
          </p>
        ) : list.empty ? (
          <EmptyState
            className="mobile-empty"
            icon={<ListFilter aria-hidden="true" />}
            reason={reason}
            hint={emptyHint}
            onReset={list.reset}
          />
        ) : (
          <ol
            className="mobile-entries"
            role="list"
            aria-label="词条"
            start={list.pageStart + 1}
            data-testid="word-entries"
            data-total={list.filtered.length}
          >
            {list.rows.map((word, index) => {
              const forms = formsOf(store.families.get(word.word));
              return (
                <li
                  key={word.key}
                  data-key={word.key}
                  data-row-index={list.pageStart + index + 1}
                  data-forms={forms.length}
                  className="mobile-entry"
                >
                  <div className="mobile-entry-text">
                    <p className="mobile-headword-line">
                      <WordHeadword word={word} />
                      <WordGloss gloss={word.gloss} />
                    </p>
                    {forms.length > 0 ? (
                      <WordForms forms={forms} />
                    ) : store.familiesLoading && word.familySize > 0 ? (
                      <span className="forms" aria-hidden="true">
                        …
                      </span>
                    ) : null}
                  </div>
                  <MasteryToggle
                    mastered={store.mastered.has(word.key)}
                    label={`已掌握 ${word.word}`}
                    onToggle={() => list.toggleMastery(word.key, !store.mastered.has(word.key))}
                  />
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {!list.loading && !list.empty && (
        <footer className="mobile-footer">
          <Pager
            page={list.current}
            pages={list.pages}
            onPage={list.setPage}
            inputId="word-page-jump"
          />
        </footer>
      )}
    </div>
  );
}
