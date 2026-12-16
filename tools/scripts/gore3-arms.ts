/** Run with npx tsx tools/scripts/gore3-arms.ts. The same stand-in, seed,
 * hands, scene and 120 Hz timeline must produce the same rows on both paths.
 * This detects a change in choreography, not prop clipping in the live map. */
import { SCENES } from '../../src/enemies/outpost/executions/registry';
import { LIES, armCheck, type Lie } from '../../src/enemies/outpost/executions/armCheck';
import { DevFlags, GORE3_KEYS } from '../../src/core/devflags';
import { Gore4 } from '../../src/core/gore4';
import { Gore5 } from '../../src/core/gore5';
import { mulberry32 } from '../../src/core/math';

const random = Math.random;
const original = { ...DevFlags };
const continuity = { ...Gore4 };
const newPass = { ...Gore5 };
let variants = 0, samples = 0;
const existingWarnings: string[] = [];
const changed: string[] = [];
try {
  for (const scene of SCENES) {
    for (const body of scene.bodies.length ? scene.bodies : ['stand'] as const) {
      const lies: readonly (Lie | undefined)[] = body === 'downed' ? LIES : [body === 'floor' ? 'front' : undefined];
      for (const lie of lies) {
        const sample = (on: boolean) => {
          for (const key of GORE3_KEYS) DevFlags[key] = on;
          for (const key of Object.keys(Gore4) as (keyof typeof Gore4)[]) Gore4[key] = on;
          for (const key of Object.keys(Gore5) as (keyof typeof Gore5)[]) Gore5[key] = on;
          Math.random = mulberry32(71);
          return armCheck(scene, body, { lie, type: scene.id === 'takedownBrute' ? 'brute' : 'trooper' });
        };
        const before = sample(false), after = sample(true);
        variants++;
        samples += before.rows.length;
        if (before.over.length) existingWarnings.push([scene.id, body, lie].filter(Boolean).join('/'));
        if (JSON.stringify(before) !== JSON.stringify(after)) changed.push([scene.id, body, lie].filter(Boolean).join('/'));
      }
    }
  }
} finally {
  Math.random = random;
  Object.assign(DevFlags, original);
  Object.assign(Gore4, continuity);
  Object.assign(Gore5, newPass);
}
console.log(JSON.stringify({ scenes: SCENES.length, variants, samples, existingWarnings, changed }));
if (changed.length) process.exitCode = 1;
