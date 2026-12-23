// The 2D map on a canvas: drag to pan, wheel to zoom, double-click to fit, click a player to follow them, and a
// tooltip for whatever is under the pointer.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { drawMap, fitView, hitAt, type Hit } from './draw2d';
import { RichText } from './panels';
import { useViewer, viewer } from './session';
import { drag, POINTER, press, type PointerState } from '../states';
import { useMachine } from '../useMachine';

export function Map2D() {
  const version = useViewer();
  const canvas = useRef<HTMLCanvasElement>(null);
  const hits = useRef<Hit[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const pointer = useMachine<PointerState>('2D map pointer', POINTER, { kind: 'up' }), dragging = pointer.state.kind === 'dragging';

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ro = new ResizeObserver(() => {
      const r = c.getBoundingClientRect();
      setSize({ w: r.width, h: r.height, dpr: window.devicePixelRatio || 1 });
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  const S = viewer.S;
  const fitted = useRef({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c || !size.w || !size.h) return;
    const W = Math.round(size.w * size.dpr), H = Math.round(size.h * size.dpr);
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    const ctx = c.getContext('2d')!;
    if (!S) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); hits.current = []; return; }
    const resized = fitted.current.w !== size.w || fitted.current.h !== size.h;
    const framing = viewer.framing.state.kind;
    if (framing === 'fit' || (framing === 'fitted' && resized)) {
      fitted.current = { w: size.w, h: size.h };
      const v = fitView(S.floors[viewer.floor], size.w, size.h, S);
      if (v) { Object.assign(viewer.view, v); viewer.framing.to({ kind: 'fitted' }); }
    }
    hits.current = drawMap(ctx, size.dpr, size.w, size.h, { S, t: viewer.t, floor: viewer.floor, follow: viewer.follow, layers: viewer.layers, view: viewer.view });
  }, [version, size, S]);

  const pos = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    const { x: mx, y: my } = pos(e);
    const k = Math.exp(-e.deltaY * 0.0015);
    const v = viewer.view;
    v.x = mx - (mx - v.x) * k;
    v.y = my - (my - v.y) * k;
    v.scale *= k;
    viewer.framing.to({ kind: 'moved' });
    viewer.emit();
  }, []);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  const tip = hover && pointer.state.kind === 'up' ? hitAt(hits.current, viewer.view, hover.x, hover.y) : null;
  return <>
    <canvas ref={canvas} className={`rv-map ${dragging ? 'dragging' : ''} ${tip ? 'pointing' : ''}`}
      onPointerDown={(e) => { pointer.to(press(e.clientX, e.clientY)); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        setHover(pos(e));
        const p = pointer.state;
        if (p.kind === 'up') return;
        viewer.view.x += e.clientX - p.last.x;
        viewer.view.y += e.clientY - p.last.y;
        const next = drag(p, e.clientX, e.clientY);
        pointer.to(next);
        if (next.kind === 'dragging') viewer.framing.to({ kind: 'moved' });
        viewer.emit();
      }}
      onPointerUp={(e) => {
        const was = pointer.state.kind;
        if (was !== 'up') pointer.to({ kind: 'up' });
        if (was === 'pressed') { // a click: follow the player under the pointer
          const p = pos(e);
          const h = hitAt(hits.current, viewer.view, p.x, p.y);
          if (h?.player) viewer.toggleFollow(h.player);
        }
      }}
      onPointerCancel={() => { if (pointer.state.kind !== 'up') pointer.to({ kind: 'up' }); }}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={() => { viewer.fit(); viewer.emit(); }} />
    {tip && S && hover && <Tip x={hover.x} y={hover.y} w={size.w} h={size.h}><RichText S={S} lines={tip.tip} /></Tip>}
  </>;
}

function Tip({ x, y, w, h, children }: { x: number; y: number; w: number; h: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => { const r = ref.current?.getBoundingClientRect(); if (r && (r.width !== box.w || r.height !== box.h)) setBox({ w: r.width, h: r.height }); });
  return <div ref={ref} className="rv-tip" style={{ left: Math.max(4, Math.min(x + 14, w - box.w - 8)), top: Math.max(4, Math.min(y + 14, h - box.h - 8)) }}>{children}</div>;
}
