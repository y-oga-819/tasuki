import { describe, it, expect } from "vitest";
import {
  buildFileTree,
  buildPathTree,
  flattenTree,
  collapseNode,
  sortTreeNodes,
  type FileTreeNode,
} from "../utils/file-tree";
import type { FileDiff } from "../types";

/* ── 補助関数 ── */

/** テスト用の、最小限の FileDiff を作る */
function fd(path: string): FileDiff {
  return {
    file: {
      path,
      old_path: null,
      status: "modified",
      additions: 1,
      deletions: 0,
      is_binary: false,
      is_generated: false,
    },
    hunks: [],
    old_content: null,
    new_content: null,
  };
}

function leaf(name: string, path: string): FileTreeNode {
  return { name, path, isDir: false, children: [] };
}

function dir(
  name: string,
  path: string,
  children: FileTreeNode[],
): FileTreeNode {
  return { name, path, isDir: true, children };
}

/* ── collapseNode ── */

describe("collapseNode", () => {
  it("子が1つだけのフォルダの連なりを、1つにまとめる", () => {
    // src -> components -> Button.tsx
    const node = dir("src", "src", [
      dir("components", "src/components", [leaf("Button.tsx", "src/components/Button.tsx")]),
    ]);
    const result = collapseNode(node);
    expect(result.name).toBe("src/components");
    expect(result.path).toBe("src/components");
    expect(result.isDir).toBe(true);
    expect(result.children).toHaveLength(1);
    expect(result.children[0].name).toBe("Button.tsx");
  });

  it("子が複数あるフォルダは、まとめない", () => {
    const node = dir("src", "src", [
      leaf("a.ts", "src/a.ts"),
      leaf("b.ts", "src/b.ts"),
    ]);
    const result = collapseNode(node);
    expect(result.name).toBe("src");
    expect(result.children).toHaveLength(2);
  });

  it("たった1つの子がファイルなら、まとめない", () => {
    const node = dir("src", "src", [leaf("index.ts", "src/index.ts")]);
    const result = collapseNode(node);
    expect(result.name).toBe("src");
    expect(result.children).toHaveLength(1);
  });

  it("何段も続く、子が1つだけの連なりをまとめる", () => {
    // a -> b -> c -> file.ts
    const node = dir("a", "a", [
      dir("b", "a/b", [
        dir("c", "a/b/c", [leaf("file.ts", "a/b/c/file.ts")]),
      ]),
    ]);
    const result = collapseNode(node);
    expect(result.name).toBe("a/b/c");
    expect(result.path).toBe("a/b/c");
  });

  it("ファイルは、そのまま返す", () => {
    const node = leaf("file.ts", "file.ts");
    const result = collapseNode(node);
    expect(result).toEqual(node);
  });
});

/* ── sortTreeNodes ── */

describe("sortTreeNodes", () => {
  it("フォルダをファイルより前に並べる", () => {
    const nodes: FileTreeNode[] = [
      leaf("z.ts", "z.ts"),
      dir("a", "a", []),
    ];
    const result = sortTreeNodes(nodes);
    expect(result[0].name).toBe("a");
    expect(result[1].name).toBe("z.ts");
  });

  it("同じ種類の中では、アルファベット順に並べる", () => {
    const nodes: FileTreeNode[] = [
      leaf("c.ts", "c.ts"),
      leaf("a.ts", "a.ts"),
      leaf("b.ts", "b.ts"),
    ];
    const result = sortTreeNodes(nodes);
    expect(result.map((n) => n.name)).toEqual(["a.ts", "b.ts", "c.ts"]);
  });

  it("下の階層も並べ替える", () => {
    const nodes: FileTreeNode[] = [
      dir("src", "src", [
        leaf("z.ts", "src/z.ts"),
        leaf("a.ts", "src/a.ts"),
      ]),
    ];
    const result = sortTreeNodes(nodes);
    expect(result[0].children.map((n) => n.name)).toEqual(["a.ts", "z.ts"]);
  });
});

/* ── buildFileTree ── */

describe("buildFileTree", () => {
  it("ファイルがなければ、空の配列を返す", () => {
    expect(buildFileTree([])).toEqual([]);
  });

  it("ルートにあるファイルは、階層を作らずに並べる", () => {
    const tree = buildFileTree([fd("a.ts"), fd("b.ts")]);
    expect(tree).toHaveLength(2);
    expect(tree[0].name).toBe("a.ts");
    expect(tree[0].isDir).toBe(false);
    expect(tree[1].name).toBe("b.ts");
  });

  it("フォルダの階層を作る", () => {
    const tree = buildFileTree([
      fd("src/components/Button.tsx"),
      fd("src/components/Input.tsx"),
      fd("src/index.ts"),
    ]);
    // src がルートのフォルダになる
    expect(tree).toHaveLength(1);
    expect(tree[0].isDir).toBe(true);
    expect(tree[0].name).toBe("src");
    // src の子は、components フォルダと index.ts の2つ
    expect(tree[0].children).toHaveLength(2);
    // フォルダが先、ファイルがあと
    expect(tree[0].children[0].name).toBe("components");
    expect(tree[0].children[0].isDir).toBe(true);
    expect(tree[0].children[1].name).toBe("index.ts");
  });

  it("子が1つだけのフォルダをまとめる", () => {
    const tree = buildFileTree([fd("src/utils/helpers/format.ts")]);
    // src/utils/helpers が1つにまとまる
    expect(tree).toHaveLength(1);
    expect(tree[0].isDir).toBe(true);
    expect(tree[0].name).toBe("src/utils/helpers");
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].name).toBe("format.ts");
  });

  it("fileDiff は、元のオブジェクトをそのまま持つ", () => {
    const file = fd("README.md");
    const tree = buildFileTree([file]);
    expect(tree[0].fileDiff).toBe(file);
  });

  it("ルートのフォルダが複数あっても、それぞれ分ける", () => {
    const tree = buildFileTree([
      fd("src/a.ts"),
      fd("src/b.ts"),
      fd("lib/c.ts"),
    ]);
    expect(tree).toHaveLength(2);
    expect(tree.map((n) => n.name).sort()).toEqual(["lib", "src"]);
  });
});

/* ── buildPathTree ── */

describe("buildPathTree", () => {
  it("パスがなければ、空の配列を返す", () => {
    expect(buildPathTree([])).toEqual([]);
  });

  it("パスから階層を作る", () => {
    const tree = buildPathTree(["docs/guide.md", "docs/api.md"]);
    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("docs");
    expect(tree[0].children).toHaveLength(2);
  });

  it("fileDiff は付けない", () => {
    const tree = buildPathTree(["a.md"]);
    expect(tree[0].fileDiff).toBeUndefined();
  });

  it("buildFileTree と同じように、子が1つだけのフォルダをまとめる", () => {
    const tree = buildPathTree(["a/b/c/file.md"]);
    expect(tree[0].name).toBe("a/b/c");
  });
});

/* ── flattenTree ── */

describe("flattenTree", () => {
  const tree: FileTreeNode[] = [
    dir("src", "src", [
      dir("components", "src/components", [
        leaf("Button.tsx", "src/components/Button.tsx"),
        leaf("Input.tsx", "src/components/Input.tsx"),
      ]),
      leaf("index.ts", "src/index.ts"),
    ]),
    leaf("README.md", "README.md"),
  ];

  it("何も閉じていなければ、すべて並べる", () => {
    const flat = flattenTree(tree, new Set());
    expect(flat).toHaveLength(6);
    expect(flat.map((f) => f.node.name)).toEqual([
      "src",
      "components",
      "Button.tsx",
      "Input.tsx",
      "index.ts",
      "README.md",
    ]);
  });

  it("階層の深さを正しく付ける", () => {
    const flat = flattenTree(tree, new Set());
    expect(flat.map((f) => f.depth)).toEqual([0, 1, 2, 2, 1, 0]);
  });

  it("閉じたフォルダの子は飛ばす", () => {
    const collapsed = new Set(["src/components"]);
    const flat = flattenTree(tree, collapsed);
    // src、components(閉じているので子は出ない)、index.ts、README.md
    expect(flat).toHaveLength(4);
    expect(flat.map((f) => f.node.name)).toEqual([
      "src",
      "components",
      "index.ts",
      "README.md",
    ]);
  });

  it("ルートのフォルダを閉じる", () => {
    const collapsed = new Set(["src"]);
    const flat = flattenTree(tree, collapsed);
    // src(閉じている)、README.md
    expect(flat).toHaveLength(2);
    expect(flat.map((f) => f.node.name)).toEqual(["src", "README.md"]);
  });

  it("階層が空なら、空の配列を返す", () => {
    expect(flattenTree([], new Set())).toEqual([]);
  });

  it("すべてのフォルダを閉じても動く", () => {
    const collapsed = new Set(["src", "src/components"]);
    const flat = flattenTree(tree, collapsed);
    expect(flat).toHaveLength(2);
  });
});
