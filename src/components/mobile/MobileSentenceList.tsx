import { Fragment, useEffect, useRef } from "react";
import { ListFilter } from "lucide-react";
import { MasteryToggle } from "@/components/shared/MasteryToggle";
import { SentenceChinese, SentenceEnglish } from "@/components/shared/SentenceText";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pager } from "@/components/shared/Pager";
import { MobileSentenceFilterSheet } from "./MobileSentenceFilterSheet";
import { useSentenceList } from "@/hooks/useSentenceList";
import type { VocabStore } from "@/hooks/useVocabStore";
import { publishTabProgress } from "@/lib/tabProgress";

export interface MobileSentenceListProps {
  store: VocabStore;
  /**
   * 这一页当前是否可见。
   *
   * `PageSlot` 让两页都常驻（保住滚动位置），于是两个搜索框同时挂在文档里。
   * `useSearchShortcut` 若无条件注册，按 `/` 会两边都抢焦点 —— 后注册的那个赢，
   * 表现为「在词表按 / 结果焦点跑到短句的搜索框」。所以显式传可见性。
   */
  active: boolean;
}

/**
 * 移动端短句页。
 *
 * 形态与词表一致（工具行 → 进度 → 列表 → 固定分页），但每行内容是
 * 「英文整句 / 中文整句 / 元信息」三行：短句没有主次，中文不是注释。
 */
export function MobileSentenceList({ store, active }: MobileSentenceListProps) {
  const list = useSentenceList(store, active);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = `${list.view.group}|${list.view.topic}|${list.view.title}|${list.view.mode}|${list.view.order}|${list.current}`;
  const lastKey = useRef(scrollKey);
  useEffect(() => {
    if (lastKey.current === scrollKey) return;
    lastKey.current = scrollKey;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scrollKey]);

  /*
   * 把本组进度发布给导航，取代页面里的那行进度条。
   *
   * 「已掌握 0/309 · 0%」这行占掉 24px，而它要说的就是导航 tab 上那串数字。
   * 挪过去之后一屏多放一条句子。
   */
  useEffect(() => {
    publishTabProgress({
      scope: list.view.group ? "本组" : "全库",
      mastered: list.progress.mastered,
      total: list.progress.total,
    });
    return () => publishTabProgress(null);
  }, [list.progress.mastered, list.progress.total, list.view.group]);

  return (
    <div className="mobile-page">
      <div>
        {/*
          没有搜索框：筛选已经能到「来源 → 主题 → 单元」这一层，最深的单元
          只有十几条。再加一个关键字搜索既没有真需求，又会推翻「界面上最大
          加载量就是一个主题那一片」这条约束（搜索必须跨全库才能答得准）。
        */}
        <div className="mobile-tools mobile-tools-single">
          <MobileSentenceFilterSheet controller={list} />
        </div>
      </div>

      <div ref={scrollRef} className="mobile-list">
        {list.loading ? (
          <p className="desktop-status" role="status">
            正在载入短句…
          </p>
        ) : list.empty ? (
          <EmptyState
            className="mobile-empty"
            icon={<ListFilter aria-hidden="true" />}
            reason={
              list.view.mode === "done"
                ? "这一组还没有标记已掌握的句子"
                : "这一组里没有符合条件的句子"
            }
            hint="换个来源或主题再看。"
            onReset={list.reset}
          />
        ) : (
          <ol
            className="mobile-entries"
            role="list"
            aria-label="短句"
            start={list.pageStart + 1}
            data-testid="sentence-entries"
            data-total={list.filtered.length}
          >
            {list.rows.map((sentence, index) => (
              <Fragment key={sentence.key}>
                {/*
                  单元分组头：只在单元切换处出现一次。
                  早先每行都印「主题 · 单元」，20 行重复 20 次 —— 实测首页
                  主题只有 1 个值、单元 2 个值，等于一屏里全是同一句话。
                */}
                {list.groupHeaders[index] && (
                  <li className="mobile-group-header" data-testid="sentence-group-header">
                    <span className="sentence-topic">{sentence.topic}</span>
                    {sentence.title && (
                      <span className="sentence-title" data-testid="sentence-title">
                        {sentence.title}
                      </span>
                    )}
                  </li>
                )}
                <li
                  data-key={sentence.key}
                  data-row-index={list.pageStart + index + 1}
                  className="mobile-entry mobile-sentence"
                >
                  <div className="mobile-entry-text">
                    <SentenceEnglish sentence={sentence} />
                    <SentenceChinese sentence={sentence} />
                  </div>
                  <MasteryToggle
                    mastered={store.mastered.has(sentence.key)}
                    label={`已掌握 ${sentence.en}`}
                    onToggle={() =>
                      list.toggleMastery(sentence.key, !store.mastered.has(sentence.key))
                    }
                  />
                </li>
              </Fragment>
            ))}
          </ol>
        )}
      </div>

      {!list.loading && !list.empty && (
        <footer className="mobile-footer">
          <Pager
            page={list.current}
            pages={list.pages}
            onPage={list.setPage}
            inputId="sentence-page-jump"
          />
        </footer>
      )}
    </div>
  );
}
