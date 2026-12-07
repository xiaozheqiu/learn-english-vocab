// 把「词组」这一栏的三份来源合成 `data/phrases/*.js`。
//
// 这一条链与词汇 / 短句两条完全对称：
//
//   import-phrases.mjs  → data/phrases/*.js      （源，入库，需要仓库外语料）
//   build-phrases.mjs   → src/data/phrases-*.json （产物，忽略，只读源）
//
// ## 为什么词组要从短句里拆出来
//
// 词组与短句差在三件事上，混着放的代价已经被实测到了：
//
//   1. **数据结构**：`a lot of sth` 不是一句英文，它是「带空位的框架」。
//      当成句子渲染就是一行英文 7 个字符、一行中文 4 个字，看着像排版坏了。
//   2. **主键**：现在的短句主键是 `SENT|oxford|a lot of sth`，与 39701 条
//      真实句子共用一张掌握表。词组有 5553 条，占掉短句进度分母的 14%，
//      而学「a few」和学「Where do you live?」根本不是同一种练习。
//   3. **学习单元**：词组是「整块记」，短句是「整句背」。混在同一个列表里，
//      用户没法只刷词组，也不能只刷句子。
//
// 拆开之后三个数据源的边界就清楚了：
//
//   单词   4955 → 4944（去掉 11 条带空格的多词条目）
//   短句   39701 → 33396（去掉 oxford 750 + vui 5555 行里的词组）
//   词组   0 → 5552（牛津 750 + 搭配/短语动词/习语 4876 + 手工 16）
//
// ## 三个词组来源，四个 kind
//
//   Oxford Phrase List       750 条，带 CEFR 等级，两种形态混在一起
//   English Vocabulary in Use 4876 条（去重后），三种书各自只用一种 kind
//   手工补充                    16 条，语料里没有的那一批
//
// kind 不是猜的：
//   - `vui` 的三本书目录名就是分类（collocations / phrasal_verbs / idioms）；
//   - 牛津那张表没有分类，按「有没有 sb / sth / … 空位」二分：
//     带空位的 `agree with sb` / `It takes …` 是 **pattern**（要填东西才能用），
//     其余 `because of` / `at home` 是 **chunk**（直接就能用）。
//
// 这条二分规则必须与 `src/lib/phrases.ts` 的 `kindOf()` 同一条 ——
// 界面上那个 kind 筛选按钮与这里的分类是同一个判断，不是两份。
//
// ## 去重
//
// 词头归一化之后去重（小写、去尾标点、`…` 与 `...` 归成 ` sth`）。
// 5553 条归一后剩 4876 条唯一：`pick up` 在短语动词书里出现 5 次
// （拾起/学会/抱起/回升/回升）—— 那是这本书的编排，同一个词组在不同语境下
// 各教一次。**这类重复只保留第一条**，并把不同释义用 `；` 合并进同一条：
// 词组这一栏是「词典」，一个词组一行，不是「教材单元」。
//
// 与短句的去重口径不同（那边是「同一单元内重复才去掉」，因为对话的顺序是内容），
// 这里没有顺序语义，一个词组就该只有一行。
//
// ## 为什么去重后不是 5553
//
// 6305 行里 103 组是牛津与 VUI 重叠（`give up` / `get married` …），
// 486 组是 VUI 内部同形（`pick up` ×5）。重叠时**牛津那条赢** ——
// 它带 CEFR 等级，而等级是这个页面唯一的排序与筛选依据；VUI 的等级是
// 整本书一个值（B1/B2/C1），信息量低得多。
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
export const CORPUS_ROOT = path.resolve(ROOT, "..", "English_Spoken_Corpus");
export const OUT_DIR = path.join(ROOT, "data", "phrases");

/**
 * 三份来源。
 *
 * `dir` 是语料目录；`kind` 为 null 表示这本书要在条目内部分类（牛津那本），
 * 给了字符串就表示整本一个 kind（VUI 三本各是各的）。
 *
 * 输出文件名固定，不按来源切：词组一共 5552 条、gzip 后 91KB，
 * 一次全下比「按 kind 切四片再拼」简单得多，而后者会让「全部词组」
 * 这个默认视图先付四次往返。真要分片，等到超过 200KB 再说。
 */
export const GROUPS = [
  { id: "oxford", dir: "02_Oxford_Phrase_List", kind: null, label: "牛津短语" },
  {
    id: "collocation",
    dir: "07_English_Vocabulary_in_Use",
    file: "01_collocations_all.json",
    kind: "collocation",
    label: "搭配",
  },
  {
    id: "phrasal",
    dir: "07_English_Vocabulary_in_Use",
    file: "02_phrasal_verbs_all.json",
    kind: "phrasal",
    label: "短语动词",
  },
  {
    id: "idiom",
    dir: "07_English_Vocabulary_in_Use",
    file: "03_idioms_all.json",
    kind: "idiom",
    label: "习语",
  },
];

/** 手工补充：`data/phrases/extra.js`（`window.PXE = [{…}]`）。它不是派生的，所以直接入库 */
export const EXTRA_SRC = path.join(OUT_DIR, "extra.js");

/** 词组行：`[英文, 中文, 词性, kind, 等级, 例句]`，6 列 */
export const PHRASE_WIDTH = 6;

/**
 * 不进词组栏的词头（归一化后的比较值）。
 *
 * 四本书都是「按单元编排的教材」，单元里为了让读者看懂概念，会顺手把
 * **单词本身**、**讲解术语**、以及**现成的寒暄整句**也列成条目。
 * 这些在教材语境里是合理的，搬进「词组词典」就是跨栏污染。
 *
 * 分三组，理由各不相同：
 *
 * - `META_HEADS`：关于「什么是习语」的元语言名词。它们讲的是这个类别本身
 *   （`a proverb` 是「谚语」这个词，不是谚语），学会了也说不出一句话。
 * - 单条单词：由 `keepEntry` 按「词头不含空格」自动判定，不在这里列。
 * - `SENTENCE_HEADS`：能独立成句的寒暄语。它们是**句子**，属于短句栏；
 *   留在这里会造成同一句话在两栏各让人标记一次掌握（`How are you?`
 *   在短句库里有 12 条、`that's it` 10 条、`You're welcome` 9 条）。
 *
 * `a word of caution` **不在 META_HEADS 里**：它来自搭配书 Unit 36
 * 「建议与警告」，是 `a word of …` 这个搭配框架的实例，不是元语言讲解。
 */
export const META_HEADS = new Set([
  "an idiom",
  "a fixed expression",
  "a saying",
  "a proverb",
  "a cliché",
  "a catchphrase",
  "an in-joke",
  "a nuance",
]);

/**
 * 能独立成句的寒暄语 —— 归短句栏，不留在词组栏。
 *
 * ## 判据是「它是一句能直接说出口的话」，不是「它有问号」
 *
 * 只看标点会误伤：`How about…?` / `Would you like…?` / `Have you ever…?`
 * 都以问号结尾，但它们是**带空位的框架**（pattern），要用得填东西 ——
 * 那正是词组栏该收的东西。所以这里逐条列出，只收那些「说了就完整」的：
 *
 * | 词条 | 为什么是句子 |
 * |---|---|
 * | `How are you?` | 完整的主谓问句，不需要补任何成分 |
 * | `I'm sorry` | 完整陈述 |
 * | `You're welcome` | 完整陈述 |
 * | `I don't care` | 完整陈述 |
 * | `that's it` | 完整陈述（指示代词作主语） |
 * | `Oh no!` | 感叹语，独立成句 |
 * | `Come on!` | 祈使句 |
 * | `what's more` | 插入语，独立使用 |
 *
 * 移除前已核过短句库：`How are you?` / `I'm sorry` / `You're welcome` /
 * `that's it` 在短句库里都已有大量对应（12 / 5 / 10 / 10 条），移走不丢内容。
 * 另外 4 条（`Oh no!` / `Come on!` / `I don't care` / `what's more`）短句库
 * 一条都没有 —— 直接删就是丢内容，所以它们由
 * `data/phrases/extra.js` 的 `window.PXM` 迁进短句栏（`import-sentences.mjs`
 * 读那份并追加）。
 */
export const SENTENCE_HEADS = new Set([
  "how are you",
  "i'm sorry",
  "you're welcome",
  "i don't care",
  "that's it",
  "oh no",
  "come on",
  "what's more",
]);

/*
 * 从词组栏迁到短句栏的条目**不在这里定义** —— 唯一真值在
 * `data/phrases/extra.js` 的 `window.PXM`，由 `import-sentences.mjs` 读取
 * 并追加进短句栏。这里只在 `keepEntry` 里用 `SENTENCE_HEADS` 把它们挡掉。
 *
 * 为什么不在此处再存一份：迁移是**两个导入脚本的协同**（这边删、那边加），
 * 两份清单一旦不同步，就会出现「词组栏删了、短句栏没加」的静默丢数据。
 * 让它们读同一份，是这条链上唯一的防错方式。
 */

/**
 * 变体合并：同一个核心、同一个释义的写法只留一条。
 *
 * 四本书各自教各自的写法，合并后就成了这样两行：
 *
 *     car park   停车场
 *     a car park 停车场
 *
 * 这不是两个词组，是同一个词组的两种出现环境。保留**不带冠词 / 不带 be 的
 * 短形式**（`car park` 而不是 `a car park`），因为词典的词目惯例如此：
 * 冠词与系动词是句子成分，不是词组的组成部分。
 *
 * **释义不同的不合并**：`black and white`（黑白）与 `be black and white`
 * （非黑即白）是两个义项，删掉一条就是丢信息。判定用的是去掉 `(BrE)` 之类
 * 标注之后的释义文本，见 `glossCore()`。
 */
const VARIANT_PREFIX = /^(be|a|an|the)\s+/i;

/** 释义的比较键：去掉地区/语域标注与空白，只比内容 */
export function glossCore(zh) {
  return String(zh)
    .replace(/\((?:BrE|AmE|infml|fml|sl|dated|fig)\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 词头的比较键：在 `normalizeHead` 之上再剥掉 be / 冠词前缀 */
function variantCore(head) {
  return head.replace(VARIANT_PREFIX, "").trim();
}

/**
 * 词头归一化（去重键，不是显示值）。
 *
 * 四件事：
 *   - 小写：`Good morning` 与 `good morning` 是同一条；
 *   - 去尾标点：`Oh no!` / `Oh no` 同一条；
 *   - `…` 与 `...` 统一成 ` sth`：牛津用 `arrive at…`，别的书用 `sth`；
 *   - 折叠空格。
 *
 * 只做这四件。**不做词形还原**：`get up` 与 `get up to` 是两个词组，
 * 归并它们会把「同一组词的不同说法」压成一条，那是丢信息而不是去重。
 */
export function normalizeHead(en) {
  return String(en)
    .toLowerCase()
    .trim()
    .replace(/[.?!,;:]+$/g, "")
    .replace(/…|\.\.\./g, " sth ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 词组的 kind（与 `src/lib/phrases.ts` 的 `kindOf()` 同一条规则）。
 *
 * ## 两种「不完整」
 *
 * 词组栏里有一批条目**不能单独用**，必须接上后续成分才成立。它们的不完整
 * 有两种形态，早先只认了第一种：
 *
 * 1. **字面空位**：`agree with sb` / `It takes …`。牛津表用 sb / sth / …
 *    显式标出位置。
 * 2. **开放结尾**：`have to` / `so that` / `provided that` / `take care of`。
 *    没有空位标记，但结尾那个词要求后面还有东西 —— `have to` 后面必须跟
 *    动词原形，`provided that` 后面必须跟从句，`take care of` 后面必须跟宾语。
 *    单独念 `have to` 不构成任何表达。
 *
 * 只认第一种的话，`have to` 被判成 chunk，界面不给「填空」提示 —— 而它
 * 恰恰是最需要提示的（用户不知道后面接什么）。实测 23 条错分全属第二种。
 *
 * ## 为什么判据是白名单而不是「结尾词正则」
 *
 * 试过 `/\b(to|that|of|for|with|...)$/` 这种写法，**误伤严重**：`because of`、
 * `in front of`、`instead of`、`a lot of` 全部以 of 结尾，但它们后面接个名词
 * 就能用（`because of the rain`），是完整的 chunk；`next to`、`such as` 同理。
 * 宽判据会把 32 条翻成 pattern，其中 19 条是误伤。
 *
 * 根本原因是「介词结尾」既可能表示「缺宾语」，也可能表示「这就是完整形式」——
 * 靠词形分不出来，只能逐类列出。所以这里是白名单，每个正则都对应一种
 * 明确的框架类型，见 `FRAME_PATTERNS` 的分组注释。
 *
 * 代价是**新增条目如果属于框架、却没进白名单，会被判成 chunk**。
 * 这个方向的错是可接受的：chunk 只是少一句提示，不会误导用法；
 * 反过来（把 `because of` 判成需填空）会让用户以为得填东西才能用。
 */
export function kindOf(en) {
  const text = String(en).trim();
  if (/\b(sb|sth)\b|…|\.\.\./.test(text)) return "pattern";
  if (FRAME_PATTERNS.some((re) => re.test(text))) return "pattern";
  if (NOMINAL_CLAUSE_PATTERNS.test(text)) return "pattern";
  return "chunk";
}

/**
 * 「必须带后续成分」的框架白名单，按类型分组。
 *
 * 每组只收**已确认属于那一类**的条目，不做形状推断：
 *
 * | 组 | 判据 | 例 |
 * |---|---|---|
 * | 情态/助动词 | 后接动词原形 | `have to` / `used to` / `had better` |
 * | 从句引导 | 后接完整从句 | `so that` / `provided that` / `even if` |
 * | 带宾动词短语 | 结尾介词必须带宾语 | `take care of` / `responsible for` |
 * | 名词性框架 | 后接名词 | `at the end of` / `a lot of` |
 *
 * 判定边界的两条反例（都**不**收进来）：
 * - `because of` / `in front of` / `instead of` —— 接名词即完整，是 chunk
 * - `next to` / `such as` / `as to` —— 同上
 */
const FRAME_PATTERNS = [
  /* 情态与助动词结构：后面必须跟动词原形 */
  /^have (got )?to$/,
  /^used to$/,
  /^ought to$/,
  /^would rather$/,
  /^had better$/,

  /* 目的、条件、让步、时间 —— 后面必须跟从句 */
  /^in order to$/,
  /^in order that$/,
  /^so that$/,
  /^so as to$/,
  /^as if$/,
  /^as though$/,
  /^as long as$/,
  /^as soon as$/,
  /^even if$/,
  /^even though$/,
  /^provided that$/,
  /^given that$/,

  /* 结尾介词必须带宾语的动词短语 */
  /^take care of$/,
  /^take part in$/,
  /^pay attention to$/,
  /^make friends with$/,
  /^responsible for$/,
  /^reach out to$/,
  /^look forward to$/,
  /^get used to$/,
  /^be used to$/,

  /*
   * 名词性框架：后接名词。
   *
   * `at the end of` / `in addition to` / `owing to` 收在这里，是因为它们
   * **必须**接名词才成立（`at the end of` 单独不成立）。
   *
   * 量化词（`a lot of` / `lots of` / `plenty of` / `a number of`）
   * **刻意不收**：它们与 `some` / `many` 同级，是限定词而非框架 ——
   * 用户看到 `a lot of` 不会问「后面该填什么」，因为答案是「随便一个名词」，
   * 而界面上那句「填空」提示对它只是噪声。它们归 chunk。
   *
   * `a kind of` 同理：接名词即完整，且源里的 `a kind of…` 归一化后
   * 会变成 `a kind of sth`，走空位判据，不需要在这里兜底。
   */
  /^at the end of$/,
  /^in addition to$/,
  /^owing to$/,
];

/**
 * 「It is + 形容词 + that 从句」与「There is + 名词 + that 从句」的句型。
 *
 * ## 为什么单独一条规则
 *
 * 这一组在搭配书里被编进 Unit 78「强调与模糊」，于是带的 kind 是
 * `collocation`。但它们**不是词与词的搭配**，是完整的句型：
 *
 *     It is worth noting that + 从句
 *     There is no doubt that   + 从句
 *
 * 与 `make a decision`（动词 + 宾语）的区别是结构性的：后者换个名词就变意思，
 * 前者换个形容词仍然是同一个句型，而且都**必须接从句**才完整。
 *
 * ## 判据
 *
 * 以 `it` / `there` 开头 + 系动词 + 后面还跟着 `that` / `to`。
 * 这条不会误伤 `there is`（没有后续）、`it depends`（没有系动词）、
 * `it went over my head`（不是系动词）—— 那三条分别是 chunk 与 idiom，
 * 都该留在原类。
 */
const NOMINAL_CLAUSE_PATTERNS =
  /^(it|there)\s+((is|are|was|were)|(should|would|could|can|must|may|might)\s+be)\s.+\b(that|to)$/i;

/**
 * 从教材 markdown 里读例句。
 *
 * 为什么必须读 markdown 而不是 `*_all.json`：JSON 只有 `en / zh / unit / level`
 * 四个字段，**例句一个字都没有**。例句只活在 markdown 里，形如：
 *
 *     1. **wake up** (sep)  —  醒来
 *        - I usually wake up around seven without an alarm.
 *
 * 只认「紧跟在词条行后面」的列表项。搭配书每单元末尾有一段「搭配例句 / In use」，
 * 那里是**一个单元共用两句话、每句话里塞四五个加粗搭配**，逐条对应是假的 ——
 * 20 条搭配共用一句，把它贴到其中一条下面就是误导。所以那条规则是相邻性，
 * 不是「找最近的列表项」：一旦中间隔了别的内容（小节标题、加粗行），就断开。
 *
 * 返回 `Map<归一化词头, 例句[]>`，同一词条多次出现时按顺序累积
 * （`pick up` 在短语动词书里出现 5 次、五个义项各带一句，正好对得上）。
 */
function readExamples(group) {
  const dir = path.join(CORPUS_ROOT, group.dir);
  const prefix = (group.file ?? "all.json").replace(/_all\.json$/, "");
  if (!fs.existsSync(dir)) return new Map();
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(`${prefix}_part`) && name.endsWith(".md"))
    .sort();
  if (files.length === 0) return new Map();

  const HEAD = /^\d+\.\s+\*\*(.+?)\*\*\s*(?:\([^)]*\))?\s*(?:—|–|-)\s*(.*)$/;
  const BULLET = /^\s+[-*]\s+(.+)$/;

  const out = new Map();
  for (const name of files) {
    const lines = fs.readFileSync(path.join(dir, name), "utf8").split("\n");
    let head = null;
    let open = false; // 上一个非空行是不是词条行（决定下一个列表项算不算它的例句）
    for (const line of lines) {
      const h = HEAD.exec(line);
      if (h) {
        head = normalizeHead(h[1]);
        open = true;
        continue;
      }
      if (!line.trim()) continue; // 空行不打断，词条行与例句之间常有一个空行
      const b = open ? BULLET.exec(line) : null;
      if (b && head) {
        const list = out.get(head) ?? [];
        const text = b[1].replace(/\s+/g, " ").trim();
        if (text && !list.includes(text)) list.push(text);
        out.set(head, list);
        open = false;
        continue;
      }
      open = false;
    }
  }
  return out;
}

/** 从语料读一份 JSON 条目（`[{ en, zh, unit, level }]`） */
function readEntries(file) {
  if (!fs.existsSync(file)) return null;
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const row of raw) {
    if (!row || typeof row.en !== "string" || typeof row.zh !== "string") continue;
    if (!row.en.trim() || !row.zh.trim()) continue;
    out.push({
      en: row.en.trim(),
      zh: row.zh.trim(),
      level: typeof row.level === "string" ? row.level.trim() : "",
    });
  }
  return out;
}

/** 读手工补充表 */
function readExtra() {
  if (!fs.existsSync(EXTRA_SRC)) return [];
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(EXTRA_SRC, "utf8"), sandbox, { filename: EXTRA_SRC });
  const rows = sandbox.window.PXE;
  if (!Array.isArray(rows)) throw new Error(`${EXTRA_SRC} 里没有 window.PXE`);
  const out = [];
  for (const row of rows) {
    if (!row || typeof row.en !== "string" || typeof row.zh !== "string") {
      throw new Error(`短语补充表有一行缺 en / zh：${JSON.stringify(row).slice(0, 120)}`);
    }
    const kind = row.kind === "pattern" || row.kind === "chunk" ? row.kind : kindOf(row.en);
    out.push({
      en: row.en.trim(),
      zh: row.zh.trim(),
      pos: typeof row.pos === "string" ? row.pos.trim() : "",
      kind,
      level: typeof row.level === "string" ? row.level.trim() : "",
      example: typeof row.example === "string" ? row.example.replace(/\s+/g, " ").trim() : "",
    });
  }
  return out;
}

/**
 * 合并同一词头的多条释义。
 *
 * `pick up` 在短语动词书里出现 5 次、五种不同释义。变成词典一行时不该丢掉
 * 其中任何一条 —— 那正是「一个词组有多种用法」的信息。用 `；` 拼起来，
 * 去重后按出现顺序排（早出现的更基础）。
 */
function mergeGloss(base, extra) {
  const parts = base
    .split("；")
    .map((item) => item.trim())
    .filter(Boolean);
  for (const piece of extra.split("；").map((item) => item.trim())) {
    if (piece && !parts.includes(piece)) parts.push(piece);
  }
  return parts.join("；");
}

/**
 * 类别在去重时的取向：**取更具体的那个**。
 *
 * 同一个词组常常两个来源都有：`wake up` 在牛津短语表里（它只分 chunk/pattern），
 * 也在短语动词书里（那本书的名字就是类别）。去重时牛津赢 —— 因为它的等级是
 * 逐条 CEFR、比 VUI 整本一个等级准得多。但**类别不该跟着等级一起让位**：
 * `wake up` 是短语动词，不是「固定词组」，这是客观分类，与谁先被读到无关。
 *
 * 所以分两步走：等级跟先到的那条（牛津），类别整体升到见过的最具体值。
 * 具体度按这条链排：`chunk` / `pattern` 是二分派生的兜底档，
 * `collocation` / `phrasal` / `idiom` 是来源自带的真分类。
 *
 * 反向的降级一律不做：一条已经判成 `idiom` 的条目不会因为牛津也收了它就
 * 退回 `chunk`。
 */
const KIND_SPECIFICITY = { chunk: 0, pattern: 0, collocation: 1, phrasal: 1, idiom: 1 };

function upgradeKind(prevKind, nextKind) {
  return (KIND_SPECIFICITY[nextKind] ?? 0) > (KIND_SPECIFICITY[prevKind] ?? 0) ? nextKind : prevKind;
}

/** 一条候选 → 产物行 `[en, zh, pos, kind, level, example]` */
function toRow(entry) {
  return [
    entry.en,
    entry.zh,
    entry.pos ?? "",
    entry.kind ?? kindOf(entry.en),
    entry.level ?? "",
    entry.example ?? "",
  ];
}

/**
 * 这一条该不该进词组栏。
 *
 * 三道判断，都很窄，只挡已经确认是跨栏污染的那三类：
 *
 * 1. 词头不含空格 —— 单个单词不是词组。不管它是 `oversleep` 还是 `whereas`。
 *    例外是带连字符的（`well-known`），那仍然是一个词，同样挡掉。
 * 2. 归一化词头在 `META_HEADS` 里 —— 元语言讲解词。
 * 3. 归一化词头在 `SENTENCE_HEADS` 里 —— 能独立成句的寒暄语，归短句栏。
 *    `SENTENCE_HEADS` 里存的是**去标点、去空格**的比较值，所以两边的
 *    归一化必须一致：`How are you?` → `how are you`。
 *
 * 不做别的过滤：`be + 形容词`（`be gobsmacked`）、`someone / something` 占位
 * 都是**真词组**，只是看起来不像。
 */
function keepEntry(head) {
  if (!/\s/.test(head)) return false;
  if (META_HEADS.has(head)) return false;
  if (SENTENCE_HEADS.has(sentenceKeyOf(head))) return false;
  return true;
}

/**
 * 句子比较键：小写、去尾标点、折叠空格，**保留撇号**。
 *
 * 撇号必须留：`I'm sorry` 与 `im sorry` 如果归一成同一个键，`him sorry`
 * 这类误输入也会撞上；更要紧的是 `that's it` 去掉撇号变 `thats it`，
 * 与 `thats`（不存在的词）无法区分。撇号在这里是**词的一部分**，
 * 只去掉句末标点与引号。
 *
 * `SENTENCE_HEADS` 存的就是这个函数的输出，两处必须同步改 ——
 * 早先一次实现里把撇号一起删了，导致 5 条里有 4 条对不上。
 */
function sentenceKeyOf(text) {
  return String(text)
    .toLowerCase()
    .replace(/[.?!,;:"“”"]+$/g, "") // 只去尾部的标点与引号
    .replace(/\s+/g, " ")
    .trim();
}

export function importPhrases() {
  if (!fs.existsSync(CORPUS_ROOT)) {
    throw new Error(
      `缺少短句语料目录：${CORPUS_ROOT}\n` +
        `词组的三份语料在里面（02_Oxford_Phrase_List / 07_English_Vocabulary_in_Use），` +
        `这一步只在语料更新时跑；CI 只跑 npm run data。`,
    );
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const report = [];
  const missing = [];

  /*
   * 按 GROUPS 的顺序收集：牛津在前，所以重叠时牛津赢（见文件头「为什么去重后不是 5553」）。
   * Map 的插入序就是最终的展示顺序，不用再排一次。
   */
  const byHead = new Map();
  const stats = new Map();
  let dropped = 0;
  let withExample = 0;

  for (const group of GROUPS) {
    const file = path.join(CORPUS_ROOT, group.dir, group.file ?? "all.json");
    const entries = readEntries(file);
    if (entries === null) {
      missing.push(`${group.dir}/${group.file ?? "all.json"}`);
      continue;
    }
    const examples = readExamples(group);
    let kept = 0;
    let skipped = 0;
    for (const entry of entries) {
      const head = normalizeHead(entry.en);
      if (!head) continue;
      if (!keepEntry(head)) {
        skipped += 1;
        dropped += 1;
        continue;
      }
      /*
       * 类别优先级：**句型判据 > 来源书的分类**。
       *
       * `group.kind` 是「这本书教那一类」，四本书各自的分类学。但书里会混进
       * 别的结构：搭配书 Unit 78 把 `It is worth noting that` 当成「搭配」
       * 收了，而它是句型框架，不是词与词的搭配。
       *
       * 所以先用 `kindOf` 认句型（带空位 / 框架白名单 / it-there 从句句型）；
       * 认不出来的，才退回来源书的分类。反过来的话，`group.kind` 会先占位，
       * 句型永远判不出来 —— 这正是这 7 条错标 collocation 的原因。
       */
      const structural = kindOf(entry.en);
      const kind = structural === "pattern" ? "pattern" : (group.kind ?? structural);
      const example = examples.get(head)?.[0] ?? "";
      if (example) withExample += 1;
      const prev = byHead.get(head);
      if (prev) {
        // 已有同形条目：合并释义，等级保持较早来源的值（牛津的更权威），
        // 类别升到更具体的那个（见 upgradeKind）
        prev[1] = mergeGloss(prev[1], entry.zh);
        prev[3] = upgradeKind(prev[3], kind);
        if (!prev[5] && example) prev[5] = example;
        continue;
      }
      byHead.set(head, toRow({ ...entry, kind, example }));
      kept += 1;
    }
    stats.set(group.id, { total: entries.length, kept });
    report.push(
      `  ${group.id}: 读入 ${entries.length} 条，新增 ${kept} 条` +
        (skipped ? `，滤掉 ${skipped} 条非词组` : ""),
    );
  }

  /* 手工补充放在最后：它补的正是语料缺口，不该被语料覆盖 */
  const extra = readExtra();
  let extraNew = 0;
  for (const entry of extra) {
    const head = normalizeHead(entry.en);
    if (!head) continue;
    const prev = byHead.get(head);
    if (prev) {
      prev[1] = mergeGloss(prev[1], entry.zh);
      if (!prev[5] && entry.example) prev[5] = entry.example;
      continue;
    }
    byHead.set(head, toRow(entry));
    extraNew += 1;
  }
  stats.set("extra", { total: extra.length, kept: extraNew });
  report.push(`  extra: 手工 ${extra.length} 条，新增 ${extraNew} 条`);

  /*
   * 变体合并（见 `VARIANT_PREFIX`）。
   *
   * 两轮：先按「变体核心 + 释义核心」分组，组内留下最短的那条；
   * 留下的那条如果缺例句、而被并掉的有例句，把例句接过来 ——
   * 例句属于这个意思，不属于这个拼法。
   *
   * 保留最短而不是最开始的那条：`car park` 比 `a car park` 短，
   * `on time` 比 `be on time` 短。词组栏是词典，词目该是词组的最小完整形式。
   */
  const merged = new Map(); // "核心|释义核心" → { head, row }
  const variantDropped = [];
  const reordered = new Map(); // 保持原顺序
  for (const [head, row] of byHead) {
    const key = `${variantCore(head)}|${glossCore(row[1])}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, { head, row });
      reordered.set(head, row);
      continue;
    }
    const keepNew = head.length < prev.head.length;
    const keep = keepNew ? { head, row } : prev;
    const drop = keepNew ? prev : { head, row };
    variantDropped.push(`${drop.head}（保留 ${keep.head}）`);
    if (!keep.row[5] && drop.row[5]) keep.row[5] = drop.row[5];
    merged.set(key, keep);
    if (keepNew) {
      reordered.delete(prev.head);
      reordered.set(head, row);
    }
  }
  if (variantDropped.length) {
    report.push(`  变体合并：${variantDropped.length} 条只留短形式`);
  }

  const rows = [...reordered.values()];

  /*
   * 空等级不留空串的坑：产物里没等级的条目按 C1 排（见前端 sortPhrases）。
   * 这里只校验等级是五个合法值之一或空串，别的值说明语料变了。
   */
  const LEGAL_LEVELS = new Set(["A1", "A2", "B1", "B2", "C1", ""]);
  const badLevel = rows.find((row) => !LEGAL_LEVELS.has(row[4]));
  if (badLevel) {
    throw new Error(`词组 ${badLevel[0]} 的等级不在 A1–C1 里：${JSON.stringify(badLevel)}`);
  }

  const payload = rows.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5]]);

  fs.writeFileSync(
    path.join(OUT_DIR, "all.js"),
    `// 自动生成，请勿直接编辑 —— 见 scripts/import-phrases.mjs\n` +
      `// 行格式：[英文, 中文, 词性, kind, 等级, 例句]\n` +
      `window.PX = window.PX || {};\n` +
      `window.PX.all = ${JSON.stringify(payload)};\n`,
  );

  const exampleCount = payload.filter((row) => row[5]).length;
  report.push(
    `  all: ${payload.length} 条, ${(JSON.stringify(payload).length / 1024).toFixed(0)} KB` +
      `（带例句 ${exampleCount} 条 / ${((exampleCount / payload.length) * 100).toFixed(0)}%）`,
  );
  if (dropped) report.push(`  滤掉非词组：${dropped} 条（单条单词 + 元语言条目）`);

  return { rows: payload, stats, report, missing };
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const { rows, report, missing } = importPhrases();
  console.log(`词组源已导入：${rows.length} 条`);
  console.log(report.join("\n"));
  if (missing.length) {
    console.warn(`\n⚠️  这些语料文件不存在，整组跳过：\n   ${missing.join("\n   ")}`);
  }
}
