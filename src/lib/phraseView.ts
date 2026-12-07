/**
 * 词组视图：筛选、排序、进度的纯函数与持久化。
 *
 * 与 `listView.ts`（词表）、`sentenceView.ts`（短句）并列的**第三套**，
 * 不是其中任何一套带参数 —— 因为三者的第一维度各不相同：
 *
 *   单词：等级是主筛选（背单词的天然顺序就是难度梯度）
 *   短句：来源组是主筛选（「我要练银行怎么说」）
 *   词组：**类别**是主筛选（「今天练点短语动词」），等级是可选的次级条件
 *
 * 三者都「每条都有」，区别在于**它回答什么问题**：等级回答「这个词难不难」，
 * 来源回答「这是哪类材料」，类别回答「这是哪一种组合」。学词组时人想的是
 * 「今天练点短语动词」，不是「今天练 B2」——所以类别在主位，等级在次位。
 *
 * 等级不能直接照抄词表那一套，还有一个实际理由：词组的 CEFR 标注是按
 * **整个词组**估的（VUI 那三本书按单元给），与单词按词头给不是同一个粒度；
 * 让它当主筛选会让人以为「A1 词组」是一个应该先学完的集合。
 *
 * 共用的是**能力**：筛选、确定性乱序、进度结构、持久化套路，各写一份。
 * 一旦抽象成「一个函数靠 if 区分三种数据」，改词组的筛选就要担心弄坏词表。
 */
import { PHRASE_KINDS, type Phrase, type PhraseKind } from "./phrases";
import type { Level } from "./types";

export type PhraseMasteryFilter = "all" | "todo" | "done";
/** 排序：`level` 按等级、`az` 字母、`random` 换一种乱序 */
export type PhraseOrder = "level" | "az" | "random";

export interface PhraseCriteria {
  /** 类别；空串表示全部 */
  kind: PhraseKind | "";
  /** 等级；空串表示全部 */
  level: Level | "";
  mode: PhraseMasteryFilter;
  /** 搜索词；匹配英文与中文 */
  query: string;
}

export interface PhraseView extends PhraseCriteria {
  order: PhraseOrder;
  seed: number;
  page: number;
}

/**
 * 视图持久化键；带版本，改结构时换键而不是猜旧值。
 */
export const PHRASE_VIEW_KEY = "ox5000-phrase-view-v1";

const MODES: readonly PhraseMasteryFilter[] = ["all", "todo", "done"];
const ORDERS: readonly PhraseOrder[] = ["level", "az", "random"];
const LEVELS: readonly string[] = ["A1", "A2", "B1", "B2", "C1", ""];

/** 搜索词上限：防一条异常长的串被写进 localStorage 并在启动时反复解析 */
const MAX_QUERY = 80;

export function defaultPhraseView(): PhraseView {
  return {
    kind: "",
    level: "",
    mode: "all",
    query: "",
    order: "level",
    seed: 0,
    page: 1,
  };
}

/** 把存储里的任意值收敛成合法视图，逐字段回落（理由同 listView 的 parseListView） */
export function parsePhraseView(raw: unknown): PhraseView {
  const base = defaultPhraseView();
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Record<string, unknown>;
  return {
    kind:
      typeof input.kind === "string" && (PHRASE_KINDS as readonly string[]).includes(input.kind)
        ? (input.kind as PhraseKind)
        : base.kind,
    level: LEVELS.includes(String(input.level)) ? (input.level as Level | "") : base.level,
    mode: MODES.includes(input.mode as PhraseMasteryFilter)
      ? (input.mode as PhraseMasteryFilter)
      : base.mode,
    query: typeof input.query === "string" ? input.query.slice(0, MAX_QUERY) : base.query,
    order: ORDERS.includes(input.order as PhraseOrder) ? (input.order as PhraseOrder) : base.order,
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

export function loadPhraseView(): PhraseView {
  if (typeof window === "undefined") return defaultPhraseView();
  try {
    const raw = window.localStorage.getItem(PHRASE_VIEW_KEY);
    if (!raw) return defaultPhraseView();
    return parsePhraseView(JSON.parse(raw));
  } catch {
    return defaultPhraseView();
  }
}

export function savePhraseView(view: PhraseView): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PHRASE_VIEW_KEY, JSON.stringify(view));
  } catch {
    // 配额满 / 隐私模式：这次不记，页面照常工作
  }
}

/** 「已掌握」查询只需要 has —— 与另外两套同形，但不共用类型 */
export interface PhraseMasteredLookup {
  has(key: string): boolean;
}

/**
 * 词组过滤。
 *
 * ## 搜索匹配英文与中文
 *
 * 与短句一致、与词表不一致：词表不搜中文（单词与释义一一对应，按释义找词语义很弱），
 * 而词组经常是「想不起来那个词组怎么说」——「提出」→ `put forward`、
 * 「归根结底」→ `at the end of the day`。只搜英文一半的入口等于没有。
 *
 * 搜索**不受类别与等级约束**：搜 `because of` 时如果还停在「搭配」一栏，
 * 用户会以为词组库里没有它。这条与词表的搜索行为一致（那里搜索也跨等级）。
 */
export function filterPhrases(
  rows: readonly Phrase[],
  criteria: PhraseCriteria,
  mastered: PhraseMasteredLookup,
): readonly Phrase[] {
  const keyword = criteria.query.trim().toLowerCase();
  let source: readonly Phrase[] = rows;

  if (keyword) {
    source = source.filter(
      (row) => row.en.toLowerCase().includes(keyword) || row.zh.toLowerCase().includes(keyword),
    );
  } else {
    if (criteria.kind) source = source.filter((row) => row.kind === criteria.kind);
    if (criteria.level) source = source.filter((row) => row.level === criteria.level);
  }

  if (criteria.mode === "todo") return source.filter((row) => !mastered.has(row.key));
  if (criteria.mode === "done") return source.filter((row) => mastered.has(row.key));
  return source;
}

/**
 * 排序。
 *
 * 三个模式各自的理由：
 *
 * - `level`（默认）：按 CEFR 等级、同级按原顺序。这是唯一的「先学哪个」建议 ——
 *   A1 的 `at home` 确实比 C1 的 `with respect to` 该先学。同级内保持产物顺序
 *   （牛津在前、VUI 在后），不按字母重排 —— 两批的编排逻辑本来就不同。
 * - `az`：查同一个词根开头的词组（`get up` / `get off` / `get on`）。
 *   `level` 模式会把它们拆散到不同等级里，想对比时看不到一起。
 * - `random`：换一种顺序抽背。
 *
 * `random` 用 key + 种子做确定性洗牌，与另外两套同一套 FNV-1a 思路：
 * 不能用 `sort(() => Math.random() - 0.5)` —— 那样翻页、勾选、切标签页
 * 都会重洗一遍，连「刚才是第几页」都回不去。
 */
export function orderPhrases(
  rows: readonly Phrase[],
  order: PhraseOrder,
  seed: number,
): readonly Phrase[] {
  if (order === "level") {
    /*
     * 稳定排序：ES2019 之后 Array#sort 保证稳定，所以同等级的条目保持
     * 产物里的原顺序（牛津在前、VUI 在后）。不能再加一层 `en` 比较器 ——
     * 那会把同一等级的牛津与 VUI 混排，而这两批的编排逻辑本来就不同。
     */
    return [...rows].sort((a, b) => levelRank(a.level) - levelRank(b.level));
  }
  if (order === "az") {
    return [...rows].sort((a, b) => a.en.localeCompare(b.en, "en"));
  }
  return [...rows].sort((a, b) => {
    const diff = shuffleRank(a.key, seed) - shuffleRank(b.key, seed);
    return diff !== 0 ? diff : a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

/** 等级排序权重：A1=0 … C1=4；认不出的等级排最后（产物已校验，走到这里是手改过） */
export function levelRank(level: Level): number {
  const index = ["A1", "A2", "B1", "B2", "C1"].indexOf(level);
  return index < 0 ? 5 : index;
}

function shuffleRank(key: string, seed: number): number {
  let hash = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export interface PhraseProgress {
  mastered: number;
  total: number;
  ratio: number;
}

/**
 * 进度。
 *
 * 分母是**当前筛选范围**（类别 + 等级）的条数，不吃搜索词与掌握筛选 ——
 * 否则选「已掌握」时进度永远 100%、搜一个词组时永远是 0/1。
 *
 * 与短句那边「按主题算」是同一个取向：分母必须等于「这一屏实际能翻到的量」。
 * 与词表那边「按板块算」不同，因为词组的筛选维度不是板块。
 */
export function phraseProgress(
  rows: readonly Phrase[],
  scope: { kind: PhraseKind | ""; level: Level | "" },
  mastered: PhraseMasteredLookup,
): PhraseProgress {
  let total = 0;
  let done = 0;
  for (const row of rows) {
    if (scope.kind && row.kind !== scope.kind) continue;
    if (scope.level && row.level !== scope.level) continue;
    total += 1;
    if (mastered.has(row.key)) done += 1;
  }
  return { mastered: done, total, ratio: total > 0 ? done / total : 0 };
}

/**
 * 每个类别各自的条数与已掌握数（侧栏与抽屉的按钮上要显示）。
 *
 * 与词表的 `bucketProgress` 同一件事：让用户一眼看到「哪一栏还剩多少」，
 * 而不是点进去才发现那一栏是空的。
 */
export interface KindCount {
  kind: PhraseKind;
  total: number;
  mastered: number;
}

export function kindCounts(rows: readonly Phrase[], mastered: PhraseMasteredLookup): KindCount[] {
  const totals = new Map<PhraseKind, { total: number; mastered: number }>();
  for (const kind of PHRASE_KINDS) totals.set(kind, { total: 0, mastered: 0 });
  for (const row of rows) {
    const slot = totals.get(row.kind);
    if (!slot) continue;
    slot.total += 1;
    if (mastered.has(row.key)) slot.mastered += 1;
  }
  return PHRASE_KINDS.map((kind) => ({
    kind,
    total: totals.get(kind)?.total ?? 0,
    mastered: totals.get(kind)?.mastered ?? 0,
  }));
}

/** 每个等级各有多少条（等级筛选项旁边显示） */
export function levelCounts(rows: readonly Phrase[]): Map<Level, number> {
  const out = new Map<Level, number>();
  for (const level of ["A1", "A2", "B1", "B2", "C1"] as const) out.set(level, 0);
  for (const row of rows) out.set(row.level, (out.get(row.level) ?? 0) + 1);
  return out;
}
