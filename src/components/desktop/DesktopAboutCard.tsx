import type { ReactNode } from "react";
import { Dialog, DialogDescription, DialogTitle, SheetContent } from "@/components/ui/sheet";
import { X } from "lucide-react";

export interface DesktopAboutCardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mastered: number;
  total: number;
  children: ReactNode;
}

/**
 * 桌面端「关于」浮层。
 *
 * 不是抽屉、也不是居中弹窗 —— 是从右上角滑下、贴着顶栏的卡片。
 * 桌面用户在看关于页时往往还想瞄一眼下面的词表（比如确认「全库 4955 条」），
 * 而居中的模态会把整个屏幕压黑。内容与移动端完全相同，只是外壳不同。
 */
export function DesktopAboutCard({
  open,
  onOpenChange,
  mastered,
  total,
  children,
}: DesktopAboutCardProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent data-testid="about-sheet" shape="card" shell="desktop" hideClose>
        <header className="about-card-header">
          <div className="about-card-title">
            <DialogTitle asChild>
              <strong>关于</strong>
            </DialogTitle>
            <DialogDescription className="tnum">
              已掌握 {mastered} 个 · 全库 {total} 条
            </DialogDescription>
          </div>
          <button
            type="button"
            className="desktop-icon-button"
            onClick={() => onOpenChange(false)}
            aria-label="关闭关于"
            title="关闭（Esc）"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className="about-card-body">{children}</div>
      </SheetContent>
    </Dialog>
  );
}
