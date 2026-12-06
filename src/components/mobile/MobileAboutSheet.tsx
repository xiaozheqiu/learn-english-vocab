import type { ReactNode } from "react";
import { Dialog, DialogDescription, DialogTitle, SheetContent } from "@/components/ui/sheet";
import { X } from "lucide-react";

export interface MobileAboutSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mastered: number;
  total: number;
  children: ReactNode;
}

/**
 * 移动端「关于」抽屉。
 *
 * 内容与桌面端完全相同（`AboutSection`），只是外壳不同：移动端贴底上滑、
 * 盖住列表；桌面端是右上角的浮层卡片（见 DesktopAboutCard）。
 * 内容只写一份 —— 关于页里全是说明文字与一两个动作，两套文案迟早不一致。
 */
export function MobileAboutSheet({
  open,
  onOpenChange,
  mastered,
  total,
  children,
}: MobileAboutSheetProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent data-testid="about-sheet" shape="bottom" shell="mobile" hideClose>
        <div className="flex min-h-0 flex-1 flex-col">
          <header className="mobile-about-header">
            <div className="mobile-about-title">
              <DialogTitle asChild>
                <strong>关于</strong>
              </DialogTitle>
              <DialogDescription className="tnum">
                已掌握 {mastered} 个 · 全库 {total} 条
              </DialogDescription>
            </div>
            <button
              type="button"
              className="mobile-icon-button"
              onClick={() => onOpenChange(false)}
              aria-label="关闭关于"
              title="关闭（Esc）"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>
          <div className="mobile-about-body">{children}</div>
        </div>
      </SheetContent>
    </Dialog>
  );
}
