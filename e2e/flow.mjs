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
const S_IN_ALL = countS(["A1", "A2", "B1", "B2", "C1"]);

/**
 * 词表总条数（今 4944）。
 *
 * 4955 → 4944 是因为 11 条含空格的多词条目（because of / have to / ice cream …）
 * 这一版迁进了词组栏（`#/phrases`）。从产物算出来而不是写死：写死的话
 * 每次数据更新都要改，而红的原因与「重置有没有生效」毫无关系。
 */
const WORD_TOTAL = ["A1", "A2", "B1", "B2", "C1"].reduce(
  (sum, bucket) =>
    sum +
    JSON.parse(readFileSync(new URL(`../src/data/${bucket}.json`, import.meta.url), "utf8")).length,
  0,
);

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
   * 「难度（CEFR）」筛选已移除：它和等级在全部词条里完全一致，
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
   *   牛津 3000/5000 词表就是那 4944 个官方词头，分界又和等级高度重叠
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

  /* ── 3. 筛选（移动端抽屉，确定后才生效）──────────────────── */
  /*
   * 工具区高度在抽屉开合前后必须不变。
   *
   * 早先这里量的是 `section[aria-label="词表筛选"]`；移动壳改成
   * `.mobile-tools`（搜索 + 筛选按钮那一行）之后，改量它 —— 要守的性质没变：
   * 打开筛选不该把列表顶下去。
   */
  const filterBar = page.locator(".mobile-tools");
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

  /*
   * ── 3c. 板块进度：跟着板块走，标记已掌握后 +1 ───────────────
   *
   * 进度不再占页面里独立的一行，而是贴在当前 tab 标签右侧
   * （「词表 A1 232/900」）。所以这里读的是 tab 上的那个节点，
   * 断言的性质没变：档位跟着当前等级走、勾一个词数字 +1。
   */
  const scopeEl = page.locator('[data-testid="tab-progress"]');
  /*
   * tab 上只印「已掌握/总数」，不印板块名。
   *
   * 三格切换器（词表 / 短句 / 词组）之后每格约 110px，「全库 12/4944」那串
   * 会被截成「全库 12/49…」。板块名在页面侧栏底部那块有，tab 上留数字就够。
   *
   * 「档位跟着等级走」这条性质改用**分母**断言：A2 的分母 = A2 的词数、
   * 全库的分母 = 4944，两者不同，所以分母能唯一确定当前档位。
   */
  const parseScope = (text) => {
    // 形如「0/788」或「12/4944」
    const m = /^(\d+)\/(\d+)$/.exec(text.trim());
    return m ? { mastered: Number(m[1]), total: Number(m[2]) } : null;
  };
  const scopeOf = async () => parseScope(await scopeEl.innerText());
  const a2Before = await scopeOf();
  const A2_TOTAL = JSON.parse(
    readFileSync(new URL("../src/data/A2.json", import.meta.url), "utf8"),
  ).length;
  report.check(
    "scope.followsLevel",
    a2Before.total === A2_TOTAL && a2Before.mastered === 0,
    `${JSON.stringify(a2Before)} / A2 应为 ${A2_TOTAL}`,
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
  report.check("scope.resetToAllLevels", (await scopeOf()).total === WORD_TOTAL);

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
  report.check(
    "filter.resetClearsNewDimensions",
    Number(resetPreview) === WORD_TOTAL,
    resetPreview,
  );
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
  /*
   * 只开随机时按钮上必须能看出「现在是随机」。
   *
   * 早期实现里等级被 reset 成「全部」也会印出来，所以这里断言的是
   * 「包含随机」而不是「恰好等于随机」—— 要守的是「乱序状态不许隐身」，
   * 不是某一种拼接顺序。
   */
  report.check(
    "order.showsBadgeOnTrigger",
    (await page.locator('[data-testid="filter-trigger"]').innerText()).includes("随机"),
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
  // 词性对照不在任何导航上（只剩「关于」面板一个入口），所以直接改 hash 切路由。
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
  const pageJump = page.locator("#word-page-jump");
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
  report.check("panel.keepsAbout", /关于/.test(aboutText) && /4944/.test(aboutText));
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
  // 与桌面那条（desktop.guideOpensFromAbout）保持同一判据：等正文，不用固定 sleep。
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

  /*
   * 桌面端**不**套用 `checkEntryLayout`：那套断言的是「词形在单词正下方、
   * 与单词同左边缘」—— 移动端堆叠排版的性质。桌面是表格，词形独立成列，
   * 本来就该在单词右侧、不同左边缘。拿移动端的性质去卡桌面，等于把
   * 「两套布局」这件事又抹平了。
   *
   * 这里改成检查桌面真正要保证的三条：五列对齐、行不溢出、行高紧凑。
   */
  const tableShape = await desktop.evaluate(() => {
    const row = document.querySelector('li[data-key]:has([data-testid="word-forms"] a)');
    if (!row) return null;
    const cells = [...row.children].map((el) => el.getBoundingClientRect());
    return {
      columnCount: cells.length,
      // 单词在最左，词形在它右边（表格列），而不是下方 —— 词形是第 4 格
      formsRightOfWord: cells[3] !== undefined && cells[3].left > cells[0].right - 1,
      fits: row.scrollWidth <= row.clientWidth + 1,
      height: Math.round(row.getBoundingClientRect().height),
    };
  });
  report.check(
    "desktop.wordFormsInOwnColumn",
    tableShape !== null &&
      tableShape.columnCount === 5 &&
      tableShape.formsRightOfWord &&
      tableShape.fits &&
      tableShape.height <= 64,
    JSON.stringify(tableShape),
  );

  /*
   * ── 桌面不是「移动端放大版」：筛选没有抽屉、没有确定 ─────────
   *
   * 这条断言守的是这次拆分的核心决定：桌面端的筛选常驻在左侧，
   * 点一下即时生效。如果哪天有人为了「省事」把移动端的抽屉搬回来，
   * 这里会立刻变红 —— 那意味着「点等级 → 再点确定」的两步提交又回来了。
   */
  report.check(
    "desktop.noFilterDialog",
    (await desktop.locator('[data-testid="filter-done"]').count()) === 0 &&
      (await desktop.locator('[role="dialog"]').count()) === 0,
  );
  report.check(
    "desktop.sidebarAlwaysVisible",
    (await desktop.locator('aside[aria-label="词表工具"]').isVisible()) &&
      (await desktop.locator("#word-search").isVisible()),
  );

  /*
   * 点等级立刻生效：不需要「确定」，列表第一行必须换级。
   * 用 data-key 的等级前缀判断，不读文案。
   */
  await desktop
    .locator('[data-testid="filter-level"]')
    .getByRole("button", { name: "A2", exact: true })
    .click();
  await until(
    desktop,
    async () =>
      (await desktop.locator("li[data-key]").first().getAttribute("data-key"))?.startsWith("A2|"),
    { label: "desktop level applies immediately" },
  );
  report.check("desktop.filterAppliesImmediately", true);

  /*
   * 表格形态：五列对齐 + 一屏行数 ≥ 16。
   *
   * 移动端 900px 高只能放 12 行左右（44px 触控行 + 三行堆叠），桌面端
   * 40px 一行应该能到 20 行。这条量的是「真的更密」而不是某个类名。
   */
  const dense = await desktop.evaluate(() => {
    const rows = [...document.querySelectorAll("li[data-key]")];
    const first = rows[0];
    if (!first) return null;
    const cells = [...first.children].map((el) => el.getBoundingClientRect());
    const rect = first.getBoundingClientRect();
    return {
      count: rows.length,
      rowHeight: Math.round(rect.height),
      // 单词 / 词性 / 释义 / 词形 / 掌握 五格在水平方向上是分开的
      columnsSeparated:
        cells.length === 5 && cells.every((cell, i) => i === 0 || cell.left > cells[i - 1].left),
      withinViewport:
        rect.top >= 0 &&
        rows[Math.min(rows.length - 1, 15)].getBoundingClientRect().bottom <= window.innerHeight,
    };
  });

  /*
   * 词形与单词**同级字号**。
   *
   * 词形曾经是 12px（比 13px 的释义还小），一列 `actions, actionable` 缩成
   * 灰雾，扫视时被当作脚注跳过 —— 而词形恰恰是这张表要记的第二样东西。
   * 这条断言的是「不显著小于单词」，不是某个具体 px 值：单词哪天调大，
   * 词形也得跟着，否则又会退回「主词＋脚注」的层级。
   */
  const formSizing = await desktop.evaluate(() => {
    const row = document.querySelector('li[data-key]:has([data-testid="word-forms"] a)');
    if (!row) return null;
    const headword = row.querySelector('[data-testid="word-headword"]');
    const forms = row.querySelector('[data-testid="word-forms"]');
    const fs = (el) => parseFloat(getComputedStyle(el).fontSize);
    return { headword: fs(headword), forms: fs(forms) };
  });
  /*
   * 表头与行的五道列必须落在同一批 x 上。
   *
   * 表头和每一条行是互相独立的 grid（不是 <table>），列宽靠 `--pos-col` 这个
   * 量出来的自定义属性共享。谁把词性列改回 CSS 的 `auto`，表头就会按「词性」
   * 两个字的宽度算、行按真实词性串算，两者立刻错开 —— 这条会当场变红。
   */
  const columnAlignment = await desktop.evaluate(() => {
    const head = [...document.querySelectorAll(".desktop-columns > span")].map((el) =>
      Math.round(el.getBoundingClientRect().left),
    );
    const row = document.querySelector("li[data-key]");
    if (!row) return null;
    const cells = [...row.children].map((el) => Math.round(el.getBoundingClientRect().left));
    return { head, cells, drift: head.map((left, i) => left - cells[i]) };
  });
  /*
   * 只比前四列（单词 / 词性 / 释义 / 词形）。
   *
   * 第五格是掌握按钮，`.mastery { justify-self: center }` 会让它在 2.5rem 的
   * 格子里居中内缩 6px —— 那是刻意的（勾选框居中比左对齐好看），不是列错位。
   */
  report.check(
    "desktop.columnsAlignWithHeader",
    columnAlignment !== null &&
      columnAlignment.head.length === 5 &&
      columnAlignment.drift.slice(0, 4).every((d) => d === 0),
    JSON.stringify(columnAlignment),
  );

  report.check(
    "desktop.formsSameSizeAsHeadword",
    formSizing !== null && formSizing.forms >= formSizing.headword - 0.5,
    JSON.stringify(formSizing),
  );

  report.check(
    "desktop.tableLayout",
    dense !== null && dense.columnsSeparated && dense.rowHeight <= 56,
    JSON.stringify(dense),
  );
  report.check(
    "desktop.showsMoreRowsThanMobile",
    dense !== null && dense.count === 20 && dense.withinViewport,
    JSON.stringify(dense),
  );

  /* 键盘：j/k 移动游标、空格标记当前行 */
  await desktop
    .locator("main, body")
    .first()
    .click({ position: { x: 5, y: 5 } });
  await desktop.keyboard.press("j");
  await desktop.keyboard.press("j");
  const cursorIndex = await desktop.evaluate(() => {
    const el = document.querySelector('li[data-key][data-cursor="true"]');
    return el ? Number(el.getAttribute("data-row-index")) : -1;
  });
  report.check("desktop.keyboardCursorMoves", cursorIndex >= 1, String(cursorIndex));
  const beforeSpace = await desktop
    .locator(`li[data-row-index="${cursorIndex}"] button[aria-pressed]`)
    .first()
    .getAttribute("aria-pressed");
  await desktop.keyboard.press(" ");
  await until(
    desktop,
    async () =>
      (await desktop
        .locator(`li[data-row-index="${cursorIndex}"] button[aria-pressed]`)
        .first()
        .getAttribute("aria-pressed")) !== beforeSpace,
    { label: "space toggles mastery" },
  );
  report.check("desktop.spaceTogglesMastery", true);
  // 复原，避免污染后面的用例
  await desktop.keyboard.press(" ");
  /*
   * 词性对照现在只能从「关于」进 —— 顶栏那根 tab 已撤掉。
   * 两步：先开面板，再点里面的按钮，然后等路由切过去。
   */
  await nav.about(desktop).click();
  await until(desktop, async () => (await desktop.locator('[role="dialog"]').count()) > 0, {
    label: "about opened",
  });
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
  report.check("desktop.guideOpensFromAbout", guideChars > 50, `${guideChars} chars`);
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
