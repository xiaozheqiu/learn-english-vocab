import type { RefObject } from "react";
import { Search, X } from "lucide-react";
import type { PhraseListController } from "@/hooks/usePhraseList";
import { PHRASE_KIND_LABELS, PHRASE_KINDS } from "@/lib/phrases";
import type { PhraseMasteryFilter } from "@/lib/phraseView";
import type { Level } from "@/lib/types";

const MODES: readonly { value: PhraseMasteryFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
];

const LEVEL_OPTIONS: readonly Level[] = ["A1", "A2", "B1", "B2", "C1"];

/**
 * 桌面端词组页的左侧工具列。
 *
 * 三层结构，与词表侧栏同一套交互约定（每一下都即时生效）：
 *
 *   搜索 → 类别（带条数）→ 等级 → 掌握状态 → 底部进度
 *
 * ## 为什么「类别」是常驻展开的一栏，而「等级」要收一行
 *
 * 类别只有 5 个、名字最长 4 个字（`短语动词`），铺开最省一次点击；
 * 而且它是这一页的主筛选 —— 用户来这儿的第一件事就是选练哪一类。
 * 等级有 5 个选项、每条词组也都有等级，但它是次级条件：学哪个词组取决于
 * 「今天要写什么」，不是「B1 学完了吗」。所以排在类别下面、样式上也弱一档。
 *
 * ## 为什么没有「全部类别」以外的默认
 *
 * 默认落在「全部」：词组这一栏总量 5564 条，用户第一次点进来该看到全貌，
 * 而不是被关进某一类里。这与短句页「默认落到第一个主题」不同 ——
 * 那边默认全量要拉 31 片，这边一次全下，没有成本问题。
 */
function PhraseSidebar({
  controller,
  searchRef,
}: {
  controller: PhraseListController;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  const { view, setKind, setLevel, setMode, kinds, levels } = controller;

  return (
    <aside className="desktop-sidebar" aria-label="词组工具">
      <div className="desktop-search">
        <Search aria-hidden="true" />
        <label className="sr-only" htmlFor="phrase-search">
          搜索词组
        </label>
        <input
          id="phrase-search"
          ref={searchRef}
          type="search"
          value={view.query}
          onChange={(event) => controller.setQuery(event.target.value)}
          placeholder="搜索词组或释义"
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

      <section className="desktop-facet" aria-labelledby="desktop-phrase-kind-title">
        <h2 id="desktop-phrase-kind-title" className="desktop-facet-title">
          类别
        </h2>
        <div
          className="desktop-facet-stack"
          role="group"
          aria-labelledby="desktop-phrase-kind-title"
          data-testid="phrase-filter-kind"
        >
          <button
            type="button"
            className="filter-chip filter-chip-wide"
            aria-pressed={view.kind === ""}
            onClick={() => setKind("")}
          >
            <span className="filter-chip-label">全部类别</span>
            <span className="filter-chip-count">{controller.all.length}</span>
          </button>
          {PHRASE_KINDS.map((kind) => {
            const stat = kinds.find((item) => item.kind === kind);
            return (
              <button
                key={kind}
                type="button"
                className="filter-chip filter-chip-wide"
                aria-pressed={view.kind === kind}
                title={PHRASE_KIND_LABELS[kind].hint}
                onClick={() => setKind(kind)}
              >
                <span className="filter-chip-label">{PHRASE_KIND_LABELS[kind].label}</span>
                <span className="filter-chip-count">{stat?.total ?? 0}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="desktop-facet" aria-labelledby="desktop-phrase-level-title">
        <h2 id="desktop-phrase-level-title" className="desktop-facet-title">
          等级
        </h2>
        <div
          className="desktop-facet-level-chips"
          role="group"
          aria-labelledby="desktop-phrase-level-title"
          data-testid="phrase-filter-level"
        >
          <button
            type="button"
            className="filter-chip"
            aria-pressed={view.level === ""}
            onClick={() => setLevel("")}
          >
            全部
          </button>
          {LEVEL_OPTIONS.map((level) => {
            const count = levels.get(level) ?? 0;
            return (
              <button
                key={level}
                type="button"
                className="filter-chip tnum"
                aria-pressed={view.level === level}
                title={`${count} 条`}
                onClick={() => setLevel(level)}
              >
                {level}
              </button>
            );
          })}
        </div>
      </section>

      <section className="desktop-facet" aria-labelledby="desktop-phrase-mode-title">
        <h2 id="desktop-phrase-mode-title" className="desktop-facet-title">
          掌握状态
        </h2>
        <div
          className="desktop-segment-wide"
          role="group"
          aria-labelledby="desktop-phrase-mode-title"
          data-testid="phrase-filter-mode"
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

      {controller.progress.total > 0 && (
        <div
          className="desktop-scope tnum"
          data-testid="phrase-scope-progress"
          data-mastered={controller.progress.mastered}
          data-total={controller.progress.total}
        >
          <div className="desktop-scope-label">
            {view.kind ? PHRASE_KIND_LABELS[view.kind].label : "全部类别"}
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

export { PhraseSidebar };
