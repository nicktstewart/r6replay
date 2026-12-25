// The round viewer's panels, in R6 Replay's own look: the scoreboard, the round strip and match stats, the kill feed,
// the followed player's card, the round's details, the layers, the legend and the timeline.
// Ported from r6-dissect's viewer/viewer.js (MIT, nicktstewart; see NOTICE.md).
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { Advantage } from '../RoundTape';
import { Icon } from '../ui';
import { teamName } from '../teamName';
import { doingAt, type Rich } from './draw2d';
import { GLYPHS, iconOf, isCommon } from './gadgets';
import {
  ACTION_LABELS, cleanName, firstAfter, fmt, fmtT, GADGET_ACTIONS, killsBy, ROUND_SECONDS, sideOf, sideOfName, STATE_LABELS, statusAt, WIN_LABELS,
  type Ev, type Raw, type RoundState,
} from './model';
import { LISTEN_MAX, useListen } from './listen';
import { FEED_KINDS, groupKeys, groupRounds, LAYER_IDS, matchTitle, resultOf, roundLabel, SPEEDS, summaryOf, viewer, type FeedKind, type LayerId } from './session';

const plural = (n: number, one: string, many: string) => (n === 1 ? t(one, { n }) : t(many, { n }));
const roleName = (role: string | undefined) => (role === 'Attack' ? t('Attack') : role === 'Defense' ? t('Defence') : role || '');

/** A player's name in their team's colour. */
export function Name({ S, n }: { S: RoundState; n: string }) {
  return n ? <b className={`rv-n side-${sideOfName(S, n)}`}>{n}</b> : <i className="muted">{t('unknown')}</i>;
}
export function RichText({ S, lines }: { S: RoundState; lines: Rich[] }) {
  return <>{lines.map((parts, i) => <div key={i}>{parts.map((p, j) => typeof p === 'string' ? <Fragment key={j}>{p}</Fragment>
    : 'n' in p ? <Name key={j} S={S} n={p.n} /> : <span key={j} className="muted">{p.m}</span>)}</div>)}</>;
}

// ---------- the scoreboard ----------

/** The two teams, team 0 on the left across rounds: each team's players in a row (name, operator, health, kills,
 * weapon, what they are doing), the score and the clock between them, after the broadcast's. */
function hudSides(S: RoundState): [string, Raw][] {
  const teams = S.round.teams || [];
  const roles = [...new Set(S.players.map((p) => p.team))];
  const left = (teams[0] && teams[0].role) || roles[0];
  const right = (teams[1] && teams[1].role) || roles.find((r) => r !== left);
  return [[left, teams[0]], [right, teams[1]]];
}

/** How long the action phase runs: 3 minutes, or what the round's own timer started from (custom games go to 30). */
function actionSeconds(S: RoundState) {
  const list: Raw[] = S.round.movement?.[0]?.samples || [], q = list.find((x) => x.phase === 'action' && x.time > 0 && Number.isFinite(x.clock));
  const all = q ? Math.round((q.clock ?? 0) + q.time) : 0;
  return all > ROUND_SECONDS + 5 ? all : ROUND_SECONDS;
}
export function clockOf(S: RoundState, at: number) {
  const acts: Raw[] = S.round.defuserActions || [];
  const plant = acts.find((a) => a.kind === 'plant' && a.completed);
  const disable = acts.find((a) => a.kind === 'disable' && a.completed);
  const label = at < 0 ? `${t('Prep')} ${fmt(-at)}`
    : disable && at >= disable.end.time ? `${t('Disabled')} +${fmt(at - disable.end.time)}`
    : plant && at >= plant.end.time ? `${t('Planted')} +${fmt(at - plant.end.time)}` : `${t('Action')} ${fmt(at)}`;
  // the broadcast clock counts down: prep, then the round's 3 minutes, then the defuser's 45 seconds once planted
  const planted = at >= 0 && !!plant && at >= plant.end.time;
  const left = at < 0 ? -at : planted ? Math.max(0, 45 - (at - plant.end.time)) : Math.max(0, actionSeconds(S) - at);
  return { label, left: `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`, phase: at < 0 ? 'prep' : planted ? 'planted' : '' };
}

export function Hud({ S }: { S: RoundState }) {
  const at = viewer.t;
  const r = S.round;
  const sides = hudSides(S);
  const clock = clockOf(S, at);
  const sub = [r.roundNumber != null ? t('Round {n}', { n: r.roundNumber + 1 }) : '', r.site ? cleanName(r.site) : ''].filter(Boolean).join(', ');
  const side = (i: number) => {
    const [role, team] = sides[i];
    return <div className={`rv-hud-side side-${sideOf(role)} ${i ? 'right' : ''}`}>
      <div className="rv-hud-team"><span className="tn">{team ? teamName(team.name) : roleName(role)}</span><span className="role">{roleName(role)}</span></div>
      <div className="rv-hud-cards">{S.players.filter((q) => q.team === role).map((p) => {
        const st = statusAt(p, at);
        const f = st.max ? Math.max(0, Math.min(1, st.hp / st.max)) : 0;
        const po = st.posture;
        // the one thing worth knowing now, in the place of the weapon: dead, downed, on a camera, reloading, aiming
        const state = st.dead ? t('dead') : st.downed ? t('downed') : STATE_LABELS[po.state] && po.state !== 'downed' ? t(STATE_LABELS[po.state])
          : st.reload ? t('reloading') : po.ads ? t('ADS') : '';
        const gun = p.loadout && p.loadout.primary && p.loadout.primary.name;
        return <button key={p.name} className={`rv-pc ${st.dead ? 'dead' : ''} ${st.downed ? 'downed' : ''} ${p.name === viewer.follow ? 'selected' : ''}`}
          title={t('Follow {name}', { name: p.name })} onClick={() => viewer.toggleFollow(p.name)}>
          <span className="rv-pc-top"><span className="rv-pc-n">{p.name}</span><span className="rv-pc-kd" title={t('Kills so far')}>{killsBy(S, p.name, at)}</span></span>
          <span className="rv-pc-hp"><span style={{ width: `${st.dead ? 0 : f * 100}%` }} /></span>
          <span className="rv-pc-bot"><span className="rv-pc-op">{p.op || '?'}</span>{state ? <span className="rv-pc-state">{state}</span> : <span className="rv-pc-gun">{gun || ''}</span>}
            <span className="rv-pc-hpn">{st.dead || !st.max || f >= 1 ? '' : Math.round(st.hp)}</span></span>
        </button>;
      })}</div>
    </div>;
  };
  return <section className="rv-hud" aria-label={t('Scoreboard')}>
    {side(0)}
    <div className="rv-hud-mid">
      {sides.map(([role, team], i) => <b key={i} className={`rv-hud-score side-${sideOf(role)}`} style={{ order: i * 2 }}>{team ? (team.startingScore ?? '') : ''}</b>)}
      <div className="rv-hud-clock" style={{ order: 1 }}><b className={clock.phase}>{clock.left}</b><span title={sub}>{sub}</span></div>
    </div>
    {side(1)}
  </section>;
}

// ---------- the round strip ----------

export function RoundsBar({ title, statusText, extra }: { title?: string | null; statusText: string; extra?: ReactNode }) {
  const s = viewer;
  const keys = groupKeys(s);
  const order = groupRounds(s);
  const many = s.rounds.length > 1;
  return <nav className="rv-rounds" aria-label={t('Rounds')}>
    {keys.length > 1 && <select className="rv-match-select" value={s.group ?? ''} title={t('Matches in what you opened')}
      onChange={(e) => { const o = groupRounds(s, e.target.value); if (o.length) void s.selectRound(o[0]); }}>
      {keys.map((k) => <option key={k} value={k}>{matchTitle(s, k)}</option>)}
    </select>}
    {title && <b className="rv-title" title={title}>{title}</b>}
    {many && <div className="rv-round-list">{order.map((i) => {
      const r = s.rounds[i], load = r.load.state;
      const sm = summaryOf(r);
      const res = resultOf(s, i, order);
      const bump = (k: number) => (res && res.inferred && sm && !sm.inferred && res.team === k ? 1 : 0); // the result the header missed
      const score = sm && sm.teams.length === 2 ? `${sm.teams[0].score + bump(0)}–${sm.teams[1].score + bump(1)}` : load.kind === 'failed' ? t('error') : '…';
      const title = sm ? `${roundLabel(r)}: ${sm.site}${res && res.role ? ` · ${t('{side} won', { side: roleName(res.role) })}${res.inferred ? ` ${t("(from the next round's score: the recording ended early)")}` : ''}` : ''}` +
        `${sm.how && WIN_LABELS[sm.how] ? ` (${t(WIN_LABELS[sm.how])})` : ''}${res && res.cut ? ` · ${t('the recording ended before the result')}` : ''}`
        : load.kind === 'failed' ? load.error : `${r.label}: ${t('reading…')}`;
      return <button key={i} className={`rv-round win-${res && res.role ? sideOf(res.role) : 'x'} ${res?.inferred ? 'inferred' : ''} ${res?.cut ? 'cut' : ''}`}
        aria-pressed={i === s.current} title={title} onClick={() => void s.selectRound(i)}>
        <span className="rl">{roundLabel(r)}</span><span className="rs">{res && res.cut ? t('cut') : score}</span>
      </button>;
    })}</div>}
    <span className="rv-status muted" title={statusText}>{title && viewer.stage.state.kind !== 'opening' ? '' : statusText}</span>
    {extra}
    {many && <button className={`small ${s.statsOpen ? 'primary' : 'ghost'}`} onClick={() => s.setStats(!s.statsOpen)} title={t('Per-player totals and round results')}>{t('Match stats')}</button>}
  </nav>;
}

export function MatchStats() {
  const s = viewer;
  const order = groupRounds(s);
  const rounds = order.map((i) => s.rounds[i]).map(summaryOf).filter((x) => !!x);
  const close = <button className="icon-btn" onClick={() => s.setStats(false)} aria-label={t('Close')}><Icon name="x" size={16} /></button>;
  if (!rounds.length) return <div className="rv-stats"><div className="rv-stats-head"><b>{t('Match stats')}</b><span className="grow" />{close}</div><p className="muted">{t('No round read yet.')}</p></div>;
  const last = rounds[rounds.length - 1];
  const teamNames = last.teams.map((x) => teamName(x.name));
  type Agg = { name: string; team: number; ops: string[]; rounds: number; kills: number; deaths: number; assists: number; hs: number; ek: number; ed: number; kost: number };
  const agg = new Map<string, Agg>();
  for (const r of rounds) {
    for (const p of r.players) {
      const a = agg.get(p.name) || { name: p.name, team: p.team, ops: [], rounds: 0, kills: 0, deaths: 0, assists: 0, hs: 0, ek: 0, ed: 0, kost: 0 };
      a.rounds++; a.kills += p.kills; a.deaths += p.deaths; a.assists += p.assists; a.hs += p.hs;
      a.ek += p.entryKill ? 1 : 0; a.ed += p.entryDeath ? 1 : 0; a.kost += p.kost ? 1 : 0; a.team = p.team;
      if (p.op && !a.ops.includes(p.op)) a.ops.push(p.op);
      agg.set(p.name, a);
    }
  }
  const tdm = last.mode === 'TeamDeathmatchMode';
  const rows = [...agg.values()].sort((a, b) => a.team - b.team || b.kills - a.kills || a.deaths - b.deaths);
  const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '–');
  let lastTeam: number | null = null;
  return <div className="rv-stats">
    <div className="rv-stats-head">
      <b>{teamNames[0] || t('Team {n}', { n: 0 })} {last.teams[0] ? last.teams[0].score : ''} – {last.teams[1] ? last.teams[1].score : ''} {teamNames[1] || t('Team {n}', { n: 1 })}</b>
      <span className="muted">{last.map} · {last.matchType} · {plural(rounds.length, '{n} round read', '{n} rounds read')}</span>
      <span className="grow" />{close}
    </div>
    <table className="grid rv-ms">
      <thead><tr><th>{t('Player')}</th><th>{t('Operators')}</th><th className="num" title={t('Kills')}>K</th><th className="num" title={t('Deaths')}>D</th><th className="num" title={t('Kills minus deaths')}>±</th>
        <th className="num" title={t('Assists')}>A</th><th className="num" title={t('Headshot kills')}>HS</th>
        {!tdm && <><th className="num" title={t('Opening kills – opening deaths')}>{t('Entry')}</th><th className="num" title={t('Rounds with a kill, assist, plant, survival or being traded within 5 s')}>KOST</th></>}
        <th className="num" title={t('Rounds played')}>{t('Rds')}</th></tr></thead>
      <tbody>{rows.map((a) => {
        const head = a.team !== lastTeam ? <tr className="rv-ms-team"><td colSpan={tdm ? 8 : 10}>{teamNames[a.team] || t('Team {n}', { n: a.team })}</td></tr> : null;
        lastTeam = a.team;
        const role = (last.teams[a.team] || { role: '' }).role;
        const pm = a.kills - a.deaths;
        return <Fragment key={a.name}>{head}<tr>
          <td><span className={`rv-swatch side-${sideOf(role)}`} />{a.name}</td><td className="muted">{a.ops.join(', ')}</td>
          <td className="num">{a.kills}</td><td className="num">{a.deaths}</td><td className={`num ${pm > 0 ? 'ok' : pm < 0 ? 'bad' : ''}`}>{pm > 0 ? '+' : ''}{pm}</td>
          <td className="num">{a.assists}</td><td className="num">{pct(a.hs, a.kills)}</td>
          {!tdm && <><td className="num">{a.ek}–{a.ed}</td><td className="num">{pct(a.kost, a.rounds)}</td></>}
          <td className="num">{a.rounds}</td>
        </tr></Fragment>;
      })}</tbody>
    </table>
    {!tdm && <table className="grid rv-ms">
      <thead><tr><th>{t('Round')}</th><th>{t('Winner')}</th><th>{t('How')}</th><th>{t('Site')}</th><th>{t('Opening kill')}</th></tr></thead>
      <tbody>{order.map((i) => {
        const r = s.rounds[i];
        const res = resultOf(s, i, order) || { team: -1 };
        const sm = summaryOf(r);
        if (!sm) return null;
        return <tr key={i} className="rv-ms-row" onClick={() => { s.setStats(false); void s.selectRound(i); }}>
          <td>{roundLabel(r)}</td>
          <td>{res.team >= 0 ? <><span className={`side-${sideOf(res.role)}`}>{teamName(sm.teams[res.team].name)} ({roleName(res.role)})</span>{res.inferred ? <span className="muted" title={t("The recording ended early; from the next round's score")}> {t('inferred')}</span> : null}</>
            : <span className="muted">{t('recording ended early')}</span>}</td>
          <td className="muted">{sm.how && WIN_LABELS[sm.how] ? t(WIN_LABELS[sm.how]) : ''}</td><td>{sm.site}</td><td className="muted">{sm.firstBlood}</td>
        </tr>;
      })}</tbody>
    </table>}
    <p className="muted small">{t('Kills, deaths and headshots from the kill feed; assists from the scoreboard. Players who left are counted for the rounds they played.')}</p>
  </div>;
}

// ---------- the kill feed ----------

/** How a downed player got up, when no teammate knelt beside them (r6-dissect's `revive`). */
const REVIVES: Record<string, string> = { healing_patch: 'revived (Healing Patch)', finka: 'revived (Adrenal Surge)', kona: 'revived (Kóna Station)',
  welcome_mat: 'got free of the Welcome Mat', armor_pack: 'got up alone (Rook’s armor)' };

function EventText({ S, e }: { S: RoundState; e: Ev }) {
  const N = (n: string) => <Name S={S} n={n} />;
  switch (e.kind) {
    case 'kill': {
      if (!e.actor) return <>{N(e.target ?? '')} <span className="muted">{t('died')}{e.how ? ` (${t(e.how)})` : ''}</span></>;
      const a = S.byName.get(e.actor), v = S.byName.get(e.target ?? '');
      const tk = !!a && !!v && a.team === v.team;
      const self = e.actor === e.target;
      return <>{N(e.actor)} <span className="ico">{self ? '☠' : '▸'}</span> {self ? null : N(e.target ?? '')}
        {e.weapon ? <span className="muted"> {e.weapon}</span> : null}{e.headshot ? <span className="rv-tag hs">HS</span> : null}
        {e.bled ? <span className="muted"> ({t('bled out')})</span> : null}
        {tk && !self ? <span className="rv-tag tk">TK</span> : null}{e.credited ? <span className="muted"> ({t('credit {name}', { name: e.credited })})</span> : null}</>;
    }
    case 'down': return e.actor === e.target || !e.actor
      ? <>{N(e.target ?? '')} <span className="muted">{e.actor ? t('went down (self)') : t('went down')}{e.how ? ` (${t(e.how)})` : ''}</span></>
      : <>{N(e.actor)} <span className="ico">↓</span> {N(e.target ?? '')} <span className="muted">{t('downed')}{e.how ? ` (${t(e.how)})` : ''}</span></>;
    case 'revive': if (e.actor === e.target) return <>{N(e.target ?? '')} <span className="ico">✚</span> <span className="muted">{t(REVIVES[e.how ?? ''] ?? 'got up alone')}</span></>;
      if (e.how && REVIVES[e.how]) return <>{N(e.actor)} <span className="ico">✚</span> {N(e.target ?? '')} <span className="muted">{t(REVIVES[e.how])}</span></>;
      return <>{N(e.actor)} <span className="ico">✚</span> {N(e.target ?? '')} <span className="muted">{t('revived')}</span></>;
    case 'gadget': return <>{N(e.actor)} <span className="muted">{ACTION_LABELS[e.sub ?? ''] ? t(ACTION_LABELS[e.sub ?? '']) : e.sub}</span>{e.item ? ` ${e.item}` : ''}</>;
    case 'defuser': return <>{e.actor ? <>{N(e.actor)} </> : null}<span className={`rv-tag ${e.sub === 'plant' ? 'pl' : 'df'}`}>{e.sub === 'plant' ? t('planted') : t('disabled')}</span></>;
  }
  return null;
}

/** What has happened so far, newest on top, as the broadcast's kill feed does. */
const FEED_ROWS = 7;
export function Feed({ S }: { S: RoundState }) {
  const kinds = viewer.feed;
  const rows = useMemo(() => S.events.filter((e) => kinds[e.kind as FeedKind]), [S, kinds]);
  const past = rows.slice(0, firstAfter(rows, viewer.t + 1e-9)).slice(-FEED_ROWS).reverse();
  return <ol className="rv-feed" aria-label={t('Kill feed')}>{past.map((e, i) => <li key={`${e.t}:${i}:${e.kind}`} className={`ev-${e.kind}`} onClick={() => viewer.seek(e.t - 2)} title={t('Go to 2 s before')}>
    <span className="t">{fmtT(e.t)}</span><span className="et"><EventText S={S} e={e} /></span>
  </li>)}</ol>;
}

// ---------- the followed player ----------

export function PlayerCard({ S, name }: { S: RoundState; name: string }) {
  const p = S.byName.get(name);
  if (!p) return null;
  const at = viewer.t;
  const st = statusAt(p, at);
  const lo = p.loadout || {};
  const gun = (g: Raw) => g && g.name ? <>{g.name}{g.loaded || g.magazine ? <span className="muted"> {g.loaded || g.magazine} / {g.reserve ?? '?'}</span> : null}</> : null;
  const list: [string, ReactNode][] = ([[t('Primary'), gun(lo.primary)], [t('Secondary'), gun(lo.secondary)], [t('Gadget'), lo.gadget ? lo.gadget.name : null],
    [t('Gadget 2'), lo.secondaryGadget ? lo.secondaryGadget.name : null]] as [string, ReactNode][]).filter((x) => x[1]);
  const kills = S.events.filter((e) => e.kind === 'kill' && e.actor === p.name && e.t <= at);
  const taken = p.damage.filter((d) => d.t <= at).reduce((a, d) => a + (d.amount || 0), 0);
  const reloads = p.reloads.filter((r) => r.t0 <= at).length;
  const act = doingAt(p, at, st.dead);
  const shots = firstAfter(p.shotTimes.map((x) => ({ t: x })), at + 1e-6);
  const used = p.actions.filter((a) => GADGET_ACTIONS.has(a.action) && a.t0 <= at).length;
  const k = st.dead && p.death ? S.events.find((e) => e.kind === 'kill' && e.target === p.name) : undefined;
  return <section className={`rv-card side-${p.side}`}>
    <div className="rv-card-head"><span className={`rv-swatch side-${p.side}`} /><b>{p.name}</b><span className="op">{p.op}</span>
      <button className="icon-btn" onClick={() => viewer.setFollow(null)} aria-label={t('Stop following')} title={t('Stop following (Esc)')}><Icon name="x" size={14} /></button></div>
    <div>{st.dead ? t('Dead') : `${Math.round(st.hp)} / ${st.max} HP${st.downed ? ` · ${t('downed')}` : ''}`}</div>
    {list.length > 0 && <dl>{list.map(([kk, v]) => <Fragment key={kk}><dt>{kk}</dt><dd>{v}</dd></Fragment>)}</dl>}
    {act && <div className="doing">{act[0].toUpperCase() + act.slice(1)}</div>}
    <div className="muted small">{[plural(kills.length, '{n} kill', '{n} kills'), plural(shots, '{n} shot', '{n} shots'), t('{n} damage taken', { n: Math.round(taken) }),
      plural(reloads, '{n} reload', '{n} reloads'), plural(used, '{n} gadget use', '{n} gadget uses')].join(', ')}</div>
    {p.board && <div className="muted small">{t('Round end: {k} K · {d} D · {a} A · {s} score (match totals)', { k: p.board.end.kills, d: p.board.end.deaths, a: p.board.end.assists, s: p.board.end.score })}</div>}
    {kills.map((e, i) => <div key={i} className="small">{fmtT(e.t)} ▸ <Name S={S} n={e.target ?? ''} />{e.weapon ? ` · ${e.weapon}` : ''}{e.headshot ? ' · HS' : ''}</div>)}
    {st.dead && p.death && <div className="small">{t('Killed')}{k && k.actor ? <> {t('by')} <Name S={S} n={k.actor} /></> : null}{k && k.weapon ? ` · ${k.weapon}` : ''}{k?.bled ? ` · ${t('bled out')}` : ''}
      {p.death.hitRegion ? ` · ${p.death.hitRegion}` : ''}{p.death.hitSide ? ` · ${t('hit from the {side}', { side: p.death.hitSide })}` : ''}</div>}
  </section>;
}

// ---------- the round's details ----------

export function RoundInfo({ S }: { S: RoundState }) {
  const r = S.round;
  const teams: Raw[] = r.teams || [];
  const winner = teams.find((x) => x.won);
  const mode = [r.gamemode && r.gamemode.name, r.matchType && r.matchType.name].filter(Boolean).join(' · ');
  const bans: Raw[] = r.bans || [];
  return <div className="rv-roundinfo">
    <div className="ri-head">{r.map ? r.map.name : ''}{r.roundNumber != null ? ` · ${t('Round {n}', { n: r.roundNumber + 1 })}` : ''}</div>
    {mode && <div className="muted">{mode}</div>}
    {r.site && <div><span className="muted">{t('Site')}</span> {cleanName(r.site)}</div>}
    {teams.length === 2 && <div className="ri-score">{teams.map((x, i) => <Fragment key={i}>{i ? ' – ' : ''}<span className={`side-${sideOf(x.role)}`}>{cleanName(x.name)} {x.score}</span></Fragment>)}</div>}
    {winner && <div><b className={`side-${sideOf(winner.role)}`}>{roleName(winner.role) || cleanName(winner.name)}</b> {t('won')}{winner.winCondition ? `: ${WIN_LABELS[winner.winCondition] ? t(WIN_LABELS[winner.winCondition]) : winner.winCondition}` : ''}</div>}
    {bans.length > 0 && <div className="rv-bans"><span className="muted">{t('Bans')}</span> {bans.map((b, i) => <span key={i} className={`rv-ban side-${sideOf(b.role)}`}>{b.operator ? b.operator.name : '?'}</span>)}</div>}
  </div>;
}

// ---------- layers ----------

const LAYER_LABELS: Record<LayerId, string> = {
  trails: 'Trails (5 s)', aim: 'Aim lines', names: 'Names', others: 'Other floors (faded)', killLines: 'Kill lines', shots: 'Shots',
  effects: 'Explosions, breaches and smoke', sounds: 'What the followed player could hear', pings: 'Pings', gadgets: 'Gadgets and drones', outlines: 'Outlines around gadgets (3D)',
  fortify: 'Reinforcements and barricades', bullets: 'Bullet holes', blood: 'Blood', heatmap: 'Heatmap (whole round; followed player)',
};
const FEED_LABELS: Record<FeedKind, string> = { kill: 'Kills', down: 'Downs', revive: 'Revives', defuser: 'Defuser', gadget: 'Gadgets' };

export function LayersMenu({ S, is3d }: { S: RoundState; is3d: boolean }) {
  return <div className="rv-layers">
    <h3>{t('Map')}</h3>
    {LAYER_IDS.map((id) => <label key={id} className="check"><input type="checkbox" checked={viewer.layers[id]} onChange={(e) => viewer.setLayer(id, e.target.checked)} />{t(LAYER_LABELS[id])}</label>)}
    <h3>{t('Feed')}</h3>
    <div className="rv-feed-filter">{FEED_KINDS.map((k) => <label key={k} className="check"><input type="checkbox" checked={viewer.feed[k]} onChange={(e) => viewer.setFeed(k, e.target.checked)} />{t(FEED_LABELS[k])}</label>)}</div>
    {!is3d && <><h3>{t('What the marks mean')}</h3><Legend S={S} /></>}
    <h3>{t('Keys')}</h3>
    <p className="muted small">{t('Space play · ← → 1 s · , . 0.1 s · [ ] round · 1–9 floor · click a player to follow · double-click to fit')}</p>
    {is3d && <p className="muted small">{t('3D: V cameras · F frame the round · W A S D move · Q E or wheel down and up · Shift Ctrl a floor up and down · - = speed · Alt slower · drone camera: C switches, ↑ ↓ drones')}</p>}
  </div>;
}

/** An icon of the 2D map's gadgets, on its badge as the map draws it. */
function GadgetIcon({ name, side }: { name: string; side: string }) {
  const { glyph, look } = iconOf(name), g: { s?: string; f?: string } = GLYPHS[glyph];
  return <svg className={`rv-gicon side-${side} ${look === 'badge' ? (isCommon(name) ? 'common' : 'own') : 'bare'}`} viewBox="-4 -4 32 32" aria-hidden="true">
    {look === 'badge' && <rect x="-3" y="-3" width="30" height="30" rx="6" />}
    {g.s && <path className="s" d={g.s} />}{g.f && <path className="f" d={g.f} />}
  </svg>;
}

function Legend({ S }: { S: RoundState }) {
  // the gadgets of this round, by side, as their icons
  const list = useMemo(() => {
    const seen = new Map<string, { name: string; side: string; n: number }>();
    for (const g of S.gadgets) {
      if (g.fortify || g.drone || g.shield || iconOf(g.type).look === 'drone' || / effect$/u.test(g.type)) continue;
      const side = sideOfName(S, g.owner), k = `${side}|${g.type}`, x = seen.get(k);
      if (x) x.n++; else seen.set(k, { name: g.type, side, n: 1 });
    }
    return [...seen.values()].sort((a, b) => a.side.localeCompare(b.side) || a.name.localeCompare(b.name));
  }, [S]);
  return <>
    <div className="rv-legend">
      <span><i className="lg arrow" />{t('player, pointing where they look')}</span><span><i className="lg ring" />{t('downed')}</span>
      <span><i className="lg drone" />{t('drone')}</span><span><i className="lg pin" />{t('ping')}</span>
      <span><i className="lg steel" />{t('reinforced')}</span><span><i className="lg board" />{t('barricaded')}</span>
      <span><i className="lg kl" />{t('kill')}</span>
      {S.shots.length > 0 && <span><i className="lg shot" />{t('shot')}</span>}{S.effects.length > 0 && <span><i className="lg boom" />{t('explosion')}</span>}
      {S.sounds.length > 0 && <span><i className="lg heard" />{t('heard by the followed player')}</span>}
    </div>
    {list.length > 0 && <><h3>{t('Gadgets in this round')}</h3>
      <div className="rv-gadgets">{list.map((x) => <span key={`${x.side}${x.name}`}><GadgetIcon name={x.name} side={x.side} />{isCommon(x.name) ? t(x.name) : x.name}{x.n > 1 ? <span className="muted"> ×{x.n}</span> : null}</span>)}</div></>}
  </>;
}

// ---------- popovers ----------

/** A button that opens a panel under it; closes on a click elsewhere or Esc. */
export function Pop({ label, title, children, align = 'left' }: { label: ReactNode; title?: string; children: ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  return <div className={`rv-pop ${open ? 'open' : ''}`} ref={ref}>
    <button className="rv-btn" aria-expanded={open} title={title} onClick={() => setOpen(!open)}>{label}<Icon name="down" size={13} /></button>
    {open && <div className={`rv-pop-body ${align}`}>{children}</div>}
  </div>;
}

// ---------- the timeline ----------

/** Who had the numbers over the round, as on the match page: up for the left team, down for the right one. */
function advantage(S: RoundState) {
  const left = hudSides(S)[0][0];
  let l = S.players.filter((p) => p.team === left).length, r = S.players.length - l, from = S.tMin;
  const steps: { from: number; to: number; diff: number }[] = [], gone = new Set<string>();
  for (const e of S.events) {
    if (e.kind !== 'kill' || !e.target || gone.has(e.target)) continue;
    const p = S.byName.get(e.target);
    if (!p) continue;
    gone.add(e.target);
    if (e.t > from) steps.push({ from, to: e.t, diff: l - r });
    from = e.t;
    if (p.team === left) l--; else r--;
  }
  if (S.tMax > from) steps.push({ from, to: S.tMax, diff: l - r });
  return steps;
}

/** Turns the rebuilt sound on and off. */
function ListenButton() {
  const l = useListen();
  return <span className="rv-listen">
    <button className="icon-btn" aria-pressed={l.on} aria-label={t('Listen')} onClick={() => l.set(!l.on)}
      title={`${t('Listen from the followed player’s ears: steps, shots, explosions and breaking barricades, from where the replay has them. The sounds are made by the app, not taken from the game. Walls are not counted. Best with headphones.')}${l.on && viewer.speed > LISTEN_MAX ? ` ${t('Silent above 2× speed')}.` : ''}`}>
      <Icon name={l.on && viewer.speed <= LISTEN_MAX ? 'sound' : 'mute'} size={18} /></button>
    {l.on && <input type="range" min={0} max={1} step={0.05} value={l.volume} aria-label={t('Volume')} title={t('Volume')} onChange={(e) => l.setVolume(Number(e.target.value))} />}
  </span>;
}

export function Timeline({ S }: { S: RoundState }) {
  const at = viewer.t;
  const clock = clockOf(S, at);
  const span = S.tMax - S.tMin || 1;
  const pos = (x: number) => `${Math.max(0, Math.min(100, ((x - S.tMin) / span) * 100))}%`;
  const marks = useMemo(() => {
    const out: { t: number; cls: string; title: string }[] = [];
    if (S.tMin < 0 && S.tMax > 0) out.push({ t: 0, cls: 'start', title: t('Action phase') });
    for (const e of S.events) {
      if (e.kind === 'gadget') continue; // too many for the timeline; they are in the feed
      const cls = e.kind === 'kill' && e.actor ? `kill side-${sideOfName(S, e.actor)}` : e.kind === 'defuser' ? (e.sub ?? '') : e.kind;
      out.push({ t: e.t, cls, title: e.kind === 'kill' ? `${fmtT(e.t)} ${e.actor || '?'} ▸ ${e.target}` : `${fmtT(e.t)} ${e.kind === 'defuser' ? (e.sub === 'plant' ? t('planted') : t('disabled')) : e.kind === 'down' ? t('downed') : t('revived')}` });
    }
    return out;
  }, [S]);
  const steps = useMemo(() => advantage(S), [S]);
  const [l, r] = hudSides(S).map(([role]) => sideOf(role));
  return <footer className="rv-timeline">
    <button className="play" onClick={() => viewer.togglePlay()} title={t('Play / pause (space)')} aria-label={viewer.playing ? t('Pause') : t('Play')}>
      {viewer.playing ? <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" /></svg> : <Icon name="play" size={14} />}
    </button>
    <select className="rv-speed" value={viewer.speed} onChange={(e) => viewer.setSpeed(Number(e.target.value))} title={t('Speed')}>
      {SPEEDS.map((v) => <option key={v} value={v}>{v}×</option>)}
    </select>
    <ListenButton />
    <span className={`rv-clock ${clock.phase}`}>{clock.label}</span>
    <div className={`rv-track up-${l} down-${r}`} title={t('The blocks show which team had more players alive')}>
      <div className="rv-adv"><Advantage steps={steps} span={span} from={S.tMin} /></div>
      <div className="rv-marks">{marks.map((m, i) => <span key={i} className={m.cls} style={{ left: pos(m.t) }} title={m.title} onClick={() => viewer.seek(m.t - 2)} />)}</div>
      <input type="range" min={S.tMin} max={S.tMax} step={0.01} value={at} onChange={(e) => viewer.seek(Number(e.target.value))} aria-label={t('Round time')}
        style={{ ['--p' as string]: pos(at) }} />
    </div>
  </footer>;
}
