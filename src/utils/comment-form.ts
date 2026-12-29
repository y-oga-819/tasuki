import { useEditorStore } from "../store/editorStore";
import type { FileDiff } from "../types";
import { toLineRange } from "./diff-utils";

/** 選択中の行に、コメントの入力欄を開く。もう開いているときと、行を選んでいないときは、何もしない */
export function openCommentFormAtSelection(files: FileDiff[]): boolean {
  const { lineSelection, commentFormTarget, setCommentFormTarget } = useEditorStore.getState();
  const fileDiff = files.find((f) => f.file.path === lineSelection?.file);
  if (commentFormTarget || !lineSelection || !fileDiff) return false;
  setCommentFormTarget({
    filePath: lineSelection.file,
    range: toLineRange(fileDiff, lineSelection.range),
  });
  return true;
}
