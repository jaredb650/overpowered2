/**
 * The Mattock (docs/proposals/mattock.md): its row, its family place, its shop rows and Endless Humans locks, the distance fling
 * (spin once a body a pull, never from a stray pellet at range), the momentum bleed (never a shove), the pump's sounds on the
 * forend's stops, and every mod's numbers.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { EnemyInstance, ModId, ShotSpec } from '../core/gameplay';
import { MOD_WARES, WEAPON_WARES, lockWave } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { BLAST, tearsWaist } from '../enemies/blast';
import { throwShare } from '../gore/rag';
import { wearScaleOf } from '../gore/wounds';
import { MOVE } from '../player/tuning';
import { lookup } from '../audio/catalog';
import { TUNING, WEAPONS } from './data';
import { familyOfSlot } from './families';
import {
  BLEED, EMPTY_RACK, FLASH, FLING, PUMP, RELOAD, RUBBER, SOUND_PEAK, bleedBonus, emptyRackCues, flingAt, flingForce, flingTorque,
  BOSS_PULL_CAP, PULL_CAP, SLUG, groundCapAt, inBowlingLane, isSlugHit, pathDistance, slugThrow, isBlunt, pelletShare, pullCapOf, pumpCues, rumbleAt, spinNeeds, RUMBLE,
} from './mattock';
import { MAX_RAYS } from '../net/world/remoteFire';
import { MattockFire } from './mattockFire';
import { MATTOCK_BRAKE, MATTOCK_DUCKBILL, MATTOCK_GREASE, MATTOCK_POUND, MATTOCK_RIBBED, MATTOCK_SLICK, MATTOCK_STOCK, MODS, MOD_ORDER, moddedDef, modShutOut, modsClash } from './mods';
import { SeededRandom, randomInCone, randomInSpread } from '../core/math';
import { REMOTE_MODS } from './watch';
import { MATTOCK_TRAILS, TRACERS } from '../fx/recipes/muzzle';
import { SLUG_TRACER } from '../fx/recipes/mattockSlug';
import { BORE, CAVITY as CAVITY_STEPS, boreOf } from '../gore/openings';
import { CAVITY, cavityOf } from '../gore/cavitation';

const row = WEAPONS.mattock;
const fit = (...mods: ModId[]) => moddedDef('mattock', new Set(mods));
const MATTOCK_MODS = MOD_ORDER.filter(id => MODS[id].weapon === 'mattock');

describe('the Mattock row', () => {
  // The crowd-clearer (owner, 2026-12-03): was 13 x 32 in a 0.06 cone, which killed one man as every shotgun does and a packed
  // horde three or four at a time. Now 40 x 34 in 0.14 (7 to 9 of 28 husks a blast, tools/scripts/mattock-crowd.mjs).
  it('is the giga pump: four fat shells of 40 x 34 (a wall of shot for crowds), its own 0.14 cone, a 0.95 s pump, shell by shell', () => {
    expect(row.slot).toBe(2);
    expect(row.base).toBe('shotgun');
    expect(row.magSize).toBe(4);
    expect(row.pellets).toBe(40);
    expect(row.damage).toBe(34);
    expect(row.pellets * row.damage).toBe(1360);
    expect(row.spread).toBe(0.14);
    expect(row.force).toBe(42);
    expect(row.interval).toBe(0.95);
    expect(row.fling).toBe(true);
    expect(row.bleed).toBe(true);
    expect(row.shellReload).toBeDefined();
    // Never touched: the other shotguns keep their own spread.
    expect(WEAPONS.shotgun.spread).toBe(0.05);
    expect(WEAPONS.thresher.spread).toBe(0.056);
    expect(WEAPONS.deuce.spread).toBe(0.075);
    expect(WEAPONS.billhook.spread).toBe(0.05);
  });

  it('is the crowd-clearer: far more pellets than any other shotgun, in a far wider cone, a crowd across at 10 m', () => {
    for (const id of ['shotgun', 'thresher', 'deuce', 'billhook'] as const) {
      const other = WEAPONS[id];
      expect(row.pellets, id).toBeGreaterThanOrEqual(other.pellets * (other.altBoth ? other.magSize : 1) * 2.5);
      expect(row.spread, id).toBeGreaterThan(other.spread * 1.8);
    }
    // Two husks need two pellets each: each pellet does more than half a Crucible husk's 50.
    expect(row.damage * 2).toBeGreaterThanOrEqual(50);
    // The cone (a half-angle) is over 2.5 m across at 10 m: three or four men shoulder to shoulder.
    expect(2 * Math.tan(row.spread) * 10).toBeGreaterThan(2.5);
  });

  it('puts no more than the slug\'s blow into one body a pull, and all of it into a crowd\'s', () => {
    expect(PULL_CAP).toBe(520);
    expect(PULL_CAP).toBe(fit('mattockSlug').damage);
    expect(pelletShare(4, row.damage)).toBe(1);
    expect(pelletShare(15, row.damage)).toBe(1);
    expect(pelletShare(40, row.damage) * 40 * row.damage).toBeCloseTo(PULL_CAP, 6);
    // In a pull: one man who takes every pellet takes 520 in all; a crowd's men take 34 a pellet.
    const one = body(1);
    const all = world(Array(40).fill({ enemy: one, distance: 2 }));
    expect(damages(all, 40, 34).reduce((a, b) => a + b, 0)).toBeCloseTo(PULL_CAP, 6);
    const men = Array.from({ length: 10 }, (_, i) => body(10 + i));
    const crowd = world(Array.from({ length: 40 }, (_, i) => ({ enemy: men[i % 10]!, distance: 6 })));
    expect(damages(crowd, 40, 34).every(d => d === 34)).toBe(true);
    // A perk's multiplier still multiplies: twice the damage, twice the cap.
    expect(damages(world(Array(40).fill({ enemy: one, distance: 2 })), 40, 68).reduce((a, b) => a + b, 0)).toBeCloseTo(PULL_CAP * 2, 6);
    // A pellet planned into no body keeps its whole damage.
    expect(damages(world([null]), 40, 34)[0]).toBe(34);
  });

  it('sends at most 12 pellets of a pull into bodies it has already killed (the old 13 could); the rest pass their corpses by', () => {
    const one = body(1) as { alive: boolean };
    const fire = world(Array(40).fill({ enemy: one, distance: 2 }));
    fire.plan(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), row.spread, Math.random, 40);
    const shot = { damage: 34, source: 'mattock', team: 'player' } as ShotSpec;
    const skipped: boolean[] = [];
    for (let i = 0; i < 40; i++) {
      // He dies to the third pellet.
      if (i === 3) one.alive = false;
      fire.aim(i, shot, row, false);
      skipped.push(shot.skipCorpses === true);
    }
    expect(skipped.slice(0, 3 + 12).some(Boolean)).toBe(false);
    expect(skipped.slice(3 + 12).every(Boolean)).toBe(true);
    // The next pull starts over.
    one.alive = false;
    fire.plan(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), row.spread, Math.random, 40);
    fire.aim(0, shot, row, false);
    expect(shot.skipCorpses).toBeUndefined();
  });

  it('is last on key 2, after the Billhook', () => {
    expect(familyOfSlot(2)).toEqual(['shotgun', 'thresher', 'deuce', 'billhook', 'mattock']);
  });

  it('reloads empty to full in 2.65 s, and its shell sound starts early enough to land on the seat', () => {
    const sr = row.shellReload!;
    expect(sr.start + 4 * sr.perShell + sr.emptyRack).toBeCloseTo(2.65, 6);
    expect(sr.perShell).toBe(RELOAD.perShell);
    expect(sr.shellLead).toBe(SOUND_PEAK.shell);
    // The owner's shell recording is 0.30 s long: it fits inside a 0.45 s shell.
    expect(SOUND_PEAK.shell).toBeLessThan(sr.perShell);
    expect(sr.shellSound).toBe('mattock_shell_in');
  });

  it('lands each rack sound\'s loudest moment on the forend\'s stop, plain and greased', () => {
    for (const scale of [1, MATTOCK_GREASE]) {
      const [back, home] = pumpCues(scale);
      expect(back![1]).toBe('mattock_rack_back');
      expect(back![0] + SOUND_PEAK.back).toBeCloseTo(PUMP.back * scale, 3);
      expect(home![0] + SOUND_PEAK.forward).toBeCloseTo(PUMP.home * scale, 3);
      // The forend is home before the next shot can leave.
      expect(PUMP.home * scale).toBeLessThan(row.interval * scale);
    }
    const [back, home] = emptyRackCues();
    expect(back![0] * RELOAD.emptyRack + SOUND_PEAK.back).toBeCloseTo(EMPTY_RACK.back, 3);
    expect(home![0] * RELOAD.emptyRack + SOUND_PEAK.forward).toBeCloseTo(EMPTY_RACK.home, 3);
  });

  it('has the owner\'s four sounds in the catalogue, levelled by measured loudness', () => {
    for (const id of ['mattock_shot', 'mattock_rack_back', 'mattock_rack_forward', 'mattock_shell_in']) {
      const def = lookup(id);
      expect(def, id).toBeDefined();
      expect(def!.file, id).toBe(`guns/${id}.mp3`);
    }
    expect(row.sounds[0]!.id).toBe('mattock_shot');
  });

  it('is sold for 2000 at catalogue wave 8: wave 4 in Endless Humans, 8 in the Crucible', () => {
    expect(WEAPON_WARES.mattock).toMatchObject({ price: 2000, wave: 8 });
    expect(lockWave('outpost', 8)).toBe(4);
    expect(lockWave('crucible', 8)).toBe(8);
  });
});

describe('the distance fling', () => {
  it('is full up close, smooth, and gone by 22 m', () => {
    expect(flingAt(0)).toBe(1);
    expect(flingAt(FLING.near)).toBe(1);
    expect(flingAt(FLING.far)).toBe(0);
    expect(flingAt(40)).toBe(0);
    let last = 1;
    for (let d = 0; d <= 25; d += 0.5) {
      const f = flingAt(d);
      expect(f).toBeLessThanOrEqual(last + 1e-9);
      last = f;
    }
    expect(flingAt(10)).toBeCloseTo(0.69, 1);
    expect(flingAt(15)).toBeCloseTo(0.31, 1);
  });

  it('pushes a pellet 15 times its row up close and as the row at range', () => {
    expect(flingForce(row.force, 1)).toBeCloseTo(row.force * FLING.push, 6);
    expect(flingForce(row.force, 30)).toBeCloseTo(row.force, 6);
  });

  it('spins at 3.8 up close (past the Hyper Mag\'s 2.4) and nothing at range', () => {
    expect(flingTorque(1)).toBeCloseTo(3.8, 6);
    expect(flingTorque(21)).toBe(0);
    expect(flingTorque(30, 0.8)).toBe(0);
    expect(flingTorque(1, 0.8)).toBeCloseTo(4.6, 6);
  });

  it('lifts the throw past the Hyper Mag only with bled momentum, and leaves the Hyper Mag where it was', () => {
    expect(throwShare(2.2)).toBe(1);
    expect(throwShare(2.4)).toBe(1);
    expect(throwShare(1.1)).toBeCloseTo(0.5, 6);
    // The Mattock point blank: 13.5 m/s where the Hyper Mag throws 10; with a bled jump behind it, up to 15.
    expect(throwShare(3.8)).toBeCloseTo(1.7, 6);
    expect(throwShare(9)).toBe(2);
  });

  it('tears a point-blank waist one kill in five, where the pump\'s is one in twenty', () => {
    const hit = { type: 'pellet', source: 'mattock' } as Parameters<typeof tearsWaist>[0];
    expect(tearsWaist(hit, 'abdomen', 200, () => 0.15)).toBe(true);
    expect(tearsWaist({ ...hit, source: 'shotgun' }, 'abdomen', 200, () => 0.15)).toBe(false);
    expect(BLAST.pointBlankWaistBy.mattock).toBe(0.2);
  });
});

/** A world with bodies standing along the aim: each pellet `i` meets `hits[i]` (or nothing), at its distance. */
function world(hits: readonly ({ enemy: EnemyInstance; distance: number } | null)[]) {
  let i = 0;
  const ctx = {
    enemies: { raycast: () => { const h = hits[i++ % hits.length]; return h ? { ...h, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: 0, region: 'chest' } : null; } },
    physics: { raycast: () => null },
    gore: { raycastCorpses: () => null },
  } as unknown as Ctx;
  return new MattockFire(ctx);
}
const body = (uid: number, isBoss = false) => ({ uid, alive: true, isBoss }) as unknown as EnemyInstance;

/** What each pellet of a pull of `pellets` does, the shot starting at `damage` a pellet, with the row `def`. */
function damages(fire: MattockFire, pellets: number, damage: number, def = row): number[] {
  fire.plan(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), def.spread, Math.random, pellets);
  const shot = { damage, source: 'mattock', team: 'player' } as ShotSpec;
  const out: number[] = [];
  for (let i = 0; i < pellets; i++) {
    fire.aim(i, shot, def, false);
    out.push(shot.damage);
  }
  return out;
}

function torques(fire: MattockFire, pellets: number, def = row): (number | undefined)[] {
  const eye = new THREE.Vector3();
  const fwd = new THREE.Vector3(0, 0, -1);
  fire.plan(eye, fwd, def.spread, Math.random, pellets);
  const shot = { damage: 0, source: 'mattock', team: 'player' } as ShotSpec;
  const out: (number | undefined)[] = [];
  for (let i = 0; i < pellets; i++) {
    fire.aim(i, shot, def, false);
    out.push(shot.ragdollTorque);
  }
  return out;
}

describe('the fling, a pull at a time', () => {
  it('spins a body once a pull, however many pellets it takes', () => {
    const a = body(1);
    const t = torques(world(Array(40).fill({ enemy: a, distance: 2 })), 40);
    expect(t.filter(x => x !== undefined)).toHaveLength(1);
    expect(t[0]).toBeCloseTo(3.8, 6);
  });

  // The wall (owner, 2026-12-03): a crowd's men take three to six pellets each, and each of them is thrown; it was a third of
  // the pull (5 of 13), which no man in a crowd reaches with 40 pellets in the wide cone.
  it('never throws a man a stray pellet or two reached, near or far, but throws every man of a crowd the wall hits', () => {
    expect(spinNeeds(40)).toBe(4);
    expect(spinNeeds(44)).toBe(5);
    expect(spinNeeds(13)).toBe(3);
    expect(spinNeeds(8)).toBe(3);
    expect(spinNeeds(1)).toBe(1);
    const a = body(1);
    const far = torques(world([...Array(10).fill({ enemy: a, distance: 25 }), ...Array(30).fill(null)]), 40);
    expect(far.every(x => x === undefined)).toBe(true);
    const three = torques(world([...Array(3).fill({ enemy: a, distance: 4 }), ...Array(37).fill(null)]), 40);
    expect(three.every(x => x === undefined)).toBe(true);
    const four = torques(world([...Array(4).fill({ enemy: a, distance: 4 }), ...Array(36).fill(null)]), 40);
    expect(four.filter(x => x !== undefined)).toHaveLength(1);
    // Ten men of a crowd at 6 m, four pellets each: all ten thrown.
    const men = Array.from({ length: 10 }, (_, i) => body(10 + i));
    const crowd = torques(world(Array.from({ length: 40 }, (_, i) => ({ enemy: men[i % 10]!, distance: 6 }))), 40);
    expect(crowd.filter(x => x !== undefined)).toHaveLength(10);
  });

  it('spins two bodies once each when the pattern splits between them', () => {
    const a = body(1), b = body(2);
    const t = torques(world([...Array(21).fill({ enemy: a, distance: 3 }), ...Array(19).fill({ enemy: b, distance: 5 })]), 40);
    expect(t.filter(x => x !== undefined)).toHaveLength(2);
  });

  it('spins a slug\'s one round, and never a rubber round or a flash shell', () => {
    const a = body(1);
    expect(torques(world([{ enemy: a, distance: 2 }]), 1, fit('mattockSlug'))[0]).toBeGreaterThan(0);
    expect(torques(world([{ enemy: a, distance: 2 }]), 1, fit('mattockRubber'))[0]).toBeUndefined();
    expect(torques(world([{ enemy: a, distance: 2 }]), 1, fit('mattockFlash'))[0]).toBeUndefined();
  });
});

const mover = (vx: number, vy: number, vz: number, grounded: boolean) => ({
  velocity: new THREE.Vector3(vx, vy, vz), grounded, sliding: false, dashing: false, wallRunning: false, mantling: false,
  forward: new THREE.Vector3(0, 0, -1), modifiers: { speed: 1 },
}) as unknown as ConstructorParameters<typeof Object>[0];

describe('the shake', () => {
  it('kicks, shakes and punches harder than before, with a low rumble that dies inside 0.4 s, all halved by the brake', () => {
    expect(row.kick).toBe(0.064);
    expect(row.shake).toBe(0.095);
    expect(row.fovPunch).toBe(5.6);
    expect(RUMBLE.seconds).toBeLessThan(0.7);
    expect(rumbleAt(RUMBLE.seconds, 1)).toBe(0);
    let peak = 0;
    for (let t = 0; t < RUMBLE.seconds; t += 0.002) peak = Math.max(peak, Math.abs(rumbleAt(t, 1)));
    expect(peak).toBeGreaterThan(RUMBLE.amp * 0.5);
    const b = fit('mattockBrake');
    expect(b.shake / row.shake).toBeCloseTo(0.5, 6);
    expect(b.kick / row.kick).toBeCloseTo(0.5, 6);
  });

  it('flashes per barrel: plain, a sawn-off fireball, a long jet, side ports through the brake (which wins)', () => {
    expect(row.muzzle).toBe('mattock');
    expect(fit('mattockSawn').muzzle).toBe('mattockSawn');
    expect(fit('mattockLong').muzzle).toBe('mattockLong');
    expect(fit('mattockSawn', 'mattockBrake').muzzle).toBe('mattockBrake');
    expect(fit('mattockLong', 'mattockBrake').muzzle).toBe('mattockBrake');
  });

  it('sits level with the pump on the ladder, never under it (owner: "almost too loud" at 0.72; the crunch carries it)', () => {
    // The catalog's volume times the file's measured loudness (analyze.ts `loudness`), as `shot()` levels guns. Through the real
    // mixer (tools/scripts/mattock-audio-peak.mjs, 400 ms after the limiter) 0.42 is -7.5 dB against the pump's -7.7 to -7.9.
    const level = (id: string, loud: number) => lookup(id)!.volume * loud;
    const db = 20 * Math.log10(level('mattock_shot', 0.4755) / level('pump_shotgun_shot', 0.3));
    expect(db).toBeGreaterThanOrEqual(0);
    expect(db).toBeLessThan(1);
    // The brake's crack scales with it.
    const crack = fit('mattockBrake').sounds[1]!;
    expect(crack.id).toBe('billhook_shot');
    expect(crack.volume).toBeCloseTo(0.26, 6);
  });
});

describe('the momentum bleed', () => {
  it('never shoves the player back: standing still, firing changes nothing', () => {
    const fire = world([null]);
    for (const grounded of [true, false]) {
      const p = mover(0, 0, 0, grounded);
      expect(fire.bleed(p)).toBe(0);
      expect(p.velocity.length()).toBe(0);
    }
  });

  it('cuts running speed forward on the ground to 45% of a run, and holds it down a moment', () => {
    const fire = world([null]);
    const p = mover(0, 0, -MOVE.runSpeed, true);
    const taken = fire.bleed(p);
    expect(-p.velocity.z).toBeCloseTo(BLEED.groundCap * MOVE.runSpeed, 6);
    expect(taken).toBeCloseTo(MOVE.runSpeed * (1 - BLEED.groundCap), 6);
    // The legs win it back; the hold keeps it under the cap that eases back over 0.35 s.
    p.velocity.z = -MOVE.runSpeed;
    fire.hold(0.05, p);
    expect(-p.velocity.z).toBeLessThan(MOVE.runSpeed * groundCapAt(0.05) + 1e-6);
    expect(groundCapAt(BLEED.groundHold)).toBe(1);
  });

  it('leaves sideways running alone on the ground', () => {
    const fire = world([null]);
    const p = mover(MOVE.runSpeed, 0, 0, true);
    expect(fire.bleed(p)).toBe(0);
    expect(p.velocity.x).toBe(MOVE.runSpeed);
  });

  it('takes 30% of the speed along the aim in the air, never more, never backwards', () => {
    const fire = world([null]);
    const p = mover(0, 0, -16, false);
    const taken = fire.bleed(p);
    expect(taken).toBeCloseTo(16 * BLEED.air, 6);
    expect(p.velocity.z).toBeCloseTo(-16 * (1 - BLEED.air), 6);
    const back = mover(0, 0, 8, false);
    expect(fire.bleed(back)).toBe(0);
    expect(back.velocity.z).toBe(8);
  });

  it('puts what it took into the throw, capped', () => {
    expect(bleedBonus(0)).toEqual({ torque: 0, push: 1 });
    expect(bleedBonus(4.8).torque).toBeCloseTo(0.48, 6);
    expect(bleedBonus(4.8).push).toBeCloseTo(1.288, 6);
    expect(bleedBonus(100)).toEqual({ torque: BLEED.torqueMax, push: BLEED.pushMax });
  });
});

describe('the Mattock\'s mods', () => {
  it('has every one in the shop, unlocked by the break after wave 5 in Endless Humans, with a REMOTE_MODS row', () => {
    expect(MATTOCK_MODS.sort()).toEqual([
      'mattockBrake', 'mattockDot', 'mattockDragon', 'mattockDuckbill', 'mattockFlash', 'mattockFlechette', 'mattockGrease', 'mattockLam', 'mattockLight',
      'mattockLong', 'mattockPound', 'mattockRibbed', 'mattockRubber', 'mattockSawn', 'mattockSlick', 'mattockSlug', 'mattockTube', 'mattockWalnut',
    ]);
    for (const id of MATTOCK_MODS) {
      const ware = MOD_WARES[id];
      expect(ware.price, id).toBeGreaterThan(0);
      expect(ware.lore.length, id).toBeGreaterThan(40);
      expect(lockWave('outpost', ware.wave), id).toBeLessThanOrEqual(Math.min(5, FINAL_WAVE - 1));
      expect(REMOTE_MODS[id], id).toBeDefined();
    }
  });

  it('keeps one ammo, one barrel, one forend at a time; the rest stack', () => {
    const slot = (id: ModId) => MODS[id].slot;
    for (const id of ['mattockSlug', 'mattockRubber', 'mattockFlash', 'mattockDragon', 'mattockFlechette'] as ModId[]) expect(slot(id), id).toBe('ammo');
    expect(slot('mattockSawn')).toBe('barrel');
    expect(slot('mattockLong')).toBe('barrel');
    expect(slot('mattockRibbed')).toBe('forend');
    expect(slot('mattockSlick')).toBe('forend');
    expect(slot('mattockWalnut')).toBe('stock');
    expect(slot('mattockTube')).toBe('mag');
    expect(slot('mattockBrake')).toBe('muzzle');
    expect(slot('mattockDuckbill')).toBe('muzzle');
    expect(slot('mattockPound')).toBe('muzzle');
    expect(slot('mattockGrease')).toBeUndefined();
  });

  it('calls its loads plainly: Slugs and Rubber bullets (owner, 2026-12-02)', () => {
    expect(MODS.mattockSlug.name).toBe('Slugs');
    expect(MODS.mattockRubber.name).toBe('Rubber bullets');
  });

  // The slug (owner, 2026-12-04: "a giant cannonball"; tools/scripts/mattock-slug.mjs: five of a file of six killed at 10 and
  // 20 m, the sixth and the man past him bowled over, the men 0.8 m beside the file knocked flat, the shooter moved 2 cm, a man
  // behind a wall untouched).
  it('slugs: one round, no spread, 520, heavy, skewering five men (12% less at each), never through cover', () => {
    const d = fit('mattockSlug');
    expect(d.pellets).toBe(1);
    expect(d.spread).toBe(0);
    expect(d.damage).toBe(520);
    expect(d.armour).toBe('heavy');
    expect(d.pierce).toBe(4);
    expect(d.pierceKeep).toBe(0.88);
    // Enough left for the fifth man: 520 x 0.88^4 = 312, past a Trooper's 70 and a husk's 50.
    expect(d.damage * d.pierceKeep! ** d.pierce!).toBeGreaterThan(300);
    expect(d.force).toBeGreaterThan(row.force);
    expect(d.penetration).toBe(0);
    expect(d.slug).toBe(true);
    // Its own world impact (fx/recipes/slugImpact.ts) where a wall or the floor stops it; no other load has one.
    expect(d.impactFx).toBe('slug');
    expect(row.impactFx).toBeUndefined();
    // No other load or gun takes the slug's rules.
    for (const id of MATTOCK_MODS) if (id !== 'mattockSlug') expect(MODS[id].patch.slug, id).toBeUndefined();
    expect(row.slug).toBeUndefined();
    expect(row.pierce).toBeUndefined();
    // The wave: no further than about 2 m off its line; the push back felt, not travelled.
    expect(SLUG.flat).toBeLessThan(SLUG.wave);
    expect(SLUG.flat).toBeGreaterThanOrEqual(1.6);
    expect(SLUG.wave).toBeLessThanOrEqual(2.2);
    expect(SLUG.push).toBeLessThanOrEqual(1.5);
    // The path's distance: square off its middle, and past either end it measures to the end.
    expect(pathDistance(1, -5, 0, 0, 0, -10)).toEqual({ d: 1, t: 0.5 });
    expect(pathDistance(0, -12, 0, 0, 0, -10).t).toBe(1);
    // A kill's throw: full up close, falling with range, never under half.
    expect(slugThrow(2)).toBe(SLUG.throw);
    expect(slugThrow(30)).toBeCloseTo(SLUG.throw * SLUG.throwFloor, 6);
    expect(slugThrow(10)).toBeLessThan(SLUG.throw);
    expect(isSlugHit({ type: 'bullet', source: 'mattock' })).toBe(true);
    expect(isSlugHit({ type: 'pellet', source: 'mattock' })).toBe(false);
    expect(isSlugHit({ type: 'bullet', source: 'mattock', load: 'rubber' })).toBe(false);
    expect(isSlugHit({ type: 'bullet', source: 'billhook' })).toBe(false);
    // The bowling lane: in line past where it stopped, within 2.5 m, 0.7 m either side; never in front or past it.
    expect(inBowlingLane(0, -10, 0, -11.2, 0, -1)).toBe(true);
    expect(inBowlingLane(0, -10, 0.6, -12, 0, -1)).toBe(true);
    expect(inBowlingLane(0, -10, 1, -11.2, 0, -1)).toBe(false);
    expect(inBowlingLane(0, -10, 0, -13, 0, -1)).toBe(false);
    expect(inBowlingLane(0, -10, 0, -9, 0, -1)).toBe(false);
    // A hole you can see through, on every screen (it is read off the hit): the slug's, not the pellets' or a blunt load's.
    // 17 cm, the biggest bore in the game (the Sabot's dart and the Lance's rail are 7.6 and 8), inside the widest opening
    // the trunk rules already cut.
    expect(BORE.slug).toBe(0.085);
    expect(BORE.slug).toBeLessThanOrEqual(CAVITY_STEPS.wider);
    for (const [k, v] of Object.entries(BORE)) if (k !== 'slug') expect(BORE.slug, k).toBeGreaterThan(v);
    // The biggest swell: the slug's weight with the shotguns' boost past the Awl's.
    expect(cavityOf('bullet', 'mattock')).toBeGreaterThan(cavityOf('bullet', 'awl') * 1.5);
    for (const src of Object.keys(CAVITY)) expect(cavityOf('bullet', 'mattock'), src).toBeGreaterThanOrEqual(cavityOf('bullet', src));
    expect(boreOf({ type: 'bullet', source: 'mattock', load: undefined, force: 40, vaporize: false })).toBe(BORE.slug);
    expect(boreOf({ type: 'pellet', source: 'mattock', load: undefined, force: 42, vaporize: false })).toBe(0);
    expect(boreOf({ type: 'bullet', source: 'mattock', load: 'rubber', force: 30, vaporize: false })).toBe(0);
    // A barrel never gives a one-round load a cone.
    expect(fit('mattockSlug', 'mattockLong').spread).toBe(0);
    expect(fit('mattockSlug', 'mattockSawn').spread).toBe(0);
  });

  it('rubber bullets: blunt, a scratch of damage, cannot sever, a knockdown and a daze', () => {
    const d = fit('mattockRubber');
    expect(d.load).toBe('rubber');
    expect(isBlunt(d.load)).toBe(true);
    expect(d.damage).toBeLessThanOrEqual(10);
    expect(d.canSever).toBe(false);
    expect(d.severMult).toBe(0);
    expect(d.pellets).toBe(1);
    expect(wearScaleOf({ type: 'bullet', source: 'mattock', load: 'rubber' }, 'trunk')).toBe(0);
    expect(RUBBER.punt[0]).toBeGreaterThan(RUBBER.punt[1]);
    expect(RUBBER.dazeHead).toBeGreaterThan(RUBBER.daze);
  });

  it('flash shell: one harmless round that bursts and dazes men in 6 m', () => {
    const d = fit('mattockFlash');
    expect(d.load).toBe('flash');
    expect(isBlunt(d.load)).toBe(true);
    expect(d.damage).toBeLessThanOrEqual(1);
    expect(d.canSever).toBe(false);
    expect(FLASH.radius).toBe(6);
  });

  it('dragon\'s breath and flechettes as the other shotguns take them', () => {
    expect(fit('mattockDragon').load).toBe('dragon');
    const f = fit('mattockFlechette');
    expect(f.load).toBe('flechette');
    expect(f.spread).toBe(row.spread);
  });

  // To the extreme (owner, 2026-12-04): the shared rule's 3.5x the pellets at a quarter of the damage each, where it was pinned
  // at 44 of 27. 140 darts cost a crowd blast about 15 ms more than buckshot (tools/scripts/mattock-crowd.mjs).
  it('flechettes: 140 darts of 8.5, the shared rule, 1,190 a blast, under the same cap on one body', () => {
    const f = fit('mattockFlechette');
    expect(f.pellets).toBe(140);
    expect(f.pellets).toBe(Math.round(row.pellets * 3.5));
    expect(f.damage).toBe(8.5);
    expect(f.damage).toBe(row.damage * 0.25);
    expect(f.pellets * f.damage).toBe(1190);
    expect(f.pullCap).toBeUndefined();
    // One body that takes every dart takes the cap, as buckshot.
    const one = body(1);
    expect(damages(world(Array(140).fill({ enemy: one, distance: 4 })), 140, 8.5, f).reduce((a, b) => a + b, 0)).toBeCloseTo(PULL_CAP, 6);
    // Every dart is planned, a pellet perk's triple too: none past the plan escapes the cap.
    const many = damages(world(Array(420).fill({ enemy: body(2), distance: 4 })), 420, 8.5, f);
    expect(many.reduce((a, b) => a + b, 0)).toBeCloseTo(PULL_CAP, 6);
    // And a teammate's screen takes a shot that big (it took no more than 256 rounds before).
    expect(MAX_RAYS).toBeGreaterThanOrEqual(420);
    expect(spinNeeds(140)).toBe(14);
  });

  // Pellet tracers (owner, 2026-12-04: to see where each pellet of a blast goes): every load its own Mattock-only look, a quick
  // streak and a faint path that outlasts the 60 to 80 ms flash; the other shotguns keep the shared kinds.
  it('gives every load its own tracer, a streak and a faint path, and leaves the other shotguns\' alone', () => {
    const looks: [ModId[], string][] = [
      [[], 'mattockBuck'], [['mattockFlechette'], 'mattockDart'], [['mattockSlug'], 'mattockSlug'],
      [['mattockRubber'], 'mattockRubber'], [['mattockFlash'], 'mattockFlash'], [['mattockDragon'], 'dragon'],
    ];
    for (const [mods, kind] of looks) expect(fit(...mods).tracer, mods.join() || 'buckshot').toBe(kind);
    for (const kind of ['mattockBuck', 'mattockDart', 'mattockRubber', 'mattockFlash'] as const) {
      const streak = TRACERS[kind], path = MATTOCK_TRAILS[kind]!;
      // Subtle: no wider than a rifle tracer (the carbine's 0.02), and the path fainter and thinner than its streak.
      expect(streak.width, kind).toBeLessThanOrEqual(TRACERS.carbine.width);
      expect(path.width, kind).toBeLessThan(streak.width);
      // Still there when the flash has gone.
      expect(path.life, kind).toBeGreaterThanOrEqual(0.15);
    }
    // The darts finer and quicker than buckshot; the slug heavier.
    expect(TRACERS.mattockDart.width).toBeLessThan(TRACERS.mattockBuck.width);
    expect(TRACERS.mattockDart.speed).toBeGreaterThan(TRACERS.mattockBuck.speed);
    // The slug is its own recipe (fx/recipes/mattockSlug.ts): far fatter than buckshot, with a heat path that outlasts the flash.
    expect(SLUG_TRACER.rim.width).toBeGreaterThan(TRACERS.mattockBuck.width * 4);
    expect(SLUG_TRACER.heat.life).toBeGreaterThanOrEqual(0.4);
    expect(MATTOCK_TRAILS.mattockSlug).toBeUndefined();
    for (const id of ['shotgun', 'thresher', 'deuce', 'billhook'] as const) expect(WEAPONS[id].tracer, id).toBe('bullet');
    expect(MATTOCK_TRAILS.bullet).toBeUndefined();
    expect(MATTOCK_TRAILS.flechette).toBeUndefined();
  });

  // The Pound of Flesh (owner, 2026-12-04: the duckbill's opposite, "a pound of flesh" into one man).
  it('Pound of Flesh choke: the cone squeezed to 0.12 of itself, the reach out 1.5x, in the muzzle slot', () => {
    const p = fit('mattockPound');
    expect(MATTOCK_POUND).toEqual({ spread: 0.12, reach: 1.5, floor: 0.55 });
    expect(p.spread).toBeCloseTo(0.0168, 9);
    expect(p.pellets).toBe(row.pellets);
    expect(p.damage).toBe(row.damage);
    expect(p.muzzle).toBe('mattockPound');
    expect(p.falloff).toEqual({ from: 21, to: 51, floor: 0.55 });
    expect(MODS.mattockPound.slot).toBe('muzzle');
    expect(modsClash('mattockPound', 'mattockBrake')).toBe(true);
    expect(modsClash('mattockPound', 'mattockDuckbill')).toBe(true);
    // The owner's build: long barrel, the choke and flechettes, all three on at once, the multipliers stacking.
    const set = new Set<ModId>(['mattockLong', 'mattockPound', 'mattockFlechette']);
    for (const id of set) expect(modShutOut(id, set), id).toBe(false);
    const b = fit('mattockLong', 'mattockPound', 'mattockFlechette');
    expect(b.spread).toBeCloseTo(0.012, 9);
    expect(b.spread).toBeLessThan(p.spread);
    expect(b.pellets).toBe(140);
    expect(b.falloff).toEqual({ from: 33, to: 67.5, floor: 0.55 });
    expect(b.pullCap).toBe(Infinity);
    // The beam is a man wide at 20 m: a disc 0.67 m across (0.48 behind the long barrel), where the round cone is 5.7 m.
    expect(2 * Math.tan(p.spread) * 20).toBeLessThan(0.7);
    expect(2 * Math.tan(b.spread) * 20).toBeLessThan(0.5);
    // A one-round load keeps no spread under it.
    expect(fit('mattockSlug', 'mattockPound').spread).toBe(0);
    expect(REMOTE_MODS.mattockPound.look).toBe('pellets');
  });

  it('Pound of Flesh: the whole pull into one man, but a boss takes no more than an instakill does to him', () => {
    expect(BOSS_PULL_CAP).toBe(900);
    expect(BOSS_PULL_CAP).toBe(TUNING.autocannon.bossDamage);
    expect(pullCapOf(undefined, false)).toBe(PULL_CAP);
    expect(pullCapOf(undefined, true)).toBe(PULL_CAP);
    expect(pullCapOf(Infinity, false)).toBe(Infinity);
    expect(pullCapOf(Infinity, true)).toBe(BOSS_PULL_CAP);
    const p = fit('mattockPound');
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    expect(sum(damages(world(Array(40).fill({ enemy: body(1), distance: 20 })), 40, 34, p))).toBe(1360);
    expect(sum(damages(world(Array(40).fill({ enemy: body(2, true), distance: 20 })), 40, 34, p))).toBeCloseTo(BOSS_PULL_CAP, 6);
    // Without it, a boss takes the round cone's 520 as before.
    expect(sum(damages(world(Array(40).fill({ enemy: body(3, true), distance: 20 })), 40, 34))).toBeCloseTo(PULL_CAP, 6);
    // Flechettes through it: 1,190 into one man.
    const b = fit('mattockLong', 'mattockPound', 'mattockFlechette');
    expect(sum(damages(world(Array(140).fill({ enemy: body(4), distance: 20 })), 140, 8.5, b))).toBeCloseTo(1190, 6);
  });

  // Both barrels moved with the wall (2026-12-03): the sawn-off was 0.085 and the choke 0.04 about the old 0.06.
  it('sawn-off: wider, shorter reach, faster out and up; long barrel: tighter, further, a touch slower up', () => {
    const s = fit('mattockSawn');
    expect(s.spread).toBe(0.2);
    expect(s.spread).toBeGreaterThan(row.spread);
    expect(s.falloff).toEqual({ from: 8, to: 22, floor: 0.3 });
    expect(s.drawTime).toBe(0.24);
    expect(s.ads!.time).toBeCloseTo(0.2, 6);
    const l = fit('mattockLong');
    expect(l.spread).toBe(0.1);
    expect(l.spread).toBeLessThan(row.spread);
    expect(l.falloff).toEqual({ from: 22, to: 45, floor: 0.4 });
    expect(l.ads!.time).toBeCloseTo(0.31, 6);
  });

  // The duckbill choke (owner, 2026-12-03): a flat fan for a spread-out line of a crowd. On a loose line of 24 husks at 8 and
  // 10 m (tools/scripts/mattock-crowd.mjs) it drops 4.5 and 6.4 a blast where the round cone drops 3.3 and 3.9.
  it('duckbill choke: the cone 1.8 times as wide and 0.35 times as tall, in the muzzle slot against the brake', () => {
    const d = fit('mattockDuckbill');
    expect(MATTOCK_DUCKBILL).toEqual({ x: 1.8, y: 0.35 });
    expect(d.ellipse).toEqual(MATTOCK_DUCKBILL);
    expect(d.ellipse!.x).toBeGreaterThan(1);
    expect(d.ellipse!.y).toBeLessThan(1);
    expect(d.spread).toBe(row.spread);
    expect(d.pellets).toBe(row.pellets);
    expect(d.muzzle).toBe('mattockDuckbill');
    expect(MODS.mattockDuckbill.slot).toBe('muzzle');
    expect(MODS.mattockBrake.slot).toBe('muzzle');
    expect(modsClash('mattockDuckbill', 'mattockBrake')).toBe(true);
    // A one-round load keeps no spread, flat or round.
    expect(fit('mattockSlug', 'mattockDuckbill').spread).toBe(0);
    // It stacks with a barrel: the sawn-off's wider cone, flattened.
    expect(fit('mattockSawn', 'mattockDuckbill').spread).toBe(0.2);
    expect(fit('mattockSawn', 'mattockDuckbill').ellipse).toEqual(MATTOCK_DUCKBILL);
    // No other gun's row and no other mod has an ellipse: every other cone stays round.
    for (const id of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]) expect(WEAPONS[id].ellipse, id).toBeUndefined();
    for (const id of MOD_ORDER) if (id !== 'mattockDuckbill') expect(MODS[id].patch.ellipse, id).toBeUndefined();
    expect(REMOTE_MODS.mattockDuckbill.look).toBe('pellets');
  });

  it('draws the flat fan wider than tall about the aim, level whichever way it points; a round cone is randomInCone exactly', () => {
    const rng = new SeededRandom();
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const pitch of [0, 0.6, -0.4]) {
      const fwd = new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch));
      const right = new THREE.Vector3(1, 0, 0);
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      let across = 0, tall = 0;
      const random = rng.seed(7);
      for (let i = 0; i < 4000; i++) {
        randomInSpread(fwd, row.spread, MATTOCK_DUCKBILL, a, random);
        across = Math.max(across, Math.abs(Math.atan2(a.dot(right), a.dot(fwd))));
        tall = Math.max(tall, Math.abs(Math.atan2(a.dot(up), a.dot(fwd))));
      }
      expect(across).toBeCloseTo(row.spread * MATTOCK_DUCKBILL.x, 2);
      expect(tall).toBeCloseTo(row.spread * MATTOCK_DUCKBILL.y, 2);
      expect(across / tall).toBeGreaterThan(4.5);
    }
    // Round: the same numbers drawn, the same directions, as every other gun always had.
    const r1 = new SeededRandom(), r2 = new SeededRandom();
    const f1 = r1.seed(99), f2 = r2.seed(99);
    const fwd = new THREE.Vector3(0.3, 0.1, -1).normalize();
    for (let i = 0; i < 50; i++) {
      randomInSpread(fwd, 0.05, undefined, a, f1);
      randomInCone(fwd, 0.05, b, f2);
      expect(a.distanceTo(b)).toBe(0);
    }
    // Flat: the same count of numbers from the seed, so a co-op watcher's next draw lines up.
    const f3 = r1.seed(5), f4 = r2.seed(5);
    randomInSpread(fwd, 0.14, MATTOCK_DUCKBILL, a, f3);
    randomInCone(fwd, 0.14, b, f4);
    expect(f3()).toBe(f4());
  });

  it('extended tube: six shells', () => {
    expect(fit('mattockTube').magSize).toBe(6);
  });

  it('muzzle brake: half the kick and shake, its own side flash, a sharper report', () => {
    const b = fit('mattockBrake');
    expect(b.kick).toBeCloseTo(row.kick * MATTOCK_BRAKE.kick, 9);
    expect(b.shake).toBeCloseTo(row.shake * 0.5, 9);
    expect(b.fovPunch).toBeCloseTo(row.fovPunch * MATTOCK_BRAKE.fovPunch, 9);
    expect(b.recoil).toBeCloseTo(row.recoil * MATTOCK_BRAKE.recoil, 9);
    expect(b.muzzle).toBe('mattockBrake');
    expect(b.sounds.length).toBe(2);
  });

  it('greased pump: 0.95 s to 0.7 s, the rack sounds with it, still one shot a pull', () => {
    const g = fit('mattockGrease');
    expect(g.interval).toBeCloseTo(0.7, 3);
    expect(g.mode).toBe('semi');
    expect(g.cycleFoley).toEqual(pumpCues(MATTOCK_GREASE));
    expect(g.cycleFoley![1]![0]).toBeLessThan(fit().cycleFoley![1]![0]);
  });

  it('walnut stock, ribbed and slick forends each do their own thing', () => {
    const w = fit('mattockWalnut');
    expect(w.kick).toBeCloseTo(row.kick * MATTOCK_STOCK.kick, 9);
    expect(w.recoil).toBeCloseTo(row.recoil * MATTOCK_STOCK.recoil, 9);
    expect(w.drawTime).toBeCloseTo(row.drawTime + MATTOCK_STOCK.draw, 9);
    const r = fit('mattockRibbed');
    expect(r.shake).toBeCloseTo(row.shake * MATTOCK_RIBBED.shake, 9);
    expect(r.ads!.time).toBeCloseTo(row.ads!.time + MATTOCK_RIBBED.ads, 9);
    expect(r.interval).toBe(row.interval);
    const s = fit('mattockSlick');
    expect(s.drawTime).toBeCloseTo(row.drawTime * MATTOCK_SLICK.draw, 9);
    expect(s.ads!.time).toBeCloseTo(row.ads!.time * MATTOCK_SLICK.ads, 9);
    expect(s.interval).toBe(row.interval);
  });

  it('reflex sight, light and laser as on the other shotguns', () => {
    expect(fit('mattockDot').ads).toEqual({ zoom: 0.4, time: 0.2 });
    expect(fit('mattockLam').ads!.time).toBeCloseTo(row.ads!.time * 0.7, 9);
    expect(fit('mattockLight')).toEqual({ ...row });
  });
});
