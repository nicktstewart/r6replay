// The round viewer's session: the rounds that are open (one match or several), the round shown, and playback (time,
// speed, the followed player, the floor, the layers). It lives in this module, outside React, so the Replays screen
// finds the same match, round and moment when the user comes back to it. Components subscribe with useViewer().
// Ported from r6-dissect's viewer/viewer.js (MIT, nicktstewart; see NOTICE.md).
import { useSyncExternalStore } from 'react';
import { t as tr } from '../i18n';
import { Machine } from '../machine';
import { FRAMING, LOAD, PLAY, STAGE, type FramingState, type LoadState, type PlayState, type StageState } from '../states';
import { parseRec } from '../store/parser';
import { mapName } from '../mapNames';
import { WEB } from '../platform';
import { busiestFloor, floorOf, hasPlans, loadFloors, NEXT_PLAN, objectiveFloor, setPlanPick } from './floors';
import { buildRound, cleanName, recorderName, sampleAt, summarize, type RoundState, type Summary } from './model';

/** A round to open: its file name (…-R03.json or .rec) and how to get its export (JSON text). */
export type Source = { name: string; read: () => Promise<string> };
type RoundFile = {
  name: string; number: number | null; prefix: string; label: string; read: () => Promise<string>;
  load: Machine<LoadState>;
};
/** What a round's file says about it, once it was read. */
export const summaryOf = (r: RoundFile): Summary | null => (r.load.state.kind === 'done' ? r.load.state.summary : null);

export const LAYER_IDS = ['trails', 'aim', 'names', 'others', 'killLines', 'shots', 'effects', 'sounds', 'pings', 'gadgets', 'outlines', 'fortify', 'bullets', 'blood', 'heatmap'] as const;
export type LayerId = typeof LAYER_IDS[number];
export type Layers = Record<LayerId, boolean>;
const LAYER_DEFAULTS: Layers = {
  trails: true, aim: true, names: true, others: true, killLines: true, shots: true, effects: true, sounds: true, pings: true,
  gadgets: true, outlines: true, fortify: true, bullets: false, blood: true, heatmap: false,
};
export const FEED_KINDS = ['kill', 'down', 'revive', 'defuser', 'gadget'] as const;
export type FeedKind = typeof FEED_KINDS[number];
const FEED_DEFAULTS: Record<FeedKind, boolean> = { kill: true, down: true, revive: true, defuser: true, gadget: false };
export const SPEEDS = [0.5, 1, 2, 4, 8, 16];

const WALLS_KEY = 'r6replay.viewer.walls2d';
const LAYER_KEY = 'r6replay.viewer.layers', FEED_KEY = 'r6replay.viewer.feed', MODE_KEY = 'r6replay.viewer.mode', SPEED_KEY = 'r6replay.viewer.speed';
function stored<T extends object>(key: string, def: T): T {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    const out = { ...def } as Record<string, unknown>;
    for (const k of Object.keys(def)) if (typeof saved[k] === typeof (def as Record<string, unknown>)[k]) out[k] = saved[k];
    return out as T;
  } catch { return { ...def }; }
}
function keep(key: string, v: unknown) { try { localStorage.setItem(key, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* private mode */ } }

/** How far before a moment the viewer starts, to show what led up to it. */
const LEAD_S = 3;

class Session {
  rounds: RoundFile[] = [];
  current = -1;
  group: string | null = null;
  /** What is on show; the Replays screen keeps its loading cover up while it is `opening`. */
  readonly stage = new Machine<StageState>('viewer', STAGE, { kind: 'empty' });
  /** The round shown, with its floors. */
  get S(): RoundState | null { const s = this.stage.state; return s.kind === 'shown' || s.kind === 'switching' ? s.S : null; }
  t = 0;
  private readonly play = new Machine<PlayState>('playback', PLAY, { kind: 'paused' });
  get playing() { return this.play.state.kind === 'playing'; }
  speed = (() => { try { const v = Number(localStorage.getItem(SPEED_KEY)); return SPEEDS.includes(v) ? v : 4; } catch { return 4; } })();
  follow: string | null = null;
  /** The player the first round of the match being opened should follow, and whether through their eyes. */
  private want: { name: string; eyes: boolean } | null = null;
  /** The round on show starts in the followed player's eyes (3D). */
  eyes = false;
  /** The player whose game recorded the round shown (followed by default in 3D). */
  recorder: string | null = null;
  floor = 0;
  /** Counts rounds put on show: the 3D view starts each one following the recording player. */
  shows = 0;
  /** 2D pan and zoom: image px to CSS px. */
  view = { scale: 1, x: 0, y: 0 };
  readonly framing = new Machine<FramingState>('2D map', FRAMING, { kind: 'fit' });
  /** Fits the floor in the 2D map at its next draw. */
  fit() { this.framing.to({ kind: 'fit' }); }
  status = '';
  layers: Layers = (() => {
    const l = stored(LAYER_KEY, LAYER_DEFAULTS);
    // reinforcements were grey squares, off at first; drawn as walls they are part of the setup, so they come on once
    try { if (!localStorage.getItem(WALLS_KEY)) { localStorage.setItem(WALLS_KEY, '1'); l.fortify = true; keep(LAYER_KEY, l); } } catch { /* private mode */ }
    return l;
  })();
  feed: Record<FeedKind, boolean> = stored(FEED_KEY, FEED_DEFAULTS);
  mode: '2d' | '3d' = (() => { try { return localStorage.getItem(MODE_KEY) === '3d' ? '3d' : '2d'; } catch { return '2d'; } })();
  statsOpen = false;
  /** Counts open() calls: the Replays screen knows whether the rounds on show are still the ones it opened. */
  opens = 0;
  /** Bumped on every change; roundRev only when another round (or its floors) is shown. */
  version = 0;
  roundRev = 0;
  private subs = new Set<() => void>();

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  emit() { this.version++; this.subs.forEach((f) => f()); }

  // ---------- opening rounds ----------

  /** Opens rounds (one match or several): the first one (or `select`, by file name) is shown, the rest are read in
   * the background. `at` (round seconds) moves to 3 s before that moment once the round is shown. */
  open(sources: Source[], opts: { select?: string; at?: number; follow?: string; eyes?: boolean } = {}) {
    const rounds: RoundFile[] = sources
      .filter((f) => /\.(rec|json)$/iu.test(f.name))
      .map((f) => ({ name: f.name, read: f.read, number: roundNumberOf(f.name), prefix: f.name.replace(/-R\d+\.(rec|json)$/iu, ''), label: '', load: new Machine<LoadState>(f.name, LOAD, { kind: 'queued' }) }))
      .sort((a, b) => a.prefix.localeCompare(b.prefix) || (a.number ?? 1e9) - (b.number ?? 1e9) || a.name.localeCompare(b.name));
    if (!rounds.length) {
      this.setStatus(tr('No .rec or .json files there. Open a round replay, several rounds, or a match folder.'));
      return;
    }
    rounds.forEach((r, i) => { r.label = r.number != null ? `R${r.number}` : `#${i + 1}`; });
    this.opens++;
    this.rounds = rounds;
    this.current = -1;
    // the match shown before goes at once, so it is never mistaken for the one opening
    this.pause();
    this.stage.to({ kind: 'opening' });
    this.follow = null;
    this.recorder = null;
    this.want = opts.follow ? { name: opts.follow, eyes: !!opts.eyes } : null;
    this.group = groupKey(this, rounds[0]);
    this.statsOpen = false;
    this.setStatus(rounds.length > 1 ? tr('Reading {n} rounds…', { n: rounds.length }) : tr('Reading {name}…', { name: rounds[0].name }));
    // rounds queue in order, so the first one is ready first; the rest fill the round strip as they finish
    for (const r of rounds) void this.loadRound(r);
    const want = opts.select ? Math.max(0, rounds.findIndex((r) => r.name === opts.select)) : 0;
    void this.selectRound(want).then(() => {
      if (rounds === this.rounds && opts.at !== undefined && Number.isFinite(opts.at) && this.S) this.seek(opts.at - LEAD_S);
    });
  }

  private loadRound(r: RoundFile): Promise<void> {
    const now = r.load.state, rounds = this.rounds;
    if (now.kind === 'reading') return now.job;
    if (now.kind !== 'queued') return Promise.resolve();
    const job = Promise.resolve().then(async () => {
      let next: LoadState;
      try {
        const json = await r.read();
        if (rounds !== this.rounds) return; // another match was opened
        next = { kind: 'done', json, summary: summarize(JSON.parse(json)) };
      } catch (err) {
        console.error(err);
        next = { kind: 'failed', error: (err as Error).message || String(err) };
      }
      if (rounds !== this.rounds) return;
      r.load.to(next);
      this.updateMatchStatus();
      this.emit();
    });
    r.load.to({ kind: 'reading', job });
    return job;
  }

  async selectRound(i: number) {
    const r = this.rounds[i];
    if (!r) return;
    const before = this.rounds.findIndex((x) => x.name === this.S?.name);
    this.current = i;
    this.group = groupKey(this, r);
    this.pause();
    this.stage.to(this.S ? { kind: 'switching', S: this.S } : { kind: 'opening' });
    // later calls (another round, another match) put a state of their own there: this one is then out of date
    const mine = this.stage.state, stale = () => this.stage.state !== mine;
    const failed = (error: string) => {
      this.stage.to(mine.kind === 'switching' ? { kind: 'shown', S: mine.S } : { kind: 'failed' });
      if (mine.kind === 'switching' && before >= 0) this.current = before; // the round that is still on show
      this.setStatus(tr('Could not open {name}: {error}', { name: r.name, error }));
    };
    this.emit();
    if (r.load.state.kind !== 'done') this.setStatus(tr('Reading {name}…', { name: r.name }));
    await this.loadRound(r);
    if (stale()) return;
    const load = r.load.state;
    if (load.kind !== 'done') { failed(load.kind === 'failed' ? load.error : ''); return; }
    try {
      await this.show(JSON.parse(load.json), r.name, stale);
      this.updateMatchStatus();
    } catch (err) {
      console.error(err);
      if (!stale()) failed((err as Error).message || String(err));
    }
  }

  stepRound(d: number) {
    const order = groupRounds(this);
    const k = order.indexOf(this.current);
    if (k >= 0 && order[k + d] !== undefined) void this.selectRound(order[k + d]);
  }

  /** Puts a round on show. Each round starts at the action phase: in 3D following the player who recorded it, in 2D
   * on the objective's floor. */
  private async show(raw: unknown, name: string, stale: () => boolean) {
    const S = buildRound(raw, name);
    const prev = this.S;
    // a map's floor plans are drawn from its 3D level the first time it opens (a few seconds)
    if (!WEB && !hasPlans(S.mapName)) this.setStatus(tr('Drawing the floor plans: the first time this map opens…'));
    await loadFloors(S, prev);
    if (stale()) return;
    const sameMap = !!prev && prev.mapName === S.mapName;
    this.stage.to({ kind: 'shown', S });
    this.t = Math.max(S.tMin, Math.min(0, S.tMax)); // the start of the action phase
    this.recorder = recorderName(S);
    const want = this.want && S.byName.has(this.want.name) ? this.want : null;
    this.want = null;
    this.eyes = !!want?.eyes;
    this.follow = want?.name ?? (this.mode === '3d' ? this.recorder : null);
    const at = this.follow ? sampleAt(S.byName.get(this.follow)!, this.t) : null;
    this.floor = at && !at.dead ? floorOf(S, at.z) : objectiveFloor(S, this.t);
    this.shows++;
    if (!sameMap) this.fit(); // keep the zoom between rounds of one match
    this.roundRev++;
    const round = S.round;
    const tdm = round.matchType && round.matchType.name === 'TeamDeathmatch';
    this.setStatus([
      tr('{map}, round {n}, {players} players', { map: mapName(S.mapName), n: round.roundNumber != null ? round.roundNumber + 1 : '?', players: S.players.length }),
      S.planSource === 'clean' || S.planSource === 'drawn' ? tr('floor plans drawn from your 3D level') : S.planSource === 'grid' ? tr('no floor plan for {map} yet: all floors on a 5 m grid', { map: mapName(S.mapName) }) : '',
      tdm ? tr('Team Deathmatch: {n} lives followed', { n: S.players.reduce((a, p) => a + (p.lives || 0), 0) }) : '',
    ].filter(Boolean).join(' · '));
  }

  /** Shows the round again with the next kind of floor plan (desktop: clean, detailed, published). */
  async cyclePlan() {
    const S = this.S;
    if (!S || S.planSource === 'grid') return;
    setPlanPick(NEXT_PLAN[S.planSource]);
    const S2 = buildRound(S.round, S.name);
    await loadFloors(S2, null);
    const now = this.stage.state;
    if (now.kind !== 'shown' || now.S !== S) return; // another round by now: it gets the new kind when it opens
    this.stage.to({ kind: 'shown', S: S2 });
    if (this.floor >= S2.floors.length) this.floor = busiestFloor(S2, this.t);
    this.fit();
    this.roundRev++;
    this.emit();
  }
  /** Reads the floors again (after the 3D maps were rebuilt). */
  async reloadFloors() {
    const S = this.S;
    if (!S) return;
    S.heat = null;
    await loadFloors(S, null);
    if (this.S !== S) return;
    this.floor = Math.min(this.floor, S.floors.length - 1);
    this.roundRev++;
    this.emit();
  }

  private updateMatchStatus() {
    const S = this.S;
    if (this.rounds.length < 2 || !S) return;
    const done = this.rounds.filter((r) => r.load.state.kind === 'done' || r.load.state.kind === 'failed').length;
    const r = this.rounds[this.current];
    if (!r) return;
    const order = groupRounds(this);
    const base = tr('{round} ({i} of {n}): {map}, {site}', { round: roundLabel(r), i: order.indexOf(this.current) + 1, n: order.length, map: mapName(S.mapName), site: cleanName(S.round.site) });
    const grid = S.floors.length === 1 && S.floors[0].grid ? ` · ${tr('no floor plan yet: all floors on a 5 m grid')}` : '';
    this.status = (done < this.rounds.length ? `${base} · ${tr('read {d}/{n} rounds…', { d: done, n: this.rounds.length })}` : base) + grid;
  }

  setStatus(s: string) { this.status = s; this.emit(); }

  // ---------- playback ----------

  seek(t: number) {
    const S = this.S;
    if (!S) return;
    this.t = Math.max(S.tMin, Math.min(S.tMax, t));
    this.followFloor();
    this.emit();
  }

  /** Another clock to play by: the video beside the map. Gives the round time it is at, 'wait' while it is getting there,
   * or null when it has nothing to show. */
  lead: (() => number | 'wait' | null) | null = null;
  private tick = (now: number) => {
    const p = this.play.state, S = this.S;
    if (p.kind !== 'playing') return;
    if (!S) { this.pause(); return; }
    const dt = p.last === null ? 0 : Math.min(1, (now - p.last) / 1000);
    p.last = now;
    p.raf = requestAnimationFrame(this.tick);
    const lead = this.lead?.() ?? null;
    if (lead === 'wait' && (p.waited += dt) < 2) return;
    if (lead !== 'wait') p.waited = 0;
    // a video's clock can stand still for a frame, never go back
    this.seek(typeof lead === 'number' && Math.abs(lead - this.t) < 1 ? Math.max(this.t, lead) : this.t + dt * this.speed);
    if (this.t >= S.tMax) this.pause();
  };
  togglePlay(on = !this.playing) {
    const S = this.S, p = this.play.state;
    if (!on) {
      if (p.kind === 'playing') { cancelAnimationFrame(p.raf); this.play.to({ kind: 'paused' }); this.emit(); }
      return;
    }
    if (!S || p.kind === 'playing') return;
    if (this.t >= S.tMax) this.t = S.tMin;
    this.play.to({ kind: 'playing', raf: requestAnimationFrame(this.tick), last: null, waited: 0 });
    this.emit();
  }
  setSpeed(v: number, once = false) { this.speed = v; if (!once) keep(SPEED_KEY, String(v)); this.emit(); }
  /** Stops playback when the viewer is not on screen. */
  pause() { this.togglePlay(false); }

  setFloor(i: number) {
    if (!this.S || i < 0 || i >= this.S.floors.length || i === this.floor) return;
    this.floor = i;
    this.emit();
  }
  /** Follows a player (null: nobody), or stops following them when they are already followed. */
  toggleFollow(name: string | null) {
    this.follow = name && this.follow !== name ? name : null;
    this.followFloor();
    this.emit();
  }
  setFollow(name: string | null) { this.follow = name; this.followFloor(); this.emit(); }
  private followFloor() {
    const S = this.S;
    if (!S || !this.follow) return;
    const p = S.byName.get(this.follow);
    const s = p && sampleAt(p, this.t);
    if (s && !s.dead) this.floor = floorOf(S, s.z);
  }

  setLayer(id: LayerId, on: boolean) { this.layers = { ...this.layers, [id]: on }; keep(LAYER_KEY, this.layers); this.emit(); }
  setFeed(k: FeedKind, on: boolean) { this.feed = { ...this.feed, [k]: on }; keep(FEED_KEY, this.feed); this.emit(); }
  setMode(m: '2d' | '3d') { this.mode = m; keep(MODE_KEY, m); this.emit(); }
  setStats(open: boolean) { this.statsOpen = open; this.emit(); }
}

export const viewer = new Session();

/** Re-renders on every change of the viewer (playback included). */
export function useViewer(): number {
  return useSyncExternalStore(viewer.subscribe, () => viewer.version);
}

// ---------- the match: one or more rounds ----------

function roundNumberOf(name: string): number | null {
  const m = /-R(\d+)\.(rec|json)$/iu.exec(name);
  return m ? Number(m[1]) : null;
}

// Rounds group into matches by the header's match ID: a client that reconnects saves the rest of a match in new
// folders, so one match can span several Match-… prefixes (r6-dissect docs/format/header.md).
export function groupKey(s: Session, r: RoundFile): string {
  const own = summaryOf(r)?.matchID;
  if (own) return own;
  const sib = s.rounds.find((o) => o.prefix === r.prefix && summaryOf(o)?.matchID);
  return (sib && summaryOf(sib)?.matchID) || r.prefix;
}

/** The indexes of a match's rounds in round order. */
export function groupRounds(s: Session, key = s.group): number[] {
  const idx = s.rounds.map((_, i) => i).filter((i) => groupKey(s, s.rounds[i]) === key);
  const num = (i: number) => { const r = s.rounds[i]; return summaryOf(r)?.number ?? (r.number ?? 1) - 1; };
  return idx.sort((a, b) => num(a) - num(b) || a - b);
}

export function groupKeys(s: Session): string[] {
  const keys: string[] = [];
  for (const r of s.rounds) { const k = groupKey(s, r); if (!keys.includes(k)) keys.push(k); }
  return keys;
}

export type Result = { team: number; role?: string; inferred?: boolean; how?: string | null; cut?: boolean };
/** A round's winner, inferred from the next round's starting scores when the recording ended before the result. */
export function resultOf(s: Session, i: number, order: number[]): Result | null {
  const sm = summaryOf(s.rounds[i]);
  if (!sm) return null;
  const w = sm.teams.findIndex((t) => t.won);
  if (w >= 0) return { team: w, role: sm.teams[w].role, inferred: sm.inferred, how: sm.how };
  const next = s.rounds[order[order.indexOf(i) + 1]];
  const n = next && summaryOf(next);
  if (n && n.teams.length === 2 && sm.teams.length === 2) {
    for (let k = 0; k < 2; k++) {
      if (n.teams[k].start === sm.teams[k].score + 1 && n.teams[1 - k].start === sm.teams[1 - k].score) return { team: k, role: sm.teams[k].role, inferred: true };
    }
  }
  return { team: -1, cut: sm.mode !== 'TeamDeathmatchMode' };
}

export function roundLabel(r: RoundFile): string {
  const n = summaryOf(r)?.number;
  return n != null ? `R${n + 1}` : r.label;
}

export function matchTitle(s: Session, key: string): string {
  const rs = s.rounds.filter((r) => groupKey(s, r) === key);
  const sums = rs.map(summaryOf).filter((x) => !!x), sm = sums[0];
  const when = (rs[0].prefix.match(/(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})/u) || []).slice(1);
  const order = groupRounds(s, key);
  const last = order.map((i) => summaryOf(s.rounds[i])).filter((x) => !!x).pop();
  const score = last?.teams.length === 2 ? ` ${last.teams[0].score}–${last.teams[1].score}` : '';
  return `${when.length ? `${when[0]} ${when[1]}:${when[2]}` : rs[0].prefix} · ${sm ? `${sm.map} · ${sm.matchType}` : tr('reading…')}${score} · ${tr('{n} rounds', { n: rs.length })}`;
}

export type { RoundFile };

// ---------- files dropped on the viewer ----------

/** Rounds from files: .json exports as they are, .rec replays parsed with r6-dissect's WebAssembly build. */
export function fileSources(files: File[]): Source[] {
  return files.map((f) => ({
    name: f.name,
    read: /\.json$/iu.test(f.name) ? () => f.text() : async () => parseRec(new Uint8Array(await f.arrayBuffer())),
  }));
}

/** The files of a drop, walking into folders. */
export async function droppedFiles(dt: DataTransfer): Promise<File[]> {
  const entries = [...(dt.items || [])].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return [...dt.files];
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      out.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out;
}

