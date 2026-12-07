// 把 `data/phrases/all.js`（`window.PX.all = [...]`）转成 `src/data/phrases.json`。
//
// 这是「词组」那条链的第二段，与 build-data / build-sentences 完全对称：
//
//   import-phrases.mjs → data/phrases/all.js        （源，入库）
//   build-phrases.mjs  → src/data/phrases.json      （产物，忽略）
//
// ## 为什么只有一份产物，不像词表那样按等级切五片
//
// 词表切五片是因为它的第一维度是 CEFR 等级、而「背单词」天然从 A1 开始，
// 只加载当前那一级能省掉 80% 的下载。词组不是：
//
//   - 5552 条、gzip 后 91KB，一次全下比四次往返快；
//   - 它的第一维度是 kind（搭配 / 短语动词 / 习语 / 固定词组 / 句型框架），
//     不是等级 —— 用户找的是「今天练点短语动词」，不是「今天练 B2 的词组」；
//   - kind 分布很不均匀（搭配 1888 条、句型框架 355 条），按 kind 切会出现
//     一片顶四片大的情形，反而更慢。
//
// 真要分片，判据是「单包超过 200KB」，不是「像词表那样整齐」。
//
// ## 产物形状
//
//   `[[英文, 中文, 词性, kind, 等级, 例句], …]`，6 列，顺序在导入时已经定好：
//   牛津在前、VUI 在后、手工补充最后，同一词头只保留一条。
//   这里**不重排**：顺序即「先学哪个」的建议排序（牛津按等级、VUI 按教材），
//   按字母重排会把它打散，而字母序本来就有筛选器。
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
export const SRC_FILE = path.join(ROOT, "data", "phrases", "all.js");
export const OUT_FILE = path.join(ROOT, "src", "data", "phrases.json");

/** 产物每行的列数：`[英文, 中文, 词性, kind, 等级, 例句]` */
export const PHRASE_WIDTH = 6;

/** kind 的合法取值。与 `src/lib/phrases.ts` 的 `PhraseKind` 同一组词 */
export const KINDS = ["chunk", "pattern", "collocation", "phrasal", "idiom"];

/**
 * 产物是否可跳过。
 *
 * 与另外两条链同一条判据：比 mtime 新**且**形状对。只比时间的话，
 * 改了列结构之后老 JSON 依旧算「更新」而被永久跳过（本地删了、线上还是旧的）；
 * 只比列数的话，一份 kind 列是 null 的产物会一路通过，筛选器永远分不出类。
 */
function isFreshAt(srcMtimeMs) {
  try {
    const target = fs.statSync(OUT_FILE);
    if (target.size === 0 || target.mtimeMs < srcMtimeMs) return false;
    const rows = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
    if (!Array.isArray(rows) || rows.length === 0) return false;
    const first = rows[0];
    return (
      Array.isArray(first) &&
      first.length === PHRASE_WIDTH &&
      first.every((cell) => typeof cell === "string") &&
      KINDS.includes(first[3])
    );
  } catch {
    return false;
  }
}

/**
 * 读回产物（测试用：断言三栏边界）。
 *
 * 读不出来就抛，不返回空数组 —— 空数组会让「边界干净」的断言假通过。
 * 与 `build-data.mjs` 的 `readBuiltRows()` 同一个取向。
 */
export function readBuiltPhrases() {
  if (!fs.existsSync(OUT_FILE)) throw new Error(`${OUT_FILE} 不存在`);
  const rows = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${OUT_FILE} 不是非空数组`);
  return rows;
}

/** 在隔离沙箱里执行源文件，取出 `window.PX.all` —— 与另外两条链同一套做法 */
function readSource() {
  if (!fs.existsSync(SRC_FILE)) return null;
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(SRC_FILE, "utf8"), sandbox, { filename: SRC_FILE });
  const rows = sandbox.window.PX && sandbox.window.PX.all;
  if (!Array.isArray(rows)) throw new Error(`${SRC_FILE} 里没有 window.PX.all`);
  return rows;
}

export function buildPhrases({ force = false } = {}) {
  const rows = readSource();
  if (rows === null) {
    // 没有源不是错误：这条链是可选的，没导入过词组时应用照常工作，
    // 词组页显示「这一栏还是空的」而不是白屏。
    return { built: false, count: 0, report: ["  没有 data/phrases/all.js，跳过"] };
  }

  const srcMtime = fs.statSync(SRC_FILE).mtimeMs;
  if (!force && isFreshAt(srcMtime)) {
    return {
      built: false,
      count: rows.length,
      report: [`  phrases: 跳过（已是最新），${rows.length} 条`],
    };
  }

  /*
   * 逐行校验，不合格就当场失败。
   *
   * 词组页把每一列都印在行里（英文 · 中文 · 词性 · 类别），空值会显示成
   * 「because of（）」—— 看起来像排版 bug，实际是数据断了。等级允许空串
   * （VUI 之外的手工条目可能没有等级），其余四列必须非空。
   */
  const bad = rows.filter(
    (row) =>
      !Array.isArray(row) ||
      row.length !== PHRASE_WIDTH ||
      typeof row[0] !== "string" ||
      !row[0].trim() ||
      typeof row[1] !== "string" ||
      !row[1].trim() ||
      typeof row[2] !== "string" ||
      typeof row[3] !== "string" ||
      !KINDS.includes(row[3]) ||
      typeof row[4] !== "string" ||
      typeof row[5] !== "string",
  );
  if (bad.length > 0) {
    throw new Error(
      `词组源有 ${bad.length} 行形状不对（应为六个字符串，kind 属于 ${KINDS.join(" / ")}）：` +
        `${JSON.stringify(bad[0]).slice(0, 160)}`,
    );
  }

  const json = JSON.stringify(rows);
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, json);

  const counts = new Map();
  for (const row of rows) counts.set(row[3], (counts.get(row[3]) ?? 0) + 1);
  const detail = [...counts.entries()].map(([kind, n]) => `${kind} ${n}`).join(" / ");

  return {
    built: true,
    count: rows.length,
    report: [`  phrases: ${rows.length} 条, ${(json.length / 1024).toFixed(0)} KB（${detail}）`],
  };
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const { built, count, report } = buildPhrases({ force: process.argv.includes("--force") });
  console.log(
    built ? `词组数据已转为 JSON：${count} 条` : `词组数据跳过：${count} 条（已是最新或无源）`,
  );
  console.log(report.join("\n"));
}
