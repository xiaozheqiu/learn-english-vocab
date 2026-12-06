/**
 * 跨组件的公共 props 契约。
 *
 * 两个壳都吃同一个 `ShellProps`：壳内部怎么摆是它自己的事，但
 * 「有哪些东西要摆」必须一致 —— 否则给桌面加了入口、移动端忘了加，
 * 这类偏差只有用户会发现。
 */
import type { VocabStore } from "@/hooks/useVocabStore";
import type { PwaUpdate } from "@/hooks/usePwaUpdate";
import type { Route } from "@/lib/route";

export interface InstallPrompt {
  prompt: () => Promise<void>;
}

export interface ShellProps {
  store: VocabStore;
  route: Route;
  aboutOpen: boolean;
  onAboutOpenChange: (open: boolean) => void;
  installPrompt: InstallPrompt | null;
  onInstall: () => void;
  update: PwaUpdate;
  /** 密码登录；返回错误文案，成功返回 null。未配置 Supabase 时不渲染这块 */
  onLogin: (password: string) => Promise<string | null>;
  onSignOut: () => void;
}

export type { VocabStore };
