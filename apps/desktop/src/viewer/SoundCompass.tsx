// Behind or in the eyes of the followed player in 3D: which way each sound they could hear came from, as marks around the
// middle of the screen (up is straight ahead).
import { colorOf, firstAfter } from './model';
import { viewer } from './session';
import { earOf, isStep, loudness, SOUND_COLOR, SOUND_SECONDS } from './sounds';

export function SoundCompass() {
  const S = viewer.S, t = viewer.t, ear = S && earOf(S, viewer.follow, t);
  if (!S || !ear || !viewer.layers.sounds) return null;
  // one mark per source and direction: a run is one mark that stays lit
  const by = new Map<string, { a: number; o: number; c: string; w: number }>();
  for (let i = firstAfter(S.sounds, t - SOUND_SECONDS); i < S.sounds.length && S.sounds[i].t <= t; i++) {
    const q = S.sounds[i], l = q.player === viewer.follow ? null : loudness(ear, q);
    if (!l || l.dist < 0.6) continue;
    const a = ear.yaw - (Math.atan2(q.pos.y - ear.y, q.pos.x - ear.x) * 180) / Math.PI;
    by.set(q.player || `${q.kind}${q.t}`, { a, o: (1 - (t - q.t) / SOUND_SECONDS) * (0.3 + 0.7 * l.near), c: q.player ? colorOf(S, q.player) : SOUND_COLOR, w: isStep(q.kind) ? 7 : 12 });
  }
  if (!by.size) return null;
  return <svg className="rv-compass" viewBox="-100 -100 200 200" aria-hidden="true">{[...by].map(([k, m]) =>
    <path key={k} d={`M${-m.w} -84 Q0 -92 ${m.w} -84`} transform={`rotate(${m.a})`} stroke={m.c} opacity={m.o} />)}</svg>;
}
