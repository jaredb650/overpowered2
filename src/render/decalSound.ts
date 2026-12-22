import type * as THREE from 'three';
import type { Ctx, DecalKind } from '../core/contracts';

type Contact = DecalKind | 'run' | 'print' | 'mist' | 'splash' | 'dirt';
export type DecalSound = (kind: Contact, position: THREE.Vector3, width?: number, localVariation?: boolean) => void;

// Short surface details underneath the original shot, blast, footstep or body impact.
const cues: Record<Contact, readonly [string, number, number]> = {
  bullet: ['impact_decal_pop', 1, 1],
  bulletMetal: ['impact_decal_ping', 1, 1],
  bulletDent: ['impact_decal_ping', 1, 1],
  bulletWood: ['impact_decal_scrape', 0.75, 1.15],
  bulletDirt: ['impact_decal_scrape', 0.75, 0.78],
  bulletGlass: ['impact_decal_glass', 1, 1],
  exit: ['impact_decal_pop', 1.1, 0.82],
  crack: ['impact_decal_pop', 1.2, 0.68],
  slash: ['impact_decal_scrape', 1, 1],
  scorch: ['impact_decal_char', 1, 0.85],
  soot: ['impact_decal_char', 0.48, 1.18],
  grease: ['impact_decal_char', 0.72, 0.72],
  dirt: ['impact_decal_scrape', 0.85, 0.65],
  blood: ['impact_decal_drop_small', 1, 1],
  mist: ['impact_decal_drop_small', 0.36, 1],
  run: ['impact_decal_drop_small', 0.32, 1],
  bloodPool: ['impact_decal_drop_large', 0.6, 1],
  bloodSmear: ['impact_decal_wet', 0.48, 1],
  print: ['impact_decal_wet', 0.52, 1],
  splash: ['impact_decal_drop_large', 1, 1],
};

export function decalSound(ctx: Pick<Ctx, 'audio'>): DecalSound {
  return (kind, position, width = 0, localVariation) => {
    const [cue, volume, pitch] = cues[kind];
    // A glancing streak can be long even when its drop was tiny.
    let id = cue;
    if (kind === 'blood' && width >= 0.08) {
      id = width < 0.14 ? 'impact_decal_drop_medium' : 'impact_decal_drop_large';
    }
    ctx.audio?.play?.(id, { position, volume, pitch, localVariation });
  };
}
