import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { MasteryToggle } from "@/components/shared/MasteryToggle";
import { WordForms, WordGloss, WordHeadword, WordPos, formsOf } from "@/components/shared/WordText";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pager } from "@/components/shared/Pager";
import { WordSidebar } from "./WordSidebar";
import { useRegisterSearch } from "./searchFocus";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import { useWordList } from "@/hooks/useWordList";
import type { VocabStore } from "@/hooks/useVocabStore";
import { PAGE_SIZES, bucketLabel } from "@/lib/types";
import { publishTabProgress } from "@/lib/tabProgress";

export interface DesktopWordListProps {
  store: VocabStore;
}

/**
 * 桌面端词表。
 *
 * 结构与移动端**不是一回事**：左侧常驻工具列 + 右侧表格 + 底部分页。
 * 一屏看到的是 20 行而不是 12 行，筛选改完立刻生效，没有抽屉、没有「确定」。
 *
 * 键盘：j/↓ 下移、k/↑ 上移、空格标记当前行、g 聚焦等级、/ 搜索。
 * 游标只影响高亮与空格的作用对象，不会抢走 Tab 焦点 ——
 * 列表本身仍然可以用 Tab 逐行进入（每行只有一个按钮）。
 */
export function DesktopWordList({ store }: DesktopWordListProps) {
  const list = useWordList(store);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(-1);

  /*
   * 词性列宽按当前页最长的词性量出来，表头与每一行共用这一个值。
   *
   * 为什么不在 CSS 里写 `auto`：表头 `.desktop-columns` 和每一条 `.desktop-entry`
   * 是**互相独立的 grid**，各自的 `auto` 只按自己的内容算 —— 表头按「词性」两个字
   * 算成 2 个字符宽，行按 `prep., conj.(A2), adv.(A2)` 算成 20 个字符，两者必然
   * 错位。用 `<table>` 会天然共享列宽，但整张表要为每行重排，200 行时翻页明显卡。
   *
   * 所以量一次：把这一页所有词性串渲染到一个不可见的探针里，取最宽的
   * `scrollWidth`，写成 `.desktop-main` 上的自定义属性。9 成词性只有 2~3 个字符，
   * 但 `v., n.(B2), adj.(A2), adv.(B1)` 有这么宽 —— 列宽跟着最长的那个走，
   * 剩下的词性只是左侧对齐的一小段，读起来仍然是一列。
   *
   * 只量 20~200 行、只在翻页/换板块时重算，代价是一次同步排版，可接受。
   */
  const [posColumn, setPosColumn] = useState(0);
  const posProbeRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const probe = posProbeRef.current;
    if (!probe) return;
    /*
     * 逐条量、取最大值。整块量 `scrollWidth` 不行：探针是 nowrap，
     * 所有词性串会排成一行，量出来的是它们的总和（7000px 量级），
     * 列宽会直接把整张表挤出屏幕。
     */
    let widest = 0;
    for (const cell of probe.children) {
      widest = Math.max(widest, (cell as HTMLElement).offsetWidth);
    }
    setPosColumn(widest > 0 ? Math.ceil(widest) : 0);
  }, [list.rows]);

  useRegisterSearch(searchRef);
  useSearchShortcut(searchRef, true);

  // 换筛选 / 翻页后把游标收回列表顶部，否则它指向一个已经不存在的行
  const scopeKey = `${list.view.level}|${list.view.mode}|${list.view.initial}|${list.view.order}|${list.view.query}|${list.current}`;
  const lastScope = useRef(scopeKey);
  useEffect(() => {
    if (lastScope.current === scopeKey) return;
    lastScope.current = scopeKey;
    setCursor(-1);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scopeKey]);

  const rowRefs = useRef(new Map<number, HTMLLIElement>());

  /**
   * 游标移动：把目标行滚进可视区。
   *
   * `block: "nearest"` 是关键 —— 用默认的居中滚动，按住 j 连续下移时
   * 整张表会一直在动，眼睛反而跟不上。
   */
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
      const word = list.rows[index];
      if (!word) return;
      list.toggleMastery(word.key, !store.mastered.has(word.key));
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
   * 把板块进度发布给顶栏页签（「词表 A1 232/900」）。
   *
   * 内容区不再单独占一行显示进度 —— 它要说的和页签上那串数字是同一件事。
   */
  useEffect(() => {
    publishTabProgress({
      scope: list.progress.scope === "ALL" ? "全库" : bucketLabel(list.progress.scope),
      mastered: list.progress.mastered,
      total: list.progress.total,
    });
    return () => publishTabProgress(null);
  }, [list.progress.mastered, list.progress.scope, list.progress.total]);

  const reason = list.view.query
    ? `没有匹配「${list.view.query}」的词`
    : list.view.mode === "done"
      ? `${list.view.level === "ALL" ? "全库" : bucketLabel(list.view.level)} 还没有标记已掌握的词`
      : `${list.view.level === "ALL" || list.view.query ? "全库" : bucketLabel(list.view.level)} 里没有符合条件的词`;

  return (
    <>
      <WordSidebar controller={list} searchRef={searchRef} />

      <div
        className="desktop-main"
        style={
          posColumn > 0 ? ({ "--pos-col": `${posColumn}px` } as React.CSSProperties) : undefined
        }
      >
        {/*
         * 量词性列宽的探针：这一页所有词性串排成一行，不可见、不占位、
         * 不进无障碍树。宽度取它的 scrollWidth —— 即最长的那条。
         */}
        <span ref={posProbeRef} className="desktop-pos-probe" aria-hidden="true">
          {list.rows.map((word) => (
            <span key={word.key}>{word.pos} </span>
          ))}
        </span>

        <div className="desktop-columns" aria-hidden="true">
          <span>单词</span>
          <span>词性</span>
          <span>释义</span>
          <span>词形</span>
          <span>掌握</span>
        </div>

        <div ref={scrollRef} className="desktop-scroll">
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
              className="desktop-empty"
              icon={<ListFilter aria-hidden="true" />}
              reason={reason}
              hint={
                list.view.initial !== "all"
                  ? "首字母这一档可能没有词，换一个再看。"
                  : "换个筛选条件，或回到全部等级。"
              }
              onReset={list.reset}
            />
          ) : (
            <ol
              className="desktop-entries"
              role="list"
              aria-label="词条"
              start={list.pageStart + 1}
              data-testid="word-entries"
              data-total={list.filtered.length}
            >
              {list.rows.map((word, index) => {
                const forms = formsOf(store.families.get(word.word));
                const mastered = store.mastered.has(word.key);
                return (
                  <li
                    key={word.key}
                    ref={(node) => {
                      if (node) rowRefs.current.set(index, node);
                      else rowRefs.current.delete(index);
                    }}
                    data-key={word.key}
                    data-row-index={list.pageStart + index + 1}
                    data-forms={forms.length}
                    data-cursor={index === cursor ? "true" : undefined}
                    data-mastered={mastered ? "true" : "false"}
                    className="desktop-entry"
                    onMouseEnter={() => setCursor(index)}
                  >
                    <WordHeadword word={word} />
                    <WordPos pos={word.pos} />
                    <WordGloss gloss={word.gloss} bare />
                    {forms.length > 0 ? (
                      <WordForms forms={forms} />
                    ) : (
                      <span className="forms" aria-hidden="true">
                        {store.familiesLoading && word.familySize > 0 ? "…" : ""}
                      </span>
                    )}
                    <MasteryToggle
                      mastered={mastered}
                      label={`已掌握 ${word.word}`}
                      onToggle={() => list.toggleMastery(word.key, !mastered)}
                    />
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {!list.loading && !list.empty && (
          <footer className="desktop-footer">
            {/*
              排序与每页条数放在这里而不是侧栏：它们改的是「怎么看」而不是
              「看哪些」，和翻页是同一类动作。侧栏只留真正筛选结果集的条件。
            */}
            <div className="desktop-footer-group" role="group" aria-label="排序">
              <span className="desktop-footer-label">排序</span>
              <button
                type="button"
                className="filter-chip"
                aria-pressed={list.view.order === "default"}
                onClick={() => list.setOrder("default")}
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
              inputId="word-page-jump"
            />
          </footer>
        )}
      </div>
    </>
  );
}
