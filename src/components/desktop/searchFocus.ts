import { useEffect, type RefObject } from "react";

/**
 * 桌面端「谁现在是搜索框」的注册表。
 *
 * 顶栏的搜索命令、`/`、`⌘F` 都指向**当前页面**那个搜索框，而搜索框在页面
 * 组件内部（词表与短句各有自己的）。用一个极小的注册表把它暴露给顶栏，
 * 比把 ref 穿过三四层 props 干净。
 *
 * 同一时刻只有一页在渲染，所以后注册者覆盖前者是对的；页面卸载时清掉，
 * 免得顶栏对着一个已经不在文档里的节点调 focus()。
 */
let current: (() => void) | null = null;

export function focusCurrentSearch(): void {
  current?.();
}

export function useRegisterSearch(ref: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const focus = () => {
      ref.current?.focus();
      ref.current?.select();
    };
    current = focus;
    return () => {
      if (current === focus) current = null;
    };
  }, [ref]);
}
