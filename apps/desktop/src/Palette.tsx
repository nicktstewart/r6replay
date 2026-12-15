// The command palette (Ctrl+K): go to any screen or match, or run an action, from the keyboard.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx, Screen } from './App';
import { t } from './i18n';
import { useIndex } from './store/library';
import { scanNow } from './store/watcher';
import { saveTheme, storedTheme } from './theme';
import { Icon, Kbd, type IconName } from './ui';
import { mapName, score, when } from './screens/Matches';
import { typeLabel } from './screens/Match';

type Item = { id: string; group: string; label: string; hint?: string; icon: IconName; hay: string; run: () => void };

export const SCREENS: [Screen, string, IconName][] = [
  ['home', 'Home', 'home'], ['improve', 'My focus', 'focus'], ['matches', 'Matches', 'list'],
  ['coach', 'Stats', 'chart'], ['replays', 'Replays', 'film'], ['settings', 'Settings', 'settings'],
];

export function Palette({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const all = useMemo((): Item[] => {
    const out: Item[] = SCREENS.map(([id, label, icon], i) => ({ id: `s:${id}`, group: t('Go to'), label: t(label), hint: `Ctrl ${i + 1}`, icon, hay: `${label} ${t(label)}`, run: () => ctx.go(id) }));
    const dark = storedTheme() === 'dark';
    out.push(
      { id: 'a:scan', group: t('Actions'), label: t('Look for new replays now'), icon: 'refresh', hay: 'refresh scan replays new', run: () => void scanNow() },
      { id: 'a:theme', group: t('Actions'), label: dark ? t('Switch to the light theme') : t('Switch to the dark theme'), icon: dark ? 'sun' : 'moon', hay: 'theme light dark', run: () => saveTheme(dark ? 'light' : 'dark') },
    );
    const matches = (space: 'mine' | 'tier1') => [...((space === 'mine' ? mine : tier1)?.matches ?? [])].sort((a, b) => b.time.localeCompare(a.time)).slice(0, space === 'mine' ? 200 : 100).map((m): Item => {
      const s = score(m);
      const players = m.rounds[0]?.facts.players.map((p) => p.u).join(' ') ?? '';
      return {
        id: `m:${space}:${m.key}`, group: space === 'mine' ? t('Your matches') : t('Pro matches'),
        label: `${space === 'tier1' && m.title ? m.title : mapName(m.map)}  ${s.text}`, hint: when(m.time), icon: 'list',
        hay: `${mapName(m.map)} ${m.title ?? ''} ${m.event ?? ''} ${t(typeLabel(m, space))} ${when(m.time)} ${players} ${m.tags.join(' ')}`,
        run: () => ctx.go('match', { match: { space, key: m.key } }),
      };
    });
    return [...out, ...matches('mine'), ...matches('tier1')];
  }, [mine, tier1, ctx]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/u).filter(Boolean);
    const hits = words.length ? all.filter((x) => words.every((w) => `${x.label} ${x.hay}`.toLowerCase().includes(w))) : [...all.filter((x) => !x.id.startsWith('m:')), ...all.filter((x) => x.id.startsWith('m:mine:')).slice(0, 8)];
    return hits.slice(0, 60);
  }, [q, all]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const run = (x?: Item) => { if (!x) return; onClose(); x.run(); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(shown.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  let lastGroup = '';
  return <div className="palette-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="palette" role="dialog" aria-label={t('Search')}>
      <div className="palette-in"><Icon name="search" size={18} />
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder={t('Search screens, maps, players, dates…')} aria-controls="palette-list" />
        <Kbd>Esc</Kbd></div>
      <ul className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {shown.map((x, i) => {
          const head = x.group !== lastGroup ? (lastGroup = x.group) : null;
          return <li key={x.id} role="presentation">
            {head && <div className="palette-group">{head}</div>}
            <button role="option" aria-selected={i === sel} onMouseMove={() => setSel(i)} onClick={() => run(x)}>
              <Icon name={x.icon} size={16} /><span className="grow">{x.label}</span>{x.hint && <small className="muted">{x.hint}</small>}
            </button>
          </li>;
        })}
        {!shown.length && <li className="muted palette-none">{t('Nothing found')}</li>}
      </ul>
      <div className="palette-foot muted small"><span><Kbd>↑</Kbd><Kbd>↓</Kbd> {t('move')}</span><span><Kbd>Enter</Kbd> {t('open')}</span><span><Kbd>Alt</Kbd><Kbd>←</Kbd> {t('back')}</span></div>
    </div>
  </div>;
}
