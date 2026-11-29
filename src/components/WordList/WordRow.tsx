import { memo } from "react";
import { Check } from "lucide-react";
import { isMobile, transUrl } from "@/lib/trans";
import type { Word } from "@/lib/types";
import type { WordFamily } from "@/lib/words";

export interface WordRowProps {
  word: Word;
  index: number;
  mastered: boolean;
  onToggleMastery: (key: string, next: boolean) => void;
  family?: WordFamily;
  familyLoading: boolean;
}

export const WordRow = memo(function WordRow({
  word,
  index,
  mastered,
  onToggleMastery,
  family,
  familyLoading,
}: WordRowProps) {
  const forms = [...(family?.i ?? []), ...(family?.d ?? [])];

  return (
    <li
      data-key={word.key}
      data-row-index={index}
      data-forms={forms.length}
      className="dictionary-entry"
    >
      <div className="dictionary-entry-text">
        <a
          href={transUrl(word.word)}
          target={isMobile ? undefined : "_blank"}
          rel="noopener noreferrer"
          lang="en"
          data-testid="word-headword"
          className="dictionary-headword word-serif"
        >
          {word.word}
        </a>

        {forms.length > 0 && (
          <p lang="en" data-testid="word-forms" className="dictionary-forms">
            {forms.map((form, position) => (
              <span key={`${position}-${form}`}>
                <a
                  href={transUrl(form)}
                  target={isMobile ? undefined : "_blank"}
                  rel="noopener noreferrer"
                >
                  {form}
                </a>
                {position < forms.length - 1 && ", "}
              </span>
            ))}
          </p>
        )}
        {forms.length === 0 && familyLoading && word.familySize > 0 && (
          <span className="dictionary-forms" aria-hidden="true">
            …
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => onToggleMastery(word.key, !mastered)}
        aria-pressed={mastered}
        aria-label={`已掌握 ${word.word}`}
        title={mastered ? "取消标记已掌握" : "标记已掌握"}
        className="dictionary-mastery"
      >
        <span className="dictionary-check" aria-hidden="true">
          <Check size={14} strokeWidth={2.5} />
        </span>
      </button>
    </li>
  );
});
