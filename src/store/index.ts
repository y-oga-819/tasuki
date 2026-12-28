/**
 * ストアの入口。
 *
 * ストアは、それぞれのファイルから直接 import する:
 *   import { useUiStore }      from "../store/uiStore";
 *   import { useDiffStore }    from "../store/diffStore";
 *   import { useDocStore }     from "../store/docStore";
 *   import { useEditorStore }  from "../store/editorStore";
 *   import { useReviewStore }  from "../store/reviewStore";
 */

import { useUiStore } from "./uiStore";
import { useDiffStore } from "./diffStore";
import { useDocStore } from "./docStore";
import { useEditorStore } from "./editorStore";
import { useReviewStore } from "./reviewStore";

export { useUiStore, useDiffStore, useDocStore, useEditorStore, useReviewStore };

// 以前からこのファイルで公開している型
export type { CommentFormTarget } from "./editorStore";
export type { DiffOverflow } from "./uiStore";

// 開発中だけ、E2E テスト用にすべてのストアをまとめて公開する。
// E2E テストは __zustandStore.getState().someAction(...) の形で呼ぶ。
if (import.meta.env.DEV && typeof window !== "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).__zustandStore = {
    getState: () => ({
      ...useUiStore.getState(),
      ...useDiffStore.getState(),
      ...useDocStore.getState(),
      ...useEditorStore.getState(),
      ...useReviewStore.getState(),
    }),
  };
}
