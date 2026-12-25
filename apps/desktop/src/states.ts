// Every state machine of the app: its states, what each one holds, and the moves between them (docs/STATES.md).
// Types and tables only, so scripts/states.test.mjs can check them without the app.
import type { Update } from '@tauri-apps/plugin-updater';
import type { Moves } from './machine';
import type { Index, OpenedRound } from './store/library';
import type { Recording } from './viewer/recording/recording';
import type { RoundState, Summary } from './viewer/model';

// ---------- reading replays (store/watcher.ts, store/library.ts, store/profiles.ts, store/parser.ts) ----------

/** The look through the replay folders. `job` ends when the look does. */
export type ScanState =
  | { kind: 'starting' }
  | { kind: 'scanning'; job: Promise<void> }
  | { kind: 'adding'; job: Promise<void>; done: number; total: number }
  | { kind: 'waiting'; timer: number; error?: string };
export const SCAN: Moves<ScanState> = {
  starting: ['scanning'],
  scanning: ['adding', 'waiting'],
  adding: ['adding', 'waiting'],
  waiting: ['scanning'],
};

/** Whether a match is being played on this computer; `key` once a round of it is in. */
export type PlayedState = { kind: 'none' } | { kind: 'live'; key?: string };
export const PLAYED: Moves<PlayedState> = { none: ['live'], live: ['live', 'none'] };

/** Bringing older rounds up to date between matches. */
export type UpkeepState = { kind: 'idle' } | { kind: 'running'; done: number };
export const UPKEEP: Moves<UpkeepState> = { idle: ['running'], running: ['running', 'idle'] };

/** One pass that adds line of sight to stored rounds; `done` counts the rounds so far. */
export type SightState = { kind: 'idle' } | { kind: 'running'; job: Promise<number>; done: number };
export const SIGHT: Moves<SightState> = { idle: ['running'], running: ['running', 'idle'] };

/** Something read from disk once and then kept: a library index, the people. */
export type StoredState<T> = { kind: 'unread' } | { kind: 'reading'; job: Promise<T> } | { kind: 'ready'; data: T };
export const STORED: Moves<StoredState<unknown>> = { unread: ['reading'], reading: ['ready', 'unread'], ready: [] };
export type IndexState = StoredState<Index>;

/** What parses rounds: r6-dissect's program, or its WebAssembly build for good once the program turns out missing. */
export type EngineState = { kind: 'program' } | { kind: 'wasm' };
export const ENGINE: Moves<EngineState> = { program: ['wasm'], wasm: [] };

/** Who picked the player's focus: nobody yet, the app, or the player. */
export type FocusKind = 'none' | 'auto' | 'chosen';
export const FOCUS: Record<FocusKind, readonly FocusKind[]> = { none: ['auto', 'chosen'], auto: ['auto', 'chosen'], chosen: ['chosen', 'none'] };
/** Matches after which a focus the app picked may move on: once it has improved, or when it has not moved at all. */
export const FOCUS_MIN = 8, FOCUS_MAX = 20;
/** Whether the app picks a focus now. `behind`: any area is clearly behind; `still`: this one is; `other`: another is. */
export function focusMove(kind: FocusKind, x: { matches: number; improved: boolean; behind: boolean; still: boolean; other: boolean }): 'keep' | 'pick' {
  if (kind === 'chosen') return 'keep';
  if (kind === 'none') return x.behind ? 'pick' : 'keep';
  if (!x.other) return 'keep';
  if (!x.matches) return x.still ? 'keep' : 'pick'; // nothing is lost: no match was played with it
  return x.matches >= FOCUS_MAX || (x.improved && x.matches >= FOCUS_MIN) ? 'pick' : 'keep';
}

// ---------- jobs the user starts ----------

/** Building the 3D maps. `joined`: a build this window did not start (it was reloaded since), which it can only ask
 * about, at `timer`. */
export type MapsBuildState =
  | { kind: 'idle' }
  | { kind: 'building'; msg: string; done: number; total: number }
  | { kind: 'joined'; msg: string; done: number; total: number; timer: number }
  | { kind: 'failed'; error: string };
export const MAPS_BUILD: Moves<MapsBuildState> = {
  idle: ['building', 'joined'], building: ['building', 'idle', 'failed'], joined: ['joined', 'idle'], failed: ['building', 'joined'],
};

/** What is known of the 3D maps on disk. */
export type MapsDiskState<S> = { kind: 'reading' } | { kind: 'read'; status: S } | { kind: 'failed'; error: string };
export const MAPS_DISK: Moves<MapsDiskState<unknown>> = { reading: ['read', 'failed'], read: ['read', 'failed'], failed: ['read', 'failed'] };

/** Adding folders of replays to the library. */
export type ImportState = { kind: 'idle' } | { kind: 'adding'; done: number; total: number } | { kind: 'failed'; error: string };
export const IMPORT: Moves<ImportState> = { idle: ['adding', 'failed'], adding: ['adding', 'idle', 'failed'], failed: ['idle', 'adding', 'failed'] };

export type ExportState = { kind: 'ready' } | { kind: 'writing' } | { kind: 'saved'; name: string } | { kind: 'failed'; error: string };
export const EXPORT: Moves<ExportState> = { ready: ['writing'], writing: ['saved', 'failed', 'ready'], saved: ['writing'], failed: ['writing'] };

export type UpdateState =
  | { kind: 'none' }
  | { kind: 'available'; update: Update }
  | { kind: 'installing'; update: Update; got: number; total?: number }
  | { kind: 'failed'; update: Update; error: string };
export const UPDATE: Moves<UpdateState> = {
  none: ['available'], available: ['available', 'installing'], installing: ['installing', 'failed'], failed: ['available', 'installing'],
};

/** A switch whose setting lives in Windows. `changing` shows where it is going until Windows agrees. */
export type SwitchState = { kind: 'reading' } | { kind: 'set'; on: boolean } | { kind: 'changing'; on: boolean };
export const SWITCH: Moves<SwitchState> = { reading: ['set'], set: ['changing'], changing: ['set'] };

/** The web app's replay folder: none chosen yet, read in this visit, or to be handed over again. */
export type WebFolder = 'none' | 'read' | 'again';

// ---------- the round viewer (viewer/, store/viewer.ts) ----------

/** A match on its way from the library to the viewer. */
export type HandoverState =
  | { kind: 'none' }
  | { kind: 'reading'; title: string; done: number; total: number; call: symbol }
  | { kind: 'ready'; title: string; rounds: OpenedRound[]; select?: string; at?: number; follow?: string; eyes?: boolean }
  | { kind: 'failed'; title: string; error: string };
export const HANDOVER: Moves<HandoverState> = {
  none: ['reading'], reading: ['reading', 'ready', 'failed', 'none'], ready: ['none', 'reading'], failed: ['none', 'reading'],
};

/** One round file of the match that is open. */
export type LoadState =
  | { kind: 'queued' }
  | { kind: 'reading'; job: Promise<void> }
  | { kind: 'done'; json: string; summary: Summary }
  | { kind: 'failed'; error: string };
export const LOAD: Moves<LoadState> = { queued: ['reading'], reading: ['done', 'failed'], done: [], failed: [] };

/** The viewer's stage. `opening`: nothing on show yet; `switching`: the round before stays until the next is ready. */
export type StageState =
  | { kind: 'empty' }
  | { kind: 'opening' }
  | { kind: 'shown'; S: RoundState }
  | { kind: 'switching'; S: RoundState }
  | { kind: 'failed' };
export const STAGE: Moves<StageState> = {
  empty: ['opening'],
  opening: ['opening', 'shown', 'failed'],
  shown: ['shown', 'switching', 'opening'],
  switching: ['switching', 'shown', 'opening'],
  failed: ['opening'],
};

/** Playback. `last`: the frame before (null on the first one); `waited`: seconds it has waited for the video. */
export type PlayState = { kind: 'paused' } | { kind: 'playing'; raf: number; last: number | null; waited: number } // (counted on by each frame);
export const PLAY: Moves<PlayState> = { paused: ['playing'], playing: ['paused'] };

/** How the 2D map is framed: to be fitted at its next draw, fitted (again when its box changes size), or moved by hand. */
export type FramingState = { kind: 'fit' } | { kind: 'fitted' } | { kind: 'moved' };
export const FRAMING: Moves<FramingState> = { fit: ['fit', 'fitted', 'moved'], fitted: ['fit', 'fitted', 'moved'], moved: ['moved', 'fit'] };

/** The mouse button on a map: a press that moves over 4 px is a drag, one that does not is a click. */
export type PointerState = { kind: 'up' } | ({ kind: 'pressed' | 'dragging' } & Held);
type Held = { from: { x: number; y: number }; last: { x: number; y: number } };
export const POINTER: Moves<PointerState> = { up: ['pressed'], pressed: ['pressed', 'dragging', 'up'], dragging: ['dragging', 'pressed', 'up'] };
export const press = (x: number, y: number): PointerState => ({ kind: 'pressed', from: { x, y }, last: { x, y } });
/** The state after the pointer moved with the button down. */
export const drag = (p: PointerState & Held, x: number, y: number): PointerState => ({
  kind: p.kind === 'dragging' || Math.hypot(x - p.from.x, y - p.from.y) > 4 ? 'dragging' : 'pressed', from: p.from, last: { x, y },
});

/** The player's own video of the round. While looking, the one of the round before stays on screen. */
export type RecordingState = { kind: 'none'; note: string } | { kind: 'looking'; rec: Recording | null } | { kind: 'ready'; rec: Recording };
export const RECORDING: Moves<RecordingState> = {
  none: ['none', 'looking'], looking: ['looking', 'ready', 'none'], ready: ['ready', 'looking', 'none'],
};

// ---------- the 3D view (viewer/three/) ----------

/** The 3D view: no round yet, a round whose shaders are being made (the picture before stays), one on show, or closed. */
export type SceneState = { kind: 'empty' } | { kind: 'preparing' | 'ready'; S: RoundState; rev: number } | { kind: 'closed' };
export const SCENE: Moves<SceneState> = {
  empty: ['preparing', 'closed'], preparing: ['preparing', 'ready', 'closed'], ready: ['preparing', 'closed'], closed: [],
};

/** The map's 3D level; `level` holds everything read from it. */
export type LevelState<L> = { kind: 'none' } | { kind: 'loading' | 'missing' | 'failed'; map: string } | { kind: 'shown'; map: string; level: L };
export const LEVEL: Moves<LevelState<unknown>> = {
  none: ['loading'], loading: ['loading', 'shown', 'missing', 'failed'], missing: ['loading'], failed: ['loading'], shown: ['loading'],
};

/** Finding how sharp the picture can be: watching the frame times, trying one step less sharp, or done. */
export type PaceState = { kind: 'watching' } | { kind: 'trying'; before: number } | { kind: 'settled' };
export const PACE: Moves<PaceState> = { watching: ['trying'], trying: ['trying', 'watching', 'settled'], settled: [] };

/** What the 3D camera does, from the camera chosen and what the followed player looks through. */
export type Rig =
  | 'free' | 'top'          // the user moves it
  | 'chase' | 'eyes'        // behind the followed player, or in their eyes
  | 'their lens'            // eyes, on a camera or drone: exactly what they see
  | 'their camera'          // follow, on a fixed camera: dragging looks around
  | 'over their drone'      // follow, on a drone
  | 'over drone' | 'drone lens' | 'no drone'; // the drone camera
export function rigOf(camera: 'orbit' | 'follow' | 'eyes' | 'drone' | 'top', mode: 'over' | 'pov', through: 'camera' | 'drone' | null, hasDrone: boolean): Rig {
  switch (camera) {
    case 'orbit': return 'free';
    case 'top': return 'top';
    case 'drone': return !hasDrone ? 'no drone' : mode === 'over' ? 'over drone' : 'drone lens';
    case 'eyes': return through ? 'their lens' : 'eyes';
    case 'follow': return through === 'drone' ? 'over their drone' : through ? 'their camera' : 'chase';
  }
}

/** Every table, with the state it starts in and the ones it may end in. */
export const ALL: Record<string, { first: string; moves: Record<string, readonly string[]>; ends?: string[] }> = {
  scan: { first: 'starting', moves: SCAN }, played: { first: 'none', moves: PLAYED }, upkeep: { first: 'idle', moves: UPKEEP },
  sight: { first: 'idle', moves: SIGHT }, focus: { first: 'none', moves: FOCUS }, stored: { first: 'unread', moves: STORED, ends: ['ready'] }, engine: { first: 'program', moves: ENGINE, ends: ['wasm'] },
  mapsBuild: { first: 'idle', moves: MAPS_BUILD }, mapsDisk: { first: 'reading', moves: MAPS_DISK }, import: { first: 'idle', moves: IMPORT }, export: { first: 'ready', moves: EXPORT },
  update: { first: 'none', moves: UPDATE }, switch: { first: 'reading', moves: SWITCH }, handover: { first: 'none', moves: HANDOVER },
  load: { first: 'queued', moves: LOAD, ends: ['done', 'failed'] }, stage: { first: 'empty', moves: STAGE }, play: { first: 'paused', moves: PLAY },
  framing: { first: 'fit', moves: FRAMING }, pointer: { first: 'up', moves: POINTER }, recording: { first: 'none', moves: RECORDING },
  scene: { first: 'empty', moves: SCENE, ends: ['closed'] }, level: { first: 'none', moves: LEVEL }, pace: { first: 'watching', moves: PACE, ends: ['settled'] },
};
