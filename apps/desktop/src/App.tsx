import { useEffect, useState } from 'react';
import { ReplaysScreen } from './screens/Replays';
import { MatchesScreen } from './screens/Matches';
import { CoachScreen } from './screens/Coach';
import { ImproveScreen } from './screens/Improve';
import { loadIndex, useIndex, useLibraryRev } from './store/library';
import { adoptRecorders } from './store/profiles';
import { startWatching, useWatch } from './store/watcher';
import { Updates } from './Updates';
import { saveTheme, storedTheme, type Theme } from './theme';
import { t } from './i18n';
import { LangPicker } from './LangPicker';

export type Screen = 'matches' | 'improve' | 'coach' | 'replays';
export type Ctx = {
  go: (s: Screen, opts?: { match?: { space: 'mine' | 'tier1'; key: string } }) => void;
  coachMatch?: { space: 'mine' | 'tier1'; key: string };
};

const NAV: [Screen, string, string][] = [
  ['matches', 'My matches', 'Your matches and the Tier 1 pro matches, parsed once: open them at once'],
  ['improve', 'Improve', 'Choose what to work on and follow it match by match'],
  ['coach', 'Playstyle', 'Your numbers and coaching advice, from your replays'],
  ['replays', 'Replays', 'Open replays in 2D and 3D'],
];

export function App() {
  const [screen, setScreen] = useState<Screen>('matches');
  const [coachMatch, setCoachMatch] = useState<Ctx['coachMatch']>();
  // the replay folders are watched while the app is open; every account that recorded matches here becomes a player
  useEffect(() => { startWatching(); }, []);
  const mine = useIndex('mine');
  const libRev = useLibraryRev();
  useEffect(() => { if (mine) void adoptRecorders(mine); }, [mine, libRev]);
  useEffect(() => { void loadIndex('tier1'); }, []);
  const watch = useWatch();
  const ctx: Ctx = { coachMatch, go: (to, opts) => { setCoachMatch(opts?.match); setScreen(to); } };
  return <div className="shell">
    <nav className="side">
      <div className="brand"><span className="mark">r6replay</span><small>{t('Desktop')}</small><LangPicker /></div>
      {NAV.map(([id, label, hint]) => <button key={id} className="nav" aria-current={screen === id} title={t(hint)} onClick={() => setScreen(id)}>
        {t(label)}
        {id === 'matches' && (watch.live || watch.status === 'adding') && <i className="dot run" title={t('A match is being played')} />}
      </button>)}
      <div className="side-foot">
        <Updates busy={false} />
        <ThemeToggle />
      </div>
    </nav>
    <main className={`main main-${screen === 'replays' ? 'report' : screen}`}>
      {screen === 'matches' && <MatchesScreen ctx={ctx} />}
      {screen === 'improve' && <ImproveScreen ctx={ctx} />}
      {screen === 'coach' && <CoachScreen ctx={ctx} />}
      {screen === 'replays' && <ReplaysScreen ctx={ctx} />}
    </main>
  </div>;
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return <button className="theme-toggle" onClick={() => { saveTheme(next); setTheme(next); }}>{next === 'light' ? t('Light mode') : t('Dark mode')}</button>;
}

