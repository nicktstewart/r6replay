// Toasts: short notes in the corner of the window (a match was added, a job finished), each with an optional action.
import { useSyncExternalStore } from 'react';
import { t } from './i18n';
import { Icon, type IconName } from './ui';

export type Toast = { id: number; title: string; body?: string; icon?: IconName; tone?: 'good' | 'bad' | 'info'; action?: { label: string; run: () => void } };
let toasts: Toast[] = [];
let next = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function toast(x: Omit<Toast, 'id'>, ms = 9000): number {
  const id = next++;
  toasts = [...toasts.slice(-3), { ...x, id }];
  emit();
  if (ms > 0) setTimeout(() => dismiss(id), ms);
  return id;
}
export function dismiss(id: number) { toasts = toasts.filter((x) => x.id !== id); emit(); }

export function Toasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => toasts);
  return <div className="toasts" role="status" aria-live="polite">{list.map((x) => <div key={x.id} className={`toast tone-${x.tone ?? 'info'}`}>
    {x.icon && <span className="toast-icon"><Icon name={x.icon} size={18} /></span>}
    <div className="toast-text"><b>{x.title}</b>{x.body && <p>{x.body}</p>}</div>
    {x.action && <button className="primary small" onClick={() => { x.action!.run(); dismiss(x.id); }}>{x.action.label}</button>}
    <button className="icon-btn" aria-label={t('Close')} onClick={() => dismiss(x.id)}><Icon name="x" size={14} /></button>
  </div>)}</div>;
}
