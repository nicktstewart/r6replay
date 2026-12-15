import { useEffect, useRef, useState } from 'react';
import { HomeScreen } from './screens/Home';
import { ReplaysScreen } from './screens/Replays';
import { MatchesScreen, mapName } from './screens/Matches';
import { CoachScreen } from './screens/Coach';
import { ImproveScreen } from './screens/Improve';
import { SettingsScreen } from './screens/Settings';
import { DEFAULT_FILTER, select } from './store/coach';
import { installCloseToTray, notifyMatch } from './store/background';
import { lastMatch } from './store/home';
import { fmtMeasure } from './store/focus';
import { loadIndex, useIndex, useLibraryRev } from './store/library';
import { adoptRecorders, loadProfiles } from './store/profiles';
import { onMatchesOver, startWatching, useWatch } from './store/watcher';
import { Updates } from './Updates';
import { t } from './i18n';

export type Screen = 'home' | 'improve' | 'matches' | 'coach' | 'replays' | 'settings';
export type Ctx = {
  go: (s: Screen, opts?: { match?: { space: 'mine' | 'tier1'; key: string } }) => void;
  coachMatch?: { space: 'mine' | 'tier1'; key: string };
};

const NAV: [Screen, string][] = [
  ['home', 'Home'],
  ['improve', 'My focus'],
  ['matches', 'Matches'],
  ['coach', 'Stats'],
  ['replays', 'Replays'],
];

/** After a match of this computer ends: one notification with the rating and the clearest finding. */
async function tellAboutMatch(key: string) {
  const [ix, profiles] = await Promise.all([loadIndex('mine'), loadProfiles()]);
  const me = profiles.people.find((p) => p.me) ?? profiles.people[0];
  if (!me) return;
  const sel = select({ mine: ix }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: ['mine'] });
  const last = lastMatch(sel.subject, sel.matches);
  if (!last || last.match.key !== key) return;
  const head = `${mapName(last.match.map)} ${last.won}–${last.lost} · ${t('Rating')} ${last.rating.toFixed(2)}`;
  const f = last.findings.find((x) => x.kind === 'bad') ?? last.findings[0];
  const body = f ? `${f.kind === 'good' ? '▲' : '▼'} ${t(f.m.label)}: ${fmtMeasure(f.m, f.now)} (${t('this match, usually {v}', { v: fmtMeasure(f.m, f.usual) })})`
    : t('Nothing unusual. Open r6replay for the details.');
  await notifyMatch(head, body);
}

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [coachMatch, setCoachMatch] = useState<Ctx['coachMatch']>();
  // the replay folders are watched while the app runs (also hidden in the tray); every account that recorded
  // matches here becomes a player
  useEffect(() => { startWatching(); installCloseToTray(); }, []);
  const told = useRef(new Set<string>());
  useEffect(() => onMatchesOver((keys) => { for (const k of keys) if (!told.current.has(k)) { told.current.add(k); void tellAboutMatch(k); } }), []);
  const mine = useIndex('mine');
  const libRev = useLibraryRev();
  useEffect(() => { if (mine) void adoptRecorders(mine); }, [mine, libRev]);
  useEffect(() => { void loadIndex('tier1'); }, []);
  const watch = useWatch();
  const ctx: Ctx = { coachMatch, go: (to, opts) => { setCoachMatch(opts?.match); setScreen(to); } };
  const nav = (id: Screen, label: string) => <button key={id} className="nav" aria-current={screen === id} onClick={() => setScreen(id)}>
    {t(label)}{id === 'matches' && (watch.live || watch.status === 'adding') && <i className="dot run" title={t('A match is being played')} />}
  </button>;
  return <div className="shell">
    <nav className="side">
      <div className="brand"><span className="mark">r6replay</span></div>
      {NAV.map(([id, label]) => nav(id, label))}
      <div className="side-foot">
        {nav('settings', 'Settings')}
        <p className="side-status"><i className={`dot ${watch.live ? 'run' : 'ok'}`} /> {watch.live ? t('Match being played') : t('Watching your replays')}</p>
        <Updates busy={false} />
      </div>
    </nav>
    <main className={`main main-${screen === 'replays' ? 'report' : screen}`}>
      {screen === 'home' && <HomeScreen ctx={ctx} />}
      {screen === 'improve' && <ImproveScreen ctx={ctx} />}
      {screen === 'matches' && <MatchesScreen ctx={ctx} />}
      {screen === 'coach' && <CoachScreen ctx={ctx} />}
      {screen === 'replays' && <ReplaysScreen ctx={ctx} />}
      {screen === 'settings' && <SettingsScreen ctx={ctx} />}
    </main>
  </div>;
}
