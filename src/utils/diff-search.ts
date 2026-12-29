import type { FileDiff } from "../types";

/** ファイルの差分に、検索する文字が含まれるか。大文字と小文字は区別しない */
export function fileContainsText(fileDiff: FileDiff, query: string): boolean {
  if (!query) return false;
  const q = query.toLowerCase();
  const has = (text: string | null) => text !== null && text.toLowerCase().includes(q);
  return (
    has(fileDiff.old_content) ||
    has(fileDiff.new_content) ||
    fileDiff.hunks.some((hunk) => hunk.lines.some((line) => has(line.content)))
  );
}

interface PiecePosition {
  piece: number;
  offset: number;
}

export interface PieceMatch {
  start: PiecePosition;
  end: PiecePosition;
}

/**
 * 1 行の文字から、検索する文字をすべて探す。大文字と小文字は区別しない。
 *
 * コードの行は色分けのために細かく分かれているので(例: "const" と " foo")、
 * つなげてから探し、見つけた位置を元の断片の番号と位置に戻す。
 */
export function findInPieces(pieces: string[], query: string): PieceMatch[] {
  if (!query) return [];
  const text = pieces.join("").toLowerCase();
  const q = query.toLowerCase();

  const positionOf = (index: number): PiecePosition => {
    let piece = 0;
    let offset = index;
    while (offset >= pieces[piece].length) {
      offset -= pieces[piece].length;
      piece += 1;
    }
    return { piece, offset };
  };

  const matches: PieceMatch[] = [];
  for (let at = text.indexOf(q); at !== -1; at = text.indexOf(q, at + 1)) {
    const last = positionOf(at + q.length - 1);
    matches.push({
      start: positionOf(at),
      end: { piece: last.piece, offset: last.offset + 1 },
    });
  }
  return matches;
}
