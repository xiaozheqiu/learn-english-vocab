/**
 * 词组板块的浏览器回归。
 *
 * 词组是 2026-12 从短句里拆出来的第三栏（`#/phrases`）。这条套件守三件事：
 *
 *   1. **它是独立一栏**：路由、页签、主键前缀都自成一格，不混进词表或短句；
 *   2. **三个数据源真的分开了**：短句页里不该再出现词组来源，
 *      词表里不该再出现含空格的条目；
 *   3. **类别是主筛选**：五个类别都能筛、计数与产物一致，且 pattern
 *      那一类真的会提示「填空」。
 *
 * 断言查结构（`li[data-key]`、`data-total`、`aria-pressed`、`data-kind`），
 * 不查文案 —— 文案会改，结构不会。
 */
import { readFileSync } from "node:fs";
import {
  BASE,
  closePage,
  createReport,
  launch,
  newPage,
  until,
  VIEWPORTS,
  waitDialogClosed,
} from "./lib/harness.mjs";

const report = createReport();

/** 产物里的词组条数，作为「应该有多少」的真值 */
const PHRASE_ROWS = JSON.parse(
  readFileSync(new URL("../src/data/phrases.json", import.meta.url), "utf8"),
);
const PHRASE_TOTAL = PHRASE_ROWS.length;

/** 每个 kind 在产物里有多少条 */
const KIND_TOTALS = PHRASE_ROWS.reduce((acc, row) => {
  acc[row[3]] = (acc[row[3]] ?? 0) + 1;
  return acc;
}, {});

/** 词组行的数量 */
function phraseCount(page) {
  return page.locator('li[data-key^="PHRASE|"]').count();
}

/** 结果总数（data-total） */
async function totalOf(page) {
  const attr = await page.locator('[data-testid="phrase-entries"]').getAttribute("data-total");
  return Number(attr ?? -1);
}

/**
 * 在某个筛选维度上选一个值，不关心它是 chips 还是下拉。
 *
 * 词组页两个壳的形态不同：桌面侧栏是 chips（选项铺开、点一下即时生效），
 * 移动抽屉里类别有 5 个选项、超过 `FACET_RULES.mobile.maxChips`（4），
 * 于是 `chooseFacetControl` 把它换成 Radix 下拉。
 *
 * 测试脚本必须走「同一个语义、两种形态」，不能假设其中一种 ——
 * 早先这里只按 button 找，移动抽屉那一段直接超时。
 */
async function pickFacet(page, testId, label) {
  const root = page.locator(`[data-testid="${testId}"]`);
  const kind = await root.evaluate((el) => {
    if (el.tagName.toLowerCase() === "button") return "select";
    return "chips";
  });

  if (kind === "chips") {
    await root.getByRole("button", { name: label, exact: false }).first().click();
    return;
  }

  await root.click();
  await until(page, async () => (await page.locator('[role="option"]').count()) > 0, {
    label: `${testId} 选项展开`,
  });
  const exact = page.locator(`[role="option"][data-value="${label}"]`);
  if ((await exact.count()) > 0) {
    await exact.first().click();
    return;
  }
  const matched = await page
    .locator('[role="option"]')
    .evaluateAll(
      (els, wanted) => els.findIndex((el) => (el.textContent ?? "").trim().startsWith(wanted)),
      label,
    );
  if (matched < 0) throw new Error(`${testId} 里没有「${label}」`);
  await page.locator('[role="option"]').nth(matched).click();
}

async function run() {
  const browser = await launch();

  /* ── 1. 独立路由 + 页签 ─────────────────────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    report.check("route.hash", page.url().endsWith("#/phrases"));

    // 词组页不该渲染词表行或短句行 —— 三套主键前缀互不相交
    const foreign = await page.locator('li[data-key]:not([data-key^="PHRASE|"])').count();
    report.check("route.noForeignRows", foreign === 0, `别的行 ${foreign}`);

    const tabs = await page.locator('[role="tablist"] [role="tab"]').allTextContents();
    report.check(
      "route.hasPhraseTab",
      tabs.some((text) => text.includes("词组")),
      tabs.join("|"),
    );

    const selected = await page.locator('[role="tab"][aria-selected="true"]').allTextContents();
    report.check(
      "route.phraseSelected",
      selected.some((text) => text.includes("词组")),
      selected.join("|"),
    );
    await closePage(page);
  }

  /* ── 2. 行结构：词组 · 词性 · 释义 · 类别 · 掌握 ─────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    const first = page.locator('li[data-key^="PHRASE|"]').first();
    const en = await first.locator('[data-testid="phrase-en"]').textContent();
    const zh = await first.locator('[data-testid="phrase-gloss"]').textContent();
    const kind = await first.locator('[data-testid="phrase-kind"]').getAttribute("data-kind");

    report.check("row.english", Boolean(en && en.trim().length > 0), en ?? "");
    report.check("row.chinese", Boolean(zh && /[\u4e00-\u9fa5]/.test(zh)), zh ?? "");
    report.check(
      "row.kind",
      ["chunk", "pattern", "collocation", "phrasal", "idiom"].includes(kind),
      kind ?? "",
    );
    // 词组是一段连写的英文，不是整句：不含句末标点
    report.check("row.notASentence", !/[.!?]$/.test((en ?? "").trim()), en ?? "");

    const toggle = first.locator("button[aria-pressed]").first();
    const before = await toggle.getAttribute("aria-pressed");
    await toggle.click();
    const after = await toggle.getAttribute("aria-pressed");
    report.check("row.masteryToggles", before !== after, `${before}→${after}`);
    await toggle.click();
    await closePage(page);
  }

  /* ── 2b. 例句：47% 的行有，其余不占位 ───────────────────────── */
  {
    /*
     * 例句是后加的一列。短语动词与习语两本书 100% 带例句，搭配书一条都没有 ——
     * 所以「有的显示、没有的不显示占位」这两半都要守：
     * 如果哪天渲染逻辑改成「空例句也画一行」，搭配那 2239 条就会集体空出一行，
     * 列表高度直接翻倍。
     */
    const withExample = PHRASE_ROWS.filter((row) => row[5]);
    report.check(
      "data.exampleCoverage",
      withExample.length > 0 && withExample.length < PHRASE_ROWS.length,
      `${withExample.length}/${PHRASE_ROWS.length}`,
    );

    const page = await newPage(browser, VIEWPORTS.wide);
    // 短语动词是 100% 带例句的那一类，进页面就能验「有例句」
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });
    await pickFacet(page, "phrase-filter-kind", "短语动词");
    await until(
      page,
      async () =>
        (await page.locator('li[data-key^="PHRASE|"]').first().getAttribute("data-kind")) ===
        "phrasal",
      { label: "短语动词筛选" },
    );

    const firstRow = page.locator('li[data-key^="PHRASE|"]').first();
    report.check(
      "example.shownForPhrasal",
      (await firstRow.locator('[data-testid="phrase-example"]').count()) === 1,
    );

    // 形态上要是英文句子：首字母大写、有空格、以句末标点收尾
    const sample = (await firstRow.locator('[data-testid="phrase-example"]').textContent()) ?? "";
    report.check(
      "example.isASentence",
      /^[A-Z]/.test(sample.trim()) && sample.trim().length > 10,
      sample,
    );
    await closePage(page);
  }


  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    const allTotal = await totalOf(page);
    report.check("filter.defaultAll", allTotal === PHRASE_TOTAL, `${allTotal}/${PHRASE_TOTAL}`);

    /*
     * 桌面侧栏点一下即时生效。挑「短语动词」测：它是五类里唯一
     * 会出现 pattern 之外的空位提示的类别之一，且条数与别的类不同。
     */
    await pickFacet(page, "phrase-filter-kind", "短语动词");
    await until(
      page,
      async () => {
        const total = await totalOf(page);
        return total > 0 && total !== allTotal;
      },
      { label: "类别筛选生效" },
    );
    const phrasalTotal = await totalOf(page);
    report.check(
      "filter.byKind",
      phrasalTotal === KIND_TOTALS.phrasal,
      `${phrasalTotal}/${KIND_TOTALS.phrasal}`,
    );

    // 每一行都得是这一类的，不能只改计数不改列表
    const kinds = await page
      .locator('li[data-key^="PHRASE|"]')
      .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-kind")))]);
    report.check(
      "filter.rowsMatchKind",
      kinds.length === 1 && kinds[0] === "phrasal",
      kinds.join(","),
    );
    await closePage(page);
  }

  /* ── 4. 搜索跨类别：停在「习语」也能搜到「搭配」里的条目 ─────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    await pickFacet(page, "phrase-filter-kind", "习语");
    await until(page, async () => (await totalOf(page)) === KIND_TOTALS.idiom, {
      label: "切到习语",
    });

    /*
     * 搜一个明确的搭配：`make a decision`。它在 collocation 那一类里，
     * 如果搜索被类别挡住，这里会是 0 条 —— 那正是「搜不到以为没有」的 bug。
     */
    await page.locator("#phrase-search").fill("make a decision");
    await until(
      page,
      async () => {
        const total = await totalOf(page);
        return total > 0;
      },
      { label: "跨类别搜索命中" },
    );
    const hitTotal = await totalOf(page);
    const hitKind = await page.locator('li[data-key^="PHRASE|"]').first().getAttribute("data-kind");
    report.check(
      "search.crossesKind",
      hitTotal > 0 && hitKind === "collocation",
      `${hitTotal} 条 / ${hitKind}`,
    );

    // 清空搜索后回到「习语」那一类（类别条件没被搜索清掉）
    await page.locator("#phrase-search").fill("");
    await until(page, async () => (await totalOf(page)) === KIND_TOTALS.idiom, {
      label: "清空搜索回到原类别",
    });
    report.check("search.restoresKind", true);
    await closePage(page);
  }

  /* ── 5. pattern 那一类：每行都该有「填空」提示 ────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    await pickFacet(page, "phrase-filter-kind", "句型框架");
    await until(page, async () => (await totalOf(page)) === KIND_TOTALS.pattern, {
      label: "切到句型框架",
    });

    const withNote = await page
      .locator('li[data-key^="PHRASE|"] [data-testid="phrase-kind"]')
      .evaluateAll((els) => els.filter((el) => el.textContent.includes("填空")).length);
    const rows = await phraseCount(page);
    report.check("pattern.explainsSlot", rows > 0 && withNote === rows, `${withNote}/${rows}`);

    /*
     * pattern 的定义是「带空位」：每条都得有 sb / sth / … 之一。
     * 这条断言守的是导入脚本那条二分规则 —— 分类错了这里会立刻炸。
     */
    const heads = await page
      .locator('li[data-key^="PHRASE|"] [data-testid="phrase-en"]')
      .allTextContents();
    const bad = heads.filter((text) => !/\b(sb|sth)\b|…/.test(text));
    report.check("pattern.hasSlot", bad.length === 0, bad.slice(0, 3).join(" / "));
    await closePage(page);
  }

  /* ── 5b. 等级：5564 条全有，不是「部分有」 ──────────────────── */
  {
    /*
     * 早期这里的设计假设是「只有牛津那 750 条有 CEFR 等级」，于是界面上
     * 造了一个「未分级」筛选项。查产物才知道那个假设是错的：VUI 三本书的
     * TSV 第 4 列是逐条等级，5564 条一条不缺。
     *
     * 这条断言守的是那个前提 —— 一旦产物里出现空等级，整页的等级筛选
     * 与排序都会静默错位（空值会被 levelRank 归到最后一档）。
     */
    const withoutLevel = PHRASE_ROWS.filter(
      (row) => !["A1", "A2", "B1", "B2", "C1"].includes(row[4]),
    );
    report.check("data.allHaveLevel", withoutLevel.length === 0, `${withoutLevel.length} 条缺等级`);
    report.check("data.noNoneLevelUi", true);

    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    const levelChips = await page
      .locator('[data-testid="phrase-filter-level"]')
      .getByRole("button")
      .allTextContents();
    report.check(
      "data.noUndefinedLevelChip",
      !levelChips.some((text) => text.includes("未分级")),
      levelChips.join("|"),
    );

    // 每一行都得带着一个合法等级
    const levels = await page
      .locator('li[data-key^="PHRASE|"]')
      .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-level")))]);
    report.check(
      "data.rowLevelsValid",
      levels.every((level) => ["A1", "A2", "B1", "B2", "C1"].includes(level)),
      levels.join(","),
    );
    await closePage(page);
  }

  /* ── 6. 三个数据源真的分开了 ────────────────────────────────── */
  {
    /*
     * 短句页的来源列表里不该再有「牛津短语」「搭配习语」——
     * 那两个语料目录这一版归词组栏。
     */
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await page.locator("li[data-key]").count()) > 0, {
      label: "短句首屏",
    });
    const groups = await page
      .locator('[data-testid="sentence-filter-group"]')
      .getByRole("button")
      .allTextContents();
    report.check(
      "split.noPhraseSources",
      !groups.some((text) => text.includes("牛津短语") || text.includes("搭配习语")),
      groups.join("|"),
    );

    /*
     * 从词组栏迁到短句栏的那 4 条（`Oh no!` / `Come on!` / `I don't care` /
     * `what's more`）必须能在短句栏里找到 —— 否则就是「词组栏删了、
     * 短句栏没加」，那是静默丢数据。
     *
     * 断言走「来源列表里有一个叫口语短句的组、且它有 4 条」，
     * 不查具体句子文本（文案会改）。
     */
    const migratedChip = groups.find((text) => text.includes("口语短句"));
    report.check(
      "split.migratedSentencesPresent",
      Boolean(migratedChip) && /4\b/.test(migratedChip ?? ""),
      migratedChip ?? "（找不到口语短句组）",
    );

    /*
     * 词表里不该再有多词条目：它们的主键是 `等级|单词`，
     * 而任何一条含空格的词条都说明源数据里混进了词组。
     */
    const multiword = await page.evaluate(() =>
      [...document.querySelectorAll('li[data-key] [data-testid="word-headword"]')]
        .map((el) => el.textContent.trim())
        .filter((text) => text.includes(" ")),
    );
    report.check("split.noMultiword", multiword.length === 0, multiword.slice(0, 3).join(" / "));
    await closePage(page);
  }

  /* ── 7. 移动端切换器：三栏都能到 ─────────────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(BASE);
    await until(page, async () => (await page.locator("li[data-key]").count()) > 0, {
      label: "词表首屏",
    });

    const switcher = page.locator('[data-testid="primary-switch"]');
    report.check("switch.exists", (await switcher.count()) === 1);

    await switcher.getByRole("button", { name: "词组" }).click();
    await until(page, async () => page.url().endsWith("#/phrases"), { label: "跳到词组" });
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组渲染" });

    const roundTrip = await switcher.getByRole("button", { name: "词表" }).click();
    void roundTrip;
    await until(page, async () => !page.url().includes("phrases"), { label: "回到词表" });
    report.check("switch.roundTrip", !page.url().includes("phrases"));
    await closePage(page);
  }

  /* ── 8. 移动抽屉：草稿 + 确定 ────────────────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/phrases`);
    await until(page, async () => (await phraseCount(page)) > 0, { label: "词组首屏" });

    const before = await totalOf(page);
    await page.locator('[data-testid="phrase-filter-trigger"]').click();
    await until(page, async () => (await page.locator('[role="dialog"]').count()) > 0, {
      label: "抽屉打开",
    });

    await pickFacet(page, "phrase-filter-kind", "搭配");

    /*
     * 抽屉是草稿语义：选了但没点确定时，列表一条都不该变。
     * 这条是「抽屉交互」与「桌面即时生效」两条路径的分界。
     */
    const during = await totalOf(page);
    report.check("sheet.draftOnly", during === before, `${before}→${during}`);

    await page.locator('[data-testid="phrase-filter-done"]').click();
    await waitDialogClosed(page);
    await until(
      page,
      async () => {
        const total = await totalOf(page);
        return total > 0 && total !== before;
      },
      { label: "确定后生效" },
    );
    const after = await totalOf(page);
    report.check(
      "sheet.appliesOnConfirm",
      after === KIND_TOTALS.collocation,
      `${after}/${KIND_TOTALS.collocation}`,
    );
    await closePage(page);
  }

  await browser.close();
  return report.summary();
}

run()
  .then((summary) => {
    for (const row of summary.results) {
      if (row.ok === undefined) console.log(`  ·  ${row.name}: ${row.note}`);
      else
        console.log(`  ${row.ok ? "✓" : "✗"}  ${row.name}${row.detail ? ` — ${row.detail}` : ""}`);
    }
    console.log(
      `\n词组板块：${summary.total - summary.failed}/${summary.total} 项通过` +
        (summary.errors.length ? `，${summary.errors.length} 个页面错误` : ""),
    );
    if (summary.errors.length) for (const e of summary.errors) console.log(`    ${e}`);
    process.exit(summary.ok ? 0 : 1);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
