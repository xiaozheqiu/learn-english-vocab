/**
 * 词表页的控制器：状态、派生数据、动作。
 *
 * 桌面壳与移动壳是两套布局、两套筛选交互（桌面常驻侧栏 + 即时生效，
 * 移动抽屉 + 确定生效），但它们操作的是**同一个视图对象**。所以状态与
 * 派生全部收在这里，壳只负责长什么样 —— 否则两套壳会各写一份筛选逻辑，
 * 迟早出现「桌面上能搜到、手机上搜不到」这种无从归因的分叉。
 *
 * 这里不做任何「屏幕宽度」判断：用哪种交互由壳决定，这里只提供两种入口
 * （`applyDraft` 给抽屉，`setLevel` 这一组给侧栏），互不影响。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyOrder,
  filterWords,
  loadListView,
  saveListView,
  scopeProgress,
  type InitialFilter,
  type ListCriteria,
  type ListView,
  type OrderFilter,
  type ScopeProgressInfo,
} from "@/lib/listView";
import type { VocabStore } from "@/hooks/useVocabStore";
import {
  BUCKETS,
  bucketLabel,
  type Bucket,
  type LevelFilter,
  type MasteryFilter,
  type PageSize,
  type Word,
} from "@/lib/types";

/** 一次提交的一整套条件。抽屉里是草稿，侧栏里每次只改一维 */
export interface WordFilterDraft {
  level: LevelFilter;
  mode: MasteryFilter;
  initial: InitialFilter;
  order: OrderFilter;
  pageSize: PageSize;
}

export interface WordListController {
  view: ListView;
  pageSize: PageSize;
  /** 有搜索词（此时跨等级，进度也报全库） */
  searching: boolean;
  /** 当前视图要的等级还没进 state */
  loading: boolean;
  empty: boolean;
  filtered: readonly Word[];
  /** 当前页的行 */
  rows: readonly Word[];
  pages: number;
  current: number;
  pageStart: number;
  progress: ScopeProgressInfo;
  /** 侧栏用：每个板块各自的进度（只在数据已载入的板块上有意义） */
  bucketProgress: readonly ScopeProgressInfo[];
  setQuery: (query: string) => void;
  setPage: (page: number) => void;
  /** 抽屉「确定」：一次提交全部 */
  applyDraft: (draft: WordFilterDraft) => void;
  /** 侧栏：单维即时生效，页码回 1 */
  setLevel: (level: LevelFilter) => void;
  setInitial: (initial: InitialFilter) => void;
  setMode: (mode: MasteryFilter) => void;
  setOrder: (order: OrderFilter) => void;
  setPageSize: (size: PageSize) => void;
  reset: () => void;
  countFor: (criteria: ListCriteria) => number;
  toggleMastery: (key: string, next: boolean) => void;
  /** 当前筛选的简短描述，给移动端筛选按钮用 */
  triggerText: string;
  /** 按钮上要不要标「有筛选」 */
  marked: boolean;
}

/** 新种子：毫秒时间戳，可读且不重复 */
function nextSeed(): number {
  return Date.now();
}

const MODE_LABELS: Record<MasteryFilter, string> = {
  all: "全部",
  todo: "未掌握",
  done: "已掌握",
};

/**
 * @param active 这一页当前是否可见。
 *
 * 移动端两页常驻（`PageSlot` 保住滚动位置），于是短句页停留期间词表页的
 * effect 照样跑，把 A1–C1 五个分片（168KB）全下下来 —— 实测 4x CPU + Fast 3G
 * 下这段占掉 1234–1780ms 的窗口，短句自己的数据只能排队，首行从 146ms
 * 变成 2600ms。桌面端是条件渲染、本来就不存在这个问题，但也统一传值。
 */
export function useWordList(store: VocabStore, active = true): WordListController {
  const [view, setView] = useState<ListView>(() => loadListView(store.prefs.defaultLevel));
  const [pageSize, setPageSizeState] = useState<PageSize>(store.prefs.pageSize);

  useEffect(() => saveListView(view), [view]);
  useEffect(() => setPageSizeState(store.prefs.pageSize), [store.prefs.pageSize]);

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

  const searching = Boolean(view.query.trim());
  const { ensureLevels, ensureFamilies } = store;

  /**
   * 跨等级浏览只发生在搜索上：搜一个词时不该被「当前停在 A1」挡住。
   * 首字母不在此列 —— 它是普通筛选条件，在当前等级内生效（见 lib/listView.ts）。
   */
  useEffect(() => {
    if (!active) return;
    void ensureLevels(searching ? "ALL" : view.level);
  }, [active, ensureLevels, searching, view.level]);

  useEffect(() => {
    if (!active) return;
    void ensureFamilies(searching || view.level === "ALL" ? "ALL" : view.level);
  }, [active, ensureFamilies, searching, view.level]);

  const filtered = useMemo(
    () => applyOrder(filterWords(store.words, view, store.mastered), view.order, view.seed),
    [store.mastered, store.words, view],
  );

  const countFor = useCallback(
    (criteria: ListCriteria) => filterWords(store.words, criteria, store.mastered).length,
    [store.mastered, store.words],
  );

  const progressScope: LevelFilter = searching ? "ALL" : view.level;
  const progress = useMemo(
    () => scopeProgress(store.words, progressScope, store.mastered),
    [progressScope, store.mastered, store.words],
  );

  /**
   * 侧栏的板块进度。
   *
   * 分母固定是板块总词数、不吃搜索与掌握筛选 —— 和 listView 的约定一致。
   * 数据没载入的板块 total 为 0，侧栏据此显示占位而不是「0/0」。
   */
  const bucketProgress = useMemo(
    () => BUCKETS.map((bucket: Bucket) => scopeProgress(store.words, bucket, store.mastered)),
    [store.mastered, store.words],
  );

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(view.page, pages);
  const pageStart = (current - 1) * pageSize;
  const rows = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageSize, pageStart],
  );

  /**
   * 当前视图要的等级，数据是不是已经进了 state。
   *
   * 判据必须看 `store.words`，不能看 `isLoaded()`：后者在模块 import 完成时
   * 就变 true，而 setWords 要到下一轮渲染才生效 —— 中间那一帧 filtered 仍是空，
   * 页码会被当成越界夹回第 1 页，持久化的第 3 页当场丢失。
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

  const setQuery = useCallback((query: string) => {
    setView((value) => ({ ...value, query, page: 1 }));
  }, []);

  const applyDraft = useCallback(
    (draft: WordFilterDraft) => {
      setView((value) => ({
        ...value,
        level: draft.level,
        mode: draft.mode,
        initial: draft.initial,
        order: draft.order,
        /**
         * 每次「确定」都换一颗种子，等于再点一次就重洗一遍。
         *
         * 不另做一个「换一批」按钮：乱序这件事本来就没有别的操作需要它，
         * 多一个按钮只是把同一次动作拆成两个入口 —— 想重排就打开筛选再点一次确定。
         * 回到「默认」时种子归零，下次切回随机是干净的一轮，不会沿用上一轮的排法。
         */
        seed: draft.order === "random" ? nextSeed() : 0,
        page: 1,
      }));
      if (draft.pageSize !== pageSize) {
        setPageSizeState(draft.pageSize);
        void store.setPrefs({ pageSize: draft.pageSize });
      }
    },
    [pageSize, store],
  );

  const setLevel = useCallback((level: LevelFilter) => {
    setView((value) => ({ ...value, level, page: 1 }));
  }, []);

  const setInitial = useCallback((initial: InitialFilter) => {
    setView((value) => ({ ...value, initial, page: 1 }));
  }, []);

  const setMode = useCallback((mode: MasteryFilter) => {
    setView((value) => ({ ...value, mode, page: 1 }));
  }, []);

  /**
   * 侧栏换排序：每次点都换种子。
   *
   * 桌面没有「确定」这个提交点，所以点一下就是一次完整动作；这时换种子
   * 才有意义 —— 点两次「随机」就是重新洗一遍，不需要额外按钮。
   */
  const setOrder = useCallback((order: OrderFilter) => {
    setView((value) => ({
      ...value,
      order,
      seed: order === "random" ? nextSeed() : 0,
      page: 1,
    }));
  }, []);

  const setPageSize = useCallback(
    (size: PageSize) => {
      setPageSizeState(size);
      setView((value) => ({ ...value, page: 1 }));
      void store.setPrefs({ pageSize: size });
    },
    [store],
  );

  const reset = useCallback(() => {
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

  const { toggleMastery } = store;
  const onToggleMastery = useCallback(
    (key: string, next: boolean) => void toggleMastery([key], next),
    [toggleMastery],
  );

  const marked =
    view.level !== store.prefs.defaultLevel ||
    view.mode !== "all" ||
    view.initial !== "all" ||
    view.order !== "default";

  const triggerText = marked
    ? [
        view.level === "ALL" ? "全部等级" : bucketLabel(view.level),
        view.mode !== "all" ? MODE_LABELS[view.mode] : "",
        view.initial !== "all" ? `${view.initial.toUpperCase()} 开头` : "",
        view.order === "random" ? "随机" : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return {
    view,
    pageSize,
    searching,
    loading: !scopeLoaded,
    empty: scopeLoaded && filtered.length === 0,
    filtered,
    rows,
    pages,
    current,
    pageStart,
    progress,
    bucketProgress,
    setQuery,
    setPage,
    applyDraft,
    setLevel,
    setInitial,
    setMode,
    setOrder,
    setPageSize,
    reset,
    countFor,
    toggleMastery: onToggleMastery,
    triggerText,
    marked,
  };
}
