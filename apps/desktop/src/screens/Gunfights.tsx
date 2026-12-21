// The Gunfights tab of Stats: the player's duel numbers against the lobby and pros (store/gunfights.ts),
// drawn as scales so the three values can be compared at a glance, each with a plain explanation, then what to work
// on with advice, a practice routine and duels to watch.
import { useMemo } from 'react';
import { matchDay, t } from '../i18n';
import type { Row } from '../store/coach';
import {
  CLEAR_Z, duels, engaged, fightTypes, fmtGun, GUN_GROUPS, GUN_METRICS, GUNFIGHT_MIN, gunFindings, gunStat, LIKELY_Z,
  type Duel, type GunFinding, type GunMetric, type GunStat,
} from '../store/gunfights';
import { mapName } from './Matches';

const day = matchDay;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Where a value sits on the scale, 0 to 100 (%). */
function domain(m: GunMetric, g: GunStat): number {
  if (m.unit === '%') return 1;
  const top = Math.max(g.shown, g.lobby, g.pros, 0);
  if (m.unit === 's') return Math.max(1, Math.ceil((Number.isFinite(top) ? top : 0) * 1.25 * 10) / 10); // reaction times: under a second
  return Math.max(m.unit === '°' ? 12 : 10, Math.ceil((Number.isFinite(top) ? top : 0) * 1.25));
}
const pos = (v: number, max: number) => (Number.isFinite(v) ? Math.min(100, Math.max(0, (v / max) * 100)) : null);

/** good > 0: better than the lobby, in z (positive whatever the metric's direction). */
const goodness = (m: GunMetric, g: GunStat) => (m.better === 'none' ? 0 : m.better === 'high' ? g.z : -g.z);

export function Scale({ you, lobby, pros, max, good, label, title, mid }: {
  you: number; lobby: number; pros?: number; max: number; good: number; label: (v: number) => string; title: string; mid?: number;
}) {
  const y = pos(you, max), l = pos(lobby, max), p = pros === undefined ? null : pos(pros, max), c = mid === undefined ? null : pos(mid, max);
  const from = y !== null && l !== null ? Math.min(y, l) : null, to = y !== null && l !== null ? Math.max(y, l) : null;
  return <div className="gscale" title={title}>
    <div className="gscale-track">
      {c !== null && <span className="gscale-mid" style={{ left: `${c}%` }} />}
      {from !== null && to !== null && to - from > 0.5 && <span className={`gscale-gap ${good > 2 ? 'ok' : good < -2 ? 'bad' : ''}`} style={{ left: `${from}%`, width: `${to - from}%` }} />}
      {l !== null && <span className="gscale-lobby" style={{ left: `${l}%` }} />}
      {p !== null && <span className="gscale-pros" style={{ left: `${p}%` }} />}
      {y !== null && <span className="gscale-you" style={{ left: `${y}%` }} />}
    </div>
    <div className="gscale-ends"><span>{label(0)}</span><span>{label(max)}</span></div>
  </div>;
}

function Verdict({ m, g }: { m: GunMetric; g: GunStat }) {
  if (m.better === 'none') return <span className="gverdict muted">{t('for context')}</span>;
  if (g.duels < GUNFIGHT_MIN) return <span className="gverdict muted">{t('too few fights to judge')}</span>;
  const good = goodness(m, g);
  if (good > CLEAR_Z) return <span className="gverdict ok">{t('better than the lobby')}</span>;
  if (good < -CLEAR_Z) return <span className="gverdict bad">{t('worse than the lobby')}</span>;
  if (good > LIKELY_Z) return <span className="gverdict ok">{t('probably better than the lobby')}</span>;
  if (good < -LIKELY_Z) return <span className="gverdict bad">{t('probably worse than the lobby')}</span>;
  return <span className="gverdict muted">{t('like the lobby')}</span>;
}

function MetricRow({ m, g }: { m: GunMetric; g: GunStat }) {
  const max = domain(m, g), f = (v: number) => fmtGun(m, v);
  const dir = m.better === 'high' ? t('Higher is better.') : m.better === 'low' ? t('Lower is better.') : '';
  return <div className="gmetric">
    <div className="gmetric-text">
      <b>{t(m.label)}</b>
      <span className="muted small">{t(m.plain)} {dir}</span>
    </div>
    <div className="gmetric-chart">
      <Scale you={g.shown} lobby={g.lobby} pros={g.pros} max={max} good={m.better === 'none' ? 0 : goodness(m, g)} label={f}
        title={`${t('You')} ${f(g.shown)} · ${t('Lobby')} ${f(g.lobby)} · ${t('Pros')} ${f(g.pros)} · ${t('{n} fights', { n: g.duels })}`} />
      <div className="gmetric-nums small">
        <span className="gnum-you">{f(g.shown)}</span>
        <span className="muted">{t('lobby')} {f(g.lobby)}</span>
        <span className="muted">{t('pros')} {f(g.pros)}</span>
        <Verdict m={m} g={g} />
      </div>
    </div>
  </div>;
}

function Legend() {
  return <div className="glegend small muted">
    <span><i className="gscale-you static" /> {t('You')}</span>
    <span><i className="gscale-lobby static" /> {t('Lobby (same weapon classes)')}</span>
    <span><i className="gscale-pros static" /> {t('Pros (same guns)')}</span>
    <span><i className="gscale-gap ok static" /><i className="gscale-gap bad static" /> {t('your gap to the lobby: green better, red worse')}</span>
  </div>;
}

function WorkOn({ f, onOpen }: { f: GunFinding; onOpen: (r: Row, t?: number | null) => void }) {
  const v = (x: number) => fmtGun(f.m, x);
  return <article className="advice gwork">
    <div className="advice-head">
      <h3>{t(f.m.label)}</h3>
      <span className={`tag ${f.kind === 'lobby' ? 'bad' : ''}`}>{f.kind === 'lobby' ? t('worse than the lobby') : t('behind pros')}</span>
    </div>
    <p className="nums"><b>{v(f.g.shown)}</b> <span className="muted">{t('lobby')} {v(f.g.lobby)}, {t('pros')} {v(f.g.pros)}, {t('{n} fights', { n: f.g.duels })}</span></p>
    <p className="muted small">{t(f.m.plain)}</p>
    {f.m.advice && <p><b>{t('How to improve')}:</b> {t(f.m.advice)}</p>}
    {f.m.drill && <p><b>{t('Practice')}:</b> {t(f.m.drill)}</p>}
    {f.examples.length > 0 && <div className="examples"><span className="muted small">{t('Watch:')}</span>
      {f.examples.map((d) => <button key={`${d.row.m.key}${d.row.rf.n}${d.t}`} className="chip" onClick={() => onOpen(d.row, d.t)}
        title={`${mapName(d.row.rf.map)} · ${d.w} · ${t('{s} into the round', { s: mmss(d.t) })}`}>
        {mapName(d.row.rf.map)} R{d.row.rf.n} {mmss(d.t)} <span className="muted">{day(d.row.m.time)}</span></button>)}</div>}
  </article>;
}

export function Gunfights({ subject, lobby, pros, name, onOpen }: { subject: Row[]; lobby: Row[]; pros: Row[]; name: string; onOpen: (r: Row, t?: number | null) => void }) {
  const mine = useMemo(() => duels(subject), [subject]);
  const lob = useMemo(() => duels(lobby), [lobby]);
  const pro = useMemo(() => duels(pros), [pros]);
  const stats = useMemo(() => new Map(GUN_METRICS.map((m) => [m.id, gunStat(mine, lob, pro, m)])), [mine, lob, pro]);
  const found = useMemo(() => gunFindings(mine, lob, pro), [mine, lob, pro]);
  if (!mine.length) return null;
  const fights = mine.filter(engaged).length;
  const classes = [...mine.reduce((m, d) => m.set(d.c || '?', (m.get(d.c || '?') ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${c === '?' ? t('unknown') : c} ${Math.round((n / mine.length) * 100)}%`).join(', ');
  const win = GUN_METRICS.find((m) => m.id === 'duelWin')!, w = stats.get('duelWin')!;
  const types = fightTypes(mine, lob).filter((x) => x.n);
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  return <div className="gunfights">
    <section className="card">
      <div className="ghero">
        <div className="strip"><div>
          <span>{t('Fights won')}</span>
          <b>{fmtGun(win, w.shown)}</b>
          <small>{t('lobby {l}, pros {p}', { l: fmtGun(win, w.lobby), p: fmtGun(win, w.pros) })}</small>
          <small>{t('{n} fights', { n: fights })}: {classes}</small>
        </div></div>
        <div>
          <div className="card-head"><h2>{t('Your strengths')}</h2></div>
          {found.strengths.length ? <ul className="strengths">{found.strengths.map((f) => <li key={f.m.id}><b>{t(f.m.label)}</b> <span className="ok">{fmtGun(f.m, f.g.shown)}</span> <span className="muted">{t('lobby')} {fmtGun(f.m, f.g.lobby)}</span></li>)}</ul>
            : <p className="muted">{t('Nothing clearly better than the lobby yet: play more rounds for a clearer picture.')}</p>}
        </div>
      </div>
    </section>

    <section className="card">
      <div className="card-head"><h2>{t('What to work on')}</h2></div>
      {found.work.length ? <div className="gwork-list">{found.work.map((f) => <WorkOn key={f.m.id} f={f} onOpen={onOpen} />)}</div>
        : <p className="muted">{t('Nothing stands out against the lobby or pros. Keep playing: the advice sharpens with more fights.')}</p>}
    </section>

    <section className="card">
    <div className="card-head"><h2>{t('Every measure')}</h2><span className="muted small">{t('A fight is one of your duels with an enemy in which one of you hit or killed the other.')}</span></div>
    <Legend />
    {GUN_GROUPS.map((grp) => {
      const rows = GUN_METRICS.filter((m) => m.group === grp.id && stats.get(m.id)!.n);
      if (!rows.length) return null;
      return <div key={grp.id} className="ggroup">
        <h4>{t(grp.label)} <span className="muted small">{t(grp.plain)}</span></h4>
        {rows.map((m) => <MetricRow key={m.id} m={m} g={stats.get(m.id)!} />)}
      </div>;
    })}

    {types.length > 0 && <div className="ggroup">
      <h4>{t('Fights won, by kind of fight')} <span className="muted small">{t('Your win rate (dot) against the lobby (line); the middle mark is 50 %.')}</span></h4>
      {types.map((x) => {
        const you = x.won / x.n, lb = x.lobbyN ? x.lobbyWon / x.lobbyN : NaN;
        const sd = Number.isFinite(lb) ? Math.sqrt(lb * (1 - lb) / x.n) : 0, z = sd ? (you - lb) / sd : 0;
        return <div key={x.key} className="gmetric">
          <div className="gmetric-text"><b>{t(x.label)}</b><span className="muted small">{t('{n} fights', { n: x.n })}{x.n < GUNFIGHT_MIN ? ` · ${t('few fights: a rough guide')}` : ''}</span></div>
          <div className="gmetric-chart">
            <Scale you={you} lobby={lb} max={1} mid={0.5} good={x.n >= GUNFIGHT_MIN ? z : 0} label={(v) => pct(v)}
              title={`${t('You')} ${pct(you)} · ${t('Lobby')} ${Number.isFinite(lb) ? pct(lb) : '–'} · ${t('{n} fights', { n: x.n })}`} />
            <div className="gmetric-nums small"><span className="gnum-you">{pct(you)}</span><span className="muted">{t('lobby')} {Number.isFinite(lb) ? pct(lb) : '–'}</span></div>
          </div>
        </div>;
      })}
    </div>}

    <p className="muted small">{t('{name}: numbers are pooled over your fights. Lobby: the other players of these rounds, compared with the same weapon classes. Pros: the Tier 1 pack, with the same guns where it has enough fights, else the same class.', { name })} {t('Fights are found from shots and hits. How a first shot opened, and the time from seeing to shooting, need the 3D maps.')}</p>
    </section>
  </div>;
}
