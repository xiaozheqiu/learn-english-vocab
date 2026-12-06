import { useState } from "react";
import { ListFilter } from "lucide-react";
import { DialogTitle, Sheet, SheetContent, SheetDescription } from "@/components/ui/sheet";
import { Facet } from "@/components/shared/Facet";
import type { SentenceFilterDraft, SentenceListController } from "@/hooks/useSentenceList";
import { chooseFacetControl } from "@/lib/facets";
import { PAGE_SIZES } from "@/lib/types";
import type { SentenceCriteria } from "@/lib/sentenceView";

const MODES = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
] as const;

/**
 * 移动端短句筛选抽屉。
 *
 * 与词表的抽屉是两份组件，不是一份带开关 —— 维度不同：单词的首字母在短句上
 * 没有意义，短句的「来源组 / 主题 / 单元」在单词上没有对应物。硬合并的结果
 * 是一个长满 `if (kind === "sentence")` 的组件。
 *
 * 交互约定沿用词表（读起来一致）：改的是草稿，点「确定」才生效。
 * 候选（主题、单元）按**草稿**算 —— 否则抽屉里刚点完主题，单元一栏仍是空的。
 */
export function MobileSentenceFilterSheet({ controller }: { controller: SentenceListController }) {
  const { view, pageSize, groupOptions, applyDraft, countFor, topicsOfGroup, titlesFor } =
    controller;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<SentenceFilterDraft>({
    group: view.group,
    mode: view.mode,
    topic: view.topic,
    title: view.title,
    order: view.order,
    pageSize,
  });

  const openSheet = () => {
    setDraft({
      group: view.group,
      mode: view.mode,
      topic: view.topic,
      title: view.title,
      order: view.order,
      pageSize,
    });
    setOpen(true);
  };

  const draftCriteria: SentenceCriteria = {
    group: draft.group,
    mode: "all",
    topic: "",
    title: "",
  };
  const topics = topicsOfGroup(draft.group);
  const titles = titlesFor({ ...draftCriteria, topic: draft.topic });

  const pending =
    draft.group !== view.group ||
    draft.mode !== view.mode ||
    draft.topic !== view.topic ||
    draft.title !== view.title ||
    draft.order !== view.order ||
    draft.pageSize !== pageSize;

  const draftTotal = countFor({
    group: draft.group,
    mode: draft.mode,
    topic: draft.topic,
    title: draft.title,
  });

  /*
   * 三个维度各自选形态（规则见 lib/facets.ts）。移动端阈值比桌面紧：
   * 4 个以上就换下拉 —— 触摸目标的误触率随密度上升，而原生 picker
   * 在手机上本来就比一屏 chips 好用。
   */
  const groupControl = chooseFacetControl(
    groupOptions.map((item) => item.label),
    "mobile",
  );
  const topicControl = chooseFacetControl(topics, "mobile");
  const titleControl = chooseFacetControl(titles, "mobile");

  return (
    <>
      <button
        type="button"
        data-testid="sentence-filter-trigger"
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
        <SheetContent data-testid="sentence-filter-sheet" shape="bottom" shell="mobile">
          <div className="sheet-body">
            <DialogTitle className="text-[16px] font-semibold text-ink">筛选</DialogTitle>
            <SheetDescription
              data-testid="sentence-filter-preview"
              data-count={draftTotal}
              data-pending={pending ? "1" : "0"}
              className="sheet-preview tnum"
            >
              {pending ? `按当前选择会剩 ${draftTotal} 条 · 点确定生效` : `当前 ${draftTotal} 条`}
            </SheetDescription>

            <section className="sheet-section" aria-labelledby="sentence-filter-group-title">
              <h3 id="sentence-filter-group-title" className="filter-group-title">
                来源
              </h3>
              {/*
                没有「全部来源」：它是唯一需要拉全量（34 片 / 39701 条）的入口，
                去掉之后最大加载量就是「一个主题所在的那一片」。
              */}
              <Facet
                ariaLabel="来源"
                control={groupControl}
                testId="sentence-filter-group"
                columns={2}
                value={draft.group}
                options={groupOptions.map((item) => ({
                  value: item.id,
                  label: item.label,
                  count: item.count,
                }))}
                // 换组时清掉主题：主题是组内的，跨组留着命中不到任何句子
                onChange={(next) =>
                  setDraft((current) => ({ ...current, group: next, topic: "", title: "" }))
                }
              />
            </section>

            {/* 主题只在选中具体来源组时出现：「全部」下有几百项，一屏放不下也没意义 */}
            {topics.length > 0 && (
              <section className="sheet-section" aria-labelledby="sentence-filter-topic-title">
                <h3 id="sentence-filter-topic-title" className="filter-group-title">
                  主题
                </h3>
                <Facet
                  ariaLabel="主题"
                  control={topicControl}
                  testId="sentence-filter-topic"
                  columns={3}
                  value={draft.topic}
                  options={topics.map((item) => ({ value: item, label: item }))}
                  onChange={(next) =>
                    setDraft((current) => ({ ...current, topic: next, title: "" }))
                  }
                />
              </section>
            )}

            {draft.topic && titles.length > 0 && (
              <section className="sheet-section" aria-labelledby="sentence-filter-title-title">
                <h3 id="sentence-filter-title-title" className="filter-group-title">
                  单元
                </h3>
                <Facet
                  ariaLabel="单元"
                  control={titleControl}
                  testId="sentence-filter-title"
                  columns={2}
                  value={draft.title}
                  options={[
                    { value: "", label: "这个主题全部" },
                    ...titles.map((item) => ({ value: item, label: item })),
                  ]}
                  onChange={(next) => setDraft((current) => ({ ...current, title: next }))}
                />
              </section>
            )}

            <section className="sheet-section" aria-labelledby="sentence-filter-mode-title">
              <h3 id="sentence-filter-mode-title" className="filter-group-title">
                掌握状态
              </h3>
              <div
                data-testid="sentence-filter-mode"
                role="group"
                aria-labelledby="sentence-filter-mode-title"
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

            <section className="sheet-section" aria-labelledby="sentence-filter-order-title">
              <h3 id="sentence-filter-order-title" className="filter-group-title">
                排序
              </h3>
              <div
                data-testid="sentence-filter-order"
                role="group"
                aria-labelledby="sentence-filter-order-title"
                className="sheet-chips-flow"
              >
                {(
                  [
                    ["default", "原序"],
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
                原序按等级与主题排，同一场景的句子连在一起；随机打散「上一句是什么」的线索。
              </p>
            </section>

            <section className="sheet-section" aria-labelledby="sentence-filter-size-title">
              <h3 id="sentence-filter-size-title" className="filter-group-title">
                每页条数
              </h3>
              <div
                data-testid="sentence-filter-size"
                role="group"
                aria-labelledby="sentence-filter-size-title"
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
                data-testid="sentence-filter-reset"
                className="mobile-sheet-button"
                onClick={() =>
                  setDraft((current) => ({
                    group: "",
                    mode: "all",
                    topic: "",
                    title: "",
                    order: "default",
                    pageSize: current.pageSize,
                  }))
                }
              >
                清空筛选
              </button>
              <button
                type="button"
                data-testid="sentence-filter-done"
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
