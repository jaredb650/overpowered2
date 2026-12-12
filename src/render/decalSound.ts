import type * as THREE from 'three';
import type { Ctx, DecalKind } from '../core/contracts';

type Contact = DecalKind | 'run' | 'print' | 'mist' | 'splash' | 'dirt';
export type DecalSound = (kind: Contact, position: THREE.Vector3, size: number) => void;

// Short surface details underneath the original shot, blast, footstep or body impact.
const cues: Record<Contact, readonly [string, number, number]> = {
  bullet: ['impact_decal_pop', 1, 1],
  bulletMetal: ['impact_decal_ping', 1, 1],
  bulletGlass: ['impact_decal_glass', 1, 1],
  exit: ['impact_decal_pop', 1.1, 0.82],
  crack: ['impact_decal_pop', 1.2, 0.68],
  slash: ['impact_decal_scrape', 1, 1],
  scorch: ['impact_decal_char', 1, 0.85],
  soot: ['impact_decal_char', 0.48, 1.18],
  grease: ['impact_decal_char', 0.72, 0.72],
  dirt: ['impact_decal_scrape', 0.85, 0.65],
  blood: ['impact_decal_drop', 1, 1],
  mist: ['impact_decal_drop', 0.36, 1.32],
  run: ['impact_decal_drop', 0.32, 0.87],
  bloodPool: ['impact_decal_wet', 0.6, 0.82],
  bloodSmear: ['impact_decal_wet', 0.48, 1.12],
  print: ['impact_decal_wet', 0.52, 1.3],
  splash: ['impact_decal_wet', 1, 1],
};

export function decalSound(ctx: Pick<Ctx, 'audio'>): DecalSound {
  return (kind, position, size) => {
    const [id, volume, pitch] = cues[kind];
    // A broad landing is heavier and lower than a pinprick.
    const weight = kind === 'blood' ? Math.min(1, size * 3) : 0;
    ctx.audio?.play?.(id, { position, volume: volume * (1 + weight * 0.6), pitch: pitch * (1 - weight * 0.3) });
  };
}
