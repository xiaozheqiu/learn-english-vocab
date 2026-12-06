import { useEffect, useState } from "react";
import { subscribeTabProgress, type TabProgress } from "@/lib/tabProgress";

/**
 * 订阅当前板块进度。
 *
 * 两处要用同一份数：页面里的进度行要显示它，导航 tab 的标签也要显示它。
 * 一边是「发布者」，一边是「订阅者」，两者互不 import 对方的组件。
 */
export function useTabProgress(): TabProgress | null {
  const [progress, setProgress] = useState<TabProgress | null>(null);
  useEffect(() => subscribeTabProgress(setProgress), []);
  return progress;
}
