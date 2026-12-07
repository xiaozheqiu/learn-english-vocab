import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Info } from "lucide-react";
import { DesktopWordList } from "./DesktopWordList";
import { DesktopSentenceList } from "./DesktopSentenceList";
import { DesktopPhraseList } from "./DesktopPhraseList";
import { DesktopAboutCard } from "./DesktopAboutCard";
import { focusCurrentSearch } from "./searchFocus";
import { useTabProgress } from "@/hooks/useTabProgress";
import { keyKind } from "@/lib/masteryKey";
import { AboutSection } from "@/components/Panel/sections/AboutSection";
import { SyncIndicator } from "@/components/shared/SyncIndicator";
import type { ShellProps } from "@/components/contracts";
import { navigate, type Route } from "@/lib/route";

const GuidePage = lazy(() =>
  import("@/components/GuidePage").then((module) => ({ default: module.GuidePage })),
);

/**
 * 三根页签，只有三个**数据板块**。
 *
 * 顺序即「学什么」的顺序：先单词、再句子、再词组。词组排在短句之后而不是
 * 之前，因为它默认按等级排，而 `at home` / `because of` 这些 A1 词组
 * 本身就要先认识单词才看得懂。
 *
 * ## 词性对照不再是页签
 *
 * 它曾经是第四根（`["guide", "词性对照"]`），与三个数据板块平级 ——
 * 但它只是一张表：`n.` / `v.` / `adj.` 这些缩写是什么意思。
 *
 * 而且**只有词表用得上它**：短句那一栏根本不显示词性；词组 5564 条里只有
 * 16 条有词性，早就从表格列里撤掉了。为一个只有一类内容用得上的说明页
 * 占一根主 tab，等于让最弱的一项和三个板块争夺顶栏宽度 —— 四根页签时
 * 「词表0/894」那种带进度的标签已经开始挤。
 *
 * 入口移到「关于」面板里那个按钮（`AboutSection` 的 `onOpenGuide`），
 * 那里本来就有。`#/guide` 路由保留，旧书签仍然打开它，只是不再上主导航。
 */
const NAV: readonly [Route, string][] = [
  ["list", "词表"],
  ["sentences", "短句"],
  ["phrases", "词组"],
];

/**
 * 桌面壳。
 *
 * 与移动壳并列，不复用它的任何布局。三处是有意为之的分歧：
 *
 * 1. **左栏常驻**：搜索、等级（带各自进度）、掌握状态、排序、首字母全在左边，
 *    点一下即时生效。鼠标不需要「草稿 + 确定」—— 那套两步提交是为手指设计的，
 *    在桌面上只是多一次点击。
 * 2. **表格而不是卡片列表**：单词 / 词性 / 释义 / 词形 / 状态五列对齐，行高 40px。
 *    一屏看到 20 个词而不是 12 个，扫视靠列对齐而不是靠留白。
 * 3. **键盘是一等公民**：j/k 或 ↑↓ 移动游标、空格标记、/ 搜索、⌘F 接管站内搜索。
 *
 * 顶栏是下划线式文档导航（不是移动端那种药丸切换器）：桌面端三根页签放得下，
 * 而且贴着顶边更像「一个可以一直开着的工具站」。
 */
export function DesktopShell({
  store,
  route,
  aboutOpen,
  onAboutOpenChange,
  installPrompt,
  onInstall,
  update,
  onLogin,
  onSignOut,
}: ShellProps) {
  /**
   * 顶栏的「搜索」按钮点下去要聚焦**当前页**的搜索框。
   * 词表页与短句页各自注册，所以这里要记住当前是哪一种。
   */
  const [searchKind, setSearchKind] = useState<Route>("list");
  const progress = useTabProgress();
  /*
   * 「关于」里的分子分母必须是同一批东西。
   *
   * `store.mastered` 是词表与短句共用的 Map，直接取 `.size` 会把短句的标记
   * 也算进「已掌握 N 个」—— 而分母是词表的 4955 条，两者对不上。改按
   * key 类型分开数（`keyKind` 是唯一判断入口）。
   */
  const masteredWords = useMemo(
    () => [...store.mastered.keys()].filter((key) => keyKind(key) === "word").length,
    [store.mastered],
  );
  useEffect(() => {
    if (route === "list" || route === "sentences" || route === "phrases") setSearchKind(route);
  }, [route]);

  const jumpToSearch = useCallback(() => {
    /*
     * 说明页没有搜索框，`⌘F` 落到那里就先去词表 —— 否则按下去什么都不发生，
     * 用户会以为搜索坏了。词性对照不再占页签之后这条分支仍然保留：
     * `#/guide` 还能从「关于」面板进去，那时 searchKind 会停在上一页。
     */
    if (searchKind === "guide") {
      navigate("list");
      return;
    }
    focusCurrentSearch();
  }, [searchKind]);

  /**
   * `⌘F` / `Ctrl+F` 接管成站内搜索。
   *
   * 桌面用户按 Cmd+F 的意图是「找点什么」，而浏览器的原生查找在这类应用里
   * 几乎总是找错层（它只找已渲染的 20 行）。接管掉，把焦点送进侧栏搜索框 ——
   * 那里搜的是全库。
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return;
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      jumpToSearch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jumpToSearch]);

  return (
    <div className="desktop-shell">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-btn focus:bg-card focus:px-3 focus:py-2 focus:text-sm"
      >
        跳到主要内容
      </a>

      <header className="desktop-topbar">
        <div className="desktop-brand">
          <strong>拾词</strong>
        </div>

        <div className="desktop-nav" role="tablist" aria-label="主导航">
          {NAV.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={route === value}
              className="desktop-nav-item"
              onClick={() => navigate(value)}
            >
              {label}
              {/*
                当前板块的掌握数贴在页签右侧，取代内容区里那条独立进度。
                只在选中的页签上显示：另两页的数字此刻不可见，摆上去只是噪声。
                词性对照是说明页，没有「掌握」这个概念。
              */}
              {/*
                只印「已掌握/总数」。板块名（A1 / 短语动词 / 全部类别）在页面
                侧栏底部那块深绿卡片里已经有，tab 上再印一遍会把页签撑宽。
              */}
              {route === value && progress && progress.total > 0 && (
                <span className="desktop-nav-progress tnum" data-testid="tab-progress">
                  {progress.mastered}/{progress.total}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="desktop-topbar-spacer" />

        {/*
          这里原本还有一个「⌘F 搜索」按钮，已删除。
          它唯一的动作是把焦点送进左侧搜索框 —— 而搜索框就在左栏顶部，
          常驻可见，点它等于「点一下再去点另一个地方」。快捷键本身保留
          （见上面的 ⌘F / Ctrl+F 处理），需要键盘的人不受影响。
        */}

        <button
          type="button"
          className="desktop-icon-button"
          onClick={() => onAboutOpenChange(true)}
          aria-label="关于"
          title="关于"
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>

        {/*
          同步状态挂在顶栏右侧、绝对定位，**不参与布局**。
          以前它是插在顶栏下面的全宽横幅，一出现就把主体往下挤 24px、
          消失再弹回来 —— 一次同步一次抖动，而同步是周期性的。
          现在出现和消失都不动任何别的元素。
        */}
        <SyncIndicator
          busy={store.syncBusy}
          error={store.cloudError}
          onOpenAbout={() => onAboutOpenChange(true)}
        />
      </header>

      {store.bootTimeout && (
        <p className="desktop-banner" role="status" data-testid="top-boot-timeout">
          本机进度读取超时，先让你进来用；关掉其它标签页后刷新可恢复
        </p>
      )}
      {store.memoryMode && (
        <p className="desktop-banner" role="status">
          浏览器禁止本地存储，本次进度不会保存
        </p>
      )}
      {/*
       * `<main>` 必须存在：跳过导航链接指向它，屏读器也靠它宣布「主内容从这里开始」。
       * 它同时是两列网格（左栏 + 内容），这样页面组件里就不用重复一层定位。
       */}
      <main id="main" className="desktop-body">
        {route === "list" && <DesktopWordList store={store} />}
        {route === "sentences" && <DesktopSentenceList store={store} />}
        {route === "phrases" && <DesktopPhraseList store={store} />}
        {route === "guide" && (
          <div className="desktop-guide-scroll">
            <div className="guide-page">
              <Suspense fallback={null}>
                <GuidePage onBack={() => navigate("list")} />
              </Suspense>
            </div>
          </div>
        )}
      </main>

      <DesktopAboutCard
        open={aboutOpen}
        onOpenChange={onAboutOpenChange}
        mastered={masteredWords}
        total={store.words.length}
      >
        <AboutSection
          onOpenGuide={() => {
            onAboutOpenChange(false);
            navigate("guide");
          }}
          canInstall={Boolean(installPrompt)}
          onInstall={onInstall}
          update={update}
          cloud={store.cloud}
          cloudError={store.cloudError}
          onLogin={onLogin}
          onSignOut={onSignOut}
        />
      </DesktopAboutCard>
    </div>
  );
}
