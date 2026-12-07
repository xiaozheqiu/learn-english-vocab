/**
 * 词组页的控制器：加载、视图状态、派生数据、动作。
 *
 * 与 `useWordList` / `useSentenceList` 同一个理由：两套壳（移动抽屉 / 桌面侧栏）
 * 操作同一个视图对象，加载与派生必须只有一份，否则「手机上能搜到、桌面上搜不到」
 * 这种分叉根本没法排查。
 *
 * ## 与另外两个控制器最大的不同：数据是**一次全下**的
 *
 * 词表按等级分五片、短句按主题分 31 片，两者都要 `ensureXxx` 那套懒加载。
 * 词组只有一份 `phrases.json`（5564 条 / 376KB / gzip 122KB），全下比切片快，
 * 所以这里没有「当前这一片到了没」的判断 —— 只有一个 `loading` 布尔：
 * 文件到手之前是 true，之后永远是 false。
 *
 * 这省掉了一整类 bug（另外两个控制器里最容易错的就是「分片到了但 state 还没更新」
 * 那一帧），代价是首屏多下 91KB。对词组页来说这是对的方向：用户点进这一页
 * 就是要看词组，不存在「只是路过」的情形。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { VocabStore } from "@/hooks/useVocabStore";
import {
  cachedPhrases,
  isPhrasesLoaded,
  loadPhrases,
  PHRASE_KIND_LABELS,
  type Phrase,
  type PhraseKind,
} from "@/lib/phrases";
import {
  kindCounts,
  levelCounts,
  loadPhraseView,
  orderPhrases,
  phraseProgress,
  filterPhrases,
  savePhraseView,
  type KindCount,
  type PhraseCriteria,
  type PhraseOrder,
  type PhraseView,
} from "@/lib/phraseView";
import type { Level, PageSize } from "@/lib/types";

/** 一次提交的一整套条件（移动抽屉的草稿） */
export interface PhraseFilterDraft {
  kind: PhraseKind | "";
  level: Level | "";
  mode: PhraseView["mode"];
  order: PhraseOrder;
  pageSize: PageSize;
}

export interface PhraseListController {
  view: PhraseView;
  pageSize: PageSize;
  loading: boolean;
  empty: boolean;
  /** 全部词组（未筛选） */
  all: readonly Phrase[];
  filtered: readonly Phrase[];
  rows: readonly Phrase[];
  pages: number;
  current: number;
  pageStart: number;
  progress: { mastered: number; total: number; ratio: number };
  /** 每个类别的条数与已掌握数 */
  kinds: readonly KindCount[];
  /** 每个等级的条数 */
  levels: ReadonlyMap<Level, number>;
  /** 有搜索词（此时跨类别、跨等级） */
  searching: boolean;
  setQuery: (query: string) => void;
  setPage: (page: number) => void;
  applyDraft: (draft: PhraseFilterDraft) => void;
  setKind: (kind: PhraseKind | "") => void;
  setLevel: (level: Level | "") => void;
  setMode: (mode: PhraseView["mode"]) => void;
  setOrder: (order: PhraseOrder) => void;
  setPageSize: (size: PageSize) => void;
  reset: () => void;
  countFor: (criteria: PhraseCriteria) => number;
  toggleMastery: (key: string, next: boolean) => void;
  /** 移动端筛选按钮上的文字 */
  triggerText: string;
  marked: boolean;
}

function nextSeed(): number {
  return Date.now();
}

const MODE_LABELS: Record<PhraseView["mode"], string> = {
  all: "全部",
  todo: "未掌握",
  done: "已掌握",
};

/**
 * @param active 这一页当前是否可见。
 *
 * 移动端三页常驻（`PageSlot` 保住滚动位置），于是不可见的那两页的 effect
 * 照样跑。词组这一页只在首次可见时才下载那 255KB —— 理由与短句那边一致：
 * 首屏带宽该给用户真正打开的那一页。
 */
export function usePhraseList(store: VocabStore, active = true): PhraseListController {
  const [view, setView] = useState<PhraseView>(() => loadPhraseView());
  const [pageSize, setPageSizeState] = useState<PageSize>(store.prefs.pageSize);
  /**
   * 已载入的词组。
   *
   * 初值从模块缓存同步读：从短句页切回来时不该再闪一次「正在载入」，
   * 而缓存是模块级的，重新挂载时它仍然在。
   */
  const [all, setAll] = useState<readonly Phrase[]>(() => cachedPhrases());
  const [loading, setLoading] = useState(() => !isPhrasesLoaded());

  useEffect(() => savePhraseView(view), [view]);
  useEffect(() => setPageSizeState(store.prefs.pageSize), [store.prefs.pageSize]);

  /*
   * 载入。只有一次，没有分片、没有「当前这一片」的判断。
   *
   * `alive` 守卫不能省：用户可能在下载途中切走再切回来，那会重挂一次；
   * 后回来的那个 setState 打到已经卸载的组件上，React 19 不再警告但它仍是
   * 一次无效渲染。
   */
  useEffect(() => {
    if (!active) return;
    if (isPhrasesLoaded()) {
      setAll(cachedPhrases());
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    void loadPhrases().then((rows) => {
      if (!alive) return;
      setAll(rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [active]);

  const searching = Boolean(view.query.trim());

  const filtered = useMemo(
    () => orderPhrases(filterPhrases(all, view, store.mastered), view.order, view.seed),
    [all, store.mastered, view],
  );

  const kinds = useMemo(() => kindCounts(all, store.mastered), [all, store.mastered]);
  const levels = useMemo(() => levelCounts(all), [all]);

  const progress = useMemo(
    () =>
      searching
        ? phraseProgress(all, { kind: "", level: "" }, store.mastered)
        : phraseProgress(all, { kind: view.kind, level: view.level }, store.mastered),
    [all, searching, store.mastered, view.kind, view.level],
  );

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(view.page, pages);
  const pageStart = (current - 1) * pageSize;
  const rows = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageSize, pageStart],
  );

  /*
   * 页码越界时夹回最后一页。
   *
   * 要等数据到了才做：文件没到之前 filtered 是空、pages 是 1，
   * 此时把持久化的第 3 页夹成第 1 页，用户回来就丢了位置。
   */
  useEffect(() => {
    if (loading) return;
    if (view.page > pages) setView((value) => ({ ...value, page: pages }));
  }, [loading, pages, view.page]);

  const countFor = useCallback(
    (criteria: PhraseCriteria) => filterPhrases(all, criteria, store.mastered).length,
    [all, store.mastered],
  );

  const setPage = useCallback((page: number) => {
    setView((value) => ({ ...value, page: Math.max(1, page) }));
  }, []);

  const setQuery = useCallback((query: string) => {
    setView((value) => ({ ...value, query, page: 1 }));
  }, []);

  const applyDraft = useCallback(
    (draft: PhraseFilterDraft) => {
      setView((value) => ({
        ...value,
        kind: draft.kind,
        level: draft.level,
        mode: draft.mode,
        order: draft.order,
        /*
         * 每次「确定」都换一颗种子：想再洗一遍就打开抽屉再点一次确定，
         * 与词表抽屉同一条约定（不另做「换一批」按钮）。
         */
        seed: draft.order === "random" ? nextSeed() : value.seed,
        page: 1,
      }));
      if (draft.pageSize !== pageSize) {
        setPageSizeState(draft.pageSize);
        void store.setPrefs({ pageSize: draft.pageSize });
      }
    },
    [pageSize, store],
  );

  const setKind = useCallback((kind: PhraseKind | "") => {
    setView((value) => ({ ...value, kind, page: 1 }));
  }, []);

  const setLevel = useCallback((level: Level | "") => {
    setView((value) => ({ ...value, level, page: 1 }));
  }, []);

  const setMode = useCallback((mode: PhraseView["mode"]) => {
    setView((value) => ({ ...value, mode, page: 1 }));
  }, []);

  /*
   * 换排序：桌面没有「确定」这个提交点，点一下就是一次完整动作，
   * 所以点「随机」每次都重洗（与词表侧栏一致）。
   */
  const setOrder = useCallback((order: PhraseOrder) => {
    setView((value) => ({
      ...value,
      order,
      seed: order === "random" ? nextSeed() : value.seed,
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
      kind: "",
      level: "",
      mode: "all",
      query: "",
      order: "level",
      seed: 0,
      page: 1,
    }));
  }, []);

  const { toggleMastery } = store;
  const onToggleMastery = useCallback(
    (key: string, next: boolean) => void toggleMastery([key], next),
    [toggleMastery],
  );

  const marked =
    view.kind !== "" || view.level !== "" || view.mode !== "all" || view.order !== "level";

  const triggerText = marked
    ? [
        view.kind ? PHRASE_KIND_LABELS[view.kind].label : "",
        view.level,
        view.mode !== "all" ? MODE_LABELS[view.mode] : "",
        view.order === "az" ? "字母序" : view.order === "random" ? "随机" : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return {
    view,
    pageSize,
    loading,
    empty: !loading && filtered.length === 0,
    all,
    filtered,
    rows,
    pages,
    current,
    pageStart,
    progress,
    kinds,
    levels,
    searching,
    setQuery,
    setPage,
    applyDraft,
    setKind,
    setLevel,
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
