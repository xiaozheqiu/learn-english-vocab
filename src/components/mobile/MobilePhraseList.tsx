import { useEffect, useRef } from "react";
import { ListFilter, Search, X } from "lucide-react";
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
import { MobilePhraseFilterSheet } from "./MobilePhraseFilterSheet";
import { usePhraseList } from "@/hooks/usePhraseList";
import type { VocabStore } from "@/hooks/useVocabStore";
import { PHRASE_KIND_LABELS } from "@/lib/phrases";
import { publishTabProgress } from "@/lib/tabProgress";

export interface MobilePhraseListProps {
  store: VocabStore;
  /** 这一页当前是否可见（理由同 MobileSentenceList：常驻页不该抢首屏带宽） */
  active: boolean;
}

/**
 * 移动端词组页。
 *
 * 行内两行：
 *
 *   词组 + 词性 + 等级标签         ← 主行，字号大
 *   释义 · 类别                    ← 次行，字号小
 *
 * 没有搜索框旁边那排独立按钮 —— 类别与等级都在抽屉里。理由与另两页一致：
 * 抽屉盖住列表、条件改动不惊动列表，避免「选到一半整页已经变空」。
 */
export function MobilePhraseList({ store, active }: MobilePhraseListProps) {
  const list = usePhraseList(store, active);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = `${list.view.kind}|${list.view.level}|${list.view.mode}|${list.view.order}|${list.view.query}|${list.current}`;
  const lastKey = useRef(scrollKey);
  useEffect(() => {
    if (lastKey.current === scrollKey) return;
    lastKey.current = scrollKey;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scrollKey]);

  /*
   * 把当前范围的进度发布给导航（「短语动词 12/955」）。
   *
   * 与另两页同一套：页面里不单独占一行显示进度条。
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
    <div className="mobile-page">
      <div>
        {/*
          搜索框放在工具行里（与词表页一致）。这一页的搜索比另外两页更重要：
          词组最典型的用法是「想不起来那个说法」——知道「提出」但不知道
          `put forward`，此时唯一能用的入口就是中文搜释义。
        */}
        <div className="mobile-tools">
          <div className="mobile-search">
            <Search aria-hidden="true" />
            <label className="sr-only" htmlFor="phrase-search">
              搜索词组或释义
            </label>
            <input
              id="phrase-search"
              type="search"
              value={list.view.query}
              onChange={(event) => list.setQuery(event.target.value)}
              placeholder="搜索词组或释义"
              autoComplete="off"
              spellCheck={false}
            />
            {list.view.query && (
              <button
                type="button"
                className="mobile-search-clear"
                onClick={() => list.setQuery("")}
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <MobilePhraseFilterSheet controller={list} />
        </div>
      </div>

      <div ref={scrollRef} className="mobile-list">
        {list.loading ? (
          <p className="desktop-status" role="status">
            正在载入词组…
          </p>
        ) : list.empty ? (
          <EmptyState
            className="mobile-empty"
            icon={<ListFilter aria-hidden="true" />}
            reason={reason}
            hint={list.view.query ? "换个关键词，或清空筛选继续找。" : "换个类别或等级再看。"}
            onReset={list.reset}
          />
        ) : (
          <ol
            className="mobile-entries"
            role="list"
            aria-label="词组"
            start={list.pageStart + 1}
            data-testid="phrase-entries"
            data-total={list.filtered.length}
          >
            {list.rows.map((phrase, index) => (
              <li
                key={phrase.key}
                data-key={phrase.key}
                data-row-index={list.pageStart + index + 1}
                data-kind={phrase.kind}
                data-level={phrase.level}
                data-mastered={store.mastered.has(phrase.key) ? "true" : "false"}
                className="mobile-entry mobile-phrase"
              >
                <div className="mobile-entry-text">
                  <p className="mobile-headword-line">
                    <PhraseHeadword phrase={phrase} />
                    <PhraseLevelTag level={phrase.level} />
                    <PhrasePos pos={phrase.pos} />
                  </p>
                  <p className="mobile-phrase-sub">
                    <PhraseGloss gloss={phrase.zh} />
                    <PhraseKindTag phrase={phrase} />
                  </p>
                  <PhraseExample example={phrase.example} />
                </div>
                <MasteryToggle
                  mastered={store.mastered.has(phrase.key)}
                  label={`已掌握 ${phrase.en}`}
                  onToggle={() => list.toggleMastery(phrase.key, !store.mastered.has(phrase.key))}
                />
              </li>
            ))}
          </ol>
        )}
      </div>

      {!list.loading && !list.empty && (
        <footer className="mobile-footer">
          <Pager
            page={list.current}
            pages={list.pages}
            onPage={list.setPage}
            inputId="phrase-page-jump"
          />
        </footer>
      )}
    </div>
  );
}
