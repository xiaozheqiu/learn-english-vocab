/**
 * 短句页的控制器：分片加载、视图状态、派生数据。
 *
 * 与 useWordList 同一个理由：短句的两套壳（移动抽屉 / 桌面侧栏）操作同一个
 * 视图对象，加载与派生必须只有一份，否则「手机上能搜到、桌面上搜不到」
 * 这种分叉根本没法排查。
 *
 * 短句的加载策略（按组拉分片、搜索时拉全量）也在这里，因为两个壳的
 * 加载语义必须完全一致 —— 条数对不上是最糟的一类 bug。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VocabStore } from "@/hooks/useVocabStore";
import { PAGE_SIZES, type PageSize } from "@/lib/types";
import {
  cachedManifest,
  cachedSentences,
  loadManifest,
  loadSentenceChunk,
  manifestSync,
  type Sentence,
  type SentenceChunk,
} from "@/lib/sentences";
import {
  filterSentences,
  loadSentenceView,
  orderSentences,
  saveSentenceView,
  sentenceProgress,
  titlesFor,
  type SentenceCriteria,
  type SentenceOrder,
  type SentenceView,
} from "@/lib/sentenceView";

/** 一次提交的一整套条件 */
export interface SentenceFilterDraft {
  group: string;
  mode: SentenceView["mode"];
  topic: string;
  title: string;
  order: SentenceOrder;
  pageSize: PageSize;
}

export interface SentenceListController {
  view: SentenceView;
  pageSize: PageSize;
  chunks: readonly SentenceChunk[];
  /** 分片清单按组聚合后的选项（一片多组时合并成一项） */
  groupOptions: readonly { id: string; label: string; count: number }[];
  loading: boolean;
  empty: boolean;
  filtered: readonly Sentence[];
  rows: readonly Sentence[];
  pages: number;
  current: number;
  pageStart: number;
  progress: { mastered: number; total: number; ratio: number };
  /**
   * 当前页里，每一行是否要显示「单元分组标题」。
   *
   * 短句按单元（`I Live in Pasadena`）成段出现，同一单元的句子连在一起。
   * 早先每行都印一遍「主题 · 单元」，20 行重复 20 次 —— 实测首页 20 行的
   * 主题只有 1 个值、单元 2 个值，等于一屏里全是同一句话。
   *
   * 现在只在**单元切换处**印一次小标题，行内不再带这段元信息。
   * 数组与 `rows` 等长：`true` 表示这一行前面要插一个分组头。
   */
  groupHeaders: readonly (string | null)[];
  countFor: (criteria: SentenceCriteria) => number;
  /** 某个来源组的主题列表（从 manifest 推，不依赖已下载数据） */
  topicsOfGroup: (group: string) => string[];
  titlesFor: (criteria: SentenceCriteria) => string[];
  setPage: (page: number) => void;
  applyDraft: (draft: SentenceFilterDraft) => void;
  /** 侧栏/分段控件：单维即时生效 */
  setGroup: (group: string) => void;
  setMode: (mode: SentenceView["mode"]) => void;
  setTopic: (topic: string) => void;
  setTitle: (title: string) => void;
  setOrder: (order: SentenceOrder) => void;
  setPageSize: (size: PageSize) => void;
  reset: () => void;
  toggleMastery: (key: string, next: boolean) => void;
  triggerText: string;
  marked: boolean;
}

function nextSeed(): number {
  return Date.now();
}

const MODE_LABELS: Record<SentenceView["mode"], string> = {
  all: "全部",
  todo: "未掌握",
  done: "已掌握",
};

/**
 * @param active 这一页当前是否可见（理由同 useWordList）。
 *
 * 移动端两页常驻，不可见时不该拉数据 —— 两个板块互相不加载对方的资源，
 * 谁在前台谁用带宽。切过去时 active 变真，effect 重跑，按当前组加载
 * （已下过的分片走模块级缓存，不会重复请求）。
 */
export function useSentenceList(store: VocabStore, active = true): SentenceListController {
  /**
   * 视图初值：**同步**把「默认来源组」补上。
   *
   * 异步补（先拿空组视图、再由 effect 改）会踩一个真实的性能事故：
   * 首屏的加载 effect 在补之前就跑了一次，以空组执行，而空组被当成
   * 「全部来源」——于是首次打开短句页就下载 16 片、43MB / 90 个请求，
   * 第一行 938ms 才出现（4x CPU + Fast 3G 下 3027ms）。
   *
   * manifest 是同步常量，所以第一次渲染就能定下默认组：
   * 用户没存过视图 → 落到第一组；存过 → 用存的那个。
   */
  const [view, setView] = useState<SentenceView>(() => {
    const saved = loadSentenceView();
    /*
     * 把视图补齐到「具体主题」这一层。
     *
     * 存过的视图如果是旧的（只有 group、没有 topic —— 上一版按组加载时
     * topic 可以为空），这里补上该组的第一个主题；全新用户同理。
     * 于是视图里**永远有一个具体主题**，「全部」这个状态从数据层就消失了。
     */
    const manifest = manifestSync();
    if (saved.topic || manifest.length === 0) return saved;
    const fallback = manifest[0];
    if (!fallback) return saved;
    const group = saved.group || fallback.group;
    const firstInGroup =
      manifest.find((chunk) => chunk.group === group && chunk.topics.length > 0) ?? fallback;
    const topic = firstInGroup.topics[0];
    return topic ? { ...saved, group, topic } : { ...saved, group };
  });
  const [pageSize, setPageSizeState] = useState<PageSize>(store.prefs.pageSize);
  const [chunks, setChunks] = useState<SentenceChunk[]>(cachedManifest());
  const [rows, setRows] = useState<Sentence[]>(cachedSentences());
  const [loading, setLoading] = useState(true);

  useEffect(() => saveSentenceView(view), [view]);
  useEffect(() => setPageSizeState(store.prefs.pageSize), [store.prefs.pageSize]);

  const loadedChunks = useRef(new Set<string>());

  /**
   * 载入分片。
   *
   * ## 加载粒度 = **主题**
   *
   * 这是这次改动的核心。界面上能筛到的最深一层是单元（`I Live in Pasadena`），
   * 但加载单位是它上面那层 —— 主题（`日常生活 一` / `银行` / `餐厅`）。
   *
   * 为什么不是「来源组」：一组可能 16889 条、34 片里占 8 片。用户的操作永远是
   * 「我要练银行」或「我要练这一段」，没人会说「我要练整个场景会话组」。
   * 按组加载等于每次选择都多下几倍的数据。
   *
   * 为什么不是「单元」：一个单元只有十几条，一单元一片会有近千个碎文件；
   * 而且用户很少精确到某一段——通常是「这一类的都看看」。
   *
   * 分片按主题打包（见 scripts/import-sentences.mjs 的 packByTopic），
   * 所以「选一个主题 = 命中唯一一片」，不会跨片。
   *
   * ## 并发：排队，不丢弃
   *
   * 用一条 promise 链把请求串起来而不是丢弃后到的：用户在一次加载途中切主题，
   * 早先的 `if (loading) return` 会把第二次请求整条丢掉，页面就停在上一组。
   */
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  /**
   * 只拉**当前主题所在的那一片**。
   *
   * 曾经还有一个 `everything` 分支：关键字搜索要跨全库，所以搜索时拉全部
   * 34 片（39701 条、约 4.8MB）。那个分支已经随搜索一起去掉了 ——
   * 筛选已经能到「来源 → 主题 → 单元」这一层，最深的单元只有十几条，
   * 再叠一个全库关键字搜索既没有用户，又推翻了「界面上最大加载量就是
   * 一个主题那一片」这条约束。
   *
   * 主题为空（还没选）时拉第一片即可 —— 那正是默认视图要显示的内容。
   */
  const ensure = useCallback((topic: string) => {
    const run = async () => {
      const manifest = await loadManifest();
      setChunks(manifest);
      const need = topic
        ? manifest.filter((chunk) => chunk.topics.includes(topic))
        : manifest.slice(0, 1);
      const pending = need.filter((chunk) => !loadedChunks.current.has(chunk.id));
      if (pending.length > 0) {
        await Promise.all(pending.map((chunk) => loadSentenceChunk(chunk.id)));
        for (const chunk of pending) loadedChunks.current.add(chunk.id);
        setRows(cachedSentences());
      }
    };
    const next = queueRef.current.then(run, run);
    queueRef.current = next.catch(() => undefined);
    return next.finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!active) return;
    setLoading(true);
    void ensure(view.topic);
  }, [active, ensure, view.topic]);

  /**
   * 筛选。
   *
   * 搜索时用全部分片并忽略组/等级/主题/单元 —— 在「日常对话」里搜「银行」
   * 不该是空，那是替用户改了他明确设过的条件。
   */
  const filtered = useMemo(
    () =>
      orderSentences(
        filterSentences(
          rows,
          {
            /*
             * group 必须一起带上。
             *
             * 主题名**跨组会重名**：`饮食` / `餐厅` / `购物` / `旅行` / `投票选举`
             * 同时存在于「日常对话」和「场景会话」，`Book 1` / `Book 2` 同时在
             * 「功能会话」和「英语900句」。只按 topic 过滤时，选「日常对话 → 饮食」
             * 会把会话组那 737 条也算进来 —— 表现为列表条数远大于侧栏标的数。
             */
            group: view.group,
            mode: view.mode,
            topic: view.topic,
            title: view.title,
          },
          store.mastered,
        ),
        view.order,
        view.seed,
      ),
    [rows, store.mastered, view.group, view.mode, view.topic, view.title, view.order, view.seed],
  );

  const countFor = useCallback(
    (criteria: SentenceCriteria) => filterSentences(rows, criteria, store.mastered).length,
    [rows, store.mastered],
  );

  /**
   * 主题候选：从 **manifest** 推，不从已加载的 rows 推。
   *
   * 换组时新组的句子还没下载，`rows` 里没有它的数据 —— 用 rows 算候选会是空，
   * 表现为「换了个来源，主题栏就空了」。manifest 里每片都带 `topics`，
   * 是分组-主题映射的唯一真值，且是同步常量。
   */
  const topicsOfGroup = useCallback(
    (group: string): string[] => {
      const out: string[] = [];
      const seen = new Set<string>();
      for (const chunk of chunks) {
        if (group && chunk.group !== group) continue;
        for (const topic of chunk.topics) {
          if (seen.has(topic)) continue;
          seen.add(topic);
          out.push(topic);
        }
      }
      return out;
    },
    [chunks],
  );

  /**
   * 单元候选仍然从 rows 推 —— 单元是句子级的细分，manifest 里没有。
   * 它只在选中主题、对应分片已下载后才有意义，所以用 rows 是对的。
   */
  const listTitles = useCallback((criteria: SentenceCriteria) => titlesFor(rows, criteria), [rows]);

  /**
   * 进度分母 = **当前主题的条数**（搜索时是全库）。
   *
   * 早先按来源组算。既然加载粒度已经下沉到主题，「已掌握 0 / 16889」
   * 这个分母就不再是用户能一次看完的范围 —— 分母该跟着实际加载范围走。
   */
  const progress = useMemo(
    () => sentenceProgress(rows, { group: view.group, topic: view.topic }, store.mastered),
    [rows, store.mastered, view.group, view.topic],
  );

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(view.page, pages);
  const pageStart = (current - 1) * pageSize;
  const pageRows = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageSize, pageStart],
  );

  /**
   * 单元分组标题。
   *
   * 只在「单元变了」的那一行给出标题文本，其余为 null。判据用 `unit`
   * （`主题 · 单元` 的原始串）而不是 `title`：同一个单元名可能出现在
   * 不同主题下，用 unit 才不会把两段不同的对话并成一组。
   *
   * 只在当前页内比较，不跨页延续 —— 翻到下一页时重新给一个标题，
   * 否则用户看不到自己在哪一段。
   */
  const groupHeaders = useMemo(() => {
    let previous: string | null = null;
    return pageRows.map((row) => {
      if (row.unit === previous) return null;
      previous = row.unit;
      return row.unit;
    });
  }, [pageRows]);

  useEffect(() => {
    if (loading) return;
    if (view.page > pages) setView((value) => ({ ...value, page: pages }));
  }, [loading, pages, view.page]);

  const setPage = useCallback((page: number) => {
    setView((value) => ({ ...value, page: Math.max(1, page) }));
  }, []);

  const applyDraft = useCallback(
    (draft: SentenceFilterDraft) => {
      /*
       * 兜底：**提交后一定有一个具体主题**。
       *
       * 抽屉里换来源时把 topic 清空是允许的（那是中间状态），但提交时不能
       * 带着空 topic 落地 —— 空 topic 就是「该组全部」，等于把加载量放大回整组。
       * 这里统一补成「该组第一个主题」，两个壳（移动抽屉 / 桌面侧栏）都走这条，
       * 不需要各自记得补。
       */
      const topic = draft.topic || topicsOfGroup(draft.group)[0] || "";
      setView((value) => ({
        ...value,
        group: draft.group,
        mode: draft.mode,
        topic,
        // 换主题意味着单元失效；同主题时保留用户选的单元
        title: draft.topic === topic ? draft.title : "",
        order: draft.order,
        seed: draft.order === "random" ? nextSeed() : 0,
        page: 1,
      }));
      if (draft.pageSize !== pageSize) {
        setPageSizeState(draft.pageSize);
        void store.setPrefs({ pageSize: draft.pageSize });
      }
    },
    [pageSize, store, topicsOfGroup],
  );

  /**
   * 换组：**直接落到该组第一个主题**，不留「全部主题」这个中间态。
   *
   * 早先是把 topic 清空（= 该组全部），于是「换一个来源」等于「加载整组」——
   * 会话组一整组 16889 条、8 片，而用户只是想换一类看看。
   * 现在换组就换到它下面第一个主题，加载量是该主题那一片。
   *
   * 「全部主题」这个状态从界面上消失，也就不会有人误入全量加载。
   */
  const setGroup = useCallback(
    (group: string) => {
      const first = topicsOfGroup(group)[0] ?? "";
      setView((value) => ({ ...value, group, topic: first, title: "", page: 1 }));
    },
    [topicsOfGroup],
  );

  const setMode = useCallback((mode: SentenceView["mode"]) => {
    setView((value) => ({ ...value, mode, page: 1 }));
  }, []);

  const setTopic = useCallback((topic: string) => {
    setView((value) => ({ ...value, topic, title: "", page: 1 }));
  }, []);

  const setTitle = useCallback((title: string) => {
    setView((value) => ({ ...value, title, page: 1 }));
  }, []);

  const setOrder = useCallback((order: SentenceOrder) => {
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
      group: "",
      mode: "all",
      topic: "",
      title: "",
      order: "default",
      seed: 0,
      page: 1,
    }));
  }, []);

  /**
   * 分片清单按组归类。
   *
   * 一个组可能切成多片（`conv-1`…`conv-4`），但用户脑子里是「场景会话」这一个
   * 来源，所以选项按组出，不按片出。
   */
  const groupOptions = useMemo(() => {
    const seen = new Map<string, { id: string; label: string; count: number }>();
    for (const chunk of chunks) {
      const existing = seen.get(chunk.group);
      if (existing) existing.count += chunk.count;
      else
        seen.set(chunk.group, {
          id: chunk.group,
          label: chunk.label,
          count: chunk.count,
        });
    }
    return [...seen.values()];
  }, [chunks]);

  const { toggleMastery } = store;
  const onToggleMastery = useCallback(
    (key: string, next: boolean) => void toggleMastery([key], next),
    [toggleMastery],
  );

  const marked =
    Boolean(view.group) ||
    view.mode !== "all" ||
    Boolean(view.topic) ||
    Boolean(view.title) ||
    view.order !== "default";

  const activeGroup = view.group ? groupOptions.find((item) => item.id === view.group) : undefined;
  const triggerText = marked
    ? [
        activeGroup?.label ?? "",
        view.topic,
        view.title,
        view.mode !== "all" ? MODE_LABELS[view.mode] : "",
        view.order === "random" ? "随机" : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return {
    view,
    pageSize,
    chunks,
    groupOptions,
    loading,
    empty: !loading && filtered.length === 0,
    filtered,
    rows: pageRows,
    pages,
    current,
    pageStart,
    progress,
    groupHeaders,
    countFor,
    topicsOfGroup,
    titlesFor: listTitles,
    setPage,
    applyDraft,
    setGroup,
    setMode,
    setTopic,
    setTitle,
    setOrder,
    setPageSize,
    reset,
    toggleMastery: onToggleMastery,
    triggerText,
    marked,
  };
}

/** 每页条数的可选值重新导出一次，供测试与后续复用 */
export { PAGE_SIZES };
