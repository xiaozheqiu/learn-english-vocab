/**
 * 核心流程回归（结构断言版）。
 *
 * 规则见 lib/harness.mjs 顶部：不绕过被测行为、不按文案断言。
 * 覆盖：词条渲染（含主词与词形的布局）、掌握切换、筛选抽屉
 * （草稿 → 确定生效）、板块进度、分页跳转、跨等级搜索、复核筛选、
 * 面板入口、以及「已移除功能不得回来」。
 *
 * 已下线的功能不再留断言：中文模式、批量多选、自测与作答流水都随实现
 * 一起从这里移除了 —— 对着不存在的控件写断言，只会让整条套件在第一个
 * locator 上超时，把真正的回归埋在噪音里。
 *
 * 运行：node e2e/flow.mjs [BASE_URL]
 */

import { readFileSync } from "node:fs";

import {
  BASE,
  VIEWPORTS,
  closePage,
  createReport,
  launch,
  nav,
  newPage,
  openAbout,
  openFilter,
  rowCount,
  until,
  waitDialogClosed,
  waitMainShell,
  waitRows,
} from "./lib/harness.mjs";

const report = createReport();

/**
 * 从构建产物里数出「S 开头的词有多少」。
 *
 * 不写死 95 / 555：词表换成官方 PDF 解析结果之后总数变了（A1 里 S 开头
 * 从 95 变成 96、全库从 555 变成 554），写死的数字会让每次数据更新都红一次，
 * 而红的原因与「首字母筛选有没有被等级挡住」毫无关系。
 *
 * 读的是 src/data/*.json（构建输入），不是界面渲染结果 —— 这里要的是
 * 「应该有多少」，与「应用筛出来多少」比才有意义。
 */
function countS(buckets) {
  let total = 0;
  for (const bucket of buckets) {
    const rows = JSON.parse(
      readFileSync(new URL(`../src/data/${bucket}.json`, import.meta.url), "utf8"),
    );
    total += rows.filter((row) => row[0][0].toLowerCase() === "s").length;
  }
  return total;
}

const S_IN_A1 = countS(["A1"]);
const S_IN_ALL = countS(["A1", "A2", "B1", "B2", "C1", "PHRASE"]);

async function checkEntryLayout(page, prefix) {
  const shape = await until(
    page,
    () =>
      page.evaluate(() => {
        const entry = document.querySelector('li[data-key]:has([data-testid="word-forms"] a)');
        if (!entry) return null;
        const word = entry.querySelector('[data-testid="word-headword"]').getBoundingClientRect();
        const forms = entry.querySelector('[data-testid="word-forms"] a').getBoundingClientRect();
        const action = entry.querySelector("button").getBoundingClientRect();
        return {
          sameLeftEdge: Math.abs(word.left - forms.left) <= 1,
          formsBelowWord: forms.top >= word.bottom,
          formsVisible: forms.width > 0 && forms.height > 0 && forms.right < action.left,
          fits: entry.scrollWidth <= entry.clientWidth + 1,
        };
      }),
    { label: "entry with word forms" },
  );
  report.check(
    `${prefix}.wordFormsReadAsOneEntry`,
    shape.sameLeftEdge && shape.formsBelowWord && shape.formsVisible && shape.fits,
    JSON.stringify(shape),
  );
}

const browser = await launch();

try {
  const page = await newPage(browser, VIEWPORTS.mobile);

  /* ── 1. 打开即词表（没有锁屏、没有首次向导）───────────────── */
  await page.goto(BASE, { waitUntil: "networkidle" });
  await waitMainShell(page);
  report.check(
    "shell.noSetupWizard",
    (await page.getByRole("button", { name: /下一步/ }).count()) === 0,
  );
  report.check("shell.noPinPad", (await page.locator('[aria-label="数字键盘"]').count()) === 0);
  // 没有 hash 也是词表：地址栏保持干净，不强行写一个 "#/"
  const initialHash = await page.evaluate(() => location.hash);
  report.check("shell.landsOnList", initialHash === "" || initialHash === "#/", initialHash);

  /* ── 2. 词表 ─────────────────────────────────────────────── */
  await waitRows(page, 20);
  report.check("list.rendersPage", (await rowCount(page)) === 20);
  report.check(
    "list.defaultScopeIsA1",
    (await page.locator("li[data-key]").first().getAttribute("data-key")).startsWith("A1|"),
  );

  await checkEntryLayout(page, "list");

  /*
   * 每行只有一个动作：标记掌握。
   * 勾选框那一列连同批量链路一起删掉了 —— 这条断言守的是「别再长回第二个按钮」。
   */
  const rowButtons = await page.locator("li[data-key]").first().locator("button").count();
  report.check("list.rowHasOneAction", rowButtons === 1, `buttons=${rowButtons}`);

  // 掌握切换：按 aria-pressed 判断，不读文案
  const masteryBtn = page
    .locator("li[data-key]")
    .first()
    // 行里现在只有一个按钮（勾选框那一列连同批量链路一起删了）
    .locator("button")
    .first();
  const before = await masteryBtn.getAttribute("aria-pressed");
  await masteryBtn.click();
  await until(page, async () => (await masteryBtn.getAttribute("aria-pressed")) !== before, {
    label: "mastery toggled",
  });
  report.check("list.masteryToggles", (await masteryBtn.getAttribute("aria-pressed")) === "true");
  await masteryBtn.click();
  await page.waitForTimeout(200);

  /*
   * 「难度（CEFR）」筛选已移除：它和等级在 4955 条里完全一致，
   * 等于同一个轴做了两遍。这组断言盯住它不得回到抽屉里。
   */
  await openFilter(page);
  report.check(
    "filter.noCefrAxis",
    (await page.locator('[data-testid="filter-cefr"]').count()) === 0 &&
      !(await nav.dialog(page).innerText()).includes("CEFR"),
  );
  const filterSections = await page
    .locator('[role="dialog"] [data-testid^="filter-"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
  report.check(
    "filter.sectionsAreLevelInitialModeOrderSize",
    ["filter-level", "filter-initial", "filter-mode", "filter-order", "filter-size"].every((id) =>
      filterSections.includes(id),
    ),
    filterSections.join(","),
  );
  /*
   * 三个维度整档下线，一个都不该回来：
   *
   *   学习档位      和等级回答同一个问题，词表本身就是官方分级清单
   *   牛津 3000/5000 词表就是那 4955 个官方词头，分界又和等级高度重叠
   *   距上次标记    只有已标掌握的词才有标记时间，等于把筛选和复习排期混在一起
   *
   * 一起查「控件不在」和「文案不在」：光删控件、留标题也算没删干净。
   */
  const dialogText = await nav.dialog(page).innerText();
  report.check(
    "filter.noTierAxis",
    !filterSections.includes("filter-tier") && !dialogText.includes("学习档位"),
    filterSections.join(","),
  );
  report.check(
    "filter.noOxfordAxis",
    !filterSections.includes("filter-oxford") && !dialogText.includes("牛津官方词表"),
    filterSections.join(","),
  );
  report.check(
    "filter.noReviewAxis",
    !filterSections.includes("filter-review") && !dialogText.includes("距上次标记"),
    filterSections.join(","),
  );
  // 词性那一档连数据一起删了，抽屉里不该再有它
  report.check(
    "filter.noPosSection",
    !filterSections.includes("filter-pos"),
    filterSections.join(","),
  );
  await page.keyboard.press("Escape");
  await waitDialogClosed(page);

  /* ── 3. 筛选（抽屉，确定后才生效）────────────────────────── */
  const filterBar = page.locator('section[aria-label="词表筛选"]');
  const barHeightBefore = (await filterBar.boundingBox()).height;
  await openFilter(page);
  const barHeightDuring = (await filterBar.boundingBox()).height;
  report.check(
    "filter.noLayoutShift",
    Math.abs(barHeightBefore - barHeightDuring) < 2,
    `${barHeightBefore} → ${barHeightDuring}`,
  );

  // 选「已掌握」→ 刚才那行已被取消标记，应当为空态
  await nav.dialog(page).locator('[data-testid="filter-mode"]').getByRole("button").nth(2).click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await until(page, async () => (await rowCount(page)) === 0, { label: "empty after filter" });
  report.check("filter.applies", (await rowCount(page)) === 0);

  // 清空筛选回到 20 行
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-reset"]').click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await waitRows(page, 20);
  report.check("filter.resets", (await rowCount(page)) === 20);

  /* ── 3b. 抽屉里改条件不即时生效 ──────────────────────────── */
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-level"]').getByRole("button").nth(1).click(); // A2
  await page.waitForTimeout(300);
  report.check(
    "filter.draftDoesNotApply",
    (await rowCount(page)) === 20 &&
      (await page.locator("li[data-key]").first().getAttribute("data-key")).startsWith("A1|") &&
      (await page.locator('[data-testid="filter-preview"]').getAttribute("data-pending")) === "1",
  );
  // 关掉（Esc）= 丢弃草稿
  await page.keyboard.press("Escape");
  await waitDialogClosed(page);
  report.check(
    "filter.discardsDraftOnClose",
    !(await page.locator('[data-testid="filter-trigger"]').innerText()).includes("A2"),
  );

  // 再选一次并确定，这次必须生效
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-level"]').getByRole("button").nth(1).click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await until(
    page,
    async () =>
      (await page.locator("li[data-key]").first().getAttribute("data-key"))?.startsWith("A2|"),
    { label: "filter applied after confirm" },
  );
  report.check(
    "filter.appliesOnConfirm",
    (await page.locator('[data-testid="filter-trigger"]').innerText()).includes("A2"),
  );

  /* ── 3c. 板块进度：跟着板块走，标记已掌握后 +1 ─────────────── */
  const scopeEl = page.locator('[data-testid="scope-progress"]');
  const scopeOf = async () => ({
    scope: await scopeEl.getAttribute("data-scope"),
    mastered: Number(await scopeEl.getAttribute("data-mastered")),
    total: Number(await scopeEl.getAttribute("data-total")),
  });
  const a2Before = await scopeOf();
  report.check(
    "scope.followsLevel",
    a2Before.scope === "A2" && a2Before.total > 0 && a2Before.mastered === 0,
    JSON.stringify(a2Before),
  );
  const markBtn = page.locator("li[data-key]").first().locator("button").first();
  await markBtn.click();
  await until(page, async () => (await scopeOf()).mastered === a2Before.mastered + 1, {
    label: "scope mastery +1",
  });
  report.check("scope.countsMastery", true);
  // 恢复：取消标记 + 回到全库
  await markBtn.click();
  await until(page, async () => (await scopeOf()).mastered === a2Before.mastered, {
    label: "scope mastery restored",
  });
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-reset"]').click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await waitRows(page, 20);
  report.check("scope.resetToAllLevels", (await scopeOf()).scope === "ALL");

  /* ── 3b-2. 首字母筛选 ───────────────────────────────────────── */
  /*
   * 按结构断言：看 data-key 里的单词首字符，不查按钮文案。
   *
   * 这里原本还有一组「词性筛选」的断言，随那一档一起删掉了 ——
   * 词性不再进产物、不进主键、不在行里显示，没有可筛的东西。
   */
  const rowWords = () =>
    page
      .locator("li[data-key]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-key").split("|")[1]));

  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-reset"]').click();
  await nav
    .dialog(page)
    .locator('[data-testid="filter-initial"]')
    .getByRole("button", { name: "S 开头" })
    .click();
  const sPreview = await page.locator('[data-testid="filter-preview"]').getAttribute("data-count");
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await until(page, async () => (await rowCount(page)) > 0, { label: "s rows" });
  const sWords = await rowWords();
  report.check(
    "filter.initialMatchesEveryRow",
    sWords.length > 0 && sWords.every((word) => word.toLowerCase().startsWith("s")),
    sWords.slice(0, 5).join(","),
  );
  report.check(
    "filter.previewCountsBeforeApply",
    Number(sPreview) ===
      Number(await page.locator('[data-testid="word-entries"]').getAttribute("data-total")),
    `${sPreview}`,
  );

  /*
   * 首字母是普通筛选条件：在当前等级内生效，不得把用户拉离他设的等级。
   *
   * 这条曾经做反过 —— 选字母就悄悄跳到全库，停在 A1 的人会被莫名带走。
   * 所以这里钉两条：停在 A1 选 S 仍全部是 A1（A1 里有 95 个 s 开头的词，
   * 不会退化成空态，断言才有力）；把等级改成「全部」后同一个 S 才跨等级。
   */
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-reset"]').click();
  // 只选等级 A1，字母仍留在「全部」
  await nav.dialog(page).locator('[data-testid="filter-level"]').getByRole("button").nth(0).click();
  await nav
    .dialog(page)
    .locator('[data-testid="filter-initial"]')
    .getByRole("button", { name: "S 开头" })
    .click();
  const a1Preview = await page.locator('[data-testid="filter-preview"]').getAttribute("data-count");
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await until(page, async () => (await rowCount(page)) > 0, { label: "A1 s rows" });
  const a1s = await page
    .locator("li[data-key]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-key").split("|")[0]));
  // 非空 + 全是 A1 + 总数等于「A1 里 S 开头的词数」（远少于全库），三条缺一不可
  report.check(
    "filter.initialStaysInsideLevel",
    a1s.length > 0 &&
      a1s.every((level) => level === "A1") &&
      Number(a1Preview) === S_IN_A1 &&
      Number(await page.locator('[data-testid="word-entries"]').getAttribute("data-total")) ===
        S_IN_A1,
    `preview=${a1Preview} expected=${S_IN_A1} levels=${[...new Set(a1s)].join(",")}`,
  );

  // 同一个 Z，等级改成「全部」才跨等级 —— 「跨不跨」由等级条件说了算
  await openFilter(page);
  await nav
    .dialog(page)
    .locator('[data-testid="filter-level"]')
    .getByRole("button", { name: "全部", exact: true })
    .click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await until(page, async () => (await rowCount(page)) > 0, { label: "s rows across levels" });
  const allS = await page.locator('[data-testid="word-entries"]').getAttribute("data-total");
  const sLevels = await page
    .locator("li[data-key]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-key").split("|")[0]));
  /*
   * 断言的是总数从 A1 涨到全库，不是「第一页混着多个等级」——
   * 词表按 A1→C1 顺序平铺，第一页本来就全是 A1 的词，拿页内等级分布
   * 判断跨没跨等级是错的（头一版就这么写错了一次）。
   */
  report.check(
    "filter.initialCrossLevelsOnlyWhenLevelIsAll",
    Number(allS) === S_IN_ALL,
    `total=${allS}（A1 单独只有 ${S_IN_A1}，全库 ${S_IN_ALL}）`,
  );

  // 复原：回到全部等级、无字母
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-reset"]').click();
  const resetPreview = await page
    .locator('[data-testid="filter-preview"]')
    .getAttribute("data-count");
  report.check("filter.resetClearsNewDimensions", Number(resetPreview) === 4955, resetPreview);
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await waitRows(page, 20);

  /* ── 3b-2b. 随机排序：打散字母序，且同一轮内稳定 ─────────── */
  /*
   * 两条都要钉：
   * 1. 真的打散了 —— 首屏第一行不再是字母序第一条；
   * 2. 同一轮内稳定 —— 翻页再翻回来、或勾一行触发重渲染，顺序不得改变。
   *    第 2 条是这次实现的要害：用 Math.random() 当排序键时它必然失败，
   *    而界面上只表现为「怎么又变了」，很难归因。
   */
  const firstPageKeys = () =>
    page.locator("li[data-key]").evaluateAll((els) => els.map((el) => el.getAttribute("data-key")));

  /*
   * 先把视图恢复到「默认等级 A1 + 无任何其他条件」，再只开随机。
   *
   * 必须是这个初始态：若带着「等级=全部」这类条件（reset 的结果就不等于
   * 默认的 A1），按钮本来就因为「有筛选」而变样，随机标签在不在都看不出来 ——
   * 底下的断言会被蒙混过去，而真实的纯随机场景仍然是坏的。
   */
  await openFilter(page);
  await nav
    .dialog(page)
    .locator('[data-testid="filter-level"]')
    .getByRole("button", { name: "A1", exact: true })
    .click();
  await nav
    .dialog(page)
    .locator('[data-testid="filter-order"]')
    .getByRole("button", { name: "A–Z" })
    .click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await waitRows(page, 20);

  const alphabeticalFirstPage = await firstPageKeys();

  report.check(
    "order.noBadgeWhenDefault",
    (await page.locator('[data-testid="filter-trigger"]').innerText()).trim() === "筛选",
    await page.locator('[data-testid="filter-trigger"]').innerText(),
  );

  // 只动「排序」，其他条件一律不碰
  await openFilter(page);
  /*
   * 排序只有 A–Z 与随机两档。
   *
   * 词频序随 rank 索引一起下线了：它当初存在的理由是「字母序不是学习顺序」，
   * 但那需要一份 62KB 的顺序表才能算对 —— 为一种看法付一次索引，
   * 而现在连档位筛选都没有了，这个理由不再成立。
   */
  const orderLabels = await nav
    .dialog(page)
    .locator('[data-testid="filter-order"]')
    .getByRole("button")
    .allInnerTexts();
  report.check(
    "order.twoOptionsOnly",
    orderLabels.length === 2 &&
      orderLabels.some((t) => t.includes("A–Z")) &&
      orderLabels.some((t) => t.includes("随机")) &&
      !orderLabels.some((t) => t.includes("词频")),
    orderLabels.join(","),
  );
  // 按名字点，不按位置：排序项增删时下标会漂，
  // 而这条用例要测的是「随机」，不是「第几个按钮」
  await nav
    .dialog(page)
    .locator('[data-testid="filter-order"]')
    .getByRole("button", { name: "随机" })
    .click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await waitRows(page, 20);

  const shuffledFirstPage = await firstPageKeys();
  report.check(
    "order.randomShuffles",
    shuffledFirstPage.length === 20 &&
      JSON.stringify(shuffledFirstPage) !== JSON.stringify(alphabeticalFirstPage),
    shuffledFirstPage.slice(0, 3).join(","),
  );
  // 乱序不增删词条：仍是 A1 这一栏
  report.check(
    "order.randomKeepsTotal",
    Number(await page.locator('[data-testid="word-entries"]').getAttribute("data-total")) === 894,
  );
  /*
   * 只开随机、不加任何筛选条件时，按钮也必须标出来。
   *
   * 这条曾经漏过：标签只在「有筛选」时拼进按钮文案，于是纯随机模式下按钮
   * 仍印「筛选」，列表看起来像坏了。这里断言文案恰好是「随机」，
   * 不带任何等级前缀 —— 一旦又走回 filtered 分支就会变红。
   */
  report.check(
    "order.showsBadgeOnTrigger",
    (await page.locator('[data-testid="filter-trigger"]').innerText()).trim() === "随机",
    await page.locator('[data-testid="filter-trigger"]').innerText(),
  );

  // 翻到第 2 页再回来：顺序必须一模一样
  await page.locator('button[aria-label="下一页"]').click();
  await page.waitForTimeout(150);
  await page.locator('button[aria-label="上一页"]').click();
  await page.waitForTimeout(150);
  report.check(
    "order.stableAcrossPaging",
    JSON.stringify(await firstPageKeys()) === JSON.stringify(shuffledFirstPage),
  );

  // 切到词性对照再切回来：面板换过显示状态，顺序不得改变。
  // 移动端顶栏没有词性对照入口（那是桌面 tablist 才有的），所以直接改 hash 切路由。
  await page.evaluate(() => {
    location.hash = "#/guide";
  });
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await waitRows(page, 20);
  report.check(
    "order.stableAcrossTabSwitch",
    JSON.stringify(await firstPageKeys()) === JSON.stringify(shuffledFirstPage),
  );

  // 复原：清空筛选把排序也带回字母序，按钮上的「随机」标记随之消失
  await openFilter(page);
  await nav.dialog(page).locator('[data-testid="filter-reset"]').click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await waitRows(page, 20);
  report.check(
    "order.resetRestoresAlphabetical",
    JSON.stringify(await firstPageKeys()) === JSON.stringify(alphabeticalFirstPage),
  );
  /*
   * 清空筛选后按钮上不能再留「随机」。
   *
   * 这里允许按钮因为等级被 reset 成「全部」而印「全部等级」，
   * 所以只断言不含「随机」—— 正好和上面那条「纯随机时必须印随机」互补：
   * 一个查漏标，一个查残留。
   */
  report.check(
    "order.resetClearsShuffleBadge",
    !(await page.locator('[data-testid="filter-trigger"]').innerText()).includes("随机"),
    await page.locator('[data-testid="filter-trigger"]').innerText(),
  );

  /* ── 3b-3. 抽屉操作条固定，不随条件列表滚出视口 ──────────── */
  await openFilter(page);
  // 抽屉是从底部滑上来的（200ms），测量要等它落位，否则读到动画中间帧
  await page.waitForTimeout(400);
  const doneBox = await page.locator('[data-testid="filter-done"]').boundingBox();
  const viewport = page.viewportSize();
  report.check(
    "filter.doneButtonStaysVisible",
    doneBox !== null && doneBox.y + doneBox.height <= viewport.height + 1,
    `y=${doneBox?.y} h=${doneBox?.height} vh=${viewport.height}`,
  );
  await page.keyboard.press("Escape");
  await waitDialogClosed(page);

  /* ── 4. 多选链路已移除：行里只有一个按钮 ─────────────────── */
  /*
   * 勾选框那一列连同浮动的批量抽屉一起删掉了。这一条守的就是「别回来」：
   * 每行恰好一个按钮（标记掌握），没有复选框、没有批量浮钮。
   */
  const singleRowButtons = await page.locator("li[data-key]").first().locator("button").count();
  report.check("list.rowHasSingleAction", singleRowButtons === 1, `buttons=${singleRowButtons}`);
  report.check("list.noSelectionCheckbox", (await page.locator('[role="checkbox"]').count()) === 0);
  report.check("list.noBulkFab", (await page.locator('[data-testid="bulk-fab"]').count()) === 0);

  /* ── 5. 分页跳转 ────────────────────────────────────────── */
  const pageJump = page.locator("#page-jump");
  await pageJump.fill("3");
  await pageJump.press("Enter");
  await page.waitForTimeout(400);
  const firstIndex = await page.locator("li[data-key]").first().getAttribute("data-row-index");
  report.check("pager.jumpsToPage", Number(firstIndex) === 41, `first=${firstIndex}`);
  await pageJump.fill("1");
  await pageJump.press("Enter");
  await waitRows(page, 20);

  /* ── 6. 搜索：跨全部等级、不服从等级筛选 ─────────────────── */
  const search = page.locator("#word-search");
  // 快捷键只在「焦点不在输入框」时生效：先点到空白处再按 /
  await page.locator("main").click({ position: { x: 4, y: 240 } });
  await page.waitForTimeout(120);
  await page.keyboard.press("/");
  await page.waitForTimeout(200);
  report.check(
    "search.slashFocusesInput",
    (await page.evaluate(() => document.activeElement?.id)) === "word-search",
  );
  // abandon 是 B2 词，默认筛选 A1：必须仍能搜到
  await search.fill("abandon");
  await until(page, async () => (await rowCount(page)) > 0, { label: "search hit" });
  const hit = await page.locator("li[data-key] a").first().innerText();
  report.check("search.crossesLevels", hit.toLowerCase().includes("abandon"), hit);
  await search.fill("");
  await waitRows(page, 20);

  /* ── 8. 已移除的功能不得留入口 ──────────────────────────── */
  report.check("gone.noReviewTab", (await page.getByRole("tab", { name: "复习" }).count()) === 0);
  report.check("gone.noQuizTab", (await page.getByRole("tab", { name: "练习" }).count()) === 0);
  report.check(
    "gone.noBottomNavOnMobile",
    (await page.locator('nav[aria-label="主导航"]').count()) === 0,
  );
  // 旧深链（复习 / 测试 / 锁屏）回落到词表，不留死页
  for (const gone of ["#/review", "#/quiz", "#/lock", "#/leech"]) {
    await page.goto(`${BASE}${gone}`, { waitUntil: "networkidle" });
    await waitMainShell(page);
    report.check(
      `gone.legacyHashFallsBack${gone}`,
      (await page.evaluate(() => location.hash)) === "#/",
      await page.evaluate(() => location.hash),
    );
  }
  await page.goto(BASE, { waitUntil: "networkidle" });
  await waitRows(page, 20);

  /*
   * ── 8. 顶栏只剩一个「关于」入口 ────────────────────────────
   *
   * 面板收成单页：数据分区（导出 / 导入 / 清空）与设置分区（每页条数 / 默认等级）
   * 都移除。这里钉住三件事，防止它们偷偷回来：
   *   1. 顶栏入口只有「关于」，没有齿轮；
   *   2. 面板里没有任何 tab 分区；
   *   3. 导出的 JSON 与「清空进度」在界面上彻底不存在。
   */
  report.check(
    "panel.singleAboutEntry",
    (await page.locator('button[aria-label="关于"]').count()) === 1 &&
      (await page.getByRole("button", { name: "打开学习面板" }).count()) === 0,
  );

  await openAbout(page);
  const dialog = nav.dialog(page);
  report.check("panel.noTabs", (await page.getByRole("tab").count()) === 0);
  const aboutText = await dialog.innerText();
  report.check("panel.keepsAbout", /关于/.test(aboutText) && /4955/.test(aboutText));
  report.check(
    "panel.noDataSection",
    (await page.getByRole("button", { name: /导出 JSON/ }).count()) === 0 &&
      (await page.getByRole("button", { name: /选择 JSON 文件/ }).count()) === 0 &&
      (await page.getByRole("button", { name: /清空进度/ }).count()) === 0 &&
      !/导入备份/.test(aboutText),
  );
  report.check(
    "panel.noSettingsSection",
    (await page.locator("#pref-page-size").count()) === 0 &&
      (await page.locator("#pref-default-level").count()) === 0 &&
      !/每页条数/.test(aboutText),
  );
  // 关于里还留着两个真正有用的动作：检查更新、打开词性对照
  report.check(
    "panel.keepsUpdateCheck",
    (await page.locator('[data-testid="check-update"]').count()) === 1,
  );
  report.check(
    "panel.keepsGuideEntry",
    (await page.getByRole("button", { name: /打开词性对照表/ }).count()) === 1,
  );
  await page.keyboard.press("Escape");
  await waitDialogClosed(page);

  /* ── 9. 词性对照：面板入口进入，返回后词表状态还在 ───────── */
  await openFilter(page);
  // 等级按钮顺序：A1 / A2 / B1 / B2 / C1 / 全部
  await nav.dialog(page).locator('[data-testid="filter-level"]').getByRole("button").nth(2).click();
  await nav.dialog(page).locator('[data-testid="filter-done"]').click();
  await waitDialogClosed(page);
  await until(
    page,
    async () =>
      (await page.locator("li[data-key]").first().getAttribute("data-key"))?.startsWith("B1|"),
    { label: "B1 applied" },
  );

  await openAbout(page);
  await page.getByRole("button", { name: /打开词性对照表/ }).click();
  await waitDialogClosed(page);
  await until(page, async () => (await page.evaluate(() => location.hash)) === "#/guide", {
    label: "guide route",
  });
  // 词性对照是懒加载模块（首屏不再包含 Markdown 解析器），渲染要等模块到位。
  // 与桌面那条（desktop.guideTabWorks）保持同一判据：等正文，不用固定 sleep。
  const mobileGuideChars = await until(
    page,
    async () => {
      const len = (await page.locator("main").innerText()).length;
      return len > 50 ? len : 0;
    },
    { label: "guide rendered" },
  );
  report.check("guide.renders", mobileGuideChars > 50, `${mobileGuideChars} chars`);

  await page.getByRole("button", { name: /返回词表/ }).click();
  await until(page, async () => (await page.evaluate(() => location.hash)) === "#/", {
    label: "back to list",
  });
  await waitRows(page, 20);
  report.check(
    "guide.backKeepsListState",
    (await page.locator("li[data-key]").first().getAttribute("data-key"))?.startsWith("B1|"),
  );

  report.errors.push(...page.__errors);
  await closePage(page);

  /* ── 10. 桌面：tablist 两根页签，直接切词性对照 ─────────────── */
  const desktop = await newPage(browser, VIEWPORTS.wide);
  await desktop.goto(BASE, { waitUntil: "networkidle" });
  await waitRows(desktop, 20);
  report.check("desktop.hasTablist", (await desktop.locator('[role="tablist"]').count()) === 1);

  await checkEntryLayout(desktop, "desktop");

  /*
   * 桌面抽屉（side=center）也必须限高：条件加到 7 组后内容 1217px，
   * 不限高会被撑出视口、上下裁掉，「确定」直接点不到。
   * 这里量的是「按钮完整落在视口内 + 能点到」，不是查样式类名。
   */
  await openFilter(desktop);
  await desktop.waitForTimeout(400);
  const dDone = await desktop.locator('[data-testid="filter-done"]').boundingBox();
  const dView = desktop.viewportSize();
  const dDialog = await desktop.locator('[role="dialog"]').boundingBox();
  report.check(
    "desktop.filterSheetFitsViewport",
    dDialog !== null &&
      dDialog.y >= 0 &&
      dDialog.y + dDialog.height <= dView.height + 1 &&
      dDone !== null &&
      dDone.y + dDone.height <= dView.height + 1,
    `dialog y=${dDialog?.y} h=${dDialog?.height} doneBottom=${dDone && dDone.y + dDone.height} vh=${dView.height}`,
  );
  await desktop.locator('[data-testid="filter-done"]').click({ timeout: 4000 });
  // Radix 关闭有 200ms 退场动画，元素不会立刻卸载
  await waitDialogClosed(desktop);
  report.check(
    "desktop.filterDoneClickable",
    (await desktop.locator('[data-testid="filter-done"]').count()) === 0,
  );
  await nav.guide(desktop).click();
  await until(desktop, async () => (await desktop.evaluate(() => location.hash)) === "#/guide", {
    label: "desktop guide route",
  });
  // 词性对照是懒挂载 + Markdown 渲染，等正文真的出来再断言（不靠固定 sleep）
  const guideChars = await until(
    desktop,
    async () => {
      const text = (await desktop.locator("main").innerText()).trim();
      return text.length > 50 ? text.length : 0;
    },
    { label: "desktop guide rendered" },
  );
  report.check("desktop.guideTabWorks", guideChars > 50, `${guideChars} chars`);
  report.errors.push(...desktop.__errors);
  await closePage(desktop);
} catch (error) {
  report.errors.push(`flow crashed: ${error.message}`);
} finally {
  await browser.close();
}

const summary = report.summary();
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);
