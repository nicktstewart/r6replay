// The round viewer's 3D view (desktop app only): the round's players, shots, explosions, drones, reinforcements and
// barricades in 3D, on the floor plans laid flat at each floor's height, or in the level the user built from their
// own game install (r6-maps; it never leaves the computer), with the round's holes and blasts cut into its walls.
// Cameras: free (as the game's replay camera), follow, eyes, drone (over the drone or through its camera) and top.
// Ported from r6-dissect's viewer/viewer3d.js (MIT, nicktstewart; see NOTICE.md). three.js is MIT.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { floorOf, floorSize } from '../floors';
import { iconOf } from '../gadgets';
import {
  colorOf, EFFECT_SECONDS, eyeOf, firstAfter, gadgetPos, isCarried, sampleAt, shieldAt, SHOT_SECONDS, statusAt, viewAt, viewPose,
  type At, type Floor, type Gadget, type Player, type RoundState, type View,
} from '../model';
import type { Layers } from '../session';
import { Machine } from '../../machine';
import { drag, LEVEL, POINTER, press, rigOf, SCENE, type LevelState, type PointerState, type Rig, type SceneState } from '../../states';

import { CAMERAS, FLY_SPEEDS, type Camera, type DroneInfo, type DroneMode, type Host, type Ui3D } from './api';
import { boardHit, buildCuts, cutMaterial, makeCutUniforms, type CutUniforms, type Input } from './cuts';
import {
  BREAKS, buildGrid, flatsOf, half, isHatch, isSlab, levelFloors, levelMaterial, levelParts, liftColors, markRaised, panelSurfaces, partOf, pieces, PLATE_LIFT, playerFloorZ, walkGrid,
  plastered, type Block, type Flats, type Grid, type Panel, type Part,
} from './level';
import { BOMB, GadgetModels, gadgetObject, withoutPanes, type Model } from './models';
import { canisterModel, padModel, padRoom, padSize } from './trax';
import { isCanister, isPad } from '../trax';
import { blackMirror, type BoardHit, boardsGeometry, boardsMaterial, deployableShield, KIBA_RADIUS, kibaBarrier, mirrorGlass, REAL_MIRROR, rim, setBreaks, steelTexture, talonShield } from './props';
import { BACKDROP, LookPass } from './looks';
import { flatten, picturesOf, type Pictures } from './skins';
import { atOnce, spread, type Steps } from './slices';
import { PlayerBody } from './figure';
import { Smoke } from './smoke';
import { SoundRings } from './soundRings';


const DRONE_EYE = 0.12; // the drone camera over the drone's recorded position, metres
const LENS = 0.2, STUCK = 0.08; // a camera looks from in front of its own model, or of what it is stuck to, metres
const DRONE_FOV = 78, VIEW_FOV = 55, OVER_FOV = 65;
const FORTIFY_SIZE: Record<string, [number, number, number]> = {
  reinforcement: [1.15, 2.5, 0.4], // thicker than the panel so it shows on both faces of the wall
  'hatch reinforcement': [2.2, 2.2, 0.3],
  barricade: [1.2, 2.2, 0.04],
  'hatch cover': [2.2, 2.2, 0.04],
};
const COLORS = { hole: 0x111111, floorHole: 0x000000, shield: 0x3b4656 };
/** Cover players fight from, in metres (width, height): the shield's own axes are x across, y the way it faces (its
 * owner's view when set down), z up, from its anchor on the floor. */
const COVER_SIZE = { deployable: [1.05, 0.95], talon: [1.0, 1.3] } as const;
/** Carried shields (width, height) in front of the player, and Le Roc extended. */
const CARRIED = { up: [0.62, 1.0], extended: [0.8, 1.85] } as const;
const DEFUSER = 0xffc83d; // the defuser's outline
const Z = new THREE.Vector3(0, 0, 1);
const DRONE_MODE_KEY = 'r6replay.viewer.droneMode', XRAY_KEY = 'r6replay.viewer.xray', PLAN_UNDER_KEY = 'r6replay.viewer.planUnder', FLY_KEY = 'r6replay.viewer.flySpeed';
const HEAD = 1.6;
const FLY_SLOW = 1 / 4; // with Alt held
const FASTER: Record<string, number> = { Minus: -1, NumpadSubtract: -1, Equal: 1, NumpadAdd: 1 };
const FLY = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);
const WALL_CELL = 0.12; // metres


/** `bursts`: the id of the gas pipe or fire extinguisher it is. */
type LevelMesh = { m: THREE.Mesh; part: string; bursts: string };
type Figure = {
  group: THREE.Group; body: PlayerBody; dead: boolean; aim: THREE.Line; ring: THREE.Mesh;
  mark: THREE.Mesh; label: HTMLDivElement; p: Player; away?: boolean;
  shield: THREE.Group | null;
};
type FloorMesh = THREE.Object3D & { material: { opacity: number }; walls?: THREE.InstancedMesh | null };
type Info = { s: At; dead: boolean; eye: THREE.Vector3; roll: number; followed: boolean };

const stored = (key: string, def: string) => { try { return localStorage.getItem(key) ?? def; } catch { return def; } };
const keep = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* private mode */ } };

export class View3D {
  private renderer: THREE.WebGLRenderer;
  private lookPass = new LookPass();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.05, 2000);
  private controls: OrbitControls;
  private clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6); // cuts everything above the shown floor
  private clipPlanes = [this.clip];
  private roundGroup = new THREE.Group(); // floors, holes, fortifications: rebuilt per round
  private dynGroup = new THREE.Group(); // players, shots, effects: updated per frame
  private mapGroup = new THREE.Group(); // the level
  private U: CutUniforms = makeCutUniforms();
  private dirty = true;
  private raf = 0;
  private lastTick = performance.now();
  private readonly show = new Machine<SceneState>('3D view', SCENE, { kind: 'empty' });
  private get closed() { return this.show.state.kind === 'closed'; }
  /** The round the scene was made for. */
  private get round(): RoundState | null { const s = this.show.state; return s.kind === 'preparing' || s.kind === 'ready' ? s.S : null; }

  camKind: Camera = 'orbit';
  droneMode: DroneMode = stored(DRONE_MODE_KEY, 'over') === 'pov' ? 'pov' : 'over';
  xray = stored(XRAY_KEY, '1') !== '0';
  planUnder = stored(PLAN_UNDER_KEY, '0') === '1';
  private floorZ: number[] = []; // floor surface height per floor
  private levelFloorZ: number[] | null = null;
  private floorMeshes: FloorMesh[] = [];
  private holes: { mesh: THREE.Mesh; t: number }[] = [];
  private fortify: { mesh: THREE.Object3D; g: Gadget }[] = [];
  private covers: { obj: THREE.Object3D; g: Gadget }[] = [];
  private players = new Map<string, Figure>();
  private shots: THREE.LineSegments | null = null;
  private shotMax = 512;
  private effects: { mesh: THREE.Mesh; e: RoundState['effects'][number] }[] = [];
  private readonly level = new Machine<LevelState<Level>>('3D level', LEVEL, { kind: 'none' });
  /** The level on show, with everything read from its file. */
  private get model(): Level | null { return this.level.state.kind === 'shown' ? this.level.state.level : null; }
  private get grid() { return this.model?.grid ?? null; } // for rays against the level
  private get panels() { return this.model?.panels ?? NO_PANELS; }
  private framedMap = ''; // the map the free camera was last put over
  private followInfo: Info | null = null;
  /** The camera or drone the followed player looks through, in the follow and eyes cameras: they go there. */
  private through: View | null = null;
  private mount = new THREE.Vector3(); // from a stuck camera's recorded place to where it looks from
  private chaseO = { yaw: 0, pitch: 0, dist: 4.5 }; // follow camera: the user's swing around the aim, and distance
  private camPos = new THREE.Vector3(); // follow, eyes and drone cameras, eased
  private camTarget = new THREE.Vector3();
  private camCut = true; // the next frame jumps to its place instead of easing there
  private aimHit: { dist: number; point: THREE.Vector3 } | null = null; // where the followed player's aim meets the level
  private aimedAlong: number | null = null;
  private focus: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null; // double-click: the free camera glides there
  private clipZ = 1e6;
  /** What players set down that is not cover, and the defuser once planted. */
  private placed: { obj: THREE.Object3D; g: Gadget; full?: number; up?: number; open?: { t0: number; t1: number; yaw: number }[] }[] = []; // up: metres above its position; open: not drawn then; full: how far one of Gridlock's pads opens
  private bursts: { obj: THREE.Object3D; id: string }[] = []; // the level's gas pipes and fire extinguishers
  private trax: { pad: Model; canister: Model } | null = null;
  /** The game's own models of gadgets (Gadgets.glb); null until loaded, or when there are none. */
  private models: GadgetModels | null = null;
  private bombObjects: THREE.Object3D[] = [];
  private uPixel = { value: new THREE.Vector2(0.001, 0.001) };
  private drones: { g: Gadget; group: THREE.Group }[] = [];
  private drone: Gadget | null = null; // the drone the drone camera looks through
  private droneLook = { yaw: 0, pitch: 0 }; // "pov": the user's look around from the drone's facing, radians
  // "over" sits just behind and above the drone and swings around it (as Follow does for a player)
  private droneOrbit = { yaw: 0, pitch: 0.5, dist: 1.6 };
  private droneSight: { pos: THREE.Vector3; dir: THREE.Vector3 } | null = null;
  private followName: string | null = null;
  private lastFloor = -1;
  private rayCache = new Map<string, { at: number; o: THREE.Vector3; d: THREE.Vector3; dist: number | null }>();
  private look = { yaw: 0, pitch: -0.3 }; // the free camera's heading and pitch (radians)
  private held = new Set<string>();
  private flySpeed = (() => { const v = Number(stored(FLY_KEY, '6')); return FLY_SPEEDS.includes(v) ? v : 6; })();
  private readonly pointer = new Machine<PointerState>('3D pointer', POINTER, { kind: 'up' });
  private ray = new THREE.Raycaster();
  private droneRing: THREE.Mesh;
  private hitMarker: THREE.Mesh;
  private soundRings = new SoundRings();
  private smoke = new Smoke();
  private lastSeen: string[] | null = null;
  private lastUi = '';
  private resizeObs: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, private labels: HTMLDivElement, private host: Host) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, // (LookPass smooths the edges)
      powerPreference: 'high-performance' });
    this.renderer.localClippingEnabled = true;
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV; // (asking waits for the compiler)
    this.renderer.setClearColor(BACKDROP);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d949c, 2.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(0.4, -0.6, 1);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.55); // from the other side, so walls facing away still read
    fill.position.set(-0.6, 0.8, 0.35);
    this.scene.add(fill);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; // glides to a stop
    this.controls.dampingFactor = 0.15;
    this.controls.screenSpacePanning = false; // right-drag pans along the ground
    this.controls.zoomToCursor = true; // the wheel zooms towards what is under the pointer
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 900;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.scene.add(this.roundGroup, this.dynGroup, this.mapGroup, this.soundRings.group, this.smoke.mesh);

    this.droneRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.85 }));
    this.droneRing.renderOrder = 21;
    this.droneRing.visible = false;
    this.scene.add(this.droneRing);
    this.hitMarker = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 }));
    this.hitMarker.renderOrder = 22;
    this.hitMarker.visible = false;
    this.scene.add(this.hitMarker);

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('dblclick', this.onDbl);
    addEventListener('keydown', this.onKey);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', this.onBlur);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.setCamera('orbit');
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
    void this.loadGadgets();
  }

  private async loadGadgets() {
    const buf = await this.host.gadgets().catch(() => null);
    const models = buf ? await GadgetModels.load(buf).catch(() => null) : null;
    const S = this.host.state().S;
    if (!models || !(await spread((function* () { for (const g of S?.gadgets ?? []) { models.of(g.asset); yield; } return true; })(), () => this.closed)) || this.closed) return;
    this.models = models;
    const H = this.host.state();
    if (H.S && this.round) this.buildRound(H.S, H.rev); // the round again, with them
    this.frame();
  }

  dispose() {
    this.show.to({ kind: 'closed' });
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('dblclick', this.onDbl);
    removeEventListener('keydown', this.onKey);
    removeEventListener('keyup', this.onKeyUp);
    removeEventListener('blur', this.onBlur);
    this.controls.dispose();
    clear(this.roundGroup); clear(this.dynGroup); clear(this.mapGroup);
    this.U.uCuts.value.dispose();
    this.lookPass.dispose();
    this.soundRings.dispose();
    this.smoke.dispose();
    this.renderer.dispose();
    this.labels.innerHTML = '';
  }

  // ---------- the toolbar's state ----------

  private emitUi(drone: DroneInfo | null) {
    const S = this.host.state().S;
    const u: Ui3D = { camera: this.camKind, droneMode: this.droneMode, xray: this.xray, planUnder: this.planUnder, hasModel: !!this.model, flySpeed: this.flySpeed, drone, prep: !!S && S.tMin < 0 };
    const key = JSON.stringify(u);
    if (key !== this.lastUi) { this.lastUi = key; this.host.ui(u); }
  }

  setFlySpeed(v: number) { this.flySpeed = v; keep(FLY_KEY, String(v)); this.dirty = true; }
  /** The free camera where a picture was taken (picture().place). */
  goTo(eye: [number, number, number], yaw: number, pitch: number) {
    this.setCamera('orbit');
    this.camera.position.set(...eye);
    this.look = { yaw: THREE.MathUtils.degToRad(yaw), pitch: THREE.MathUtils.degToRad(pitch) };
    this.aimFree();
  }
  /** What is on show now, and where it is seen from (metres, degrees); `at`: the level in the middle of the picture. */
  picture() {
    this.lookPass.render(this.renderer, this.scene, this.camera, performance.now()); // the canvas holds a picture only until the browser has shown it
    const image = createImageBitmap(this.canvas);
    this.dirty = true;
    const d = this.camera.getWorldDirection(new THREE.Vector3()), o = this.camera.position, far = this.rayLevel(o, d, 120, null);
    const r = (v: THREE.Vector3) => v.toArray().map((x) => Math.round(x * 100) / 100), deg = (x: number) => Math.round(THREE.MathUtils.radToDeg(x) * 10) / 10;
    return { image, place: { camera: this.camKind, eye: r(o), yaw: deg(Math.atan2(d.y, d.x)), pitch: deg(Math.asin(d.z)), fov: Math.round(this.camera.fov), at: far === null ? null : r(o.clone().addScaledVector(d, far)) } };
  }

  setXray(on: boolean) { this.xray = on; keep(XRAY_KEY, on ? '1' : '0'); this.frame(); }
  setPlanUnder(on: boolean) { this.planUnder = on; keep(PLAN_UNDER_KEY, on ? '1' : '0'); this.applyFloors(); this.dirty = true; this.frame(); }

  private lastShows = -1;
  private outlined: boolean | null = null;

  setCamera(c: Camera) {
    const H = this.host.state();
    const S = H.S;
    if ((c === 'follow' || c === 'eyes') && !H.follow && S) {
      const first = S.players.find((p) => sampleAt(p, H.t));
      if (first) this.host.setFollow(first.name);
    }
    if (c === 'drone' && !this.drone) this.drone = this.firstDrone();
    const was = this.camKind;
    this.camKind = c;
    this.fitFov();
    const controls = this.controls;
    controls.enabled = c === 'top'; // the free camera flies on its own (look, fly)
    controls.enableRotate = c !== 'top';
    controls.mouseButtons.LEFT = c === 'top' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    this.focus = null;
    if ((was === 'follow' || was === 'eyes') && controls.enabled) {
      // carry on from where the follow camera was looking
      controls.target.copy(this.camTarget);
      if (controls.target.distanceTo(this.camera.position) < 2) controls.target.copy(this.camera.position).add(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(4));
    }
    if (c === 'orbit') this.lookAlong(controls.target.clone().sub(this.camera.position));
    if (c === 'top') {
      const t = controls.target;
      this.camera.position.set(t.x, t.y - 0.01, t.z + Math.max(25, this.camera.position.distanceTo(t)));
    }
    if (c === 'follow' || c === 'eyes' || c === 'drone') {
      this.chaseO.yaw = 0; this.chaseO.pitch = 0;
      this.droneLook.yaw = 0; this.droneLook.pitch = 0;
      Object.assign(this.droneOrbit, { yaw: 0, pitch: 0.5 });
      this.camCut = true;
    }
    this.frame();
  }

  /** What the camera does now: every rule about cameras asks this (states.ts). */
  private get rig(): Rig { return rigOf(this.camKind, this.droneMode, !this.through ? null : this.through.gadget?.drone ? 'drone' : 'camera', !!this.drone); }
  /** The camera sits just over a drone, or in it. */
  private overDrone() { const r = this.rig; return r === 'over drone' || r === 'over their drone'; }
  /** Looking out of the followed player's own eyes (not through a camera they are on). */
  private inEyes() { return this.rig === 'eyes'; }
  private fitFov() {
    const fov = this.inEyes() ? VIEW_FOV * (this.players.get(this.host.state().follow ?? '')?.body.lens ?? 1)
      : this.camKind !== 'drone' && !this.through ? VIEW_FOV : this.overDrone() ? OVER_FOV : DRONE_FOV;
    if (this.camera.fov === fov) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Moves the follow and eyes cameras to the camera or drone the followed player opens, and back when they leave it. */
  private findThrough(S: RoundState, t: number, follow: string | null) {
    const p = follow && (this.camKind === 'follow' || this.camKind === 'eyes') ? S.byName.get(follow) : null;
    const v = p ? viewAt(p, t) : null;
    if (v?.tool !== this.through?.tool || !v !== !this.through) { // a cut, as in the game
      this.camCut = true;
      this.droneLook.yaw = 0; this.droneLook.pitch = 0;
    }
    if (v !== this.through && v) this.mount = this.outOfWall(v);
    this.through = v;
    this.fitFov();
  }

  setDroneMode(m: DroneMode) {
    this.droneMode = m;
    keep(DRONE_MODE_KEY, m);
    this.droneLook.yaw = 0; this.droneLook.pitch = 0;
    if (this.camKind === 'drone') this.setCamera('drone'); // the field of view, and a fresh start
    else this.frame();
  }

  /** Frames the whole round from above (the free camera). */
  frameAll() { if (this.camKind !== 'orbit') this.setCamera('orbit'); this.frameRound(); }

  // ---------- keys ----------

  // V cycles cameras, F frames the round. The free camera moves as the game's replay camera does: W A S D across the
  // ground where it faces, Q and E (or the wheel) down and up, - and = change the speed, Alt slower, Shift and Ctrl a floor up and down.
  private onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (el?.closest?.('input, select, textarea') || e.metaKey) return;
    if (e.key === 'Alt') { this.held.add('Alt'); e.preventDefault(); return; }
    if ((e.key === 'Shift' || e.key === 'Control') && !e.repeat && this.camKind === 'orbit') { this.floorStep(e.key === 'Shift' ? 1 : -1); e.preventDefault(); return; }
    if (e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyV') this.setCamera(CAMERAS[(CAMERAS.indexOf(this.camKind) + 1) % CAMERAS.length]);
    if (e.code === 'KeyF') this.frameAll();
    if (this.camKind === 'orbit' && FASTER[e.code]) this.setFlySpeed(FLY_SPEEDS[THREE.MathUtils.clamp(FLY_SPEEDS.indexOf(this.flySpeed) + FASTER[e.code], 0, FLY_SPEEDS.length - 1)]);
    if (this.camKind === 'drone' && e.code === 'KeyC') this.setDroneMode(this.droneMode === 'pov' ? 'over' : 'pov');
    if (this.camKind === 'drone' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) { this.stepDrone(e.code === 'ArrowDown' ? 1 : -1); e.preventDefault(); }
    if (FLY.has(e.code)) {
      if (this.camKind !== 'orbit') this.setCamera('orbit');
      this.held.add(e.code);
      e.preventDefault();
    }
  };
  private onKeyUp = (e: KeyboardEvent) => { this.held.delete(e.code); if (e.key === 'Alt') this.held.delete('Alt'); };
  private onBlur = () => this.held.clear();

  private lookAlong(d: THREE.Vector3) {
    if (d.lengthSq() < 1e-8) return;
    this.look.yaw = Math.atan2(d.y, d.x);
    this.look.pitch = THREE.MathUtils.clamp(Math.atan2(d.z, Math.hypot(d.x, d.y)), -1.55, 1.55);
    this.aimFree();
  }
  private aimFree() {
    const { yaw, pitch } = this.look;
    const d = new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch));
    this.camera.up.set(0, 0, 1);
    this.controls.target.copy(this.camera.position).addScaledVector(d, 4); // others read where the camera looks from the target
    this.camera.lookAt(this.controls.target);
    this.dirty = true;
  }

  /** Shift and Ctrl: the floor above or below, with the camera at a player's head height on it (as in the game). */
  private floorStep(dir: number) {
    const H = this.host.state();
    const i = H.floor + dir;
    if (!H.S || i < 0 || i >= H.S.floors.length) return;
    this.camera.position.z = this.standZ(i) + HEAD;
    this.aimFree();
    this.host.setFollow(null);
    this.host.setFloor(i);
  }
  /** The height players stand at on a floor, checked against the level when there is one. */
  private standZ(i: number) { return this.levelFloorZ?.[i] ?? this.floorZ[i] ?? 0; }

  private fly(dt: number) {
    const held = this.held;
    if (this.camKind !== 'orbit' || ![...held].some((k) => FLY.has(k))) return false;
    const fwd = new THREE.Vector3(Math.cos(this.look.yaw), Math.sin(this.look.yaw), 0);
    const right = new THREE.Vector3(fwd.y, -fwd.x, 0);
    const m = new THREE.Vector3();
    if (held.has('KeyW')) m.add(fwd);
    if (held.has('KeyS')) m.sub(fwd);
    if (held.has('KeyD')) m.add(right);
    if (held.has('KeyA')) m.sub(right);
    if (held.has('KeyE')) m.z += 1;
    if (held.has('KeyQ')) m.z -= 1;
    if (!m.lengthSq()) return false;
    m.normalize().multiplyScalar(this.flySpeed * (held.has('Alt') ? FLY_SLOW : 1) * dt);
    this.camera.position.add(m);
    this.aimFree();
    this.focus = null;
    return true;
  }

  resize() {
    const r = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1)); // sharper costs a lot of fill on big screens
    this.renderer.setSize(r.width, r.height, false);
    this.uPixel.value.set(2 / r.width, 2 / r.height);
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    this.camera.aspect = r.width / Math.max(1, r.height);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  // ---------- a round ----------

  private buildRound(S: RoundState, rev: number) {
    this.show.to({ kind: 'preparing', S, rev });
    const mine = this.show.state;
    clear(this.roundGroup);
    clear(this.dynGroup);
    this.labels.innerHTML = '';
    this.players.clear();
    this.holes = [];
    this.fortify = [];
    this.covers = [];
    this.effects = [];
    this.smoke.reset();
    this.drones = [];
    this.placed = [];
    this.lastFloor = -1;
    this.outlined = null;
    if (this.drone && !S.gadgets.includes(this.drone)) this.drone = null; // another round
    const r = S.round;
    const clippingPlanes = this.clipPlanes;

    this.floorZ = playerFloorZ(S);

    // floor plans as flat layers
    this.floorMeshes = S.floors.map((f, i) => this.floorMesh(f, i));

    // holes the replay's hits opened (docs/format/destruction.md): a dark panel on the wall, from when it opened
    const holeGeo = new THREE.PlaneGeometry(1, 1);
    for (const hl of r.holes || []) {
      if (!hl.origin || !hl.u || !hl.v || !hl.opened) continue;
      const floorish = hl.surface === 'floor' || hl.surface === 'ceiling';
      const mat = new THREE.MeshBasicMaterial({ color: floorish ? COLORS.floorHole : COLORS.hole, side: THREE.DoubleSide, transparent: true, opacity: 0.5, clippingPlanes, polygonOffset: true, polygonOffsetFactor: -2 });
      const mesh = new THREE.Mesh(holeGeo, mat);
      const u = new THREE.Vector3(hl.u.x, hl.u.y, hl.u.z).multiplyScalar(Math.max(0.12, hl.width || 0.3));
      const v = new THREE.Vector3(hl.v.x, hl.v.y, hl.v.z).multiplyScalar(Math.max(0.12, hl.height || 0.3));
      const n = new THREE.Vector3(hl.normal.x, hl.normal.y, hl.normal.z);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeBasis(u, v, n).setPosition(hl.origin.x, hl.origin.y, hl.origin.z);
      mesh.visible = false;
      this.roundGroup.add(mesh);
      this.holes.push({ mesh, t: hl.opened.time });
    }

    for (const g of S.gadgets) {
      if (!g.drone) continue;
      const group = this.droneObject(S, g);
      group.visible = false;
      this.roundGroup.add(group);
      this.drones.push({ g, group });
    }

    for (const g of S.gadgets) if (g.shield) this.addCover(S, g); else if (!g.drone && !g.fortify) this.addPlaced(S, g);

    // reinforcements and barricades: oriented panels (anchors measured on Y11S4 exports: reinforcements at the
    // floor, barricades at the top of the opening; the object's own axes are Y up)
    for (const g of S.gadgets) {
      if (!g.fortify) continue;
      const size = FORTIFY_SIZE[g.type];
      if (!size || (!g.rotation && !/hatch/u.test(g.type))) continue; // (hatch covers come without a rotation: they lie flat)
      const q = g.rotation ? new THREE.Quaternion(g.rotation[0], g.rotation[1], g.rotation[2], g.rotation[3]) : new THREE.Quaternion();
      if (g.type === 'barricade') {
        const fz = this.floorZ[floorOf(S, g.pos.z - 1.2)] ?? g.pos.z - 2.2;
        const above = g.pos.z - fz;
        // until the level says how tall the opening is (fitBarricades); windows' widths are 1.41 and 2.6 m
        this.addBoards(g, q, g.width ?? size[0], g.width === 1.412 || above > 2.6 ? 1.45 : Math.max(1, Math.min(2.5, above)));
      } else if (g.type === 'hatch cover') this.addBoards(g, new THREE.Quaternion(), size[0], size[1]);
      else this.addSteel(g, q, size);
    }

    this.bombObjects = [];
    this.placeBombs();
    this.fitGates();
    this.fitPads();

    // players
    for (const p of S.players) {
      const fig = this.makeFigure(S, p);
      this.dynGroup.add(fig.group);
      this.players.set(p.name, fig);
    }

    // shots: one buffer of line segments, filled per frame
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(this.shotMax * 6), 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.shotMax * 6), 3));
    sg.setDrawRange(0, 0);
    this.shots = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ depthWrite: false, vertexColors: true, transparent: true, opacity: 0.9 }));
    this.shots.frustumCulled = false;
    this.dynGroup.add(this.shots);

    // explosions and breaches
    const fx = new THREE.SphereGeometry(1, 16, 12);
    for (const e of S.effects) {
      const mesh = new THREE.Mesh(fx, new THREE.MeshBasicMaterial({ color: e.kind === 'breach' ? 0xffd166 : 0xff6b3d, transparent: true, opacity: 0.5, depthWrite: false }));
      mesh.position.set(e.pos.x, e.pos.y, e.pos.z);
      mesh.visible = false;
      this.dynGroup.add(mesh);
      this.effects.push({ mesh, e });
    }

    // a new map: frame it and load its level
    const lv = this.level.state;
    if (lv.kind === 'none' || lv.map !== S.mapName) void this.loadLevel(S.mapName);
    else if (lv.kind === 'shown') this.levelFloorZ = levelFloors(S, lv.level.flats, this.floorZ);
    if (this.framedMap !== S.mapName) this.frameRound();
    this.applyFloors();
    this.fitFortify();
    if (this.grid) this.fitBarricades(); // (else once the level's rays are ready)
    this.rebuildCuts();
    // its shaders get ready while the screen goes on; the picture before stays up until then
    void Promise.all([this.roundGroup, this.dynGroup].map((g) => this.lookPass.compile(this.renderer, g, this.camera, this.scene))).catch(() => {})
      .then(() => { if (this.show.state === mine) this.show.to({ kind: 'ready', S, rev }); this.dirty = true; });
  }

  private floorMesh(f: Floor, i: number): FloorMesh {
    const m = f.matrix, o = f.offset;
    const det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
    const [w, h] = floorSize(f);
    const toWorld = (u: number, v: number): [number, number] => {
      const a = u - o[0], b = v - o[1];
      return [(m[1][1] * a - m[0][1] * b) / det, (-m[1][0] * a + m[0][0] * b) / det];
    };
    const z = this.floorZ[i] - 0.03;
    const corners = [toWorld(0, h), toWorld(w, h), toWorld(w, 0), toWorld(0, 0)];
    if (!w || !h || !corners.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) { // the floor plan did not load
      const empty = new THREE.Group() as unknown as FloorMesh; empty.material = { opacity: 1 }; this.roundGroup.add(empty); return empty;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => [x, y, z]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    let mat: THREE.MeshBasicMaterial;
    if (f.img) {
      const tex = new THREE.Texture(f.img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    } else {
      mat = new THREE.MeshBasicMaterial({ color: 0x1b2420, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    }
    const mesh = new THREE.Mesh(g, mat) as unknown as FloorMesh & THREE.Mesh;
    mesh.renderOrder = -1;
    this.roundGroup.add(mesh);
    if (f.img) {
      const next = this.floorZ[i + 1];
      const height = Math.max(2.4, Math.min(3.2, next !== undefined ? next - this.floorZ[i] - 0.1 : 3));
      mesh.walls = buildWalls(f, f.img, toWorld, this.floorZ[i], height, this.clipPlanes);
      if (mesh.walls) this.roundGroup.add(mesh.walls);
    }
    if (f.grid) {
      const grid = new THREE.GridHelper(400, 80, 0x3a414b, 0x2a3038);
      grid.rotation.x = Math.PI / 2;
      grid.position.set(...toWorld(w / 2, h / 2), z + 0.01);
      this.roundGroup.add(grid);
    }
    return mesh;
  }

  /** A gadget as the game models it, where and how it was set down. Clouds, fires and the like have a shape only for the
   * game's own sums: not drawn. */
  private addPlaced(S: RoundState, g: Gadget) {
    const model = iconOf(g.type).look === 'area' || / effect$|pipe$/u.test(g.type) ? null : isPad(g) ? this.traxModels().pad : isCanister(g) ? this.traxModels().canister : this.models?.of(g.asset);
    if (!model) return;
    const obj = gadgetObject(model, new THREE.Color(colorOf(S, g.owner) || '#ffffff'), this.clipPlanes, this.uPixel);
    if (g.type === 'defuser') (obj.children[obj.children.length - 1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.set(DEFUSER);
    if (g.rotation) obj.quaternion.set(g.rotation[0], g.rotation[1], g.rotation[2], g.rotation[3]);
    else obj.rotation.z = (g.pos.yaw * Math.PI) / 180;
    obj.position.set(g.pos.x, g.pos.y, g.pos.z);
    let up = 0, open: { t0: number; t1: number; yaw: number }[] | undefined;
    if (g.type === 'defuser' && (!g.rotation || Math.abs(g.rotation[0]) + Math.abs(g.rotation[1]) < 0.01)) { // its origin is in its middle
      obj.position.z += up = 0.085;
      // while it is being planted it stands open before the player (figure.ts)
      open = S.players.flatMap((p) => p.defusing.filter((d) => d.kind === 'plant').map((d) => ({ ...d, yaw: sampleAt(p, d.t0 + 1)?.aimYaw ?? 0 })));
    }
    obj.visible = false;
    this.roundGroup.add(obj);
    this.placed.push({ obj, g, up, open });
  }

  private traxModels() { return this.trax ??= { pad: padModel(GadgetModels.made), canister: canisterModel(GadgetModels.made) }; }

  /** How far each of Gridlock's pads opens, where the level and the other pads leave it room. */
  private fitPads() {
    const pads = this.placed.filter((c) => isPad(c.g)), grid = this.grid;
    if (!pads.length) return;
    const room = padRoom(pads, grid && ((from, d, far) => walkGrid(from, d, far, grid, 1e6)));
    pads.forEach((c, i) => { c.full = room[i]; });
    this.dirty = true;
  }

  /** Each Surya Gate's lasers, across the doorway its projector hangs over. The replay gives only the projector (its +z
   * points out of the wall), so the level says how wide and tall the opening is. */
  private fitGates() {
    for (const { obj, g } of this.placed) {
      if (g.asset !== SURYA) continue;
      const old = obj.getObjectByName('lasers') as THREE.LineSegments | undefined;
      if (old) { old.removeFromParent(); old.geometry.dispose(); }
      if (!this.model) continue;
      const into = new THREE.Vector3(0, 0, -1).applyQuaternion(obj.quaternion).setZ(0).normalize();
      if (!into.lengthSq()) continue;
      const across = new THREE.Vector3(-into.y, into.x, 0), from = obj.position.clone().addScaledVector(into, 0.15);
      const reach = (d: THREE.Vector3, drop: number) => this.rayLevel(from.clone().setZ(from.z - drop), d, 3, null);
      const left = reach(across.clone().negate(), 0.6), right = reach(across, 0.6), down = reach(new THREE.Vector3(0, 0, -1), 0.1);
      if (left == null || right == null || down == null) continue; // no opening there to close
      const pts: THREE.Vector3[] = [], low = from.z - 0.1 - down, high = from.z;
      const put = (a: number, z: number) => { pts.push(from.clone().addScaledVector(across, a).setZ(z)); };
      for (let z = low + 0.06; z < high; z += 0.12) { put(-left, z); put(right, z); }
      for (let a = -left + 0.06; a < right; a += 0.12) { put(a, low); put(a, high); }
      obj.updateMatrixWorld(true);
      const inside = obj.matrixWorld.clone().invert();
      const grid = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.applyMatrix4(inside))),
        new THREE.LineBasicMaterial({ color: LASER, transparent: true, opacity: 0.75, depthWrite: false, clippingPlanes: this.clipPlanes }));
      grid.name = 'lasers';
      obj.add(grid);
    }
    this.dirty = true;
  }

  /** The two bombs of the site being played: of the map's, the ones nearest to where the defenders start. */
  private placeBombs() {
    for (const o of this.bombObjects.splice(0)) o.removeFromParent();
    const S = this.round, model = this.models?.of(BOMB);
    if (!S || !model || !/bomb/iu.test(`${S.round.gamemode?.name ?? ''}`)) return;
    for (const [x, y, z, yaw] of siteBombs(S, (this.model?.bombs ?? []))) {
      const obj = gadgetObject(model, new THREE.Color(DEFUSER), this.clipPlanes, this.uPixel);
      obj.position.set(x, y, z);
      obj.rotation.z = yaw;
      obj.children[obj.children.length - 1].visible = this.outlined ?? true;
      this.roundGroup.add(obj);
      this.bombObjects.push(obj);
    }
  }

  private droneObject(S: RoundState, g: Gadget): THREE.Group {
    const model = this.models?.of(g.asset);
    if (!model) return makeDrone(colorOf(S, g.owner), this.clipPlanes);
    const group = new THREE.Group(), obj = gadgetObject(model, new THREE.Color(colorOf(S, g.owner)), this.clipPlanes, this.uPixel);
    obj.rotation.z = -Math.PI / 2; // the game's things face +y, and a drone's heading is from +x
    group.add(obj);
    return group;
  }

  /** A deployable shield, a Talon-8, a Kiba Barrier or a Black Mirror, edged in its owner's team colour, so who can
   * fight from behind it reads at a glance. */
  private addCover(S: RoundState, g: Gadget) {
    const team = new THREE.Color(colorOf(S, g.owner)), clip = this.clipPlanes;
    // the game's own shape when it is built. A Kiba Barrier's stands 3.09 m across before it is posed; bullets stop on one
    // up to 1.18 m from its middle. A mirror keeps our glass: the game's file has it solid black from both sides
    const own = this.models?.of(g.asset), model = own && g.shield === 'mirror' ? withoutPanes(own) : own;
    const real = model && gadgetObject(model, team, clip, this.uPixel, g.shield !== 'mirror');
    if (real && g.shield === 'kiba') real.scale.set(KIBA_RADIUS / 1.545, KIBA_RADIUS / 1.545, 1);
    if (real && g.shield === 'mirror') real.add(...mirrorGlass(clip, REAL_MIRROR));
    const obj = real ? real : g.shield === 'mirror' ? blackMirror(team, clip) : g.shield === 'kiba' ? kibaBarrier(team, clip)
      : g.shield === 'talon' ? talonShield(...COVER_SIZE.talon, team, clip) : deployableShield(...COVER_SIZE.deployable, team, clip);
    if (g.rotation) obj.quaternion.set(g.rotation[0], g.rotation[1], g.rotation[2], g.rotation[3]);
    obj.position.set(g.pos.x, g.pos.y, g.pos.z);
    obj.visible = false;
    this.roundGroup.add(obj);
    this.covers.push({ obj, g });
  }

  /** Reinforced walls and hatches: the game's ribbed steel in a red frame. Hard breaches open them. */
  private addSteel(g: Gadget, q: THREE.Quaternion, [w, h, d]: [number, number, number]) {
    const hatch = g.type === 'hatch reinforcement';
    const geo = new THREE.BoxGeometry(w, h, d);
    if (!hatch) geo.translate(0, h / 2, 0);
    const mat = new THREE.MeshLambertMaterial({ map: steelTexture(hatch), clippingPlanes: this.clipPlanes });
    cutMaterial(mat, 1, this.U);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.quaternion.copy(q);
    mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
    mesh.visible = false;
    mesh.userData.own = { geo, q: q.clone(), pos: mesh.position.clone() };
    this.roundGroup.add(mesh);
    this.fortify.push({ mesh, g });
  }

  /** A barricade over a doorway, a window or a hatch: boards, edged in the colour of what breaks. */
  private addBoards(g: Gadget, q: THREE.Quaternion, w: number, h: number) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(boardsGeometry(w, h), boardsMaterial(this.clipPlanes, this.U.uTime, w)), rim(w, h, BREAKS, this.clipPlanes));
    group.quaternion.copy(q);
    group.position.set(g.pos.x, g.pos.y, g.pos.z);
    if (g.type === 'hatch cover') group.position.y += h / 2; // hung from its middle
    group.visible = false;
    group.userData.size = [w, h];
    this.roundGroup.add(group);
    this.fortify.push({ mesh: group, g });
  }

  /** Makes each doorway's and window's barricade as tall as the opening of the level it hangs in: straight down from
   * its top edge to the sill or the floor, at five places across it (a window's bars stop some). */
  private fitBarricades() {
    const grid = this.grid;
    if (!grid) return;
    const down = new THREE.Vector3(0, 0, -1), o = new THREE.Vector3();
    for (const f of this.fortify) {
      if (f.g.type !== 'barricade') continue;
      const [w, h] = f.mesh.userData.size as [number, number];
      const reach: number[] = [];
      for (const k of [-0.4, -0.2, 0.03, 0.2, 0.4]) {
        o.set(k * w, -0.12, 0).applyQuaternion(f.mesh.quaternion).add(f.mesh.position);
        const d = walkGrid(o, down, 3.2, grid, 1e6);
        if (d !== null && d > 0.4) reach.push(d + 0.12);
      }
      if (!reach.length) continue;
      const tall = reach.sort((a, b) => a - b)[Math.floor(reach.length / 2)];
      if (Math.abs(tall - h) < 0.03) continue;
      const [boards, edge] = f.mesh.children as THREE.Mesh[];
      boards.geometry.dispose(); edge.geometry.dispose();
      boards.geometry = boardsGeometry(w, tall);
      const line = rim(w, tall, BREAKS, this.clipPlanes);
      edge.geometry = line.geometry;
      (line.material as THREE.Material).dispose();
      f.mesh.userData.size = [w, tall];
    }
    this.breakBoards(); // (new boards: whole until told)
    this.dirty = true;
  }

  /** Breaks each barricade and hatch cover plank by plank where the round's cuts hit it. One put up again in the same
   * doorway is another object, so it starts whole. */
  private breakBoards() {
    const S = this.round;
    if (!S) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byObject = new Map<string, any[]>();
    for (const c of S.round.cuts || []) if (c.on === 'barricade' || c.on === 'hatch cover') { const k = String(c.object), l = byObject.get(k); if (l) l.push(c); else byObject.set(k, [c]); }
    const at = new THREE.Vector3(), way = new THREE.Vector3(), turn = new THREE.Quaternion();
    for (const f of this.fortify) {
      const size = f.mesh.userData.size as [number, number] | undefined;
      if (!size) continue;
      turn.copy(f.mesh.quaternion).invert();
      const hits: BoardHit[] = [];
      for (const c of byObject.get(f.g.entity ?? '') || []) {
        const hit = boardHit(c, this.model?.inputs[c.source]);
        if (!hit) continue;
        at.set(c.position.x, c.position.y, c.position.z).sub(f.mesh.position).applyQuaternion(turn);
        if (c.direction) way.set(c.direction.x, c.direction.y, c.direction.z).applyQuaternion(turn); else way.set(0, 0, -1);
        hits.push({ ...hit, x: at.x, y: at.y, t: c.time.time, from: way.z > 0 ? -1 : 1 });
      }
      setBreaks(f.mesh.children[0] as THREE.Mesh, hits, size[0], size[1], f.g.broken ? f.g.end : null);
    }
  }

  /** Sizes each reinforcement to the wall panel (or hatch) of the level it sits on: the replay gives only its anchor,
   * and panels differ (1.6 to 2.4 m wide, 3 m tall). Without a level, the replay's own shape is kept. */
  private fitFortify() {
    for (const f of this.fortify) {
      const g = f.g, kind = g.type === 'reinforcement' ? 'wall' : /hatch/u.test(g.type) ? 'hatch' : null;
      if (!kind) continue;
      let best: { pn: Panel; out: number } | null = null;
      const gp = [g.pos.x, g.pos.y, g.pos.z];
      for (const pn of this.panels) {
        if (kind === 'wall' ? pn.shape !== 'wall' : !isHatch(pn)) continue;
        const out = [0, 1, 2].reduce((a, k) => a + Math.max(pn.min[k] - gp[k], 0, gp[k] - pn.max[k]) ** 2, 0);
        if (out < 0.3 * 0.3 && (!best || out < best.out)) best = { pn, out };
      }
      if (g.type === 'hatch cover') {
        if (best) f.mesh.position.set((best.pn.min[0] + best.pn.max[0]) / 2, best.pn.max[1], best.pn.max[2] + 0.04);
        continue;
      }
      const mesh = f.mesh as THREE.Mesh, own = mesh.userData.own as { geo: THREE.BufferGeometry; q: THREE.Quaternion; pos: THREE.Vector3 };
      if (mesh.geometry !== own.geo) mesh.geometry.dispose();
      if (!best) {
        mesh.geometry = own.geo; mesh.quaternion.copy(own.q); mesh.position.copy(own.pos);
        continue;
      }
      const { min, max } = best.pn, e = [0, 1, 2].map((k) => max[k] - min[k]);
      if (kind === 'wall') { // built x along the wall, y up, z through it, so the steel's ribs lie level
        const thin = e[0] < e[1] ? 0 : 1;
        mesh.geometry = new THREE.BoxGeometry(e[1 - thin] + 0.02, e[2] + 0.02, e[thin] + 0.1);
        const up = new THREE.Vector3(0, 0, 1), along = thin === 0 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, up, along.clone().cross(up)));
      } else {
        mesh.geometry = new THREE.BoxGeometry(e[0] + 0.02, e[1] + 0.02, Math.max(0.12, e[2] + 0.1));
        mesh.quaternion.identity();
      }
      mesh.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    }
  }

  private frameRound() {
    const S = this.host.state().S;
    if (!S) return;
    const box = new THREE.Box3();
    for (const p of S.players) for (let k = 0; k < p.samples.length; k += 10) { const q = p.samples[k]; box.expandByPoint(new THREE.Vector3(q.x, q.y, q.z)); }
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(20, Math.hypot(size.x, size.y) * 0.75);
    this.controls.target.copy(c);
    this.camera.position.set(c.x - r * 0.35, c.y - r * 0.75, c.z + r * 0.8);
    if (this.camKind === 'orbit') this.lookAlong(c.clone().sub(this.camera.position));
    else this.controls.update();
    this.framedMap = S.mapName;
    this.dirty = true;
  }

  // ---------- figures and drones ----------

  private makeFigure(S: RoundState, p: Player): Figure {
    const clippingPlanes = this.clipPlanes;
    const color = new THREE.Color(p.color);
    const group = new THREE.Group();
    const body = new PlayerBody(S, p, clippingPlanes);
    const aimGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]);
    const aim = new THREE.Line(aimGeo, new THREE.LineBasicMaterial({ depthWrite: false, color, transparent: true, opacity: 0.85 }));
    aim.frustumCulled = false;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color, clippingPlanes }));
    ring.visible = false;
    const mark = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.04, 6, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    mark.renderOrder = 21;
    mark.visible = false; // the player the followed player is aiming at
    group.add(body.group, aim, ring, mark);
    // a carried shield: a plate in front of the player, along their aim (sized each frame: up or extended)
    let shield: THREE.Group | null = null;
    if (p.shield) {
      shield = new THREE.Group();
      const geo = new THREE.BoxGeometry(0.05, 1, 1); // x thickness; y and z scaled to the shield
      const plate = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(COLORS.shield).lerp(color, 0.5), clippingPlanes }));
      plate.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ depthWrite: false, color: color.clone().lerp(new THREE.Color(0xffffff), 0.45), clippingPlanes })));
      const slit = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x0b0e12, clippingPlanes })); // the window they look through
      slit.scale.set(1.3, 0.62, 0.13); slit.position.z = 0.3;
      const ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, depthFunc: THREE.GreaterDepth })); // seen through walls, as its carrier is
      ghost.name = 'ghost'; ghost.renderOrder = 19;
      plate.add(slit, ghost);
      plate.name = 'plate';
      shield.add(plate);
      shield.visible = false;
      group.add(shield);
    }
    const label = document.createElement('div');
    label.className = `rv-lbl3d side-${p.side}`;
    label.textContent = p.name;
    this.labels.appendChild(label);
    return { group, body, dead: false, aim, ring, mark, label, p, shield };
  }

  private updateFigure(S: RoundState, fig: Figure, t: number, o: Layers, clipZ: number, follow: string | null): Info | null {
    const p = fig.p;
    const s = sampleAt(p, t);
    const g = fig.group;
    if (!s || s.gone) { g.visible = false; fig.label.hidden = true; return null; }
    g.visible = true;
    const st = statusAt(p, t);
    const dead = !!s.dead || st.dead;
    const above = s.z > clipZ + 0.2; // on a floor that is cut away: only the outline shows
    const xray = this.xray && this.camKind !== 'drone'; // the drone camera shows only what it could see
    fig.away = above || floorOf(S, s.z + 0.3) !== this.host.state().floor;
    g.position.set(s.x, s.y, s.z);
    const followed = follow === p.name;
    const prone = s.stance < -0.5 || st.downed;
    const at = eyeOf(p, t, st.downed ? { ...s, stance: -1 } : s);
    fig.dead = dead;
    fig.body.within = followed && this.inEyes();
    fig.body.update(t, s, dead, xray, above);
    fig.body.group.visible = !fig.body.within || fig.body.handsFull;
    fig.body.fade(1); // chase() fades it when its camera is pressed against this player
    fig.aim.visible = !dead && !st.downed && o.aim && !above && !(followed && this.inEyes());
    if (fig.shield) {
      const how = dead || prone ? null : shieldAt(p, t);
      fig.shield.visible = !!how;
      if (how) {
        const [w, sh] = CARRIED[how];
        const plate = fig.shield.getObjectByName('plate')!;
        const low = s.stance > 0.5 ? 0 : 0.35; // crouched: the shield comes down with the player
        plate.scale.set(1, w, sh);
        plate.position.set(0.42, 0, Math.max(0.1, 0.12 + sh / 2 - low));
        plate.getObjectByName('ghost')!.visible = xray && !above;
        fig.shield.rotation.z = (((s.aimYaw ?? s.yaw) || 0) * Math.PI) / 180;
        // the followed player's own shield would fill the follow and eyes cameras: see through it there
        const pm = (plate as THREE.Mesh).material as THREE.MeshLambertMaterial;
        const clear = followed && (this.camKind === 'follow' || this.camKind === 'eyes');
        pm.transparent = clear; pm.opacity = clear ? 0.3 : 1; pm.depthWrite = !clear;
      }
    }
    fig.ring.visible = st.downed && !dead;
    fig.ring.position.set(0, 0, 0.05);
    const eye = new THREE.Vector3(at.x, at.y, at.z);
    if (fig.aim.visible) {
      const len = followed ? (this.aimHit ? this.aimHit.dist : 12) : 4; // the followed player's aim runs to what it meets
      const d = aimDir(s).multiplyScalar(len);
      const pos = fig.aim.geometry.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(0, eye.x, eye.y, eye.z);
      pos.setXYZ(1, eye.x + d.x, eye.y + d.y, eye.z + d.z);
      pos.needsUpdate = true;
    }
    return { s, dead, eye: eye.add(g.position), roll: at.roll, followed };
  }

  // ---------- the drone camera ----------

  /** The round's drones out at time t (placed, not yet destroyed or picked up), in the order they came out. */
  private dronesOut(t: number): Gadget[] {
    const S = this.host.state().S;
    return S ? S.gadgets.filter((g) => g.drone && t >= g.start && t <= g.end).sort((a, b) => a.start - b.start) : [];
  }
  /** The followed player's drone if one is out, else the first out (or the round's first). */
  private firstDrone(): Gadget | null {
    const H = this.host.state();
    if (!H.S) return null;
    const out = this.dronesOut(H.t);
    const all = H.S.gadgets.filter((g) => g.drone);
    return out.find((g) => g.owner === H.follow) || out[0] || all[0] || null;
  }
  stepDrone(dir: number) {
    const H = this.host.state();
    if (!H.S) return;
    const list = this.dronesOut(H.t);
    const pool = list.length ? list : H.S.gadgets.filter((g) => g.drone).sort((a, b) => a.start - b.start);
    if (!pool.length) return;
    const i = this.drone ? pool.indexOf(this.drone) : -1;
    this.drone = pool[i < 0 ? (dir > 0 ? 0 : pool.length - 1) : (i + dir + pool.length) % pool.length];
    this.droneLook.yaw = 0; this.droneLook.pitch = 0;
    Object.assign(this.droneOrbit, { yaw: 0, pitch: 0.5 });
    this.camCut = true;
    if (this.camKind !== 'drone') this.setCamera('drone');
    else this.frame();
  }

  private droneEye(g: Gadget, t: number) {
    const p = gadgetPos(g, Math.min(Math.max(t, g.start), g.end));
    const pov = this.droneMode === 'pov';
    const yaw = ((p.yaw ?? 0) * Math.PI) / 180 + (pov ? this.droneLook.yaw : 0);
    const pitch = pov ? this.droneLook.pitch : 0;
    return {
      pos: new THREE.Vector3(p.x, p.y, p.z + DRONE_EYE),
      dir: new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)),
    };
  }

  /** A camera stuck to a surface is recorded where it touched the game's own collision shape, which the drawn surface can
   * stick out of: it looks from just in front of what is drawn there. */
  private outOfWall(v: View) {
    const out = new THREE.Vector3();
    if (!v.gadget || !v.rest) return out;
    const yaw = (v.rest[0] * Math.PI) / 180, up = (v.rest[1] * Math.PI) / 180;
    out.set(Math.cos(yaw) * Math.cos(up), Math.sin(yaw) * Math.cos(up), Math.sin(up));
    const p = viewPose(v, v.t0), far = 0.6;
    const hit = this.rayLevel(new THREE.Vector3(p.x, p.y, p.z).addScaledVector(out, far), out.clone().negate(), far, null);
    return out.multiplyScalar(STUCK + (hit === null ? 0 : far - hit));
  }

  /** Where the followed player's camera or drone looks from, and its direction. */
  private throughEye(v: View, t: number) {
    const p = viewPose(v, t), rad = Math.PI / 180;
    const follow = this.rig === 'their camera'; // dragging looks around, as it swings around a player
    const yaw = p.yaw * rad + (follow ? this.droneLook.yaw : 0), pitch = p.pitch * rad + (follow ? this.droneLook.pitch : 0);
    const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch));
    const pos = new THREE.Vector3(p.x, p.y, p.z);
    if (v.gadget?.drone) pos.z += DRONE_EYE;
    else if (v.gadget && v.rest) pos.add(this.mount);
    else pos.addScaledVector(dir, LENS); // out of the camera's own housing
    return { pos, dir, yaw, pitch };
  }

  /** Looks out of a camera exactly as it points. Built from the angles, not lookAt: cameras on ceilings point straight
   * down, where "up" says nothing. */
  private throughLens(v: View) {
    const e = this.throughEye(v, this.host.state().t);
    const right = new THREE.Vector3(Math.sin(e.yaw), -Math.cos(e.yaw), 0), up = right.clone().cross(e.dir);
    this.camera.position.copy(e.pos);
    this.camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, e.dir.clone().negate()));
    this.camPos.copy(e.pos);
    this.camTarget.copy(e.pos).addScaledVector(e.dir, 6);
    this.controls.target.copy(this.camTarget);
    return false;
  }

  /** Puts the camera on the chosen drone, looking where it faces; or on what the followed player looks through. */
  private droneCam(dt: number) {
    const rig = this.rig, t = this.host.state().t;
    const U = this.U;
    U.uPeekOn.value = 0;
    if (rig === 'their lens' || rig === 'their camera') return this.throughLens(this.through!);
    if (rig !== 'over their drone' && rig !== 'over drone' && rig !== 'drone lens') return false;
    const sight = rig === 'over their drone' ? this.throughEye(this.through!, t) : this.droneEye(this.drone!, t);
    this.droneSight = sight;
    let pos = sight.pos, target = sight.pos.clone().addScaledVector(sight.dir, 6);
    const over = rig !== 'drone lens';
    if (over) {
      // behind and above the drone at the user's swing, looking past it the way it faces. The camera goes through
      // furniture and walls freely: the peek leaves out whatever lies between it and the drone
      const O = this.droneOrbit;
      const yaw = Math.atan2(sight.dir.y, sight.dir.x) + O.yaw, dist = O.dist;
      const back = new THREE.Vector3(-Math.cos(yaw) * Math.cos(O.pitch), -Math.sin(yaw) * Math.cos(O.pitch), Math.sin(O.pitch));
      const pivot = sight.pos.clone();
      pos = pivot.clone().addScaledVector(back, dist);
      target = pivot.clone().addScaledVector(new THREE.Vector3(Math.cos(yaw), Math.sin(yaw), 0), Math.min(0.6, dist * 0.3)).setZ(pivot.z - dist * 0.12); // the drone a little over the middle, clear of the panel
    }
    if (this.camCut) { this.camPos.copy(pos); this.camTarget.copy(target); this.camCut = false; }
    const k = 1 - Math.exp(-dt * 30);
    this.camPos.lerp(pos, k);
    this.camTarget.lerp(target, k);
    this.camera.position.copy(this.camPos);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(this.camTarget);
    this.controls.target.copy(this.camTarget); // the free camera carries on from here
    if (over) {
      U.uPeekOn.value = 1;
      U.uPeekA.value.copy(this.camPos);
      U.uPeekB.value.copy(sight.pos);
      U.uPeekFloor.value = sight.pos.z - DRONE_EYE + 0.04;
    }
    return this.camPos.distanceToSquared(pos) > 1e-6 || this.camTarget.distanceToSquared(target) > 1e-6;
  }

  private droneInfo(seen: string[] | null): DroneInfo | null {
    if (this.camKind !== 'drone') return null;
    const H = this.host.state();
    const S = H.S, g = this.drone;
    if (!S || !g) return { index: -1, count: 0, out: false, owner: '', type: '', floor: '', when: 'out', start: 0, end: 0, removed: false, sees: null };
    if (seen) this.lastSeen = seen;
    const t = H.t;
    const out = this.dronesOut(t);
    const i = out.indexOf(g);
    const all = S.gadgets.filter((x) => x.drone);
    const at = gadgetPos(g, Math.min(Math.max(t, g.start), g.end));
    const when = t < g.start ? 'before' : t > g.end ? 'after' : 'out';
    return {
      index: i >= 0 ? i : all.indexOf(g), count: i >= 0 ? out.length : all.length, out: i >= 0, owner: g.owner, type: g.type,
      floor: (S.floors[floorOf(S, at.z + 0.3)] || { name: '' }).name, when, start: g.start, end: g.end, removed: g.removed,
      sees: when === 'out' ? this.lastSeen : null,
    };
  }

  // ---------- per frame ----------

  /** With a level, only the top-down camera cuts away the floors over the shown one. The free, follow and eyes
   * cameras can be placed where other floors are not in the way, so they draw the whole building, ceilings and
   * skylights included. Without a level the floor plans' walls are always cut at the shown floor. */
  private levelClip() {
    if (!this.model) return this.clipZ;
    return this.camKind === 'top' ? this.clipZ : 1e6;
  }

  private shownFloorClip(S: RoundState, i: number) {
    const f = S.floors[i];
    if (!f) return 1e6;
    const base = this.floorZ[i] ?? 0;
    const next = this.floorZ[i + 1];
    // under the ceiling's beams and joists (a cut through them leaves dark stripes), over everyone's heads; without a
    // level, the floor plan's own walls are 2.4 to 3.2 m tall
    if (!this.model) return next !== undefined ? next - 0.15 : base + 3.2;
    return Math.min(next !== undefined ? next - 0.15 : Infinity, base + 2.35);
  }

  private applyFloors() {
    const floor = this.host.state().floor;
    const showPlan = !this.model || this.planUnder;
    this.floorMeshes.forEach((m, i) => {
      if (m.walls) m.walls.visible = !this.model && i <= floor;
      m.visible = showPlan && (this.model ? i === floor : i <= floor);
      m.material.opacity = i === floor ? (this.model ? 0.5 : 1) : 0.18;
      m.position.z = this.model ? -0.12 : 0; // under the level's own floor, not fighting it
    });
  }

  /** Brings the scene to the session's round, time, floor and layers. Called on every change of the session. */
  frame() {
    const now = this.show.state;
    if (now.kind === 'closed') return;
    const H = this.host.state();
    const S = H.S;
    if (!S) return;
    if (now.kind === 'empty' || now.S !== S || now.rev !== H.rev) this.buildRound(S, H.rev);
    // each round, and the 3D view when it opens, starts behind the player who recorded the round
    if (this.lastShows !== H.shows) {
      this.lastShows = H.shows;
      const who = H.follow ?? H.recorder;
      if (who && S.byName.has(who)) {
        if (H.follow !== who) this.host.setFollow(who);
        this.setCamera(H.eyes ? 'eyes' : 'follow');
        return;
      }
    }
    const t = H.t;
    const o = H.layers;
    const clipZ = this.shownFloorClip(S, H.floor);
    this.clipZ = clipZ;
    this.clip.constant = clipZ;
    this.findThrough(S, t, H.follow);
    this.soundRings.update(S, t, H.follow, o.sounds);
    this.smoke.update(S, t, o.effects, clipZ, this.xray && this.camKind !== 'drone', this.grid ? (from, d, far) => this.rayLevel(from, d, far, null) : null);
    if (this.lastFloor !== H.floor) { this.lastFloor = H.floor; this.applyFloors(); }

    for (const h of this.holes) h.mesh.visible = !this.model && t >= h.t;
    this.U.uTime.value = t;
    for (const f of this.fortify) { // panels are the structure in 3D: always on
      const up = t <= f.g.end;
      f.mesh.visible = t >= f.g.start && (up || !!f.g.broken);
      if (f.g.broken) f.mesh.children[1].visible = up; // broken boards leave stubs, without the line of what can break
    }
    for (const c of this.covers) c.obj.visible = t >= c.g.start && t <= c.g.end; // cover too: who can fight from behind it
    for (const b of this.bursts) b.obj.visible = t < (S.gone.get(b.id) ?? Infinity);
    for (const c of this.placed) {
      c.obj.visible = t >= c.g.start && t <= c.g.end && !isCarried(c.g, t) && !c.open?.some((d) => t >= d.t0 && t < d.t1) && (o.gadgets || c.g.type === 'defuser') && this.through?.gadget !== c.g;
      if (c.obj.visible && c.g.samples) { const p = gadgetPos(c.g, t); c.obj.position.set(p.x, p.y, p.z + (c.up ?? 0)); }
      const set = c.obj.visible && c.open?.filter((d) => t >= d.t1).pop(); // planted: turned the way the planter faced
      if (set) c.obj.quaternion.setFromAxisAngle(Z, ((set.yaw - 90) * Math.PI) / 180);
      if (c.obj.visible && c.full) { const r = padSize(c.g, c.full, t); c.obj.scale.set(r, r, 1); }
    }
    if (this.outlined !== o.outlines) {
      this.outlined = o.outlines;
      this.roundGroup.traverse((x) => { if (x.name === 'outline') x.visible = o.outlines; });
    }

    let followInfo: Info | null = null;
    for (const fig of this.players.values()) {
      const info = this.updateFigure(S, fig, t, o, clipZ, H.follow);
      if (info && info.followed) followInfo = info;
    }
    this.followInfo = followInfo && !followInfo.dead ? followInfo : null;
    this.aimTarget(this.through ? null : followInfo, H.follow, o);

    // shots in the last moments, longer ones for the followed player
    const shots = this.shots!;
    const pos = shots.geometry.attributes.position as THREE.BufferAttribute, col = shots.geometry.attributes.color as THREE.BufferAttribute;
    let n = 0;
    if (o.shots) {
      const c = new THREE.Color();
      for (let i = firstAfter(S.shots, t - SHOT_SECONDS * 2); i < S.shots.length && S.shots[i].t <= t && n < this.shotMax; i++) {
        const q = S.shots[i];
        if (q.o.z > clipZ + 0.5) continue;
        c.set(colorOf(S, q.player));
        const r = q.r || 40;
        pos.setXYZ(2 * n, q.o.x, q.o.y, q.o.z);
        pos.setXYZ(2 * n + 1, q.o.x + q.d.x * r, q.o.y + q.d.y * r, q.o.z + q.d.z * r);
        col.setXYZ(2 * n, 1, 1, 0.85);
        col.setXYZ(2 * n + 1, c.r, c.g, c.b);
        n++;
      }
    }
    shots.geometry.setDrawRange(0, n * 2);
    pos.needsUpdate = col.needsUpdate = true;

    for (const fx of this.effects) {
      const dt = t - fx.e.t;
      const on = o.effects && dt >= 0 && dt < EFFECT_SECONDS && fx.e.pos.z <= clipZ + 1;
      fx.mesh.visible = on;
      if (on) {
        const k = dt / EFFECT_SECONDS;
        fx.mesh.scale.setScalar((fx.e.kind === 'breach' ? 1.6 : 3) * (0.3 + k));
        (fx.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
      }
    }

    const rig = this.rig;
    for (const d of this.drones) {
      const g = d.g;
      const inside = rig === 'drone lens' ? this.drone === g : (rig === 'their lens' || rig === 'their camera') && this.through?.gadget === g;
      const on = !inside && t >= g.start && t <= g.end && (o.gadgets || this.camKind === 'drone');
      d.group.visible = on;
      if (!on) continue;
      const p = gadgetPos(g, t);
      d.group.position.set(p.x, p.y, p.z);
      d.group.rotation.z = ((p.yaw ?? 0) * Math.PI) / 180;
    }
    // the chosen drone, ringed so it is easy to find from over it
    const ringed = rig === 'over drone' ? this.drone : rig === 'over their drone' ? this.through!.gadget : null;
    const chosen = ringed && this.drones.find((d) => d.g === ringed);
    this.droneRing.visible = !!chosen && chosen.group.visible;
    if (chosen && this.droneRing.visible) this.droneRing.position.copy(chosen.group.position).setZ(chosen.group.position.z + 0.01);
    this.emitUi(this.droneInfo(null));

    if (this.followName !== H.follow && this.camKind !== 'drone') { this.followName = H.follow; this.camCut = true; }
    this.dirty = true; // tick() draws it, and moves the follow camera
  }

  /** Where the followed player's aim meets the level, and which player (if any) is in their sights. */
  private aimTarget(f: Info | null, follow: string | null, o: Layers) {
    for (const fig of this.players.values()) fig.mark.visible = false;
    if (!f || f.dead) { this.aimHit = null; this.hitMarker.visible = false; this.aimedAlong = null; return; }
    const d = aimDir(f.s);
    const dist = this.rayLevel(f.eye, d, 80, 'aim');
    this.aimHit = dist === null ? null : { dist, point: f.eye.clone().addScaledVector(d, dist) };
    // in the eyes camera a hit a step away would fill the view
    this.hitMarker.visible = !!this.aimHit && o.aim && !(this.camKind === 'eyes' && this.aimHit.dist < 2);
    if (this.aimHit) this.hitMarker.position.copy(this.aimHit.point);
    // a player within 0.6 m of the aim line, nearer than the wall it meets
    let best: { fig: Figure; along: number } | null = null;
    const toward = new THREE.Vector3();
    for (const fig of this.players.values()) {
      if (fig.p.name === follow || !fig.group.visible || fig.dead) continue;
      toward.copy(fig.group.position).setZ(fig.group.position.z + 1.2).sub(f.eye);
      const along = toward.dot(d);
      if (along <= 0 || (this.aimHit && along > this.aimHit.dist + 0.5)) continue;
      const off = Math.sqrt(Math.max(0, toward.lengthSq() - along * along));
      if (off < 0.6 && (!best || along < best.along)) best = { fig, along };
    }
    if (best) { best.fig.mark.visible = true; best.fig.mark.position.set(0, 0, 0.08); }
    this.aimedAlong = best ? best.along : null;
  }

  /** Eases the follow and eyes cameras towards where they should be: behind the player's shoulder, looking along
   * their aim at a point between them and what they aim at (follow), or at their eyes (eyes). */
  private chase(dt: number) {
    const f = this.followInfo;
    const rig = this.rig;
    if (!f || (rig !== 'chase' && rig !== 'eyes')) return false;
    const d = aimDir(f.s);
    const pos = new THREE.Vector3(), target = new THREE.Vector3();
    const eyes = rig === 'eyes';
    if (eyes) {
      pos.copy(f.eye);
      target.copy(f.eye).addScaledVector(d, 10);
    } else {
      const C = this.chaseO;
      const yaw = Math.atan2(d.y, d.x) + C.yaw;
      const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(d.z, -1, 1)) * 0.8 + C.pitch, -1.35, 1.35);
      const back = new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)).negate();
      const right = new THREE.Vector3(Math.sin(yaw), -Math.cos(yaw), 0);
      const pivot = f.eye.clone().addScaledVector(right, 0.35).add(new THREE.Vector3(0, 0, 0.3)); // over the right shoulder
      // aiming at someone: pull back so both are in view
      let dist = this.aimedAlong ? Math.max(C.dist, Math.min(14, this.aimedAlong * 0.45)) : C.dist;
      const wall = this.rayLevel(pivot, back, dist + 0.3, 'cam'); // keep the camera on the player's side of walls
      if (wall !== null) dist = Math.max(0.5, wall - 0.25);
      pos.copy(pivot).addScaledVector(back, dist);
      const ahead = this.aimedAlong ?? (this.aimHit ? Math.min(this.aimHit.dist, 18) : 10);
      target.copy(f.eye).addScaledVector(d, Math.max(2.5, ahead * (this.aimedAlong ? 0.5 : 0.55)));
    }
    // eyes: exactly where they look; easing would trail a fast turn by several degrees
    if (this.camCut || eyes) { this.camPos.copy(pos); this.camTarget.copy(target); this.camCut = false; }
    this.camPos.lerp(pos, 1 - Math.exp(-dt * 7));
    this.camTarget.lerp(target, 1 - Math.exp(-dt * 9));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    if (eyes) { this.camera.rotateZ(-f.roll); this.fitFov(); } // as they aim, their sight zooms in
    // with the camera pressed up against the player (a tight room), see through them
    const fig = this.players.get(this.host.state().follow ?? '');
    if (fig) {
      const near = !eyes && this.camera.position.distanceTo(f.eye) < 1.5;
      fig.body.fade(near ? 0.25 : 1);
    }
    // the same for anyone standing between the camera and the player (who revives them, say)
    if (!eyes) {
      const cam = this.camera.position, way = f.eye.clone().sub(cam), long = Math.max(0.01, way.length()), p = new THREE.Vector3();
      way.divideScalar(long);
      for (const other of this.players.values()) {
        if (other === fig || !other.group.visible || other.dead) continue;
        p.copy(other.group.position).add(other.body.chest);
        const along = Math.min(long, Math.max(0, p.clone().sub(cam).dot(way)));
        if (along < long - 0.05 && p.distanceTo(cam.clone().addScaledVector(way, along)) < 0.75) other.body.fade(0.2);
      }
    }
    return this.camPos.distanceToSquared(pos) > 1e-5 || this.camTarget.distanceToSquared(target) > 1e-5;
  }

  /** Glides the free camera to a double-clicked spot. */
  private focusStep(dt: number) {
    const F = this.focus;
    if (!F) return false;
    const k = 1 - Math.exp(-dt * 8);
    this.camera.position.lerp(F.pos, k);
    this.lookAlong(F.target.clone().sub(this.camera.position));
    if (this.camera.position.distanceToSquared(F.pos) < 1e-4) this.focus = null;
    return true;
  }

  // Frames are drawn only when something changed or the camera is moving.
  private tick = (now: number) => {
    if (this.closed) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
    this.lastTick = now;
    if (this.show.state.kind !== 'ready') return; // while a round's shaders are made, the picture before stays
    let moving = this.fly(dt);
    moving = this.focusStep(dt) || moving;
    moving = this.chase(dt) || moving;
    moving = this.droneCam(dt) || moving;
    if (this.controls.enabled && this.controls.update()) moving = true;
    if (this.dirty || moving) {
      this.dirty = false;
      // inside the shown floor (follow, eyes, or flying through a room) the ceiling and skylights stay: only a camera
      // above the floor needs the levels over it cut away
      this.clip.constant = this.levelClip();
      this.lookPass.render(this.renderer, this.scene, this.camera, now);
      this.emitUi(this.droneInfo(this.placeLabels()));
    }
  };

  private placeLabels(): string[] | null {
    const H = this.host.state();
    const S = H.S;
    if (!S) return null;
    const o = H.layers;
    const r = this.canvas.getBoundingClientRect();
    const rig = this.rig, drone = rig === 'over drone' || rig === 'drone lens';
    const seen: string[] | null = drone ? [] : null;
    const tmp = new THREE.Vector3();
    for (const fig of this.players.values()) {
      const show = (o.names || drone) && fig.group.visible && !(this.inEyes() && H.follow === fig.p.name);
      if (!show) { fig.label.hidden = true; continue; }
      if (drone && !this.inSight(fig)) { fig.label.hidden = true; continue; }
      if (seen && !fig.dead) seen.push(fig.p.name);
      tmp.copy(fig.group.position);
      tmp.z += Math.max(0.6, fig.body.head.z + 0.45);
      tmp.project(this.camera);
      if (tmp.z > 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) { fig.label.hidden = true; continue; }
      if (drone && !o.names) { fig.label.hidden = true; continue; }
      fig.label.hidden = false;
      fig.label.style.transform = `translate(${((tmp.x + 1) / 2) * r.width}px, ${((1 - tmp.y) / 2) * r.height}px) translate(-50%, -100%)`;
      fig.label.classList.toggle('dead', fig.dead);
      fig.label.classList.toggle('followed', H.follow === fig.p.name);
      fig.label.classList.toggle('away', !!fig.away);
      fig.label.classList.toggle('aimed', fig.mark.visible);
      const fl = fig.away ? (S.floors[floorOf(S, fig.group.position.z + 0.3)] || { name: '' }).name : '';
      if ((fig.label.dataset.floor ?? '') !== fl) { if (fl) fig.label.dataset.floor = fl; else delete fig.label.dataset.floor; }
    }
    return seen;
  }

  /** The drone camera sees some of this player: their head or chest with nothing of the level in between. */
  private inSight(fig: Figure) {
    const D = this.droneSight;
    if (!D) return false;
    const from = D.pos, to = new THREE.Vector3(), dir = new THREE.Vector3();
    for (const part of [fig.body.head, fig.body.chest]) {
      to.copy(fig.group.position).add(part);
      dir.copy(to).sub(from);
      const dist = dir.length();
      if (dist < 0.01) return true;
      dir.divideScalar(dist);
      if (dir.dot(D.dir) < Math.cos(((DRONE_FOV / 2 + 15) * Math.PI) / 180)) continue; // behind or beside the drone's camera
      const hit = this.rayLevel(from, dir, dist, null);
      if (hit === null || hit > dist - 0.3) return true;
    }
    return false;
  }

  // ---------- the pointer: look, swing, follow, focus ----------

  private ndc(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private onDown = (e: PointerEvent) => { this.pointer.to(press(e.clientX, e.clientY)); };
  private onMove = (e: PointerEvent) => {
    const D = this.pointer.state, rig = this.rig;
    if (D.kind === 'up') return;
    if (!e.buttons) { this.pointer.to({ kind: 'up' }); return; } // let go outside the window
    const dx = e.clientX - D.last.x, dy = e.clientY - D.last.y;
    this.pointer.to(drag(D, e.clientX, e.clientY));
    if (rig === 'free') { // look around, as in the game
      this.look.yaw -= dx * 0.004;
      this.look.pitch = THREE.MathUtils.clamp(this.look.pitch - dy * 0.004, -1.55, 1.55);
      this.focus = null;
      this.aimFree();
    } else if (rig === 'over drone' || rig === 'over their drone') {
      this.droneOrbit.yaw -= dx * 0.006;
      this.droneOrbit.pitch = THREE.MathUtils.clamp(this.droneOrbit.pitch + dy * 0.005, -0.15, 1.45);
      this.dirty = true;
    } else if (rig === 'drone lens' || rig === 'their camera') {
      this.droneLook.yaw -= dx * 0.004;
      this.droneLook.pitch = THREE.MathUtils.clamp(this.droneLook.pitch - dy * 0.004, -1.2, 1.2);
      this.dirty = true;
    } else if (rig === 'chase') {
      this.chaseO.yaw -= dx * 0.006;
      this.chaseO.pitch = THREE.MathUtils.clamp(this.chaseO.pitch + dy * 0.005, -1.2, 1.2);
    }
  };
  private onWheel = (e: WheelEvent) => {
    if (this.camKind === 'orbit') { // the camera down and up, as in the game
      e.preventDefault();
      this.camera.position.z -= Math.sign(e.deltaY) * (this.held.has('Alt') ? 0.1 : 0.4);
      this.focus = null;
      this.aimFree();
      return;
    }
    if (this.overDrone()) {
      e.preventDefault();
      this.droneOrbit.dist = THREE.MathUtils.clamp(this.droneOrbit.dist * Math.exp(e.deltaY * 0.0012), 0.5, 15);
      this.dirty = true;
      return;
    }
    if (this.camKind !== 'follow') return;
    e.preventDefault();
    if (this.through) return;
    this.chaseO.dist = THREE.MathUtils.clamp(this.chaseO.dist * Math.exp(e.deltaY * 0.0012), 1.2, 40);
  };
  private onUp = (e: PointerEvent) => {
    const was = this.pointer.state.kind;
    if (was !== 'up') this.pointer.to({ kind: 'up' });
    if (was !== 'pressed') return;
    // a click: follow the player under the pointer
    this.ray.setFromCamera(this.ndc(e), this.camera);
    let best: { d: number; name: string } | null = null;
    for (const fig of this.players.values()) {
      if (!fig.group.visible) continue;
      const c = fig.group.position.clone().add(new THREE.Vector3(0, 0, 0.9));
      const d = this.ray.ray.distanceToPoint(c);
      if (d < 0.9 && (!best || d < best.d)) best = { d, name: fig.p.name };
    }
    if (best) { const f = this.host.state().follow; this.host.setFollow(f === best.name ? null : best.name); }
  };
  private onDbl = (e: MouseEvent) => {
    const rig = this.rig;
    if (rig === 'chase') { this.chaseO.yaw = 0; this.chaseO.pitch = 0; this.chaseO.dist = 4.5; return; }
    if (this.camKind === 'drone' || this.camKind === 'follow') { this.droneLook.yaw = 0; this.droneLook.pitch = 0; Object.assign(this.droneOrbit, { yaw: 0, pitch: 0.5, dist: 1.6 }); this.dirty = true; return; }
    if (rig === 'eyes' || rig === 'their lens') return;
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const R = this.ray.ray;
    let dist = this.rayLevel(R.origin, R.direction, 1500, null);
    if (dist === null) { // no level: the shown floor's plane
      const z = this.floorZ[this.host.state().floor] ?? 0;
      const tz = (z - R.origin.z) / R.direction.z;
      dist = tz > 0 ? tz : null;
    }
    if (dist === null) { this.frameRound(); return; }
    const target = R.origin.clone().addScaledVector(R.direction, dist);
    const offset = this.camera.position.clone().sub(target);
    offset.setLength(Math.min(offset.length(), 4)); // stop a few metres short, still looking at it
    this.focus = { target, pos: target.clone().add(offset) };
  };

  // ---------- the level ----------

  /** Loads the level of the map (desktop: built from the user's game; else one picked from disk earlier). `picked`: a
   * file the user just chose. */
  private async loadLevel(map: string, picked?: { buf: ArrayBuffer; name: string }) {
    this.level.to({ kind: 'loading', map });
    this.levelChanged();
    // any later load, and closing the view, make this one out of date
    const mine = this.level.state, gone = () => this.closed || this.level.state !== mine;
    try {
      let from = picked ?? null;
      if (!from) {
        const built = await this.host.level(map);
        if (gone()) return;
        const stored = built?.byteLength ? null : await storedModel(map);
        if (gone()) return;
        from = built?.byteLength ? { buf: built, name: map } : stored ? { buf: stored, name: 'stored' } : null;
      }
      if (!from) { this.level.to({ kind: 'missing', map }); return; }
      await this.parseModel(from.buf, from.name, map, gone);
    } catch (e) {
      if (gone()) return;
      console.error(e);
      this.level.to({ kind: 'failed', map });
      this.host.status(`${(e as Error).message || e}`);
    }
  }
  /** Loads the level again (after the 3D maps were rebuilt). */
  refreshLevel() {
    const lv = this.level.state;
    if (lv.kind !== 'none') void this.loadLevel(lv.map);
  }
  /** A level picked from disk (.glb): shown now and kept in this window's storage for later rounds on the map. */
  async loadModelFile(file: File) {
    const lv = this.level.state;
    if (lv.kind === 'none') return;
    const { map } = lv, buf = await file.arrayBuffer();
    await this.loadLevel(map, { buf: buf.slice(0), name: file.name });
    const now = this.level.state;
    if (now.kind === 'failed' && now.map === map) { void this.loadLevel(map); return; } // not a model: back to the one before
    if (now.kind === 'shown' && now.level.name === file.name) try { await storeModel(map, buf); } catch { /* storage full: still shown */ }
  }

  /** Reads a level and shows it, spread over many frames (slices.ts), so the screen does not stand still for a second
   * or more. */
  private async parseModel(buf: ArrayBuffer, name: string, map: string, gone: () => boolean): Promise<void> {
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    if (gone()) { drop(gltf.scene); return; }
    const root = gltf.scene;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (gltf.parser as any)?.json ?? {};
    const gen = json.asset?.generator || '';
    if (/heat3d/iu.test(gen)) {
      // heat3d-r6-maps writes the replay's (x, y, z) as (x, z, y): swap back
      root.matrixAutoUpdate = false;
      root.matrix.set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
    } else {
      // r6-maps writes ordinary glTF (Y up): the replay's (x, y, z) as (x, z, -y)
      root.rotation.x = Math.PI / 2;
    }
    const r6 = json.asset?.extras?.r6maps;
    const pictures = await picturesOf(gltf.parser, r6?.pictures, this.renderer).catch(() => null);
    let hatches = false;
    root.traverse((o) => { if (/breakablehatch/u.test(`${o.name}`.toLowerCase().replace(/[^a-z]/gu, ''))) hatches = true; });
    const hide: THREE.Object3D[] = [], meshes: LevelMesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const part = partOf(o, hatches);
      if (part === 'decor') { hide.push(o); return; } // paintings, posters, mirrors: they only hide the walls
      // Destructible floors are steel joists on an untextured plate; the boards over them, where players stand,
      // are made by the game like a soft wall's plaster. The plate's top lifted 8 cm stands for them (Kafe 3F:
      // plate 8.71 m, joist tops 8.75 m, feet 8.80 m). glTF is Y up, so up is +y here.
      if (part === 'plate' && /ground/u.test(o.name.toLowerCase())) o.position.y += PLATE_LIFT;
      if (m.geometry.index) meshes.push({ m, part, bursts: /breakableobject(\d{6,})/u.exec(`${o.name} ${o.parent?.name}`)?.[1] ?? '' }); // (names without their colons)
    });
    for (const o of hide) o.removeFromParent();
    const panels: Panel[] = r6?.panels || [];
    root.updateMatrixWorld(true);
    const made = await spread(this.prepare(root, meshes, panels, pictures, r6?.format ?? 0), gone);
    drop(root);
    if (!made) { pictures?.texture?.dispose(); return; }
    const { level, parts } = made;
    // the graphics driver gets the shaders ready on its own: meanwhile, what rays and floors need
    const ready = this.lookPass.compile(this.renderer, level, this.camera, this.scene).catch(() => {});
    const flats = await spread(flatsOf(parts), gone), grid = await spread(this.gridOf(parts, panels), gone);
    await ready;
    const objects = new Set<string>((r6?.objects || []).map(String)), inputs: Record<string, Input> = r6?.inputs || {};
    const sheets = new Map<string, number[]>((r6?.sheets || []).map((x: { entity: string; normal: number[] }) => [String(x.entity), x.normal]));
    const of = this.round;
    if (of) await spread(buildCuts({ S: of, hasModel: true, panels: panels.map(plastered), objects, sheets, inputs, fortify: this.fortify.map((f) => f.g) }, this.U), gone);
    if (gone() || !flats || !grid) { clear(level); pictures?.texture?.dispose(); return; }
    if (pictures?.texture) level.userData.pictures = pictures.texture;
    const shown: Level = { name, scene: level, grid, flats, panels, objects, sheets, inputs, bombs: r6?.bombs || [] };
    this.level.to({ kind: 'shown', map, level: shown });
    this.levelChanged(of);
    this.frame(); // what stood in for the level goes: the round's holes were dark panels over it until the next change
    (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200)))(() => { if (this.model === shown) this.fitBarricades(); }, { timeout: 2000 });
  }

  /** The level to draw, from the file's meshes: flat colours, one material per part (the levels carry no normals). */
  private* prepare(root: THREE.Object3D, meshes: LevelMesh[], panels: Panel[], pictures: Pictures | null, format: number): Steps<{ level: THREE.Group; parts: Part[] }> {
    const raw = yield* levelParts(root); // one for each of `meshes`, in order
    yield* markRaised(panels, raw, format);
    const kinds = new Map<string, { part: string; own: boolean; skinned: boolean; blocks: Block[]; holed: boolean; bursts: string }>();
    const add = (b: Block | null, part: string, own: boolean, skinned: boolean, holed: boolean, bursts: string) => {
      if (!b) return;
      const key = `${part} ${own} ${skinned} ${holed} ${bursts}`;
      if (!kinds.has(key)) kinds.set(key, { part, own, skinned, holed, bursts, blocks: [] });
      kinds.get(key)!.blocks.push(b);
    };
    for (const [i, { m, part, bursts }] of meshes.entries()) {
      yield;
      const a = m.geometry.attributes, own = !!a.color, skinned = own && !!a._tex;
      if (skinned) {
        const f = flatten(m.geometry, pictures), b: Block = { ...raw[i], color: f.color, tex: f.tex };
        if (f.tex) { add(half(b, f.holed, false), part, own, true, false, bursts); yield; add(half(b, f.holed, true), part, own, true, true, bursts); }
        else add(b, part, own, true, false, bursts);
      } else add({ ...raw[i], color: own ? liftColors(m.geometry) : null, tex: null }, part, own, false, false, bursts);
    }
    const level = new THREE.Group(), parts: Part[] = [];
    for (const k of kinds.values()) {
      const { part, geometries } = yield* pieces(k.blocks);
      const mat = levelMaterial(k.part, this.clipPlanes, this.U, k.own, k.skinned ? { shapes: k.holed ? pictures!.texture : null } : null);
      parts.push(part);
      for (const g of geometries) {
        const x = new THREE.Mesh(g, mat);
        x.name = k.part;
        if (k.bursts) x.userData.bursts = k.bursts;
        if (k.part === 'window') x.renderOrder = 5; // glass after the solid level
        level.add(x);
      }
    }
    yield;
    const walls = panelSurfaces(panels.map(plastered), this.clipPlanes, this.U, pictures);
    level.add(walls);
    level.updateMatrixWorld(true);
    level.traverse((o) => { o.matrixAutoUpdate = false; });
    parts.push(...yield* levelParts(walls));
    return { level, parts };
  }

  /** Fits the scene to the level now on show, or to none. `cutsOf`: the round whose cuts were worked out with it. */
  private levelChanged(cutsOf: RoundState | null = null) {
    const m = this.model, S = this.host.state().S;
    for (const o of this.mapGroup.children) (o.userData.pictures as THREE.Texture | undefined)?.dispose();
    clear(this.mapGroup);
    if (m) this.mapGroup.add(m.scene);
    this.through = null; // found again in the new level
    this.levelFloorZ = m && S ? levelFloors(S, m.flats, this.floorZ) : null;
    const slabs = this.panels.filter(isSlab).slice(0, 128);
    slabs.forEach((pn, i) => { this.U.uSlabs.value[2 * i].set(pn.min[0], pn.min[1], pn.min[2], 0); this.U.uSlabs.value[2 * i + 1].set(pn.max[0], pn.max[1], pn.max[2], 0); });
    this.U.uSlabCount.value = slabs.length;
    this.bursts = [];
    m?.scene.traverse((obj) => { if (obj.userData.bursts) this.bursts.push({ obj, id: obj.userData.bursts }); });
    this.applyFloors();
    this.fitFortify();
    this.placeBombs();
    this.fitGates();
    this.fitPads();
    this.rebuildCuts(cutsOf);
    this.dirty = true;
    this.emitUi(this.droneInfo(null));
  }

  private gridOf(parts: Part[], panels: Panel[]): Steps<Grid> {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const pn of panels) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pn.min[k]); hi[k] = Math.max(hi[k], pn.max[k]); }
    return buildGrid(parts, panels.length ? [lo, hi] : null);
  }

  private rebuildCuts(ready: RoundState | null = null) {
    const S = this.round;
    if (!S) return;
    const m = this.model; // (`ready`: worked out while the level loaded)
    if (ready !== S) atOnce(buildCuts({ S, hasModel: !!m, panels: this.panels.map(plastered), objects: m?.objects ?? new Set(), sheets: m?.sheets ?? new Map(), inputs: m?.inputs ?? {}, fortify: this.fortify.map((f) => f.g) }, this.U));
    this.breakBoards();
    this.dirty = true;
  }

  /** Distance along a unit ray to the first level triangle below the cut (null: none within far). Calls with a
   * `cache` name are reused for 60 ms, which is plenty for camera and aim checks during playback. */
  private rayLevel(o: THREE.Vector3, d: THREE.Vector3, far: number, cache: string | null): number | null {
    const grid = this.grid;
    if (!grid) return null;
    const now = performance.now();
    if (cache) {
      const c = this.rayCache.get(cache);
      if (c && now - c.at < 60 && c.o.distanceToSquared(o) < 0.01 && c.d.dot(d) > 0.9995) return c.dist;
    }
    const dist = walkGrid(o, d, far, grid, this.levelClip());
    if (cache) this.rayCache.set(cache, { at: now, o: o.clone(), d: d.clone(), dist });
    return dist;
  }
}

// ---------- helpers ----------

/** What is read from a level's file (r6-maps). */
type Level = {
  name: string; scene: THREE.Object3D; grid: Grid; flats: Flats;
  panels: Panel[];                 // breakable wall and floor panels
  objects: Set<string>;            // ids of breakable furniture and decor
  sheets: Map<string, number[]>;   // the way each surface the game makes faces, by its id (format 16)
  inputs: Record<string, Input>;   // the game's destruction inputs by id
  bombs: number[][];               // where the bombs stand, two for each site: position and heading (format 17)
};
const NO_PANELS: Panel[] = [];
const drop = (root: THREE.Object3D) => root.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); });

function clear(group: THREE.Object3D) {
  for (const o of [...group.children]) {
    group.remove(o);
    o.traverse((x) => {
      const m = x as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) for (const mat of ([] as THREE.Material[]).concat(m.material)) { if (!mat || !mat.dispose) continue; const mm = mat as THREE.MeshBasicMaterial; if (mm.map) mm.map.dispose(); mat.dispose(); }
    });
  }
}

/** A small disc in its owner's colour on two wheels, with a nose where its camera faces (+X). */
function makeDrone(color: string, clippingPlanes: THREE.Plane[]) {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color), clippingPlanes });
  const dark = new THREE.MeshLambertMaterial({ color: 0x22262b, clippingPlanes });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 16), mat);
  body.rotation.x = Math.PI / 2; // axis along z
  body.position.z = 0.02;
  for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 16), dark);
    wheel.position.set(0, side * 0.12, 0.0);
    group.add(wheel);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, clippingPlanes }));
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(0.12, 0, 0.03);
  group.add(body, nose);
  return group;
}

/** A Surya Gate's projector, and the colour of its lasers. */
const SURYA = 'BDCE5F3C', LASER = 0xffb340;

/** The two bombs of the site being played. A site's stand on one floor, so of every bomb with its nearest neighbour
 * there, the pair nearest to the middle of the defenders' first positions (a floor up or down counts as 12 m more). */
function siteBombs(S: RoundState, bombs: number[][]): number[][] {
  const from = S.players.filter((p) => p.team === 'Defense' && p.samples.length).map((p) => p.samples[0]);
  if (!from.length) return [];
  const mid = (k: 'x' | 'y' | 'z') => from.map((s) => s[k]).sort((a, b) => a - b)[Math.floor(from.length / 2)];
  const [x, y, z] = [mid('x'), mid('y'), mid('z')];
  const off = (b: number[]) => Math.hypot(b[0] - x, b[1] - y) + 3 * Math.abs(b[2] - z);
  let best: number[][] = [], least = Infinity;
  for (const [i, a] of bombs.entries()) for (const b of bombs.slice(i + 1)) {
    const apart = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (Math.abs(a[2] - b[2]) > 1.5 || apart < 2) continue; // (maps list some bombs twice)
    const d = off(a) + off(b) + apart;
    if (d < least) [best, least] = [[a, b], d];
  }
  return best;
}

function aimDir(s: At) {
  const yaw = (s.aimYaw * Math.PI) / 180, pitch = ((s.aimPitch || 0) * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch));
}

/** Extrudes the floor plan's wall lines (its darkest pixels) into blocks: a model of the building made only from the
 * floor plan. Runs of dark cells merge into rectangles. */
function buildWalls(f: Floor, img: HTMLImageElement, toWorld: (u: number, v: number) => [number, number], z0: number, height: number, clippingPlanes: THREE.Plane[]) {
  const m = f.matrix;
  const ppm = Math.hypot(m[0][0], m[1][0]);
  if (!ppm) return null;
  const cell = ppm * WALL_CELL; // image px per cell
  const cw = Math.ceil(img.width / cell), ch = Math.ceil(img.height / cell);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true;
  g.drawImage(img, 0, 0, cw, ch);
  let data: Uint8ClampedArray;
  try { data = g.getImageData(0, 0, cw, ch).data; } catch { return null; } // an image without CORS
  const dark = new Uint8Array(cw * ch);
  for (let k = 0; k < cw * ch; k++) {
    const r = data[4 * k], gg = data[4 * k + 1], b = data[4 * k + 2], a = data[4 * k + 3];
    dark[k] = a > 128 && r < 70 && gg < 70 && b < 70 ? 1 : 0;
  }
  // rectangles: runs along x, then stack identical runs along y
  const rects: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const open = new Map<string, { x0: number; x1: number; y0: number; y1: number }>(); // "x0,x1" -> rect still growing
  for (let y = 0; y < ch; y++) {
    const seen = new Set<string>();
    let x = 0;
    while (x < cw) {
      if (!dark[y * cw + x]) { x++; continue; }
      const x0 = x;
      while (x < cw && dark[y * cw + x]) x++;
      const key = `${x0},${x}`;
      seen.add(key);
      const r = open.get(key);
      if (r) r.y1 = y + 1; else open.set(key, { x0, x1: x, y0: y, y1: y + 1 });
    }
    for (const [key, r] of open) if (!seen.has(key)) { rects.push(r); open.delete(key); }
  }
  rects.push(...open.values());
  const keepRects = rects.filter((r) => (r.x1 - r.x0) * (r.y1 - r.y0) >= 2); // drop single specks (text, icons)
  if (!keepRects.length) return null;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0.5, 0.5, 0.5);
  const mat = new THREE.MeshLambertMaterial({ color: 0x59616c, clippingPlanes });
  const mesh = new THREE.InstancedMesh(geo, mat, keepRects.length);
  const [ox, oy] = toWorld(0, 0);
  const [ax, ay] = toWorld(cell, 0);
  const [bx, by] = toWorld(0, cell);
  const ex = new THREE.Vector3(ax - ox, ay - oy, 0), ey = new THREE.Vector3(bx - ox, by - oy, 0);
  const mtx = new THREE.Matrix4(), ez = new THREE.Vector3(0, 0, height);
  keepRects.forEach((r, k) => {
    const u = ex.clone().multiplyScalar(r.x1 - r.x0), v = ey.clone().multiplyScalar(r.y1 - r.y0);
    mtx.makeBasis(u, v, ez).setPosition(ox + ex.x * r.x0 + ey.x * r.y0, oy + ex.y * r.x0 + ey.y * r.y0, z0 - 0.02);
    mesh.setMatrixAt(k, mtx);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------- levels picked from disk, kept in this window (IndexedDB) ----------

const DB = 'r6replay-levels';
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('levels');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function storeModel(map: string, buf: ArrayBuffer) {
  const d = await db();
  await new Promise<void>((res, rej) => { const tx = d.transaction('levels', 'readwrite'); tx.objectStore('levels').put(buf, map); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
async function storedModel(map: string): Promise<ArrayBuffer | null> {
  try {
    const d = await db();
    return await new Promise((res) => { const req = d.transaction('levels').objectStore('levels').get(map); req.onsuccess = () => res((req.result as ArrayBuffer) || null); req.onerror = () => res(null); });
  } catch { return null; }
}
