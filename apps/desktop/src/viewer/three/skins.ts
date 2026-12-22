// What the level's surfaces wear: the game's own pictures and paint (r6-maps format 15), drawn by a small addition to
// the level's materials. Every picture is a layer of one compressed texture, so a whole map takes one texture and the
// file's bytes go to the graphics card as they are.
//
// Each vertex carries `_tex`: u and v as half floats, the picture's layer (65535: none, its colour is all there is)
// and the paint in 5, 6 and 5 bits. Paint of 0.73 leaves a picture as it is.
import * as THREE from 'three';

export type Skin = { layer: number | null; paint: number[]; color: number[]; repeats: number[] };
type Pictures = { view: number; count: number; size: number; levels: number; format: string };

export const NO_LAYER = 65535;

/** The level's pictures as one texture; null when it has none or the graphics card cannot read them (then every
 * surface shows its average colour). */
export async function picturesOf(parser: { getDependency(type: string, index: number): Promise<unknown> }, info: Pictures | undefined, gl: THREE.WebGLRenderer): Promise<THREE.CompressedArrayTexture | null> {
  if (!info || info.format !== 'bc1' || !info.count) return null;
  const ctx = gl.getContext() as WebGL2RenderingContext;
  if (!gl.extensions.has('WEBGL_compressed_texture_s3tc') || !gl.extensions.has('WEBGL_compressed_texture_s3tc_srgb')) return null;
  if (info.count > ctx.getParameter(ctx.MAX_ARRAY_TEXTURE_LAYERS)) return null;
  const buf = await parser.getDependency('bufferView', info.view) as ArrayBuffer;
  const mips: { data: Uint8Array; width: number; height: number }[] = [];
  let at = 0;
  for (let k = 0; k < info.levels; k++) {
    const s = Math.max(1, info.size >> k), bytes = Math.max(1, Math.ceil(s / 4)) ** 2 * 8 * info.count;
    mips.push({ data: new Uint8Array(buf, at, bytes), width: s, height: s });
    at += bytes;
  }
  const t = new THREE.CompressedArrayTexture(mips as unknown as THREE.CompressedTextureMipmap[], info.size, info.size, info.count, THREE.RGBA_S3TC_DXT1_Format, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
  t.needsUpdate = true;
  return t;
}

/** Paint as `_tex` holds it. */
export const packPaint = ([r, g, b]: number[]) => (Math.round((r / 255) * 31) << 11) | (Math.round((g / 255) * 63) << 5) | Math.round((b / 255) * 31);

/** Adds the pictures to a material (after cutMaterial). `edges`: the geometry also carries `_edge`, how far each corner
 * is from the panel's four sides in metres (negative: no line), and wears an outline there. */
export function wearSkins(mat: THREE.Material, pictures: THREE.CompressedArrayTexture | null, edges: THREE.ColorRepresentation | null = null) {
  const before = mat.onBeforeCompile.bind(mat), key = mat.customProgramCacheKey.bind(mat);
  const line = edges === null ? null : new THREE.Color(edges);
  mat.onBeforeCompile = (sh, gl) => {
    before(sh, gl);
    if (pictures) sh.uniforms.uPictures = { value: pictures };
    if (line) sh.uniforms.uLine = { value: line };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', `attribute vec4 _tex; varying highp vec2 vSkinUv; flat varying highp vec2 vSkin;
${line ? 'attribute vec4 _edge; varying vec4 vEdge;' : ''}
void main() {
  vSkinUv = unpackHalf2x16(uint(_tex.x + 0.5) | (uint(_tex.y + 0.5) << 16u));
  vSkin = _tex.zw;
${line ? '  vEdge = _edge;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `varying highp vec2 vSkinUv; flat varying highp vec2 vSkin;
${pictures ? 'uniform mediump sampler2DArray uPictures;' : ''}
${line ? 'uniform vec3 uLine; varying vec4 vEdge;' : ''}
void main() {`)
      // (the level's rooms are lit by lamps it does not have, so everything moves up a little into the lighter range)
      .replace('#include <color_fragment>', `
  vec3 skin = vColor.rgb;
${pictures ? `  vec4 picture = texture(uPictures, vec3(vSkinUv, min(vSkin.x, ${NO_LAYER - 1}.0)));
  if (vSkin.x < ${NO_LAYER}.0) {
    if (picture.a * vColor.a < 0.5) discard; // signs, leaves, cracks: drawn only where their picture is
    uint q = uint(vSkin.y + 0.5);
    vec3 paint = vec3(float(q >> 11u) / 31.0, float((q >> 5u) & 63u) / 63.0, float(q & 31u) / 31.0);
    skin = min(picture.rgb / max(picture.a, 0.5) * pow(paint, vec3(2.2)) * 2.0, vec3(1.0));
  }` : ''}
  skin = pow(0.1 + 0.88 * pow(skin, vec3(1.0 / 2.2)), vec3(2.2));
${line ? `  float edge = min(min(vEdge.x, vEdge.y), min(vEdge.z, vEdge.w));
  float px = max(length(vec2(dFdx(edge), dFdy(edge))), 1e-5), wide = max(0.022, 1.3 * px);
  float onLine = vEdge.x < -0.5 ? 0.0 : 1.0 - smoothstep(wide - px, wide, edge);
  skin = mix(skin, uLine, onLine * 0.9);` : ''}
  diffuseColor.rgb *= skin;`);
  };
  mat.customProgramCacheKey = () => `${key()}|skin${pictures ? 1 : 0}${line ? 'e' : ''}`;
}

/** One corner's `_tex` at (u, v) metres on a surface. */
export function texAt(s: Skin | null | undefined, u: number, v: number): [number, number, number, number] {
  if (!s || s.layer === null || s.layer === undefined) return [0, 0, NO_LAYER, 0];
  return [THREE.DataUtils.toHalfFloat(u * s.repeats[0]), THREE.DataUtils.toHalfFloat(v * s.repeats[1]), s.layer, packPaint(s.paint)];
}
