/**
 * 数据状态 + 写入编排（§6 hooks/useVocabStore.ts）
 *
 * 单一事实来源：词表页的 mastered / prefs 都从这里读。
 * 写入先落内存（乐观更新），再落 IndexedDB；失败只记录不阻塞 UI。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  consumeBlockedFlag,
  isMemoryMode,
  loadSnapshot,
  migrateLegacy,
  migrateMasteryKeys,
  migrateSentenceKeys,
  pendingMigrations,
  probeStorage,
  saveMastery,
  savePrefs as dbSavePrefs,
} from "@/lib/db";
import { buildSentenceUnitIndex } from "@/lib/sentences";
import {
  cachedAll,
  isLoaded,
  loadAll,
  loadFamilies,
  loadLevel,
  type WordFamily,
} from "@/lib/words";
import { buildBucketMapFromWords } from "@/lib/masteryKey";
import {
  cloudEnabled,
  loadCloudClient,
  mergeMastery,
  normalizeRemoteKeys,
  sameMastery,
  type CloudState,
} from "@/lib/cloud";
import { clearPending, enqueuePending, pendingCount, readPending } from "@/lib/pendingPush";
import { decideSync } from "@/lib/syncPolicy";
import {
  BUCKETS,
  DEFAULT_PREFS,
  LEGACY_MASTERED_KEY,
  LEVELS,
  type Bucket,
  type LevelFilter,
  type Prefs,
  type Word,
} from "@/lib/types";

export interface SyncOptions {
  /**
   * 绕过「没待推就不拉」与静默窗口。
   *
   * 用于用户明确要求对齐的时刻：登录成功、点开关于想确认状态。
   */
  force?: boolean;
}

/**
 * 顶栏转圈的延时。
 *
 * 400ms 是「快到这个程度就不值得告知」的分界线：本地到 Supabase 通常在
 * 200~600ms，一半以上的同步会在这个阈值内结束、根本不亮灯。慢网络下拖过
 * 400ms 的，用户确实需要知道它在干活，那时才出现 —— 而它是绝对定位的，
 * 出现不挤动任何东西。
 */
const SYNC_INDICATOR_DELAY = 400;
/** 失败的统一说法：只对「多设备」负责，不吓唬用户，也不甩技术细节。 */
const SYNC_FAILED_MESSAGE = "同步失败，本地进度未受影响";

export interface VocabStore {
  ready: boolean;
  words: Word[];
  /** key → 标记「已掌握」的时间（epoch ms） */
  mastered: Map<string, number>;
  prefs: Prefs;
  memoryMode: boolean;
  /** 启动超时：本机进度没读完就进了主界面 */
  bootTimeout: boolean;
  loadError: string;
  loadingWords: boolean;
  /** 云端同步状态；未配置环境变量时恒为 disabled */
  cloud: CloudState;

  ensureLevels: (target: LevelFilter) => Promise<void>;
  /** 载入某个板块的词族（幂等） */
  ensureFamilies: (target: LevelFilter) => Promise<void>;
  /** 已载入的词族：单词 → 词形集合。没载入时为空 Map */
  families: ReadonlyMap<string, WordFamily>;
  /**
   * 有词族请求在飞。
   *
   * 只用来把「正在载入词形…」和「这个词真的没有其他词形」分开 ——
   * 两者在界面上都表现为「面板里没有词形」，但一句是等待、一句是结论，
   * 混在一起会让用户以为点坏了。
   */
  familiesLoading: boolean;
  toggleMastery: (keys: readonly string[], mastered: boolean) => Promise<void>;
  setPrefs: (patch: Partial<Prefs>) => Promise<void>;
  /**
   * 手动再对齐一次（关于页的按钮）；登录态变化后也用它。
   *
   * `force` 绕过静默窗口与「没待推就不拉」这两道闸 —— 登录成功、
   * 用户明确要求对齐时，不该被「刚同步过」挡掉。
   */
  syncCloud: (options?: SyncOptions) => Promise<void>;
  /** 云端同步失败的原因，成功或未启用时为空串 */
  cloudError: string;
  /**
   * 顶栏那个转圈要不要亮。
   *
   * 与 `cloud` 分开：`cloud` 是机器状态（`syncing` 立刻置位，给「关于」面板
   * 读），而这个布尔值带 400ms 延时，短同步在用户眼里等于没发生。
   */
  syncBusy: boolean;
}

export function useVocabStore(): VocabStore {
  const [ready, setReady] = useState(false);
  const [words, setWords] = useState<Word[]>([]);
  const [mastered, setMastered] = useState<Map<string, number>>(new Map());
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [memoryMode, setMemoryMode] = useState(isMemoryMode);
  const [loadError, setLoadError] = useState("");
  const [loadingWords, setLoadingWords] = useState(true);
  /**
   * 词族：单词 → { i, d }。
   *
   * 初值空 Map 而不是从模块缓存同步读：这一点与释义 / 易混词不同 ——
   * 后两者的载入是「一次筛选动作」的结果，重新挂载时该原样还在；词族只在
   * 展开某一行的瞬间载入，重新挂载时卡片是收起的，没有东西要立刻显示。
   */
  const [families, setFamilies] = useState<ReadonlyMap<string, WordFamily>>(new Map());
  /**
   * 词族的最新一份。
   *
   * ensureFamilies 合并时要读「已经有什么」，但它不该把 families 放进依赖数组：
   * 那样每合并一次就换一次回调身份，行组件全部失效 —— 而它本来就只在点击时调一次。
   */
  const familiesRef = useRef<ReadonlyMap<string, WordFamily>>(new Map());
  const [familiesLoading, setFamiliesLoading] = useState(false);
  /**
   * 已经载过词族的板块。
   *
   * 与 familyCache 在 lib/words.ts 里那份是两层：那层是「数据到手了没」，
   * 这层是「本轮已经拼进 store 了没」。分开是因为 ensureFamilies 会在
   * 板块之间反复调用（切 A1 → A2 → A1），有了这层就不必每次重拼一次 Map。
   */
  const familiesLoaded = useRef(new Set<Bucket>());
  /** 初始化超时了（见 BOOT_TIMEOUT）；顶栏据此提示「进度可能没读完」 */
  const [bootTimeout, setBootTimeout] = useState(false);
  const [cloud, setCloud] = useState<CloudState>(cloudEnabled ? "signedOut" : "disabled");
  const [cloudError, setCloudError] = useState("");

  /**
   * 云端对齐：拉全量 → 与本地合并 → 把本地更新的一侧回写。
   *
   * 用 ref 存主体函数而不是 useCallback：初始化 effect 里要用它，而那个 effect
   * 的依赖列表是空的（只跑一次）。把函数塞 ref 里，effect 就能拿到最新闭包，
   * 又不必把任何状态塞进依赖导致重跑。
   *
   * `aliveRef` 让组件卸载后回来的响应不再 setState。
   */
  const aliveRef = useRef(true);
  /** 同步主体；参数见 SyncOptions */
  const syncRef = useRef<(options?: SyncOptions) => Promise<void>>(async () => undefined);
  /**
   * 一次同步在飞时，后来的调用一律不叠第二次。
   *
   * 不叠的理由不是省流量，是**正确性**：两次全量合并同时跑，后一次读的还是
   * 同一份旧快照，回写的结果可能比前一次更旧，云端被反复翻面。而且界面会
   * 出现「同步中 → 已对齐 → 同步中」这种自己打自己的状态跳变。
   *
   * 被挡掉的**显式**请求不能就这么丢了（典型场景：启动同步还在飞，用户此时
   * 登录成功），所以记一笔，本轮结束时再跑一次。
   */
  const inFlightRef = useRef(false);
  const rerunRef = useRef<{ force: boolean } | null>(null);
  /** 上一次完整同步成功的时刻；0 = 从没成功过 */
  const lastOkAtRef = useRef(0);
  /**
   * 界面上的「同步中」是否该亮。
   *
   * 与 `cloud` 状态分开：`cloud` 是给「关于」面板看的机器状态（`syncing`
   * 立刻置位，面板里那行字本来就没人盯着），而这个布尔值决定顶栏那个转圈
   * 要不要出现 —— 它带 400ms 延时，短同步在用户眼里等于没发生。
   */
  const [syncBusy, setSyncBusy] = useState(false);
  const busyTimerRef = useRef<number | null>(null);
  const showBusy = useCallback(() => {
    if (busyTimerRef.current !== null) window.clearTimeout(busyTimerRef.current);
    busyTimerRef.current = window.setTimeout(() => {
      busyTimerRef.current = null;
      if (aliveRef.current) setSyncBusy(true);
    }, SYNC_INDICATOR_DELAY);
  }, []);
  const hideBusy = useCallback(() => {
    if (busyTimerRef.current !== null) {
      window.clearTimeout(busyTimerRef.current);
      busyTimerRef.current = null;
    }
    setSyncBusy(false);
  }, []);
  /**
   * 「单词 → 板块」的权威对照，迁移时建一次，云端归一化复用它。
   *
   * 放进 ref 而不是 state：同步函数通过 syncRef 拿最新闭包，但换 state 会
   * 触发重渲染，而这份表只影响一次性的 key 换算，不需要驱动界面。
   */
  const bucketsRef = useRef<ReadonlyMap<string, string>>(new Map());

  /**
   * 真正干活的那一段：拉全量 → 合并 → 回写差异。
   *
   * 它**不做**任何「该不该跑」的判断，也不管并发 —— 那些在下面的
   * `syncRef.current` 里。分开是因为判断逻辑要能被测试覆盖（`syncPolicy.ts`
   * 是纯函数），而这一段永远碰网络，测不了。
   */
  const performSync = async () => {
    if (!cloudEnabled) return;
    setCloud((state) => (state === "disabled" ? state : "syncing"));
    /*
     * 这里**不清** `cloudError`。
     *
     * 清了会出现「红胶囊 → 空 → 400ms 后变同步中」：一次重试的开头先把自己
     * 擦干净，用户看到的是提示闪了一下又回来，而这正是要消灭的那种闪。
     * 失败结论由本段末尾重写，成功才由成功分支销账 —— 全程只有一次状态切换。
     */

    /**
     * 整个流程包 try/catch，且必须在 finally 之外收口。
     *
     * 没有这层的话，任何一步抛错（模块加载失败、DNS 挂了、IDB 正在被别的标签页
     * 占用……）都会让状态永久停在「正在同步…」—— 界面永远转圈，用户既看不到
     * 成功也看不到失败。弱网和离线是该功能的常态，不是例外。
     */
    try {
      // 到这里才把 supabase-js 拉下来。没登录的人第一次同步会多一次模块加载，
      // 之后走缓存；比起让每个首屏都背这个包，这点延迟是划算的。
      const cloud = await loadCloudClient();
      if (!aliveRef.current) return;

      const pulled = await cloud.pull();
      if (!aliveRef.current) return;
      /**
       * 云端存的还是旧主键（`等级|单词|词性`），先归一化再合并。
       * 归一化之后就与本地新主键同一套口径，下面的合并逻辑不用分情况。
       */
      const remote = pulled === null ? null : normalizeRemoteKeys(pulled, bucketsRef.current);
      if (remote === null) {
        /**
         * pull 返回 null 只有两种含义：没登录，或者已登录但读失败。
         *
         * **绝不能把 null 当成「云端为空」。** RLS 对匿名请求的回应是空结果集
         * 而不是报错，早期版本据此判成「云端没有数据 → 合并无变化 → 已对齐」，
         * 于是一个从没登录过的设备会显示「已与云端对齐」，登录入口不出现，
         * 本机进度也就永远传不上去。区分这两者的责任在 cloudClient.pull()，
         * 它先查会话再查表；这里只负责把结果翻译成界面状态。
         */
        const signedIn = await cloud.isSignedIn().catch(() => false);
        if (!aliveRef.current) return;
        if (!signedIn) {
          // 这不是失败，是「没登录」。上一次若有错误提示，到这里也该收了 ——
          // 否则顶栏那个红点会在退出登录后一直挂着，指向一次早已过期的失败。
          setCloudError("");
          setCloud("signedOut");
          return;
        }
        setCloud("error");
        setCloudError("云端读取失败，稍后重试");
        return;
      }

      // 合并要看最新的本地快照；闭包里的 mastered 可能是旧的
      const local = await loadSnapshot();
      const { merged, upload } = mergeMastery(local.mastery, remote);

      /**
       * 把待推队列里的 key 一并纳入这一轮回写。
       *
       * 队列记的是「上次没推成功」的 key。它们可能已经在云端有行（比如上一轮
       * 其实写成功了、只是页面在响应回来之前被关掉），mergeMastery 因此不会
       * 把它们放进 upload —— 但它们的云端状态仍可能是旧的，而且更重要的是：
       * 不推就永远销不了账，每次打开都会重推一遍。
       *
       * 并集去重后按「云端与实际状态的差异」分流：云端没有、或值不同的照常走
       * upload；云端已经一致的直接销账，不发请求。
       */
      const queued = readPending();
      const needPush = new Set(upload);
      const resolved: string[] = [];
      for (const key of queued) {
        const row = remote.get(key);
        const localHas = merged.has(key);
        if (!row || row.mastered !== localHas) needPush.add(key);
        else resolved.push(key);
      }
      if (resolved.length) clearPending(resolved);

      if (!sameMastery(merged, local.mastery)) {
        // 云端更新的部分落地：内存与 IndexedDB 一起改，否则刷新就丢
        const added = [...merged].filter(([key]) => !local.mastery.has(key));
        const removed = [...local.mastery.keys()].filter((key) => !merged.has(key));
        if (added.length)
          await saveMastery(
            added.map(([key]) => key),
            true,
          );
        if (removed.length) await saveMastery(removed, false);
        if (!aliveRef.current) return;
        setMastered(merged);
      }

      // 按「实际状态」拆成两批发：已掌握的一批、取消掌握（墓碑）的一批
      const pushTrue = [...needPush].filter((key) => merged.has(key));
      const pushFalse = [...needPush].filter((key) => !merged.has(key));

      if (pushTrue.length || pushFalse.length) {
        const stampsTrue = pushTrue.length
          ? ((await cloud.push(pushTrue, true)) ?? new Map<string, number>())
          : new Map<string, number>();
        const stampsFalse = pushFalse.length
          ? ((await cloud.push(pushFalse, false)) ?? new Map<string, number>())
          : new Map<string, number>();
        const stamps = new Map<string, number>([...stampsTrue, ...stampsFalse]);
        if (stamps.size) {
          /**
           * 推成功的 key 一律销账。队列是「跟云端不一致」的记号，一致了就该消失 ——
           * 不销账的话，下次打开会为同一批 key 再推一遍。
           */
          clearPending([...stamps.keys()]);
          if (aliveRef.current) {
            setMastered((current) => {
              const next = new Map(current);
              for (const [key, at] of stamps) if (next.has(key)) next.set(key, at);
              return next;
            });
          }
        }
      }

      if (aliveRef.current) {
        lastOkAtRef.current = Date.now();
        setCloudError("");
        setCloud("synced");
      }
    } catch {
      // 云端出问题的任何形态都收敛到 error，绝不留在 syncing
      if (!aliveRef.current) return;
      setCloud("error");
      setCloudError(SYNC_FAILED_MESSAGE);
    }
  };

  /**
   * 同步入口：先判断该不该跑，再跑，再收尾。
   *
   * 三道闸，顺序有意：
   *
   * 1. **已经有一次在飞** → 不叠第二次。两次全量合并同时跑会拿同一份旧快照
   *    回写，云端可能被更旧的结果翻回去。但被挡掉的显式请求不能丢，所以记进
   *    `rerunRef`，本轮结束后补跑一次（典型：启动同步还在飞时用户登录成功）。
   * 2. **「该不该打扰」的判断**（`decideSync`，纯函数）：没有待推的、且距上次
   *    成功不足 30 秒，就不再拉。读词表时来回切几次窗口不该触发三次全量拉取，
   *    更不该让顶栏亮三次 —— 用户会觉得「一直在同步，但什么都没变」。
   * 3. **显式触发绕过第 2 条**：登录、用户要求对齐，那是明确意图。
   *
   * 收尾在 finally：`hideBusy()` 与 `inFlightRef` 的复位必须无条件执行，
   * 否则一次异常会让「同步中」永久亮着，且之后再也触发不了同步。
   */
  syncRef.current = async (options?: SyncOptions) => {
    if (!cloudEnabled) return;
    const force = Boolean(options?.force);

    if (inFlightRef.current) {
      // 显式请求留下、本轮后补跑；隐式请求直接丢弃（反正刚同步过）
      if (force) rerunRef.current = { force };
      return;
    }

    const decision = decideSync({
      inFlight: false,
      force,
      pending: pendingCount(),
      lastOkAt: lastOkAtRef.current,
      // 红色提示还挂在顶栏上时不压：压住等于让失败永久可见，比多打一次请求糟
      hasError: Boolean(cloudError),
      now: Date.now(),
    });
    if (decision !== "run") {
      /**
       * 静默窗口命中。
       *
       * 这里**不改** `cloud` 状态：一次「有意跳过」不是同步失败，也不是
       * 「已对齐」的新事实 —— 保持上一次的结论即可。把它设成 synced 会让
       * 关于面板的时间语义变得可疑（用户没做的事被记了一笔）。
       */
      return;
    }

    inFlightRef.current = true;
    showBusy();
    try {
      await performSync();
    } finally {
      inFlightRef.current = false;
      if (aliveRef.current) hideBusy();
      const rerun = rerunRef.current;
      rerunRef.current = null;
      if (rerun) void syncRef.current(rerun);
    }
  };

  const runCloudSync = useCallback(async (options?: SyncOptions) => {
    await syncRef.current(options);
  }, []);

  /**
   * 页面进入后台 / 被关掉时，用原生 fetch + keepalive 把积压补出去。
   *
   * 为什么不用 supabase-js：它的 fetch 包装没有暴露 `keepalive`，而普通请求
   * 在 `visibilitychange → hidden` 之后随时可能被掐断 —— 那正是我们要救的场景。
   * 这里直接拼 REST 请求，只带已经在内存里的 session token。
   */
  const flushPendingNow = useCallback(() => {
    if (!cloudEnabled) return;
    const pending = readPending();
    if (pending.size === 0) return;
    const base = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!base || !key) return;

    void (async () => {
      try {
        const mod = await loadCloudClient();
        const uid = await mod.currentUserId();
        if (!uid) return;
        const token = await mod.currentAccessToken();
        if (!token) return;
        const local = await loadSnapshot();
        const rows = [...pending].map((word_key) => ({
          user_id: uid,
          word_key,
          mastered: local.mastery.has(word_key),
        }));
        const res = await fetch(`${base}/rest/v1/mastery`, {
          method: "POST",
          keepalive: true,
          headers: {
            apikey: key,
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates",
          },
          body: JSON.stringify(rows),
        });
        if (res.ok) clearPending(pending);
      } catch {
        // 页面正在关闭，失败也没人能处理；队列留着下次补
      }
    })();
  }, []);

  /**
   * 三个触发点：启动时补一次积压、页面隐藏时抢救、回到前台时完整对齐。
   *
   * `hidden` 走 flushPendingNow（原生 fetch + keepalive，只推不拉 —— 页面正在
   * 消失，来不及等一次往返）。
   *
   * 回到前台必须走**完整同步**而不是 flushPending：后者只把本地积压推上去，
   * 不拉云端，于是「在另一个标签页/设备标记完，切回这个页面」看不到对方改动。
   * 这个 bug 真实存在过 —— 注释写着「切回来就该看到最新的」，代码却只推不拉。
   */
  useEffect(() => {
    if (!cloudEnabled) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushPendingNow();
      else void syncRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [flushPendingNow]);

  // 卸载后回来的网络响应不再 setState
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  /**
   * 初始化的硬超时。
   *
   * 「正在读取本机进度…」这个界面没有失败出口：只要初始化链上任何一步不返回，
   * 用户就永远看不到任何东西，也没有重试。而那条链上有好几个可能挂住的
   * await（IndexedDB 升级被别的标签页挡住就是其中之一，已实测能挂死整页）。
   *
   * 所以这里兜一道底：超时就直接进主界面，数据能读多少算多少。
   * 宁可让人先用起来，也不要一个连报错都没有的死界面。
   */
  const BOOT_TIMEOUT = 6000;
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => {
      setBootTimeout(true);
      setReady(true);
    }, BOOT_TIMEOUT);
    return () => window.clearTimeout(timer);
  }, [ready]);

  /* ── 初始化 ──────────────────────────────────────────────── */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        /**
         * 探测与读快照并行，迁移复用这份快照。
         *
         * 三件事都要碰 IndexedDB，但相互不依赖：
         * - probeStorage() 用独立的探针库验证「存储真的能写能读」
         *   （Safari 无痕模式下 API 在、open() 抛，只有这一层能揭穿）
         * - loadSnapshot() 读已掌握的 key 与偏好
         * - migrateLegacy(snapshot) 只在第一台设备上导入旧 localStorage，
         *   平时读到 migratedFromLocal 就立即返回
         *
         * 以前是严格串行：探测（建库+写+读+删库）→ 迁移（内部读一遍全表）→
         * 快照（再读一遍全表）。第二遍全表纯属浪费，串行又把耗时变成三者之和。
         * 现在只读一次快照，探测与它并行，迁移直接吃现成的。
         */
        const storageProbe = probeStorage();

        /**
         * 主键换算必须在读快照之前跑。
         *
         * 换了主键之后旧 key 一个都对不上新词表，晚一步就会先渲染出一屏
         * 「全部未掌握」，而且那份空进度会在随后的云端同步里被推上去，
         * 把服务端的历史一起覆盖掉。所以顺序只能是「先换算、再读」。
         *
         * 换算要用**真实词表**做对照（一个词落在哪个板块，只有词表知道），
         * 但只有真有待迁数据时才付这份代价：升级过一次之后就只剩一次
         * meta 查询，首屏仍然只加载默认等级。没迁移过的人（绝大多数打开次数）
         * 不会因为这条逻辑多下载 5 个分包。
         */
        const pending = await pendingMigrations();
        let buckets: ReadonlyMap<string, string> = new Map();
        if (pending.keys || pending.legacy) {
          const vocab = await loadAll().catch(() => [] as Word[]);
          buckets = buildBucketMapFromWords(vocab);
          bucketsRef.current = buckets;
          if (pending.keys) await migrateMasteryKeys(buckets).catch(() => null);
        }
        /*
         * 短句主键换算：三段 `SENT|分片|英文` → 四段 `SENT|分片|单元|英文`。
         *
         * 需要读全部分片建索引（33400 行），所以只在 `pending.sentences`
         * 为真时才做 —— 那个判据只看键的段数，不需要读语料，代价是
         * `getAllKeys` 一次。升级过一次之后这里恒为 false。
         *
         * 失败只记不抛：这份索引是「尽力而为」，拿不到时 `expand` 会原样
         * 保留旧键，进度不丢，下次启动再试。
         */
        if (pending.sentences) {
          const index = await buildSentenceUnitIndex().catch(() => null);
          if (index) await migrateSentenceKeys(index).catch(() => null);
        }

        const snapshot = await loadSnapshot();
        if (!alive) return;

        /*
         * 先记下「为什么可能没读到」，再放行界面。
         *
         * 顺序有讲究：`setReady(true)` 一执行主界面就渲染了，之后才到位的
         * `loadError` 会让人看到一帧「正常界面」再冒出错误，也可能被
         * BOOT_TIMEOUT 那条兜底抢先。撞到 blocked 是**这次没读到最可能的原因**，
         * 必须在放行之前就写进状态。
         */
        if (consumeBlockedFlag()) {
          setLoadError("另一个标签页正占用着本地数据库，关掉其它标签页后刷新即可恢复保存");
          setMemoryMode(true);
        }

        setMastered(snapshot.mastery);
        setPrefsState(snapshot.meta.prefs);
        setReady(true);

        /**
         * 迁移在快照之后跑，所以它导入的那些 key 不在 snapshot 里 —— 必须自己补进
         * 内存，否则「第一次打开新版」那一屏会看不到刚从旧版 localStorage 继承来的
         * 已掌握标记（刷新一次才出现，用户会以为进度丢了）。
         */
        const importLegacy = async () => {
          const imported = await migrateLegacy(buckets, snapshot).catch(() => 0);
          if (!alive || imported <= 0) return;
          const raw = window.localStorage.getItem(LEGACY_MASTERED_KEY);
          if (!raw) return;
          const keys: unknown = JSON.parse(raw);
          if (!Array.isArray(keys)) return;
          setMastered((current) => {
            const next = new Map(current);
            const now = Date.now();
            for (const key of keys) if (typeof key === "string") next.set(key, now);
            return next;
          });
        };

        // 收尾两件：内存态告警要亮；迁移失败只是这次没导入旧进度，不挡首屏。
        if (!(await storageProbe)) setMemoryMode(true);
        await importLegacy();

        // 云端对齐放在最后、且不 await：首屏已经该渲染的都渲染了。
        // 走 ref 而不是 runCloudSync：这个 effect 只该跑一次，把回调塞进依赖
        // 列表会让「初始化」变成可重跑的，那不是这里要的语义。
        //
        // 同步本身会把「本地有、云端没有」的 key 推上去，队列里的积压因此
        // 顺带被消化 —— 不需要额外再调一次 flushPending。
        if (alive) void syncRef.current();
      } catch (error) {
        if (alive) setLoadError(String(error));
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /**
   * 首屏：先只加载默认等级，其余等级交给空闲时段。
   *
   * 以前这里是 `await loadAll()` —— 5 个等级分包（321KB）全部要下载、解析、
   * 建完 4955 条主键之后才肯渲染第一行。缓存能省下载，省不了 JSON.parse，
   * 所以低端机上这段是纯等待。
   *
   * 现在的顺序：
   *   1. 默认等级（通常是 A1，894 条）单独加载 → `loadingWords` 立刻落下，列表可交互
   *   2. 空闲时补其余 4 个等级，补完换一次数组引用
   *
   * 搜索不受影响：`ensureLevels("ALL")` 在用户敲下第一个字时才走全量加载，
   * 只是那时候分包已经在缓存里（甚至已解析），不会再等网络。
   *
   * 这里不再有「要索引就别走快路径」的分支 —— 索引已经没有了，
   * 任何等级单独加载出来的结果都是完整正确的。
   */
  useEffect(() => {
    /**
     * 等偏好读出来再决定首屏加载哪个等级。
     *
     * 不依赖也不行：这个 effect 与上面读 IDB 的 effect 同批挂载，此时 prefs 还是
     * `DEFAULT_PREFS`，用户设成 B2 的默认等级会被无视，首屏先白解析一遍 A1。
     * 读 IDB 只要几毫秒（实测 5~25ms），等得起，也别为了抠这点时间把默认等级搞错。
     */
    if (!ready) return;
    let alive = true;
    (async () => {
      try {
        const firstLevel: Bucket =
          prefs.defaultLevel === "ALL" ? "A1" : (prefs.defaultLevel as Bucket);
        const first = await loadLevel(firstLevel);
        if (!alive) return;
        /*
         * 用 merge 而不是 replace。
         *
         * 这里和词表页的 ensureLevels 是两条并发路径：用户上次停在 A2 时，
         * 词表一挂载就会去拉 A2，而这两个 await 谁先回来不确定。原来这里是
         * `setWords(() => first)` —— 只要 A2 先到、这条后到，A2 就被整块覆盖掉，
         * 而 ensureLevels 的依赖（view.level）没变、不会重跑，页面就永久停在
         * 「正在加载 A2…」。合并两边都不会丢，顺序也不影响筛选。
         */
        setWords((current) => mergeWords(current, first));
        setLoadingWords(false);

        /*
         * 其余 4 个等级**等词表页真的要用时**再补，不在启动时空闲预热。
         *
         * 早先是启动后立刻 onIdle(loadAll) —— 在词表页看不出问题（那里本来就要
         * 全部等级）。但短句页只读「已掌握」的 key，一条 words 都不读，却照样
         * 为这 168KB 付带宽：实测 4x CPU + Fast 3G 下，A1–C1 五个分片的下载
         * 占掉了 1234–1780ms 这段窗口，短句自己的 330KB 分片只能排在后面，
         * 首行从 146ms（本地）变成 3038ms。
         *
         * 现在由词表页通过 ensureLevels 触发（它挂载就会调）。短句页永不触发，
         * 于是首屏带宽全给短句数据。
         */
      } catch (error) {
        if (alive) setLoadError(`词表加载失败：${String(error)}`);
        if (alive) setLoadingWords(false);
      }
    })();
    return () => {
      alive = false;
    };
    // 只认第一次 ready：之后 prefs 再变由 setPrefs 那条路径处理，不需要重跑首屏加载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const ensureLevels = useCallback(async (target: LevelFilter) => {
    // 幂等：已经加载过就不动 state，否则 setWords 换引用会让调用方 effect 自激
    if (target === "ALL") {
      if (isLoaded(LEVELS)) {
        setWords((current) => {
          const all = cachedAll();
          return sameWords(current, all) ? current : all;
        });
        return;
      }
      setLoadingWords(true);
      try {
        const all = await loadAll();
        setWords((current) => (sameWords(current, all) ? current : all));
      } finally {
        setLoadingWords(false);
      }
      return;
    }
    if (isLoaded([target])) {
      setWords((current) => {
        const all = cachedAll();
        return sameWords(current, all) ? current : all;
      });
      return;
    }
    setLoadingWords(true);
    try {
      const level = await loadLevel(target as Bucket);
      setWords((current) => mergeWords(current, level));
    } finally {
      setLoadingWords(false);
    }
  }, []);

  /**
   * 载入中文释义（幂等）。
   *
   * 只有切到中文模式才值得付这份下载：一个板块 7~13KB gzip，全库五个加起来
   * 的模块级缓存挡住，重复调用不再发请求。
   */
  /**
   * 载入易混词分组（幂等）。
   *
   * 与释义一样按需：只有「只出易混词」这一档被选中时才载入那 7.1KB。
   */
  /**
   * 载入词族 —— 词形随卡片一起出现，不需要用户点开。
   *
   * 合并方式是「整栏替换」而不是逐条 set：词族按板块整包加载，一个板块一次
   * 只可能来一份完整结果，逐条拼没有收益，反而让依赖数组更难对上。
   */
  const ensureFamilies = useCallback(async (target: LevelFilter) => {
    const buckets: Bucket[] = target === "ALL" ? [...BUCKETS] : [target];
    // 已经全都在手上就不再发请求，也不必闪一次「载入中」
    if (buckets.every((bucket) => familiesLoaded.current.has(bucket))) return;
    setFamiliesLoading(true);
    try {
      let merged: Map<string, WordFamily> | null = null;
      for (const bucket of buckets) {
        const map = await loadFamilies(bucket);
        familiesLoaded.current.add(bucket);
        if (map.size === 0) continue;
        merged ??= new Map(familiesRef.current);
        for (const [word, family] of map) merged.set(word, family);
      }
      if (merged) {
        familiesRef.current = merged;
        setFamilies(merged);
      }
    } finally {
      setFamiliesLoading(false);
    }
  }, []);

  /* ── 写入 ────────────────────────────────────────────────── */

  const toggleMastery = useCallback(async (keys: readonly string[], value: boolean) => {
    if (keys.length === 0) return;
    setMastered((current) => {
      const next = new Map(current);
      const now = Date.now();
      for (const key of keys) {
        if (value) next.set(key, now);
        else next.delete(key);
      }
      return next;
    });
    try {
      await saveMastery(keys, value);
    } catch (error) {
      setLoadError(String(error));
    }

    /**
     * 云端推送排在本地写入之后，且不 await。
     *
     * 顺序不能反：saveMastery 是数据安全的底线，云端只是备份。
     * 用 void 而不是 await，是因为手机弱网下一次 upsert 可能几百毫秒，
     * 而用户点下一个词不该等它 —— 本地已经落了，刷新也不丢。
     *
     * 未登录 / 未配置时 push 自己会立刻返回，这里不需要额外判断。
     */
    if (cloudEnabled) {
      // 先记账再发请求：那次请求完全可能在页面被关掉时被浏览器掐断，
      // 记在 localStorage 里的这一笔就是下次启动补推的依据。
      enqueuePending(keys);
      void loadCloudClient()
        .then((mod) => mod.push(keys, value))
        .then((stamps) => {
          /*
           * `push()` 失败时返回 null 而不是抛错（它自己吞了网络异常，因为
           * 调用方在 `performSync` 里只关心「推了哪些 key」）。所以这里必须
           * 显式判空 —— 直接用 `if (!stamps) return;` 会让一次失败的推送从
           * 界面上彻底消失：云端没收到，顶栏却一声不吭。
           */
          if (!stamps) {
            if (!aliveRef.current) return;
            setCloud("error");
            setCloudError(SYNC_FAILED_MESSAGE);
            return;
          }
          // 推送成功才销账
          clearPending(keys);
          if (!aliveRef.current) return;
          /*
           * 这一次推送成功 = 云端已与本机对齐，所以顺带做两件事：
           *
           * - 销掉错误提示。不销的话，顶栏那个红点会挂在一次早已恢复的失败上，
           *   直到下一次完整同步才消失 —— 而完整同步此刻会被静默窗口合理跳过。
           * - 把 `lastOkAtRef` 推到当前。否则「点一个词推成功」之后再切回窗口，
           *   仍会被判成「刚启动过、没待推」而白拉一次全量。
           */
          lastOkAtRef.current = Date.now();
          setCloudError("");
          setCloud("synced");
          // 用服务端时间替换本地时间戳，避免下次合并时两边反复打架
          setMastered((current) => {
            const next = new Map(current);
            for (const [key, at] of stamps) if (next.has(key)) next.set(key, at);
            return next;
          });
        })
        .catch(() => {
          /*
           * 云端失败只影响多设备同步，本地进度已经安全落盘，所以这里不弹任何
           * 东西 —— 但状态要留痕，两个字段一起写：
           *
           * - `cloud=error` 让关于面板说实话；
           * - `cloudError` 是指示器唯一的显红依据。只写前者的话，点一个词失败后
           *   顶栏什么都不会亮，用户以为同步正常，而云端其实已经落后了。
           *
           * 队列不动：下次打开（或页面隐藏时的补推）会重试。
           */
          if (!aliveRef.current) return;
          setCloud("error");
          setCloudError(SYNC_FAILED_MESSAGE);
        });
    }
  }, []);

  const setPrefs = useCallback(async (patch: Partial<Prefs>) => {
    let next: Prefs = DEFAULT_PREFS;
    setPrefsState((current) => {
      next = { ...current, ...patch };
      return next;
    });
    try {
      await dbSavePrefs(next);
    } catch (error) {
      setLoadError(String(error));
    }
  }, []);

  return useMemo(
    () => ({
      ready,
      words,
      mastered,
      prefs,
      memoryMode,
      bootTimeout,
      loadError,
      loadingWords,
      families,
      familiesLoading,
      ensureLevels,
      ensureFamilies,
      toggleMastery,
      setPrefs,
      cloud,
      cloudError,
      syncBusy,
      syncCloud: runCloudSync,
    }),
    [
      ready,
      words,
      mastered,
      prefs,
      memoryMode,
      bootTimeout,
      loadError,
      loadingWords,
      families,
      familiesLoading,
      ensureLevels,
      ensureFamilies,
      toggleMastery,
      setPrefs,
      cloud,
      cloudError,
      syncBusy,
      runCloudSync,
    ],
  );
}

/** 内容相同则返回原数组，保证 setState 不产生新引用（否则依赖 words 的 effect 会自激） */
function sameWords(a: readonly Word[], b: readonly Word[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.key !== b[i]?.key) return false;
  }
  return true;
}

function mergeWords(current: Word[], incoming: readonly Word[]): Word[] {
  if (current.length === 0) return incoming as Word[];
  const seen = new Set(current.map((w) => w.key));
  const extra = incoming.filter((w) => !seen.has(w.key));
  return extra.length ? [...current, ...extra] : current;
}
