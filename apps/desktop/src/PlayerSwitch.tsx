// A player's name that opens a list of every player to switch to (Home's title, the sidebar chip).
import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';
import type { Person } from './store/profiles';
import { choosePlayer } from './store/player';
import { Icon } from './ui';

export function PlayerSwitch({ people, current, className = '', up = false, children }: {
  people: Person[]; current: Person | undefined; className?: string; up?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (people.length < 2) return <div className={className}>{children}</div>;
  return <div className={`pswitch ${up ? 'up' : ''}`} ref={ref}>
    <button className={`pswitch-btn ${className}`} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} title={t('Switch player')}>
      {children}<Icon name={open !== up ? 'up' : 'down'} size={16} className="muted" />
    </button>
    {open && <ul className="pswitch-menu" role="listbox" aria-label={t('Players')}>
      {people.map((p) => <li key={p.id}><button role="option" aria-selected={p.id === current?.id} className={p.id === current?.id ? 'on' : ''}
        onClick={() => { choosePlayer(p.id); setOpen(false); }}>
        <span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span><span className="grow">{p.name}</span>
        {p.me && <span className="muted small">{t('you')}</span>}{p.id === current?.id && <Icon name="right" size={14} />}
      </button></li>)}
    </ul>}
  </div>;
}
