// Small shared pieces of the interface: icons (drawn here, no icon font), the form sparkline, deltas, empty states,
// segmented controls, tabs, switches and popovers. The round line is in RoundTape.tsx.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { t } from './i18n';

const P: Record<string, ReactNode> = {
  home: <><path d="M3 11l9-7 9 7" /><path d="M5 10v10h5v-6h4v6h5V10" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  focus: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></>,
  list: <><path d="M9 6h12M9 12h12M9 18h12" /><path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="3" /></>,
  chart: <><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 6-7" /></>,
  film: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M10 9l5 3-5 3z" fill="currentColor" /></>,
  settings: <><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" /><circle cx="15" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="18" r="2" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.5" /><path d="M20 3.5v5h-5" /></>,
  folder: <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z" />,
  play: <path d="M8 5l11 7-11 7z" fill="currentColor" />,
  right: <path d="M9 6l6 6-6 6" />,
  left: <path d="M15 6l-6 6 6 6" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  more: <><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  tag: <><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" /><circle cx="7.5" cy="7.5" r="1.4" /></>,
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  cube: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></>,
  import: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></>,
  bulb: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></>,
  bell: <><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  sound: <><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></>,
  mute: <><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>,
  video: <><rect x="3" y="6" width="12.5" height="12" rx="2.5" /><path d="M15.5 10.5l5.5-3v9l-5.5-3z" /></>,
  panel: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" /></>,
};
export type IconName = keyof typeof P;

export function Icon({ name, size = 18, className, style }: { name: IconName; size?: number; className?: string; style?: CSSProperties }) {
  return <svg className={`icon ${className ?? ''}`} style={style} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{P[name]}</svg>;
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

export const signed = (v: number, digits = 2) => (v >= 0 ? `+${v.toFixed(digits)}` : v.toFixed(digits));
export const mmss = (s: number | null) => (s === null || s < 0 ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

/** Rating bands, the same everywhere: about 1.0 is an average player of the lobby. */
export const band = (r: number) => (!Number.isFinite(r) ? '' : r >= 1.15 ? 'r-great' : r >= 0.95 ? 'r-good' : r >= 0.8 ? 'r-meh' : 'r-poor');

export function Delta({ v, digits = 2, suffix }: { v: number; digits?: number; suffix?: string }) {
  if (!Number.isFinite(v)) return null;
  return <span className={`delta ${v > 0.005 ? 'up' : v < -0.005 ? 'down' : ''}`}>
    <Icon name={v >= 0 ? 'up' : 'down'} size={12} />{Math.abs(v).toFixed(digits)}{suffix ? ` ${suffix}` : ''}
  </span>;
}

/** The last matches' ratings, oldest left, with the player's usual as a dashed line. */
export function Sparkline({ values, base, w = 220, h = 54, highlightLast = true }: { values: number[]; base?: number | null; w?: number; h?: number; highlightLast?: boolean }) {
  const vs = values.filter(Number.isFinite);
  if (vs.length < 2) return <svg className="spark" width={w} height={h} />;
  const lo = Math.min(...vs, base ?? Infinity, 0.6), hi = Math.max(...vs, base ?? -Infinity, 1.4);
  const x = (i: number) => 4 + (i * (w - 8)) / (vs.length - 1);
  const y = (v: number) => h - 6 - ((v - lo) / (hi - lo || 1)) * (h - 12);
  const pts = vs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = vs[vs.length - 1];
  return <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('Rating over the last {n} matches', { n: vs.length })}>
    {base != null && Number.isFinite(base) && <line x1="0" x2={w} y1={y(base)} y2={y(base)} className="spark-base" />}
    <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    {vs.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={highlightLast && i === vs.length - 1 ? 4 : 2} className={`spark-dot ${band(v)}`} />)}
    {highlightLast && <text x={x(vs.length - 1) - 6} y={Math.max(10, y(last) - 8)} textAnchor="end" className="spark-lab">{last.toFixed(2)}</text>}
  </svg>;
}

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return <div className="empty-state">
    <span className="empty-icon"><Icon name={icon} size={26} /></span>
    <h2>{title}</h2>
    {children}
  </div>;
}

/** A segmented control. */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label?: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) =>
    <button key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

/** Tabs of one screen: arrow keys move between them. */
export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label: string }) {
  const step = (by: number) => { const i = options.findIndex(([v]) => v === value); onChange(options[(i + by + options.length) % options.length][0]); };
  return <div className="tabs" role="tablist" aria-label={label} onKeyDown={(e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1);
    const list = e.currentTarget;
    requestAnimationFrame(() => list.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
  }}>{options.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} tabIndex={value === v ? 0 : -1} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

/** An on/off setting: its name and what it does on the left, the switch on the right. */
export function Switch({ on, onChange, disabled, title, children }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; title: string; children?: ReactNode }) {
  return <label className="switch-row">
    <span className="switch-text"><b>{title}</b>{children && <span className="muted small">{children}</span>}</span>
    <input type="checkbox" role="switch" className="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
  </label>;
}

/** Closes something open on a click elsewhere or Esc; returns the ref of what counts as inside. */
export function useDismiss<E extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<E>(null);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) latest.current(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); latest.current(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  return ref;
}

/** A button that opens a panel under it. The panel gets a function that closes it. */
export function Popover({ label, className = '', title, children }: { label: ReactNode; className?: string; title?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  return <div className="popover" ref={ref}>
    <button className={className} aria-expanded={open} aria-haspopup="dialog" title={title} onClick={() => setOpen(!open)}>{label}<Icon name={open ? 'up' : 'down'} size={16} className="muted" /></button>
    {open && <div className="popover-body" role="dialog">{children(() => setOpen(false))}</div>}
  </div>;
}
