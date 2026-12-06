/**
 * 词表视图状态（§5 F1）：筛选条件 + 页码的持久化，以及过滤 / 板块进度的纯函数。
 *
 * 为什么单独一个文件：这三件事都是「输入快照、输出结果」，不碰 React，
 * 可以直接单测；组件只做 setState 包装。
 *
 * ## 只有四个维度
 *
 * 等级 / 掌握状态 / 首字母 / 搜索词。曾经还有三个，都已下线：
 *
 *   学习档位        和等级回答的是同一个问题（「这个词够不够常用」），
 *                   而词表本身就是牛津官方分级清单，再切一刀只会让人以为有两套难度。
 *   牛津 3000/5000  词表就是那 4955 个官方词头，「表外」在结构上永远为空；
 *                   3000 与 5000 的分界又和等级高度重叠，筛出来和按等级看差不多。
 *   距上次标记      只有已标掌握的词才有标记时间，未掌握的一律不算到期 ——
 *                   它把「筛选」和「复习排期」混在一起，而这个应用不做复习排期。
 *
 * 副作用是好的：整份视图不再依赖任何索引文件，首屏加载一个等级就能给出正确结果，
 * 不必为了一个筛选项先等两份 JSON 到齐。
 */
import { isLevelFilter, type LevelFilter, type MasteryFilter, type Word } from "./types";

export interface ListCriteria {
  level: LevelFilter;
  mode: MasteryFilter;
  /** 首字母筛选："all" 不过滤，否则只看该字母开头的词 */
  initial: InitialFilter;
  query: string;
}

export interface ListView extends ListCriteria {
  /**
   * 排序方式：default = 保持数据原始（字母）顺序；random = 换一种乱序。
   *
   * 为什么需要它：词表按字母序排，连着背 A1 前几十个词时记住的是
   * 「a, an · about · above · across」这串流动，而不是词义本身。
   * 打乱之后每个词都得单独回忆，位置线索不再起作用。
   *
   * 它**不属于** ListCriteria：排序不改变结果集，只改变顺序，所以
   * filterWords 不读它、抽屉的条数预览也不受它影响（见 applyOrder）。
   */
  order: OrderFilter;
  /**
   * 乱序的种子。
   *
   * 不能在渲染时现算 Math.random()：那样每次重渲染都重洗一遍，
   * 翻页、勾选、切回标签页都会看到完全不同的顺序，连「刚才那一页」都回不去。
   * 种子随「确定」动作更新，同一轮内排序稳定。
   */
  seed: number;
  page: number;
}

/*
 * 键名里的 `ox5000` 是**历史数据的地址**，不是品牌前缀 —— 改掉等于让
 * 老用户已有的这份视图状态再也读不到。应用对外的名字已经改成「拾词」，
 * 但这类指向用户浏览器里既有数据的键保持原样。
 */
/** 只记视图状态，不记用户数据；键名带版本，将来改结构可以换键而不是猜旧值 */
export const LIST_VIEW_KEY = "ox5000-list-view-v2";

const MODES: readonly MasteryFilter[] = ["all", "todo", "done"];

/**
 * 排序方式；只影响顺序，不影响筛选结果。
 *
 * 只有两档：字母序与随机。曾经还有按口语词频排的 freq —— 它读 rank 索引，
 * 于是「换个看法」都要先等一份 62KB 的 JSON 到齐，把这个纯视图问题
 * 变成了加载顺序问题。不划算。
 */
export type OrderFilter = "default" | "random";
const ORDER_FILTERS: readonly OrderFilter[] = ["default", "random"];

/**
 * 字母筛选按钮的候选。
 *
 * 少了 x：4955 条里没有一条以 x 开头（已逐条核过），给一个点了永远空态的按钮
 * 只是噪声。字母本身仍按 /^[a-z]$/ 判定，将来数据里出现 x 开头的词时
 * 只需把它加回这个数组，initialOf 不用改。
 */
export const INITIALS = [
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
  "g",
  "h",
  "i",
  "j",
  "k",
  "l",
  "m",
  "n",
  "o",
  "p",
  "q",
  "r",
  "s",
  "t",
  "u",
  "v",
  "w",
  "y",
  "z",
] as const;
export type Initial = (typeof INITIALS)[number];
export type InitialFilter = "all" | Initial;

const INITIAL_SET: ReadonlySet<string> = new Set<string>(["all", ...INITIALS]);

/**
 * 词条的首字母（小写）。
 *
 * 词表里全部是 ASCII 字母开头的词（已核对 4955 条，没有数字 / 符号 / 非拉丁开头），
 * 所以不做归一化之外的兜底：取不到 a–z 就返回空串，筛选时自然被排除。
 */
export function initialOf(word: string): string {
  const first = word.trim().charAt(0).toLowerCase();
  return /^[a-z]$/.test(first) ? first : "";
}

/** 搜索词上限：防一条异常长的串被写进 localStorage 并在启动时反复解析 */
const MAX_QUERY = 80;

export function defaultListView(level: LevelFilter): ListView {
  return {
    level,
    mode: "all",
    initial: "all",
    order: "default",
    seed: 0,
    query: "",
    page: 1,
  };
}

/**
 * 把存储里的任意值收敛成合法视图。
 * 逐字段回落而不是整条丢弃：将来某天等级列表变了，用户的页码和搜索词不必一起作废。
 *
 * 旧版本写下的 tier / oxford / review 三个键被直接忽略 —— 那些控件已经不在了，
 * 字段留在存储里也不影响这里。
 */
export function parseListView(raw: unknown, fallbackLevel: LevelFilter): ListView {
  const base = defaultListView(fallbackLevel);
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Record<string, unknown>;
  const level = isLevelFilter(input.level) ? input.level : base.level;
  const mode = MODES.includes(input.mode as MasteryFilter)
    ? (input.mode as MasteryFilter)
    : base.mode;
  const initial = INITIAL_SET.has(input.initial as string)
    ? (input.initial as InitialFilter)
    : base.initial;
  const order = ORDER_FILTERS.includes(input.order as OrderFilter)
    ? (input.order as OrderFilter)
    : base.order;
  // 种子只认非负整数；坏值退回 0，排序函数会把它当成一个合法的固定洗牌
  const seed =
    typeof input.seed === "number" && Number.isFinite(input.seed) && input.seed >= 0
      ? Math.floor(input.seed)
      : base.seed;
  const query = typeof input.query === "string" ? input.query.slice(0, MAX_QUERY) : base.query;
  const page =
    typeof input.page === "number" && Number.isFinite(input.page) && input.page >= 1
      ? Math.floor(input.page)
      : base.page;
  return {
    level,
    mode,
    initial,
    order,
    seed,
    query,
    page,
  };
}

/** 读回上次的视图；隐私模式下 localStorage 会抛，读不到就当第一次来 */
export function loadListView(fallbackLevel: LevelFilter): ListView {
  if (typeof window === "undefined") return defaultListView(fallbackLevel);
  try {
    const raw = window.localStorage.getItem(LIST_VIEW_KEY);
    if (!raw) return defaultListView(fallbackLevel);
    return parseListView(JSON.parse(raw), fallbackLevel);
  } catch {
    return defaultListView(fallbackLevel);
  }
}

export function saveListView(view: ListView): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LIST_VIEW_KEY, JSON.stringify(view));
  } catch {
    // 配额满 / 隐私模式：这次不记，页面照常工作
  }
}

/** 「已掌握」查询：只要 has —— 标记时间不再有读的地方 */
export interface MasteredLookup {
  has(key: string): boolean;
}

/**
 * 词表过滤。
 *
 * 搜索跨全部等级、不服从等级筛选：曾经这里是「先按等级过滤再搜索」，
 * 结果搜 abandon（B2 词）在默认 A1 下永远是「没有匹配」——明明全库已加载，
 * 用户却以为词表里没这个词。
 *
 * 首字母**不**这样：它是普通筛选条件，在当前等级内生效。
 * 停在 A1 选 S 就只出 A1 里 s 开头的词 —— 想跨等级看，把等级选成「全部」。
 * （早先把它当「浏览入口」处理、选字母就悄悄跳到全库，等于替用户改了他
 * 明确设过的等级条件，停在 A1 的人会被莫名拉走。）
 *
 * 搜索只匹配单词本身。曾经按输入语言分流（含汉字就去匹配中文释义），
 * 那条路随着中文释义一起删了 —— 现在词表里根本不存译文，没什么可搜的。
 */
export function filterWords(
  words: readonly Word[],
  criteria: ListCriteria,
  mastered: MasteredLookup,
): readonly Word[] {
  const keyword = criteria.query.trim().toLowerCase();
  let source: readonly Word[] = words;

  if (!keyword && criteria.level !== "ALL") {
    source = source.filter((w) => w.level === criteria.level);
  }
  if (criteria.initial !== "all") {
    source = source.filter((w) => initialOf(w.word) === criteria.initial);
  }
  if (keyword) {
    source = source.filter((w) => w.word.toLowerCase().includes(keyword));
  }
  if (criteria.mode === "todo") return source.filter((w) => !mastered.has(w.key));
  if (criteria.mode === "done") return source.filter((w) => mastered.has(w.key));
  return source;
}

/**
 * 乱序排序。
 *
 * 为什么不直接 sort(() => Math.random() - 0.5)：那是个假随机排序（比较器
 * 不自洽，结果取决于引擎的排序实现），更要命的是每渲染一次就重洗一遍 ——
 * 翻页、勾一个词、切回标签页，看到的都是另一批词，连「刚才是第几页」都回不去。
 *
 * 这里用「key + 种子」算一个哈希当排序键，于是同一轮内顺序完全确定：
 * 换页、勾选、切标签页都不动，只有重新点一次「确定」（换种子）才换一种排法。
 * 它也不依赖输入数组的原有顺序，将来数据源顺序变了，同一颗种子给出的
 * 仍是同一组词序的语义等价物。
 */
export function applyOrder(
  words: readonly Word[],
  order: OrderFilter,
  seed: number,
): readonly Word[] {
  if (order !== "random") return words;
  // 排一次数组副本，不碰入参
  return [...words].sort((a, b) => {
    const diff = shuffleRank(a.key, seed) - shuffleRank(b.key, seed);
    // 哈希相同时按 key 兜底，保证结果与输入顺序无关
    return diff !== 0 ? diff : a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

/**
 * key 在给定种子下的排序权重（0–1 的浮点）。
 *
 * FNV-1a 混合种子后取 32 位，再折成浮点参与比较。够散、够快，
 * 而且不需要引入随机数库 —— 这里要的是「确定的一团乱」，不是密码学随机。
 */
function shuffleRank(key: string, seed: number): number {
  let hash = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export interface ScopeProgressInfo {
  /** 这一段进度描述的是哪个板块：LEVELS 之一，或全库 */
  scope: LevelFilter;
  mastered: number;
  total: number;
  /** 0–1；total 为 0 时给 0，避免 NaN */
  ratio: number;
}

/**
 * 板块掌握进度。
 *
 * 分母是板块总词数，不吃搜索词和掌握筛选 —— 否则选「已掌握」时进度永远 100%、
 * 搜一个词时永远是 0/1，这个数字就失去意义了。
 */
export function scopeProgress(
  words: readonly Word[],
  scope: LevelFilter,
  mastered: MasteredLookup,
): ScopeProgressInfo {
  let total = 0;
  let done = 0;
  for (const word of words) {
    if (scope !== "ALL" && word.level !== scope) continue;
    total += 1;
    if (mastered.has(word.key)) done += 1;
  }
  return { scope, mastered: done, total, ratio: total > 0 ? done / total : 0 };
}
