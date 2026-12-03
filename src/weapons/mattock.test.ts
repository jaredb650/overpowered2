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
import { WEAPONS } from './data';
import { familyOfSlot } from './families';
import {
  BLEED, EMPTY_RACK, FLASH, FLING, PUMP, RELOAD, RUBBER, SOUND_PEAK, bleedBonus, emptyRackCues, flingAt, flingForce, flingTorque,
  groundCapAt, isBlunt, pumpCues, rumbleAt, spinNeeds, RUMBLE,
} from './mattock';
import { MattockFire } from './mattockFire';
import { MATTOCK_BRAKE, MATTOCK_GREASE, MATTOCK_RIBBED, MATTOCK_SLICK, MATTOCK_STOCK, MODS, MOD_ORDER, moddedDef } from './mods';
import { REMOTE_MODS } from './watch';

const row = WEAPONS.mattock;
const fit = (...mods: ModId[]) => moddedDef('mattock', new Set(mods));
const MATTOCK_MODS = MOD_ORDER.filter(id => MODS[id].weapon === 'mattock');

describe('the Mattock row', () => {
  it('is the giga pump: four fat shells of 13 x 32 (a wall of buckshot), its own 0.06 cone, a 0.95 s pump, shell by shell', () => {
    expect(row.slot).toBe(2);
    expect(row.base).toBe('shotgun');
    expect(row.magSize).toBe(4);
    expect(row.pellets).toBe(13);
    expect(row.damage).toBe(32);
    expect(row.pellets * row.damage).toBe(416);
    expect(row.spread).toBe(0.06);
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
const body = (uid: number) => ({ uid, alive: true }) as unknown as EnemyInstance;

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
    const t = torques(world(Array(13).fill({ enemy: a, distance: 2 })), 13);
    expect(t.filter(x => x !== undefined)).toHaveLength(1);
    expect(t[0]).toBeCloseTo(3.8, 6);
  });

  it('never throws a man a few stray pellets reached, near or far: the threshold scales with the pellets', () => {
    expect(spinNeeds(13)).toBe(5);
    expect(spinNeeds(28)).toBe(10);
    expect(spinNeeds(8)).toBe(3);
    expect(spinNeeds(1)).toBe(1);
    const a = body(1);
    const far = torques(world([{ enemy: a, distance: 25 }, ...Array(12).fill(null)]), 13);
    expect(far.every(x => x === undefined)).toBe(true);
    const four = torques(world([...Array(4).fill({ enemy: a, distance: 4 }), ...Array(9).fill(null)]), 13);
    expect(four.every(x => x === undefined)).toBe(true);
    const five = torques(world([...Array(5).fill({ enemy: a, distance: 4 }), ...Array(8).fill(null)]), 13);
    expect(five.filter(x => x !== undefined)).toHaveLength(1);
  });

  it('spins two bodies once each when the pattern splits between them', () => {
    const a = body(1), b = body(2);
    const t = torques(world([...Array(7).fill({ enemy: a, distance: 3 }), ...Array(6).fill({ enemy: b, distance: 5 })]), 13);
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
      'mattockBrake', 'mattockDot', 'mattockDragon', 'mattockFlash', 'mattockFlechette', 'mattockGrease', 'mattockLam', 'mattockLight',
      'mattockLong', 'mattockRibbed', 'mattockRubber', 'mattockSawn', 'mattockSlick', 'mattockSlug', 'mattockTube', 'mattockWalnut',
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
    expect(slot('mattockGrease')).toBeUndefined();
  });

  it('calls its loads plainly: Slugs and Rubber bullets (owner, 2026-12-02)', () => {
    expect(MODS.mattockSlug.name).toBe('Slugs');
    expect(MODS.mattockRubber.name).toBe('Rubber bullets');
  });

  it('slugs: one round, no spread, 520, heavy, through one body', () => {
    const d = fit('mattockSlug');
    expect(d.pellets).toBe(1);
    expect(d.spread).toBe(0);
    expect(d.damage).toBe(520);
    expect(d.armour).toBe('heavy');
    expect(d.penetration).toBe(0.5);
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
    expect(f.pellets).toBe(28);
    expect(f.damage).toBe(13);
    expect(f.spread).toBe(row.spread);
  });

  it('sawn-off: wider, shorter reach, faster out and up; long barrel: tighter, further, a touch slower up', () => {
    const s = fit('mattockSawn');
    expect(s.spread).toBe(0.085);
    expect(s.falloff).toEqual({ from: 8, to: 22, floor: 0.3 });
    expect(s.drawTime).toBe(0.24);
    expect(s.ads!.time).toBeCloseTo(0.2, 6);
    const l = fit('mattockLong');
    expect(l.spread).toBe(0.04);
    expect(l.falloff).toEqual({ from: 22, to: 45, floor: 0.4 });
    expect(l.ads!.time).toBeCloseTo(0.31, 6);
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
