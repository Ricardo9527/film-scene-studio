import React, { useEffect, useRef, useState } from 'react';
import type { Frame } from '../native/contracts';
import type { Rect } from '../native/replaceModel';
type Point = { x: number; y: number };
type Drag = { start: Point; r: Rect; index: number; edge: string; before: Rect[] };
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const pos = (e: React.PointerEvent): Point => {
  const b = e.currentTarget.getBoundingClientRect();
  return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
};
const style = (r: Rect) => ({
  left: r.x * 100 + '%',
  top: r.y * 100 + '%',
  width: r.width * 100 + '%',
  height: r.height * 100 + '%',
});
export function Board({
  src,
  k,
  boxes,
  setBoxes,
  selected,
  select,
  editable,
  mask,
}: {
  src: string;
  k: Frame['camera']['intrinsics'];
  boxes: Rect[];
  setBoxes: (v: Rect[]) => void;
  selected: number;
  select: (n: number) => void;
  editable: boolean;
  mask?: string;
}) {
  const drag = useRef<Drag | null>(null);
  function start(e: React.PointerEvent) {
    if (!editable || e.button !== 0) return;
    const p = pos(e),
      t = (e.target as HTMLElement).closest<HTMLElement>('[data-rect]');
    const i = t ? Number(t.dataset.rect) : boxes.length,
      edge = t ? ((e.target as HTMLElement).dataset.edge ?? 'move') : 'new';
    e.currentTarget.setPointerCapture(e.pointerId);
    select(i);
    const r = boxes[i] ?? { ...p, width: 0, height: 0 };
    drag.current = { start: p, r, index: i, edge, before: boxes };
    if (!t) setBoxes([...boxes, r]);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = pos(e),
      { start, r, index, edge } = d;
    let result: Rect;
    if (edge === 'move')
      result = {
        ...r,
        x: clamp(r.x + p.x - start.x, 0, 1 - r.width),
        y: clamp(r.y + p.y - start.y, 0, 1 - r.height),
      };
    else {
      const ax = edge.includes('w') && edge !== 'new' ? r.x + r.width : r.x,
        ay = edge.includes('n') && edge !== 'new' ? r.y + r.height : r.y;
      const bx = edge === 'new' || /[ew]/.test(edge) ? p.x : r.x + r.width,
        by = edge === 'new' || /[ns]/.test(edge) ? p.y : r.y + r.height;
      result = {
        x: Math.min(ax, bx),
        y: Math.min(ay, by),
        width: Math.abs(bx - ax),
        height: Math.abs(by - ay),
      };
    }
    const updated = d.before.slice();
    updated[index] = result;
    setBoxes(updated);
  }
  function finish(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const r = boxes[d.index];
    if (e.type === 'pointercancel' || !r || r.width * k.width < 1 || r.height * k.height < 1) {
      setBoxes(d.before);
      select(-1);
    }
  }
  const ratio = k.width / k.height;
  return (
    <div
      className="rx-board"
      style={{
        aspectRatio: ratio,
        width: 'min(100cqw, ' + 100 * ratio + 'cqh)',
        cursor: editable ? 'crosshair' : 'default',
      }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <img src={src} alt="画面" draggable={false} />
      {mask && <img className="rx-mask" src={mask} alt="几何覆盖蒙版" draggable={false} />}
      {boxes.map((r, i) => (
        <div
          key={i}
          data-rect={i}
          style={style(r)}
          className={'rx-box' + (selected === i ? ' rx-selected' : '') + (editable ? ' rx-movable' : '')}
        >
          <b>{i + 1}</b>
          {editable &&
            i === selected &&
            ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((edge) => (
              <i
                key={edge}
                data-edge={edge}
                style={{
                  top: edge.includes('n') ? '0' : edge.includes('s') ? '100%' : '50%',
                  left: edge.includes('w') ? '0' : edge.includes('e') ? '100%' : '50%',
                  cursor: edge + '-resize',
                }}
              />
            ))}
        </div>
      ))}
    </div>
  );
}
export function Pair({
  token,
  frame,
  showDepth,
}: {
  token: string;
  frame: Frame;
  showDepth: (v: any) => void;
}) {
  const node = useRef<HTMLIFrameElement>(null),
    seq = useRef(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const w = node.current?.contentWindow as any;
    if (!ready || !w?.setPairMedia) return;
    const revision = ++seq.current;
    const file = (p?: string) => (p ? 'references/' + p : undefined);
    w.webkit = {
      messageHandlers: {
        comparisonDepth: {
          postMessage: (data: any) => {
            if (data.revision === seq.current) showDepth(data);
          },
        },
      },
    };
    showDepth(null);
    w.setPairMedia(
      {
        ...frame,
        image: file(frame.image),
        depth: file(frame.depth),
        confidence: file(frame.confidence),
        linear: undefined,
      },
      revision,
    );
    return () => {
      seq.current++;
      delete w.webkit;
    };
  }, [frame, ready]);
  return (
    <iframe
      ref={node}
      title="画面版本深度预览"
      onLoad={() => setReady(true)}
      src={'/viewport/' + token + '/replacement-compare.html'}
    />
  );
}
