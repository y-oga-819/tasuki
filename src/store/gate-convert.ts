import type {
  GateThread,
  GateDocThread,
  GateComment,
  LineRange,
  ReviewThread,
  ReviewComment,
  DocComment,
} from "../types";

/** GateThread[](gate ファイル)を ReviewThread[](ストア)に変換する */
export function gateToThreads(gateThreads: GateThread[]): ReviewThread[] {
  return gateThreads.filter((gt) => gt.comments.length > 0).map((gt) => {
    const [first, ...rest] = gt.comments;
    const range: LineRange = {
      line_start: gt.line_start,
      start_side: gt.start_side ?? "additions",
      line_end: gt.line_end,
      end_side: gt.end_side ?? "additions",
    };
    const root: ReviewComment = {
      ...range,
      id: first.id,
      file_path: gt.file,
      code_snippet: gt.code_snippet,
      body: first.body,
      type: first.type,
      created_at: first.created_at,
      author: first.author,
    };
    const replies: ReviewComment[] = rest.map((c) => ({
      ...range,
      id: c.id,
      file_path: gt.file,
      code_snippet: "",
      body: c.body,
      type: c.type,
      created_at: c.created_at,
      author: c.author,
    }));
    return {
      root,
      replies,
      resolved: gt.resolved,
      resolved_at: gt.resolved_at,
    };
  });
}

/** ReviewThread[](ストア)を GateThread[](gate ファイル)に変換する */
export function threadsToGate(threads: ReviewThread[]): GateThread[] {
  return threads.map((t) => {
    const toGateComment = (c: ReviewComment): GateComment => ({
      id: c.id,
      body: c.body,
      author: c.author,
      type: c.type,
      created_at: c.created_at,
    });
    return {
      id: t.root.id,
      file: t.root.file_path,
      line_start: t.root.line_start,
      start_side: t.root.start_side,
      line_end: t.root.line_end,
      end_side: t.root.end_side,
      code_snippet: t.root.code_snippet,
      resolved: t.resolved,
      resolved_at: t.resolved_at,
      comments: [toGateComment(t.root), ...t.replies.map(toGateComment)],
    };
  });
}

/** GateDocThread[](gate ファイル)を DocComment[](ストア)に変換する */
export function gateDocToDocComments(gateDocThreads: GateDocThread[]): DocComment[] {
  return gateDocThreads.filter((gdt) => gdt.comments.length > 0).map((gdt) => {
    const first = gdt.comments[0];
    return {
      id: first.id,
      file_path: gdt.file,
      section: gdt.section,
      body: first.body,
      type: first.type,
      created_at: first.created_at,
      author: first.author,
      resolved: gdt.resolved,
      resolved_at: gdt.resolved_at,
    };
  });
}

/** DocComment[](ストア)を GateDocThread[](gate ファイル)に変換する */
export function docCommentsToGateDoc(docComments: DocComment[]): GateDocThread[] {
  return docComments.map((dc) => ({
    id: dc.id,
    file: dc.file_path,
    section: dc.section,
    resolved: dc.resolved,
    resolved_at: dc.resolved_at,
    comments: [
      {
        id: dc.id,
        body: dc.body,
        author: dc.author,
        type: dc.type,
        created_at: dc.created_at,
      },
    ],
  }));
}
