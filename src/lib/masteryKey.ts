/**
 * 旧主键 → 新主键换算。
 *
 * ## 为什么要迁移
 *
 * 老版本的主键是 `等级|单词|词性[|序号]`，同一个词会占 2~4 行（`arm` 在 A1 是
 * `A1|arm|n.`、在 C1 是 `C1|arm|v.`）。合并成一个词一行之后主键变成
 * `板块|单词`，**5321 个旧 key 没有一个能直接命中新 key** —— 不迁移的话，
 * 所有老用户在升级那一刻会看到「进度全没了」。
 *
 * ## 映射规则
 *
 * 旧 key 里的单词不变，只是砍掉词性并补齐板块：
 *
 *   A1|arm|n.          → A1|arm      （取最低等级那一行选的板块，即 A1）
 *   C1|arm|v.          → A1|arm      （同一个词的最高等级行并进 A1）
 *   A1|one number/|…   → A1|one      （抓取残留的词头）
 *
 * 所以迁移不需要「词 → 板块」的完整对照表：把 key 拆出 `等级` 与 `单词` 即可。
 * **一个词有多行时，任意一行都能算出同一个新 key**，
 * 于是「A1 的 arm 标了、C1 的 arm 没标」这种老状态会合并成「arm 已掌握」——
 * 这符合合并的语义：认识这个词，就是认识它的各个词性。
 *
 * 词头修正（`one number/` → `one`）必须显式列出，因为那是抓取事故，
 * 不能靠规则推出来。
 *
 * ## 短语那条规则去哪了
 *
 * 旧版还有一行「`A1|have to|modal v.` → `PHRASE|have to`（短语一律落短语栏）」。
 * 现在它没了，但有空格的老 key **仍然会被算成 `PHRASE|have to`** ——
 * 因为那个算式现在是 `migrateKey` 里唯一正确的答案：`have to` 不在任何
 * A1–C1 板块里，它在词组栏（`lib/phrases.ts`），主键恰好就是 `PHRASE|have to`。
 * 不同的是判断依据从「有没有空格」变成了「查词表」—— 见 `buildBucketMapFromWords`。
 */
import { PHRASE_BUCKET, PHRASE_KEY_PREFIX } from "./phrases";

/**
 * 掌握键的**类型**。
 *
 * ## 为什么要有这个类型
 *
 * 库里同一个 `mastery` 表存着**三**种东西：词表的、短句的、词组的「已掌握」。
 * 它们的 key 形状不同，但**没有任何结构性的标记**说明某一行是哪一种 ——
 * 只能靠字符串形状去猜：
 *
 *   词表  A1|about             两段
 *   词组  PHRASE|have to       两段（前缀不同）
 *   短句  SENT|eslfast-1|Hi.    三段
 *
 * 而旧版词表主键 `A1|arm|n.` 也是三段。于是「三段」这个判据同时命中两种
 * 完全不同含义的东西 —— 这个 bug 已经真实发生过两次（云端归一化、
 * 本地迁移各一次），每次都静默吞掉一批进度。
 *
 * ## 根治方式
 *
 * 把「这个 key 是什么」变成一次**显式判断**，所有需要区分的地方都调它，
 * 而不是各自写 `split("|").length >= 3` 或 `startsWith("SENT|")`。
 * 将来再出现第四种 key，只要改这一个函数。
 *
 * @see `keyKind()` 是唯一的判断入口。
 */
export type KeyKind = "word" | "sentence" | "phrase";

/**
 * 短句主键前缀，与 `lib/sentences.ts` 的 `sentenceKey()` 同一口径。
 *
 * **不要直接用它做判断** —— 用 `keyKind()`。这里导出只是为了让生成短句 key
 * 的那一侧（以及测试）能引用同一个常量。
 */
export const SENTENCE_KEY_PREFIX = "SENT|";

/**
 * 判断一个掌握键属于哪一类。
 *
 * 这是**唯一**允许按 key 形状判断的地方。其他所有代码都该调它 ——
 * 散落各处的 `startsWith("SENT|")` 与 `split("|").length` 正是这个 bug
 * 反复复发的原因。
 */
export function keyKind(key: string): KeyKind {
  if (key.startsWith(SENTENCE_KEY_PREFIX)) return "sentence";
  if (key.startsWith(PHRASE_KEY_PREFIX)) return "phrase";
  return "word";
}

/** 是不是短句的键（`keyKind` 的便捷包装） */
export function isSentenceKey(key: string): boolean {
  return keyKind(key) === "sentence";
}

/**
 * 是不是词组的键。
 *
 * 这一层是 2026-12 加进来的：词组从「词表里的短语栏」搬成独立一栏之后，
 * 它有了自己的 5000 多条进度。凡是要「按栏统计 / 按栏清空」的地方都得能
 * 把它认出来 —— 早先 `/^[A-Z][12]\|/` 之外的全算 word，于是词组会被算进
 * 「词表已掌握 N 个」，而分母是 4944 个单词。
 */
export function isPhraseKey(key: string): boolean {
  return keyKind(key) === "phrase";
}

/**
 * 是不是**旧版词表主键**（`等级|单词|词性[|序号]`，四段以内、至少三段）。
 *
 * 短句键虽然也是三段，但它不是旧词表主键 —— 所以这里先排除短句。
 * 把这条判断收进函数，是为了让「段数」这个脆弱的形状判据只出现在一个地方：
 * 早先 DB 层自己写 `key.split("|").length >= 3`，于是短句被当成「有待迁移」，
 * 每次启动都白跑一遍全表迁移。
 */
export function isLegacyWordKey(key: string): boolean {
  if (isSentenceKey(key)) return false;
  // 新主键恰好两段：`A1|word` / `PHRASE|have to`；旧格式至少三段
  return key.split("|").length >= 3;
}

/** 抓取时漏进词头的 slug 残留；与 scripts/merge-words.py 的 WORD_FIX 同一份 */
const WORD_FIX: Record<string, string> = {
  "one number/": "one",
};

/**
 * 含空格且不含逗号 = 多词条目；`a, an` 是冠词两个书写变体，不算。
 *
 * ## 它现在只服务旧 key，不再描述词表
 *
 * 这个词表里已经一条多词条目都没有了（见 `lib/words.ts` 的 `buildKeys`），
 * 所以这个函数**不该再被用来判断「当前数据长什么样」**。它唯一的用途是
 * 读旧 key：`A1|have to|modal v.` 这种四段旧格式里，单词部分带空格就是
 * 当年那条短语栏的，换算出 `PHRASE|have to` —— 正好是词组栏现在的主键。
 */
function isMultiword(word: string): boolean {
  return word.includes(" ") && !word.includes(",");
}

/**
 * 旧 key → 新 key。
 *
 * 不是旧格式的 key（已经是新格式、或完全看不懂）原样返回：本函数只负责
 * 「把旧的翻译成新的」，不该顺手吞掉自己不认识的东西 —— 那会让一个
 * 格式猜测失误变成静默的数据丢失。
 *
 * ## 板块必须按单词收敛，不能照抄旧 key 的等级
 *
 * 老数据里 `arm` 是 `A1|arm|n.` + `C1|arm|v.` 两行，合并后它只有一行、
 * 落在 A1。如果照抄各自旧 key 的等级，这两行会算成 `A1|arm` 与 `C1|arm`
 * 两个不同的词 —— 迁移等于把「一个词」拆成「两个词」，而 `C1|arm` 在词表里
 * 根本不存在。所以板块必须由单词本身唯一决定。
 *
 * 这个唯一值就是 `preferredBucket()` 的返回值（与 merge-words.py 的
 * 「取最低等级」一致）。`migrateKey` 拿不到词表，所以这里用同样的规则：
 * 多词条目 → PHRASE（词组栏），其余保持原等级 —— 但这只在「调用方保证
 * 一行的等级就是该词的最低等级」时成立。跨等级的多行由 `migrateKeys`
 * 先聚组再收敛。
 */
export function migrateKey(oldKey: string): string {
  /*
   * 短句主键原样返回。
   *
   * `SENT|<分片>|<英文>` **恰好也是 3 段**，与旧词表主键的判据撞车。不拦这一下，
   * 它会被当成「等级=SENT、单词=分片」的旧 key，换算成 `SENT|eslfast-1` ——
   * 同一片的所有句子塌成一条，进度静默丢失。
   *
   * 这个判断必须放在 migrateKey 里而不是各调用点：`migrateMasteryKeys` 会遍历
   * 整张 mastery 表（词表与短句共用），漏一处就是一批数据没了。
   */
  if (isSentenceKey(oldKey)) return oldKey;

  const parts = oldKey.split("|");
  // 旧格式至少 3 段：等级|单词|词性[|序号]。段数不对就当它已经是新格式
  if (parts.length < 3) return oldKey;

  const level = parts[0]!;
  const rawWord = parts[1] ?? "";
  const word = WORD_FIX[rawWord] ?? rawWord;
  if (!word) return oldKey;

  return `${isMultiword(word) ? PHRASE_BUCKET : level}|${word}`;
}

/** 旧 key 拆出来的 (板块, 单词)；不是旧格式则 null */
function splitOldKey(oldKey: string): { level: string; word: string } | null {
  // 短句 key 不是旧词表主键，没有 (等级, 单词) 可拆
  if (isSentenceKey(oldKey)) return null;
  const parts = oldKey.split("|");
  if (parts.length < 3) return null;
  const raw = parts[1] ?? "";
  const word = WORD_FIX[raw] ?? raw;
  if (!word) return null;
  return { level: parts[0]!, word };
}

/**
 * 批量换算并去重。
 *
 * 多个旧 key 会塌到同一个新 key（`A1|arm|n.` 与 `C1|arm|v.` → `A1|arm`），
 * 这是预期的：合并之后一个词只有一行、一个勾。
 *
 * 收敛必须在这里做而不是逐条 migrateKey：同一个词的各行散在不同等级，
 * 只有把它们聚到一起才能确定它最终落在哪个板块（取最低等级）。
 */
export function migrateKeys(oldKeys: Iterable<string>): string[] {
  const keys = [...oldKeys];
  // 短句 key 不参与「按单词收敛板块」—— buildBucketMap 已经把它们排除了
  const buckets = buildBucketMap(keys);
  const out = new Set<string>();
  for (const key of keys) {
    /*
     * 短句直接放行，不进下面的 `buckets` 查表。
     *
     * 这个守卫不能省：`buckets.get(word)` 命中时本函数会**绕过 migrateKey**
     * 直接拼 `` `${bucket}|${word}` ``。短句 key 拆出 `word = 分片名`
     * （`eslfast-1`），一旦该名字恰好出现在对照表里，整片句子就会被改写成
     * 一个错误的 key；不命中时才走 migrateKey（那里有同样的守卫）。
     * 两条路都要堵，不能只堵一条。
     */
    if (isSentenceKey(key)) {
      out.add(key);
      continue;
    }
    const word = key.split("|")[1] ?? "";
    const bucket = buckets.get(word);
    out.add(bucket === undefined ? migrateKey(key) : `${bucket}|${word}`);
  }
  return [...out];
}

/**
 * 旧 key 列表 → `单词 → 该词最终板块`。
 *
 * 只有在**拿不到真实词表**时才靠这一份推算。它有两个已知的盲区：
 *
 *   1. 用户只在一台设备上标过 C1 的 `arm v.`，另一台设备标过 A1 的 `arm n.`，
 *      各自都不足以推出「arm 落在 A1」；
 *   2. 云端只存了半边数据时同样推不出来。
 *
 * 所以正常路径用的是 `buildBucketMapFromWords()`（照着真实词表建），
 * 这里只作为词表还没加载出来时的兜底。
 */
export function buildBucketMap(oldKeys: Iterable<string>): Map<string, string> {
  const order = ["A1", "A2", "B1", "B2", "C1"];
  const rank = (level: string) => {
    const i = order.indexOf(level);
    return i < 0 ? order.length : i;
  };

  const best = new Map<string, string>();
  for (const key of oldKeys) {
    // splitOldKey 对短句 key 返回 null，这里自然跳过；显式写一行是为了让意图可读
    const parsed = splitOldKey(key);
    if (!parsed) continue;
    const { level, word } = parsed;
    const bucket = isMultiword(word) ? PHRASE_BUCKET : level;
    const prev = best.get(word);
    if (prev === undefined || rank(bucket) < rank(prev)) best.set(word, bucket);
  }
  return best;
}

/**
 * 权威口径：`单词 → 板块`，直接照着当前词表建。
 *
 * 词表里一个词只有一行，那一行的 level 就是唯一答案 —— 不存在「猜」。
 * 迁移与云端归一化都应该走这条：拿不准的板板块会让用户得到一个词表里
 * 不存在的 key（标了也看不见、取消也取消不掉）。
 */
export function buildBucketMapFromWords(
  words: readonly { word: string; level: string }[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const word of words) map.set(word.word, word.level);
  return map;
}

/** 按权威对照把一条旧 key 落到新 key；对照里没有这个词时返回 null */
export function remapWithBuckets(
  oldKey: string,
  buckets: ReadonlyMap<string, string>,
): string | null {
  const parsed = splitOldKey(oldKey);
  if (!parsed) return null;
  const bucket = buckets.get(parsed.word);
  if (bucket === undefined) return null;
  return `${bucket}|${parsed.word}`;
}
