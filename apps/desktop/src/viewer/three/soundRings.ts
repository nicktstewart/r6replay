// Rings on the floor where the followed player could hear something, drawn through walls: that is what hearing is for.
import * as THREE from 'three';
import { colorOf, firstAfter, type RoundState } from '../model';
import { earOf, isStep, loudness, SOUND_COLOR, SOUND_SECONDS } from '../sounds';

const MAX = 48;
export class SoundRings {
  readonly group = new THREE.Group();
  private rings: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  private geo = new THREE.RingGeometry(0.86, 1, 40);

  update(S: RoundState, t: number, follow: string | null, on: boolean) {
    const ear = on ? earOf(S, follow, t) : null;
    let n = 0;
    if (ear) for (let i = firstAfter(S.sounds, t - SOUND_SECONDS); i < S.sounds.length && S.sounds[i].t <= t && n < MAX; i++) {
      const q = S.sounds[i], l = q.player === follow ? null : loudness(ear, q);
      if (!l) continue;
      const age = (t - q.t) / SOUND_SECONDS, r = this.rings[n] ?? this.add();
      n++;
      r.visible = true;
      r.position.set(q.pos.x, q.pos.y, q.pos.z + (isStep(q.kind) ? 0.04 : -1.1));
      r.scale.setScalar(0.25 + age * (isStep(q.kind) ? 0.7 : 1.6));
      r.material.color.set(q.player ? colorOf(S, q.player) : SOUND_COLOR);
      r.material.opacity = (1 - age) * (0.35 + 0.6 * l.near);
    }
    for (let i = n; i < this.rings.length; i++) this.rings[i].visible = false;
  }
  private add() {
    const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 20;
    this.rings.push(m);
    this.group.add(m);
    return m;
  }
  dispose() { this.geo.dispose(); for (const r of this.rings) r.material.dispose(); }
}
