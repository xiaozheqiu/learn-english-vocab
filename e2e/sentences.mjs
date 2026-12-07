/**
 * 短句板块的浏览器回归。
 *
 * 短句是独立板块（`#/sentences`），不是词表的另一种看法 —— 这条断言在
 * 每个用例里都守着：短句不得挤进词表的等级枚举、不得共用词表的主键。
 *
 * 断言查结构：`li[data-key]` 的数量、`data-total`、`aria-pressed`、URL hash。
 * 不查「已掌握 / 全库」这类文案。
 */
import {
  BASE,
  closePage,
  createReport,
  newPage,
  until,
  VIEWPORTS,
  waitDialogClosed,
} from "./lib/harness.mjs";
import { launch } from "./lib/harness.mjs";

const report = createReport();

/**
 * 某个维度现在是哪种形态。
 *
 * 三种可能，端到端不该去猜：
 *   · `chips`  —— 根节点是 div，里面一排 aria-pressed 按钮
 *   · `select` —— Radix 触发器，role="combobox"（列表渲染在 Portal 里）
 *   · `native` —— 原生 select（已不再使用，保留识别只为错误信息更清楚）
 */
async function facetKind(page, testId) {
  return page.locator(`[data-testid="${testId}"]`).evaluate((el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "select") return "native";
    if (tag === "button" && el.getAttribute("role") === "combobox") return "select";
    return "chips";
  });
}

/** 在某个筛选维度上选一个值 */
async function pickFacet(page, testId, label) {
  const kind = await facetKind(page, testId);
  if (kind === "native") {
    const root = page.locator(`[data-testid="${testId}"]`);
    const value = await root.evaluate((el, wanted) => {
      const opt = [...el.options].find((o) => o.textContent.trim().startsWith(wanted));
      return opt ? opt.value : null;
    }, label);
    if (value === null) throw new Error(`${testId} 里没有「${label}」`);
    await root.selectOption(value);
    return;
  }
  if (kind === "select") {
    /*
     * 按 data-value 点，不按可访问名（选项名是「名字 · 条数」拼接串，正则很脆）。
     *
     * data-value 有两种语义：主题/单元就是显示名，来源是组 id（`oxford`）。
     * 所以先按 data-value 找；没有的话再退回按可见文本找。
     *
     * 必须先等 listbox 真的挂上再数 —— `count()` 在元素还没渲染时返回 0，
     * 直接走 fallback 会拿到一个错误的分支。
     */
    await page.locator(`[data-testid="${testId}"]`).click();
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
    return;
  }
  await page
    .locator(`[data-testid="${testId}"]`)
    .getByRole("button", { name: label, exact: false })
    .first()
    .click();
}

/** 读某个维度当前选中的值 */
async function facetValue(page, testId) {
  const kind = await facetKind(page, testId);
  return page.locator(`[data-testid="${testId}"]`).evaluate((el, k) => {
    if (k === "native") return el.value;
    if (k === "select") return el.querySelector(".facet-select-value")?.textContent ?? "";
    const pressed = el.querySelector('[aria-pressed="true"]');
    return pressed?.getAttribute("data-value") ?? "";
  }, kind);
}

/** 某个维度有多少个可选值 */
async function facetCount(page, testId) {
  const kind = await facetKind(page, testId);
  if (kind === "chips") {
    return page.locator(`[data-testid="${testId}"]`).getByRole("button").count();
  }
  if (kind === "native") {
    return page.locator(`[data-testid="${testId}"]`).evaluate((el) => el.options.length);
  }
  await page.locator(`[data-testid="${testId}"]`).click();
  await until(page, async () => (await page.locator('[role="option"]').count()) > 0, {
    label: `${testId} 选项展开`,
  });
  const n = await page.getByRole("option").count();
  /*
   * 关下拉：点触发器本身（Radix 的 trigger 是 toggle）。
   * 不用 Escape —— 抽屉那一层现在会判断「有 listbox 就不关自己」，
   * 按 Esc 虽然能收起下拉，但会额外触发一次焦点回填，随后再点触发器
   * 会把它重新打开，时序上很容易踩空。
   */
  await page.locator(`[data-testid="${testId}"]`).click();
  await until(page, async () => (await page.locator('[role="option"]').count()) === 0, {
    label: `${testId} 选项收起`,
  });
  return n;
}

/** 短句行的数量 */
function sentenceCount(page) {
  return page.locator('li[data-key^="SENT|"]').count();
}

/** 结果总数（data-total） */
async function totalOf(page) {
  const attr = await page.locator('[data-testid="sentence-entries"]').getAttribute("data-total");
  return Number(attr ?? -1);
}

async function run() {
  const browser = await launch();

  /* ── 1. 独立路由：短句不是词表的子视图 ─────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    report.check("route.hash", page.url().endsWith("#/sentences"));
    // 短句页不该渲染任何词表条目（主键是 等级|单词，不带 SENT| 前缀）
    const wordRows = await page.locator('li[data-key]:not([data-key*="SENT|"])').count();
    report.check("route.noWordRows", wordRows === 0, `词表行 ${wordRows}`);

    /*
     * 桌面顶栏三根页签：词表 / 短句 / 词组 —— 只有数据板块才占页签。
     * 词性对照撤出了（它是说明表，且只有词表用得上），入口在「关于」面板。
     */
    const tabs = await page.locator('[role="tablist"] [role="tab"]').allTextContents();
    report.check("route.tabCount", tabs.length === 3, tabs.join("|"));
    report.check(
      "route.hasSentenceTab",
      tabs.some((t) => t.includes("短句")),
      tabs.join("|"),
    );

    const selected = await page.locator('[role="tab"][aria-selected="true"]').allTextContents();
    report.check(
      "route.sentenceSelected",
      selected.some((t) => t.includes("短句")),
    );
    await closePage(page);
  }

  /* ── 2. 短句行结构：英文 + 中文两行 ─────────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    const first = page.locator('li[data-key^="SENT|"]').first();
    const en = await first.locator('[data-testid="sentence-en"]').textContent();
    const zh = await first.locator('[data-testid="sentence-zh"]').textContent();
    report.check("row.english", Boolean(en && en.trim().length > 0));
    report.check("row.chinese", Boolean(zh && /[\u4e00-\u9fa5]/.test(zh)), zh ?? "");
    // 中英是两条独立文本，不是「英文（中文）」挤一行
    report.check("row.twoLines", en !== zh);

    // 行可标记掌握，且状态能切换
    const toggle = first.locator("button[aria-pressed]").first();
    const before = await toggle.getAttribute("aria-pressed");
    await toggle.click();
    const after = await toggle.getAttribute("aria-pressed");
    report.check("row.masteryToggles", before !== after, `${before}→${after}`);
    await toggle.click();
    await closePage(page);
  }

  /* ── 3. 移动端切换器：能进短句也能回词表 ───────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(BASE);
    await until(page, async () => (await page.locator("li[data-key]").count()) > 0, {
      label: "词表首屏",
    });

    const switcher = page.locator('[data-testid="primary-switch"]');
    report.check("switch.exists", (await switcher.count()) === 1);

    await switcher.getByRole("button", { name: "短句" }).click();
    await until(page, async () => page.url().endsWith("#/sentences"), { label: "跳到短句" });
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句渲染" });

    await page
      .locator('[data-testid="primary-switch"]')
      .getByRole("button", { name: "词表" })
      .click();
    await until(page, async () => !page.url().includes("sentences"), { label: "回到词表" });
    report.check("switch.roundTrip", !page.url().includes("sentences"));
    await closePage(page);
  }

  /*
   * ── 4. 筛选：来源组 → 条数变化（移动抽屉）─────────────────────
   *
   * 用移动视口：抽屉（草稿 + 确定）只在移动壳里存在。桌面壳的筛选常驻在
   * 左侧、点一下即时生效，那条路径在第 11 组用例里单独测。
   */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    const firstTotal = await totalOf(page);
    await page.locator('[data-testid="sentence-filter-trigger"]').click();
    await until(page, async () => (await page.locator('[role="dialog"]').count()) > 0, {
      label: "抽屉打开",
    });

    // 换一个来源组：换组会自动落到该组第一个主题，条数是**主题级**的新值
    await pickFacet(page, "sentence-filter-group", "英语900句");
    await page.locator('[data-testid="sentence-filter-done"]').click();
    await waitDialogClosed(page);

    await until(
      page,
      async () => {
        const total = await totalOf(page);
        return total > 0 && total !== firstTotal;
      },
      { label: "换组后条数变化" },
    );
    const groupTotal = await totalOf(page);
    report.check("filter.byGroup", groupTotal > 0, `${firstTotal}→${groupTotal}`);

    /*
     * 英语900句一共 900 条、6 个主题（Book 1–6，各 150 条）。换组后落到
     * 第一个主题，所以条数必须 ≤ 900 且不等于整组 —— 后者正是「又变成
     * 按组加载」的信号。
     *
     * 这里原来用的是「牛津短语」组：它已经随词组栏一起从短句里撤掉了
     * （750 条词组归 #/phrases），换成一个仍然存在的来源组。
     */
    report.check("filter.groupSize", groupTotal <= 900, String(groupTotal));
    await closePage(page);
  }

  /*
   * ── 5. 关键字搜索已删除 ────────────────────────────────────────
   *
   * 它不只是「用不上」：搜索必须跨全库才答得准，而短句按主题分片加载 ——
   * 它是唯一还能把 30 片 / 33396 条全拉下来的路径，直接推翻「界面上最大
   * 加载量就是一个主题那一片」这条约束。筛选能到「来源 → 主题 → 单元」，
   * 最深的单元只有十几条，够用了。
   *
   * 这条守的是「它真的没了」：两个壳都不该再有搜索框。
   */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });
    report.check(
      "search.removed",
      (await page.locator("#sentence-search").count()) === 0 &&
        (await page.locator('input[type="search"]').count()) === 0,
    );
    await closePage(page);
  }

  /* ── 6. 分页与每页条数 ─────────────────────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    const firstPageRows = await sentenceCount(page);
    report.check("page.sizeDefault", firstPageRows <= 20, String(firstPageRows));

    const pageInput = page.locator("#sentence-page-jump");
    await pageInput.fill("2");
    await pageInput.press("Enter");
    await until(
      page,
      async () => {
        const idx = await page
          .locator('li[data-key^="SENT|"]')
          .first()
          .getAttribute("data-row-index");
        return Number(idx) > 1;
      },
      { label: "翻到第 2 页" },
    );
    report.check("page.secondPage", true);
    await closePage(page);
  }

  /* ── 7. 视图持久化：刷新后筛选与页码还在（移动抽屉）───────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    await page.locator('[data-testid="sentence-filter-trigger"]').click();
    await until(page, async () => (await page.locator('[role="dialog"]').count()) > 0, {
      label: "抽屉打开",
    });
    await pickFacet(page, "sentence-filter-group", "英语900句");
    await page.locator('[data-testid="sentence-filter-done"]').click();
    await waitDialogClosed(page);

    const filtered = await totalOf(page);
    await page.reload();
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "刷新后渲染" });
    const afterReload = await totalOf(page);
    report.check("persist.group", afterReload === filtered, `${filtered}→${afterReload}`);
    await closePage(page);
  }

  /* ── 8. 短句与词表的掌握进度互不串味 ───────────────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    const scope = page.locator('[data-testid="sentence-scope-progress"]');
    const before = Number(await scope.getAttribute("data-mastered"));

    await page.locator('li[data-key^="SENT|"] button[aria-pressed]').first().click();
    await until(
      page,
      async () => Number(await scope.getAttribute("data-mastered")) === before + 1,
      { label: "进度 +1" },
    );
    report.check("progress.countsSentences", true, `${before}→${before + 1}`);

    // 切到词表：词表的进度分母不该被短句撑大
    await page.goto(`${BASE}#/`);
    await until(page, async () => (await page.locator("li[data-key]").count()) > 0, {
      label: "词表首屏",
    });
    const wordScope = page.locator('[data-testid="scope-progress"]');
    const wordTotal = Number(await wordScope.getAttribute("data-total"));
    // 词表 A1 是 800 上下，短句最小的一片也有 750 —— 用 6000 这个量级卡住
    report.check("progress.wordScopeIntact", wordTotal > 0 && wordTotal < 6000, String(wordTotal));
    await closePage(page);
  }

  /* ── 9. 没有「全量加载」这条路：界面上到不了整库 ────────────── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    /*
     * 这条断言钉住的是「加载上限」这个设计决定：
     *
     * 界面上能选到的最深一层是单元，而**加载单位是主题**。所以任何一次
     * 交互之后的条数都必须远小于整库（33396），否则就等于又把全量拉回来了。
     *
     * 曾经「全部来源」是唯一能到全量的入口（首屏也因此下过 43MB）。
     * 现在它从界面上消失了 —— 下面这条查的就是「它真的没了」。
     */
    const firstScreen = await totalOf(page);
    report.check(
      "cap.firstScreenIsTopicSized",
      firstScreen > 0 && firstScreen < 1500,
      String(firstScreen),
    );

    await page.locator('[data-testid="sentence-filter-trigger"]').click();
    await until(page, async () => (await page.locator('[role="dialog"]').count()) > 0, {
      label: "抽屉打开",
    });

    // 来源区里不得有「全部」
    const groupTexts = await page
      .locator('[data-testid="sentence-filter-group"]')
      .evaluate((el) =>
        el.tagName.toLowerCase() === "select"
          ? [...el.options].map((o) => o.textContent)
          : [...el.querySelectorAll("button")].map((b) => b.textContent ?? ""),
      );
    report.check(
      "cap.noAllSources",
      !groupTexts.some((t) => t.trim() === "全部"),
      groupTexts.join("|"),
    );

    // 切到另一个来源组：条数仍要被主题级卡住
    // 取第二个来源（跳过默认的第一个），两种形态都适用
    await page.locator('[data-testid="sentence-filter-group"]').evaluate((el, i) => {
      if (el.tagName.toLowerCase() === "select") {
        el.selectedIndex = i;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        el.querySelectorAll("button")[i]?.click();
      }
    }, 1);
    await page.locator('[data-testid="sentence-filter-done"]').click();
    await waitDialogClosed(page);

    await until(page, async () => (await totalOf(page)) > 0, { label: "换组后有内容" });
    const afterSwitch = await totalOf(page);
    report.check(
      "cap.groupSwitchStaysTopicSized",
      afterSwitch > 0 && afterSwitch < 1500,
      String(afterSwitch),
    );

    // 主题区里也不得有「全部」
    await page.locator('[data-testid="sentence-filter-trigger"]').click();
    await until(page, async () => (await page.locator('[role="dialog"]').count()) > 0, {
      label: "抽屉再开",
    });
    const topicTexts = await page
      .locator('[data-testid="sentence-filter-topic"] button')
      .allTextContents();
    report.check(
      "cap.noAllTopics",
      !topicTexts.some((t) => t.trim() === "全部"),
      topicTexts.join("|"),
    );
    await closePage(page);
  }

  /* ── 10. 三级分类：来源 → 主题 → 单元 层层收敛（移动抽屉）──── */
  {
    const page = await newPage(browser, VIEWPORTS.mobile);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    const groupTotal = await totalOf(page);

    await page.locator('[data-testid="sentence-filter-trigger"]').click();
    await until(page, async () => (await page.locator('[role="dialog"]').count()) > 0, {
      label: "抽屉打开",
    });

    // 第二级：选主题
    const topicSection = page.locator('[data-testid="sentence-filter-topic"]');
    report.check("levels.topicExists", (await topicSection.count()) === 1);
    const topicCount = await facetCount(page, "sentence-filter-topic");
    report.check("levels.topicOptions", topicCount > 1, `${topicCount} 项`);

    await pickFacet(page, "sentence-filter-topic", "日常生活 一");

    /*
     * 第三级：单元。它必须**在抽屉里、选完主题之后立刻出现**，
     * 不能等按「确定」—— 候选是按草稿算的，这条就是钉住那个行为。
     */
    await until(
      page,
      async () => (await page.locator('[data-testid="sentence-filter-title"]').count()) === 1,
      { label: "单元栏出现" },
    );
    const titleSection = page.locator('[data-testid="sentence-filter-title"]');
    const titleCount = await facetCount(page, "sentence-filter-title");
    report.check("levels.titleAppears", titleCount > 1, `${titleCount} 项`);

    // 选具体单元 → 只剩那一段的句子
    await pickFacet(page, "sentence-filter-title", "I Live in Pasadena");
    const preview = Number(
      await page.locator('[data-testid="sentence-filter-preview"]').getAttribute("data-count"),
    );
    report.check(
      "levels.unitNarrows",
      preview > 0 && preview < groupTotal,
      `${groupTotal}→${preview}`,
    );

    await page.locator('[data-testid="sentence-filter-done"]').click();
    await waitDialogClosed(page);

    await until(page, async () => (await totalOf(page)) === preview, { label: "按单元筛选" });
    const finalTotal = await totalOf(page);
    report.check("levels.unitExact", finalTotal === preview, `${finalTotal}`);

    /*
     * 那段对话的所有台词都属于同一单元。
     *
     * 单元名现在**只在分组标题里出现一次**，不再逐行印（一屏 20 行里
     * 主题常常只有一个值，逐行重复等于把同一句话说 20 遍）。
     * 所以这里数的是分组标题：筛到单一单元时，整页只该有 1 个标题，
     * 而且它必须是选的那个单元。
     */
    const headers = await page.locator('[data-testid="sentence-group-header"]').allTextContents();
    report.check(
      "levels.singleGroupHeader",
      headers.length === 1 && headers[0].includes("I Live in Pasadena"),
      `${headers.length} 个标题：${headers.join("|")}`,
    );
    // 行内不再带单元名（这是「不逐行重复」的直接证据）
    report.check(
      "levels.noPerRowMeta",
      (await page.locator('li[data-key^="SENT|"] [data-testid="sentence-meta"]').count()) === 0,
    );
    await closePage(page);
  }

  /* ── 11. 桌面壳：来源常驻左侧、点一下即时生效，没有抽屉 ─────── */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });

    // 桌面端根本没有抽屉：既没有触发按钮，也没有「确定」
    report.check(
      "desktop.noFilterDialog",
      (await page.locator('[data-testid="sentence-filter-trigger"]').count()) === 0 &&
        (await page.locator('[data-testid="sentence-filter-done"]').count()) === 0,
    );
    report.check(
      "desktop.sidebarVisible",
      await page.locator('aside[aria-label="短句工具"]').isVisible(),
    );

    /*
     * 短句行是「一列一件事」：英文 / 中文 / 出处 / 掌握 四格。
     * 移动端是英文一行 + 中文一行 + 元信息一行的堆叠 —— 这里的断言就是
     * 钉住「桌面不是移动端放大版」这一条：中英必须**并排**，不是上下。
     */
    const layout = await page.evaluate(() => {
      const row = document.querySelector('li[data-key^="SENT|"]');
      if (!row) return null;
      const en = row.querySelector('[data-testid="sentence-en"]')?.getBoundingClientRect();
      const zh = row.querySelector('[data-testid="sentence-zh"]')?.getBoundingClientRect();
      if (!en || !zh) return null;
      return {
        sideBySide: zh.left > en.left + 40,
        sameRow: Math.abs(zh.top - en.top) < 12,
        height: Math.round(row.getBoundingClientRect().height),
      };
    });
    report.check(
      "desktop.englishAndChineseSideBySide",
      layout !== null && layout.sideBySide && layout.sameRow && layout.height <= 56,
      JSON.stringify(layout),
    );

    // 点来源组：行立刻换、条数立刻收敛，不需要确认
    const allTotal = await totalOf(page);
    await pickFacet(page, "sentence-filter-group", "英语900句");
    await until(
      page,
      async () => {
        const total = await totalOf(page);
        return total > 0 && total < allTotal;
      },
      { label: "桌面点来源即时生效" },
    );
    const groupTotal = await totalOf(page);
    report.check(
      "desktop.groupAppliesImmediately",
      groupTotal > 0 && groupTotal <= 900,
      `${allTotal}→${groupTotal}`,
    );

    // 键盘：j/空格 在短句页同样可用
    await page.locator("body").click({ position: { x: 4, y: 4 } });
    await page.keyboard.press("j");
    const cursor = await page.evaluate(() => {
      const el = document.querySelector('li[data-key][data-cursor="true"]');
      return el ? Number(el.getAttribute("data-row-index")) : -1;
    });
    report.check("desktop.keyboardCursor", cursor >= 1, String(cursor));
    await closePage(page);
  }

  /*
   * ── 13. 同名主题跨组不串味 ────────────────────────────────────
   *
   * `饮食` / `餐厅` / `购物` / `旅行` / `投票选举` 同时在「日常对话」与
   * 「场景会话」，`Book 1` / `Book 2` 同时在「功能会话」与「英语900句」。
   * 早先过滤与进度都只按主题名匹配，于是「日常对话 → 饮食」的进度分母
   * 把会话组那 737 条也算进去：列表 132 条，进度说 869。
   */
  {
    const page = await newPage(browser, VIEWPORTS.wide);
    await page.goto(`${BASE}#/sentences`);
    {
      await until(page, async () => (await sentenceCount(page)) > 0, { label: "短句首屏" });
      const pick = async (group, topic) => {
        await pickFacet(page, "sentence-filter-group", group);
        await page.waitForTimeout(400);
        await pickFacet(page, "sentence-filter-topic", topic);
        await page.waitForTimeout(900);
        return {
          total: await totalOf(page),
          scope: Number(
            await page
              .locator('[data-testid="sentence-scope-progress"]')
              .getAttribute("data-total"),
          ),
        };
      };
      const esl = await pick("日常对话", "饮食");
      const conv = await pick("场景会话", "饮食");

      report.check("sameTopic.eslfastCount", esl.total === 132, JSON.stringify(esl));
      report.check("sameTopic.convCount", conv.total === 737, JSON.stringify(conv));
      // 分母必须等于列表能翻到的量，不能被另一个组的同名主题撑大
      report.check(
        "sameTopic.progressMatchesList",
        esl.scope === esl.total && conv.scope === conv.total,
        `${JSON.stringify(esl)} / ${JSON.stringify(conv)}`,
      );
    }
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
      `\n短句板块：${summary.total - summary.failed}/${summary.total} 项通过` +
        (summary.errors.length ? `，${summary.errors.length} 个页面错误` : ""),
    );
    if (summary.errors.length) for (const e of summary.errors) console.log(`    ${e}`);
    process.exit(summary.ok ? 0 : 1);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
