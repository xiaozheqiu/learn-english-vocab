/** 词表加载、主键生成（§6 lib/words.ts） */
import { type Bucket, type RawRow, type Word } from "./types";
import { BUCKETS, PHRASE_LEVEL } from "./types";

/*
 * 缓存按「板块」分片，六片：五个词汇等级 + 短语栏。
 *
 * 短语栏不参与「等级加载」那套逻辑（它没有 CEFR 等级，也没有分包顺序要求），
 * 但对缓存来说就是又一片 JSON，用同一套机制最省事。
 */
const cache = new Map<Bucket, Word[]>();

/**
 * 短语判定：含空格、且不含逗号。
 *
 * `have to` / `according to` / `ice cream` 是短语；`a, an` 含空格但含逗号，
 * 它是冠词 a 与 an 两个书写变体并列，不是短语。连字符词（`T-shirt`）不含
 * 空格，仍是单词。
 *
 * 规则放在这里而不是在数据里加字段：数据多存一个 kind 就多一份要跟着改的真值，
 * 而这条判定是纯函数，两边（这里与 scripts/merge-words.py）用同一条规则即可。
 */
export function isPhrase(word: string): boolean {
  return word.includes(" ") && !word.includes(",");
}

/**
 * 词条主键：`等级|单词`。
 *
 * 一个单词只有一行。旧规则是 `等级|单词|词性[|序号]`，同一个词会按词性
 * 占 2~4 行，既是「重复感」的来源，也让掌握粒度莫名其妙。
 *
 * 短语不参与等级：它们的 level 记作 `PHRASE`，主键随之是 `PHRASE|have to`。
 * 这样短语有独立的一栏，不会挤进 A1 把 A1 的进度分母撑大。
 *
 * 老进度由 migrateLegacyKeys() 负责换算，不靠这里兼容旧格式。
 */
export function buildKeys(level: Bucket, rows: readonly RawRow[]): Word[] {
  return rows.map<Word>((r) => {
    const word = String(r[0] ?? "").trim();
    return {
      // 短语一律落在 PHRASE 栏，即使调用方按 A1 传进来
      key: `${isPhrase(word) ? PHRASE_LEVEL : level}|${word}`,
      level: isPhrase(word) ? PHRASE_LEVEL : level,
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
