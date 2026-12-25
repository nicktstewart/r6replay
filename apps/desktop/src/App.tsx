import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HomeScreen } from './screens/Home';
import { ReplaysScreen } from './screens/Replays';
import { MatchesScreen, mapName } from './screens/Matches';
import { MatchScreen } from './screens/Match';
import { CoachScreen, loadFilter } from './screens/Coach';
import { ImproveScreen } from './screens/Improve';
import { SettingsScreen } from './screens/Settings';
import { DEFAULT_FILTER, proRows, select } from './store/coach';
import { evaluate, fmtMeasure } from './store/focus';
import { focusLine, useAutoFocus } from './store/autofocus';
import { duels, gunStat, gunStrengths, GUN_METRICS } from './store/gunfights';
import { installCloseToTray, notifyMatch } from './store/background';
import { lastMatch } from './store/home';
import { playerOf } from './store/match';
import { useActivePlayer } from './store/player';
import { PlayerSwitch } from './PlayerSwitch';
import { loadIndex, useIndex, useLibraryRev, type Space } from './store/library';
import { adoptRecorders, loadProfiles, useProfiles } from './store/profiles';
import { checking, onMatchesOver, startWatching, useWatch } from './store/watcher';
import { Updates } from './Updates';
import { Palette, SCREENS } from './Palette';
import { toast, Toasts } from './Toasts';
import { Icon, Kbd, type IconName } from './ui';
import { t } from './i18n';
import logo from './assets/r6replaystats-logo.png';
import { WEB } from './platform';
import { WebAccess } from './WebAccess';
import { CheckNow } from './CheckNow';
import { Crash } from './Crash';
import { MapCheckScreen } from './viewer/MapCheck';
import { useMapCheck } from './store/mapCheck';

export type Screen = 'home' | 'improve' | 'matches' | 'match' | 'coach' | 'replays' | 'mapcheck' | 'settings';
type MatchRef = { space: Space; key: string };
export type Ctx = {
  go: (s: Screen, opts?: { match?: MatchRef }) => void;
  /** the previous screen (Alt+Left, the mouse's back button) */
  back: () => void;
  /** the match a screen was opened for: the match page, or Stats narrowed to one match */
  coachMatch?: MatchRef;
};

/** After a match of this computer ends: one notification with the rating and the clearest finding, and a toast in
 * the window that opens its page. */
async function tellAboutMatch(key: string, go: Ctx['go']) {
  const [ix, profiles] = await Promise.all([loadIndex('mine'), loadProfiles()]);
  const me = playerOf(profiles.people, ix.matches.find((m) => m.key === key));
  if (!me) return;
  const sel = select({ mine: ix }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: ['mine'] });
  const last = lastMatch(sel.subject, sel.matches);
  if (!last || last.match.key !== key) return;
  const head = `${mapName(last.match.map)} ${last.won}–${last.lost}, ${t('Rating')} ${last.rating.toFixed(2)}`;
  // the focus first: how it went and what to hold on to; without one, what stood out
  const line = focusLine(me.focus, last.rows);
  const f = last.findings.find((x) => x.kind === 'bad') ?? last.findings[0];
  const body = line ? `${line.value ? `${t('{label}: {v} (before: {b})', { label: line.label, v: line.value, b: line.before })}\n` : ''}${t('Next match')}: ${line.cue}`
    : f ? `${f.kind === 'good' ? '▲' : '▼'} ${t(f.m.label)}: ${fmtMeasure(f.m, f.now)} (${t('this match, usually {v}', { v: fmtMeasure(f.m, f.usual) })})`
    : t('Nothing unusual. Open R6 Replay for the details.');
  toast({ title: head, body, icon: 'bolt', tone: last.win === false ? 'bad' : last.win ? 'good' : 'info', action: { label: t('Debrief'), run: () => go('match', { match: { space: 'mine', key } }) } }, 20000);
  await notifyMatch(head, body);
}

type Place = { screen: Screen; match?: MatchRef };

const RAIL_KEY = 'r6replay.rail';
type Rail = { app?: boolean; viewer?: boolean };
const loadRail = (): Rail => { try { return JSON.parse(localStorage.getItem(RAIL_KEY) ?? '{}'); } catch { return {}; } };

/** The sidebar as icons only: remembered apart for the viewer, where the map needs the room and it starts folded, and
 * for the other screens, where it folds by itself in a narrow window. */
function useRail(viewer: boolean): [boolean, () => void] {
  const [saved, setSaved] = useState<Rail>(loadRail);
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 1000px)').matches);
  useEffect(() => { const m = matchMedia('(max-width: 1000px)'); const f = () => setNarrow(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  const rail = viewer ? saved.viewer ?? true : saved.app ?? narrow;
  return [rail, () => {
    const next = { ...saved, [viewer ? 'viewer' : 'app']: !rail };
    setSaved(next);
    try { localStorage.setItem(RAIL_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }];
}

export function App() {
  const [place, setPlace] = useState<Place>({ screen: 'home' });
  const history = useRef<Place[]>([]);
  const [palette, setPalette] = useState(false);
  // the replay folders are watched while the app runs (also hidden in the tray); every account that recorded
  // matches here becomes a player
  useEffect(() => { startWatching(); if (!WEB) installCloseToTray(); }, []);
  const mine = useIndex('mine');
  const libRev = useLibraryRev();
  useEffect(() => { if (mine) void adoptRecorders(mine); }, [mine, libRev]);
  const watch = useWatch(), live = watch.played.kind === 'live';
  const people = useProfiles();
  const me = useActivePlayer(people, mine?.matches);

  // the numbers every screen asks for, worked out while the app is idle, so switching screens finds them ready
  const tier1 = useIndex('tier1');
  useEffect(() => {
    if (!mine || !tier1 || !me) return;
    // one step per idle moment, so the window stays responsive while the pro baseline is worked out
    const accounts = new Set(me.accounts);
    const all = () => select({ mine, tier1 }, accounts, { ...DEFAULT_FILTER, spaces: ['mine'] });
    const ranked = () => { const r = select({ mine, tier1 }, accounts, { ...DEFAULT_FILTER, spaces: ['mine'], types: ['ranked', 'soloduo'] }); return r.matches.length ? r : all(); };
    const steps = [
      () => duels(proRows(tier1)),
      () => evaluate(ranked().subject, ranked().lobby, proRows(tier1), me.tier),
      () => evaluate(all().subject, all().lobby, proRows(tier1), me.tier),
      () => { const s = select({ mine, tier1 }, accounts, loadFilter()); const d = [duels(s.subject), duels(s.lobby), duels(proRows(tier1))] as const; gunStrengths(...d); for (const m of GUN_METRICS) gunStat(...d, m); },
    ];
    let stop = false;
    const ric = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 50));
    const next = () => { const f = steps.shift(); if (!f || stop) return; ric(() => { if (!stop) { f(); next(); } }); };
    next();
    return () => { stop = true; };
  }, [mine, tier1, me, libRev]);

  const placeRef = useRef(place);
  placeRef.current = place;
  const go = useCallback<Ctx['go']>((to, opts) => {
    const cur = placeRef.current;
    if (cur.screen !== to || cur.match?.key !== opts?.match?.key) history.current = [...history.current.slice(-30), cur];
    setPlace({ screen: to, match: opts?.match });
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }, []);
  const back = useCallback(() => { const prev = history.current.pop(); setPlace(prev ?? { screen: 'home' }); }, []);
  const [rail, toggleRail] = useRail(place.screen === 'replays');
  const railRef = useRef(toggleRail);
  railRef.current = toggleRail;
  const ctx: Ctx = useMemo(() => ({ go, back, coachMatch: place.match }), [go, back, place.match]);

  const told = useRef(new Set<string>());
  useAutoFocus(mine, tier1, me, libRev, watch.scan.kind === 'waiting');
  useEffect(() => onMatchesOver((keys) => { for (const k of keys) if (!told.current.has(k)) { told.current.add(k); void tellAboutMatch(k, go); } }), [go]);

  // keyboard: Ctrl+K the palette, Ctrl+B the sidebar, Ctrl+1–6 the screens, Alt+Left back; the mouse's back button too
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/u.test(e.target.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); railRef.current(); return; }
      if ((e.ctrlKey || e.metaKey) && /^[1-6]$/u.test(e.key)) { e.preventDefault(); go(SCREENS[+e.key - 1][0]); return; }
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); back(); return; }
      if (!typing && e.key === '/') { e.preventDefault(); setPalette(true); }
    };
    const mouse = (e: MouseEvent) => { if (e.button === 3) { e.preventDefault(); back(); } };
    addEventListener('keydown', key);
    addEventListener('mouseup', mouse);
    return () => { removeEventListener('keydown', key); removeEventListener('mouseup', mouse); };
  }, [go, back]);

  const mapCheck = useMapCheck();
  const screen = place.screen;
  const active = screen === 'match' ? 'matches' : screen;
  const nav = (id: Screen, label: string, icon: IconName, i: number) => <button key={id} className="nav" aria-current={active === id} onClick={() => go(id)} title={i < 0 ? t(label) : `${t(label)} (Ctrl ${i + 1})`}>
    <Icon name={icon} size={18} /><span>{t(label)}</span>
    {id === 'matches' && (live || watch.scan.kind === 'adding') && <i className="dot run" title={t('A match is being played')} />}
  </button>;
  const status = live ? t('Match being played') : watch.scan.kind === 'adding' ? t('Adding rounds: {done}/{total}', { done: watch.scan.done, total: watch.scan.total })
    : checking(watch) ? t('Looking for new replays…') : watch.upkeep.kind === 'running' ? t('Updating older rounds: {n} done', { n: watch.upkeep.done }) : t('Watching your replays');

  const railLabel = rail ? t('Show the sidebar') : t('Fold the sidebar');

  return <div className={`shell ${rail ? 'rail' : ''}`}>
    <nav className="side">
      <div className="brand">
        <img className="logo" src={logo} width="32" height="32" alt="" />
        <span className="mark">R6 Replay</span>
        <button className="icon-btn" onClick={toggleRail} title={`${railLabel} (Ctrl B)`} aria-label={railLabel} aria-expanded={!rail}><Icon name="panel" size={17} /></button>
      </div>
      <button className="nav" onClick={() => setPalette(true)} title={`${t('Search')} (Ctrl K)`}><Icon name="search" size={18} /><span>{t('Search')}</span><Kbd>Ctrl K</Kbd></button>
      <div className="nav-list">{SCREENS.slice(0, 5).map(([id, label, icon], i) => nav(id, label, icon, i))}{mapCheck && nav('mapcheck', 'Map check', 'cube', -1)}</div>
      <div className="side-foot">
        {WEB ? <WebAccess /> : <Updates busy={false} />}
        <div className={`side-status ${live ? 'live' : ''}`} title={status}><i className={`dot ${live || watch.scan.kind === 'adding' ? 'run' : 'ok'}`} /><span className="grow">{status}</span><CheckNow compact /></div>
        {me && <PlayerSwitch people={people} current={me} up className="me-chip"><span className="avatar">{me.name.slice(0, 1).toUpperCase()}</span><span className="grow">{me.name}</span></PlayerSwitch>}
        {nav('settings', 'Settings', 'settings', 5)}
      </div>
    </nav>
    <main className={`main main-${screen === 'replays' ? 'report' : screen}`}>
      <div className={screen === 'replays' ? 'screen-fill' : ''} key={`${screen}:${place.match?.key ?? ''}`}><Crash where={screen}>
        {screen === 'home' && <HomeScreen ctx={ctx} />}
        {screen === 'improve' && <ImproveScreen ctx={ctx} />}
        {screen === 'matches' && <MatchesScreen ctx={ctx} />}
        {screen === 'match' && <MatchScreen ctx={ctx} />}
        {screen === 'coach' && <CoachScreen ctx={ctx} />}
        {screen === 'replays' && <ReplaysScreen ctx={ctx} />}
        {screen === 'mapcheck' && <MapCheckScreen ctx={ctx} />}
        {screen === 'settings' && <SettingsScreen />}
      </Crash></div>
    </main>
    {palette && <Palette ctx={ctx} onClose={() => setPalette(false)} />}
    <Toasts />
  </div>;
}
