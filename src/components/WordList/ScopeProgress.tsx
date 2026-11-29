import { Progress } from "@/components/ui/progress";
import type { ScopeProgressInfo } from "@/lib/listView";
import { bucketLabel } from "@/lib/types";

export function ScopeProgress({ progress }: { progress: ScopeProgressInfo }) {
  const label = bucketLabel(progress.scope);
  const percent = Math.round(progress.ratio * 100);
  const percentLabel = percent === 0 && progress.mastered > 0 ? "<1%" : `${percent}%`;

  return (
    <div
      data-testid="scope-progress"
      data-scope={progress.scope}
      data-mastered={progress.mastered}
      data-total={progress.total}
      className="word-scope tnum"
    >
      <span className="word-scope-label">{label}</span>
      <p className="word-scope-count">
        已掌握 <strong>{progress.mastered}</strong> / {progress.total}
      </p>
      <Progress
        value={progress.ratio * 100}
        label={`${label} 掌握进度 ${percentLabel}`}
        className="word-scope-track h-1"
      />
      <span className="word-scope-percent" aria-hidden="true">
        {percentLabel}
      </span>
    </div>
  );
}
