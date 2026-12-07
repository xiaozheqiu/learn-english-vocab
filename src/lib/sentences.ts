/**
 * 短句：类型、分组清单、分片加载。
 *
 * ## 为什么是独立一套，而不是塞进 Word
 *
 * 短句与单词差在三个地方，硬合并会把两边都弄坏：
 *
 *   1. **规模**：短句 37676 条，是单词（4955）的 7.6 倍。单词表可以五片全装，
 *      短句必须按需加载、且不能一次性进内存。
 *   2. **排版**：单词行是「单词（释义）」加词形列表；短句是英文整句 + 中文整句
 *      两行，字号、行高、折行规则都不同。共用一个行组件只会让两边都长满
 *      `if (isSentence)`。
 *   3. **主键**：单词主键 `板块|单词`，短句主键要带来源组（`句子|conv-1|How are you?`），
 *      否则同一句在不同教材里会互相覆盖掌握状态。
 *
 * 所以共用的是**能力**而不是数据结构：`listView` 的筛选与排序、`mastery` 的
 * 进度存储、分页器、筛选条，都按各自的数据跑同一套纯函数。
 */
import MANIFEST from "../data/sentences/manifest.json";

/**
 * 短句行。
 *
 * ## 三个分类维度，不是两个
 *
 * 语料源的 `unit` 是一个字符串：`日常生活 一 · I Live in Pasadena`。
 * 它里面其实装着**两层**信息，拆开之后一共三个可筛的维度：
 *
 * | 维度   | 例                    | 界面上在哪        |
 * | ------ | --------------------- | ----------------- |
 * | 来源   | 日常对话（eslfast）   | 筛选「来源」      |
 * | 主题   | 日常生活 一           | 筛选「主题」      |
 * | 单元   | I Live in Pasadena    | 筛选「单元」+ 行下方 |
 * | 等级   | A1                    | 筛选「等级」      |
 *
 * 曾经只把 `unit` 原样存着、筛的时候现切第一段——那样「主题」永远只能筛到
 * 「日常生活 一」，而用户真正想找的是「那段关于住哪儿的对话」。
 * 所以这里在**入库时**就拆好，不让界面反复 split。
 */
export interface Sentence {
  /** 主键：`SENT|<分片>|<英文原句>` */
  key: string;
  /** 所属分片 id，如 `conv-1`、`oxford` */
  chunk: string;
  /** 英文原句 */
  en: string;
  /** 中文对译 */
  zh: string;
  /*
   * 这里原本有 `level: Level`（CEFR 等级）。
   *
   * 删掉的理由：短句的核心操作是「按场景挑一段来练」，等级不参与任何真实
   * 决策。它唯一的作用是当筛选维度，而筛选维度又必须跟着「加载粒度 = 主题」
   * 走 —— 于是引出一整套问题（主题只含单一等级、等级按钮要不要置灰、
   * 空的等级怎么解释）。从源头删掉，这些问题一起消失。
   *
   * 语料里的那一列是抓取时按词表估的，本来也不是权威标注。
   */
  /** 主题（分类）：`日常生活 一`、`银行`、`Unit 1 Greetings` */
  topic: string;
  /** 单元（篇/段/课）：`I Live in Pasadena`、`Opening a Checking Account` */
  title: string;
  /** 原始单元串，`主题 · 单元`；保留它是为了让行里能显示完整出处 */
  unit: string;
}

/** 分片清单项，来自 `data/sentences/manifest.json` */
export interface SentenceChunk {
  id: string;
  /** 所属组（一个组可能切成多片，`conv-1` / `conv-2` 同属 `conv`） */
  group: string;
  /**
   * 组的中文名，如「场景会话」。
   *
   * 这里曾经还有一个 `note`（「按语言功能分 28 个单元：请求、拒绝、道歉、投诉」），
   * 显示在来源筛选下面。删掉的理由：它在替标签解释标签 —— 名字已经说了
   * 「功能会话」，那一行只是把同样的信息重复一遍，还占掉侧栏一行高度。
   */
  label: string;
  /** 第几片 / 共几片；没切过的组是 1 / 1 */
  part: number;
  parts: number;
  /** 条数 */
  count: number;
  /**
   * 这一片覆盖哪些主题。
   *
   * 分片按主题打包（一片可含多个主题，但同一主题绝不跨片），
   * 所以「选中主题 → 命中哪一片」是一次数组查询，不需要再维护第二份映射。
   */
  topics: string[];
}

/**
 * 源数据元组：`[英文, 中文, 单元]`。
 *
 * 曾经有第四列「等级」。它已经删掉了 —— 短句按主题学整句，一句
 * `Where do you live?` 该算 A1 还是 A2 对学习者没有指导意义，
 * 真正决定先学哪一段的是主题（租房、看病、点餐）。
 */
export type RawSentence = [string, string, string];

/**
 * 主键：`SENT|<分片>|<单元>|<英文原句>`。
 *
 * ## 为什么必须带 unit
 *
 * 同一句话在语料里会反复出现 —— `Why not?` 在 eslfast-1 里出现在 5 段不同的
 * 对话中，`What do you mean?` 出现 10 次。全量 33400 行里有 **656 行**属于
 * 「同分片内同英文但不同单元」，分布在 30 个分片里（conv-8 一处就有 117 行）。
 *
 * 早先主键是 `SENT|<分片>|<英文>`，于是这 656 行共享同一个键 ——
 * 勾掉「约会交友 / Ask Her Out」里的 `Why not?`，另外 4 段对话里的
 * 同一个句子也会一起变成已掌握，而用户根本没学过那几段。反过来取消也一样。
 *
 * 这不是「重复数据」，是**语料的真实结构**：每一段对话都是独立的课文，
 * 同一个短句在不同语境里出现，本来就该分别记「这一段我学过了没」。
 * 所以修主键而不是去重（去重会像早先那次一样把对话拆残）。
 *
 * ## 为什么 unit 放在英文前面
 *
 * 英文原句里可能有 `|`（虽然当前语料里没有），放在最后一位时只要句子含 `|`
 * 就会把段数算错。unit 是受控字符串（`主题 · 单元`），不含竖线，放前面安全。
 *
 * ## 旧进度
 *
 * 旧键 `SENT|分片|英文` 有三段，新键四段。`keyKind()` 只看 `SENT|` 前缀，
 * 两种格式都认作短句，不会误判成词表键。旧键由
 * `db.ts` 的 `migrateSentenceKeys()` 换算：把旧键展开到该分片内所有
 * 同英文的行（用户当时看到的那一行确实标过，其余副本没标过 —— 但无法
 * 区分是哪一个，只能保守地全部继承）。
 */
export function sentenceKey(chunk: string, unit: string, en: string): string {
  return `SENT|${chunk}|${unit}|${en}`;
}

/**
 * 把 `主题 · 单元` 拆成两段。
 *
 * 分隔符是语料约定（` · `，全角间隔点）。没有分隔符时整串当主题、单元留空——
 * 牛津短语表就是这样（`Oxford Phrase List A1`），它本来没有「篇」的概念。
 */
export function splitUnit(unit: string): { topic: string; title: string } {
  const index = unit.indexOf(" · ");
  if (index < 0) return { topic: unit.trim(), title: "" };
  return {
    topic: unit.slice(0, index).trim(),
    title: unit.slice(index + 3).trim(),
  };
}

/** 元组 → 行 */
export function buildSentences(chunk: string, rows: readonly RawSentence[]): Sentence[] {
  return rows.map(([en, zh, unit]) => {
    const { topic, title } = splitUnit(unit);
    return {
      key: sentenceKey(chunk, unit, en),
      chunk,
      en,
      zh,
      topic,
      title,
      unit,
    };
  });
}

/* ── 加载 ──────────────────────────────────────────────────────── */

const chunkCache = new Map<string, Sentence[]>();
const chunkPending = new Map<string, Promise<Sentence[]>>();

/**
 * 分片清单，**同步可用**。
 *
 * 静态 import 而不是 `import()`：它只有 2KB，动态加载毫无收益；而异步读它
 * 曾造成一个真实的性能事故 —— 首次打开短句页时 `view.group` 还是空串
 * （默认组要等 manifest 到了才知道是哪个），加载 effect 抢先以空组执行，
 * 把「空组」当成「全部来源」，首屏下载 43MB / 90 个请求、第一行数据 938ms。
 *
 * `resolveJsonModule` 会把 JSON 的字面量类型推得很具体，与 `SentenceChunk[]`
 * 不能直接互赋，所以过一层 `unknown`；形状由 scripts/build-sentences.mjs 保证。
 */
const MANIFEST_ROWS = MANIFEST as unknown as SentenceChunk[];

/** 分片清单（同步） */
export function manifestSync(): SentenceChunk[] {
  return MANIFEST_ROWS;
}

/** 与 manifestSync 等价，保留 Promise 形态给「可能换成远程清单」的将来 */
export async function loadManifest(): Promise<SentenceChunk[]> {
  return MANIFEST_ROWS;
}

/** 已拿到的清单（同步） */
export function cachedManifest(): SentenceChunk[] {
  return MANIFEST_ROWS;
}

/**
 * 载入一个分片。
 *
 * 走 `import()` 而不是 fetch：Vite 会把它切成独立的 chunk，只有真的要显示
 * 这一组时才下载。文件名用变量拼，所以必须显式列在 vite 的 glob 里
 * （见 vite.config.js 的 sentences 说明）—— 动态拼接的 import 不会被静态分析。
 */
export async function loadSentenceChunk(id: string): Promise<Sentence[]> {
  const ready = chunkCache.get(id);
  if (ready) return ready;
  const pending = chunkPending.get(id);
  if (pending) return pending;

  const task = (async () => {
    try {
      const mod = (await import(`../data/sentences/${id}.json`)) as {
        default: RawSentence[];
      };
      const rows = buildSentences(id, mod.default ?? []);
      chunkCache.set(id, rows);
      return rows;
    } catch {
      // 分片拿不到就是空：界面显示「这一组为空」，不影响其它组
      const empty: Sentence[] = [];
      chunkCache.set(id, empty);
      return empty;
    } finally {
      chunkPending.delete(id);
    }
  })();
  chunkPending.set(id, task);
  return task;
}

/** 已经载入的分片（同步读取，供筛选时立刻拿到） */
export function cachedSentences(): Sentence[] {
  const out: Sentence[] = [];
  for (const rows of chunkCache.values()) out.push(...rows);
  return out;
}

/** 某个分片是否已载入 */
export function isChunkLoaded(id: string): boolean {
  return chunkCache.has(id);
}

/**
 * 建「分片|英文 → 单元[]」索引，供短句主键迁移用。
 *
 * ## 为什么要读全部分片
 *
 * 旧的三段键 `SENT|分片|英文` 缺 unit，而 unit 只能从语料查。要展开旧键，
 * 就得知道「这个分片里这句英文出现在哪些单元」—— 那是全量信息，没有捷径。
 *
 * ## 代价与时机
 *
 * 全量 31 片、33400 行，解压后约 4.5MB。这只在**真的存在旧三段键时**才调用
 * （`pendingMigrations()` 先看段数，绝大多数用户升级一次之后就不再触发）。
 * 与词表那条「有待迁数据才 loadAll」是同一个取向：不为一次性的迁移让每次
 * 启动都付带宽。
 *
 * 分片加载失败就跳过那一部分：迁移会保守地保留旧键（`expand` 查不到时返回
 * null），不会因为一个分片 404 就把进度删掉。
 */
export async function buildSentenceUnitIndex(): Promise<Map<string, string[]>> {
  const index = new Map<string, string[]>();
  const chunks = manifestSync();
  await Promise.all(
    chunks.map(async (chunk) => {
      const rows = await loadSentenceChunk(chunk.id);
      for (const row of rows) {
        const key = `${row.chunk}|${row.en}`;
        const units = index.get(key);
        if (units) {
          if (!units.includes(row.unit)) units.push(row.unit);
        } else {
          index.set(key, [row.unit]);
        }
      }
    }),
  );
  return index;
}
