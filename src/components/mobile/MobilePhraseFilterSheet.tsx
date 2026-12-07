import { useState } from "react";
import { ListFilter } from "lucide-react";
import { DialogTitle, Sheet, SheetContent, SheetDescription } from "@/components/ui/sheet";
import { Facet } from "@/components/shared/Facet";
import type { PhraseFilterDraft, PhraseListController } from "@/hooks/usePhraseList";
import { chooseFacetControl } from "@/lib/facets";
import { PHRASE_KIND_LABELS, PHRASE_KINDS } from "@/lib/phrases";
import { PAGE_SIZES, type Level } from "@/lib/types";
import type { PhraseCriteria } from "@/lib/phraseView";

const MODES = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
] as const;

const LEVEL_OPTIONS: readonly Level[] = ["A1", "A2", "B1", "B2", "C1"];

/**
 * 移动端词组筛选抽屉。
 *
 * 交互约定沿用另外两页（读起来一致）：改的是草稿，点「确定」才生效；
 * 候选计数按**草稿**算 —— 否则抽屉里刚点完类别，等级那一栏的条数还是全局的。
 *
 * 与词表抽屉的区别：这里没有首字母（词组按类别分，不按字母分 ——
 * 一个词组以 `get` 还是 `up` 开头，对「想练什么」没有指导意义）。
 */
export function MobilePhraseFilterSheet({ controller }: { controller: PhraseListController }) {
  const { view, pageSize, applyDraft, countFor, all, kinds } = controller;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PhraseFilterDraft>({
    kind: view.kind,
    level: view.level,
    mode: view.mode,
    order: view.order,
    pageSize,
  });

  const openSheet = () => {
    setDraft({
      kind: view.kind,
      level: view.level,
      mode: view.mode,
      order: view.order,
      pageSize,
    });
    setOpen(true);
  };

  const pending =
    draft.kind !== view.kind ||
    draft.level !== view.level ||
    draft.mode !== view.mode ||
    draft.order !== view.order ||
    draft.pageSize !== pageSize;

  const draftTotal = countFor({
    kind: draft.kind,
    level: draft.level,
    mode: draft.mode,
    query: "",
  } satisfies PhraseCriteria);

  /*
   * 类别只有 5 个 4 字名，两端都铺开；等级同理。
   * 仍然走 chooseFacetControl 而不是写死 chips：将来类别增加到 7 个
   * （比如分出「介词短语」「动词短语」）时，这里会自己换成下拉。
   */
  const kindControl = chooseFacetControl(
    PHRASE_KINDS.map((kind) => PHRASE_KIND_LABELS[kind].label),
    "mobile",
  );
  const levelControl = chooseFacetControl(LEVEL_OPTIONS, "mobile");

  return (
    <>
      <button
        type="button"
        data-testid="phrase-filter-trigger"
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
        <SheetContent data-testid="phrase-filter-sheet" shape="bottom" shell="mobile">
          <div className="sheet-body">
            <DialogTitle className="text-[16px] font-semibold text-ink">筛选</DialogTitle>
            <SheetDescription
              data-testid="phrase-filter-preview"
              data-count={draftTotal}
              data-pending={pending ? "1" : "0"}
              className="sheet-preview tnum"
            >
              {pending ? `按当前选择会剩 ${draftTotal} 条 · 点确定生效` : `当前 ${draftTotal} 条`}
            </SheetDescription>

            <section className="sheet-section" aria-labelledby="phrase-filter-kind-title">
              <h3 id="phrase-filter-kind-title" className="filter-group-title">
                类别
              </h3>
              <Facet
                ariaLabel="类别"
                control={kindControl}
                testId="phrase-filter-kind"
                value={draft.kind}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, kind: value as PhraseFilterDraft["kind"] }))
                }
                columns={2}
                options={[
                  { value: "", label: "全部", count: all.length },
                  ...PHRASE_KINDS.map((kind) => ({
                    value: kind,
                    label: PHRASE_KIND_LABELS[kind].label,
                    count: kinds.find((item) => item.kind === kind)?.total ?? 0,
                  })),
                ]}
              />
            </section>

            <section className="sheet-section" aria-labelledby="phrase-filter-level-title">
              <h3 id="phrase-filter-level-title" className="filter-group-title">
                等级
              </h3>
              <Facet
                ariaLabel="等级"
                control={levelControl}
                testId="phrase-filter-level"
                value={draft.level}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    level: value as PhraseFilterDraft["level"],
                  }))
                }
                columns={3}
                options={[
                  { value: "", label: "全部" },
                  ...LEVEL_OPTIONS.map((level) => ({
                    value: level,
                    label: level,
                    count: controller.levels.get(level) ?? 0,
                  })),
                ]}
              />
            </section>

            <section className="sheet-section" aria-labelledby="phrase-filter-mode-title">
              <h3 id="phrase-filter-mode-title" className="filter-group-title">
                掌握状态
              </h3>
              <div
                data-testid="phrase-filter-mode"
                role="group"
                aria-labelledby="phrase-filter-mode-title"
                className="sheet-section-grid sheet-section-grid-cols-3"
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

            <section className="sheet-section" aria-labelledby="phrase-filter-order-title">
              <h3 id="phrase-filter-order-title" className="filter-group-title">
                排序
              </h3>
              <div
                className="sheet-section-grid sheet-section-grid-cols-3"
                role="group"
                aria-labelledby="phrase-filter-order-title"
              >
                <button
                  type="button"
                  className="filter-chip"
                  aria-pressed={draft.order === "level"}
                  onClick={() => setDraft((current) => ({ ...current, order: "level" }))}
                >
                  等级
                </button>
                <button
                  type="button"
                  className="filter-chip"
                  aria-pressed={draft.order === "az"}
                  onClick={() => setDraft((current) => ({ ...current, order: "az" }))}
                >
                  字母
                </button>
                <button
                  type="button"
                  className="filter-chip"
                  aria-pressed={draft.order === "random"}
                  onClick={() => setDraft((current) => ({ ...current, order: "random" }))}
                >
                  随机
                </button>
              </div>
            </section>

            <section className="sheet-section" aria-labelledby="phrase-filter-size-title">
              <h3 id="phrase-filter-size-title" className="filter-group-title">
                每页条数
              </h3>
              <div
                className="sheet-section-grid sheet-section-grid-cols-4"
                role="group"
                aria-labelledby="phrase-filter-size-title"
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
                data-testid="phrase-filter-reset"
                className="mobile-sheet-button"
                onClick={() =>
                  setDraft((current) => ({
                    kind: "",
                    level: "",
                    mode: "all",
                    // 排序一起归位：留着随机会让「清空筛选」之后列表依然不是默认形态
                    order: "level",
                    pageSize: current.pageSize,
                  }))
                }
              >
                清空筛选
              </button>
              <button
                type="button"
                data-testid="phrase-filter-done"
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
