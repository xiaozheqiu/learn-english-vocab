// 把 English_Spoken_Corpus 的短句语料导入成 data/sentences/*.js。
//
// 这一步只在**语料更新时**跑一次（它需要仓库外的 ../English_Spoken_Corpus）。
// 产物入库，之后 `npm run data`（build-sentences.mjs）只读 data/sentences/*.js，
// 不依赖语料目录 —— CI 上没有那份语料，也不能有。
//
// 与词汇那条链的分工完全一致：
//   import-official.py  → data/A1..C1.js      （源，入库）
//   build-data.mjs      → src/data/A1..C1.json（产物，忽略）
//
// 输入：../English_Spoken_Corpus/<目录>/all.tsv（英文 \t 中文 \t 单元 \t 等级）
// 输出：data/sentences/<片>.js（`window.SX["<片>"] = [[句, 中, 等, 单元], …]`）
//       data/sentences/manifest.json
//
// ## 为什么按「来源」分片，不按等级
//
// 单词表按 CEFR 分五片，因为背单词的天然顺序就是难度梯度。短句不是：
// 它的第一维度是**场景**——「点餐怎么说」「银行开户怎么说」。一条 A2 的银行句
// 和一条 A1 的银行句属于同一个用途；按等级切开之后，想练「银行」就得把五个
// 分片全拉下来再筛。
//
// 所以第一刀切在来源，一个来源一片；等级降级成片内字段，作筛选条件用。
//
// ## 组内再按条数切
//
// 单组超过 MAX_ROWS 就再切（`conv-1` … `conv-4`）。不切的话场景会话一片 1.6MB，
// PWA 预缓存会被单个包拖住，而用户可能只想看「银行」那几十条。
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
export const CORPUS_ROOT = path.resolve(ROOT, "..", "English_Spoken_Corpus");
export const OUT_DIR = path.join(ROOT, "data", "sentences");

/**
 * 单片目标条数。
 *
 * ## 为什么分片单位是「主题」而不是「来源组」
 *
 * 界面上能筛到的最深一层是**单元**（`I Live in Pasadena`），
 * 中间那层是**主题**（`日常生活 一`）。用户实际的操作是「我要练银行」
 * 或「我要练这一段对话」——没人会说「我要练场景会话这一整组 16889 条」。
 *
 * 所以加载粒度按主题走：选一个主题 = 拉一片。这样
 *   - 首屏只拉当前主题那一片（几百条），不拉整组；
 *   - 「全部来源」这个入口可以直接去掉 —— 它原本是唯一需要拉全量的地方。
 *
 * 单片目标 1500 条（约 140KB）而不是按主题一刀切：主题本身很不均匀
 * （搭配只有 3 个主题、最大的 2404 条；会话有 27 个主题、有的 60 条），
 * 直接按主题切会切出 2404 条的巨片和 60 条的碎渣。这里把相邻主题
 * 打包到接近 TARGET_ROWS，**一个主题仍只落在唯一一片**。
 */
const TARGET_ROWS = 1500;

/** 单片硬上限：单个主题自己超过这个数就不再和邻居合并 */
const MAX_ROWS = 2600;

/**
 * 组定义：语料目录 → 组。顺序即界面展示顺序，按「先学哪类」排。
 *
 * 目录自己就带分类，不需要再从 `unit` 字符串里猜前缀 —— 那是抓取脚本的
 * 内部约定，换个语料版本就可能变。
 *
 * 这里**只放界面上真的用得着的字段**（id / 中文名 / 目录）。曾经每组还有一段
 * `note`（「按语言功能分 28 个单元：请求、拒绝、道歉、投诉」），显示在来源
 * 筛选下面 —— 但它其实是在替标签解释标签：名字已经说了「功能会话」，
 * 那一行只是把同样的信息重复一遍，还占掉了侧栏宝贵的一行高度。
 *
 * ## 两个目录不在这里：它们是词组，不是句子
 *
 * `02_Oxford_Phrase_List`（750 条）与 `07_English_Vocabulary_in_Use`
 * （5555 行）在 2026-12 之前被当成短句灌进来。它们没有一条是「一句话」：
 *
 *   - 牛津那张表是 `a lot of sth` / `It takes …` —— 带空位的词组框架，
 *     当成句子渲染就是一行 7 个字符的英文配一行 4 个字的中文；
 *   - VUI 三本书是 `make a decision` / `wake up` / `at the end of the day`，
 *     清一色词组，最长 8 个词、多数只有 2–3 个。
 *
 * 它们现在由 `scripts/import-phrases.mjs` 单独导入到词组栏（见
 * `src/lib/phrases.ts`）。短句这一栏因此只剩下真正的句子：33396 条。
 *
 * 留着空目录不报错是刻意的：语料目录还在（那是 data/sentences 的来源之一），
 * 只是不再从它读短句。
 */
export const GROUPS = [
  {
    id: "eslfast",
    label: "日常对话",
    dir: "01_ESL_Fast",
  },
  {
    id: "conv",
    label: "场景会话",
    dir: "01_ESL_Fast_Conversations",
  },
  {
    id: "reading",
    label: "分级阅读",
    dir: "01_ESL_Fast_Reading",
  },
  {
    id: "talk",
    label: "句型基础",
    dir: "03_TalkEnglish_Speaking_Basics",
  },
  {
    id: "e900",
    label: "英语900句",
    dir: "04_English_900",
  },
  {
    id: "collins",
    label: "功能会话",
    dir: "05_Collins_Easy_Learning",
  },
  {
    id: "pmp",
    label: "会话策略",
    dir: "06_Practice_Makes_Perfect",
  },
];

/**
 * 进了词组栏、不再当短句的语料目录。
 *
 * 单独列出来只为一件事：`importSentences()` 结尾那条「有 all.tsv 却没被任何组
 * 认领」的告警。没有这份名单，这两个目录每次导入都会被自信地报成「忘了登记」，
 * 而它们恰恰是**故意**不登记的 —— 一条永远为真的告警等于没有告警。
 */
export const PHRASE_DIRS = ["02_Oxford_Phrase_List", "07_English_Vocabulary_in_Use"];

/**
 * 从词组栏迁进来的短句 —— 唯一真值在 `data/phrases/extra.js` 的 `window.PXM`。
 *
 * ## 为什么短句栏也要读词组那边的文件
 *
 * 这 4 条（`Oh no!` / `Come on!` / `I don't care` / `what's more`）是
 * 词组栏里「其实是整句」的条目：`import-phrases.mjs` 用 `SENTENCE_HEADS`
 * 把它们挡在词组栏外，但它们在任何一份短句语料里都不存在 —— 直接从词组栏
 * 删掉就是丢内容。
 *
 * 迁移清单跟着**删除的源头**走（在 `data/phrases/`），两个导入脚本读同一份：
 * 各存一份的话，一旦不同步就会出现「词组栏删了、短句栏没加」的静默丢数据。
 *
 * ## 单独成一个分片，不混进任何语料组
 *
 * 它们不出自任何一本教材，混进 `eslfast` 或 `conv` 会让来源筛选说谎。
 * 分成独立的 `migrated` 组，界面上是一个叫「口语短句」的来源、下辖
 * 一个同名主题 —— 用户能明确看到「这几条是后补进来的」。
 */
export const MIGRATED_SRC = path.join(ROOT, "data", "phrases", "extra.js");

/** 读迁移清单；文件不存在或没有 PXM 时返回空数组（不算错误） */
function readMigrations() {
  if (!fs.existsSync(MIGRATED_SRC)) return { unit: "", rows: [] };
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(MIGRATED_SRC, "utf8"), sandbox, { filename: MIGRATED_SRC });
  const pxm = sandbox.window.PXM;
  if (!pxm || !Array.isArray(pxm.rows)) return { unit: "", rows: [] };
  const rows = [];
  for (const row of pxm.rows) {
    if (!Array.isArray(row) || row.length !== 3) continue;
    const [en, zh, unit] = row;
    if (typeof en !== "string" || typeof zh !== "string") continue;
    if (!en.trim() || !zh.trim()) continue;
    rows.push({ en: en.trim(), zh: zh.trim(), unit: String(unit ?? pxm.unit).trim() });
  }
  return { unit: String(pxm.unit ?? "").trim(), rows };
}

/**
 * 排序：只按「等级 → 单元首次出现顺序」，**单元内部保持原始顺序**。
 *
 * ## 为什么不能按英文内容排
 *
 * 第一版这里写的是 `a.unit.localeCompare(b.unit) || a.en.localeCompare(b.en)` ——
 * 看着很像「排整齐」，实际把对话拆碎了：一段对话的 12 句被按字母重排，
 * `You're crazy.` 跳到中间，`I'm calling the waiter.` 落到后面 ——
 * 整段对话读不通了，而它本来是**按台词先后**写的。
 *
 * 短句的原始顺序是内容的一部分（对话就是一句接一句），不是随便的存储顺序。
 * 所以这里只做「把同一单元拢到一起」这件事：单元按它在语料里第一次出现的
 * 位置排（两级稳定：单元首次位置 → 行号），单元内部一律不动。
 *
 * **曾经还有一级「先按 CEFR 等级排」**。等级这个维度已经从短句里删掉了
 * （见 readDir 的注释），所以那一级也一起去掉 —— 留着它只会让「顺序」与
 * 界面上能看到的任何东西都无关。
 *
 * `map` 在 JS 引擎里保证插入序，Array#sort 在 ES2019 之后保证稳定，
 * 所以不带 `en` 比较器也不会把同单元的行打乱。
 */
function sortForDisplay(rows) {
  const firstSeen = new Map();
  rows.forEach((row, index) => {
    if (!firstSeen.has(row.unit)) firstSeen.set(row.unit, index);
  });
  const order = new Map(rows.map((row, index) => [row, index]));
  return rows.slice().sort((a, b) => {
    const byUnit = (firstSeen.get(a.unit) ?? 0) - (firstSeen.get(b.unit) ?? 0);
    if (byUnit !== 0) return byUnit;
    // 同一单元内：按原始行号，绝不按内容
    return (order.get(a) ?? 0) - (order.get(b) ?? 0);
  });
}

/**
 * 把排好序的行按**主题**打包成片。
 *
 * ## 两条硬约束
 *
 * 1. **同一主题只落一片**。用户选「银行」时只该加载一次；如果银行被劈到
 *    `conv-2` 和 `conv-3`，那次选择就得拉两片，而界面完全看不出这件事。
 * 2. **单元内部顺序不动**（`sortForDisplay` 已经保证，这里不再重排）。
 *
 * ## 为什么不是「一个主题一片」
 *
 * 主题极度不均匀：搭配只有 3 个主题、最大的一个 2404 条；会话有 27 个、
 * 小的只有 60 条。一主题一片会切出 2404 条的巨片和几十条碎渣，
 * 前者让首屏重新变慢，后者让「切主题」像在翻页。
 *
 * 所以按**主题顺序**累计到接近 TARGET_ROWS 就封片，单个主题超过
 * MAX_ROWS 则自己独占一片（不再和邻居合并，但也不再劈开）。
 *
 * 返回的每一片自带 `topics`（这片包含哪些主题），写进 manifest 供前端查。
 */
function packByTopic(rows) {
  // 先按主题聚合，保持主题首次出现的顺序
  const byTopic = new Map();
  for (const row of rows) {
    const list = byTopic.get(row.topic);
    if (list) list.push(row);
    else byTopic.set(row.topic, [row]);
  }

  const slices = [];
  let current = [];
  let currentTopics = [];
  let currentCount = 0;

  const flush = () => {
    if (current.length === 0) return;
    slices.push({ rows: current, topics: currentTopics });
    current = [];
    currentTopics = [];
    currentCount = 0;
  };

  for (const [topic, list] of byTopic) {
    // 这一主题自己就超过上限：先封掉手上这片，再让它独占
    if (list.length > MAX_ROWS) {
      flush();
      slices.push({ rows: list, topics: [topic] });
      continue;
    }
    // 装不下就封片，保证它不跨片
    if (currentCount + list.length > TARGET_ROWS) flush();
    current.push(...list);
    currentTopics.push(topic);
    currentCount += list.length;
  }
  flush();
  return slices;
}

/**
 * 读一个目录的 all.tsv。
 *
 * 行固定四列、无表头。列数不对的行跳过 —— 宁可少一条，
 * 也不要把错位的内容当释义塞进去。
 */
function readDir(dir) {
  const file = path.join(CORPUS_ROOT, dir, "all.tsv");
  if (!fs.existsSync(file)) return null;
  const rows = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    /*
     * 语料的 all.tsv 是 4 列 `英文\t中文\t单元\t等级`，这里只取前三列。
     *
     * **等级在这一步被丢弃**，不写进产物：短句是「按场景学整句」，
     * 一句 `Where do you live?` 该算 A1 还是 A2 对学习者没有指导意义 ——
     * 真正决定先学哪一段的是主题（租房、看病、点餐），不是 CEFR 标签。
     * 语料里那一列是抓取时按词表估的，本就不是权威标注。
     *
     * 列数仍然要求 4：那是语料契约，出现别的列数说明 TSV 坏了，
     * 静默接受会让 `unit` 错位到 `level` 上。宁可跳过这一行。
     */
    const parts = line.split("\t");
    if (parts.length !== 4) continue;
    const [en, zh, unit] = parts;
    if (!en.trim() || !zh.trim()) continue;
    const cleanUnit = unit.trim();
    // 主题 = `日常生活 一 · I Live in Pasadena` 里 ` · ` 之前那段。
    // 在这里拆一次，而不是让界面反复 split：分片要按主题打包，前端要按主题筛。
    const sep = cleanUnit.indexOf(" · ");
    rows.push({
      en: en.trim(),
      zh: zh.trim(),
      unit: cleanUnit,
      topic: sep < 0 ? cleanUnit : cleanUnit.slice(0, sep).trim(),
    });
  }
  return rows;
}

/**
 * 组内去重（按 **单元 + 英文** 两键）。
 *
 * ## 为什么键里必须带 unit
 *
 * 曾经只按英文去重，结果把对话拆残了：`What's the matter?`、`Why not?`、
 * `You're crazy.` 这类短句在几十段对话里都会出现，一旦全局去重，
 * 后出现的那些对话就**凭空少一句**——`A Bad Steak` 里 `What's the matter?`
 * 和 `Why not?` 都消失了，剩下的台词接不上。
 *
 * 在对话材料里，「同一句话」属于**某一段对话**，不是全局共享的字符串。
 * 所以去重的粒度是「同一单元内重复」：同一段对话里真的写了两遍同一句才去掉。
 *
 * 跨组也不去重：「How are you?」在《英语900句》和 Collins 里各有一条，
 * 那是两份教材各自的编排，学功能会话时看到它是对的。
 *
 * 去重保留**第一次**出现的位置：对话的顺序信息因此不会丢。
 */
function dedupe(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = `${row.unit}\u0000${row.en.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function chunk(rows, size) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/**
 * 写成 `window.SX["<id>"] = [...]`。
 *
 * 用下标而不是属性名：id 里有连字符（`conv-1`），`window.SX.conv-1` 是语法错误。
 */
function writeJs(file, id, payload) {
  fs.writeFileSync(
    file,
    `// 自动生成，请勿直接编辑 —— 见 scripts/import-sentences.mjs\n` +
      `window.SX = window.SX || {};\n` +
      `window.SX[${JSON.stringify(id)}] = ${JSON.stringify(payload)};\n`,
  );
}

export function importSentences() {
  if (!fs.existsSync(CORPUS_ROOT)) {
    throw new Error(
      `缺少短句语料目录：${CORPUS_ROOT}\n` +
        `这一步需要仓库外的 English_Spoken_Corpus；CI 不跑它，只跑 npm run data。`,
    );
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  /*
   * 先清掉旧分片源。
   *
   * 分片 id 与片数是派生的：这一版按主题打包，上一版按来源组切，
   * 名字从 `conv`（单名）变成 `conv-1..8`。不清的话两代文件并排留着，
   * `manifest` 只列新一代，旧的那些会被 build-sentences 当成源照转，
   * 产物里就多出永远不会被引用的 chunk —— 打包体积白涨，而名字长得
   * 都很合理，没人会一眼看出有一半是死的。
   */
  for (const name of fs.readdirSync(OUT_DIR)) {
    if (name.endsWith(".js") || name === "manifest.json") fs.rmSync(path.join(OUT_DIR, name));
  }

  const manifest = [];
  const report = [];
  const missingDirs = [];

  for (const group of GROUPS) {
    const rows = readDir(group.dir);
    if (rows === null) {
      missingDirs.push(group.dir);
      continue;
    }
    const unique = dedupe(rows);
    if (unique.length === 0) continue;

    // 等级 → 单元 → 原文：同主题的句子连在一起，同等级的先出现
    const ordered = sortForDisplay(unique);

    const slices = packByTopic(ordered);
    slices.forEach((slice, index) => {
      const id = slices.length > 1 ? `${group.id}-${index + 1}` : group.id;
      const payload = slice.rows.map((r) => [r.en, r.zh, r.unit]);
      writeJs(path.join(OUT_DIR, `${id}.js`), id, payload);
      manifest.push({
        id,
        group: group.id,
        label: group.label,
        part: index + 1,
        parts: slices.length,
        count: slice.rows.length,
        topics: slice.topics,
      });
      report.push(
        `  ${id}: ${slice.rows.length} 条 / ${slice.topics.length} 个主题, ` +
          `${(JSON.stringify(payload).length / 1024).toFixed(0)} KB`,
      );
    });
  }

  /*
   * 从词组栏迁进来的短句：单独一片，不混进任何语料组。
   *
   * 它们不出自任何一本教材，混进 `eslfast` 或 `conv` 会让「来源」筛选说谎。
   * 分成独立的 `migrated` 组 —— 界面上是一个叫「口语短句」的来源、
   * 下辖一个同名主题，用户能明确看到「这几条是后补的」。
   *
   * 条数很少（当前 4 条），所以不走 `packByTopic` 那套分片逻辑：
   * 直接写一片，`topics` 就是它自己的单元名。
   */
  const migration = readMigrations();
  if (migration.rows.length > 0) {
    const id = "migrated";
    const payload = migration.rows.map((r) => [r.en, r.zh, r.unit]);
    writeJs(path.join(OUT_DIR, `${id}.js`), id, payload);
    manifest.push({
      id,
      group: "migrated",
      label: "口语短句",
      part: 1,
      parts: 1,
      count: payload.length,
      topics: [migration.unit],
    });
    report.push(
      `  ${id}: ${payload.length} 条 / 1 个主题（从词组栏迁入）, ` +
        `${(JSON.stringify(payload).length / 1024).toFixed(1)} KB`,
    );
  }

  /*
   * 有 all.tsv 却没被任何组认领的目录：新抓了板块却忘了登记会在这里露出来。
   *
   * `PHRASE_DIRS` 要排除掉 —— 那两个目录是有 all.tsv 的，而且**故意**不进
   * GROUPS（它们归词组栏）。不排除的话这条告警每跑一次都会响，
   * 而「永远为真的告警」等于没有告警：真忘了登记时也没人再看它。
   */
  const known = new Set(GROUPS.map((g) => g.dir));
  const phrases = new Set(PHRASE_DIRS);
  const unclaimed = fs
    .readdirSync(CORPUS_ROOT)
    .filter((name) => /^\d/.test(name) && !known.has(name) && !phrases.has(name))
    .filter((name) => fs.existsSync(path.join(CORPUS_ROOT, name, "all.tsv")));

  fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  return { manifest, report, missingDirs, unclaimed };
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const { manifest, report, missingDirs, unclaimed } = importSentences();
  const total = manifest.reduce((sum, m) => sum + m.count, 0);
  console.log(`短句源已导入：${manifest.length} 片，共 ${total} 条`);
  console.log(report.join("\n"));
  if (missingDirs.length) {
    console.warn(`\n⚠️  这些目录没有 all.tsv，整组跳过：\n   ${missingDirs.join(" / ")}`);
  }
  if (unclaimed.length) {
    console.warn(
      `\n⚠️  这些语料目录有 all.tsv 但没登记进 GROUPS，其句子不会进应用：\n   ` +
        unclaimed.join(" / "),
    );
  }
}
