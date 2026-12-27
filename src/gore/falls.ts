/**
 * How a man goes over, in between (`DevFlags.recovery` 'between'; docs/notes/gore.md, "Falls"). One of a dozen short
 * performances, picked by where he was hit, which way he is going and what the last men did, played loosely on his real
 * body: joint targets he is driven to weakly, a hold under his hips that only ever carries him part of the way down, and a
 * turn of the trunk. The floor, the walls, the round and his own weight still have the last word.
 *
 * Pure numbers here. `Reflex` puts the poses on the joints and `MuscleState.guideFall` the forces on the body.
 */
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../core/math';

export type FallStyle =
  | 'spin' | 'reel' | 'knees' | 'sit' | 'timber' | 'leg' | 'corkscrew' | 'pitch' | 'roll' | 'sway' | 'fold' | 'trip';

type V3 = readonly [number, number, number];
type V4 = readonly [number, number, number, number];
/**
 * One moment of a fall. `a` is his struck (or leading) side, `b` the other. Rotations are from the bind pose about the
 * parent's axes, as in `seize.ts`: spine and head +x forward, +y turned to side a, +z leaning to side b; an arm -x forward,
 * +z out; a thigh -x forward, +z out; the fourth number is elbow or knee.
 */
interface Key {
  /** Share of the fall's time. */
  t: number;
  /** Height of the hips as a share of standing. */
  hips: number;
  /** How far the trunk leans the way he falls, and how far he has turned (towards side a), rad. */
  lean: number;
  turn: number;
  /** How fast he travels the way he falls, m/s. */
  go: number;
  spine: V3;
  head: V3;
  armA: V4;
  armB: V4;
  legA: V4;
  legB: V4;
}

export interface FallPlan {
  seconds: number;
  /** Which way he goes: along the push, or the way he faces, or turned from the push towards side a (rad). */
  way: 'push' | 'face' | 'side';
  /** How strongly he holds the shapes, and how much of the turn the legs take with the trunk. */
  firm: number;
  legs: number;
  /** How firmly he has his hands on the wound while he goes, side a's and the other: until the last quarter. */
  hold?: readonly [number, number];
  keys: readonly Key[];
}

const k = (t: number, hips: number, lean: number, turn: number, go: number, spine: V3, head: V3, armA: V4, armB: V4, legA: V4, legB: V4): Key =>
  ({ t, hips, lean, turn, go, spine, head, armA, armB, legA, legB });

export const FALLS: Readonly<Record<FallStyle, FallPlan>> = {
  // The struck shoulder is thrown back, he comes round after it, a leg crosses, and he lands turned away.
  spin: { seconds: 1.15, way: 'push', firm: 0.62, legs: 0.7, hold: [0, 0.5], keys: [
    k(0.14, 0.98, 0.08, 0.55, 0.7, [-0.1, 0.45, 0.1], [0.1, -0.5, 0], [0.5, 0.3, 1.0, 0.4], [-0.7, 0, 0.3, 1.1], [0.35, 0, 0.1, 0.3], [-0.2, 0, 0, 0.35]),
    k(0.4, 0.87, 0.28, 1.6, 1.0, [0.05, 0.35, 0.18], [0.2, -0.2, 0], [0.3, 0.2, 1.35, 0.35], [-0.4, 0, 0.9, 0.7], [0.1, 0, 0.12, 0.55], [-0.45, 0, -0.2, 0.7]),
    k(0.66, 0.6, 0.78, 2.35, 1.0, [0.2, 0.1, 0.1], [-0.1, 0.1, 0], [-0.9, 0, 0.7, 0.5], [-0.9, 0, 0.9, 0.5], [-0.2, 0, 0.15, 0.9], [-0.35, 0, -0.05, 1.1]),
    k(1, 0.15, 1.5, 2.75, 0.5, [0.05, -0.1, 0], [-0.3, 0.3, 0], [-1.2, 0, 0.9, 0.9], [-0.5, 0, 0.8, 0.7], [0.05, 0, 0.12, 0.45], [-0.3, 0, 0.1, 0.8]),
  ] },
  // Hit from the side: he goes that way, feet crossing after him, the far arm wheeling, down on hip and shoulder.
  reel: { seconds: 1.05, way: 'push', firm: 0.6, legs: 0.4, keys: [
    k(0.16, 0.98, 0.2, 0.1, 1.2, [0.05, 0.1, -0.25], [0.1, 0, 0.3], [-0.3, 0, 0.4, 0.9], [-0.2, 0, 1.3, 0.3], [-0.1, 0, 0.35, 0.3], [-0.1, 0, 0.1, 0.15]),
    k(0.42, 0.86, 0.45, 0.35, 1.5, [0.1, 0.15, -0.2], [0.1, 0, 0.35], [-0.6, 0, 0.9, 0.4], [-0.2, 0, 1.6, 0.4], [0.1, 0, 0.1, 0.6], [-0.5, 0, -0.25, 0.7]),
    k(0.7, 0.48, 1.0, 0.6, 1.1, [0.2, 0.1, 0], [0.1, 0, 0.3], [-0.7, 0, 1.1, 0.35], [-0.6, 0, 0.8, 0.8], [-0.4, 0, 0.1, 1.2], [-0.6, 0, 0, 1.0]),
    k(1, 0.17, 1.5, 0.75, 0.4, [0.2, 0, 0.1], [0.2, 0, 0.1], [-1.0, 0, 0.9, 0.8], [-0.9, 0, 0.2, 0.9], [-0.55, 0, 0.1, 0.9], [-0.3, 0, 0.05, 0.6]),
  ] },
  // His legs go, he drops on his knees, stays there a moment, and then tips over off them.
  knees: { seconds: 1.75, way: 'face', firm: 0.6, legs: 0.3, hold: [0.9, 0.6], keys: [
    k(0.12, 0.92, 0.12, 0, 0.3, [0.3, 0, 0], [0.35, 0, 0.1], [-0.6, 0, 0, 1.3], [-0.6, 0, 0, 1.2], [-0.35, 0, 0.1, 0.8], [-0.25, 0, 0.08, 0.55]),
    k(0.32, 0.6, 0.12, 0.05, 0.3, [0.25, 0, -0.05], [0.45, 0.1, 0.1], [-0.5, 0, 0, 1.5], [-0.3, 0, 0.15, 0.9], [-0.25, 0, 0.12, 1.6], [-0.3, 0, 0.1, 1.45]),
    k(0.56, 0.54, 0.2, 0.15, 0.05, [0.35, 0.1, -0.12], [0.6, 0.15, 0.15], [-0.4, 0, 0, 1.4], [-0.1, 0, 0.15, 0.5], [-0.12, 0, 0.12, 1.7], [-0.15, 0, 0.1, 1.65]),
    k(0.8, 0.36, 0.85, 0.5, 0.5, [0.25, 0.15, -0.15], [0.3, 0.2, 0.2], [-0.5, 0, 0.4, 0.9], [-0.2, 0, 0.3, 0.4], [-0.3, 0, 0.1, 1.6], [-0.2, 0, 0.1, 1.5]),
    k(1, 0.15, 1.5, 0.8, 0.3, [0.15, 0.05, 0], [0.1, 0.5, 0], [-0.9, 0, 0.5, 1.0], [0.1, 0, 0.4, 0.4], [-0.45, 0, 0.1, 1.2], [-0.1, 0, 0.12, 0.8]),
  ] },
  // Backed off his feet: he sits down hard, his arms go behind him, and he lies back.
  sit: { seconds: 1.3, way: 'push', firm: 0.58, legs: 0.3, hold: [0.6, 0], keys: [
    k(0.14, 0.96, 0.16, 0, 1.0, [0.2, 0, 0.05], [0.35, 0, 0], [-0.7, 0, 0.5, 0.7], [-0.9, 0, 0.4, 0.8], [0.25, 0, 0.1, 0.5], [-0.4, 0, 0.1, 0.35]),
    k(0.34, 0.72, 0.25, 0.1, 1.1, [0.3, 0, 0.08], [0.4, 0, 0], [-0.3, 0, 0.8, 0.5], [-0.6, 0, 0.7, 0.5], [-0.6, 0, 0.12, 1.1], [-0.9, 0, 0.12, 0.9]),
    k(0.56, 0.24, 0.42, 0.15, 0.5, [0.3, 0.05, 0.1], [0.45, 0.1, 0], [0.55, 0, 0.6, 0.25], [0.35, 0, 0.6, 0.4], [-1.15, 0, 0.2, 1.0], [-1.2, 0, 0.15, 0.7]),
    k(0.8, 0.17, 0.85, 0.2, 0.15, [0.15, 0.1, 0.05], [0.2, 0.2, 0], [0.6, 0, 0.7, 0.8], [0.1, 0, 0.9, 0.6], [-0.7, 0, 0.25, 1.1], [-0.6, 0, 0.12, 0.5]),
    k(1, 0.13, 1.5, 0.25, 0, [-0.05, 0.05, 0], [-0.15, 0.4, 0], [0.1, 0, 0.9, 0.7], [-0.1, 0, 1.0, 0.5], [-0.5, 0, 0.3, 1.0], [-0.1, 0, 0.12, 0.25]),
  ] },
  // Straight over backwards in one piece, arms coming up as he goes.
  timber: { seconds: 0.95, way: 'push', firm: 0.7, legs: 0.6, keys: [
    k(0.18, 1, 0.16, 0.05, 0.7, [-0.22, 0, 0.05], [-0.45, 0, 0], [-0.5, 0, 0.9, 0.5], [-0.8, 0, 0.7, 0.6], [0.05, 0, 0.08, 0.08], [-0.15, 0, 0.08, 0.2]),
    k(0.48, 0.9, 0.55, 0.12, 0.9, [-0.25, 0, 0.08], [-0.3, 0, 0], [-1.1, 0, 1.1, 0.35], [-1.3, 0, 0.8, 0.4], [0.02, 0, 0.12, 0.12], [-0.45, 0, 0.1, 0.35]),
    k(0.76, 0.5, 1.1, 0.2, 0.7, [-0.1, 0, 0.05], [0.25, 0, 0], [-1.3, 0, 1.2, 0.5], [-1.2, 0, 1.0, 0.5], [-0.1, 0, 0.14, 0.25], [-0.5, 0, 0.1, 0.6]),
    k(1, 0.14, 1.52, 0.22, 0.2, [-0.05, 0, 0], [0.05, 0.25, 0], [-0.6, 0, 1.4, 0.6], [-0.9, 0, 1.2, 0.8], [-0.1, 0, 0.2, 0.3], [-0.35, 0, 0.15, 0.7]),
  ] },
  // One leg is gone from under him: he drops on that knee, the other shoots out, and he turns over it onto his hip.
  leg: { seconds: 1.15, way: 'side', firm: 0.62, legs: 0.4, keys: [
    k(0.12, 0.88, 0.2, 0.1, 0.4, [0.3, 0, -0.2], [0.2, 0, 0.2], [-0.5, 0, 0.3, 0.7], [-0.4, 0, 0.9, 0.5], [0.15, 0, 0.05, 1.0], [-0.1, 0, 0.25, 0.2]),
    k(0.36, 0.6, 0.45, 0.35, 0.5, [0.4, 0.1, -0.2], [0.3, 0, 0.2], [-0.9, 0, 0.6, 0.25], [-0.4, 0, 1.0, 0.6], [-0.05, 0, 0.05, 1.75], [-0.35, 0, 0.45, 0.35]),
    k(0.66, 0.32, 0.95, 0.7, 0.5, [0.3, 0.1, -0.1], [0.1, 0, 0.3], [-1.0, 0, 0.9, 0.5], [-0.7, 0, 0.5, 0.9], [-0.35, 0, 0.1, 1.6], [-0.3, 0, 0.4, 0.4]),
    k(1, 0.15, 1.48, 0.95, 0.2, [0.3, 0, 0], [0.15, 0, 0.2], [-0.9, 0, 0.8, 1.0], [-0.9, 0, 0.1, 0.8], [-0.9, 0, 0.1, 1.4], [-0.1, 0, 0.3, 0.5]),
  ] },
  // Nothing left in him: he winds down on the spot over folding legs and ends on his side.
  corkscrew: { seconds: 1.2, way: 'side', firm: 0.5, legs: 0.8, keys: [
    k(0.18, 0.93, 0.1, 0.3, 0.2, [0.15, 0.15, -0.1], [0.5, 0, 0.1], [0, 0, 0.1, 0.4], [-0.1, 0, 0.1, 0.6], [-0.3, 0, 0.1, 0.75], [-0.05, 0, 0.05, 0.3]),
    k(0.46, 0.64, 0.25, 0.95, 0.25, [0.25, 0.2, -0.15], [0.65, 0.1, 0.15], [0, 0, 0.2, 0.3], [-0.1, 0, 0.3, 0.4], [-0.6, 0, 0.1, 1.5], [-0.4, 0, -0.1, 1.2]),
    k(0.74, 0.3, 0.7, 1.55, 0.35, [0.3, 0.15, -0.2], [0.4, 0.2, 0.25], [-0.3, 0, 0.5, 0.4], [0, 0, 0.5, 0.4], [-1.0, 0, 0.15, 1.9], [-0.6, 0, 0, 1.6]),
    k(1, 0.14, 1.45, 1.9, 0.1, [0.2, 0, 0], [0.1, 0.4, 0], [-0.7, 0, 0.6, 0.6], [0.1, 0, 0.6, 0.5], [-0.8, 0, 0.2, 1.4], [-0.3, 0, 0.05, 0.9]),
  ] },
  // Hit in the back: chest thrown out, head and arms left behind, and down on his front.
  pitch: { seconds: 0.95, way: 'push', firm: 0.62, legs: 0.5, keys: [
    k(0.15, 0.98, 0.15, 0, 1.2, [-0.4, 0, 0.05], [-0.6, 0, 0], [0.7, 0, 0.8, 0.6], [0.5, 0, 1.0, 0.5], [-0.35, 0, 0.05, 0.4], [0.3, 0, 0.05, 0.3]),
    k(0.42, 0.82, 0.5, 0.1, 1.5, [-0.35, 0.05, 0.05], [-0.4, 0, 0], [0.6, 0, 1.1, 0.4], [0.2, 0, 1.2, 0.5], [-0.1, 0, 0.05, 0.8], [0.1, 0, 0.08, 0.6]),
    k(0.7, 0.45, 1.1, 0.2, 1.2, [-0.15, 0.05, 0], [-0.4, 0.1, 0], [-0.5, 0, 1.2, 0.5], [-1.2, 0, 0.8, 0.4], [0.05, 0, 0.1, 0.9], [0.1, 0, 0.1, 0.8]),
    k(1, 0.13, 1.55, 0.3, 0.6, [-0.1, 0, 0], [-0.2, 0.5, 0], [0.2, 0, 1.1, 0.7], [-1.5, 0, 0.7, 0.7], [0.05, 0, 0.12, 0.3], [0, 0, 0.12, 0.55]),
  ] },
  // On the run: he goes down on a shoulder and his speed takes him over it, once round along the floor.
  roll: { seconds: 1.45, way: 'push', firm: 0.62, legs: 1, keys: [
    k(0.12, 0.92, 0.4, 0.3, 2.8, [0.2, 0.2, -0.1], [0.3, 0, 0], [-1.0, 0, 0.3, 0.7], [-0.4, 0, 0.8, 0.6], [0.3, 0, 0.05, 0.5], [-0.5, 0, 0.05, 0.9]),
    k(0.27, 0.55, 1.05, 0.9, 2.8, [0.25, 0.2, -0.1], [0.4, 0, 0], [-1.3, 0, 0.4, 0.8], [-0.7, 0, 0.7, 0.7], [0.1, 0, 0.08, 0.8], [-0.4, 0, 0.05, 1.1]),
    k(0.42, 0.24, 1.45, 1.9, 2.6, [0.25, 0.1, 0], [0.4, 0, 0], [-0.7, 0, 0.2, 1.3], [-0.6, 0, 0.3, 1.1], [-0.4, 0, 0.05, 0.9], [-0.6, 0, 0.05, 1.1]),
    k(0.68, 0.2, 1.52, 4.3, 2.0, [0.2, 0.1, 0], [0.3, 0, 0], [-0.7, 0, 0.3, 1.2], [-0.6, 0, 0.4, 1.0], [-0.3, 0, 0.08, 0.8], [-0.5, 0, 0.08, 1.0]),
    k(1, 0.14, 1.52, 6.0, 0.6, [0, 0, 0], [0, 0.3, 0], [-0.4, 0, 1.0, 0.7], [0, 0, 0.9, 0.6], [-0.2, 0, 0.15, 0.6], [-0.1, 0, 0.15, 0.35]),
  ] },
  // He does not know it yet: he stands there swaying, his arms drop, and then one side of him goes.
  sway: { seconds: 1.8, way: 'side', firm: 0.5, legs: 0.5, keys: [
    k(0.2, 0.98, 0.05, -0.1, 0.2, [0.1, -0.1, 0.12], [0.3, 0, -0.1], [-0.1, 0, 0.05, 0.4], [-0.3, 0, 0.05, 0.8], [-0.1, 0, 0.08, 0.25], [-0.1, 0, 0.08, 0.2]),
    k(0.42, 0.93, 0.12, 0.05, 0.25, [0.2, 0, -0.12], [0.55, 0.1, 0.1], [0, 0, 0.05, 0.2], [-0.1, 0, 0.05, 0.35], [-0.35, 0, 0.1, 0.7], [-0.05, 0, 0.08, 0.2]),
    k(0.6, 0.76, 0.3, 0.3, 0.5, [0.25, 0.1, -0.2], [0.6, 0.1, 0.25], [0, 0, 0.15, 0.2], [0, 0, 0.3, 0.3], [-0.55, 0, 0.1, 1.2], [-0.15, 0, 0.12, 0.6]),
    k(0.8, 0.38, 0.95, 0.65, 0.6, [0.2, 0.1, -0.1], [0.3, 0.1, 0.35], [-0.2, 0, 0.5, 0.4], [-0.1, 0, 0.6, 0.4], [-0.7, 0, 0.12, 1.5], [-0.35, 0, 0.12, 1.0]),
    k(1, 0.14, 1.5, 0.8, 0.2, [0.1, 0, 0], [0.1, 0.3, 0.1], [-0.6, 0, 0.7, 0.6], [0, 0, 0.5, 0.5], [-0.6, 0, 0.15, 1.1], [-0.15, 0, 0.12, 0.5]),
  ] },
  // Hit in the belly: he folds round it, backs up a step bent double, and goes down on his side still folded.
  fold: { seconds: 1.35, way: 'face', firm: 0.66, legs: 0.5, hold: [1, 1], keys: [
    k(0.12, 0.93, 0.25, 0, -0.5, [0.6, 0, 0], [0.5, 0, 0], [-0.7, 0, -0.1, 1.5], [-0.7, 0, -0.1, 1.5], [-0.4, 0, 0.1, 0.5], [0, 0, 0.08, 0.35]),
    k(0.38, 0.8, 0.45, 0.15, -0.3, [0.68, 0.1, -0.1], [0.6, 0, 0.1], [-0.7, 0, -0.1, 1.7], [-0.6, 0, -0.1, 1.7], [-0.7, 0, 0.1, 1.1], [-0.55, 0, 0.08, 0.9]),
    k(0.64, 0.46, 0.7, 0.7, 0.4, [0.65, 0.1, -0.2], [0.5, 0, 0.2], [-0.7, 0, -0.1, 1.8], [-0.6, 0, -0.1, 1.7], [-1.0, 0, 0.08, 1.8], [-0.8, 0, 0.08, 1.6]),
    k(1, 0.17, 1.4, 1.35, 0.2, [0.55, 0, -0.05], [0.4, 0, 0.1], [-0.7, 0, -0.1, 1.8], [-0.6, 0, -0.1, 1.7], [-1.2, 0, 0.08, 1.7], [-1.0, 0, 0.08, 1.5]),
  ] },
  // His feet do not keep up with him: two short steps catching at it, hands out, and down along the floor.
  trip: { seconds: 1.0, way: 'push', firm: 0.62, legs: 0.4, keys: [
    k(0.18, 0.93, 0.3, 0.05, 1.7, [0.2, 0, 0], [-0.1, 0, 0], [-0.9, 0, 0.4, 0.6], [-0.3, 0, 0.7, 0.6], [-0.7, 0, 0.05, 0.8], [0.3, 0, 0.05, 0.5]),
    k(0.42, 0.78, 0.6, 0.12, 1.8, [0.1, 0.05, 0], [-0.35, 0, 0], [-1.2, 0, 0.5, 0.4], [-1.0, 0, 0.6, 0.5], [0.2, 0, 0.05, 0.6], [-0.7, 0, 0.05, 1.1]),
    k(0.7, 0.42, 1.15, 0.25, 1.4, [-0.05, 0.05, 0], [-0.5, 0, 0], [-1.6, 0, 0.5, 0.4], [-1.4, 0, 0.7, 0.4], [0.1, 0, 0.1, 0.7], [-0.2, 0, 0.08, 1.2]),
    k(1, 0.14, 1.5, 0.35, 0.7, [-0.05, 0, 0], [-0.3, 0.3, 0], [-1.5, 0, 0.8, 0.9], [-1.1, 0, 0.9, 0.9], [0.05, 0, 0.12, 0.35], [-0.35, 0, 0.12, 0.9]),
  ] },
};

export const FallTuning = {
  /** Seconds to take the shape up from however he stands. */
  ease: 0.13,
  /** The hold under him: rate, rad/s, and the most it may push, in his own weight. */
  hipRate: 11,
  liftMost: 1.2,
  /** The turn of his trunk and his travel: rates, 1/s, and the most the turn may be hurried, rad/s². */
  turnRate: 9,
  turnMost: 90,
  goRate: 4,
  armTurn: 0.2,
  /** What is left meanwhile of the pull towards a resting body's curl. */
  tone: 0.15,
  /** The fall waits for a trunk that is this far behind it, rad: from here, and altogether here. */
  wait: [0.7, 1.5] as readonly [number, number],
  /** And never longer than this many times its length. */
  patience: 1.6,
  /** How strongly a joint takes its shape, over what holds the limb up. */
  gain: 3.2,
  gainArm: 2,
  /** A man at `loose` 1 (dead before he lands) keeps this much of his strength by the time he is down. */
  spent: 0.3,
  /** Shares of the last shape's time over which hold and shape let go, so that he meets the floor as a body. */
  release: 0.24,
  /** Feet this much further from the floor than they should be, m, and nothing is under him to hold him up. */
  air: 0.35,
  /** Each man's own: seconds and size, either way. */
  spread: 0.2,
  /** How many of the last falls are kept from coming round again, and how strongly. */
  memory: 4,
  again: 0.12,
};

export interface FallCause {
  /** The part that was struck, if a round did it: `chest`, `abdomen`, `head`, `armL`, `thighR`... */
  region: string;
  /** The way he is going or was pushed, in his own frame: +x his left, +z ahead. A unit vector. */
  x: number;
  z: number;
  /** How fast he is going that way, m/s. */
  speed: number;
  /** Where across him it struck: +1 his left shoulder, 0 the middle. */
  across: number;
  hurt: number;
  /** Dead already. */
  dead: boolean;
}

/** What the last men did, so that the next does something else. One list for everybody. */
const recent: FallStyle[] = [];
export const forgetFalls = (): void => { recent.length = 0; };

/** How likely each way is for this cause, before what the others did. */
export function fallOdds(c: FallCause): Partial<Record<FallStyle, number>> {
  const ahead = c.z, aside = Math.abs(c.x);
  const out: Partial<Record<FallStyle, number>> = {};
  const add = (s: FallStyle, w: number) => { if (w > 0) out[s] = (out[s] ?? 0) + w; };
  const back = clamp(-ahead), fore = clamp(ahead);
  const slow = 1 - smoothstep(1.4, 2.8, c.speed), fast = 1 - slow;
  const r = c.region;
  const arm = r.startsWith('arm') || r.startsWith('forearm') || r.startsWith('hand') || r.startsWith('shoulder');
  const leg = r.startsWith('thigh') || r.startsWith('shin') || r.startsWith('foot') || r.startsWith('leg');
  if (fast > 0) {
    add('roll', 5 * fast * smoothstep(0.5, 0.9, fore) * smoothstep(2.4, 3.6, c.speed));
    add('trip', 2.2 * fast * fore);
    add('pitch', 1.2 * fast * fore);
    add('sit', 1.6 * fast * back);
    add('reel', 2 * fast * aside);
    add('spin', 1.2 * fast);
  }
  if (arm) {
    add('spin', 4);
    add('reel', 1.2 * (0.3 + aside));
    add('corkscrew', 0.7);
  } else if (leg) {
    add('leg', 4);
    add('corkscrew', 1);
    add('trip', 1.5 * fore);
    add('sit', 0.8 * back);
  } else if (r === 'abdomen' || r === 'hips' || r === 'spine') {
    add('fold', 3 * (0.3 + back));
    add('knees', 2 * slow);
    add('sit', 1 * back);
    add('pitch', 1.5 * fore);
    add('corkscrew', 0.8);
  } else if (r) {
    const wide = smoothstep(0.35, 0.8, Math.abs(c.across));
    add('spin', 2.6 * wide * slow);
    add('sit', 1.5 * back);
    add('timber', 1.3 * back);
    add('pitch', 2.6 * fore);
    add('knees', 1.5 * slow);
    add('reel', 2.6 * aside);
    add('corkscrew', 1.1 * slow);
    add('sway', 1.1 * slow * (c.dead ? 1 : 0.4));
  } else {
    // His legs let him down by themselves, or balance did.
    add('sit', 1.7 * back);
    add('timber', 0.6 * back);
    add('trip', 1.7 * fore);
    add('reel', 1.9 * aside);
    add('corkscrew', 1 * slow);
    add('knees', (0.5 + c.hurt) * slow);
    add('leg', 0.6 * slow);
    add('spin', 0.5);
  }
  return out;
}

export function chooseFall(c: FallCause, rng: () => number): FallStyle {
  const odds = fallOdds(c);
  let sum = 0;
  for (const s in odds) {
    const n = recent.lastIndexOf(s as FallStyle);
    if (n >= 0) odds[s as FallStyle]! *= lerp(1, FallTuning.again, (n + 1) / recent.length);
    sum += odds[s as FallStyle]!;
  }
  let at = rng() * sum;
  let pick: FallStyle = 'corkscrew';
  for (const s in odds) {
    pick = s as FallStyle;
    at -= odds[pick]!;
    if (at <= 0) break;
  }
  recent.push(pick);
  if (recent.length > FallTuning.memory) recent.shift();
  return pick;
}

const _q = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** One man's fall as it plays. */
export class Tumble {
  time = 0;
  readonly seconds: number;
  /** Which of his sides is `a`: +1 the left. */
  readonly side: 1 | -1;
  /** Which way he turns, + towards his left. */
  private readonly turnWay: number;
  /** The way he goes, in the world. */
  readonly way = new THREE.Vector3();
  /** This frame: where the trunk should be turned, how high the hips, how fast that sinks and how fast he travels. */
  readonly aim = new THREE.Quaternion();
  readonly spin = new THREE.Vector3();
  hips = 1;
  sink = 0;
  go = 0;
  /** How much of it there is, 0..1: eased in, and out as he lands. */
  weight = 0;
  /** How far his trunk is from where it should be turned, rad (`guideFall`). */
  behind = 0;
  private spent = 0;
  private readonly was = new THREE.Quaternion();
  private readonly plan: FallPlan;
  private readonly keys: readonly Key[];
  private readonly size: number;
  private at = 0;
  private from: Key;
  private to: Key;
  private u = 0;
  private started = false;

  /**
   * `yaw` is the way he faces, `way` the way he is pushed (world, unit), `low` how high his hips already are, as a share of
   * standing, and `lean` how far over he is: a man half way down starts half way through.
   */
  constructor(readonly style: FallStyle, side: 1 | -1, private readonly yaw: number, way: THREE.Vector3, readonly loose: number, low: number, lean: number, rng: () => number, pace = 1) {
    this.plan = FALLS[style];
    this.keys = this.plan.keys;
    this.side = side;
    const s = FallTuning.spread;
    this.size = 1 + s * (rng() * 2 - 1);
    this.seconds = this.plan.seconds * (1 + s * (rng() * 2 - 1)) * pace;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const lx = fz, lz = -fx;
    this.way.copy(way).setY(0);
    if (this.plan.way === 'face' || this.way.lengthSq() < 1e-6) this.way.set(fx, 0, fz);
    if (this.plan.way === 'side') this.way.multiplyScalar(0.55).add(_axis.set(lx * side, 0, lz * side));
    this.way.addScaledVector(_axis.set(this.way.z, 0, -this.way.x), 0.35 * (rng() * 2 - 1)).normalize();
    // Struck from the front the shoulder goes back, and he turns towards it; from behind, away.
    this.turnWay = side * (style === 'spin' && way.x * fx + way.z * fz > 0.25 ? -1 : 1);
    this.from = this.to = this.keys[0]!;
    while (this.at < this.keys.length - 2 && (this.keys[this.at]!.hips > low + 0.08 || (this.keys[this.at + 1]!.lean < lean && this.keys[this.at + 1]!.lean < 1))) {
      this.time = this.keys[this.at]!.t * this.seconds;
      this.at++;
    }
    this.begun = this.time;
    this.read(0);
    this.was.copy(this.aim);
  }
  private readonly begun: number;

  get done(): boolean {
    return this.time >= this.seconds;
  }

  /** How far he has taken the shapes up, 0..1: they are his until he lies there. */
  get taken(): number {
    return smoothstep(0, FallTuning.ease, this.time - this.begun);
  }

  clutch(side: number): number {
    const h = this.plan.hold?.[side === this.side ? 0 : 1] ?? 0;
    return h * (1 - smoothstep(0.7, 0.9, this.time / this.seconds));
  }

  /** How strongly he still holds a shape: a dead man less and less on the way down. */
  get firm(): number {
    return this.plan.firm * lerp(1, FallTuning.spent, this.loose * smoothstep(0.15, 0.95, this.time / this.seconds));
  }

  get legs(): number {
    return this.plan.legs;
  }

  /** Nothing more to hold him up with (a blast, the floor gone): what is left of it lets go now. */
  cut(): void {
    this.time = this.seconds;
    this.weight = 0;
  }

  /** A further round on the way down hurries him. */
  hit(strength: number): void {
    this.time = Math.min(this.seconds, this.time + 0.25 * clamp(strength) * (this.seconds - this.time));
  }

  advance(dt: number): void {
    const t = FallTuning;
    this.spent += dt;
    this.time += dt * (this.spent > this.seconds * t.patience ? 1 : 1 - 0.85 * smoothstep(t.wait[0], t.wait[1], this.behind));
    const u = this.time / this.seconds;
    this.weight = smoothstep(0, t.ease, this.time - this.begun) * (1 - smoothstep(1 - t.release, 1, u));
    const hips = this.hips;
    this.was.copy(this.aim);
    this.read(u);
    if (dt > 0 && this.started) {
      this.sink = (this.hips - hips) / dt;
      _q.copy(this.was).invert().premultiply(this.aim);
      if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      const s = Math.hypot(_q.x, _q.y, _q.z);
      this.spin.set(_q.x, _q.y, _q.z).multiplyScalar(s > 1e-7 ? (2 * Math.atan2(s, _q.w)) / (s * dt) : 0);
    }
    this.started = true;
  }

  private read(u: number): void {
    while (this.at < this.keys.length - 1 && u > this.keys[this.at]!.t) this.at++;
    this.to = this.keys[this.at]!;
    this.from = this.keys[Math.max(0, this.at - 1)]!;
    const span = this.to.t - this.from.t;
    this.u = this.at === 0 ? 1 : clamp((u - this.from.t) / span);
    const { from: a, to: b, u: v } = this;
    // Before the first shape he comes to it from standing.
    const head = this.at === 0 ? clamp(u / b.t) : 1;
    this.hips = this.at === 0 ? lerp(1, b.hips, head) : lerp(a.hips, b.hips, v);
    const lean = this.at === 0 ? b.lean * head : lerp(a.lean, b.lean, v);
    const turn = (this.at === 0 ? b.turn * head : lerp(a.turn, b.turn, v)) * this.size;
    this.go = lerp(a.go, b.go, v);
    _axis.crossVectors(UP, this.way);
    this.aim.setFromAxisAngle(UP, this.yaw + turn * this.turnWay).premultiply(_q.setFromAxisAngle(_axis, lean));
  }

  /** The shape of one part now: `limb` its own side (+1 left, 0 the trunk), as a rotation from bind. The fourth is the hinge. */
  shape(part: 'spine' | 'head' | 'arm' | 'leg', limb: number, out: THREE.Quaternion): number {
    const lead = limb === this.side;
    const name = part === 'arm' ? (lead ? 'armA' : 'armB') : part === 'leg' ? (lead ? 'legA' : 'legB') : part;
    const a = this.from[name], b = this.to[name], u = this.u;
    const s = limb === 0 ? this.side : limb;
    const x = lerp(a[0]!, b[0]!, u) * this.size, y = lerp(a[1]!, b[1]!, u) * s * this.size, z = lerp(a[2]!, b[2]!, u) * s * this.size;
    const n = Math.hypot(x, y, z);
    if (n < 1e-6) out.identity();
    else out.setFromAxisAngle(_axis.set(x / n, y / n, z / n), Math.min(n, part === 'spine' ? 0.68 : part === 'head' ? 0.85 : 1.8));
    return a.length > 3 ? lerp(a[3]!, b[3]!, u) * this.size : 0;
  }
}
