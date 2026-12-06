import { Facet } from "@/components/shared/Facet";
import type { SentenceListController } from "@/hooks/useSentenceList";
import { chooseFacetControl } from "@/lib/facets";

const MODES = [
  { value: "all", label: "全部" },
  { value: "todo", label: "未掌握" },
  { value: "done", label: "已掌握" },
] as const;

/**
 * 桌面端短句页的左侧工具列。
 *
 * 层次比词表深一级（来源 → 主题 → 单元），所以做成三段可折叠的目录感列表：
 * 来源一行、主题两列、单元一行一个（标题长，两列会挤成省略号）。
 *
 * 与词表一样没有「确定」：点哪一层就立刻收敛。
 */
export function SentenceSidebar({ controller }: { controller: SentenceListController }) {
  const { view, groupOptions, setGroup, setMode, setTopic, setTitle } = controller;

  const topics = controller.topicsOfGroup(view.group);
  const titles = view.topic
    ? controller.titlesFor({
        group: view.group,
        mode: "all",
        topic: view.topic,
        title: "",
      })
    : [];

  /*
   * 三个维度各自选形态。
   *
   * 判断依据是「选项数」与「最长名字」，两条都看（见 lib/facets.ts）。
   * 实测量级差别极大：来源固定 9 个 4 字名；主题 2–27 个、名字 2 到 46 字符；
   * 单元 1–100 个、名字一律是整句。所以这里不能一刀切。
   */
  const groupControl = chooseFacetControl(
    groupOptions.map((item) => item.label),
    "desktop",
  );
  const topicControl = chooseFacetControl(topics, "desktop");
  const titleControl = chooseFacetControl(titles, "desktop");

  return (
    <aside className="desktop-sidebar" aria-label="短句工具">
      <section className="desktop-facet" aria-labelledby="desktop-group-title">
        <h2 id="desktop-group-title" className="desktop-facet-title">
          来源
        </h2>
        {/*
          这里**没有「全部来源」**：它是唯一需要拉全量（34 片 / 39701 条）的入口，
          去掉之后界面上能到达的最大加载量就是「一个主题所在的那一片」。
        */}
        <Facet
          ariaLabel="来源"
          control={groupControl}
          testId="sentence-filter-group"
          value={view.group}
          onChange={setGroup}
          /*
           * 自动列数：名字 4 字 + 条数（最多 5 位，如 `16790`）自然占约 8rem，
           * 侧栏 20rem 宽时一排放两列；将来加长名字的来源，列数自己会让位。
           */
          columns="auto"
          options={groupOptions.map((item) => ({
            value: item.id,
            label: item.label,
            count: item.count,
          }))}
        />
      </section>

      {topics.length > 0 && (
        <section className="desktop-facet" aria-labelledby="desktop-topic-title">
          <h2 id="desktop-topic-title" className="desktop-facet-title">
            主题
            <span className="desktop-facet-count tnum">{topics.length}</span>
          </h2>
          <Facet
            ariaLabel="主题"
            control={topicControl}
            testId="sentence-filter-topic"
            value={view.topic}
            onChange={setTopic}
            options={topics.map((item) => ({ value: item, label: item }))}
            columns="auto"
          />
        </section>
      )}

      {view.topic && titles.length > 0 && (
        <section className="desktop-facet" aria-labelledby="desktop-title-title">
          <h2 id="desktop-title-title" className="desktop-facet-title">
            单元
            <span className="desktop-facet-count tnum">{titles.length}</span>
          </h2>
          <Facet
            ariaLabel="单元"
            control={titleControl}
            testId="sentence-filter-title"
            value={view.title}
            onChange={setTitle}
            columns="auto"
            options={[
              { value: "", label: "全部单元" },
              ...titles.map((item) => ({ value: item, label: item })),
            ]}
          />
        </section>
      )}

      <section className="desktop-facet" aria-labelledby="desktop-mode-title-s">
        <h2 id="desktop-mode-title-s" className="desktop-facet-title">
          掌握状态
        </h2>
        <div
          className="desktop-segment-wide"
          role="group"
          aria-labelledby="desktop-mode-title-s"
          data-testid="sentence-filter-mode"
        >
          {MODES.map((item) => (
            <button
              key={item.value}
              type="button"
              className="filter-chip"
              aria-pressed={view.mode === item.value}
              onClick={() => setMode(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {controller.progress.total > 0 && (
        <div
          className="desktop-scope tnum"
          data-testid="sentence-scope-progress"
          data-mastered={controller.progress.mastered}
          data-total={controller.progress.total}
        >
          <div className="desktop-scope-label">{view.group ? "本组" : "全库"}</div>
          <p className="desktop-scope-count">
            已掌握 <strong>{controller.progress.mastered}</strong> / {controller.progress.total}
          </p>
          <div className="desktop-scope-track" aria-hidden="true">
            <span style={{ width: `${controller.progress.ratio * 100}%` }} />
          </div>
        </div>
      )}
    </aside>
  );
}
