// The 3D level's look: the game's own pictures, or one of four simpler ones. The surfaces change in their material
// (skins.ts, by LOOK); this file draws the lines around shapes, over the finished frame.
import * as THREE from 'three';
import { LOOK } from './skins';

/** How strong the lines are, how wide, and whether they are one dark ink or a darker shade of what is under them. */
const LINES: Record<number, { strength: number; wide: number; ink: boolean }> = {
  1: { strength: 0.45, wide: 1, ink: false }, 2: { strength: 0.4, wide: 1, ink: false },
  3: { strength: 0.95, wide: 1.5, ink: true }, 4: { strength: 0.6, wide: 1, ink: true },
};
export const BACKDROP: Record<number, number> = { 0: 0x0b1118, 1: 0x12202a, 2: 0x151a24, 3: 0x1b1d1f, 4: 0x24272b };

export class LookPass {
  private target: THREE.WebGLRenderTarget | null = null;
  private size = new THREE.Vector2();
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { uColor: { value: null }, uDepth: { value: null }, uPx: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 100 }, uAngle: { value: 0.001 }, uStrength: { value: 0 }, uWide: { value: 1 }, uInk: { value: 0 } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    // One over the distance runs straight across any flat surface, so where it bends there is an edge or a corner. Many
    // bends close together are leaves or gravel: their lines fade.
    fragmentShader: `varying vec2 vAt;
uniform sampler2D uColor; uniform highp sampler2D uDepth; uniform vec2 uPx; uniform float uNear, uFar, uAngle, uStrength, uWide, uInk;
highp float w(vec2 q) { return mix(1.0 / uNear, 1.0 / uFar, texture2D(uDepth, q).x); }
float bend(vec2 q) {
  highp float c = w(q);
  vec2 x = vec2(uPx.x * uWide, 0.0), y = vec2(0.0, uPx.y * uWide);
  highp float a = abs(w(q + x) + w(q - x) - 2.0 * c), b = abs(w(q + y) + w(q - y) - 2.0 * c);
  return max(a, b) / (c * uAngle * uWide);
}
void main() {
  vec3 color = texture2D(uColor, vAt).rgb;
  float far = 1.0 / w(vAt), e = smoothstep(0.45, 1.1, bend(vAt));
  if (e > 0.01) {
    float busy = 0.0;
    for (int i = 0; i < 8; i++) { float t = float(i) * 0.785 + 0.3; busy += step(0.8, bend(vAt + vec2(cos(t), sin(t)) * uPx * (i % 2 == 0 ? 4.0 : 7.0))); }
    e *= 1.0 - 0.85 * smoothstep(3.0, 6.0, busy);
    e *= smoothstep(75.0, 22.0, far);
  }
  gl_FragColor = vec4(mix(color, mix(color * 0.12, vec3(0.006), uInk), e * uStrength), 1.0);
  #include <colorspace_fragment>
}`,
  });
  constructor() { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q); }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const line = LINES[LOOK.value];
    if (!line) { this.drop(); r.render(scene, camera); return; }
    r.getDrawingBufferSize(this.size);
    if (!this.target || this.target.width !== this.size.x || this.target.height !== this.size.y) {
      this.drop();
      this.target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, { samples: 4, type: THREE.HalfFloatType });
      this.target.depthTexture = new THREE.DepthTexture(this.size.x, this.size.y, THREE.FloatType);
    }
    const u = this.mat.uniforms;
    u.uColor.value = this.target.texture; u.uDepth.value = this.target.depthTexture; u.uPx.value.set(1 / this.size.x, 1 / this.size.y);
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uAngle.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / this.size.y;
    u.uStrength.value = line.strength; u.uInk.value = line.ink ? 1 : 0; u.uWide.value = line.wide * Math.max(1, r.getPixelRatio() * 0.75);
    r.setRenderTarget(this.target); r.render(scene, camera);
    r.setRenderTarget(null); r.render(this.scene, this.camera);
  }
  private drop() { this.target?.depthTexture?.dispose(); this.target?.dispose(); this.target = null; }
  dispose() { this.drop(); this.mat.dispose(); }
}
