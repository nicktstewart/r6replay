// The Spawn peeks tab of Stats: where defenders peek the attackers' spawns on a map, in the player's own matches and
// in pro matches together (store/peeks.ts), what came of it, and which of those spots catch the player.
import { useEffect, useMemo, useState } from 'react';
import { matchDay, t } from './i18n';
import { PEEK_S } from './store/facts';
import type { Index, MatchEntry } from './store/library';
import { counted, inView, peekHits, peekRates, spots, type PeekHit, type PeekSource, type PeekView, type Spot } from './store/peeks';
import { openInViewer } from './store/viewer';
import { mapName, when } from './screens/Matches';
import { Empty, Icon, mmss, Seg } from './ui';
import { worldToImage } from './viewer/draw2d';
import { floorAt, floorSize, planFloors } from './viewer/floors';
import type { Floor } from './viewer/model';

const SHOWN = 8;
const pct = (x: { n: number; died: number }) => (x.n ? `${((x.died / x.n) * 100).toFixed(1)}%` : '–');

export function SpawnPeeks({ matches, mine, tier1, accounts, map: picked, go }: {
  matches: MatchEntry[]; mine: Index | null; tier1: Index | null; accounts: Set<string>; map?: string; go: () => void;
}) {
  const own = useMemo(() => { const has = new Set(mine?.matches); return matches.filter((m) => has.has(m)); }, [matches, mine]);
  const pros = tier1?.matches ?? [];
  // the maps by how often the player was on them; a map only the pros played comes last
  const maps = useMemo(() => {
    const n = new Map<string, number>();
    for (const m of pros) if (m.rounds.some((r) => r.facts.pk)) n.set(m.map, 0);
    for (const m of own) n.set(m.map, (n.get(m.map) ?? 0) + m.rounds.length);
    return [...n].sort((a, b) => b[1] - a[1]).map(([m]) => m);
  }, [own, pros]);
  const [chosen, setChosen] = useState<string | null>(null);
  const map = picked ?? chosen ?? maps[0];
  const [source, setSource] = useState<PeekSource>('both');
  const [view, setView] = useState<PeekView>('all');
  const [open, setOpen] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => { setOpen(0); setAll(false); }, [map, source, view]);

  const hits = useMemo(() => (map ? peekHits([
    ...(source === 'pros' ? [] : own.map((m) => ({ m, space: 'mine' as const }))),
    ...(source === 'mine' ? [] : pros.map((m) => ({ m, space: 'tier1' as const }))),
  ], map, accounts) : []), [own, pros, map, source, accounts]);
  // spots are made of every fight, so a spot keeps its place and its record when only the player's own are shown
  const list = useMemo(() => spots(hits).filter((s) => s.hits.some((h) => inView(h, view)) && (view !== 'all' || s.kills > 0 || s.tries > 1)), [hits, view]);
  const mineRates = useMemo(() => (map ? peekRates(matches, map, accounts) : null), [matches, map, accounts]);
  const proRates = useMemo(() => (map ? peekRates(pros, map, new Set()) : null), [pros, map]);

  if (!map) return <Empty icon="focus" title={t('No spawn peeks yet')}><p className="muted">{t('They appear once a match with an attack and a defence round is in the library.')}</p></Empty>;
  const have = counted(own, map), havePros = counted(pros, map);
  const shown = all ? list : list.slice(0, SHOWN), sel = Math.min(open, Math.max(0, shown.length - 1));
  const worst = [...list].filter((s) => s.caught > 0).sort((a, b) => b.caught - a.caught)[0];
  const watch = (h: PeekHit) => void openInViewer(h.space, h.m.key, `${h.m.title ?? mapName(h.m.map)}, ${when(h.m.time)}, R${h.r.n}`, go, h.r.n, h.pk.t, h.rf.players[h.pk.d].u);

  return <>
    <section className="card strip">
      <div title={t('Attack rounds in which you died to a defender in the first {s} s, on this map.', { s: PEEK_S })}><span>{t('Caught by a spawn peek')}</span><b>{pct(mineRates!.me)}</b>
        <small>{t('{n} of {of} attack rounds', { n: mineRates!.me.died, of: mineRates!.me.n })}</small></div>
      <div><span>{t('Others in your matches')}</span><b>{pct(mineRates!.others)}</b><small>{t('{n} of {of} attack rounds', { n: mineRates!.others.died, of: mineRates!.others.n })}</small></div>
      <div><span>{t('Pros')}</span><b>{pct(proRates!.others)}</b><small>{t('{n} of {of} attack rounds', { n: proRates!.others.died, of: proRates!.others.n })}</small></div>
      <div title={t('Defence rounds in which you fought an attacker in the first {s} s.', { s: PEEK_S })}><span>{t('Your own peeks')}</span><b>{mineRates!.own.kills}–{mineRates!.own.deaths}</b><small>{t('kills and deaths in {n} tries', { n: mineRates!.own.tries })}</small></div>
    </section>

    <section className="card">
      <div className="card-head"><h2>{t('Where defenders peek')}</h2>
        <span className="muted small">{t('Fights between a defender and an attacker in the first {s} s, by where the defender stood. A try is one defender in one round.', { s: PEEK_S })}</span></div>
      <div className="filters peek-filters">
        {!picked && <select aria-label={t('Map')} value={map} onChange={(e) => setChosen(e.target.value)}>{[...new Set([map, ...maps])].map((m) => <option key={m} value={m}>{mapName(m)}</option>)}</select>}
        <Seg value={source} onChange={setSource} label={t('Library')} options={[['both', t('Both')], ['mine', t('My matches')], ['pros', t('Pros')]]} />
        <Seg value={view} onChange={setView} label={t('Show')} options={[['all', t('Everyone')], ['caught', t('Caught you')], ['peeked', t('Your peeks')]]} />
      </div>
      {worst && view !== 'peeked' && <p>{t(worst.caught === 1 ? 'Spot {n} has caught you once here. Look at it before you leave the spawn.' : 'Spot {n} has caught you {k} times here. Look at it before you leave the spawn.', { n: list.indexOf(worst) + 1, k: worst.caught })}</p>}
      {!list.length ? <p className="muted">{view === 'caught' ? t('No spawn peek has killed you on this map.') : view === 'peeked' ? t('You have not peeked a spawn on this map.') : t('No spawn peeks on this map in these matches.')}</p>
        : <div className="peeks">
          <PeekMap map={map} list={shown} sel={sel} view={view} onPick={setOpen} />
          <div>
            <ol className="peek-list">{shown.map((s, i) => <SpotRow key={i} s={s} n={i + 1} on={i === sel} view={view} onPick={() => setOpen(i)} onWatch={watch} />)}</ol>
            {list.length > SHOWN && <button className="link" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all {n} spots', { n: list.length })}</button>}
          </div>
        </div>}
      {have.rounds < have.of && <p className="muted small">{t('{n} of your {of} rounds here are counted so far; the rest are added between matches.', { n: have.rounds, of: have.of })}</p>}
      {source !== 'mine' && !havePros.rounds && <p className="muted small">{t('There are no pro spawn peeks for this map.')}</p>}
    </section>
  </>;
}

function SpotRow({ s, n, on, view, onPick, onWatch }: { s: Spot; n: number; on: boolean; view: PeekView; onPick: () => void; onWatch: (h: PeekHit) => void }) {
  const [a, b] = s.dist.map(Math.round), hits = s.hits.filter((h) => inView(h, view));
  return <li className={on ? 'on' : ''}>
    <button className="peek-head" aria-expanded={on} onClick={onPick}>
      <i>{n}</i>
      <span><b>{t(s.kills === 1 ? '1 kill' : '{n} kills', { n: s.kills })}, {t(s.deaths === 1 ? '1 death' : '{n} deaths', { n: s.deaths })}</b> <span className="muted">{t(s.tries === 1 ? 'in 1 try' : 'in {n} tries', { n: s.tries })}</span>
        <small className="muted">{a === b ? `${a} m` : `${a}–${b} m`}, {[s.pros ? t('pros {n}', { n: s.pros }) : '', s.mine ? t('your matches {n}', { n: s.mine }) : ''].filter(Boolean).join(', ')}</small></span>
      {s.caught > 0 && <span className="tag bad">{t(s.caught === 1 ? 'Caught you' : 'Caught you {n} times', { n: s.caught })}</span>}
    </button>
    {on && <ul className="peek-hits">{hits.slice(0, 6).map((h) => {
      const d = h.rf.players[h.pk.d], x = h.rf.players[h.pk.a];
      return <li key={`${h.space}${h.m.key}${h.r.n}${h.pk.d}-${h.pk.a}`}>
        <span className="num" title={t('Seconds into the round')}>{mmss(h.pk.t)}</span>
        <span><b className={h.pk.r === 'k' ? 'side-D' : h.pk.r === 'd' ? 'side-A' : 'muted'}>{h.pk.r === 'k' ? t('{a} killed {b}', { a: d.u, b: x.u }) : h.pk.r === 'd' ? t('{a} killed {b}', { a: x.u, b: d.u }) : t('{a} shot at {b}', { a: d.u, b: x.u })}</b>
          <small className="muted">{[h.pk.w, `${Math.round(h.pk.m)} m`, h.pk.hs ? t('headshot') : '', h.m.title ?? matchDay(h.m.time)].filter(Boolean).join(', ')}</small></span>
        {h.r.file && <button className="ghost small" onClick={() => onWatch(h)} title={t('Watch from 3 s before')}><Icon name="play" size={14} />{t('Watch')}</button>}
      </li>;
    })}
      {hits.length > 6 && <li className="muted small">{t('and {n} more', { n: hits.length - 6 })}</li>}</ul>}
  </li>;
}

/** The map's floor with every spot on it and lines to where the attackers were; the chosen spot is on top. */
function PeekMap({ map, list, sel, view, onPick }: { map: string; list: Spot[]; sel: number; view: PeekView; onPick: (i: number) => void }) {
  const [got, setGot] = useState<{ map: string; floors: Floor[] | null } | null>(null);
  useEffect(() => { let on = true; void planFloors(map).then(({ floors }) => { if (on) setGot({ map, floors }); }); return () => { on = false; }; }, [map]);
  // a map without a plan: metres as they are, north up, on an empty ground
  const floors: Floor[] = got?.floors ?? [{ name: '', z: [null, null], matrix: [[20, 0], [0, -20]], offset: [0, 0] }];
  const floorOf = (s: Spot) => floorAt(floors, s.at[2]);
  const [floor, setFloor] = useState(0);
  useEffect(() => { if (list[sel]) setFloor(floorOf(list[sel])); }, [got, list, sel]);
  if (!got || got.map !== map) return <div className="peek-map" />;
  const f = floors[Math.min(floor, floors.length - 1)], ppm = Math.hypot(f.matrix[0][0], f.matrix[1][0]) || 20;
  // every floor in the same frame: all the fights with room around them (a spawn can lie outside the picture)
  const pts = list.flatMap((s) => s.hits.flatMap((h) => [h.pk.dp, h.pk.ap])).map((p) => worldToImage(f, p[0], p[1]));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), pad = 12 * ppm, [W, H] = floorSize(f);
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), u = Math.max(w, h) / 100; // u: a hundredth of the picture
  const order = list.map((_, i) => i).filter((i) => floorOf(list[i]) === floor).sort((a, b) => +(a === sel) - +(b === sel));
  return <div className="peek-map">
    {floors.length > 1 && <Seg value={String(floor)} onChange={(v) => setFloor(+v)} label={t('Floor')} options={floors.map((x, i): [string, string] => { const n = list.filter((s) => floorOf(s) === i).length; return [String(i), n ? `${x.name} (${n})` : x.name]; })} />}
    <svg viewBox={`${x0} ${y0} ${w} ${h}`} role="img" aria-label={t('Where defenders peek on {map}', { map: mapName(map) })}>
      {f.img && <image href={f.img.src} width={W} height={H} />}
      {order.map((i) => {
        const s = list[i], on = i === sel, [cx, cy] = worldToImage(f, s.at[0], s.at[1]);
        return <g key={i} className={`peek-spot ${on ? 'on' : ''}`} onClick={() => onPick(i)}>
          {s.hits.filter((x) => inView(x, view) && (on || x.pk.r === 'k')).map((x, k) => {
            const [dx, dy] = worldToImage(f, x.pk.dp[0], x.pk.dp[1]), [ax, ay] = worldToImage(f, x.pk.ap[0], x.pk.ap[1]);
            return <g key={k} className={`peek-${x.pk.r}`}><line x1={dx} y1={dy} x2={ax} y2={ay} strokeWidth={u * (on ? 0.4 : 0.22)} strokeDasharray={x.pk.r === 'o' ? `${u} ${u}` : undefined} />
              <circle cx={ax} cy={ay} r={u * (on ? 0.9 : 0.6)} strokeWidth={u * 0.3} className={x.me === 'caught' ? 'me' : ''} /></g>;
          })}
          <circle cx={cx} cy={cy} r={u * (on ? 2.5 : 2)} className="peek-dot" />
          <text x={cx} y={cy} fontSize={u * (on ? 2.8 : 2.3)} textAnchor="middle" dominantBaseline="central">{i + 1}</text>
        </g>;
      })}
    </svg>
    <p className="muted small peek-key"><i className="d" />{t('Defender')} <i className="a" />{t('Attacker')} <i className="me" />{t('You, attacking')}</p>
  </div>;
}
