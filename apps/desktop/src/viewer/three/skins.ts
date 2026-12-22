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
/** The look every level material draws in (looks.ts), shared so a change needs no new materials. */
export const LOOK = { value: 0 };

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
    sh.uniforms.uLook = LOOK;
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
uniform int uLook;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
// (leaves and grass keep their own strength: pushed further they turn neon)
vec3 sat(vec3 c, float k) { float green = smoothstep(0.0, 0.05, c.g - max(c.r * 0.86, c.b * 1.1)); return max(mix(vec3(lum(c)), c, mix(k, min(k, 0.7), green)), 0.0); }
void main() {`)
      // (the level's rooms are lit by lamps it does not have, so everything moves up a little into the lighter range)
      .replace('#include <color_fragment>', `
  vec3 skin = vColor.rgb;
${pictures ? `  vec4 picture = texture(uPictures, vec3(vSkinUv, min(vSkin.x, ${NO_LAYER - 1}.0)));
  if (vSkin.x < ${NO_LAYER}.0) {
    if (picture.a * vColor.a < 0.5) discard; // signs, leaves, cracks: drawn only where their picture is
    uint q = uint(vSkin.y + 0.5);
    vec3 paint = vec3(float(q >> 11u) / 31.0, float((q >> 5u) & 63u) / 63.0, float(q & 31u) / 31.0);
    vec2 gx = dFdx(vSkinUv) * 256.0, gy = dFdy(vSkinUv) * 256.0; float level = 0.5 * log2(max(dot(gx, gx), dot(gy, gy)) + 1e-6);
    vec3 tint = pow(paint, vec3(2.2)) * 2.0;
    skin = min(picture.rgb / max(picture.a, 0.5) * tint, vec3(1.0));
    if (uLook > 0) {
      vec4 mid = textureLod(uPictures, vec3(vSkinUv, vSkin.x), 8.0);
      if (mid.a < 0.5) mid = textureLod(uPictures, vec3(vSkinUv, vSkin.x), 5.0); // a picture that is mostly holes (leaves, papers)
      if (mid.a < 0.5) mid = picture;
      vec3 mean = min(mid.rgb / max(mid.a, 0.3) * tint, vec3(1.0));
      if (uLook == 2) { // three tones of the surface's own colour, from the big shapes of its picture
        float want = max(level, 3.0);
        vec4 big = textureLod(uPictures, vec3(vSkinUv, vSkin.x), want);
        if (big.a < 0.5) big = mid;
        vec3 b = min(big.rgb / max(big.a, 0.5) * tint, vec3(1.0));
        float r = pow(lum(b) / max(lum(mean), 0.003), 0.45);
        float fade = 1.0 - smoothstep(3.0, 5.5, want);
        float soft = 0.03 + 0.04 * want;
        float tone = mix(0.70, 1.0, smoothstep(0.86 - soft, 0.86 + soft, r)); tone = mix(tone, 1.32, smoothstep(1.12 - soft, 1.12 + soft, r));
        // strong colours in a picture (flags, paintings, carpets) keep their own hue
        vec3 hue = b / max(lum(b), 0.01), mh = mean / max(lum(mean), 0.01);
        float own = smoothstep(0.35, 0.8, distance(normalize(hue), normalize(mh)) * 2.5);
        skin = mix(sat(mean, 1.3) * mix(1.0, tone, fade), sat(b, 1.25), own * 0.85);
      } else skin = sat(mean, uLook == 3 ? 1.25 : 1.45);
    }
  }
  if (uLook > 0) skin = max(skin, vec3(0.0));
  if (uLook == 1 || uLook == 3) { // fewer lightnesses, so neighbours that nearly match become one
    float l = pow(lum(skin), 0.4545), q = (floor(l * 9.0) + 0.5) / 9.0; skin *= pow(q / max(l, 0.02), 2.2);
  }
  if (uLook == 4) {
    vec3 clay = pow(vec3(0.80, 0.78, 0.74), vec3(2.2)); float l = pow(lum(skin), 0.4545);
    skin = mix(clay * mix(0.55, 1.05, l), sat(skin, 1.6), 0.22);
    ${line ? 'skin = mix(skin, uLine * 0.9, 0.42);' : ''}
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
