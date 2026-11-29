import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ListFilter } from "lucide-react";
import { FilterBar, type FilterDraft } from "./FilterBar";
import { Pager } from "./Pager";
import { ScopeProgress } from "./ScopeProgress";
import { WordRow as MemoRow } from "./WordRow";
import { Button } from "@/components/ui/button";
import {
  applyOrder,
  filterWords,
  loadListView,
  saveListView,
  scopeProgress,
  type InitialFilter,
  type ListCriteria,
  type ListView,
} from "@/lib/listView";
import { usePageActive } from "@/hooks/usePageActive";
import { useScrollKeeper } from "@/hooks/useScrollKeeper";
import type { VocabStore } from "@/hooks/useVocabStore";
import {
  BUCKETS,
  bucketLabel,
  type LevelFilter,
  type MasteryFilter,
  type PageSize,
} from "@/lib/types";

export interface WordListPageProps {
  store: VocabStore;
}

/**
 * 新种子。
 *
 * 用毫秒时间戳而不是 Math.random()：它的取值天然不重复，且人眼可读 ——
 * 将来要复现「那天那次乱序」时，localStorage 里存的就是一个能对上的数字。
 */
function nextSeed(): number {
  return Date.now();
}

/** 词表页（§5 F1 / §9 验收 2、3） */
export function WordListPage({ store }: WordListPageProps) {
  const active = usePageActive();
  /**
   * 筛选条件 + 页码整体是一个视图对象，并且持久化。
   *
   * 之前 level / mode / query / page 是四个独立的 useState：切 tab 靠常驻面板
   * 侥幸留着，一旦刷新、或被系统回收后重新打开，全部回到「默认等级 · 第 1 页」——
   * 从第 1 页翻到第 3 页再刷新，等于从头再筛一遍。现在以 localStorage 为初值，
   * 每次变化写回（隐私模式下写失败就退回纯内存行为，不影响使用）。
   */
  const [view, setView] = useState<ListView>(() => loadListView(store.prefs.defaultLevel));
  const [pageSize, setPageSize] = useState<PageSize>(store.prefs.pageSize);

  useEffect(() => saveListView(view), [view]);
  useEffect(() => setPageSize(store.prefs.pageSize), [store.prefs.pageSize]);

  /**
   * 偏好里的「默认等级」被用户改过才跟着切，并且跳过首次执行：
   * 首次必须用恢复出来的视图，否则持久化的等级会被默认值当场覆盖。
   */
  const seenDefaultLevel = useRef(store.prefs.defaultLevel);
  useEffect(() => {
    if (seenDefaultLevel.current === store.prefs.defaultLevel) return;
    seenDefaultLevel.current = store.prefs.defaultLevel;
    setView((current) => ({ ...current, level: store.prefs.defaultLevel, page: 1 }));
  }, [store.prefs.defaultLevel]);

  // 按等级 / 搜索加载分包
  // 只依赖稳定的 ensureLevels：依赖整个 store 会在每次 words 变化后重跑，形成自激循环
  const { ensureLevels } = store;
  /**
   * 跨等级浏览只发生在搜索上：搜一个词时不该被「当前停在 A1」挡住。
   * 首字母不在此列 —— 它是普通筛选条件，在当前等级内生效（见 lib/listView.ts）。
   */
  const searching = Boolean(view.query.trim());
  useEffect(() => {
    void ensureLevels(searching ? "ALL" : view.level);
  }, [ensureLevels, searching, view.level]);

  /**
   * 筛选 + 排序。
   *
   * 排序放在筛选之后：先定「这一屏该有哪几条」，再决定它们的先后 ——
   * 反过来会让页数先按乱序算一遍，白做一次全量洗牌。
   *
   * 乱序的种子来自 view，所以同一轮内顺序稳定：翻页、勾选、切标签页都不会变，
   * 只有重新点一次「确定」换种子才重排。
   */
  const filtered = useMemo(
    () => applyOrder(filterWords(store.words, view, store.mastered), view.order, view.seed),
    [store.mastered, store.words, view],
  );

  /**
   * 抽屉里的预览条数：按**草稿**条件算，不吃已生效的条件。
   * 只读 words / mastered，所以搜索框每敲一个字不会连带重算一遍筛选结果。
   */
  const countFor = useCallback(
    (criteria: ListCriteria) => filterWords(store.words, criteria, store.mastered).length,
    [store.mastered, store.words],
  );

  /**
   * 板块掌握进度：分母是板块总词数，不吃搜索词与掌握筛选。
   * 搜索时列表本来就跨等级，进度也跟着报全库，否则数字和列表对不上。
   */
  const progressScope: LevelFilter = searching ? "ALL" : view.level;
  const progress = useMemo(
    () => scopeProgress(store.words, progressScope, store.mastered),
    [progressScope, store.mastered, store.words],
  );

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(view.page, pages);
  const pageStart = (current - 1) * pageSize;
  const rows = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageSize, pageStart],
  );

  /**
   * 自测用的释义与「出哪些题」。
   *
   * 题面是中文，所以自测**必须**有释义 —— 它和中文模式共用同一份缓存与
   * `ensureGlosses`，不另开一条加载路径。入口点开时把当前板块补齐。
   */
  /*
   * 当前视图要的等级，数据是不是已经进了 state。
   *
   * 判据必须看 `store.words`，不能看 `isLoaded()`：后者在模块 import 完成时就
   * 变 true，而 setWords 要到下一轮渲染才生效 —— 中间那一帧 filtered 仍是空，
   * 页码会被当成越界夹回第 1 页，持久化的第 3 页当场丢失。
   *
   * 看 state 就没有这个时间差：state 里有这个等级的词，才可能存在「有结果但被
   * 判成空」的情况。首屏只加载默认等级（见 useVocabStore），所以停在 A2 的人
   * 刷新时会先显示加载态，等 A2 真到了再判定页码与空态。
   */
  const loadedLevels = useMemo(() => {
    const levels = new Set<string>();
    for (const word of store.words) levels.add(word.level);
    return levels;
  }, [store.words]);
  const scopeLoaded =
    searching || view.level === "ALL"
      ? BUCKETS.every((level) => loadedLevels.has(level))
      : loadedLevels.has(view.level);
  useEffect(() => {
    if (!scopeLoaded) return;
    if (view.page > pages) setView((value) => ({ ...value, page: pages }));
  }, [scopeLoaded, pages, view.page]);

  const setPage = useCallback((page: number) => {
    setView((value) => ({ ...value, page: Math.max(1, page) }));
  }, []);

  /**
   * 表格区自己滚动（头部与底部分页固定）。
   * 切到别的页面再回来时位置要还在；而翻页 / 换筛选后必须回到顶部 ——
   * 否则从第 3 页翻到第 4 页，人还停在第 3 页中间的位置。 */
  const scroll = useScrollKeeper<HTMLDivElement>(active);
  const scrollKey = `${view.level}|${view.mode}|${view.initial}|${view.order}|${view.query}|${current}`;
  const lastScrollKey = useRef(scrollKey);
  useEffect(() => {
    if (lastScrollKey.current === scrollKey) return;
    lastScrollKey.current = scrollKey;
    scroll.reset();
  }, [scroll, scrollKey]);

  /**
   * 掌握切换的稳定回调。行组件拿到的是同一个函数 + 自己的 key，
   * 这样 memo 生效；否则每次渲染全部行组件失效。
   */
  const { toggleMastery } = store;
  const onToggleMastery = useCallback(
    (key: string, next: boolean) => void toggleMastery([key], next),
    [toggleMastery],
  );

  /**
   * 展开词族时按需载入当前板块的词族分包。
   *
   * 依赖当前筛选的板块而不是「全部」：词族按板块拆包，用户在看 A1 时
   * 没有理由把 C1 的 12KB 也下下来。全库视图（ALL）或搜索时才取全部。
   */
  /*
   * 词族随列表一起载入，不再等用户点开。
   *
   * 早先词形藏在「更多」按钮后面，所以只在点击时才拉分包。现在词形常驻每一行，
   * 那套按需机制就成了「不点就永远看不到」—— 必须在这里主动载入。
   *
   * 范围跟随当前板块：停在 A1 的人不该为 C1 的 44KB 付流量。搜索跨等级，走 ALL。
   */
  const { ensureFamilies } = store;
  const familyScope: LevelFilter = searching || view.level === "ALL" ? "ALL" : view.level;
  useEffect(() => {
    void ensureFamilies(familyScope);
  }, [ensureFamilies, familyScope]);

  /**
   * 加载态看的是「当前视图那个等级到了没」，不是「有没有任何词」。
   *
   * 首屏只加载默认等级，停在 A2 的人刷新时 words 里只有 A1 —— 此时结果为空
   * 是「还没加载」，不是「A2 里没有符合条件的词」。用 store.loadingWords 判断
   * 更不行：A1 一到手它就落了 false，于是会先闪一屏空态。
   */
  const loading = !scopeLoaded;
  const empty = scopeLoaded && filtered.length === 0;

  /**
   * 「确定」才生效：等级 / 掌握状态 / 每页条数一次性提交，页码回到第 1 页。
   * 抽屉里的点击只改草稿，所以在按下确定之前列表一行都没动。
   */
  const onApplyFilter = useCallback(
    (next: FilterDraft) => {
      setView((value) => ({
        ...value,
        level: next.level,
        mode: next.mode,
        initial: next.initial,
        order: next.order,
        /**
         * 每次「确定」都换一颗种子，等于再点一次就重洗一遍。
         *
         * 不另做一个「换一批」按钮：乱序这件事本来就没有别的操作需要它，
         * 多一个按钮只是把同一次动作拆成两个入口 —— 想重排就打开筛选再点一次确定。
         * 回到「默认」时种子归零，下次切回随机是干净的一轮，不会沿用上一轮的排法。
         */
        seed: next.order === "random" ? nextSeed() : 0,
        page: 1,
      }));
      if (next.pageSize !== pageSize) {
        setPageSize(next.pageSize);
        void store.setPrefs({ pageSize: next.pageSize });
      }
    },
    [pageSize, store],
  );

  const resetAll = useCallback(() => {
    setView((value) => ({
      ...value,
      level: "ALL",
      mode: "all",
      initial: "all",
      order: "default",
      seed: 0,
      query: "",
      page: 1,
    }));
  }, []);

  return (
    <div className="word-list">
      <div className="word-list-content">
        <aside className="word-list-sidebar" aria-label="词表工具">
          <FilterBar
            level={view.level}
            mode={view.mode}
            initial={view.initial}
            order={view.order}
            defaultLevel={store.prefs.defaultLevel}
            query={view.query}
            pageSize={pageSize}
            countFor={countFor}
            onQuery={(next) => setView((value) => ({ ...value, query: next, page: 1 }))}
            onApply={onApplyFilter}
          />
          {!loading && <ScopeProgress progress={progress} />}
        </aside>

        <section className="word-list-main" aria-label="词表结果">
          {store.loadError && (
            <p
              className="m-3 rounded-card border border-danger/25 bg-danger-wash px-3 py-2 text-[13px] text-danger"
              role="alert"
            >
              {store.loadError}
            </p>
          )}

          <div ref={scroll.ref} className="word-list-scroll">
            {loading ? (
              <p className="px-5 py-16 text-center text-sm text-ink-mute" role="status">
                正在加载{searching || view.level === "ALL" ? "全部等级" : bucketLabel(view.level)}…
              </p>
            ) : empty ? (
              <EmptyState
                level={view.level}
                mode={view.mode}
                initial={view.initial}
                query={view.query}
                onReset={resetAll}
              />
            ) : (
              <ol
                className="dictionary-entries"
                role="list"
                aria-label="词条"
                start={pageStart + 1}
                data-testid="word-entries"
                data-total={filtered.length}
              >
                {rows.map((word, index) => (
                  <MemoRow
                    key={word.key}
                    word={word}
                    index={pageStart + index + 1}
                    mastered={store.mastered.has(word.key)}
                    onToggleMastery={onToggleMastery}
                    family={store.families.get(word.word)}
                    familyLoading={store.familiesLoading}
                  />
                ))}
              </ol>
            )}
          </div>
        </section>
      </div>

      {!loading && !empty && (
        <footer className="word-list-footer">
          <p className="sr-only" role="status" aria-atomic="true">
            第 {pageStart + 1} 至 {pageStart + rows.length} 词，共 {filtered.length} 词
          </p>
          <Pager page={current} pages={pages} onPage={setPage} />
          {filtered.length !== progress.total && (
            <span className="shrink-0 text-xs text-ink-soft tnum" aria-hidden="true">
              共 {filtered.length} 词
            </span>
          )}
        </footer>
      )}
    </div>
  );
}

function EmptyState({
  level,
  mode,
  initial,
  query,
  onReset,
}: {
  level: LevelFilter;
  mode: MasteryFilter;
  initial: InitialFilter;
  query: string;
  onReset: () => void;
}) {
  // 只有搜索会跨等级，那时文案报「全库」；首字母也在当前等级内生效，
  // 所以「A1 里没有 s 开头的词」是真的，如实报当前板块
  const scope = level === "ALL" || query.trim() ? "全库" : bucketLabel(level);
  const reason = query
    ? `没有匹配「${query}」的词`
    : mode === "done"
      ? `${scope} 还没有标记已掌握的词`
      : `${scope} 里没有符合条件的词`;
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <ListFilter className="h-8 w-8 text-ink-mute" aria-hidden="true" />
      <p className="text-[14px] font-medium text-ink">{reason}</p>
      <p className="text-[13px] text-ink-soft">
        {initial !== "all"
          ? "首字母这一档可能没有词，换个条件再看。"
          : "换个筛选条件，或回到全库继续找。"}
      </p>
      <Button variant="outline" size="touch" onClick={onReset}>
        清空筛选
      </Button>
    </div>
  );
}
