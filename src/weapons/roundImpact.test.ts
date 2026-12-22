import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { DecalKind, SurfaceKind } from '../core/contracts';
import type { ModId, ShotSpec, WeaponId } from '../core/gameplay';
import { createFx } from '../fx';
import { moddedDef } from './mods';
import { fillShot } from './shot';
import { makeRange } from './testkit';

const forward = new Vector3(0, 0, -1);

// Follow a fitted shot through Rapier and the real FX recipe up to the decal buffer.
async function range(surface: SurfaceKind, thickness = 8) {
  const r = await makeRange();
  r.wall(-6, thickness, surface);
  r.ctx.fx = createFx(r.ctx);
  const marks: { kind: DecalKind; size: number }[] = [];
  r.ctx.render.decals.add = (kind, _at, _normal, size) => { marks.push({ kind, size }); };
  const shot: ShotSpec = { source: '', team: 'player', damage: 0 };
  function fire(id: WeaponId, mods: ModId[] = []) {
    const def = moddedDef(id, new Set(mods));
    fillShot(shot, def, def.damage, r.weapons.modifiers, r.player.eye);
    // Separate hits so that overlapping craters don't widen each other.
    const at = r.player.eye.clone().setX(marks.length * 0.5);
    r.combat.fireRay(at, forward, shot);
    return marks.at(-1)!.size;
  }
  return { r, fire, marks };
}

describe('bullet holes on cover', () => {
  it('sizes the chipped concrete by the fitted round, down to individual pellets', async () => {
    const { fire, marks } = await range('concrete');
    const pellet = fire('shotgun');
    const pistol = fire('sprig');
    const rifle = fire('awl');
    const fifty = fire('awl', ['awl50']);
    expect(marks.map(m => m.kind)).toEqual(['bullet', 'bullet', 'bullet', 'bullet']);
    expect(pellet).toBeLessThan(pistol);
    expect(pistol).toBeLessThan(rifle);
    expect(fifty).toBeGreaterThan(rifle);
    expect(fifty).toBeGreaterThan(3 * pistol);
    expect(fire('tacker')).toBeCloseTo(pistol);
  });

  it('sizes a mounted .50 and incoming pellets even when the shooter supplies no fitted weapon', async () => {
    const { r, fire, marks } = await range('concrete');
    const pistol = fire('sprig');
    const origin = new Vector3(3, 1, 0);
    r.combat.fireRay(origin, forward, { team: 'player', source: 'jackal_hmg', damage: 78 });
    r.combat.spawnProjectile({ origin: new Vector3(-3, 1, 0), velocity: new Vector3(0, 0, -80), kind: 'bullet', team: 'enemy', damage: 5, source: 'gunner' });
    r.run(0.2);
    expect(marks[1]!.size).toBeGreaterThan(3 * pistol);
    expect(marks[2]!.size).toBeLessThan(pistol);
  });

  it('dents steel on a stop, punches both faces on penetration and reserves pale spall for stone', async () => {
    const steel = await range('metal', 0.1);
    steel.fire('sprig');
    steel.fire('sabot');
    expect(steel.marks.map(m => m.kind)).toEqual(['bulletDent', 'bulletMetal', 'bulletMetal']);
    const stone = await range('concrete', 0.1);
    stone.fire('sabot');
    expect(stone.marks.map(m => m.kind)).toEqual(['bullet', 'exit']);
    expect(stone.marks[1]!.size).toBeGreaterThan(stone.marks[0]!.size);
  });

  it('distinguishes soil from timber on the same collider and leaves fracturing doors to their own system', async () => {
    const { r, fire, marks } = await range('dirt');
    fire('sprig');
    let door = false;
    r.ctx.world = { objects: { isWoodenStructure: () => true, isWoodenDoor: () => door, damageExplosive: () => false } } as unknown as typeof r.ctx.world;
    fire('sprig');
    door = true;
    fire('sprig');
    expect(marks.map(m => m.kind)).toEqual(['bulletDirt', 'bulletWood']);
  });
});
