/**
 * 浏览器回归的公共层。
 *
 * 两条硬规则（写在这里，也写进 README）：
 *
 * 1. **不为让流程跑通而绕过被测行为。**
 *    如果某一步本该发生却没发生，就让它失败。绝不「帮它把前置条件补齐」——
 *    那等于把要测的规则绕过去了，测试还会一路绿灯。
 *
 * 2. **断言查结构，不查文案。**
 *    查 `li[data-key]` 的数量、`aria-pressed` 的值、URL 的 hash、
 *    `data-*` 属性——而不是查「已掌握」「全库掌握度」这类会随文案调整而变的字符串。
 *    文案改动不该让测试变红，行为改动才应该。
 */

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

/**
 * 无头 chromium 的可执行文件路径。
 *
 * 以前这里写死了 `...chromium_headless_shell-1232/...`，`npx playwright install`
 * 一升级到别的 build 号就整条 e2e 挂掉，报「executable doesn't exist」——
 * 那和被测行为毫无关系，却挡住了所有断言。现在按 build 号倒序找第一个存在的，
 * 找不到再退回 playwright 自己的解析（它会给出更清楚的安装提示）。
 */
export function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = path.join(process.env.HOME ?? "", "Library", "Caches", "ms-playwright");
  try {
    const builds = readdirSync(cache)
      .filter((name) => name.startsWith("chromium_headless_shell-"))
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const build of builds) {
      const candidate = path.join(
        cache,
        build,
        "chrome-headless-shell-mac-arm64",
        "chrome-headless-shell",
      );
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    // 缓存目录不存在：交给下面的 undefined，playwright 自己会说要装什么
  }
  return undefined;
}

const CHROMIUM = findChromium();

export const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173/";

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  wide: { width: 1280, height: 900 },
};

/** 结果收集器：只记录断言结论，不记录文案快照 */
export function createReport() {
  const results = [];
  const errors = [];

  return {
    errors,
    /** @param {string} name 结构化的名字，例如 list.masteryToggles */
    check(name, ok, detail = "") {
      results.push({ name, ok: Boolean(ok), ...(detail ? { detail: String(detail) } : {}) });
      return ok;
    },
    /** 记录一条「当前拿到的东西」，失败时便于排查，但本身不算断言 */
    note(name, value) {
      results.push({ name, note: typeof value === "string" ? value : JSON.stringify(value) });
    },
    fail(name, detail) {
      return this.check(name, false, detail);
    },
    summary() {
      const failed = results.filter((r) => r.ok === false);
      return {
        total: results.filter((r) => r.ok !== undefined).length,
        failed: failed.length,
        failures: failed,
        results,
        errors,
        ok: failed.length === 0 && errors.length === 0,
      };
    },
  };
}

export async function launch() {
  return chromium.launch({ executablePath: CHROMIUM });
}

/**
 * 在一个**已有 context** 里再开一页。
 *
 * 多标签页用例必须共用同一个 context：IndexedDB 的版本升级阻塞是
 * 按 storage key 算的，而每个 `browser.newContext()` 都是独立存储，
 * 跨 context 的连接根本不会互相阻塞 —— 用它写「另一个标签页占着库」
 * 的用例，会得到一个永远绿灯的假测试。
 */
export async function newPageIn(context) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.__errors = errors;
  page.__context = context;
  return page;
}

export async function newPage(browser, viewport = VIEWPORTS.mobile) {
  const context = await browser.newContext({
    viewport,
    locale: "zh-CN",
    hasTouch: viewport.width < 500,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.__errors = errors;
  page.__context = context;
  return page;
}

export async function closePage(page) {
  await page.__context.close();
}

/* ── 结构性等待（不靠固定 sleep 赌时机）────────────────────────── */

/** 等到某个条件成立，超时抛错并带上最后一次实际值 */
export async function until(page, fn, { timeout = 8000, label = "condition" } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    last = await fn();
    if (last) return last;
    await page.waitForTimeout(80);
  }
  throw new Error(`等待超时（${label}），最后取值：${JSON.stringify(last)}`);
}

/** 已渲染的词表行数 */
export function rowCount(page) {
  return page.locator("li[data-key]").count();
}

/** 等到抽屉彻底关闭（Radix 有关闭动画，期间遮罩仍会拦住点击） */
export function waitDialogClosed(page) {
  return until(page, async () => (await page.locator('[role="dialog"]').count()) === 0, {
    label: "dialog closed",
  });
}

/** 打开筛选抽屉并等到可交互 */
export async function openFilter(page) {
  await page.locator('[data-testid="filter-trigger"]').click();
  await until(page, async () => (await page.locator('[data-testid="filter-done"]').count()) > 0, {
    label: "filter sheet open",
  });
}

/** 打开关于浮窗并等到可交互（面板已收成单页，没有 tab 需要切） */
export async function openAbout(page) {
  await page.locator('button[aria-label="关于"]').click();
  await until(page, async () => (await page.locator('[data-testid="about-sheet"]').count()) > 0, {
    label: "about sheet open",
  });
}

/** 等到词表行数达到期望值 */
export function waitRows(page, expected) {
  /*
   * 超时放宽到 20 秒（原 8 秒）。
   *
   * 词表分包改成按需加载之后，「切到全部等级」要现下 A1–C1 五个包；
   * 在 dev（未压缩、无 PWA 缓存）下这远超 8 秒，而它并不是失败 ——
   * 只是以前启动时空闲预载过、切过去立刻就有。
   *
   * 这条超时是「等待的上限」，不是「性能断言」；把性能要求写进超时会
   * 让慢机器上的正确行为被判成失败。真正的首屏性能由 scripts/ 下的测量脚本管。
   */
  return until(page, async () => (await rowCount(page)) === expected, {
    label: `rows=${expected}`,
    timeout: 20000,
  });
}

/**
 * 进入主壳。
 *
 * 应用现在没有锁屏也没有首次向导：打开就是词表，
 * 「主壳就绪」的结构标志是词表网格出现且已渲染出第一批行。
 */
export async function waitMainShell(page) {
  await until(page, async () => (await page.locator('[data-testid="word-entries"]').count()) > 0, {
    label: "main shell",
  });
}

/* ── 固定入口（都靠 role / aria，不靠文案）────────────────────── */

export const nav = {
  list: (page) => page.getByRole("tab", { name: "词表" }).last(),
  /**
   * 词性对照的**唯一入口**：关于面板里那个按钮。
   *
   * 它曾经是顶栏的一根 tab（`getByRole("tab", { name: "词性对照" })`）。
   * 那个页签撤掉了 —— 词性对照只是一张说明表，而且只有词表用得上
   * （短句不显示词性、词组 5564 条里只有 16 条有）。留着它会让最弱的一项
   * 和三根数据页签平起平坐，也让顶栏在带进度标签时更挤。
   *
   * 所以这里改成「打开关于 → 点打开词性对照表」两步。注意它是**两步**：
   * 直接 `getByRole("button", { name: /打开词性对照表/ })` 在面板没打开时
   * 找不到元素（面板是 Radix Dialog，未打开时不挂在文档里）。
   */
  guide: (page) => page.getByRole("button", { name: /打开词性对照表/ }),
  about: (page) => page.getByRole("button", { name: "关于", exact: true }),
  filter: (page) => page.locator('[data-testid="filter-trigger"]'),
  bulk: (page) => page.locator('[data-testid="bulk-fab"]'),
  dialog: (page) => page.getByRole("dialog"),
  pager: (page) => page.locator('nav[aria-label="分页"]'),
};

export { chromium };
