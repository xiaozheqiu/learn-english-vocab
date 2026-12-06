/**
 * 短句视图：筛选、排序、进度的纯函数与持久化。
 *
 * 与 `listView.ts` 是**两套**，不是一套带参数——因为两者的第一维度不同：
 *
 *   单词：等级（A1–C1）是主筛选，因为它就是「背单词」的顺序。
 *   短句：**来源组**是主筛选（日常对话 / 场景会话 / 搭配习语…），
 *         因为「我要练银行怎么说」比「我要练 A2 句子」更接近真实需求。
 *
 * 共用的部分（乱序哈希、持久化套路、进度结构）刻意各写一份而不是抽公共函数：
 * 两边的维度一旦统一抽象，就会变成「一个函数靠 if 区分两种数据」，
 * 而那时改短句的筛选要担心弄坏单词。这里重复的是十几行样板，换来两边独立演进。
 *
 * 不做 React：都是「输入快照、输出结果」，可以直接单测。
 */
import type { Sentence } from "./sentences";

export type SentenceMasteryFilter = "all" | "todo" | "done";
export type SentenceOrder = "default" | "random";

export interface SentenceCriteria {
  /** 来源组；空串表示全部组 */
  group: string;
  mode: SentenceMasteryFilter;
  /** 主题（分类），如「银行」「日常生活 一」；空串不过滤 */
  topic: string;
  /** 单元（篇/段/课），如「I Live in Pasadena」；空串不过滤 */
  title: string;
}

export interface SentenceView extends SentenceCriteria {
  order: SentenceOrder;
  seed: number;
  page: number;
}

/**
 * 视图持久化键；带版本，改结构时换键而不是猜旧值。
 *
 * v1 → v2：删掉了 `query`（关键字搜索）。换键而不是兼容旧值 —— 旧视图里的
 * `query` 是一个已经不存在的能力，留着它只会让人以为「存了却没生效」。
 */
/*
 * 键名里的 `ox5000` 是**历史数据的地址**，不是品牌前缀 —— 改掉等于让
 * 老用户已有的这份视图状态再也读不到。应用对外的名字已经改成「拾词」，
 * 但这类指向用户浏览器里既有数据的键保持原样。
 */
export const SENTENCE_VIEW_KEY = "ox5000-sentence-view-v2";

const MODES: readonly SentenceMasteryFilter[] = ["all", "todo", "done"];
const ORDERS: readonly SentenceOrder[] = ["default", "random"];

/**
 * 默认视图：**落在第一组的第一主题**，不留「全部」。
 *
 * ## 为什么默认就要具体到主题
 *
 * 「全部来源」是唯一需要拉全量（34 片 / 39701 条）的入口。把它设成默认，
 * 等于每次第一次打开都先付这份成本；而用户真正想看的永远是某一类句子。
 *
 * 所以默认值不是一个「空条件」，而是「第一组里第一个主题」——打开即有内容、
 * 内容还是具体可学的。`group` 仍然保留在视图里（它决定筛选器上方那排按钮
 * 的选中态），但**加载只跟 topic 走**。
 *
 * `group` / `topic` 的真实值由 `useSentenceList` 在初始化时用 manifest 填，
 * 因为这里拿不到分片清单（这个文件要能独立单测，不依赖 JSON）。
 */
export function defaultSentenceView(): SentenceView {
  return {
    group: "",
    mode: "all",
    topic: "",
    title: "",
    order: "default",
    seed: 0,
    page: 1,
  };
}

/** 把存储里的任意值收敛成合法视图，逐字段回落 */
export function parseSentenceView(raw: unknown): SentenceView {
  const base = defaultSentenceView();
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Record<string, unknown>;
  return {
    group: typeof input.group === "string" ? input.group : base.group,
    mode: MODES.includes(input.mode as SentenceMasteryFilter)
      ? (input.mode as SentenceMasteryFilter)
      : base.mode,
    topic: typeof input.topic === "string" ? input.topic : base.topic,
    title: typeof input.title === "string" ? input.title : base.title,
    order: ORDERS.includes(input.order as SentenceOrder)
      ? (input.order as SentenceOrder)
      : base.order,
    seed:
      typeof input.seed === "number" && Number.isFinite(input.seed) && input.seed >= 0
        ? Math.floor(input.seed)
        : base.seed,
    page:
      typeof input.page === "number" && Number.isFinite(input.page) && input.page >= 1
        ? Math.floor(input.page)
        : base.page,
  };
}

export function loadSentenceView(): SentenceView {
  if (typeof window === "undefined") return defaultSentenceView();
  try {
    const raw = window.localStorage.getItem(SENTENCE_VIEW_KEY);
    if (!raw) return defaultSentenceView();
    return parseSentenceView(JSON.parse(raw));
  } catch {
    return defaultSentenceView();
  }
}

export function saveSentenceView(view: SentenceView): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SENTENCE_VIEW_KEY, JSON.stringify(view));
  } catch {
    // 配额满 / 隐私模式：这次不记，页面照常工作
  }
}

/** 「已掌握」查询只需要 has —— 与 listView 的 MasteredLookup 同形，但不共用类型 */
export interface SentenceMasteredLookup {
  has(key: string): boolean;
}

/**
 * 短句过滤。
 *
 * 搜索同时匹配英文与中文：短句场景下「这句话中文怎么说」和「这句英文什么意思」
 * 一样常见，只搜英文一半的需求落空。（单词表不搜中文，因为那里单词与释义
 * 一一对应，搜中文等于按释义找词，语义很弱。）
 *
 * 主题（topic）与单元（title）是**两级**，都从 `unit` 在入库时拆出：
 *   `日常生活 一 · I Live in Pasadena`
 *        ↑topic          ↑title
 *
 * 只按 topic 筛会把「日常生活 一」下几十段对话混在一起；只按 title 筛又跳过了
 * 「先看这一类、再看这一段」的层次。两级并存，由用户自己决定筛到哪一层。
 */
export function filterSentences(
  rows: readonly Sentence[],
  criteria: SentenceCriteria,
  mastered: SentenceMasteredLookup,
): readonly Sentence[] {
  let source: readonly Sentence[] = rows;

  if (criteria.group) source = source.filter((row) => row.chunk.startsWith(criteria.group));
  if (criteria.topic) source = source.filter((row) => row.topic === criteria.topic);
  if (criteria.title) source = source.filter((row) => row.title === criteria.title);
  if (criteria.mode === "todo") return source.filter((row) => !mastered.has(row.key));
  if (criteria.mode === "done") return source.filter((row) => mastered.has(row.key));
  return source;
}

/**
 * 排序。
 *
 * `default` 保持数据顺序（生成时已按等级 → 单元 → 原文排好，同主题连在一起）；
 * `random` 用 key + 种子做确定性洗牌 —— 与 listView 的 applyOrder 同一套
 * FNV-1a 思路，理由也相同：不能用 `sort(() => Math.random() - 0.5)`，
 * 那样翻页、勾选、切标签页都会重洗一遍。
 */
export function orderSentences(
  rows: readonly Sentence[],
  order: SentenceOrder,
  seed: number,
): readonly Sentence[] {
  if (order !== "random") return rows;
  return [...rows].sort((a, b) => {
    const diff = shuffleRank(a.key, seed) - shuffleRank(b.key, seed);
    return diff !== 0 ? diff : a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

function shuffleRank(key: string, seed: number): number {
  let hash = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export interface SentenceProgress {
  mastered: number;
  total: number;
  ratio: number;
}

/**
 * 进度。
 *
 * 分母是**当前主题**的条数（不是当前筛选结果的条数）—— 否则筛「未掌握」
 * 时进度永远是 0%、搜一个词时永远是 0/1，这个数字就失去意义。
 *
 * 为什么按主题而不是按来源组：加载粒度已经下沉到主题，「已掌握 0 / 16889」
 * 这种分母不再是用户能一次看完的范围。分母应当等于「这一屏实际能翻到的量」。
 *
 * **必须同时按组收窄**：主题名跨组会重名（`饮食` 同时在日常对话与场景会话），
 * 只按主题算会把另一组的条数也算进分母 —— 表现为「列表 132 条，进度说 869」。
 * `group` 为空串表示搜索态（跨全库），此时算全部已加载的行。
 */
export function sentenceProgress(
  rows: readonly Sentence[],
  scope: { group: string; topic: string },
  mastered: SentenceMasteredLookup,
): SentenceProgress {
  let total = 0;
  let done = 0;
  for (const row of rows) {
    if (scope.group && !row.chunk.startsWith(scope.group)) continue;
    if (scope.topic && row.topic !== scope.topic) continue;
    total += 1;
    if (mastered.has(row.key)) done += 1;
  }
  return { mastered: done, total, ratio: total > 0 ? done / total : 0 };
}

/**
 * 当前可用主题列表（受来源组与等级约束）。
 *
 * 用来填「主题」下拉。跟随当前组而不是固定全量：选「场景会话」时不该看到
 * 「搭配 / 搭配」这种别的组的主题。
 */
export function topicsFor(rows: readonly Sentence[], criteria: SentenceCriteria): string[] {
  const set = new Set<string>();
  for (const row of rows) {
    if (criteria.group && !row.chunk.startsWith(criteria.group)) continue;
    set.add(row.topic);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "zh"));
}

/**
 * 当前主题下可用的单元列表。
 *
 * 只在已经选定主题时给出（否则「场景会话」下会有几百个单元标题，
 * 一屏放不下、也没有人会在没选分类的情况下直接挑某一段）。
 *
 * 顺序是数据顺序而不是字母序：`conv` 的单元按「一级主题分组、组内按原顺序」，
 * 字母序会把 `Apartment 3` 排到 `Apartment 1` 前面。
 */
export function titlesFor(rows: readonly Sentence[], criteria: SentenceCriteria): string[] {
  if (!criteria.topic) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    if (criteria.group && !row.chunk.startsWith(criteria.group)) continue;
    if (row.topic !== criteria.topic) continue;
    if (!row.title || seen.has(row.title)) continue;
    seen.add(row.title);
    out.push(row.title);
  }
  return out;
}
