/** 共享类型与常量（§5 F4 / §6 lib/types.ts） */

export const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export type Level = (typeof LEVELS)[number];

/**
 * 词表板块 = 五个 CEFR 等级，只有这五个。
 *
 * ## 这里曾经有第六个板块 `PHRASE`
 *
 * 旧版把 `have to` / `according to` / `ice cream` 这类含空格的多词条目
 * 从词表里挑出来单列成一栏，主键 `PHRASE|have to`。那是个补丁：
 * 词条本来就不该含空格，靠 `word.includes(" ")` 事后分流，等于承认源数据里
 * 混着不属于词表的东西。
 *
 * 2026-12 起它们全部迁进了真正的词组栏（`lib/phrases.ts`），词表里
 * 一条多词条目都没有了。所以这个板块常量一起删掉 —— 留着它就是留一个
 * 永远为空的分栏，界面上还会多一个点了没内容的「短语」按钮。
 *
 * **旧主键不用迁移**：`PHRASE|have to` 现在正是词组的合法主键，
 * 已经标过掌握的那 11 条原样生效（见 `lib/phrases.ts` 的 `phraseKey`）。
 */
export type Bucket = Level;
/** 板块筛选能选的范围：五个等级 + 全部 */
export const BUCKETS = LEVELS;

export type LevelFilter = Bucket | "ALL";

/**
 * 板块的中文显示名。
 *
 * A1–C1 直接用代号（那是官方等级名，用户认得）。显示名集中在这里，
 * 进度条、筛选按钮、空态文案共用，不各写一份。
 */
export const BUCKET_LABELS: Record<LevelFilter, string> = {
  A1: "A1",
  A2: "A2",
  B1: "B1",
  B2: "B2",
  C1: "C1",
  ALL: "全库",
};

/** 板块代号 → 显示名 */
export function bucketLabel(bucket: LevelFilter): string {
  return BUCKET_LABELS[bucket] ?? bucket;
}

export function isLevelFilter(value: unknown): value is LevelFilter {
  return (
    value === "ALL" || (typeof value === "string" && (BUCKETS as readonly string[]).includes(value))
  );
}

/** 只认五个词汇等级（加载分包、算学习进度时用；词组栏不走这条路径） */
export function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value);
}

/**
 * 每页条数。
 *
 * 上限从 500 收到 200：实测 500 行是 7608 个 DOM 节点，切一次页要 250ms
 * （主要是浏览器排版，不是 React），而 200 行只要 200ms 且页数仍有 27 页。
 * 500 带来的收益只是「少点 16 次下一页」，代价是每次翻页都卡一下。
 */
export const PAGE_SIZES = [20, 50, 100, 200] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/**
 * 词表行（由 src/data/*.json 归一化而来）。
 *
 * 只有四个字段。曾经还有 rank（词频序）、tier（学习档位）、ox3000 / ox5000
 * （牛津官方标记）—— 它们各自服务一个筛选维度，而那三个维度现已全部下线，
 * 字段随之删除。这不是「暂时没人读」，是**真的没有读的地方**：
 * 词表加载路径里已经不存在「补齐索引」这一步，加回来就得先解释它给谁用。
 */
export interface Word {
  /**
   * 这个词有几个其他词形（屈折 + 派生），0 表示没有。
   *
   * 只存个数、不存词形：个数决定「这一行的词形格子渲染不渲染」，
   * 必须随词表一起到手；词形本身在 fam-*.json，随列表一起按板块加载。
   */
  familySize: number;
  /**
   * 中文释义，行内直接显示在单词后面的括号里。
   *
   * 来自 `data/*.js` 第 3 列（牛津义项翻译，每词留前 1~2 义）。它是**辅助**不是
   * 权威：多义词的主力义之外看不到（`get` 只有「收到；接到」），有近义重复与
   * 冷僻义残留，查完整义项仍然要点单词跳三方词典。
   */
  gloss: string;
  /**
   * 主键：`板块|单词`。
   *
   * 一个单词只有一行。旧规则是 `等级|单词|词性[|序号]`，同一个词会按词性
   * 占 2~4 行，既是「重复感」的来源，也让掌握粒度变得莫名其妙。
   * 旧进度由 db.ts 的 migrateLegacyKeys() 换算。
   */
  key: string;
  /** 所属板块：A1–C1（词组不在这个类型里，见 lib/phrases.ts） */
  level: Bucket;
  /**
   * 词性，原样来自源数据第二列（`n.` / `adj., v.(B2)`）。
   *
   * 只用于显示：桌面表格在单词与释义之间印它。不参与筛选、不进主键 ——
   * 认不认识一个词，与它属于哪个词类无关。
   */
  pos: string;
  word: string;
}

/**
 * 构建产物行：`[单词, 词形数, 中文释义, 词性]`。
 *
 * 源数据 `data/*.js` 是 5 元组 `[单词, 词性, 中文释义, 3000/5000, 序号]`，
 * 产物只留其中三项有用的，另外补一个构建期算出的词形数：
 *
 *   - 词性：进第四列。桌面表格按「单词 · 词性 · 释义 · 词形」排列，行里要印它；
 *     但它仍然不参与筛选、不进主键 —— 认不认得这个词与它属于哪个词类无关；
 *   - 序号与 3000/5000：从没进过 UI。
 *
 * 释义在第三列，行内直接显示（见下面的 `Word.gloss`）。
 * 原始 5 元组仍在 `data/*.js`，那是数据源，不是产物。
 */
export type RawRow = [string, number?, string?, string?];

export type MasteryFilter = "all" | "todo" | "done";

/** 偏好（meta.prefs）：只剩词表本身的显示选项 */
export interface Prefs {
  pageSize: PageSize;
  defaultLevel: LevelFilter;
}

export const DEFAULT_PREFS: Prefs = {
  pageSize: 20,
  defaultLevel: "A1",
};

/** meta store 里真正还在用的四把键 */
export interface MetaState {
  /** 旧 localStorage 是否已迁移 */
  migratedFromLocal: boolean;
  /** 旧主键（等级|单词|词性）是否已换算成新主键（板块|单词） */
  migratedKeys: boolean;
  /**
   * 短句主键从三段换成四段之后，旧的三段键是否已展开。
   *
   * 三段的 `SENT|分片|英文` 在「同分片内同英文不同单元」的 656 行上会撞车，
   * 四段的 `SENT|分片|单元|英文` 才唯一。换算时把旧键展开到该分片内所有
   * 同英文的行（用户当时标过的那一行确实标过，但无法区分是哪一行）。
   *
   * 与 `migratedKeys` 分开记：那是词表的主键换算，这是短句的，两件事
   * 发生在不同版本，也可能只发生一件。
   */
  migratedSentenceKeys: boolean;
  prefs: Prefs;
}

export const DB_NAME = "ox5000";
/**
 * v2：删掉复习遗留的 srs / reviews / days 三个 store，并清掉锁屏相关的 meta 键。
 * v3：加 `drills` —— 自测作答流水（见 DrillRecord）。
 */
export const DB_VERSION = 3;

/**
 * 一次自测的流水记录（`drills` store）。
 *
 * ## 为什么只存汇总，不存每题对错
 *
 * 「这周比上周记得牢吗」只需要每次的正确率；存每题对错要先设计一套「同一个词
 * 跨时间怎么对比」的模型，而这一版还没有用它的地方。先记能回答那个问题的最小字段，
 * 将来真要拟合复习曲线再加 —— 那时才知道该存什么。
 *
 * 追加写、不更新、不删除：它是流水账，不是状态。`at` 用客户端时间即可，
 * 这里没有多设备互相覆盖的问题（各设备各记各的，合并方式是「都留着」）。
 */
export interface DrillRecord {
  /** 自增主键（IndexedDB autoIncrement） */
  id?: number;
  /** 结束时刻（epoch ms） */
  at: number;
  /** 出题范围的简短描述，如「A1」「全库」「2026-11-08 那次筛选」——只供人读 */
  scope: string;
  /** 题量 */
  total: number;
  /** 答对数 */
  correct: number;
}

/** 旧版 localStorage 键名，保留作备份（§5 F4） */
export const LEGACY_MASTERED_KEY = "ox5000-mastered-v1";
