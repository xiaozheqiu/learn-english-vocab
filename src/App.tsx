import { useCallback, useEffect, useRef, useState } from "react";
import { MobileShell } from "@/components/mobile/MobileShell";
import { DesktopShell } from "@/components/desktop/DesktopShell";
import { UpdatePrompt } from "@/components/UpdatePrompt";
import { usePwaUpdate } from "@/hooks/usePwaUpdate";
import { useVocabStore } from "@/hooks/useVocabStore";
import { loadCloudClient } from "@/lib/cloud";
import { parseRoute, routeHref, type Route } from "@/lib/route";

/**
 * 词性对照（`#/guide`）的懒加载在各自的壳里：这一页是整棵依赖树里最贵的叶子
 * （react-markdown + remark-gfm 带进 micromark / mdast-util-*，约 47KB / 16KB gz），
 * 而它是个「点进去才看」的说明页。两个壳都用 React.lazy 引它，所以首屏不含它。
 */

export default function App() {
  return <AppShell />;
}

/**
 * 壳的选择：一次判断，整棵树二选一。
 *
 * **不是在同一个布局上按宽度切样式**。移动端与桌面端是两棵不同的组件树，
 * 各自拥有完整的布局、筛选交互与行结构；它们之间只共享数据（useWordList /
 * useSentenceList）、文本组件和样式 token。
 *
 * 为什么这么做：以前是一套 DOM + 若干 `@media` 覆写，结果是桌面端那些
 * 「侧栏卡片化、44px 触控行、抽屉 + 确定」全都在，只是被放大了一遍。
 * 想在桌面端点等级立刻生效就得再给每个控件加开关，越写越像补丁堆。
 *
 * 代价与边界说清楚：
 *
 * 1. 跨过 1024px 时**整棵壳重挂**。筛选条件与页码不会丢 —— 视图对象本来就
 *    持久化在 localStorage（listView.ts / sentenceView.ts），新壳读回来的是
 *    同一份。重挂真正丢的只有当前滚动位置和键盘游标：前者因为行高完全不同
 *    本来也没法照搬，后者在换布局时没有任何意义。
 * 2. `matchMedia` 在首次渲染时同步取值，不会先画错的壳再切换。
 * 3. 判断只看宽度，不看 UA：iPad 横屏（1024）进桌面壳，这是对的 ——
 *    它有的是屏幕，不是手指不够精确。
 */
function useShell(): "mobile" | "desktop" {
  const [shell, setShell] = useState<"mobile" | "desktop">(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches
      ? "desktop"
      : "mobile",
  );

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = (event: MediaQueryListEvent) => setShell(event.matches ? "desktop" : "mobile");
    setShell(query.matches ? "desktop" : "mobile");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return shell;
}

function AppShell() {
  const store = useVocabStore();
  const shell = useShell();
  const pwaUpdate = usePwaUpdate();
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [aboutOpen, setAboutOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);
  const aboutTrigger = useRef<HTMLElement | null>(null);

  /* ── 路由 ──────────────────────────────────────────────────── */
  useEffect(() => {
    /**
     * hash 变化时更新路由，并把地址栏收敛到实际渲染的路由。
     *
     * 收敛要在这里做，不能只靠「route 变化 → effect」：
     * 同一个路由的无效 hash（`#/review` 与 `#/` 都解析成 list）
     * 不会让 route 变化，effect 也就不跑，地址栏会一直留着失效值。
     */
    const onHash = () => {
      const parsed = parseRoute(window.location.hash);
      setRoute(parsed);
      const canonical = routeHref(parsed);
      if (window.location.hash && window.location.hash !== canonical) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}${canonical}`,
        );
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  /**
   * 地址栏收敛。
   *
   * 必须在**首次渲染时同步跑一次**，不能只依赖 effect：
   * 直接打开 `#/nonsense` 时 `parseRoute` 回落成 list，而 effect 的依赖
   * （route）在后续渲染里没变化，于是不会重跑 —— 表现为地址栏一直停在旧值。
   * 用 replaceState 而不是 location.replace：后者会整页重载。
   */
  const canonicaliseHash = useCallback(() => {
    const raw = window.location.hash;
    const canonical = routeHref(route);
    if (!raw || raw === canonical) return;
    if (parseRoute(raw) !== route) return;
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}${canonical}`,
    );
  }, [route]);

  useEffect(() => {
    canonicaliseHash();
  }, [canonicaliseHash]);

  /* ── PWA 安装 ──────────────────────────────────────────────── */
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      const typed = event as Event & { prompt?: () => Promise<void> };
      if (typed.prompt) setInstallPrompt({ prompt: () => typed.prompt!() });
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  }, [installPrompt]);

  /**
   * 登录。
   *
   * 登录期间界面要能看出「在干活」：状态先置 syncing，再走 认证 → 同步。
   * 模块在打开关于面板时就已经预取（见下），这里通常直接命中缓存。
   */
  const handleLogin = useCallback(
    async (password: string): Promise<string | null> => {
      const mod = await loadCloudClient();
      const error = await mod.signInWithPassword(password);
      if (error) return error;
      /*
       * 登录成功立刻触发双向同步（拉云端 + 回写本地差异）。
       *
       * `force`：这是用户明确要的结果，不能被「刚同步过、没待推」那道静默闸挡住 ——
       * 否则登录完看到的是上一轮的结论，而此刻云端多了一整份别人的进度。
       */
      await store.syncCloud({ force: true });
      return null;
    },
    [store],
  );

  /**
   * 退出登录。
   *
   * 退出后不调用 syncCloud：那会把「已登出」当成一次同步失败去试，
   * 而 syncCloud 在没有 session 时会自己回到 signedOut，不必多打一次网络。
   */
  const handleSignOut = useCallback(() => {
    void loadCloudClient().then((mod) => mod.signOut());
  }, []);

  /**
   * 面板一打开就预取云端模块（210KB 的 supabase-js）。
   *
   * 用户点开「关于」的下一步十有八九是输密码登录，趁他们读那几行说明的工夫
   * 把模块下载完，登录时就不用再等一次串行下载。
   */
  const onAboutOpenChange = useCallback((open: boolean) => {
    setAboutOpen(open);
    if (open) void loadCloudClient();
    else window.setTimeout(() => aboutTrigger.current?.focus(), 0);
  }, []);

  /* ── 早期返回：正在读本机进度 ──────────────────────────────── */
  if (!store.ready) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-paper" role="status">
        <span className="text-[13px] text-ink-mute">正在读取本机进度…</span>
      </div>
    );
  }

  const shellProps = {
    store,
    route,
    aboutOpen,
    onAboutOpenChange,
    installPrompt,
    onInstall: install,
    update: pwaUpdate,
    onLogin: handleLogin,
    onSignOut: handleSignOut,
  };

  return (
    <>
      {shell === "desktop" ? <DesktopShell {...shellProps} /> : <MobileShell {...shellProps} />}
      <UpdatePrompt update={pwaUpdate} />
    </>
  );
}
