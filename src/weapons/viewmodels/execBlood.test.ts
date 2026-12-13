/**
 * A katana execution leaves the player's own sword as it was (bug fix, branch katana/engine-fix): the scene's kill is close,
 * so the rig's rule "a close kill throws blood on the weapon in the hands" put a coat on the sword while it was put away
 * under the scene's own katana, and the sword was drawn back bloody at the scene's end. The scene's prop carries its own
 * blood and the blood shake cleans it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BloodCoat } from './blood';
import { Rig } from './rig';

/** Just what `Rig.spatterView` reads: the weapon out, its coats, both arms' hand bones and the execution's hand layer. */
function rigLike(id: string, owns: boolean) {
  const bones = () => [0, 1, 2, 3].map(() => new THREE.Object3D());
  return {
    def: { id, model: { root: new THREE.Object3D() } },
    coats: new Map<string, BloodCoat>(),
    handCoats: [new BloodCoat(), new BloodCoat()],
    armR: { bones: bones() },
    armL: { bones: bones() },
    bloodClock: 10,
    execHands: { owns },
  };
}
const spatter = (r: ReturnType<typeof rigLike>, blade = false): void =>
  (Rig.prototype as unknown as { spatterView(this: unknown, d: THREE.Vector3, a: number, b?: boolean): void }).spatterView.call(r, new THREE.Vector3(0, 0, -1), 0.95, blade);

describe('the player\'s sword through a katana execution', () => {
  it('takes no blood while the scene owns the arms; the gloves still do', () => {
    const r = rigLike('sword', true);
    spatter(r);
    spatter(r, true);
    expect(r.coats.get('sword')?.most(10) ?? 0).toBe(0);
    expect(r.handCoats[0]!.most(10)).toBeGreaterThan(0);
  });

  it('out of a scene a close kill still bloodies it, and in a scene any other gun keeps the old rule', () => {
    const free = rigLike('sword', false);
    spatter(free);
    expect(free.coats.get('sword')!.most(10)).toBeGreaterThan(0.5);
    const pistol = rigLike('pistol', true);
    spatter(pistol);
    expect(pistol.coats.get('pistol')!.most(10)).toBeGreaterThan(0.5);
  });
});

it('keeps close spatter off the scene, protected hits and distant targets and limits a volley', () => {
  let coats = 0;
  const r = Object.assign(Object.create(Rig.prototype), rigLike('smg', true), {
    ctx: { player: { eye: new THREE.Vector3() } },
    nextSpray: 0,
    spatter: () => coats++,
  });
  const hit = { source: 'smg', type: 'bullet', point: new THREE.Vector3(0, 0, 1), surface: { part: -1 } };
  const result = { dealt: 20 };
  r.onStrike({}, hit, result);
  r.execHands.owns = false;
  for (const key of ['blocked', 'killed', 'killSoon', 'doomed']) r.onStrike({}, hit, { ...result, [key]: true });
  r.onStrike({}, { ...hit, surface: { part: 1 } }, result);
  r.onStrike({}, { ...hit, point: new THREE.Vector3(0, 0, 4) }, result);
  r.onStrike({ machine: true }, hit, result);
  for (const load of ['rubber', 'flash']) {
    r.onStrike({}, { ...hit, load }, result);
    r.onKill({ enemy: {}, damage: { ...hit, load } });
  }
  r.onStrike({}, { ...hit, source: 'other' }, result);
  expect(coats).toBe(0);
  for (let i = 0; i < 8; i++) r.onStrike({}, hit, result);
  expect(coats).toBe(1);
  r.bloodClock += 0.13;
  r.onStrike({}, hit, result);
  expect(coats).toBe(2);
});
