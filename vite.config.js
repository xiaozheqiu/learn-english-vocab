import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const pkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));

/**
 * 构建标识，注入到前端用于「关于」页展示。
 *
 * 只靠手写的 APP_VERSION 无法回答「手机上是不是最新版」—— 版本号常年不动，
 * 而代码天天变。所以额外注入：
 *   - BUILD_SHA：CI 里是 GITHUB_SHA 前 7 位，本地是 "dev"
 *   - BUILD_TIME：构建时刻（UTC ISO，界面按本地时区显示）
 *   - BUILD_FINGERPRINT：版本 + 提交 + 依赖声明的短哈希，
 *     同一次提交重复构建稳定，改依赖会变。
 */
function buildInfo(command) {
  const sha = (process.env.GITHUB_SHA ?? "").slice(0, 7) || "dev";
  const builtAt = new Date().toISOString();
  const fingerprint = createHash("sha256")
    .update(`${pkg.version}|${sha}|${pkg.dependencies ? JSON.stringify(pkg.dependencies) : ""}`)
    .digest("hex")
    .slice(0, 7);
  return { sha, builtAt, fingerprint, mode: command };
}

// 部署在 https://xiaozheqiu.github.io/learn-english-vocab/
// 本地 vite dev 用 "/"，build 时用仓库子路径
export default defineConfig(({ command, isPreview }) => {
  const info = buildInfo(command);
  return {
    /*
     * base 只在 dev 是 "/"，build 与 preview 都是仓库子路径。
     *
     * preview 必须跟着 build 走：产物里的 index.html 已经把
     * /learn-english-vocab/assets/* 写死，而 preview 若按 "/" 提供服务，
     * 每个 JS/CSS 请求都会落到 SPA fallback 上拿到 index.html（text/html），
     * 页面白屏。这个参数原来只判 command === "build"，于是 `npm run preview`
     * 长期打不开 —— 想检查产物效果的人只能绕开它。
     */
    base: command === "build" || isPreview ? "/learn-english-vocab/" : "/",
    resolve: { alias: { "@": path.resolve(rootDir, "src") } },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_SHA__: JSON.stringify(info.sha),
      __BUILD_TIME__: JSON.stringify(info.builtAt),
      __BUILD_FINGERPRINT__: JSON.stringify(info.fingerprint),
    },
    // 局域网可访问：手机 / 平板用同一 Wi-Fi 打开终端里打印的 Network 地址即可。
    // host: true 会让 Vite 把本机所有网卡 IP 打出来，不再只有 localhost。
    server: { host: true, port: 5173, strictPort: true },
    preview: { host: true, port: 4173, strictPort: true },
    plugins: [
      react(),
      VitePWA({
        /**
         * autoUpdate：新版装好即接管，页面自动重载 —— 强制更新，没有「稍后」。
         *
         * 这个项目的更新是数据契约级别的（裁字段、改主键、改搜索口径），
         * 让用户留在旧壳上有实际后果；而「提示 → 用户点确认」那条链路已经
         * 被证明可以被无限推掉。所以选择物理上不留旧版。
         *
         * 插件在此模式下会自动置 workbox.skipWaiting = true 与
         * clientsClaim = true（见 vite-plugin-pwa 的 registerType === "autoUpdate"
         * 分支，只在 injectRegister 为 auto/null 时生效 —— 这里不覆盖它），
         * 客户端注册代码则在 activated 且 isUpdate 时直接 location.reload()。
         */
        registerType: "autoUpdate",
        devOptions: { enabled: false },
        includeAssets: ["icons/favicon-32.png", "icons/apple-touch-icon.png"],
        manifest: {
          name: "背单词 · Oxford 5000",
          short_name: "背单词",
          description:
            "Oxford 5000 分级词表（4955 词）与 39701 条中英对照短句，标记已掌握，离线可用。",
          lang: "zh-CN",
          start_url: ".",
          scope: ".",
          display: "standalone",
          background_color: "#F2F5F1",
          theme_color: "#0E7C5A",
          icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
            {
              src: "icons/icon-maskable-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          /*
           * 全部产物都进预缓存（含 5 个等级的词表分包与词组那一份），
           * 装一次之后离线可用。
           *
           * **短句分片排除在外。** 它们 30 片、4.5MB（gzip 后约 1MB），
           * 全塞进预缓存会把「装一次」的成本从 2.4MB 抬到 5.8MB —— 而用户
           * 一次只看一两个来源组（「今天练点餐」），没有必要为了一个可能
           * 永远不点开的组先付这份流量。
           *
           * 代价要说清楚：**短句页第一次打开、或切到没看过的组时需要联网**。
           * 看过的组由下面的 runtimeCaching 缓存住，之后离线可用。
           * 词表与词组那两条路完全不受影响 —— 它们仍然是「装一次全离线」。
           *
           * 词组不排除（309KB / gzip 94KB）：它只有一份，而且词组页点进去
           * 就要看全部，不存在「只看其中一片」的情形 —— 这与短句按主题分片
           * 的用法根本不同。
           */
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,json}"],
          /*
           * 必须按**产物文件名**排除，不能按源码路径：分片进了 dist/assets/
           * 之后叫 `conv-1-Vg4XlkdC.js`，`**\/sentences/*.js` 一条都匹配不到
           * （实测预缓存仍是 49 项 5.8MB）。glob 里写组分名前缀才拦得住。
           */
          globIgnores: [
            "**/assets/eslfast-*.js",
            "**/assets/conv-*.js",
            "**/assets/reading-*.js",
            "**/assets/talk-*.js",
            "**/assets/e900-*.js",
            "**/assets/collins-*.js",
            "**/assets/pmp-*.js",
          ],
          /*
           * 短句分片的运行时缓存：StaleWhileRevalidate。
           *
           * 选它而不是 CacheFirst：分片文件名带内容哈希，内容变了文件名就变了，
           * 所以不存在「拿到旧内容」的问题；SWR 让命中缓存时立刻返回、
           * 同时在后台更新，切组时不会因为一次网络往返卡住。
           */
          runtimeCaching: [
            {
              urlPattern:
                /\/assets\/(eslfast|conv|reading|talk|e900|collins|pmp)-[^/]*\.js$/,
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "sentence-chunks",
                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
          ],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          navigateFallback: "index.html",
          cleanupOutdatedCaches: true,
          /**
           * 两项都显式写出来（autoUpdate 下插件默认也会加，但依赖默认值太脆）：
           * - skipWaiting：新 SW 装好立刻进 activated，不停在 waiting
           * - clientsClaim：激活后立即接管现有页面，不用等用户关掉重开
           *
           * 两者合起来才是「强制更新」：旧壳没有机会继续跑。代价是刷新是
           * 无预告的 —— 首屏刚渲染完也可能撞上一次重载，所以词表视图状态
           * 持久化在 localStorage，刷新后筛选、页码、滚动位置都还原。
           */
          skipWaiting: true,
          clientsClaim: true,
        },
      }),
    ],
    build: {
      outDir: "dist",
      rollupOptions: {
        output: {
          /**
           * 只把真正的 react / react-dom 收进 "react" 分包。
           *
           * 原来是 `id.includes("node_modules/react")` —— 子串匹配把 react-markdown
           * 及其依赖（micromark、mdast-util-*、hast-util-to-jsx-runtime、remark-gfm）
           * 全部算成 "react"，而这个 chunk 由 index.html 的 modulepreload 首屏必拉。
           * 结果：首屏白下载、白编译约 40KB gz 的 Markdown 解析器，只为「词性对照」
           * 那一页服务。词性对照本身已改成懒加载（见 App.tsx），两边配合才成立。
           */
          manualChunks(id) {
            if (/node_modules[\\/]react(-dom)?[\\/]/.test(id)) return "react";
          },
        },
      },
    },
    test: {
      environment: "node",
      include: ["src/**/*.test.ts"],
    },
  };
});
