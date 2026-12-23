// The weapons in the figures' hands: one plain shape of our own for each kind of weapon, told apart by outline alone.
// Nothing is taken from the game. Metres; the grip at the origin, along x, up z.
import * as THREE from 'three';
import type { Gun } from './weapons';

type Paint = 'gun' | 'dark' | 'steel' | 'wood';
type Piece = [Paint, THREE.BufferGeometry];

const box = (x: number, y: number, z: number, px: number, pz: number, tilt = 0) => { const g = new THREE.BoxGeometry(x, y, z); if (tilt) g.rotateY(tilt); return g.translate(px, 0, pz); };
const tube = (r: number, len: number, px: number, pz: number, n = 8) => new THREE.CylinderGeometry(r, r, len, n).rotateZ(Math.PI / 2).translate(px, 0, pz);
const grip = (): Piece => ['gun', box(0.04, 0.032, 0.1, -0.01, -0.03, 0.3)];

/** How far in front of the grip the other hand holds each. */
export const HOLD: Record<Gun, number> = { rifle: 0.32, smg: 0.2, lmg: 0.34, shotgun: 0.38, marksman: 0.36, pistol: 0.0, launcher: 0.24, hammer: 0.3 };

export const SHAPES: Record<Gun, () => Piece[]> = {
  rifle: () => [
    ['gun', box(0.36, 0.045, 0.075, 0.06, 0.045)], ['gun', box(0.22, 0.05, 0.055, 0.33, 0.05)], ['gun', tube(0.011, 0.24, 0.54, 0.052)], ['gun', tube(0.018, 0.07, 0.66, 0.052)],
    ['gun', box(0.2, 0.035, 0.04, -0.2, 0.045)], ['gun', box(0.035, 0.04, 0.13, -0.3, 0.012)], ['gun', box(0.05, 0.028, 0.16, 0.13, -0.06, -0.18)], grip(), ['dark', box(0.09, 0.04, 0.05, 0.08, 0.112)]],
  // short, its long magazine well forward, a wire stock
  smg: () => [
    ['gun', box(0.32, 0.045, 0.075, 0.08, 0.045)], ['gun', tube(0.02, 0.1, 0.29, 0.05)], ['steel', box(0.035, 0.026, 0.22, 0.15, -0.09, -0.08)], grip(),
    ['steel', box(0.2, 0.012, 0.014, -0.17, 0.07)], ['steel', box(0.014, 0.03, 0.12, -0.27, 0.02)], ['dark', box(0.05, 0.036, 0.045, 0.05, 0.106)]],
  // long and heavy: a box of rounds under it, a carrying handle, legs folded forward
  lmg: () => [
    ['gun', box(0.44, 0.065, 0.1, 0.08, 0.045)], ['gun', box(0.22, 0.06, 0.07, 0.4, 0.045)], ['gun', tube(0.017, 0.36, 0.66, 0.055)], ['gun', tube(0.026, 0.08, 0.86, 0.055)],
    ['steel', box(0.17, 0.12, 0.17, 0.15, -0.085)], ['gun', box(0.26, 0.045, 0.1, -0.25, 0.03, 0.06)], grip(), ['dark', box(0.16, 0.02, 0.02, 0.27, 0.15)], ['dark', box(0.02, 0.02, 0.06, 0.2, 0.12)],
    ['steel', new THREE.BoxGeometry(0.26, 0.016, 0.016).translate(0.6, 0.03, 0.0)], ['steel', new THREE.BoxGeometry(0.26, 0.016, 0.016).translate(0.6, -0.03, 0.0)]],
  // two tubes one over the other, a pump, a wooden stock, no magazine
  shotgun: () => [
    ['gun', box(0.26, 0.05, 0.085, 0.06, 0.04)], ['gun', tube(0.016, 0.56, 0.46, 0.066)], ['steel', tube(0.016, 0.46, 0.4, 0.03)], ['wood', tube(0.032, 0.17, 0.38, 0.034, 10)],
    ['wood', box(0.32, 0.04, 0.075, -0.2, 0.0, -0.18)], ['wood', box(0.05, 0.034, 0.08, -0.03, -0.01, 0.5)]],
  // the longest: a thin barrel, a big scope, a deep stock
  marksman: () => [
    ['gun', box(0.38, 0.048, 0.07, 0.08, 0.045)], ['gun', box(0.26, 0.044, 0.045, 0.38, 0.045)], ['gun', tube(0.011, 0.42, 0.7, 0.052)], ['gun', tube(0.02, 0.09, 0.93, 0.052)],
    ['gun', box(0.3, 0.042, 0.11, -0.24, 0.025)], ['gun', box(0.075, 0.03, 0.09, 0.14, -0.03)], grip(),
    ['steel', tube(0.02, 0.24, 0.1, 0.125, 10)], ['dark', tube(0.032, 0.07, 0.24, 0.125, 10)], ['dark', tube(0.028, 0.05, -0.03, 0.125, 10)]],
  pistol: () => [['gun', box(0.19, 0.03, 0.04, 0.06, 0.045)], ['steel', box(0.16, 0.024, 0.014, 0.06, 0.02)], ['gun', box(0.045, 0.03, 0.11, -0.01, -0.02, 0.2)]],
  // a fat tube over a grip
  launcher: () => [['gun', tube(0.05, 0.38, 0.12, 0.06, 12)], ['steel', tube(0.058, 0.05, 0.3, 0.06, 12)], grip(), ['gun', box(0.035, 0.03, 0.1, 0.2, -0.03)], ['gun', box(0.14, 0.03, 0.05, -0.13, 0.04)]],
  hammer: () => [['wood', tube(0.017, 0.75, 0.2, 0)], ['steel', new THREE.BoxGeometry(0.11, 0.11, 0.26).translate(0.6, 0, 0)]],
};
