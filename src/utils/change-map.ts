import type { FunctionBetween, MethodInspectionResult } from "../types";

/** 全体像の図に並べるもの。関数か、関数の組か、間の関数の印。users は、これを使っている側の番号 */
export interface MapNode {
  name: string;
  users: number[];
  /** 名前1つの箱と違う大きさで置くとき */
  size?: Size;
}

export interface Size {
  width: number;
  height: number;
}

export interface MapBox extends Size {
  x: number;
  y: number;
}

export interface MapEdge {
  /** 使っている側 */
  user: number;
  /** 使われている側 */
  used: number;
  /** SVG の path の d */
  path: string;
}

export interface MapLayout {
  boxes: MapBox[];
  edges: MapEdge[];
  width: number;
  height: number;
  /** つながりのない関数を並べ始める高さ。なければ null */
  unlinkedTop: number | null;
}

export const BOX_HEIGHT = 26;
const MAX_BOX_WIDTH = 220;
const GAP_X = 14;
const GAP_Y = 34;
/** 段をまたぐ線の通り道の間隔。箱どうしより詰める */
const LANE_GAP = 7;
const PADDING = 8;
/** 組を開け閉めするボタンの高さ。閉じた箱では全体、開いた枠では上の帯 */
export const GROUP_BUTTON_HEIGHT = 36;
/** 枠の中の箱は、上の帯と押し間違えないように、ほかの箱より高くして離す */
const MEMBER_HEIGHT = 32;
const MEMBER_GAP = 6;

/** 段に並べるもの。箱か、段をまたぐ線の通り道 */
interface Slot {
  node: number | null;
  width: number;
  /** 通り道では 0。段の高さは、箱の高さで決まる */
  height: number;
  center: number;
  above: Slot[];
  below: Slot[];
}

/** 間にはさむ、変わっていない関数の数の上限。Rust の MAX_BETWEEN (lsp/trace.rs) と同じ値 */
export const MAX_BETWEEN = 2;

type LinkedMethod = Pick<MethodInspectionResult, "name" | "used_by" | "used_indirectly_by">;

/** これより少ない関数は、まとめない。箱が少し減るより、名前が隠れる損のほうが大きい */
export const MIN_GROUP_SIZE = 4;

/**
 * 図で1つの箱にまとめる関数の組を作る。値は関数の番号で、まとめない関数は1つだけの組になる。
 * まとめるのは、使っている側・使われている側・間の関数の数が、すべて同じ関数だけ。
 * 1つでも違う関数を入れると、組から引いた線が、全員には当てはまらなくなる。
 */
export function groupMethods(methods: LinkedMethod[]): number[][] {
  const linksOf: string[][] = methods.map(() => []);
  methods.forEach(({ used_by, used_indirectly_by }, used) => {
    const addLink = (user: number, distance: number) => {
      // 自分を呼ぶ線は、図に出ない
      if (user === used) return;
      linksOf[used].push(`from ${user} +${distance}`);
      linksOf[user].push(`to ${used} +${distance}`);
    };
    used_by.forEach((use) => addLink(use.method_index, 0));
    used_indirectly_by.forEach((use) => addLink(use.method_index, use.between.length));
  });

  const alike = new Map<string, number[]>();
  linksOf.forEach((links, i) => {
    const key = links.sort().join();
    alike.set(key, [...(alike.get(key) ?? []), i]);
  });
  // つながりのない関数 (キーが空) は、同じ相手を使っているわけではない
  return [...alike]
    .flatMap(([key, group]) => (key !== "" && group.length >= MIN_GROUP_SIZE ? [group] : group.map((i) => [i])))
    .sort((a, b) => a[0] - b[0]);
}

/**
 * 図に並べるものを作る。組の後ろに、間の関数を表す印 (「+2」など) を足す。
 * 同じ関数をはさむ線は、1つの印に集める。関数ごとに引くと、線が掛け算で増えて読めなくなる。
 * routes は、印ごとの、間の関数の並び。組の中で間の関数が違うと、2つ以上になる。
 */
export function mapNodes(
  methods: LinkedMethod[],
  groups: number[][],
): { nodes: MapNode[]; routes: FunctionBetween[][][] } {
  const groupOf = new Map(groups.flatMap((group, g) => group.map((i) => [i, g] as const)));
  const nodes: MapNode[] = groups.map((group) => ({
    name: group.length > 1 ? `${group.length} functions` : methods[group[0]].name,
    users: [...new Set(group.flatMap((i) => methods[i].used_by.map((use) => groupOf.get(use.method_index)!)))],
  }));

  const routes: FunctionBetween[][][] = [];
  const markOf = new Map<string, number>();
  groups.forEach((group, used) => {
    // 使っている側の組ごとに、間の関数の並びを集める
    const routesFrom = new Map<number, Map<string, FunctionBetween[]>>();
    for (const use of group.flatMap((i) => methods[i].used_indirectly_by)) {
      const user = groupOf.get(use.method_index)!;
      if (!routesFrom.has(user)) routesFrom.set(user, new Map());
      routesFrom.get(user)!.set(JSON.stringify(use.between), use.between);
    }
    for (const [user, through] of routesFrom) {
      const key = [...through.keys()].sort().join();
      let mark = markOf.get(key);
      if (mark === undefined) {
        const functions = [...through.values()];
        mark = nodes.push({ name: `+${functions[0].length}`, users: [] }) - 1;
        markOf.set(key, mark);
        routes.push(functions);
      }
      if (!nodes[mark].users.includes(user)) nodes[mark].users.push(user);
      if (!nodes[used].users.includes(mark)) nodes[used].users.push(mark);
    }
  });
  return { nodes, routes };
}

/** 選んだ組につながる線。間の関数の印 (番号が groupCount 以上) を通る線は、その先の組まで含める */
export function edgesTouching<T extends Pick<MapEdge, "user" | "used">>(
  edges: T[],
  selected: number,
  groupCount: number,
): Set<T> {
  const touching = edges.filter((e) => e.user === selected || e.used === selected);
  const marksBelow = new Set(touching.map((e) => e.used).filter((i) => i >= groupCount));
  const marksAbove = new Set(touching.map((e) => e.user).filter((i) => i >= groupCount));
  const beyond = edges.filter((e) => marksBelow.has(e.user) || marksAbove.has(e.used));
  return new Set([...touching, ...beyond]);
}

/** 閉じた組の箱の大きさ。名前の右に、開く印を置く分だけ広くする */
export function closedGroupSize(name: string): Size {
  return { width: boxWidth(name) + 40, height: GROUP_BUTTON_HEIGHT };
}

/** 開いた組の枠。中の箱を左から並べ、枠の幅で折り返す。箱の位置は、枠の左上から測る */
export function layoutGroupFrame(name: string, members: string[], maxWidth: number): Size & { boxes: MapBox[] } {
  const inner = innerWidth(maxWidth);
  let x = PADDING;
  let y = GROUP_BUTTON_HEIGHT + PADDING;
  const boxes = members.map((member) => {
    const width = Math.min(boxWidth(member), inner - PADDING * 2);
    if (x > PADDING && x + width > inner - PADDING) {
      x = PADDING;
      y += MEMBER_HEIGHT + MEMBER_GAP;
    }
    const box = { x, y, width, height: MEMBER_HEIGHT };
    x += width + MEMBER_GAP;
    return box;
  });
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  return { width: Math.max(right + PADDING, closedGroupSize(name).width), height: y + MEMBER_HEIGHT + PADDING, boxes };
}

/**
 * 使っている側を上、使われている側を下に置く。
 * 1段の幅が maxWidth を超えるときは、次の段に送る。
 */
export function layoutChangeMap(nodes: MapNode[], maxWidth: number): MapLayout {
  const inner = innerWidth(maxWidth);
  const links = nodes.flatMap((node, used) =>
    [...new Set(node.users)].filter((user) => user !== used).map((user) => ({ user, used })),
  );
  const linked = new Set(links.flatMap(({ user, used }) => [user, used]));
  const slots: Slot[] = nodes.map((node, i) => ({
    node: i,
    ...(node.size ?? { width: boxWidth(node.name), height: BOX_HEIGHT }),
    center: 0,
    above: [],
    below: [],
  }));

  // 使っている側がすべて決まってから、その下の空いている段に置く
  const rows: Slot[][] = [];
  const rowOf = new Map<number, number>();
  for (const i of usersFirst(nodes.length, links).filter((n) => linked.has(n))) {
    const usersRows = links.filter((l) => l.used === i).map((l) => rowOf.get(l.user) ?? -1);
    let row = Math.max(-1, ...usersRows) + 1;
    while (rows[row] && rowWidth([...rows[row], slots[i]]) > inner) row++;
    (rows[row] ??= []).push(slots[i]);
    rowOf.set(i, row);
  }

  const routes = links.map(({ user, used }) => {
    // 互いに呼び合うときは、使っている側が下に来る線もある
    const flipped = rowOf.get(user)! > rowOf.get(used)!;
    const [top, bottom] = flipped ? [used, user] : [user, used];
    const route = [slots[top]];
    for (let row = rowOf.get(top)! + 1; row < rowOf.get(bottom)!; row++) {
      const lane: Slot = { node: null, width: 0, height: 0, center: 0, above: [], below: [] };
      rows[row].push(lane);
      route.push(lane);
    }
    route.push(slots[bottom]);
    for (let i = 1; i < route.length; i++) {
      route[i - 1].below.push(route[i]);
      route[i].above.push(route[i - 1]);
    }
    return { user, used, route, flipped };
  });

  const width = Math.max(inner, ...rows.map(rowWidth));
  arrange(rows, width);

  // 段の高さは、その段でいちばん高い箱に合わせる
  let nextTop = PADDING;
  const bands = rows.map((row) => {
    const top = nextTop;
    const bottom = top + Math.max(...row.map((slot) => slot.height));
    nextTop = bottom + GAP_Y;
    return { top, bottom };
  });
  const boxes: MapBox[] = nodes.map(() => ({ x: 0, y: 0, width: 0, height: 0 }));
  rows.forEach((row, r) => {
    for (const { node, width: w, height: h, center } of row) {
      if (node !== null) boxes[node] = { x: PADDING + center - w / 2, y: bands[r].top, width: w, height: h };
    }
  });

  // つながりのない関数は、図の下に左から詰めて並べる
  let height = rows.length > 0 ? bands[rows.length - 1].bottom + PADDING : 0;
  const unlinked = slots.filter((slot) => !linked.has(slot.node!));
  const unlinkedTop = unlinked.length > 0 ? height : null;
  if (unlinkedTop !== null) {
    let x = 0;
    let y = unlinkedTop + 24;
    for (const slot of unlinked) {
      if (x > 0 && x + slot.width > width) {
        x = 0;
        y += BOX_HEIGHT + PADDING;
      }
      boxes[slot.node!] = { x: PADDING + x, y, width: slot.width, height: slot.height };
      x += slot.width + GAP_X;
    }
    height = y + BOX_HEIGHT + PADDING;
  }

  const edges = routes.map(({ user, used, route, flipped }) => {
    const first = rowOf.get(flipped ? used : user)!;
    const points = route.map((slot, i) => {
      const { top, bottom } = bands[first + i];
      return { x: PADDING + slot.center, top, bottom, leave: slot.node === null ? top : top + slot.height };
    });
    return { user, used, path: edgePath(points, flipped) };
  });
  return { boxes, edges, width: width + PADDING * 2, height, unlinkedTop };
}

/** 箱を並べられる幅 */
function innerWidth(maxWidth: number): number {
  return Math.max(maxWidth - PADDING * 2, MAX_BOX_WIDTH);
}

/** 12px の等幅の字に合わせた箱の幅。日本語の名前は1字を2字分に数える */
function boxWidth(name: string): number {
  const units = [...name].reduce((sum, ch) => sum + (ch > "\u2e7f" ? 2 : 1), 0);
  return Math.min(Math.ceil(units * 7.3) + 18, MAX_BOX_WIDTH);
}

function rowWidth(row: Slot[]): number {
  return row.reduce((sum, slot, i) => sum + slot.width + (i > 0 ? gap(row[i - 1], slot) : 0), 0);
}

function gap(left: Slot, right: Slot): number {
  return left.node === null || right.node === null ? LANE_GAP : GAP_X;
}

/** 使っている側が先に来る順。輪になっている所は、先に見つけたほうを上にする */
function usersFirst(count: number, links: { user: number; used: number }[]): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  const visit = (i: number) => {
    if (seen.has(i)) return;
    seen.add(i);
    links.filter((l) => l.user === i).forEach((l) => visit(l.used));
    order.unshift(i);
  };
  const isUsed = new Set(links.map((l) => l.used));
  const all = [...Array(count).keys()];
  // 誰にも使われていない関数から始める。残るのは、輪だけでできた組
  [...all.filter((i) => !isUsed.has(i)), ...all].reverse().forEach(visit);
  return order;
}

/** つながる相手の真下 (真上) に寄せながら、段の中の順番と位置を決める */
function arrange(rows: Slot[][], width: number) {
  rows.forEach((row) => pack(row, width));
  for (let pass = 0; pass < 12; pass++) {
    const down = pass % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) {
      for (const slot of row) {
        const near = down ? slot.above : slot.below;
        if (near.length > 0) {
          slot.center = near.reduce((sum, n) => sum + n.center, 0) / near.length;
        }
      }
      row.sort((a, b) => a.center - b.center);
      pack(row, width);
    }
  }

  // 詰めるたびに右へ寄るので、最後に全体を真ん中へ戻す
  const slots = rows.flat();
  const left = Math.min(...slots.map((slot) => slot.center - slot.width / 2));
  const right = Math.max(...slots.map((slot) => slot.center + slot.width / 2));
  for (const slot of slots) slot.center += (width - left - right) / 2;
}

/** 並び順を保ったまま、重ならず、はみ出さない位置に直す */
function pack(row: Slot[], width: number) {
  row.forEach((slot, i) => {
    const prev = row[i - 1];
    const left = prev ? prev.center + prev.width / 2 + gap(prev, slot) : 0;
    slot.center = Math.max(slot.center, left + slot.width / 2);
  });
  for (let i = row.length - 1; i >= 0; i--) {
    const next = row[i + 1];
    const right = next ? next.center - next.width / 2 - gap(row[i], next) : width;
    row[i].center = Math.min(row[i].center, right - row[i].width / 2);
  }
}

/** 線が通る段。leave は、線が下へ出る高さ (箱の下の端) */
interface EdgePoint {
  x: number;
  top: number;
  bottom: number;
  leave: number;
}

/** 点は上から下の順。flipped なら、矢印が上を向くように逆にたどる */
function edgePath(points: EdgePoint[], flipped: boolean): string {
  const curves = points.slice(1).map((to, i) => {
    const from = points[i];
    return {
      leave: { x: from.x, y: from.leave },
      // 段の下の端までは、まっすぐ下ろす。すぐ曲げると、同じ段の高い箱に重なる
      start: { x: from.x, y: from.bottom },
      end: { x: to.x, y: to.top - (i === points.length - 2 ? 3 : 0) },
    };
  });
  const half = GAP_Y / 2;
  if (!flipped) {
    return curves
      .map(({ leave, start, end }, i) =>
        `${i === 0 ? `M${at(leave)}` : ""}${straight(leave, start)}C${at({ x: start.x, y: start.y + half })} ` +
        `${at({ x: end.x, y: end.y - half })} ${at(end)}`)
      .join("");
  }
  return curves
    .reverse()
    .map(({ leave, start, end }, i) =>
      `${i === 0 ? `M${at(end)}` : ""}C${at({ x: end.x, y: end.y - half })} ` +
      `${at({ x: start.x, y: start.y + half })} ${at(start)}${straight(start, leave)}`)
    .join("");
}

function straight(from: { x: number; y: number }, to: { x: number; y: number }): string {
  return from.y === to.y ? "" : `L${at(to)}`;
}

function at({ x, y }: { x: number; y: number }): string {
  return `${Math.round(x)},${Math.round(y)}`;
}
