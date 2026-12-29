import React, { useEffect, useMemo, useRef, useState } from "react";
import type { MethodCard } from "../store/inspectorStore";
import { BOX_HEIGHT, layoutChangeMap } from "../utils/change-map";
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

  const layout = useMemo(
    () =>
      layoutChangeMap(
        methods.map((m) => ({ name: m.name, users: m.used_by.map((u) => u.method_index) })),
        width,
      ),
    [methods, width],
  );

  // カードから選んだときも、箱が見える所まで図を動かす
  useEffect(() => {
    mapRef.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  const touches = (edge: { user: number; used: number }) =>
    edge.user === selected || edge.used === selected;
  const near = new Set(layout.edges.filter(touches).flatMap((e) => [e.user, e.used]));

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
              .sort((a, b) => Number(touches(a)) - Number(touches(b)))
              .map((edge) => (
                <path
                  key={`${edge.user}:${edge.used}`}
                  d={edge.path}
                  className={touches(edge) ? s.edgeActive : s.edge}
                  markerEnd={`url(#change-map-arrow${touches(edge) ? "-active" : ""})`}
                />
              ))}
          </svg>
          {layout.unlinkedTop !== null && (
            <div className={s.unlinked} style={{ top: layout.unlinkedTop }}>
              Not linked to other changes
            </div>
          )}
          {methods.map((method, i) => (
            <button
              key={`${method.file_path}:${method.start_line}`}
              type="button"
              className={`${s.box} ${s[method.change_type]} ${near.has(i) ? s.near : ""}`}
              style={{
                left: layout.boxes[i].x,
                top: layout.boxes[i].y,
                width: layout.boxes[i].width,
                height: BOX_HEIGHT,
              }}
              title={`${method.name} (${method.file_path}:${method.start_line + 1})`}
              aria-current={i === selected ? "true" : undefined}
              onClick={() => onSelect(i)}
            >
              {method.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const Arrow: React.FC<{ id: string; className: string }> = ({ id, className }) => (
  <marker id={id} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
    <path d="M0 0L8 4L0 8Z" className={className} />
  </marker>
);
