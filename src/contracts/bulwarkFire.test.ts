/**
 * Bulwark and Decoy against real enemy fire (real Combat + Projectiles on Rapier, testkit.ts): an enemy rocket, bullet,
 * grenade or hitscan ray that crosses the wall from its front stops there and nothing behind is hurt; the player's own
 * rocket passes through from behind; an enemy round that meets a hologram hurts the hologram and not the player.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { PlayerDamage } from '../core/contracts';
import { makeRange } from '../weapons/testkit';
import { BULWARK_HP, BulwarkChip, DecoyChip } from './chipsTactical';
import type { Chips } from './chips';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** The player faces -z: the wall stands 3.2 m ahead and its front is toward the enemy at -z. */
const FACING_NEG_Z = Math.PI;

async function rig() {
  const range = await makeRange();
  const hurt: PlayerDamage[] = [];
  const p = range.player as unknown as { takeDamage(d: PlayerDamage): void; shotBlocker?: ((d: PlayerDamage) => boolean) | null; position: THREE.Vector3 };
  // Player.takeDamage asks `shotBlocker` first, as the real one does.
  p.takeDamage = d => { if (!p.shotBlocker?.(d)) hurt.push({ ...d }); };
  const chips = { registerHandler() {}, chargeChip() {}, rack: { fitted: [] as string[] } } as unknown as Chips;
  const bulwark = new BulwarkChip(range.ctx, chips);
  const decoy = new DecoyChip(range.ctx, chips);
  range.wall(-60, 1, 'concrete', 0, 40);
  range.wall(30, 1, 'concrete', 0, 40);
  return { range, hurt, bulwark, decoy, chips };
}

const rocket = (range: Awaited<ReturnType<typeof rig>>['range'], team: 'enemy' | 'player', from: THREE.Vector3, vel: THREE.Vector3) =>
  range.combat.spawnProjectile({
    origin: from, velocity: vel, kind: 'rocket', team, damage: 60, source: team === 'enemy' ? 'rocketeer' : 'rocket',
    explosion: { radius: 5, damage: 60, kind: team === 'enemy' ? 'enemy' : 'rocket', selfDamage: 1 }, lifetime: 5,
  });

describe('Bulwark stops enemy projectiles', () => {
  it('an enemy rocket goes off on the wall, the wall pays, and the player behind takes nothing; without the wall he does', async () => {
    const bare = await rig();
    rocket(bare.range, 'enemy', v(0, 1.1, -30), v(0, 0, 40));
    bare.range.run(2);
    expect(bare.hurt.length).toBeGreaterThan(0);

    const r = await rig();
    r.bulwark.placeAt(v(0, 0, -3.2), FACING_NEG_Z, BULWARK_HP, 12);
    rocket(r.range, 'enemy', v(0, 1.1, -30), v(0, 0, 40));
    r.range.run(2);
    const blast = r.range.record.blasts[0]!;
    expect(blast.z).toBeLessThan(-3.2); // on the enemy's side of the face
    expect(blast.z).toBeGreaterThan(-3.6);
    expect(r.hurt).toHaveLength(0);
    expect(r.bulwark.walls[0]!.hp).toBeLessThan(BULWARK_HP);
    // The nearest sparks are the wall's: an impact was drawn at the face.
    expect(r.range.record.blasts).toHaveLength(1);
  });

  it('enemy bullets and thrown grenades stop at the wall too', async () => {
    const r = await rig();
    const wall = r.bulwark.placeAt(v(0, 0, -3.2), FACING_NEG_Z, BULWARK_HP, 12);
    r.range.combat.spawnProjectile({ origin: v(0, 1.1, -25), velocity: v(0, 0, 90), kind: 'bullet', team: 'enemy', damage: 7, source: 'trooper', tracer: 'enemy', lifetime: 2 });
    r.range.run(1);
    expect(r.hurt).toHaveLength(0);
    expect(wall.hp).toBe(BULWARK_HP - 7);

    r.range.combat.spawnProjectile({
      origin: v(0, 1.2, -12), velocity: v(0, 0, 14), kind: 'grenade', team: 'enemy', damage: 50, source: 'grenadier', lifetime: 4, fuse: 2,
      explosion: { radius: 5, damage: 50, kind: 'enemy', selfDamage: 1 },
    });
    r.range.run(2.5);
    expect(r.hurt).toHaveLength(0);
    expect(wall.hp).toBeLessThan(BULWARK_HP - 7);
    expect(r.range.record.blasts.every(b => b.z < -3.2)).toBe(true);
  });

  it('an enemy hitscan ray ends at the wall with its tracer', async () => {
    const r = await rig();
    const wall = r.bulwark.placeAt(v(0, 0, -3.2), FACING_NEG_Z, BULWARK_HP, 12);
    const res = r.range.combat.fireRay(v(0, 1.1, -25), v(0, 0, 1), { damage: 20, source: 'sniper', team: 'enemy', tracer: 'enemy' });
    expect(res.end.z).toBeLessThan(-3.2);
    expect(res.end.z).toBeGreaterThan(-3.6);
    expect(r.hurt).toHaveLength(0);
    expect(wall.hp).toBe(BULWARK_HP - 20);
    const tracer = r.range.record.tracers.at(-1)!;
    expect(tracer.to.z).toBeLessThan(-3.2);
  });

  it('the player\'s own rocket and bullets pass through it from behind and out the front', async () => {
    const r = await rig();
    const wall = r.bulwark.placeAt(v(0, 0, -3.2), FACING_NEG_Z, BULWARK_HP, 12);
    rocket(r.range, 'player', v(0, 1.1, -1), v(0, 0, -40));
    r.range.run(3);
    expect(wall.hp).toBe(BULWARK_HP);
    // It flew on to the far wall at z = -60 (-59.5 for its face), not stopped at the shield.
    expect(r.range.record.blasts[0]!.z).toBeLessThan(-40);
  });

  it('a wall from `placeAt` retires only its own owner\'s earlier wall', async () => {
    const r = await rig();
    r.bulwark.placeAt(v(0, 0, -3), FACING_NEG_Z, BULWARK_HP, 12, 'a');
    r.bulwark.placeAt(v(5, 0, -3), FACING_NEG_Z, BULWARK_HP, 12, 'b');
    r.bulwark.placeAt(v(9, 0, -3), FACING_NEG_Z, BULWARK_HP, 12, 'a');
    expect(r.bulwark.walls.map(w => w.owner)).toEqual(['b', 'a']);
  });
});

describe('a Decoy takes the fire meant for the player', () => {
  it('an enemy bullet and an enemy rocket that meet the hologram hurt it, not the player', async () => {
    const r = await rig();
    const clone = r.decoy.spawnAt(v(10, 0, -10), 0, false);
    const hp = clone.hp;
    // A bullet from -z along x = 10 meets the hologram at z = -10 on its way past.
    r.range.combat.spawnProjectile({ origin: v(10, 1.2, -25), velocity: v(0, 0, 90), kind: 'bullet', team: 'enemy', damage: 7, source: 'trooper', lifetime: 2 });
    r.range.run(1);
    expect(clone.hp).toBe(hp - 7);
    // A hitscan ray too.
    r.range.combat.fireRay(v(10, 1.2, -25), v(0, 0, 1), { damage: 11, source: 'sniper', team: 'enemy' });
    expect(clone.hp).toBe(hp - 18);
    // A rocket's blast.
    rocket(r.range, 'enemy', v(10, 1.2, -25), v(0, 0, 40));
    r.range.run(2);
    expect(clone.hp).toBeLessThan(hp - 18);
    expect(r.hurt).toHaveLength(0);
  });
});
