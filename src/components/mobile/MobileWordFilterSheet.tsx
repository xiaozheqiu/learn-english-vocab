import { useState } from "react";
import { ListFilter } from "lucide-react";
import { DialogTitle, Sheet, SheetContent, SheetDescription } from "@/components/ui/sheet";
import type { WordFilterDraft, WordListController } from "@/hooks/useWordList";
import { INITIALS } from "@/lib/listView";
import { LEVELS, PAGE_SIZES, type LevelFilter, type MasteryFilter } from "@/lib/types";

const MODES: readonly { value: MasteryFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
];

/**
 * 移动端词表筛选抽屉。
 *
 * 抽屉里的一切都是**草稿**：点等级、点掌握状态、改每页条数都只改预览，
 * 列表一行动都不动。只有点「确定」才把草稿提交上去；点关闭 / 按 Esc / 点遮罩
 * 一律丢弃草稿。这是为触摸设计的：条件一多，点一下就即时生效会让人不敢点、
 * 也看不到「有哪些选项」。
 *
 * 桌面端**没有**这个组件 —— 那边筛选常驻在侧栏，点一下就是承诺，
 * 不需要两步提交（见 DesktopWordList）。
 */
export function MobileWordFilterSheet({ controller }: { controller: WordListController }) {
  const { view, pageSize, applyDraft, countFor } = controller;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<WordFilterDraft>({
    level: view.level,
    mode: view.mode,
    initial: view.initial,
    order: view.order,
    pageSize,
  });

  const openSheet = () => {
    // 每次打开都从「当前生效的条件」起稿，关上时丢弃草稿的语义才成立
    setDraft({
      level: view.level,
      mode: view.mode,
      initial: view.initial,
      order: view.order,
      pageSize,
    });
    setOpen(true);
  };

  const pending =
    draft.level !== view.level ||
    draft.mode !== view.mode ||
    draft.initial !== view.initial ||
    draft.order !== view.order ||
    draft.pageSize !== pageSize;

  const draftTotal = countFor({
    level: draft.level,
    mode: draft.mode,
    initial: draft.initial,
    query: view.query,
  });

  return (
    <>
      <button
        type="button"
        data-testid="filter-trigger"
        className="mobile-filter-button"
        data-marked={controller.marked ? "true" : "false"}
        onClick={openSheet}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <ListFilter aria-hidden="true" />
        <span>{controller.triggerText || "筛选"}</span>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent data-testid="filter-sheet" shape="bottom" shell="mobile">
          <div className="sheet-body">
            <DialogTitle className="text-[16px] font-semibold text-ink">筛选</DialogTitle>
            <SheetDescription
              data-testid="filter-preview"
              data-count={draftTotal}
              data-pending={pending ? "1" : "0"}
              className="sheet-preview tnum"
            >
              {pending ? `按当前选择会剩 ${draftTotal} 条 · 点确定生效` : `当前 ${draftTotal} 条`}
            </SheetDescription>

            <section className="sheet-section" aria-labelledby="filter-level-title">
              <h3 id="filter-level-title" className="filter-group-title">
                等级
              </h3>
              <div
                data-testid="filter-level"
                role="group"
                aria-labelledby="filter-level-title"
                className="sheet-section-grid sheet-section-grid-cols-4"
              >
                {[
                  ...LEVELS.map((item) => ({ value: item as LevelFilter, label: item as string })),
                  { value: "PHRASE" as LevelFilter, label: "短语" },
                  { value: "ALL" as LevelFilter, label: "全部" },
                ].map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className="filter-chip"
                    aria-pressed={draft.level === item.value}
                    onClick={() => setDraft((current) => ({ ...current, level: item.value }))}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            {/*
              首字母是普通筛选条件，在**当前等级内**生效：停在 A1 选 S 就只出
              A1 里 s 开头的词。不做成「选字母就跳全库」—— 那等于替用户改掉了他
              明确设过的等级条件。没有 X 开头的词，所以不给 X 按钮。
            */}
            <section className="sheet-section" aria-labelledby="filter-initial-title">
              <h3 id="filter-initial-title" className="filter-group-title">
                首字母
              </h3>
              <div
                data-testid="filter-initial"
                role="group"
                aria-labelledby="filter-initial-title"
                className="sheet-section-grid sheet-section-grid-cols-9"
              >
                <button
                  type="button"
                  className="filter-chip"
                  aria-label="全部字母"
                  aria-pressed={draft.initial === "all"}
                  onClick={() => setDraft((current) => ({ ...current, initial: "all" }))}
                >
                  全部
                </button>
                {INITIALS.map((letter) => (
                  <button
                    key={letter}
                    type="button"
                    className="filter-chip uppercase tnum"
                    aria-label={`${letter.toUpperCase()} 开头`}
                    aria-pressed={draft.initial === letter}
                    onClick={() => setDraft((current) => ({ ...current, initial: letter }))}
                  >
                    {letter}
                  </button>
                ))}
              </div>
              <p className="filter-note">
                在当前等级内筛选；想看全部等级的词，把上面的等级选成「全部」。
              </p>
            </section>

            <section className="sheet-section" aria-labelledby="filter-mode-title">
              <h3 id="filter-mode-title" className="filter-group-title">
                掌握状态
              </h3>
              <div
                data-testid="filter-mode"
                role="group"
                aria-labelledby="filter-mode-title"
                className="sheet-chips-flow"
              >
                {MODES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className="filter-chip"
                    aria-pressed={draft.mode === item.value}
                    onClick={() => setDraft((current) => ({ ...current, mode: item.value }))}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="sheet-section" aria-labelledby="filter-order-title">
              <h3 id="filter-order-title" className="filter-group-title">
                排序
              </h3>
              <div
                data-testid="filter-order"
                role="group"
                aria-labelledby="filter-order-title"
                className="sheet-chips-flow"
              >
                {(
                  [
                    ["default", "A–Z"],
                    ["random", "随机"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="filter-chip"
                    aria-pressed={draft.order === value}
                    onClick={() => setDraft((current) => ({ ...current, order: value }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="filter-note">
                A–Z
                按字母序，方便按字母找词；随机打散它，避免靠「上一行是什么」把词顺下来，每确定一次换一种排法。
              </p>
            </section>

            <section className="sheet-section" aria-labelledby="filter-size-title">
              <h3 id="filter-size-title" className="filter-group-title">
                每页条数
              </h3>
              <div
                data-testid="filter-size"
                role="group"
                aria-labelledby="filter-size-title"
                className="sheet-chips-flow"
              >
                {PAGE_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className="filter-chip tnum"
                    aria-pressed={draft.pageSize === size}
                    onClick={() => setDraft((current) => ({ ...current, pageSize: size }))}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </section>
          </div>

          <div className="sheet-actions">
            <div className="sheet-actions-row">
              <button
                type="button"
                data-testid="filter-reset"
                className="mobile-sheet-button"
                onClick={() =>
                  setDraft((current) => ({
                    level: "ALL",
                    mode: "all",
                    initial: "all",
                    // 排序一起归位：留着随机会让「清空筛选」之后列表依然不是默认形态
                    order: "default",
                    pageSize: current.pageSize,
                  }))
                }
              >
                清空筛选
              </button>
              <button
                type="button"
                data-testid="filter-done"
                className="mobile-sheet-button-primary"
                onClick={() => {
                  applyDraft(draft);
                  setOpen(false);
                }}
              >
                确定
              </button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
