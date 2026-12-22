// What the level's surfaces wear. The level is drawn flat: each surface in the one colour its picture averages to, pushed
// a little and put on a few steps of lightness, so that it reads at a glance and does not pass for the game. That colour
// is worked out once, when the level loads, and stored in its corners; a picture itself is only needed for the shape of
// what has holes (signs, leaves, cracks), so only those go to the graphics card.
//
// Each vertex carries `_tex` (r6-maps format 15): u and v as half floats, the picture's layer (65535: none, its colour is
// all there is) and the paint in 5, 6 and 5 bits. Paint of 0.73 leaves a picture as it is.
import * as THREE from 'three';

export type Skin = { layer: number | null; paint: number[]; color: number[]; repeats: number[] };
export type PicturesInfo = { view: number; count: number; size: number; levels: number; format: string };

export const NO_LAYER = 65535;

/** The level's pictures: each one's average colour (linear), and those with holes as a texture. */
export type Pictures = { mean: Float32Array; holes: Map<number, number>; texture: THREE.CompressedArrayTexture | null };

const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
/** Adds a 4 by 4 block's texels to a sum: linear colour, and how many are there. */
function blockMean(d: Uint8Array, at: number, texels: number, sum: number[]) {
  const c0 = d[at] | (d[at + 1] << 8), c1 = d[at + 2] | (d[at + 3] << 8), thin = c0 <= c1;
  const rgb = [c0, c1].map((c) => [((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31]);
  for (let i = 0; i < texels; i++) {
    const k = (d[at + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3;
    if (thin && k === 3) continue; // a hole
    const w = k === 0 ? 1 : k === 1 ? 0 : thin ? 0.5 : k === 2 ? 2 / 3 : 1 / 3;
    for (let q = 0; q < 3; q++) sum[q] += linear[Math.round(rgb[0][q] * w + rgb[1][q] * (1 - w))];
    sum[3]++;
  }
}

/** Reads the level's pictures; null when it has none. */
export async function picturesOf(parser: { getDependency(type: string, index: number): Promise<unknown> }, info: PicturesInfo | undefined, gl: THREE.WebGLRenderer): Promise<Pictures | null> {
  if (!info || info.format !== 'bc1' || !info.count) return null;
  const buf = new Uint8Array(await parser.getDependency('bufferView', info.view) as ArrayBuffer);
  const mips: { at: number; bytes: number; size: number }[] = []; // bytes: of one picture
  let end = 0;
  for (let k = 0; k < info.levels; k++) {
    const size = Math.max(1, info.size >> k), bytes = Math.max(1, Math.ceil(size / 4)) ** 2 * 8;
    mips.push({ at: end, bytes, size });
    end += bytes * info.count;
  }
  const small = mips.find((m) => m.size <= 32) ?? mips[mips.length - 1];
  const mean = new Float32Array(info.count * 3), holes = new Map<number, number>();
  for (let n = 0; n < info.count; n++) {
    const sum = [0, 0, 0, 0], start = small.at + n * small.bytes;
    for (let b = 0; b < small.bytes; b += 8) blockMean(buf, start + b, 16, sum);
    for (let q = 0; q < 3; q++) mean[n * 3 + q] = sum[3] ? sum[q] / sum[3] : 0;
    if (sum[3] < small.bytes * 2) holes.set(n, holes.size);
  }
  return { mean, holes, texture: shapes(buf, mips, holes, info, gl) };
}

/** The pictures with holes as one compressed texture (null when the graphics card cannot read them: they show whole). */
function shapes(buf: Uint8Array, mips: { at: number; bytes: number; size: number }[], holes: Map<number, number>, info: PicturesInfo, gl: THREE.WebGLRenderer) {
  const ctx = gl.getContext() as WebGL2RenderingContext;
  if (!holes.size || !gl.extensions.has('WEBGL_compressed_texture_s3tc') || holes.size > ctx.getParameter(ctx.MAX_ARRAY_TEXTURE_LAYERS)) return null;
  const data = mips.map((m) => {
    const d = new Uint8Array(m.bytes * holes.size);
    for (const [from, to] of holes) d.set(buf.subarray(m.at + from * m.bytes, m.at + (from + 1) * m.bytes), to * m.bytes);
    return { data: d, width: m.size, height: m.size };
  });
  const t = new THREE.CompressedArrayTexture(data as unknown as THREE.CompressedTextureMipmap[], info.size, info.size, holes.size, THREE.RGBA_S3TC_DXT1_Format, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
  t.needsUpdate = true;
  return t;
}

const lum = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
/** A surface's flat colour as its corners hold it (the shader raises it to 2.2). `c`: linear. */
function flat(c: number[], push: boolean): [number, number, number] {
  if (push) { // stronger colours; leaves and grass keep their own strength: pushed further they turn neon
    const g = Math.min(1, Math.max(0, (c[1] - Math.max(c[0] * 0.86, c[2] * 1.1)) / 0.05)), k = 1.45 + (0.7 - 1.45) * (g * g * (3 - 2 * g)), l = lum(c);
    c = c.map((v) => Math.max(0, l + (v - l) * k));
  }
  // fewer lightnesses, so neighbours that nearly match become one
  const l = lum(c) ** 0.4545, step = (((Math.floor(l * 9) + 0.5) / 9) / Math.max(l, 0.02)) ** 2.2;
  // (the level's rooms are lit by lamps it does not have, so everything moves up a little into the lighter range)
  return c.map((v) => Math.round(255 * Math.min(1, 0.1 + 0.88 * (v * step) ** (1 / 2.2)))) as [number, number, number];
}
const unpack = (q: number) => [(q >> 11) / 31, ((q >> 5) & 63) / 63, (q & 31) / 31].map((v) => v ** 2.2 * 2);
const worn = (P: Pictures, layer: number, paint: number) => { const t = unpack(paint); return flat([0, 1, 2].map((k) => Math.min(1, P.mean[layer * 3 + k] * t[k])), true); };

/** Paint as `_tex` holds it. */
const packPaint = ([r, g, b]: number[]) => (Math.round((r / 255) * 31) << 11) | (Math.round((g / 255) * 63) << 5) | Math.round((b / 255) * 31);
/** The flat colour of a wall's or floor's side. */
export function skinColor(s: Skin, P: Pictures | null): [number, number, number] {
  if (P && s.layer !== null && s.layer !== undefined) return worn(P, s.layer, packPaint(s.paint));
  return flat(s.color.map((v) => (v / 255) ** 2.2), false);
}

/** An attribute's own numbers, how far apart its corners are in them, and where the first starts. */
function numbers(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): [ArrayLike<number>, number, number] {
  return (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? [a.array, (a as THREE.InterleavedBufferAttribute).data.stride, (a as THREE.InterleavedBufferAttribute).offset] : [a.array, a.itemSize, 0];
}

/** A level mesh's corners in their flat colours, and which of them wear a picture with holes (`tex`: where on it; null: none do). */
export function flatten(g: THREE.BufferGeometry, P: Pictures | null): { color: Uint8Array; tex: Uint16Array | null; holed: Uint8Array } {
  const n = g.attributes._tex.count, [tex, ts, t0] = numbers(g.attributes._tex), [color, cs, c0] = numbers(g.attributes.color);
  const out = new Uint8Array(n * 4), holed = new Uint8Array(n), on = new Uint16Array(n * 4), done = new Map<number, [number, number, number]>();
  let any = false, last = NaN, c: [number, number, number] = [0, 0, 0]; // (a surface's corners follow each other)
  for (let i = 0; i < n; i++) {
    const t = i * ts + t0, q = i * cs + c0, layer = tex[t + 2], paint = tex[t + 3], has = layer !== NO_LAYER && !!P;
    const key = has ? layer * 65536 + paint : -1 - (color[q] * 65536 + color[q + 1] * 256 + color[q + 2]);
    if (key !== last) {
      last = key;
      const known = done.get(key);
      if (known) c = known; else done.set(key, (c = has ? worn(P, layer, paint) : flat([color[q] / 255, color[q + 1] / 255, color[q + 2] / 255], false)));
    }
    const o = i * 4;
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
    const at = has && P.texture ? P.holes.get(layer) : undefined;
    if (at === undefined) continue;
    any = true;
    holed[i] = 1;
    on[o] = tex[t]; on[o + 1] = tex[t + 1]; on[o + 2] = at;
  }
  return { color: out, tex: any ? on : null, holed };
}

/** Draws a material in its corners' flat colours (after cutMaterial). `shapes`: only where the corner's picture is.
 * `edges`: the geometry also carries `_edge`, how far each corner is from the panel's four sides in metres (negative: no
 * line), and wears an outline there. */
export function wearFlat(mat: THREE.Material, shapes: THREE.CompressedArrayTexture | null = null, edges: THREE.ColorRepresentation | null = null) {
  const before = mat.onBeforeCompile.bind(mat), key = mat.customProgramCacheKey.bind(mat);
  const line = edges === null ? null : new THREE.Color(edges);
  mat.onBeforeCompile = (sh, gl) => {
    before(sh, gl);
    if (shapes) sh.uniforms.uShapes = { value: shapes };
    if (line) sh.uniforms.uLine = { value: line };
    sh.vertexShader = sh.vertexShader.replace('void main() {', `
${shapes ? 'attribute vec4 _tex; varying highp vec2 vShapeUv; flat varying highp float vShape;' : ''}
${line ? 'attribute vec4 _edge; varying vec4 vEdge;' : ''}
void main() {
${shapes ? '  vShapeUv = unpackHalf2x16(uint(_tex.x + 0.5) | (uint(_tex.y + 0.5) << 16u)); vShape = _tex.z;' : ''}
${line ? '  vEdge = _edge;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `
${shapes ? 'uniform mediump sampler2DArray uShapes; varying highp vec2 vShapeUv; flat varying highp float vShape;' : ''}
${line ? 'uniform vec3 uLine; varying vec4 vEdge;' : ''}
void main() {`)
      .replace('#include <color_fragment>', `
${shapes ? '  if (texture(uShapes, vec3(vShapeUv, vShape)).a < 0.5) discard; // signs, leaves, cracks: only where their picture is' : ''}
  vec3 skin = pow(vColor.rgb, vec3(2.2));
${line ? `  float edge = min(min(vEdge.x, vEdge.y), min(vEdge.z, vEdge.w));
  float px = max(length(vec2(dFdx(edge), dFdy(edge))), 1e-5), wide = max(0.022, 1.3 * px);
  float onLine = vEdge.x < -0.5 ? 0.0 : 1.0 - smoothstep(wide - px, wide, edge);
  skin = mix(skin, uLine, onLine * 0.9);` : ''}
  diffuseColor.rgb *= skin;`);
  };
  mat.customProgramCacheKey = () => `${key()}|flat${shapes ? 's' : ''}${line ? 'e' : ''}`;
}
