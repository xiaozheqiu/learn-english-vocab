import type { RefObject } from "react";
import { Search, X } from "lucide-react";
import type { WordListController } from "@/hooks/useWordList";
import { INITIALS } from "@/lib/listView";
import { LEVELS, PHRASE_LEVEL, bucketLabel, type MasteryFilter } from "@/lib/types";

const MODES: readonly { value: MasteryFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
];

/**
 * 桌面端词表的左侧工具列。
 *
 * **没有「确定」按钮**。桌面端的每一次点击都是即时的：点等级就换等级，
 * 点「未掌握」就换掌握状态。抽屉那套「草稿 + 一次提交」是为触摸发明的 ——
 * 手指容易误触、窄屏放不下预览，所以先攒再交；而鼠标点击本身就是明确的，
 * 再要求多点一次「确定」，等于把「我已经决定了」表达两遍。
 *
 * 等级这一栏是**一排等宽按钮**，不带进度条、不带条数：侧栏底部那块深绿卡片
 * 已经回答了「当前这一段学了多少」，等级按钮再各自带一条进度就成了同一个
 * 信息印七遍 —— 而且七条短条并排时长度差被压平，谁也读不出来。按钮只回答
 * 「看哪一栏」，那是它唯一的职责。
 *
 * 「排序」与「每页条数」不在这里：它们改的是**怎么看**，不是**看哪些**，
 * 放进筛选区会让人误以为它们也影响结果集。两者都在表格底栏（DesktopWordList）。
 */
function WordSidebar({
  controller,
  searchRef,
}: {
  controller: WordListController;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  const { view, setLevel, setInitial, setMode } = controller;

  return (
    <aside className="desktop-sidebar" aria-label="词表工具">
      <div className="desktop-search">
        <Search aria-hidden="true" />
        <label className="sr-only" htmlFor="word-search">
          搜索单词
        </label>
        <input
          id="word-search"
          ref={searchRef}
          type="search"
          value={view.query}
          onChange={(event) => controller.setQuery(event.target.value)}
          placeholder="搜索单词"
          autoComplete="off"
          spellCheck={false}
        />
        {view.query ? (
          <button
            type="button"
            className="desktop-search-clear"
            onClick={() => {
              controller.setQuery("");
              searchRef.current?.focus();
            }}
            aria-label="清空搜索"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : (
          <kbd aria-hidden="true">/</kbd>
        )}
      </div>

      <section className="desktop-facet" aria-labelledby="desktop-level-title">
        <h2 id="desktop-level-title" className="desktop-facet-title">
          等级
        </h2>
        <div
          className="desktop-level-chips"
          role="group"
          aria-labelledby="desktop-level-title"
          data-testid="filter-level"
        >
          {[...LEVELS, PHRASE_LEVEL].map((level) => (
            <button
              key={level}
              type="button"
              className="filter-chip"
              aria-pressed={view.level === level}
              onClick={() => setLevel(level)}
            >
              {bucketLabel(level)}
            </button>
          ))}
          <button
            type="button"
            className="filter-chip"
            aria-pressed={view.level === "ALL"}
            onClick={() => setLevel("ALL")}
          >
            全部
          </button>
        </div>
      </section>

      <section className="desktop-facet" aria-labelledby="desktop-initial-title">
        <h2 id="desktop-initial-title" className="desktop-facet-title">
          首字母
        </h2>
        <div
          className="desktop-segment-grid"
          role="group"
          aria-labelledby="desktop-initial-title"
          data-testid="filter-initial"
        >
          <button
            type="button"
            className="filter-chip"
            aria-label="全部字母"
            aria-pressed={view.initial === "all"}
            onClick={() => setInitial("all")}
          >
            ·
          </button>
          {INITIALS.map((letter) => (
            <button
              key={letter}
              type="button"
              className="filter-chip uppercase tnum"
              aria-label={`${letter.toUpperCase()} 开头`}
              aria-pressed={view.initial === letter}
              onClick={() => setInitial(letter)}
            >
              {letter}
            </button>
          ))}
        </div>
      </section>

      <section className="desktop-facet" aria-labelledby="desktop-mode-title">
        <h2 id="desktop-mode-title" className="desktop-facet-title">
          掌握状态
        </h2>
        <div
          className="desktop-segment-wide"
          role="group"
          aria-labelledby="desktop-mode-title"
          data-testid="filter-mode"
        >
          {MODES.map((item) => (
            <button
              key={item.value}
              type="button"
              className="filter-chip"
              aria-pressed={view.mode === item.value}
              onClick={() => setMode(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/*
       * 底部总进度：它跟着**当前筛选范围**走（停在 A2 就是 A2 的进度），
       * 而不是固定的全库。上面那一列已经给了每个板块各自的数，
       * 这块回答的是「我现在看的这一段学了多少」。
       */}
      {controller.progress.total > 0 && (
        <div
          className="desktop-scope tnum"
          data-testid="scope-progress"
          data-scope={controller.progress.scope}
          data-mastered={controller.progress.mastered}
          data-total={controller.progress.total}
        >
          <div className="desktop-scope-label">
            {controller.progress.scope === "ALL" ? "全库" : bucketLabel(controller.progress.scope)}
          </div>
          <p className="desktop-scope-count">
            已掌握 <strong>{controller.progress.mastered}</strong> / {controller.progress.total}
          </p>
          <div className="desktop-scope-track" aria-hidden="true">
            <span style={{ width: `${controller.progress.ratio * 100}%` }} />
          </div>
        </div>
      )}
    </aside>
  );
}

export { WordSidebar };
