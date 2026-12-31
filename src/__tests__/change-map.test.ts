import { describe, expect, it } from "vitest";
import {
  BOX_HEIGHT,
  closedGroupSize,
  edgesTouching,
  GROUP_BUTTON_HEIGHT,
  groupMethods,
  layoutChangeMap,
  layoutGroupFrame,
  mapNodes,
  type MapLayout,
  type MapNode,
} from "../utils/change-map";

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

function overlaps({ boxes }: Pick<MapLayout, "boxes">): boolean {
  return boxes.some((a, i) =>
    boxes.some(
      (b, j) =>
        i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
    ),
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

  describe("高い箱があるとき", () => {
    // tall と short が同じ段に並び、どちらも used を使っている
    const [tall, short, used] = nodes(["tall", "short", "used"], ["tall > used", "short > used"]);
    const { boxes, edges, height } = layoutChangeMap([{ ...tall, size: { width: 200, height: 120 } }, short, used], 500);

    it("次の段を、高い箱の下に置く", () => {
      expect(boxes[0]).toMatchObject({ y: boxes[1].y, width: 200, height: 120 });
      expect(boxes[1].height).toBe(BOX_HEIGHT);
      expect(boxes[2].y).toBeGreaterThan(boxes[0].y + 120);
      expect(height).toBeGreaterThan(boxes[2].y + BOX_HEIGHT);
    });

    it("低い箱の線は、高い箱の下の端まで、まっすぐ下ろす", () => {
      const [, x, y, straightX, straightY] = edges[1].path.match(/^M(\d+),(\d+)L(\d+),(\d+)C/)!.map(Number);
      expect(y).toBe(boxes[1].y + BOX_HEIGHT);
      expect(straightX).toBe(x);
      expect(straightY).toBe(boxes[0].y + 120);
    });

    it("上を向く矢印の線も、箱の端まで届く", () => {
      const loop = nodes(["a", "b"], ["a > b", "b > a"]).map((node) => ({ ...node, size: { width: 200, height: 120 } }));
      const layout = layoutChangeMap(loop, 500);
      const upper = layout.boxes[0].y < layout.boxes[1].y ? 0 : 1;
      const up = layout.edges.find((e) => e.used === upper)!;
      expect(up.path.endsWith(`,${layout.boxes[upper].y + 120}`)).toBe(true);
    });
  });

  it("図が幅より小さいときは、真ん中に置く", () => {
    const { boxes, width } = layoutChangeMap(nodes(["a", "b", "c"], ["a > b", "a > c"]), 500);
    const left = Math.min(...boxes.map((b) => b.x));
    const right = Math.max(...boxes.map((b) => b.x + b.width));
    expect(Math.round(left)).toBe(Math.round(width - right));
  });
});

describe("layoutGroupFrame", () => {
  const members = Array.from({ length: 24 }, (_, i) => `(*Namespace).Function${i}`);

  it.each([200, 390, 600])("幅 %i でも、中の箱は重ならず、枠からはみ出さない", (width) => {
    const frame = layoutGroupFrame("24 functions", members, width);
    expect(overlaps(frame)).toBe(false);
    for (const box of frame.boxes) {
      expect(box.x).toBeGreaterThan(0);
      expect(box.x + box.width).toBeLessThan(frame.width);
      expect(box.y).toBeGreaterThan(GROUP_BUTTON_HEIGHT);
      expect(box.y + box.height).toBeLessThan(frame.height);
    }
  });

  it("枠は、図の幅に収まる", () => {
    const frame = layoutGroupFrame("24 functions", members, 390);
    const [group, used] = nodes(["24 functions", "x"], ["24 functions > x"]);
    expect(layoutChangeMap([{ ...group, size: frame }, used], 390).width).toBe(390);
  });

  it("名前が短くても、閉じた箱より狭くしない", () => {
    const { width } = layoutGroupFrame("4 functions", ["a", "b", "c", "d"], 500);
    expect(width).toBe(closedGroupSize("4 functions").width);
  });
});

/** 「使っている側 > 間の関数 > … > 使われている側」の並びから作る。間がなければ、直接使っている */
function changes(names: string[], links: string[]) {
  const paths = links.map((link) => link.split(" > "));
  return names.map((name) => {
    const users = paths.filter((path) => path.at(-1) === name);
    return {
      name,
      used_by: users
        .filter((path) => path.length === 2)
        .map((path) => ({ method_index: names.indexOf(path[0]), lines: [0] })),
      used_indirectly_by: users
        .filter((path) => path.length > 2)
        .map((path) => ({
          method_index: names.indexOf(path[0]),
          between: path.slice(1, -1).map((name) => ({ name, file_path: "a.ts", line: 0, character: 0 })),
        })),
    };
  });
}

/** まとめずに並べる */
const alone = (names: string[]) => names.map((_, i) => [i]);

describe("groupMethods", () => {
  /** 2つ以上の関数が入った組を、名前で返す */
  const grouped = (names: string[], links: string[]) =>
    groupMethods(changes(names, links))
      .filter((group) => group.length > 1)
      .map((group) => group.map((i) => names[i]));
  const callers = ["a", "b", "c", "d"];

  it("同じ関数を使っている関数を、まとめる", () => {
    const links = callers.flatMap((name) => [`${name} > x`, `${name} > between > y`]);
    expect(grouped([...callers, "x", "y"], links)).toEqual([callers]);
  });

  it("同じ関数から使われている関数を、まとめる", () => {
    expect(grouped(["x", ...callers], callers.map((name) => `x > ${name}`))).toEqual([callers]);
  });

  it("使われながら、使ってもいる関数も、並ぶ順によらず、まとめる", () => {
    const links = callers.flatMap((name) => [`main > ${name}`, `${name} > x`]);
    expect(grouped(["main", "a", "b", "x", "c", "d"], links)).toEqual([callers]);
  });

  it("3つまでは、まとめない", () => {
    expect(grouped(["a", "b", "c", "x"], ["a > x", "b > x", "c > x"])).toEqual([]);
  });

  it("使う相手が1つでも違う関数は、外に残す", () => {
    const links = [...callers, "e"].map((name) => `${name} > x`);
    expect(grouped([...callers, "e", "x", "y"], [...links, "e > y"])).toEqual([callers]);
  });

  it("間の関数の数が違う関数は、外に残す", () => {
    const links = callers.map((name) => `${name} > one > x`);
    expect(grouped([...callers, "e", "f", "x"], [...links, "e > x", "f > one > two > x"])).toEqual([callers]);
  });

  it("間の関数が違っても、数が同じなら、まとめる", () => {
    const links = ["a > p > x", "b > p > x", "c > q > x", "d > q > x"];
    expect(grouped([...callers, "x"], links)).toEqual([callers]);
  });

  it("互いに使い合う関数は、まとめない", () => {
    const links = callers.flatMap((user) => callers.filter((used) => used !== user).map((used) => `${user} > ${used}`));
    expect(grouped(callers, links)).toEqual([]);
  });

  it("自分を呼ぶ関数も、ほかのつながりが同じなら、まとめる", () => {
    expect(grouped([...callers, "x"], [...callers.map((name) => `${name} > x`), "a > a"])).toEqual([callers]);
  });

  it("つながりのない関数は、まとめない", () => {
    expect(grouped([...callers, "e"], [])).toEqual([]);
  });

  it("どの関数も、1つの組にだけ、もとの順で入る", () => {
    const links = ["a > x", "b > x", "c > x", "d > x", "e > a"];
    expect(groupMethods(changes(["e", "b", "x", "c", "alone", "d", "f", "a"], [...links, "f > x"]))).toEqual([
      [0],
      [1, 3, 5, 6],
      [2],
      [4],
      [7],
    ]);
  });
});

describe("mapNodes", () => {
  it("間の関数の数を書いた印を、2つの関数の間に置く", () => {
    const names = ["a", "b", "c"];
    const { nodes, routes } = mapNodes(changes(names, ["a > b", "a > x > y > c"]), alone(names));

    expect(nodes).toEqual([
      { name: "a", users: [] },
      { name: "b", users: [0] },
      { name: "c", users: [3] },
      { name: "+2", users: [0] },
    ]);
    expect(routes.map((ways) => ways.map((way) => way.map((f) => f.name)))).toEqual([[["x", "y"]]]);

    const { boxes, unlinkedTop } = layoutChangeMap(nodes, 500);
    expect(boxes[0].y).toBeLessThan(boxes[3].y);
    expect(boxes[3].y).toBeLessThan(boxes[2].y);
    expect(unlinkedTop).toBeNull();
  });

  it("同じ関数をはさむ線は、1つの印に集める", () => {
    const names = ["a", "b", "c", "d", "e"];
    const links = ["a > x > c", "b > x > c", "a > x > d", "b > x > d", "e > y > d"];
    const { nodes, routes } = mapNodes(changes(names, links), alone(names));

    expect(routes).toHaveLength(2);
    expect(nodes.slice(5)).toEqual([
      { name: "+1", users: [0, 1] },
      { name: "+1", users: [4] },
    ]);
    expect(nodes[2].users).toEqual([5]);
    expect(nodes[3].users).toEqual([5, 6]);
  });

  it("まとめた関数の線は、組から1本ずつ出す", () => {
    const names = ["a", "b", "c", "d", "x", "y"];
    const links = ["a", "b", "c", "d"].flatMap((name) => [`${name} > x`, `${name} > ${name < "c" ? "p" : "q"} > y`]);
    const { nodes, routes } = mapNodes(changes(names, links), [[0, 1, 2, 3], [4], [5]]);

    expect(nodes).toEqual([
      { name: "4 functions", users: [] },
      { name: "x", users: [0] },
      { name: "y", users: [3] },
      { name: "+1", users: [0] },
    ]);
    // 間の関数が違っても、印は1つにする
    expect(routes.map((ways) => ways.map((way) => way.map((f) => f.name)))).toEqual([[["p"], ["q"]]]);
  });

  it("間の関数の顔ぶれが同じなら、見つけた順が違っても、1つに集める", () => {
    const names = ["a", "b", "c", "d", "x", "y"];
    const links = ["a > p > x", "b > q > x", "a > q > y", "b > p > y"];
    const more = ["c", "d"].flatMap((name) => [`${name} > p > x`, `${name} > p > y`]);
    const { nodes } = mapNodes(changes(names, [...links, ...more]), [[0, 1, 2, 3], [4], [5]]);
    expect(nodes.slice(3)).toEqual([{ name: "+1", users: [0] }]);
  });
});

describe("edgesTouching", () => {
  // a と b が、x をはさんで c と d を使っている。c は e を直接使っている
  const names = ["a", "b", "c", "d", "e"];
  const links = ["a > x > c", "b > x > c", "a > x > d", "b > x > d", "c > e"];
  const { nodes } = mapNodes(changes(names, links), alone(names));
  const { edges } = layoutChangeMap(nodes, 500);
  const touching = (name: string) =>
    [...edgesTouching(edges, names.indexOf(name), names.length)]
      .map((e) => [names[e.user] ?? "+1", names[e.used] ?? "+1"].join(" > "))
      .sort();

  it("使っている側を選ぶと、印の先の、使われている関数まで光る", () => {
    expect(touching("a")).toEqual(["+1 > c", "+1 > d", "a > +1"]);
  });

  it("使われている側を選ぶと、印の手前の、使っている関数まで光る", () => {
    expect(touching("c")).toEqual(["+1 > c", "a > +1", "b > +1", "c > e"]);
  });

  it("直接の線の先までは、たどらない", () => {
    expect(touching("e")).toEqual(["c > e"]);
  });

  it("何も選んでいなければ、どの線も光らない", () => {
    expect(edgesTouching(edges, -1, names.length).size).toBe(0);
  });
});
