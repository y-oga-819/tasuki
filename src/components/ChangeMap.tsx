import React, { useEffect, useMemo, useRef, useState } from "react";
import { cardNames, type MethodCard } from "../store/inspectorStore";
import {
  closedGroupSize,
  edgesTouching,
  GROUP_BUTTON_HEIGHT,
  groupMethods,
  layoutChangeMap,
  layoutGroupFrame,
  mapNodes,
  MAX_BETWEEN,
  type MapBox,
} from "../utils/change-map";
import s from "./ChangeMap.module.css";

interface ChangeMapProps {
  methods: MethodCard[];
  /** 選んでいる関数の番号。なければ -1 */
  selected: number;
  onSelect: (index: number) => void;
  /** まとめた関数の組を開く (unfolded が false なら閉じる) */
  onUnfold: (indexes: number[], unfolded: boolean) => void;
}

/**
 * 変わった関数どうしのつながりを1枚にした図。上の関数が、線の先の関数を使っている。
 * 同じ相手につながる関数は、1つの箱にまとめる。開くと枠の中に名前が並ぶ。線は、開いても枠から出す。
 */
export const ChangeMap: React.FC<ChangeMapProps> = ({ methods, selected, onSelect, onUnfold }) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const toggledRef = useRef<HTMLButtonElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 行がずれても、フォーカスのある箱を作り直さないように、名前をキーにする
  const names = useMemo(() => cardNames(methods), [methods]);

  const { groups, nodes, routes } = useMemo(() => {
    const groups = groupMethods(methods);
    return { groups, ...mapNodes(methods, groups) };
  }, [methods]);

  const { frames, layout } = useMemo(() => {
    // 調べ直して組の中身が変わっても、見えていた名前は隠さない。1つでも開いていた関数があれば、開いておく
    const frames = groups.map((group, g) =>
      group.length > 1 && group.some((i) => methods[i].unfolded)
        ? layoutGroupFrame(nodes[g].name, group.map((i) => methods[i].name), width)
        : null,
    );
    const sized = nodes.map((node, n) =>
      groups[n]?.length > 1 ? { ...node, size: frames[n] ?? closedGroupSize(node.name) } : node,
    );
    return { frames, layout: layoutChangeMap(sized, width) };
  }, [methods, groups, nodes, width]);

  // カードから選んだときも、箱が見える所まで図を動かす
  useEffect(() => {
    mapRef.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  // 下のほうまで見ていた枠を閉じると、箱が図の欄の外に出ることがある
  useEffect(() => {
    toggledRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    toggledRef.current = null;
  }, [frames]);

  const selectedGroup = groups.findIndex((group) => group.includes(selected));
  const active = edgesTouching(layout.edges, selectedGroup, groups.length);
  const near = new Set([...active].flatMap((e) => [e.user, e.used]));

  const functionBox = (i: number, box: MapBox, isNear: boolean) => (
    <button
      key={names[i]}
      type="button"
      className={`${s.box} ${s[methods[i].change_type]} ${isNear ? s.near : ""}`}
      style={boxStyle(box)}
      title={`${methods[i].name} (${methods[i].file_path}:${methods[i].start_line + 1})`}
      aria-current={i === selected ? "true" : undefined}
      onClick={() => onSelect(i)}
    >
      {methods[i].name}
    </button>
  );

  return (
    <div className={s.map} ref={mapRef} role="group" aria-label="Change map">
      {width > 0 && (
        <div className={s.canvas} style={{ width: layout.width, height: layout.height }}>
          <svg className={s.edges} width={layout.width} height={layout.height} aria-hidden="true">
            <defs>
              <Arrow id="change-map-arrow" className={s.arrow} />
              <Arrow id="change-map-arrow-active" className={s.arrowActive} />
            </defs>
            {/* 選んだ関数の線を、ほかの線の上に描く */}
            {[...layout.edges]
              .sort((a, b) => Number(active.has(a)) - Number(active.has(b)))
              .map((edge) => {
                const through = Math.max(edge.user, edge.used) >= groups.length;
                return (
                  <path
                    key={`${edge.user}:${edge.used}`}
                    d={edge.path}
                    className={`${active.has(edge) ? s.edgeActive : s.edge} ${through ? s.through : ""}`}
                    // 印に入る線には、矢印を付けない。線は印の先まで続いている
                    markerEnd={
                      edge.used < groups.length
                        ? `url(#change-map-arrow${active.has(edge) ? "-active" : ""})`
                        : undefined
                    }
                  />
                );
              })}
          </svg>
          {layout.unlinkedTop !== null && (
            <div className={s.unlinked} style={{ top: layout.unlinkedTop }}>
              No links to other changes found
            </div>
          )}
          {groups.map((group, g) => {
            if (group.length === 1) return functionBox(group[0], layout.boxes[g], near.has(g));
            const frame = frames[g];
            const members = group.map((i) => methods[i]);
            const isSelected = g === selectedGroup;
            return (
              <div
                key={`group ${names[group[0]]}`}
                className={`${s.group} ${s[groupChangeType(members)]} ${frame ? s.open : ""} ${isSelected ? s.selected : ""}`}
                style={boxStyle(layout.boxes[g])}
                role="group"
                aria-label={nodes[g].name}
              >
                <button
                  type="button"
                  className={`${s.groupButton} ${near.has(g) ? s.near : ""}`}
                  style={{ height: frame ? GROUP_BUTTON_HEIGHT : "100%" }}
                  title={`Linked to the same functions: ${summarize(members)}`}
                  aria-expanded={frame !== null}
                  // 閉じた組の中の関数をカードから選んだら、組を選んだように見せる
                  aria-current={isSelected && !frame ? "true" : undefined}
                  onClick={(e) => {
                    toggledRef.current = e.currentTarget;
                    onUnfold(group, frame === null);
                  }}
                >
                  <span>{nodes[g].name}</span>
                  <span className={s.sign} aria-hidden="true">
                    {frame ? "\u2212" : "+"}
                  </span>
                </button>
                {frame && group.map((i, k) => functionBox(i, frame.boxes[k], false))}
              </div>
            );
          })}
          {routes.map((ways, i) => {
            const mark = groups.length + i;
            const label = `Through unchanged: ${ways.map((way) => way.map((f) => f.name).join(" → ")).join(" or ")}`;
            return (
              <span
                key={mark}
                className={`${s.between} ${near.has(mark) ? s.near : ""}`}
                style={boxStyle(layout.boxes[mark])}
                role="img"
                title={label}
                aria-label={label}
              >
                {nodes[mark].name}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

function boxStyle({ x, y, width, height }: MapBox): React.CSSProperties {
  return { left: x, top: y, width, height };
}

/** 組の色。足した関数と直した関数が混ざっていれば、直した関数の色にする */
function groupChangeType(members: MethodCard[]): MethodCard["change_type"] {
  const [first] = members;
  return members.every((m) => m.change_type === first.change_type) ? first.change_type : "modified";
}

/** 「a, b, c and 4 more (2 added, 5 modified)」のように、開かなくても、おおよその中身が分かるようにする */
function summarize(members: MethodCard[]): string {
  const counts = new Map<string, number>();
  for (const { change_type } of members) counts.set(change_type, (counts.get(change_type) ?? 0) + 1);
  const shown = members.slice(0, 3).map((m) => m.name).join(", ");
  const changes = [...counts].map(([type, count]) => `${count} ${type}`).join(", ");
  return `${shown} and ${members.length - 3} more (${changes})`;
}

/** 図の線の読み方と、調べきれなかった関数 */
export const ChangeMapNotes: React.FC<{ methods: MethodCard[] }> = ({ methods }) => {
  const unchecked = methods.filter((m) => m.has_unchecked_users).map((m) => m.name);
  const hasThrough = methods.some((m) => m.used_indirectly_by.length > 0);

  return (
    <div className={s.notes}>
      <p>
        {hasThrough
          ? `Dashed: linked through up to ${MAX_BETWEEN} unchanged functions. Longer links are not shown.`
          : `Links through more than ${MAX_BETWEEN} unchanged functions are not shown.`}
      </p>
      {unchecked.length > 0 && (
        <p title={unchecked.join(", ")}>
          Some dashed links may be missing. Used in too many places to check: {unchecked.slice(0, 3).join(", ")}
          {unchecked.length > 3 && ` and ${unchecked.length - 3} more`}
        </p>
      )}
    </div>
  );
};

const Arrow: React.FC<{ id: string; className: string }> = ({ id, className }) => (
  <marker id={id} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
    <path d="M0 0L8 4L0 8Z" className={className} />
  </marker>
);
