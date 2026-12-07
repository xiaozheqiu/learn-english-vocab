import { lazy, Suspense, useMemo } from "react";
import { BookA, Info, Layers, Quote } from "lucide-react";
import { MobileWordList } from "./MobileWordList";
import { MobileSentenceList } from "./MobileSentenceList";
import { MobilePhraseList } from "./MobilePhraseList";
import { MobileAboutSheet } from "./MobileAboutSheet";
import { PageSlot } from "@/components/shared/PageSlot";
import { AboutSection } from "@/components/Panel/sections/AboutSection";
import { SyncIndicator } from "@/components/shared/SyncIndicator";
import type { ShellProps } from "@/components/contracts";
import { navigate, type Route } from "@/lib/route";
import { useTabProgress } from "@/hooks/useTabProgress";
import { keyKind } from "@/lib/masteryKey";
import { cn } from "@/lib/utils";

const GuidePage = lazy(() =>
  import("@/components/GuidePage").then((module) => ({ default: module.GuidePage })),
);

/**
 * 顶栏标题。
 *
 * `guide` 仍在这里，但**不是板块** —— 它只从「关于」面板进得去，
 * 进去之后标题栏要显示「词性对照」，否则顶上会空一格。
 * 它不是切换器上的一格，见下方 `mobile-switch` 的注释。
 */
const ROUTE_TITLES: Record<Route, string> = {
  list: "词表",
  sentences: "短句",
  phrases: "词组",
  guide: "词性对照",
};

/**
 * 移动壳。
 *
 * 这里没有任何 `isDesktop` 分支 —— 桌面的所有取舍（侧栏、表格、键盘）
 * 都在 DesktopShell 里，两棵树除了共享数据与文本组件之外不共享布局。
 *
 * 结构固定为「顶栏 + 主板块切换器 + 主体 + 底部分页」，主体内部自己滚动：
 * 顶栏和底栏永远在，这是手指最需要稳定可达的两块。
 */
export function MobileShell({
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
  const progress = useTabProgress();
  /* 分子分母必须是同一批东西：词表的「已掌握」不该把短句的标记算进去 */
  const masteredWords = useMemo(
    () => [...store.mastered.keys()].filter((key) => keyKind(key) === "word").length,
    [store.mastered],
  );

  const aboutContent = useMemo(
    () => (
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
    ),
    [
      installPrompt,
      onAboutOpenChange,
      onInstall,
      onLogin,
      onSignOut,
      store.cloud,
      store.cloudError,
      update,
    ],
  );

  return (
    <div className="mobile-shell">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-btn focus:bg-card focus:px-3 focus:py-2 focus:text-sm"
      >
        跳到主要内容
      </a>

      <header className="mobile-topbar">
        <div className="mobile-topbar-row">
          <h1 className="mobile-title">{ROUTE_TITLES[route]}</h1>
          <button
            type="button"
            className="mobile-icon-button"
            onClick={() => onAboutOpenChange(true)}
            aria-label="关于"
            title="关于"
          >
            <Info className="h-4 w-4" aria-hidden="true" />
          </button>

          {/*
            同步状态绝对定位在标题行右侧 —— 它不占高度。
            以前这里是 `.mobile-banner`（顶栏下方一条全宽横条），一出现就把
            切换器和列表往下推，消失再弹回来；手机上那一下抖动比桌面更明显，
            因为整个内容区只有 844px 高。
          */}
          <SyncIndicator
            busy={store.syncBusy}
            error={store.cloudError}
            onOpenAbout={() => onAboutOpenChange(true)}
          />
        </div>

        {store.bootTimeout && (
          <p className="mobile-banner" role="status" data-testid="top-boot-timeout">
            本机进度读取超时，先让你进来用；关掉其它标签页后刷新可恢复
          </p>
        )}
        {store.memoryMode && (
          <p className="mobile-banner" role="status">
            浏览器禁止本地存储，本次进度不会保存
          </p>
        )}
      </header>

      {/* 移动端顶栏放不下三根页签，用这条窄切换器进短句 */}
      <nav className="mobile-switch" aria-label="主板块" data-testid="primary-switch">
        <div className="mobile-switch-track">
          {(
            [
              ["list", "词表", BookA],
              ["sentences", "短句", Quote],
              ["phrases", "词组", Layers],
            ] as const
          ).map(([target, label, Icon]) => {
            /*
             * 词性对照不是板块，是词表的从属说明页 —— 从「关于」面板进去时
             * 切换器仍高亮「词表」，不然三格全灭会像断线。
             *
             * 它也**不占一格**：那三个位置留给三个数据板块。词性对照只在
             * 词表里出现（短句不显示词性、词组 5564 条里只有 16 条有），
             * 单独占一格等于让最弱的一项和三个板块平起平坐。
             */
            const current = route === "guide" ? "list" : route;
            return (
              <button
                key={target}
                type="button"
                className={cn("mobile-switch-item")}
                onClick={() => navigate(target)}
                aria-current={current === target ? "page" : undefined}
              >
                <Icon aria-hidden="true" />
                <span className="mobile-switch-label">{label}</span>
                {/*
                  「A1 232/900」贴在 tab 右侧，取代页面里那一行独立进度条。
                  只在当前 tab 上显示 —— 另一页的数字此刻不可见，摆上去只是噪声。
                */}
                {/*
                  进度只显示「已掌握/总数」，不显示板块名。
                  三格之后每格约 110px，「词组 全部类别 0/5564」那种串会被
                  截成「全部类别 0/5…」，读起来像坏掉。板块名在页面里本来就有
                  （侧栏底部那块），tab 上需要的只是「这一栏做到哪了」。
                */}
                {current === target && progress && progress.total > 0 && (
                  <span className="mobile-switch-progress tnum" data-testid="tab-progress">
                    {progress.mastered}/{progress.total}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <main id="main" className="min-h-0">
        <div className="page-stack h-full">
          {/*
            三页常驻叠放：切回去时滚动位置还在，短句也不会重闪一次「正在载入」。
            首屏只挂词表 —— 短句要按分片拉数据、词性对照要解析 Markdown，
            都没必要为了一个可能永远不点开的板块先付成本（PageSlot 首次激活才挂载）。
          */}
          <PageSlot active={route === "list"} className="h-full">
            <MobileWordList store={store} active={route === "list"} />
          </PageSlot>
          <PageSlot active={route === "sentences"} className="h-full">
            <MobileSentenceList store={store} active={route === "sentences"} />
          </PageSlot>
          <PageSlot active={route === "phrases"} className="h-full">
            <MobilePhraseList store={store} active={route === "phrases"} />
          </PageSlot>
          <PageSlot
            active={route === "guide"}
            className="h-full overflow-y-auto overscroll-contain"
          >
            <div className="guide-page">
              <Suspense fallback={null}>
                <GuidePage onBack={() => navigate("list")} />
              </Suspense>
            </div>
          </PageSlot>
        </div>
      </main>

      <MobileAboutSheet
        open={aboutOpen}
        onOpenChange={onAboutOpenChange}
        mastered={masteredWords}
        total={store.words.length}
      >
        {aboutContent}
      </MobileAboutSheet>
    </div>
  );
}
