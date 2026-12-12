/**
 * The katana's additions to the scene contract (katana plan section 5, piece E1): the blade's ranges and length, the new
 * fields' checks, the steps and the let-go look as sampled, and the new points on him.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import type { CharacterInstance } from '../../../core/contracts';
import { isSound } from './index';
import { placeholder } from './placeholder';
import {
  EXEC_IDS, FRAMING_RANGE_BLADE, KATANA_IDS, MAX_LENGTH_BLADE, checkScene, sampleFree, sampleSteps, topOf, victimPoint,
  type ExecScene, type StepKey,
} from './scene';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const katana = (o: Partial<ExecScene> = {}): ExecScene => ({ ...placeholder('katanaRise'), placeholder: false, ...o });

/** A standing Trooper's bones as the rig puts them (no animation), facing +Z. */
function trooper(yaw = 0): CharacterInstance {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  root.rotation.y = yaw;
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  return { rig, root, bones, severed: new Set() } as unknown as CharacterInstance;
}

describe('the katana\'s scene contract', () => {
  it('fourteen katana ids, each a placeholder offered only with the katana', () => {
    expect(KATANA_IDS).toEqual(['katanaStab', 'katanaDraw', 'katanaBehead', 'katanaSkewer', 'katanaCuts', 'katanaRise', 'katanaDisarm', 'katanaSpin', 'katanaFace', 'katanaBash', 'katanaBisect', 'katanaYSplit', 'katanaReversal', 'katanaFours']);
    expect(EXEC_IDS.slice(0, 7)).toEqual(['pistol', 'knife', 'grenade', 'headRip', 'floorPistol', 'floorKnife', 'stomp']);
    for (const id of KATANA_IDS) {
      const s = placeholder(id);
      expect(s.weapons).toEqual(['sword']);
      expect(s.blade).toBe(true);
      expect(checkScene(s, sounds)).toEqual([]);
    }
    expect(placeholder('katanaStab').ground).toEqual({ anchor: 'core' });
    expect(placeholder('stomp').ground).toEqual({ anchor: 'head' });
  });

  it('a blade scene may run to 2.1 s and stand 1.5 m off; any other keeps 1.6 s and its own distances', () => {
    expect(MAX_LENGTH_BLADE).toBe(2.1);
    expect(FRAMING_RANGE_BLADE.stand.dist).toEqual([0.5, 1.5]);
    expect(FRAMING_RANGE_BLADE.kneel.dist).toEqual([0.45, 1.3]);
    expect(FRAMING_RANGE_BLADE.floor.dist).toEqual([0.45, 0.9]);
    expect(FRAMING_RANGE_BLADE.downed.dist).toEqual([0.45, 0.9]);
    const long = katana({ length: 2.05, drawAt: 1.88, framing: { stand: { dist: 1.4, aim: 'sternum', drop: 0 }, kneel: { dist: 1.2, aim: 'nape', drop: 0.1 } } });
    expect(checkScene(long, sounds)).toEqual([]);
    expect(checkScene({ ...long, length: 2.2 }, sounds).join('\n')).toMatch(/length 2.2 not in \(0, 2.1\]/);
    const notBlade = { ...long, blade: false };
    const problems = checkScene(notBlade, sounds).join('\n');
    expect(problems).toMatch(/length 2.05 not in \(0, 1.6\]/);
    expect(problems).toMatch(/stand dist 1.4/);
  });

  it('checks the new fields: steps in order, cuts inside the scene, slice normals of length 1, at most 3 more planes', () => {
    const kill = placeholder('katanaRise').kill!;
    const bad = katana({
      steps: [{ t: 0.3, fwd: 1, right: 0 }, { t: 0.2, fwd: 0, right: 0 }],
      cuts: [{ from: 0.3, to: 0.2 }, { from: 0.1, to: 0.6 }],
      turns: [{ from: 0.2, to: 0.9 }],
      kill: {
        ...kill,
        slice: { at: 'sternum', normal: [0.8, 0.8, 0] },
        more: [1, 2, 3, 4].map(() => ({ at: 'belly' as const, normal: [0, 1, 0] as const })),
      },
    });
    const problems = checkScene(bad, sounds).join('\n');
    expect(problems).toMatch(/steps keys out of time order/);
    expect(problems).toMatch(/cut 0.3..0.2 ends before it starts/);
    expect(problems).toMatch(/cut 0.1..0.6 outside the scene/);
    expect(problems).toMatch(/cuts out of time order/);
    expect(problems).toMatch(/turn 0.2..0.9 not inside the scene/);
    expect(problems).toMatch(/slice normal \[0.8, 0.8, 0\] is 1.131 long, not 1/);
    expect(problems).toMatch(/4 more planes, at most 3/);
    const good = katana({ cuts: [{ from: 0.1, to: 0.18 }], kill: { ...kill, slice: { at: 'sternum', normal: [0.8, -0.6, 0] }, more: [{ at: 'belly', normal: [0, 1, 0] }] } });
    expect(checkScene(good, sounds)).toEqual([]);
    expect(checkScene(katana({ kill: { ...kill, more: [{ at: 'belly', normal: [0, 1, 0] }] } }), sounds).join('\n')).toMatch(/more planes with no slice/);
    expect(checkScene(katana({ ground: { anchor: 'core' } }), sounds).join('\n')).toMatch(/ground on a body that is not lying down/);
    expect(checkScene(katana({ cuts: [{ from: 0.1, to: 0.18, thrust: true, flat: true }] }), sounds).join('\n')).toMatch(/both a thrust and flat/);
  });
});

describe('the steps and the let-go look, as sampled', () => {
  const DASH: readonly StepKey[] = [{ t: 0.38, fwd: 0, right: 0 }, { t: 0.5, fwd: 2.9, right: -0.45, ease: 'out' }];
  it('the player is on each key at its time, and nowhere else first', () => {
    const v = new THREE.Vector3();
    expect(sampleSteps(DASH, 0.1, v).toArray()).toEqual([0, 0, 0]);
    expect(sampleSteps(DASH, 0.38, v).toArray()).toEqual([0, 0, 0]);
    sampleSteps(DASH, 0.5, v);
    expect(v.x).toBeCloseTo(2.9, 9);
    expect(v.z).toBeCloseTo(-0.45, 9);
    sampleSteps(DASH, 1.5, v);
    expect(v.x).toBeCloseTo(2.9, 9);
    // The floor under the keys follows them: a key 0.3 m up.
    sampleSteps(DASH, 0.5, v, [0, 0.3], 0);
    expect(v.y).toBeCloseTo(0.3, 9);
    // No steps: the spot.
    expect(sampleSteps(undefined, 0.4, v, undefined, 0.2).toArray()).toEqual([0, 0.2, 0]);
  });
  it('free is 0 with no keys that set it, and blends between keys', () => {
    expect(sampleFree([], 0.5)).toBe(0);
    expect(sampleFree([{ t: 0.2, yaw: 0.1 }], 0.5)).toBe(0);
    const keys = [{ t: 0.3, free: 0 }, { t: 0.4, free: 1, ease: 'linear' as const }, { t: 0.8, free: 1 }, { t: 1.0, free: 0, ease: 'linear' as const }];
    expect(sampleFree(keys, 0.2)).toBe(0);
    expect(sampleFree(keys, 0.35)).toBeCloseTo(0.5, 9);
    expect(sampleFree(keys, 0.6)).toBe(1);
    expect(sampleFree(keys, 0.9)).toBeCloseTo(0.5, 9);
    expect(sampleFree(keys, 1.2)).toBe(0);
  });
});

describe('the new points on him', () => {
  const v = (char: CharacterInstance, p: Parameters<typeof victimPoint>[1]) => victimPoint(char, p, undefined, new THREE.Vector3());
  it('core is the chest bone; nape behind the neck, throat in front; the flanks either side of the belly; gun between his hands', () => {
    const c = trooper();
    const chest = new THREE.Vector3().setFromMatrixPosition(c.bones[2]!.matrixWorld);
    expect(v(c, 'core').distanceTo(chest)).toBeLessThan(1e-6);
    const nape = v(c, 'nape'), throat = v(c, 'throat');
    // He faces +Z: the nape is behind (lower z) the throat, at the neck's height, 10 to 14 cm apart.
    expect(nape.z).toBeLessThan(throat.z);
    expect(throat.distanceTo(nape)).toBeGreaterThan(0.09);
    expect(throat.distanceTo(nape)).toBeLessThan(0.15);
    expect(nape.y).toBeGreaterThan(v(c, 'sternum').y);
    expect(nape.y).toBeLessThan(v(c, 'chin').y + 0.1);
    // flankL is his left: +X when he faces +Z.
    const l = v(c, 'flankL'), r = v(c, 'flankR');
    expect(l.x).toBeGreaterThan(0.1);
    expect(r.x).toBeLessThan(-0.1);
    expect(Math.abs(l.y - v(c, 'belly').y)).toBeLessThan(0.05);
    const gun = v(c, 'gun');
    expect(gun.distanceTo(v(c, 'wristL').lerp(v(c, 'wristR'), 0.5))).toBeLessThan(1e-6);
  });
  it('topOf: straight above the bone on his body, wherever he lies', () => {
    // Standing: the top of the chest's ellipsoid is above the chest bone.
    const c = trooper();
    const top = topOf(c, 'core', new THREE.Vector3());
    const chest = v(c, 'core');
    expect(top.x).toBeCloseTo(chest.x, 6);
    expect(top.z).toBeCloseTo(chest.z, 6);
    expect(top.y - chest.y).toBeGreaterThan(0.15);
    // Lying on his back (rotated so his front faces up): the top is the chest's front, about 12 cm above the bone.
    const lying = trooper();
    lying.root.rotation.x = -Math.PI / 2;
    lying.root.updateMatrixWorld(true);
    const t2 = topOf(lying, 'core', new THREE.Vector3());
    const b2 = v(lying, 'core');
    expect(t2.y - b2.y).toBeGreaterThan(0.09);
    expect(t2.y - b2.y).toBeLessThan(0.15);
  });
});
