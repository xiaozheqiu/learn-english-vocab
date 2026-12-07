/** 词表加载、主键生成（§6 lib/words.ts） */
import { type Bucket, type RawRow, type Word } from "./types";
import { BUCKETS } from "./types";

/*
 * 缓存按「板块」分片，五片：A1–C1。
 *
 * 曾经是六片（多一个短语栏）。短语迁进词组栏之后这里只剩等级 ——
 * 而「一个板块 = 一个 CEFR 等级」这件事现在是结构性的，不再有例外：
 * 加载、算进度、切筛选都只看 level，没有一处要问「这一片是不是短语」。
 */
const cache = new Map<Bucket, Word[]>();

/**
 * 词条主键：`等级|单词`。
 *
 * 一个单词只有一行。旧规则是 `等级|单词|词性[|序号]`，同一个词会按词性
 * 占 2~4 行，既是「重复感」的来源，也让掌握粒度莫名其妙。
 *
 * ## 曾经在这里做过「短语分流」
 *
 * 旧版有 `isPhrase(word)`（含空格且不含逗号）把 `have to` / `ice cream`
 * 这类多词条目挑出来，主键改成 `PHRASE|have to`、板块改成 PHRASE。
 *
 * 那段代码已经删了，因为**前提消失了**：2026-12 起 `data/A1..C1.js` 里
 * 一条含空格的词条都没有（全部 11 条迁进 `data/phrases/`），所以分流函数
 * 永远返回 false —— 一个永远为假的判断留在构建路径上，比没有它更危险：
 * 下一个人会以为词表里可能还有多词条目。删掉它，这件事就由数据本身保证。
 *
 * 老进度由 migrateLegacyKeys() 负责换算，不靠这里兼容旧格式。
 */
export function buildKeys(level: Bucket, rows: readonly RawRow[]): Word[] {
  return rows.map<Word>((r) => {
    const word = String(r[0] ?? "").trim();
    return {
      key: `${level}|${word}`,
      level,
      word,
      familySize: Number(r[1]) || 0,
      gloss: String(r[2] ?? "").trim(),
      // 词性只用于显示，缺列时给空串 —— 行里那格随之不渲染
      pos: String(r[3] ?? "").trim(),
    };
  });
}

/** 动态导入单个等级的分包 */
async function importLevel(level: Bucket): Promise<readonly RawRow[]> {
  const mod = (await import(`../data/${level}.json`)) as { default: readonly RawRow[] };
  return mod.default;
}

/**
 * 载入一个等级。
 *
 * 只 import 这一个等级的分包、建好主键就交出去。整个应用不再有任何「索引文件」——
 * rank / tier / 牛津标记都已随对应筛选下线，所以这里没有「补齐」这一步，
 * 也不存在「首屏快路径 vs 完整加载」的分界。
 */
export async function loadLevel(level: Bucket): Promise<Word[]> {
  let words = cache.get(level);
  if (!words) {
    words = buildKeys(level, await importLevel(level));
    cache.set(level, words);
  }
  return words;
}

/** 搜索需要跨板块，带进度回调 */
export async function loadAll(onProgress?: (done: number, total: number) => void): Promise<Word[]> {
  let done = 0;
  const groups = await Promise.all(
    BUCKETS.map(async (level) => {
      const words = await loadLevel(level);
      done += 1;
      onProgress?.(done, BUCKETS.length);
      return words;
    }),
  );
  return groups.flat();
}

/** 已加载的等级（同步读取，供需要立刻渲染的场景） */
export function cachedAll(): Word[] {
  return BUCKETS.flatMap((level) => cache.get(level) ?? []);
}

/**
 * 词族：`单词 → { i: [屈折形…], d: [派生形…] }`。
 *
 * 按板块拆包（`fam-L.json`），用户滚到某一屏时才需要整个板块那一份。
 * 所以这里既没有模块级自动载入，也没有「开屏就预热」—— 一次点击才下载当前板块那 7~13KB。
 *
 * 为什么按板块整包加载而不是按单词：一个板块 700~1300 个词头、单包 27~52KB
 * （gzip 后 7~13KB），逐个词去发请求反而更慢；而且用户点了一个词之后，
 * 往往会接着点同一屏的另外几个。
 *
 * 载入失败降级为空 Map：行里不出现词形，其余功能不受影响。
 */
const familyCache = new Map<Bucket, Map<string, WordFamily>>();
const familyPending = new Map<Bucket, Promise<Map<string, WordFamily>>>();

/** 一个词的词形集合。两个字段都可能缺席，所以都是可选的 */
export interface WordFamily {
  /** 屈折形：-s / -ed / -ing / -er / -est，以及 went / children 这类不规则形 */
  i?: readonly string[];
  /** 派生形：-ness / -tion / -ly、un- / re- 等构成的**新词** */
  d?: readonly string[];
}

/** 取某个板块的词族；已载入则同步返回，未载入发起加载 */
export function loadFamilies(bucket: Bucket): Promise<Map<string, WordFamily>> {
  const ready = familyCache.get(bucket);
  if (ready) return Promise.resolve(ready);
  const pending = familyPending.get(bucket);
  if (pending) return pending;

  const task = (async () => {
    const map = new Map<string, WordFamily>();
    try {
      const mod = (await import(`../data/fam-${bucket}.json`)) as {
        default: Record<string, WordFamily>;
      };
      for (const [word, family] of Object.entries(mod.default ?? {})) {
        if (family && (family.i?.length || family.d?.length)) map.set(word, family);
      }
    } catch {
      // 词族是增强信息，拿不到就当没有
    }
    familyCache.set(bucket, map);
    familyPending.delete(bucket);
    return map;
  })();
  familyPending.set(bucket, task);
  return task;
}

/** 已经拿到的词族（同步读取），供渲染时按单词取；没载入过就是空 Map */
export function cachedFamilies(bucket: Bucket): Map<string, WordFamily> {
  return familyCache.get(bucket) ?? new Map<string, WordFamily>();
}

/** 五个词汇等级（含短语栏）是否都进了缓存 */
export function isLoaded(levels: readonly Bucket[]): boolean {
  return levels.every((level) => cache.has(level));
}
