// 把 data/sentences/*.js（`window.SX["<片>"] = [...]`）转成 src/data/sentences/*.json。
//
// 这是词汇那条链的第二段，与 build-data.mjs 完全对称：
//
//   import-sentences.mjs → data/sentences/*.js          （源，入库，需要仓库外语料）
//   build-sentences.mjs  → src/data/sentences/*.json    （产物，忽略，只读源）
//
// 分两步的理由与词汇一致：CI 上没有那份语料目录，它只能从入库的源文件构建。
//
// ## 产物形状
//
//   1. `<片>.json`        —— `[[英文, 中文, 单元], …]`，三元组。
//   2. `manifest.json`    —— 片清单：id / 组 / 中文名 / 用法说明 / 条数 / 第几片。
//
// 三列齐全、不做裁剪：短句的 `unit`（如 `银行 · Opening a Checking Account`）
// 是「这条属于什么场景」的唯一线索，筛「银行」就靠它。
//
// **曾经有第四列「等级」，已删除**（见 scripts/import-sentences.mjs 的 readDir）。
// 短句按主题学整句，一句该算 A1 还是 A2 对学习者没有指导意义；语料里那一列
// 是抓取时按词表估的，也不是权威标注。删掉它还省掉了界面上一整套
// 「等级在这个主题里存不存在」的判断（以及它引入的那些空列表）。
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
export const SRC_DIR = path.join(ROOT, "data", "sentences");
export const OUT_DIR = path.join(ROOT, "src", "data", "sentences");

/** 产物每行的列数：`[英文, 中文, 单元]` */
export const SENTENCE_WIDTH = 3;

/**
 * 产物是否可跳过。
 *
 * 与 build-data.mjs 同一条判据：比 mtime 新**且**形状对。只比时间的话，
 * 改了列结构之后老 JSON 依旧算「更新」而被永久跳过（本地删了、线上还是旧的）；
 * 只比列数的话，一份第三列是 null 的产物会一路通过，`unit` 筛选永远命中不到。
 */
function isFreshAt(srcMtimeMs, out) {
  try {
    const target = fs.statSync(out);
    if (target.size === 0 || target.mtimeMs < srcMtimeMs) return false;
    const first = JSON.parse(fs.readFileSync(out, "utf8"))[0];
    return (
      Array.isArray(first) &&
      first.length === SENTENCE_WIDTH &&
      first.every((cell) => typeof cell === "string")
    );
  } catch {
    return false;
  }
}

/**
 * 在隔离沙箱里执行源文件，取出 `window.SX[id]`。
 *
 * 与 build-data.mjs 用 `vm` 跑 `data/*.js` 是同一套做法：保证线上拿到的
 * 与源文件逐字节同源，不经过任何中间解析。
 */
function readSource(file, id) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  const rows = sandbox.window.SX && sandbox.window.SX[id];
  if (!Array.isArray(rows)) throw new Error(`${file} 里没有 window.SX[${JSON.stringify(id)}]`);
  return rows;
}

/** 源目录里所有片的 id（按文件名，`manifest.json` 除外） */
function listSourceIds() {
  if (!fs.existsSync(SRC_DIR)) return [];
  return fs
    .readdirSync(SRC_DIR)
    .filter((name) => name.endsWith(".js"))
    .map((name) => name.slice(0, -3))
    .sort();
}

/**
 * 读回产物（测试用：断言三栏边界）。
 *
 * 读不出来就抛，不返回空数组 —— 空数组会让「边界干净」的断言假通过。
 * 与 `build-data.mjs` 的 `readBuiltRows()`、`build-phrases.mjs` 的
 * `readBuiltPhrases()` 同一个取向。
 *
 * 返回 `{ manifest, chunks }`：`chunks` 是 `id → [[英文, 中文, 单元], …]`。
 */
export function readBuiltSentences() {
  const manifestFile = path.join(OUT_DIR, "manifest.json");
  if (!fs.existsSync(manifestFile)) throw new Error(`${manifestFile} 不存在`);
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error(`${manifestFile} 不是非空数组`);
  }
  const chunks = {};
  for (const chunk of manifest) {
    const file = path.join(OUT_DIR, `${chunk.id}.json`);
    const rows = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(rows)) throw new Error(`${file} 不是数组`);
    chunks[chunk.id] = rows;
  }
  return { manifest, chunks };
}

export function buildSentences({ force = false } = {}) {
  const ids = listSourceIds();
  if (ids.length === 0) {
    // 没有源不是错误：这条链是可选的，没导入过短句时应用应当照常工作
    return { built: [], skipped: [], total: 0, report: ["  没有 data/sentences/*.js，跳过"] };
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  /*
   * 先清掉产物目录里的旧分片。
   *
   * 分片 id 与片数都是**派生**的（这一版按主题打包，上一版按来源组切，
   * 名字从 `conv-1..5` 变成 `conv-1..8`）。不清的话，旧的 `reading-2.json`
   * 会和新的并排留着，`ls` 看起来像 39 片而 manifest 只有 34 片 ——
   * 而打包产物里多出来的那几个 chunk 永远不会被引用，只是白占体积。
   *
   * 只删 `.json`：目录里只放产物，源在 `data/sentences/`。
   */
  for (const name of fs.readdirSync(OUT_DIR)) {
    if (name.endsWith(".json")) fs.rmSync(path.join(OUT_DIR, name));
  }

  const built = [];
  const skipped = [];
  const report = [];
  let newestSrc = 0;
  const manifestSrc = path.join(SRC_DIR, "manifest.json");
  const manifest = fs.existsSync(manifestSrc)
    ? JSON.parse(fs.readFileSync(manifestSrc, "utf8"))
    : [];

  for (const id of ids) {
    const src = path.join(SRC_DIR, `${id}.js`);
    const srcMtime = fs.statSync(src).mtimeMs;
    newestSrc = Math.max(newestSrc, srcMtime);

    const out = path.join(OUT_DIR, `${id}.json`);
    if (!force && isFreshAt(srcMtime, out)) {
      skipped.push(id);
      continue;
    }

    const rows = readSource(src, id);

    /*
     * 三列都必须是字符串，空值当场失败。
     *
     * 英文或中文空着，界面上就是一行只有一半的双语对照 —— 看起来像排版坏了，
     * 实际是数据断了。源文件由 import-sentences.mjs 生成，它在写盘前已经
     * 滤过空值，走到这里还空说明源被手改坏了，必须停下而不是写进产物。
     */
    const bad = rows.filter(
      (row) =>
        !Array.isArray(row) ||
        row.length !== SENTENCE_WIDTH ||
        row.some((cell) => typeof cell !== "string" || !cell.trim()),
    );
    if (bad.length > 0) {
      throw new Error(
        `${id} 有 ${bad.length} 行形状不对（应为三个非空字符串）：` +
          `${JSON.stringify(bad[0]).slice(0, 120)}`,
      );
    }

    const json = JSON.stringify(rows);
    fs.writeFileSync(out, json);
    built.push(id);
    report.push(`  ${id}: ${rows.length} 条, ${(json.length / 1024).toFixed(0)} KB`);
  }

  // manifest 也照同样规则落一份到产物目录：界面读它才知道有哪些组
  if (manifest.length > 0) {
    const outManifest = path.join(OUT_DIR, "manifest.json");
    const json = JSON.stringify(manifest);
    const fresh =
      !force && fs.existsSync(outManifest) && fs.statSync(outManifest).mtimeMs >= newestSrc;
    if (!fresh) {
      fs.writeFileSync(outManifest, json);
      report.push(`  manifest: ${manifest.length} 片`);
    }
  }

  const total = manifest.reduce((sum, m) => sum + (m.count ?? 0), 0);
  return { built, skipped, total, report };
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const { built, skipped, total, report } = buildSentences({
    force: process.argv.includes("--force"),
  });
  console.log(
    built.length === 0 && skipped.length > 0
      ? `短句数据已是最新，跳过：${skipped.length} 片，共 ${total} 条`
      : `短句数据已转为 JSON：${built.length} 片，共 ${total} 条`,
  );
  console.log(report.join("\n"));
}
