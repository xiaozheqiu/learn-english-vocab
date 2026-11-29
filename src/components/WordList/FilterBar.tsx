import { useEffect, useRef, useState } from "react";
import { ListFilter, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DialogTitle, Sheet, SheetContent, SheetDescription } from "@/components/ui/sheet";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { usePageActive } from "@/hooks/usePageActive";
import {
  LEVELS,
  PAGE_SIZES,
  bucketLabel,
  type LevelFilter,
  type MasteryFilter,
  type PageSize,
} from "@/lib/types";
import type { InitialFilter, ListCriteria, OrderFilter } from "@/lib/listView";
import { INITIALS } from "@/lib/listView";
import { cn } from "@/lib/utils";

/** 抽屉里「确定」要一次提交的一整套条件 */
export interface FilterDraft {
  level: LevelFilter;
  mode: MasteryFilter;
  initial: InitialFilter;
  order: OrderFilter;
  pageSize: PageSize;
}

/**
 * 排序只有两档。
 *
 * 曾经还有「词频」—— 它读 rank 索引，于是换个看法都要先等一份 62KB 的 JSON
 * 到齐。词表现在只按等级筛，字母序与随机已经够用：前者方便按字母找词，
 * 后者用来打散「上一行是什么」的位置线索。
 */
const ORDERS: { value: OrderFilter; label: string }[] = [
  { value: "default", label: "A–Z" },
  { value: "random", label: "随机" },
];

export interface FilterBarProps {
  /** 已生效的等级（列表正在用的，不是抽屉里临时选的） */
  level: LevelFilter;
  mode: MasteryFilter;
  initial: InitialFilter;
  /** 已生效的排序方式；只在随机时于筛选按钮上标一个字，免得忘了自己在乱序里 */
  order: OrderFilter;
  /** 偏好里的默认等级：和它一致时按钮显示「筛选」而不是一条默认条件 */
  defaultLevel: LevelFilter;
  query: string;
  pageSize: PageSize;
  /**
   * 按「草稿条件」预览条数，确定之前列表不动。
   * 传整条判据而不是一串位置参数：维度一多，按位置传必有人把 initial
   * 和别的维度传反，而且加维度时所有调用处都要跟着改。
   */
  countFor: (criteria: ListCriteria) => number;
  onQuery: (query: string) => void;
  /** 只有点「确定」才会走到这里 */
  onApply: (next: FilterDraft) => void;
}
const MODES: { value: MasteryFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
];

/**
 * 筛选条（§2.1 修订 / §2.3 确定后生效）。
 *
 * 旧版在移动端把等级与掌握状态展开成两行 select，撑开列表把下面的内容顶下去，
 * 点一下筛选整页都抖。现在条件全部收进底部抽屉：条上只留「筛选」按钮 + 搜索框，
 * 高度恒定；抽屉滑上来盖住列表而不是挤它。按钮上直接印当前条件，收起也能看出在筛什么。
 *
 * 抽屉里是**草稿**：点等级、点掌握状态、改每页条数都只改抽屉自己的预览，
 * 列表一行动都不动。只有点「确定」才把草稿提交上去；点关闭 / 按 Esc / 点遮罩
 * 一律丢弃草稿，列表保持原样。之前点一下立刻改数据，用户选到一半就已经被筛掉了，
 * 连「先看看有哪些选项」都做不到。
 */
export function FilterBar({
  level,
  mode,
  initial,
  order,
  defaultLevel,
  query,
  pageSize,
  countFor,
  onQuery,
  onApply,
}: FilterBarProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterDraft>({
    level,
    mode,
    initial,
    order,
    pageSize,
  });
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const isDesktop = useIsDesktop();
  const pageActive = usePageActive();

  // 每次打开都从「当前生效的条件」起稿，关上时丢弃草稿的语义才成立
  const onOpenChange = (next: boolean) => {
    if (next)
      setDraft({
        level,
        mode,
        initial,
        order,
        pageSize,
      });
    setOpen(next);
  };

  // 「/」在词表的非编辑区域聚焦搜索。
  useEffect(() => {
    if (!pageActive || open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.closest('[role="dialog"]') ||
          active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, pageActive]);

  const levelLabel = level === "ALL" ? "全部等级" : bucketLabel(level);
  const modeLabel = MODES.find((item) => item.value === mode)?.label ?? "全部";
  // 「有筛选」只算用户主动加的：把默认等级也算进去的话，一进 App 按钮就自带高亮
  const filtered = level !== defaultLevel || mode !== "all" || initial !== "all";

  // 草稿和已生效不同：抽屉里提示一句，免得以为已经生效了
  const pending =
    draft.level !== level ||
    draft.mode !== mode ||
    draft.initial !== initial ||
    draft.order !== order ||
    draft.pageSize !== pageSize;
  const draftTotal = countFor({
    level: draft.level,
    mode: draft.mode,
    initial: draft.initial,
    query,
  });

  /*
   * 按钮上按「信息密度」取舍：等级必印，掌握状态只在非全选时印，
   * 字母占一小格。全塞进去会被 max-w 截断成一串省略号，
   * 所以容器给到 10rem，靠 truncate 兜住极端组合（等级 + 字母）。
   *
   * 非默认排序（随机）也挤一格：列表本身看不出「这是换了顺序还是数据
   * 本来就长这样」，不标出来的话，下次打开会以为词表坏了。
   */
  const extraLabels = [initial !== "all" ? `${initial.toUpperCase()} 开头` : ""].filter(Boolean);

  /**
   * 按钮上要不要标东西，看的是「显示状态是否偏离默认」，而不只是「有没有筛选」。
   *
   * 非默认排序会在这条上单独成立：只开随机、不加任何筛选条件时，
   * `filtered` 是 false，但列表已经不是字母序了。若还按 filtered 决定文案，
   * 按钮会继续印「筛选」，用户看不出自己正处在什么顺序里 —— 第一版就是这么漏的。
   */
  const orderLabel = order === "random" ? "随机" : "";
  const marked = filtered || Boolean(orderLabel);
  const triggerText = filtered
    ? [levelLabel, mode !== "all" ? modeLabel : "", ...extraLabels, orderLabel]
        .filter(Boolean)
        .join(" · ")
    : orderLabel || "筛选";

  return (
    <section aria-label="词表筛选">
      <div className="word-list-control-row">
        <div className="relative min-w-0">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute"
            aria-hidden="true"
          />
          <label className="sr-only" htmlFor="word-search">
            搜索单词
          </label>
          <Input
            id="word-search"
            ref={input}
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="搜索单词"
            autoComplete="off"
            spellCheck={false}
            className="word-search h-(--touch-target) pl-9 pr-9"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                onQuery("");
                input.current?.focus();
              }}
              aria-label="清空搜索"
              className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-mute hover:bg-brand-wash hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!query && (
            <kbd className="word-search-key" aria-hidden="true">
              /
            </kbd>
          )}
        </div>

        <Button
          ref={trigger}
          data-testid="filter-trigger"
          variant="outline"
          className={cn(
            "h-(--touch-target) min-w-0 gap-(--layout-space) justify-start px-3",
            marked && "border-brand/40 bg-brand-wash text-brand-ink",
          )}
          onClick={() => onOpenChange(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <ListFilter className="h-4 w-4" aria-hidden="true" />
          <span className="truncate">{triggerText}</span>
        </Button>
      </div>

      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          data-testid="filter-sheet"
          side={isDesktop ? "center" : "bottom"}
          onCloseAutoFocus={(event) => {
            if (!pageActive) return;
            event.preventDefault();
            trigger.current?.focus();
          }}
          // 宽度由 sheet.tsx 的 center 断点阶梯统一控制，这里不再压窄
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 pt-1">
            <DialogTitle className="text-[16px] font-semibold text-ink">筛选</DialogTitle>
            <SheetDescription
              data-testid="filter-preview"
              data-count={draftTotal}
              data-pending={pending ? "1" : "0"}
              className="text-[12px] text-ink-mute tnum"
            >
              {pending ? `按当前选择会剩 ${draftTotal} 条 · 点确定生效` : `当前 ${draftTotal} 条`}
            </SheetDescription>

            {/*
              等级：A1–C1 + 短语 + 全部。短语单列的理由见 types.ts 的 PHRASE_LEVEL。
            */}
            <section className="mt-4" aria-labelledby="filter-level-title">
              <h3 id="filter-level-title" className="text-[13px] font-medium text-ink">
                等级
              </h3>
              <div
                data-testid="filter-level"
                role="group"
                aria-labelledby="filter-level-title"
                className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-8"
              >
                {[
                  ...LEVELS.map((item) => ({ value: item as LevelFilter, label: item })),
                  { value: "PHRASE" as LevelFilter, label: "短语" },
                  { value: "ALL" as LevelFilter, label: "全部" },
                ].map((item) => (
                  <Button
                    key={item.value}
                    size="touch"
                    variant={draft.level === item.value ? "subtle" : "outline"}
                    aria-pressed={draft.level === item.value}
                    onClick={() => setDraft((current) => ({ ...current, level: item.value }))}
                    className={cn(
                      "w-full",
                      draft.level === item.value && "border-brand/40 font-medium",
                    )}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </section>

            {/*
              首字母：普通筛选条件，在**当前等级内**生效。
              停在 A1 选 S → 只出 A1 里 s 开头的词；想跨等级看就把等级改成「全部」。
              不要把它做成「选字母就跳全库」：那等于替用户改掉了他明确设过的
              等级条件，停在 A1 的人会被莫名拉走。
              没有 X 开头的词（4955 条已核），所以按钮里不给 X。
            */}
            <section className="mt-4" aria-labelledby="filter-initial-title">
              <h3 id="filter-initial-title" className="text-[13px] font-medium text-ink">
                首字母
              </h3>
              {/*
               * 固定等宽的网格，不用 flex。
               *
               * 早先是 `flex flex-wrap` + `flex-1` + 每颗自己的 `min-w`：
               * 「全部」2 个字、字母 1 个字，两条 min-width 不同，平分剩余空间后
               * 就被各自的下限卡住 —— 于是 26 颗按钮宽 42.8 / 52px 不等，
               * 窄的显得挤、宽的显得空。等宽本身就该由网格列宽决定，不由内容决定。
               *
               * 列数取 13：26 颗按钮（全部 + 25 个字母）正好折成两行 13 + 13，
               * 每颗约 47px —— 比原来那 42.8px 宽，字母不贴边，两行也完全对称。
               *
               * 为什么不排成一行：26 颗在 686px 里每颗只剩 23px，按钮比字母还窄，
               * 点起来费劲且彼此看不出边界。等宽 + 对称两行比「强行一行」好读。
               * 手机上列数减到 9，排成 9 + 9 + 8 三行。
               */}
              <div
                data-testid="filter-initial"
                role="group"
                aria-labelledby="filter-initial-title"
                className="mt-1.5 grid grid-cols-9 gap-1.5 sm:grid-cols-13"
              >
                <Button
                  size="touch"
                  variant={draft.initial === "all" ? "subtle" : "outline"}
                  aria-pressed={draft.initial === "all"}
                  aria-label="全部字母"
                  onClick={() => setDraft((current) => ({ ...current, initial: "all" }))}
                  className={cn("px-0", draft.initial === "all" && "border-brand/40 font-medium")}
                >
                  全部
                </Button>
                {INITIALS.map((letter) => (
                  <Button
                    key={letter}
                    size="touch"
                    variant={draft.initial === letter ? "subtle" : "outline"}
                    aria-pressed={draft.initial === letter}
                    aria-label={`${letter.toUpperCase()} 开头`}
                    onClick={() => setDraft((current) => ({ ...current, initial: letter }))}
                    className={cn(
                      "px-0 uppercase tnum",
                      draft.initial === letter && "border-brand/40 font-medium",
                    )}
                  >
                    {letter}
                  </Button>
                ))}
              </div>
              <p className="mt-1 text-[12px] leading-5 text-ink-mute">
                在当前等级内筛选；想看全部等级的词，把上面的等级选成「全部」。
              </p>
            </section>

            <section className="mt-4" aria-labelledby="filter-mode-title">
              <h3 id="filter-mode-title" className="text-[13px] font-medium text-ink">
                掌握状态
              </h3>
              <div
                data-testid="filter-mode"
                role="group"
                aria-labelledby="filter-mode-title"
                className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-8"
              >
                {MODES.map((item) => (
                  <Button
                    key={item.value}
                    size="touch"
                    variant={draft.mode === item.value ? "subtle" : "outline"}
                    aria-pressed={draft.mode === item.value}
                    onClick={() => setDraft((current) => ({ ...current, mode: item.value }))}
                    className={cn(
                      "w-full",
                      draft.mode === item.value && "border-brand/40 font-medium",
                    )}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </section>

            {/*
              排序：只改顺序，不改结果集，所以放在最后一组 —— 用户先想清楚
              「要哪些词」，最后才决定「按什么顺序看」。
              随机这一档不是一次性动作而是持续状态：选着它就一直乱序，
              直到自己切回字母序。
            */}
            <section className="mt-4" aria-labelledby="filter-order-title">
              <h3 id="filter-order-title" className="text-[13px] font-medium text-ink">
                排序
              </h3>
              <div
                data-testid="filter-order"
                role="group"
                aria-labelledby="filter-order-title"
                className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-8"
              >
                {ORDERS.map((item) => (
                  <Button
                    key={item.value}
                    size="touch"
                    variant={draft.order === item.value ? "subtle" : "outline"}
                    aria-pressed={draft.order === item.value}
                    onClick={() => setDraft((current) => ({ ...current, order: item.value }))}
                    className={cn(
                      "w-full",
                      draft.order === item.value && "border-brand/40 font-medium",
                    )}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <p className="mt-1 text-[12px] leading-5 text-ink-mute">
                A–Z 按字母序，方便按字母找词；随机打散它，避免靠「上一行是什么」把词顺下来，
                每确定一次换一种排法。
              </p>
            </section>

            <section className="mt-4" aria-labelledby="filter-size-title">
              <h3 id="filter-size-title" className="text-[13px] font-medium text-ink">
                每页条数
              </h3>
              <div
                data-testid="filter-size"
                role="group"
                aria-labelledby="filter-size-title"
                className="mt-1.5 grid grid-cols-5 gap-1.5 lg:grid-cols-8"
              >
                {PAGE_SIZES.map((size) => (
                  <Button
                    key={size}
                    size="touch"
                    variant={draft.pageSize === size ? "subtle" : "outline"}
                    aria-pressed={draft.pageSize === size}
                    onClick={() => setDraft((current) => ({ ...current, pageSize: size }))}
                    className={cn(
                      "w-full px-0 tnum",
                      draft.pageSize === size && "border-brand/40 font-medium",
                    )}
                  >
                    {size}
                  </Button>
                ))}
              </div>
            </section>
          </div>

          {/*
            操作条固定在抽屉底部，不跟着条件列表滚。
            条件从 5 组涨到 7 组之后，抽屉内容比 85vh 高出一截：
            底部那两个按钮原本在滚动区最下面，手机上要先滑过整个字母表
            才够得着「确定」——「点确定才生效」这个前提被埋掉了。
          */}
          <div className="shrink-0 border-t border-line bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
            <div className="flex gap-2">
              <Button
                data-testid="filter-reset"
                size="touch"
                variant="outline"
                className="flex-1"
                // 只清草稿：和「确定」一起构成完整动作，清空也不即时生效
                onClick={() =>
                  setDraft((current) => ({
                    level: "ALL",
                    mode: "all",
                    initial: "all",
                    // 排序一起归位：留着随机会让「清空筛选」之后列表依然不是默认形态，
                    // 看不出清过
                    order: "default",
                    pageSize: current.pageSize,
                  }))
                }
              >
                清空筛选
              </Button>
              <Button
                data-testid="filter-done"
                size="touch"
                className="flex-1"
                onClick={() => {
                  onApply(draft);
                  setOpen(false);
                }}
              >
                确定
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
