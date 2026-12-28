import { describe, it, expect } from "vitest";
import { shownContents } from "../utils/shown-contents";
import type { DiffFile, DiffResult } from "../types";

const diffOf = (...files: Partial<DiffFile>[]): DiffResult => ({
  files: files.map((file) => ({
    file: {
      path: "a.ts",
      old_path: null,
      status: "modified",
      additions: 0,
      deletions: 0,
      is_binary: false,
      is_generated: false,
      ...file,
    },
    hunks: [],
    old_content: null,
    new_content: null,
  })),
  stats: { files_changed: files.length, additions: 0, deletions: 0 },
});

describe("shownContents", () => {
  it("画面に出ているファイルの中身を、パスごとに返す", () => {
    const diff = diffOf(
      { path: "a.ts", content_hash: "111" },
      { path: "b.ts", status: "deleted", content_hash: "deleted" },
    );
    expect(shownContents(diff)).toEqual({ "a.ts": "111", "b.ts": "deleted" });
  });

  it("名前を変えたファイルは、元の名前を消したことも含める", () => {
    const diff = diffOf({ path: "new.ts", old_path: "old.ts", status: "renamed", content_hash: "111" });
    expect(shownContents(diff)).toEqual({ "old.ts": "deleted", "new.ts": "111" });
  });

  it("中身のハッシュを取れないファイルは含めない", () => {
    expect(shownContents(diffOf({ content_hash: null }))).toEqual({});
    expect(shownContents(null)).toEqual({});
  });
});
