import type { ShotSpec } from '../core/gameplay';
import type { SoundDef } from './catalog';
import { MIX } from './mix';

// The bank matches each four-take pack to 0.30 at decode. Keep the crack on its own
// voice budget, with a single clustered strike per material for a fan of pellets.
const levels = { light: 0.68, rifle: 0.8, heavy: 0.93, buck: 0.76 } satisfies Record<NonNullable<ShotSpec['impactCaliber']>, number>;
const surfaces = ['concrete', 'metal', 'grate', 'glass', 'wood', 'dirt', 'armor'] as const;

export const bulletImpacts: SoundDef[] = Object.entries(levels).flatMap(([round, volume]) =>
  surfaces.map((material): SoundDef => {
    const id = `impact_${round}_${material}`;
    return {
      ...MIX.impact, id, kind: 'sample', loop: false, keepStart: true,
      files: [1, 2, 3, 4].map(take => `impacts/${id}_${take}.mp3`),
      fallback: material === 'wood' ? 'impact_dirt' : `impact_${material}`,
      volume, near: 12, far: 120, priority: 5, family: 'bulletImpact', familyMax: 8,
      perFrame: round === 'buck' ? 1 : 2, maxVoices: 4, pitchJitter: 0.04, send: 0.1,
    };
  }));
