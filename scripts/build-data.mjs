// 把 ../data/*.js（window.OX.A1 = [[...]]）转成 src/data/*.json。
// 数据源不变，只是换个格式给 Vite 用：JSON 能走正常的动态 import + 分包。
//
// 每个板块出两份产物：
//   1. `L.json`      —— `[单词, 词形数, 中文释义, 词性]`，词表渲染与筛选的唯一来源。
//   2. `fam-L.json`  —— 词族：`{ 单词: { i: [屈折形…], d: [派生形…] } }`。
//
// ## 释义为什么回来了
//
// 这一栏删过一轮，现在按需求加回来：行内直接显示「单词（释义）」。
//
// 删掉时的理由是**释义不可靠**（旧数据是金山/词霸系，stock=树干、stake=桩）。
// 那个理由仍然成立，只是对象换了：现在释义来自牛津义项快照 + 逐条翻译，
// 系统性错译已经清掉（见 docs/vocab-data-audit.md），但仍有已知缺陷：
//
//   - 每词只留前 1~2 义（牛津 `get` 有 48 义），主力义之外的用法看不到；
//   - 420 条的第二义与第一义近义重复（「书；书籍」「手；手掌」）；
//   - 190 组的两个不同词共用同一句释义（answer / reply / respond / response）；
//   - 29 条带对初学者无用的冷僻义（airport 的「机场通俗小说」、eight 的「八人赛艇队」）。
//
// 所以释义是**辅助**，不是权威：点单词仍然跳三方词典查完整义项。展示它的代价是
// 全量 gzip 从 20.6KB 涨到 72.2KB（×3.5），且 PWA 会预缓存 —— 这是明知的取舍，
// 换来「不点开也知道这词什么意思」。
//
// 词性进第四列（2026-12）：桌面表格要在单词与释义之间印它。它仍然不参与筛选、
// 不进主键 —— 认不认识一个词与它属于哪个词类无关；加进产物只是为了能显示。
//
// ## 增量执行
//
// 产物比源文件新就直接跳过，所以 `npm run dev` / `npm run build` 只在
// data/*.js 或词族源真的改过时才重新转一次。`npm run data -- --force` 强制重转。
import fs from "node:fs";

import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, ".."); // 项目根目录
export const SRC_DIR = path.join(ROOT, "data"); // 词汇数据源
export const OUT_DIR = path.join(ROOT, "src", "data"); // 输出目录
export const LEVELS = ["A1", "A2", "B1", "B2", "C1"];

/**
 * 词族源：`{ 单词: { i: [...], d: [...] } }`，由官方词表 + 词典屈折表预生成。
 *
 * 它不按板块拆，因为一条词族属于哪个板块由词表决定 —— 这里只存「词形关系」，
 * 分栏在 buildData 里按当前词表的板块归属现分。这样一份源能喂五个板块的产物，
 * 而不用在源里重复存五份。
 */
export const FAMILIES_SRC = path.join(ROOT, "data", "oxford", "word-families.json");

/**
 * 产物要写的等级：**只有**五个 CEFR 等级。
 *
 * ## 这里曾经有第六个板块
 *
 * 旧版会按「含空格且不含逗号」把多词条目挑出来单写一个 `PHRASE.json`。
 * 2026-12 起 `data/A1..C1.js` 里一条多词条目都没有了（那 11 条迁到了
 * `data/phrases/`），分流函数永远返回 false —— 一个永远为假的分支留在
 * 构建路径上，比没有它更危险：下一个人会以为词表里可能还有多词条目。
 *
 * 所以分流删掉、`PHRASE` 这个板块也一起删掉。词表现在是纯粹的五个等级，
 * 「一个板块 = 一个 CEFR 等级」不再有例外。
 */
export const BUCKETS = LEVELS;

/**
 * 词表产物每行的列数：[单词, 词形数, 中文释义, 词性]。
 *
 * 词性是 2026-12 加回来的：桌面表格的列序改成「单词 · 词性 · 释义 · 词形」，
 * 释义前面需要那块词性标（`n.` / `adj., v.`）才读得出「这是哪一种『行动』」。
 * 它仍然**不参与筛选、不进主键** —— 加成第四列只是为了让行里能印出来。
 *
 * 为什么放在第四列而不是第二列：第二列是词形数，位置一动，所有读 `row[1]` 的
 * 地方（前端 `buildKeys`、`scripts/stats-vocab.mjs`、旧产物形状校验）都会
 * 静默错位成「词性当个数」。加在尾部，老读者的列号全部不变。
 *
 * 第二列只存词形**个数**，不存词形本身：
 *
 *   - 个数是「这一行有没有词形」的判断依据，必须随词表一起到手；
 *   - 词形留在 fam-*.json。个数是 1~2 字节，全量也就 5KB。
 *
 * 第三列是释义原文（`；` 分隔的多义），行内直接渲染成「单词（释义）」。
 * 它必须和单词同一行：释义单独成包要靠下标对齐，一旦错位就是把 A 的答案
 * 挂到 B 上，而且每个词都有释义、格式也正常，没人会一眼看出来。同一行内
 * 对齐是结构性的，错不了。
 */
export const ROW_WIDTH = 4;

/**
 * 源数据行 → 产物行。第二列（词形数）由调用方补。
 *
 * 词性原样带出，**不做归一化**：源里是词典写法（`n.` / `adj., v.(B2)`），
 * 行里要印的就是这个 —— 归一化（把 `n., v.` 拆成两个大类）只在统计脚本里做，
 * 那是为了算数字，不是为了显示。
 */
function toRow(r) {
  return [String(r[0] ?? ""), 0, String(r[2] ?? "").trim(), String(r[1] ?? "").trim()];
}

/**
 * 产物存在、不旧于给定时刻，且形状是当前版本，才算可以跳过。
 *
 * 形状必须一起查：只比 mtime 的话，改了产物结构之后老 JSON 依旧「更新」，
 * 会被永久跳过 —— 表现为本地删了字段、线上还是旧的。
 *
 * 三列都要验类型，不能只验列数：一份三列但第三列是 undefined 的产物，
 * 列数检查会通过、渲染时那一行的释义永远空着。这正是这里逐列查 typeof 的理由。
 */
function isFreshAt(srcMtimeMs, out) {
  try {
    const target = fs.statSync(out);
    if (target.size === 0 || target.mtimeMs < srcMtimeMs) return false;
    const first = JSON.parse(fs.readFileSync(out, "utf8"))[0];
    return (
      Array.isArray(first) &&
      first.length === ROW_WIDTH &&
      typeof first[0] === "string" &&
      typeof first[1] === "number" &&
      typeof first[2] === "string" &&
      typeof first[3] === "string"
    );
  } catch {
    return false;
  }
}

/**
 * 读回某个等级的产物（测试用：断言产物形状）。
 * 读不出来就抛，不返回空数组 —— 空数组会让「形状对」的断言假通过。
 */
export function readBuiltRows(level) {
  const out = path.join(OUT_DIR, `${level}.json`);
  const rows = JSON.parse(fs.readFileSync(out, "utf8"));
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${out} 不是非空数组`);
  return rows;
}

/**
 * 读回某个板块的词族产物（测试用：断言词形没有反向、没有畸形拼写）。
 * 读不出来就抛，不返回空对象 —— 空对象会让「没有畸形词形」的断言假通过。
 */
export function readBuiltFamilies(bucket) {
  const out = path.join(OUT_DIR, `fam-${bucket}.json`);
  return JSON.parse(fs.readFileSync(out, "utf8"));
}

/**
 * 往某个等级的产物里写一份伪造内容，并把 mtime 推到源文件之后（测试夹具）。
 *
 * 用来复现「产物看起来更新，但形状是旧的」这个场景：如果 isFresh 只比 mtime，
 * 这种产物会被永久跳过，改窄字段等于没生效。mtime 必须在脚本里改，
 * 测试侧拿不到 node:fs 的类型声明，也不该为一条断言往前端依赖里塞 @types/node。
 */
export function writeBuiltRowsForTest(level, rows) {
  const out = path.join(OUT_DIR, `${level}.json`);
  fs.writeFileSync(out, JSON.stringify(rows));
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(out, future, future);
}

/**
 * @param {{ force?: boolean }} [options]
 * @returns {{ built: string[], skipped: string[], total: number, report: string[] }}
 */
export function buildData({ force = false } = {}) {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let total = 0;
  const built = [];
  const skipped = [];
  const report = [];

  /*
   * 一次读完五个等级的源文件，再按「是不是短语」分到各桶。
   *
   * 短语不能靠「源文件里本来就在哪」来落桶：`have to` 现在写在 data/A1.js 里，
   * 但它不该算 A1 的词。所以先把 5 个源文件全读进来、按词分流，最后统一写产物。
   * 代价是不再能「只重建改过的那一个等级」—— 分流本来就是跨文件的，
   * 增量跳过只在全部源文件都没变时才成立。
   */
  const buckets = new Map(BUCKETS.map((bucket) => [bucket, []]));
  const srcStats = [];

  for (const L of LEVELS) {
    const src = path.join(SRC_DIR, `${L}.js`);
    if (!fs.existsSync(src)) throw new Error(`缺少数据文件：${src}`);

    const code = fs.readFileSync(src, "utf8");
    // 在隔离沙箱里执行原文件，取出 window.OX[L]，保证与线上完全同一份数据
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: src });

    const rows = sandbox.window.OX && sandbox.window.OX[L];
    if (!Array.isArray(rows)) throw new Error(`${src} 里没有 window.OX.${L}`);

    srcStats.push({ level: L, src, mtimeMs: fs.statSync(src).mtimeMs, count: rows.length });
    for (const row of rows) buckets.get(L).push(toRow(row));
  }

  /*
   * 产物的新鲜度看的是「全部源文件里最新的那个 mtime」，不是各自对应的源文件。
   *
   * 分流删掉之后按说是可以「只重建改过的那一级」，但不是：
   * 词族源（`data/oxford/word-families.json`）不属于任何一个等级，
   * 它一变，五份产物里的词形数全都要跟着变。所以仍然统一取最新 mtime。
   */
  let familySource = {};
  try {
    familySource = JSON.parse(fs.readFileSync(FAMILIES_SRC, "utf8"));
    srcStats.push({ src: FAMILIES_SRC, mtimeMs: fs.statSync(FAMILIES_SRC).mtimeMs, count: 0 });
  } catch {
    // 词族是增强信息：源缺失时词形数一律 0，行里不显示词形，其余功能不受影响
    familySource = {};
  }
  const newestSrc = Math.max(...srcStats.map((s) => s.mtimeMs));

  /*
   * 第二列（词形数）在这里补，不能等到写盘时：词表行是先分完桶才写，
   * 而这个词落哪一栏、它有几个词形，两件事分别来自词表与词族源。
   */
  for (const rows of buckets.values()) {
    for (const row of rows) {
      const family = familySource[row[0]];
      row[1] = family ? (family.i?.length ?? 0) + (family.d?.length ?? 0) : 0;
    }
  }

  /*
   * 释义空着就直接失败，不留「暂无释义」占位。
   *
   * 释义现在印在每一行上，空字符串会渲染成「单词（）」—— 看起来像排版 bug，
   * 实际是数据断了。data/*.js 是唯一来源，走到这里还空说明源里就是空的，
   * 而源里空着意味着上一轮替换漏了词，必须当场停下，不能悄悄写进产物。
   */
  for (const [bucket, rows] of buckets) {
    const bare = rows.filter((row) => !row[2]).map((row) => row[0]);
    if (bare.length > 0) {
      throw new Error(
        `${bucket} 有 ${bare.length} 条没有中文释义：${bare.slice(0, 5).join(" / ")}` +
          `（释义在 data/*.js 的第 3 列，源数据缺失不能靠产物兜底）`,
      );
    }
  }

  for (const bucket of BUCKETS) {
    const out = path.join(OUT_DIR, `${bucket}.json`);
    const rows = buckets.get(bucket);

    if (!force && isFreshAt(newestSrc, out)) {
      const size = fs.statSync(out).size;
      total += size;
      skipped.push(bucket);
      report.push(`  ${bucket}: 跳过（已是最新）, ${(size / 1024).toFixed(1)} KB`);
    } else {
      const json = JSON.stringify(rows);
      fs.writeFileSync(out, json);
      total += Buffer.byteLength(json);
      built.push(bucket);
      report.push(`  ${bucket}: ${rows.length} 条, ${(json.length / 1024).toFixed(1)} KB`);
    }

    /*
     * 词族分包（见 FAMILIES_SRC）。按板块切：必须在词表分完桶之后才切，
     * 因为一个词落哪一栏由词表决定，而词族源里没有板块这个信息。
     *
     * 只写「有词形可列」的词：4955 个词条里有约 1100 个既无屈折也无派生
     * （a, an / about / afraid 这类虚词与不可数词），把它们写成空对象只是让
     * 每个板块多几百条 {"word":{}}。
     */
    const outFamily = path.join(OUT_DIR, `fam-${bucket}.json`);
    const slice = {};
    for (const row of rows) {
      const entry = familySource[row[0]];
      if (entry) slice[row[0]] = entry;
    }
    const familyFresh =
      !force && fs.existsSync(outFamily) && fs.statSync(outFamily).mtimeMs >= newestSrc;
    if (!familyFresh) {
      const jsonFamily = JSON.stringify(slice);
      fs.writeFileSync(outFamily, jsonFamily);
      total += Buffer.byteLength(jsonFamily);
      report.push(
        `  ${bucket} 词族: ${Object.keys(slice).length}/${rows.length} 个词头, ` +
          `${(jsonFamily.length / 1024).toFixed(1)} KB`,
      );
    }
  }

  return { built, skipped, total, report };
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const { built, skipped, total, report } = buildData({
    force: process.argv.includes("--force"),
  });
  const nothingToDo = built.length === 0 && skipped.length === BUCKETS.length;
  console.log(nothingToDo ? "数据已是最新，跳过转换：" : "数据已转为 JSON：");
  report.forEach((line) => console.log(line));
  console.log(`  合计 ${(total / 1024).toFixed(1)} KB`);
}
