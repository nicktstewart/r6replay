// The lines around shapes in the 3D level, drawn over the finished frame (its surfaces are flat colours: skins.ts), and
// how sharp the frame is drawn: fewer pixels while a graphics card cannot keep up.
import * as THREE from 'three';
import { Machine } from '../../machine';
import { PACE, type PaceState } from '../../states';

const LINE = { strength: 0.45, wide: 1 };
export const BACKDROP = 0x12202a;

/** Steps of sharpness (the share of the screen's pixels along each side) and of smoothing. */
const STEPS = [{ scale: 1, samples: 4 }, { scale: 0.85, samples: 4 }, { scale: 0.7, samples: 4 }, { scale: 0.6, samples: 2 }, { scale: 0.5, samples: 2 }];
const SLOW = 21, FRAMES = 40; // ms a frame may take (about 48 a second) before the next step; frames looked at each time

export class LookPass {
  private target: THREE.WebGLRenderTarget | null = null;
  private size = new THREE.Vector2();
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { uColor: { value: null }, uDepth: { value: null }, uPx: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 100 }, uAngle: { value: 0.001 }, uStrength: { value: LINE.strength }, uWide: { value: 1 } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    // One over the distance runs straight across any flat surface, so where it bends there is an edge or a corner. Many
    // bends close together are leaves or gravel: their lines fade.
    fragmentShader: `varying vec2 vAt;
uniform sampler2D uColor; uniform highp sampler2D uDepth; uniform vec2 uPx; uniform float uNear, uFar, uAngle, uStrength, uWide;
highp float w(vec2 q) { return mix(1.0 / uNear, 1.0 / uFar, texture2D(uDepth, q).x); }
float bend(vec2 q) {
  highp float c = w(q);
  vec2 x = vec2(uPx.x * uWide, 0.0), y = vec2(0.0, uPx.y * uWide);
  highp float a = abs(w(q + x) + w(q - x) - 2.0 * c), b = abs(w(q + y) + w(q - y) - 2.0 * c);
  return max(a, b) / (c * uAngle * uWide);
}
void main() {
  vec4 seen = texture2D(uColor, vAt); // a: how much shows through smoke (smoke.ts)
  vec3 color = seen.rgb;
  float far = 1.0 / w(vAt), e = smoothstep(0.45, 1.1, bend(vAt));
  if (e > 0.01) {
    float busy = 0.0;
    for (int i = 0; i < 8; i++) { float t = float(i) * 0.785 + 0.3; busy += step(0.8, bend(vAt + vec2(cos(t), sin(t)) * uPx * (i % 2 == 0 ? 4.0 : 7.0))); }
    e *= 1.0 - 0.85 * smoothstep(3.0, 6.0, busy);
    e *= smoothstep(75.0, 22.0, far);
  }
  gl_FragColor = vec4(mix(color, color * 0.12, e * uStrength * seen.a), 1.0);
  #include <colorspace_fragment>
}`,
  });
  constructor() { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q); }

  /** `now`: the frame's time, when it follows another at once (playing, or the camera moving): how fast frames come. */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, now: number) {
    this.pace(now);
    const scale = this.ready(r), u = this.mat.uniforms;
    u.uColor.value = this.target!.texture; u.uDepth.value = this.target!.depthTexture; u.uPx.value.set(1 / this.size.x, 1 / this.size.y);
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uAngle.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / this.size.y;
    u.uWide.value = LINE.wide * Math.max(1, r.getPixelRatio() * scale * 0.75);
    r.setRenderTarget(this.target); r.render(scene, camera);
    r.setRenderTarget(null); r.render(this.scene, this.camera);
  }

  /** The frame to draw into, at the step's sharpness. */
  private ready(r: THREE.WebGLRenderer): number {
    const { scale, samples } = STEPS[this.step];
    r.getDrawingBufferSize(this.size).multiplyScalar(scale).round();
    if (!this.target || this.target.width !== this.size.x || this.target.height !== this.size.y || this.target.samples !== samples) {
      this.drop();
      // (eight bits a channel, stored as sRGB so dark colours keep their steps: half the memory traffic of half floats)
      this.target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, { samples, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace });
      this.target.depthTexture = new THREE.DepthTexture(this.size.x, this.size.y, THREE.UnsignedIntType);
    }
    return scale;
  }

  /** Gets a level's shaders ready while the screen goes on, as they will be used: drawn into the target. */
  compile(r: THREE.WebGLRenderer, what: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<unknown> {
    const before = r.getRenderTarget();
    this.ready(r);
    r.setRenderTarget(this.target);
    const done = r.compileAsync(what, camera, scene);
    r.setRenderTarget(before);
    return done;
  }

  private step = 0;
  private last = 0;
  private times: number[] = [];
  private readonly found = new Machine<PaceState>('sharpness', PACE, { kind: 'watching' }); // `before`: the usual frame time before the last step down
  /** Steps the sharpness down while frames come too slowly. A step that does not help is taken back, and that is it: the
   * time goes elsewhere (or the screen itself is that slow). */
  private pace(now: number) {
    const dt = now - this.last;
    this.last = now;
    const pace = this.found.state;
    if (pace.kind === 'settled' || dt <= 0 || dt > 250) return; // (the first frame after a rest)
    this.times.push(dt);
    if (this.times.length < FRAMES) return;
    const usual = this.times.sort((a, b) => a - b)[FRAMES >> 1];
    this.times = [];
    if (pace.kind === 'trying' && usual > pace.before * 0.93) { this.step--; this.found.to({ kind: 'settled' }); }
    else if (usual > SLOW && this.step < STEPS.length - 1) { this.step++; this.found.to({ kind: 'trying', before: usual }); }
    else if (pace.kind === 'trying') this.found.to({ kind: 'watching' });
  }
  private drop() { this.target?.depthTexture?.dispose(); this.target?.dispose(); this.target = null; }
  dispose() { this.drop(); this.mat.dispose(); }
}
