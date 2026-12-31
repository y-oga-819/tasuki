import React, { useEffect, useMemo, useRef, useState } from "react";
import type { MethodCard } from "../store/inspectorStore";
import { edgesTouching, layoutChangeMap, mapNodes, MAX_BETWEEN } from "../utils/change-map";
import s from "./ChangeMap.module.css";

interface ChangeMapProps {
  methods: MethodCard[];
  /** 選んでいる関数の番号。なければ -1 */
  selected: number;
  onSelect: (index: number) => void;
}

/** 変わった関数どうしのつながりを1枚にした図。上の関数が、線の先の関数を使っている */
export const ChangeMap: React.FC<ChangeMapProps> = ({ methods, selected, onSelect }) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { nodes, routes } = useMemo(() => mapNodes(methods, methods.map((_, i) => [i])), [methods]);
  const layout = useMemo(() => layoutChangeMap(nodes, width), [nodes, width]);

  // カードから選んだときも、箱が見える所まで図を動かす
  useEffect(() => {
    mapRef.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  const active = edgesTouching(layout.edges, selected, methods.length);
  const near = new Set([...active].flatMap((e) => [e.user, e.used]));

  const boxStyle = (i: number) => ({
    left: layout.boxes[i].x,
    top: layout.boxes[i].y,
    width: layout.boxes[i].width,
    height: layout.boxes[i].height,
  });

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
                const through = Math.max(edge.user, edge.used) >= methods.length;
                return (
                  <path
                    key={`${edge.user}:${edge.used}`}
                    d={edge.path}
                    className={`${active.has(edge) ? s.edgeActive : s.edge} ${through ? s.through : ""}`}
                    // 印に入る線には、矢印を付けない。線は印の先まで続いている
                    markerEnd={
                      edge.used < methods.length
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
          {methods.map((method, i) => (
            <button
              key={`${method.file_path}:${method.start_line}`}
              type="button"
              className={`${s.box} ${s[method.change_type]} ${near.has(i) ? s.near : ""}`}
              style={boxStyle(i)}
              title={`${method.name} (${method.file_path}:${method.start_line + 1})`}
              aria-current={i === selected ? "true" : undefined}
              onClick={() => onSelect(i)}
            >
              {method.name}
            </button>
          ))}
          {routes.map((ways, i) => {
            const mark = methods.length + i;
            const label = `Through unchanged: ${ways.map((way) => way.map((f) => f.name).join(" → ")).join(" or ")}`;
            return (
              <span
                key={mark}
                className={`${s.between} ${near.has(mark) ? s.near : ""}`}
                style={boxStyle(mark)}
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
