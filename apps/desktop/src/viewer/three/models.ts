// The game's own models of what operators place: `Gadgets.glb`, built from the user's own install beside the levels
// (r6-maps, gadgets.rs). A replay gives each object's `asset`, and the file says which model that is.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Model = { solid: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; hull: THREE.BufferGeometry };

/** Barbed wire's base asset has no model of its own; Kapkan's is the same coil. */
const SAME: Record<string, string> = { A4F06DF2: 'D06C8DF6' };
/** The bomb: part of the maps rather than an item, so it has no number of its own. */
export const BOMB = '00000000';
const GLASS_ALPHA = 0.6;

export class GadgetModels {
  private made = new Map<string, Model | null>();
  private constructor(private nodes: Map<string, THREE.Mesh[]>, private items: Record<string, string>) {}

  static load(buf: ArrayBuffer): Promise<GadgetModels> {
    return new Promise((resolve, reject) => new GLTFLoader().parse(buf, '', (gltf) => {
      const nodes = new Map<string, THREE.Mesh[]>();
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const name = String(m.userData.name ?? m.name).replace(/_\d+$/u, ''), l = nodes.get(name);
        if (l) l.push(m); else nodes.set(name, [m]);
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      resolve(new GadgetModels(nodes, (gltf.parser as any)?.json?.asset?.extras?.items ?? {}));
    }, reject));
  }

  /** A model made here rather than by the game, from its triangles, their colours and those its outline goes round. */
  static readonly made = (pos: number[], col: number[], hull: number[]): Model => ({ ...shape(pos, col, [], []), hull: shape(hull, hull, [], []).hull });

  /** The model of an asset, in the game's own frame (metres, Z up). */
  of(asset: string | undefined): Model | null {
    const id = asset && this.items[SAME[asset] ?? asset];
    if (!id) return null;
    let m = this.made.get(id);
    if (m === undefined) this.made.set(id, m = build(this.nodes.get(id) ?? []));
    return m;
  }
}

/** The same model without its wide panes facing z (a Black Mirror's, which are solid black in the game's file). */
export function withoutPanes(m: Model): Model {
  const at = m.solid.attributes.position, col = m.solid.attributes.color, pos: number[] = [], c: number[] = [];
  const [a, b, d] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < at.count; i += 3) {
    a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1).sub(a); d.fromBufferAttribute(at, i + 2).sub(a);
    if (Math.abs(b.x * d.y - b.y * d.x) / 2 > 0.04) continue;
    for (let k = i; k < i + 3; k++) { pos.push(at.getX(k), at.getY(k), at.getZ(k)); c.push(col.getX(k), col.getY(k), col.getZ(k)); }
  }
  return shape(pos, c, [], []);
}

function build(meshes: THREE.Mesh[]): Model | null {
  const pos: number[][] = [[], []], col: number[][] = [[], []];
  const p = new THREE.Vector3();
  for (const m of meshes) {
    const at = m.geometry.attributes.position, c = m.geometry.attributes.color, idx = m.geometry.index!;
    for (let i = 0; i < idx.count; i++) {
      const v = idx.getX(i), k = c.getW(idx.getX(i - (i % 3))) < GLASS_ALPHA ? 1 : 0;
      p.fromBufferAttribute(at, v).applyMatrix4(m.matrixWorld);
      pos[k].push(p.x, -p.z, p.y); // glTF is Y up
      col[k].push(c.getX(v), c.getY(v), c.getZ(v));
    }
  }
  if (!pos[0].length && !pos[1].length) return null;
  return shape(pos[0], col[0], pos[1], col[1]);
}

function shape(solid: number[], solidColors: number[], glass: number[], glassColors: number[]): Model {
  const geo = (pos: number[], col: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  };
  // the outline swells the whole shape, so its corners must be shared: no colours, one normal each
  const bare = new THREE.BufferGeometry();
  bare.setAttribute('position', new THREE.Float32BufferAttribute(solid.concat(glass), 3));
  const hull = mergeVertices(bare, 1e-3);
  hull.computeVertexNormals();
  return { solid: geo(solid, solidColors), glass: glass.length ? geo(glass, glassColors) : null, hull };
}

/** How far a colour is lifted: the game's gear is near black, and the replay's rooms have no lamps to pick it out. */
const LIFT = 0.16;
const solidMaterial = (clippingPlanes: THREE.Plane[]) => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = pow(${LIFT} + ${(1 - LIFT).toFixed(2)} * pow(diffuseColor.rgb, vec3(1.0 / 2.2)), vec3(2.2));`);
  };
  m.customProgramCacheKey = () => 'gadget';
  return m;
};

/** An outline of the same width on screen at any distance: the shape swollen a little, seen from inside. `uPixel`: the
 * size of a pixel in the screen's own units, shared by every outline. */
export const outlineMaterial = (color: THREE.ColorRepresentation, clippingPlanes: THREE.Plane[], uPixel: { value: THREE.Vector2 }) => {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, clippingPlanes });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPixel = uPixel;
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'uniform vec2 uPixel;\nvoid main() {').replace('#include <project_vertex>', `#include <project_vertex>
  vec2 out2 = (projectionMatrix * vec4(normalMatrix * normal, 0.0)).xy;
  gl_Position.xy += normalize(out2 + vec2(1e-6)) * uPixel * gl_Position.w * 2.5;
  vec4 back = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 0.03, 0.0)); // 3 cm behind: no lines over its own folds
  gl_Position.z = back.z / back.w * gl_Position.w;`);
  };
  m.customProgramCacheKey = () => 'outline';
  return m;
};

/** A placed gadget: its model, and its outline in its owner's team colour (the child named `outline`). */
export function gadgetObject(model: Model, team: THREE.Color, clippingPlanes: THREE.Plane[], uPixel: { value: THREE.Vector2 }, glass = true): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(model.solid, solidMaterial(clippingPlanes)));
  if (model.glass && glass) {
    const pane = new THREE.Mesh(model.glass, new THREE.MeshLambertMaterial({ color: 0xa9d4ee, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, clippingPlanes }));
    pane.renderOrder = 6;
    g.add(pane);
  }
  const line = new THREE.Mesh(model.hull, outlineMaterial(team, clippingPlanes, uPixel));
  line.name = 'outline';
  g.add(line);
  return g;
}
