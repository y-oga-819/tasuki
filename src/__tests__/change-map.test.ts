import { describe, expect, it } from "vitest";
import { BOX_HEIGHT, layoutChangeMap, type MapLayout, type MapNode } from "../utils/change-map";

/** 「使っている側 > 使われている側」の並びから作る */
function nodes(names: string[], links: string[]): MapNode[] {
  return names.map((name) => ({
    name,
    users: links
      .map((link) => link.split(" > "))
      .filter(([, used]) => used === name)
      .map(([user]) => names.indexOf(user)),
  }));
}

function overlaps({ boxes }: MapLayout): boolean {
  return boxes.some((a, i) =>
    boxes.some((b, j) => i < j && a.y === b.y && a.x < b.x + b.width && b.x < a.x + a.width),
  );
}

describe("layoutChangeMap", () => {
  it("使っている側を上、使われている側を下に置く", () => {
    const names = ["writeGate", "save", "writeGateFile", "writeCommitGate"];
    const links = ["writeGate > writeGateFile", "save > writeGateFile", "writeGateFile > writeCommitGate"];
    const { boxes, edges } = layoutChangeMap(nodes(names, links), 500);

    expect(boxes[0].y).toBe(boxes[1].y);
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
    expect(boxes[3].y).toBeGreaterThan(boxes[2].y);
    expect(edges.map((e) => [names[e.user], names[e.used]].join(" > "))).toEqual(links);
  });

  it("線は、使っている側の下から、使われている側の上へ引く", () => {
    const { boxes, edges } = layoutChangeMap(nodes(["a", "b"], ["a > b"]), 500);
    const numbers = edges[0].path.match(/[\d.]+/g)!.map(Number);
    expect(numbers[1]).toBe(boxes[0].y + BOX_HEIGHT);
    expect(numbers.at(-1)).toBe(boxes[1].y - 3);
  });

  it("1段に並びきらないときは次の段に送り、重ねない", () => {
    const names = ["Panel", ...Array.from({ length: 12 }, (_, i) => `handleSomething${i}`)];
    const layout = layoutChangeMap(nodes(names, names.slice(1).map((n) => `Panel > ${n}`)), 500);

    expect(overlaps(layout)).toBe(false);
    expect(new Set(layout.boxes.map((b) => b.y)).size).toBeGreaterThan(4);
    for (const box of layout.boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
    }
  });

  it("段をまたぐ線は、間の段の箱を避ける", () => {
    const layout = layoutChangeMap(nodes(["a", "middle", "c"], ["a > middle", "middle > c", "a > c"]), 500);
    const middle = layout.boxes[1];
    const long = layout.edges.find((e) => e.user === 0 && e.used === 2)!;
    // 通り道は、箱の高さの分だけまっすぐ下りる
    const laneX = Number(long.path.match(/L([\d.]+),/)![1]);
    expect(laneX < middle.x || laneX > middle.x + middle.width).toBe(true);
  });

  it("互いに呼び合う関数も、自分を呼ぶ関数も並べられる", () => {
    const layout = layoutChangeMap(nodes(["a", "b"], ["a > b", "b > a", "a > a"]), 500);
    expect(layout.edges).toHaveLength(2);
    expect(layout.boxes[0].y).not.toBe(layout.boxes[1].y);
  });

  it("つながりのない関数は、図の下にまとめる", () => {
    const { boxes, unlinkedTop } = layoutChangeMap(nodes(["alone", "a", "b"], ["a > b"]), 500);
    expect(unlinkedTop).toBeGreaterThanOrEqual(boxes[2].y + BOX_HEIGHT);
    expect(boxes[0].y).toBeGreaterThan(unlinkedTop!);
  });

  it("図が幅より小さいときは、真ん中に置く", () => {
    const { boxes, width } = layoutChangeMap(nodes(["a", "b", "c"], ["a > b", "a > c"]), 500);
    const left = Math.min(...boxes.map((b) => b.x));
    const right = Math.max(...boxes.map((b) => b.x + b.width));
    expect(Math.round(left)).toBe(Math.round(width - right));
  });
});
