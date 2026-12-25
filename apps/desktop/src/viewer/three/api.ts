// What the 3D view (View3D.ts) and the viewer's panels share, without loading three.js.
import type { RoundState } from '../model';
import type { Layers } from '../session';

export const CAMERAS = ['orbit', 'follow', 'eyes', 'drone', 'top'] as const;
export type Camera = typeof CAMERAS[number];
/** How fast the free camera flies (m/s). */
export const FLY_SPEEDS = [1.5, 3, 6, 12, 24, 48];
export type DroneMode = 'over' | 'pov';

/** What the 3D view needs from the viewer session. */
export type Host = {
  /** `shows` counts rounds put on show (each starts following `follow`, else
   * `recorder`, the player who recorded it; through their eyes when `eyes`). */
  state(): { S: RoundState | null; t: number; floor: number; follow: string | null; layers: Layers; rev: number; shows: number; recorder: string | null; eyes: boolean };
  seek(t: number): void;
  setFloor(i: number): void;
  setFollow(name: string | null): void;
  ui(u: Ui3D): void;
  status(msg: string): void;
  /** The level built from the user's game for this map (desktop), or null. */
  level(map: string): Promise<ArrayBuffer | null>;
  /** The game's models of gadgets, built with the levels, or null. */
  gadgets(): Promise<ArrayBuffer | null>;
};
/** The drone camera's panel: which drone, whose, when, and who is in its camera's line of sight. */
export type DroneInfo = {
  index: number; count: number; out: boolean; owner: string; type: string; floor: string;
  when: 'before' | 'after' | 'out'; start: number; end: number; removed: boolean; sees: string[] | null;
};
export type Ui3D = { camera: Camera; droneMode: DroneMode; xray: boolean; planUnder: boolean; hasModel: boolean; flySpeed: number; drone: DroneInfo | null; prep: boolean };
