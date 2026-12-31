/**
 * Every kick's pose, cues and law spec, from the three family files (plan 8.1). `legs.ts` draws from it, `Kick.ts` plays its
 * cues, `metrics.ts` measures it. No mesh, no `Kit`, no rig imports in this folder.
 */
import type { KickMove } from '../../../core/gameplay';
import { DEFS as AIR, DONE as AIR_DONE } from './air';
import { DEFS as GROUND, DONE as GROUND_DONE } from './ground';
import { DEFS as PARKOUR, DONE as PARKOUR_DONE } from './parkour';
import { makeTrack, type Track } from '../../../core/track';
import type { CamKey, KickDef } from './types';

export const KICK_DEFS: Readonly<Record<KickMove, KickDef>> = { ...GROUND, ...AIR, ...PARKOUR };

/** Radians and metres from a kick's camera keys. */
export function camTrack(keys: readonly CamKey[]): Track {
  const R = Math.PI / 180;
  return makeTrack(keys.map(k => k[0]), keys.map(k => [k[1] * R, k[2] * R, k[3] * R, k[4] / 100]));
}

/** The view's path for each kick that has one. */
export const KICK_CAMS: Readonly<Partial<Record<KickMove, Track>>> = Object.fromEntries(
  Object.entries(KICK_DEFS).flatMap(([move, d]) => (d.cam ? [[move, camTrack(d.cam)]] : [])),
);

/** The moves held to the nine laws, by family. */
export const KICK_DONE = { ground: GROUND_DONE, air: AIR_DONE, parkour: PARKOUR_DONE } as const;

export type { Cue, KickAnim, KickDef, KickFrame, KickOut, LawSpec, LegPose } from './types';
