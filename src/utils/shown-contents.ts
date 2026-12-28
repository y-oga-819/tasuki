import type { DiffResult } from "../types";

/**
 * 画面に出ている中身を「パス → 中身のハッシュ」で返す。承認はこの中身に付ける。
 * 名前を変えたファイルは、元の名前のほうを「消した」として足す。
 */
export function shownContents(diff: DiffResult | null): Record<string, string> {
  const shown: Record<string, string> = {};
  for (const { file } of diff?.files ?? []) {
    if (file.old_path) shown[file.old_path] = "deleted";
    if (file.content_hash) shown[file.path] = file.content_hash;
  }
  return shown;
}
