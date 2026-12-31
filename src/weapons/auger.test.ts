/**
 * The AUGER (docs/proposals/auger.md): its row, its numbers and pure rules (the throw, the fragments' fall-off, the crack, the
 * shove, the brace, the frame cap), and the fragment cones, the crack and the shove as Combat and Weapons run them.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnemyInstance, ShotSpec } from '../core/gameplay';
import { ENEMIES } from '../enemies/data';
import { CAVITY, cavityOf } from '../gore/cavitation';
import { AUGER_TUNGSTEN_FORCE, BORE, boreOf } from '../gore/openings';
import { isSmallArm, wearScaleOf } from '../gore/wounds';
import { PENETRATION, WEAPONS, WEAPON_ORDER, bossHit } from './data';
import { damageKept, loadBudget, makeBudget, passBody } from './penetration';
import { fillShot } from './shot';
import { makeRange, type Dummy, type Range } from './testkit';
import { AUGER_WATCHED, augerPush, augerWave } from './augerFire';
import {
  AUGER, AUGER_BRACE, augerShove, augerThrow, braceStep, isAugerHit, spallAllowed, spallDamageAt, standsStill, waveDazes,
} from './auger';

const row = WEAPONS.auger;

describe('the AUGER row', () => {
  it('is the 20 mm rifle on key 4 after the Awl: semi-auto, 0.7 s, ten rounds, no spread', () => {
    expect(row.slot).toBe(4);
    expect(row.base).toBe('sabot');
    expect(row.mode).toBe('semi');
    expect(row.interval).toBe(0.7);
    expect(row.magSize).toBe(10);
    expect(row.reloadTime).toBe(2.6);
    expect(row.damage).toBe(800);
    expect(row.spread).toBe(0);
    expect(row.pellets).toBe(1);
    expect(row.round).toBeUndefined();
    const four = WEAPON_ORDER.filter(id => WEAPONS[id].slot === 4);
    expect(four).toEqual(['sabot', 'awl', 'furrow', 'auger', 'autocannon']);
  });
});

describe('the AUGER rules', () => {
  it('throws a kill at 11.4 m/s for the base round\'s 300 force (about 12 with the round\'s own push), clamped 6 to 16', () => {
    expect(augerThrow(300)).toBeCloseTo(11.4, 6);
    expect(augerThrow(200)).toBeCloseTo(7.6, 6);
    expect(augerThrow(380)).toBeCloseTo(14.44, 6);
    expect(augerThrow(10)).toBe(AUGER.throwMin);
    expect(augerThrow(1000)).toBe(AUGER.throwMax);
  });

  it('counts only the main round as its hit: fragments are pellets, other guns are not it', () => {
    expect(isAugerHit({ type: 'bullet', source: 'auger' })).toBe(true);
    expect(isAugerHit({ type: 'pellet', source: 'auger' })).toBe(false);
    expect(isAugerHit({ type: 'bullet', source: 'sabot' })).toBe(false);
  });

  it('fragments do full damage at the mouth and half at the end of their range', () => {
    const { body, wall, edge } = AUGER.spall;
    expect(spallDamageAt(body, edge, 0)).toBe(30);
    expect(spallDamageAt(body, edge, body.range)).toBe(15);
    expect(spallDamageAt(body, edge, 2)).toBeCloseTo(24, 6);
    expect(spallDamageAt(wall, edge, 99)).toBe(15);
  });

  it('the crack staggers men beside the path inside 1.2 m, never the one it struck or one past its ends', () => {
    expect(waveDazes(0.8, 0.5)).toBe(true);
    expect(waveDazes(1.2, 0.5)).toBe(true);
    expect(waveDazes(1.6, 0.5)).toBe(false);
    expect(waveDazes(0.2, 0.5)).toBe(false);
    expect(waveDazes(0.8, 0)).toBe(false);
    expect(waveDazes(0.8, 1)).toBe(false);
    expect(AUGER.wave.daze).toBe(0.6);
  });

  it('shoves 2.2 m/s on the ground, 3.5 in the air, nothing in a move or while braced', () => {
    expect(augerShove(true, false, false)).toBe(2.2);
    expect(augerShove(false, false, false)).toBe(3.5);
    expect(augerShove(true, true, false)).toBe(0);
    expect(augerShove(false, true, false)).toBe(0);
    expect(augerShove(true, false, true)).toBe(0);
  });

  it('braces after 0.25 s standing still and unbraces at once on moving', () => {
    let level = 0;
    for (let i = 0; i < 4; i++) level = braceStep(level, 0.05, true, AUGER_BRACE.settle);
    expect(level).toBeCloseTo(0.8, 6);
    level = braceStep(level, 0.05, true, AUGER_BRACE.settle);
    expect(level).toBe(1);
    level = braceStep(level, 0.016, false, AUGER_BRACE.settle);
    expect(level).toBe(0);
    expect(standsStill(true, false, 0.5, AUGER_BRACE.speed)).toBe(true);
    expect(standsStill(true, false, 1.5, AUGER_BRACE.speed)).toBe(false);
    expect(standsStill(false, false, 0, AUGER_BRACE.speed)).toBe(false);
    expect(standsStill(true, true, 0, AUGER_BRACE.speed)).toBe(false);
  });

  it('caps fragment rays a frame: a cone past the cap traces what is left, then none', () => {
    expect(spallAllowed(0, 10, 60)).toBe(10);
    expect(spallAllowed(55, 10, 60)).toBe(5);
    expect(spallAllowed(60, 10, 60)).toBe(0);
    expect(spallAllowed(70, 10, 60)).toBe(0);
  });

  it('throws at most 3 cones and 30 fragments a shot', () => {
    const { body, wall, cones } = AUGER.spall;
    expect(cones).toBe(3);
    expect(cones * Math.max(body.count, wall.count)).toBeLessThanOrEqual(30);
  });
});

describe('the AUGER round', () => {
  let r: Range;
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    r.weapons.give('auger');
    r.weapons.switchTo('auger');
    r.run(0.6);
  });
  const pull = () => {
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    r.run(0.05);
  };

  it('spends 1.2 m of budget, a body costing 0.5: two bodies pass, the third stops it, at 800, 650 and 500', () => {
    const b = loadBudget(makeBudget(), row.penetration, row.bodyCost);
    const kept = [damageKept(b)];
    expect(passBody(b, false)).toBe(true);
    kept.push(damageKept(b));
    expect(passBody(b, false)).toBe(true);
    kept.push(damageKept(b));
    expect(passBody(b, false)).toBe(false);
    expect(kept.map(k => Math.round(800 * k))).toEqual([800, 650, 500]);
    expect(PENETRATION.keep).toBe(0.55);
  });

  it('strikes exactly three of a file of five, 800 / 650 / 500, and the fourth and fifth not', () => {
    expect(r.weapons.current).toBe('auger');
    const line = [-10, -12, -14, -16, -18].map(z => r.enemies.add(0, z));
    pull();
    expect(line.map(d => d.hits.filter(h => h.type === 'bullet').length)).toEqual([1, 1, 1, 0, 0]);
    expect(line.slice(0, 3).map(d => Math.round(d.hits.find(h => h.type === 'bullet')!.amount))).toEqual([800, 650, 500]);
  });

  it('goes through 1.1 m of concrete and not 1.3 (its budget is 1.2)', () => {
    r.wall(-10, 1.1);
    const behind = r.enemies.add(0, -16);
    pull();
    expect(behind.hits.filter(h => h.type === 'bullet').length).toBe(1);

    r.reset();
    r.weapons.give('auger');
    r.weapons.switchTo('auger');
    r.run(0.6);
    r.wall(-10, 1.3);
    const shielded = r.enemies.add(0, -16);
    pull();
    expect(shielded.hits.filter(h => h.type === 'bullet').length).toBe(0);
  });

  it('goes through armour: a plated body takes the round in full', () => {
    const plated = r.enemies.add(0, -10);
    plated.armor = 100;
    pull();
    const hit = plated.hits.find(h => h.type === 'bullet')!;
    expect(hit.pierces).toBe(true);
    expect(hit.amount).toBe(800);
  });

  it('puts 1000 into a boss or a vehicle a round', () => {
    const shot = fillShot({ damage: 0, source: '', team: 'player' }, row, row.damage, r.weapons.modifiers, new THREE.Vector3());
    expect(shot.bossDamage).toBe(1000);
    expect(bossHit(true, shot.damage, shot.bossDamage)).toBe(1000);
    expect(bossHit(false, shot.damage, shot.bossDamage)).toBe(800);
    expect(shot.armorPiercing).toBe(true);
  });

  it('plays the Preview 3 combo: shot, bolt ka-chunk at 0.17 s, and ringing 20 mm brass shell at 0.25 s', () => {
    expect(AUGER.clank).toEqual({ id: 'auger_action', pitch: 1, delay: 0.17 });
    expect(AUGER.shellEject).toEqual({ id: 'auger_shell_eject', pitch: 1, delay: 0.25 });
    r.record.sounds.length = 0;
    pull();
    expect(r.record.sounds).toContain('auger_shot');
    expect(r.record.sounds).toContain('auger_action');
    expect(r.record.sounds).toContain('auger_shell_eject');
  });
});

describe('the AUGER on a body', () => {
  it('takes off any limb it strikes: 800 x 8 is far past the biggest limb pool of any man', () => {
    expect(row.severMult).toBe(8);
    expect(row.canSever).toBe(true);
    // The joint pools: health x limbFrac x 2.56 at most (a thigh), worn at 0.7 at least.
    const biggest = Math.max(...Object.values(ENEMIES).filter(e => !e.boss && !e.machine).map(e => e.hp * e.limbFrac * 2.56));
    expect(row.damage * row.severMult * 0.7).toBeGreaterThan(biggest * 2);
  });

  it('swells 1.9 (over the Awl, under the slug), bores nothing but the Tungsten core, and wounds as a heavy round', () => {
    expect(CAVITY.auger).toBe(1.9);
    expect(cavityOf('bullet', 'auger')).toBe(1.9);
    expect(cavityOf('bullet', 'auger')).toBeGreaterThan(cavityOf('bullet', 'awl'));
    expect(cavityOf('bullet', 'auger')).toBeLessThan(2.6);
    expect(boreOf({ type: 'bullet', source: 'auger', force: 300 })).toBe(0);
    expect(boreOf({ type: 'bullet', source: 'auger', force: 380 })).toBe(0);
    expect(boreOf({ type: 'bullet', source: 'auger', force: 200 })).toBe(BORE.auger);
    expect(BORE.auger).toBe(0.025);
    expect(AUGER_TUNGSTEN_FORCE).toBe(250);
    expect(boreOf({ type: 'pellet', source: 'auger', force: 20 })).toBe(0);
    expect(isSmallArm({ type: 'bullet', source: 'auger' })).toBe(false);
    expect(wearScaleOf({ type: 'bullet', source: 'auger' }, 'trunk')).toBe(0);
  });
});

describe('the AUGER fragments', () => {
  let r: Range;
  const DOWN = new THREE.Vector3(0, 0, -1);
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
  });
  const round = (o: Partial<ShotSpec> = {}): ShotSpec => ({
    ...fillShot({ damage: 0, source: '', team: 'player' }, row, row.damage, r.weapons.modifiers, new THREE.Vector3(0, 1, 0)), ...o,
  });
  /** Every fragment ray fired, with its direction and spec at the time. */
  const spy = () => {
    const rays: { dir: THREE.Vector3; type?: string; source: string; spall?: unknown; struck?: unknown; max?: number }[] = [];
    const fire = r.combat.fireRay.bind(r.combat);
    r.combat.fireRay = (o, d, s) => {
      if (s.type === 'pellet') rays.push({ dir: d.clone(), type: s.type, source: s.source, spall: s.spall, struck: s.struck, max: s.maxDistance });
      return fire(o, d, s);
    };
    return rays;
  };
  const pellets = (d: Dummy) => d.hits.filter(h => h.type === 'pellet');

  it('throws a cone of 8 out of every body the round passes, as pellets of the gun, never at the body they came out of', () => {
    const rays = spy();
    const a = r.enemies.add(0, -10);
    const b = r.enemies.add(0, -16);
    const beside = r.enemies.add(0.45, -12);
    r.combat.fireRay(r.player.eye, DOWN, round());
    expect(r.combat.spall.lastCones).toBe(2);
    expect(rays.length).toBe(16);
    for (const f of rays) {
      expect(f.type).toBe('pellet');
      expect(f.source).toBe('auger');
      expect(f.spall).toBeUndefined();
      expect(f.max).toBe(AUGER.spall.body.range);
    }
    expect(pellets(a).length).toBe(0);
    expect(pellets(beside).length).toBeGreaterThan(0);
    for (const h of pellets(beside)) {
      expect(h.source).toBe('auger');
      expect(h.amount).toBeGreaterThanOrEqual(15);
      expect(h.amount).toBeLessThanOrEqual(30);
    }
    // The round itself struck both in line.
    expect(a.hits.filter(h => h.type === 'bullet').length).toBe(1);
    expect(b.hits.filter(h => h.type === 'bullet').length).toBe(1);
  });

  it('throws a wider cone of 10 off the far face of a wall it goes through, and none off a wall that stops it', () => {
    r.wall(-5, 0.5);
    const rays = spy();
    const behind = [-0.9, 0.9].map(x => r.enemies.add(x, -7.5));
    r.combat.fireRay(r.player.eye, DOWN, round());
    expect(r.combat.spall.lastCones).toBe(1);
    expect(rays.length).toBe(AUGER.spall.wall.count);
    expect(behind.reduce((n, d) => n + d.hits.length, 0)).toBeGreaterThan(0);

    r.reset();
    r.wall(-5, 2);
    const shielded = r.enemies.add(0, -8.5);
    const none = spy();
    r.combat.fireRay(r.player.eye, DOWN, round());
    expect(none.length).toBe(0);
    expect(shielded.hits.length).toBe(0);
  });

  it('bursts only where the world stops the round: a wall it passes gets the ordinary entry mark', () => {
    const bursts: THREE.Vector3[] = [];
    const fx = r.ctx.fx;
    const spyOn = (p: THREE.Vector3) => { bursts.push(p.clone()); };
    r.ctx.fx = new Proxy(fx, { get: (t, k) => (k === 'augerImpact' ? spyOn : Reflect.get(t, k)) });
    r.wall(-5, 0.5);
    r.wall(-15, 2);
    r.combat.fireRay(r.player.eye, DOWN, round());
    expect(bursts.length).toBe(1);
    expect(bursts[0]!.z).toBeCloseTo(-15, 1);
    // The thin wall's entry and exit marks are the ordinary impact; both concrete impacts play auger_impact_concrete.
    expect(r.record.impacts.some(m => Math.abs(m.at.z + 5) < 0.05)).toBe(true);
    expect(r.record.sounds.filter(id => id === 'auger_impact_concrete').length).toBe(2);
  });

  it('plays surface-specific explosive auger_impact_* sounds on world surfaces and body/armour hits', () => {
    const cases = [
      ['concrete', 'auger_impact_concrete'],
      ['metal', 'auger_impact_metal'],
      ['grate', 'auger_impact_metal'],
      ['armor', 'auger_impact_armor'],
      ['dirt', 'auger_impact_dirt'],
      ['glass', 'auger_impact_glass'],
    ] as const;
    for (let i = 0; i < cases.length; i++) {
      const [surface, sound] = cases[i]!;
      const x = 40 + i * 6;
      r.reset();
      r.wall(-10, 2, surface, x, 1);
      r.combat.fireRay(new THREE.Vector3(x, r.player.eye.y, 0), DOWN, round());
      expect(r.record.sounds, surface).toContain(sound);
    }

    r.reset();
    r.enemies.add(80, -10);
    r.combat.fireRay(new THREE.Vector3(80, r.player.eye.y, 0), DOWN, round());
    expect(r.record.sounds).toContain('auger_impact_flesh');
  });

  it('throws no more than 3 cones and 30 fragments a round, and fragments never throw cones of their own', () => {
    const rays = spy();
    for (let i = 0; i < 6; i++) r.enemies.add(0, -8 - i * 2);
    r.combat.fireRay(r.player.eye, DOWN, round({ penetrate: 10, bodyCost: 0.1 }));
    expect(r.combat.spall.lastCones).toBe(3);
    expect(rays.length).toBe(24);
    expect(rays.length).toBeLessThanOrEqual(30);
    expect(rays.every(f => f.spall === undefined)).toBe(true);
  });

  it('stops tracing fragments past the frame cap, and traces again the next frame', () => {
    const capped = { ...AUGER.spall, perFrame: 10 };
    r.enemies.add(0, -10);
    r.enemies.add(0, -14);
    const rays = spy();
    r.combat.fireRay(r.player.eye, DOWN, round({ spall: capped }));
    expect(rays.length).toBe(10);
    r.combat.fireRay(r.player.eye, DOWN, round({ spall: capped }));
    expect(rays.length).toBe(10);
    r.run(1 / 60);
    r.enemies.clear();
    r.enemies.add(0, -10);
    r.combat.fireRay(r.player.eye, DOWN, round({ spall: capped }));
    expect(rays.length).toBe(18);
  });

  it('stops each fragment at its range: a man 6 m past the exit is never struck by a body cone', () => {
    r.enemies.add(0, -10);
    const near = r.enemies.add(0.5, -12.4);
    const far = r.enemies.add(0.9, -16.4);
    for (let i = 0; i < 20; i++) {
      r.enemies.alive[0]!.alive = true;
      r.combat.fireRay(r.player.eye, DOWN, round({ penetrate: 0.5 }));
    }
    expect(pellets(near).length).toBeGreaterThan(0);
    expect(pellets(far).length).toBe(0);
  });

  it('draws the same directions from the same seed, so every screen throws the same cones', () => {
    r.enemies.add(0, -10);
    const rays = spy();
    const fire = (seed: number) => {
      r.enemies.clear();
      r.enemies.add(0, -10);
      rays.length = 0;
      r.combat.fireRay(r.player.eye, DOWN, round({ spallSeed: seed }));
      return rays.map(f => f.dir.toArray());
    };
    const one = fire(1234);
    expect(one.length).toBe(8);
    expect(fire(1234)).toEqual(one);
    expect(fire(99)).not.toEqual(one);
  });

  it('draws a friend\'s cones on a watching screen and strikes nobody there', () => {
    const before = AUGER_WATCHED.spall;
    const a = r.enemies.add(0, -10);
    const beside = r.enemies.add(0.7, -12);
    r.combat.watching = 1;
    r.combat.fireRay(r.player.eye, DOWN, round({ spallSeed: 7 }));
    r.combat.watching = 0;
    expect(AUGER_WATCHED.spall).toBe(before + 1);
    expect(a.hits.length).toBe(0);
    expect(beside.hits.length).toBe(0);
  });

  it('leaves the main round\'s result alone: its end is where the round stopped, not where a fragment did', () => {
    r.wall(-30, 1);
    const line = [-10, -12, -14].map(z => r.enemies.add(0, z));
    const res = r.combat.fireRay(r.player.eye, DOWN, round());
    const end = res.end.clone();
    expect(line[2]!.hits.length).toBeGreaterThan(0);
    expect(end.z).toBeLessThan(-13);
    expect(end.z).toBeGreaterThan(-15);
    expect(res.hitEnemy).toBe(true);
  });

  it('is the AUGER\'s alone: no other gun\'s row throws fragments', () => {
    for (const id of WEAPON_ORDER) if (id !== 'auger') expect(WEAPONS[id].spall, id).toBeUndefined();
    const rays = spy();
    r.enemies.add(0, -10);
    r.enemies.add(0, -14);
    const sabot = fillShot({ damage: 0, source: '', team: 'player' }, WEAPONS.sabot, 600, r.weapons.modifiers, new THREE.Vector3());
    expect(sabot.spall).toBeUndefined();
    r.combat.fireRay(r.player.eye, DOWN, sabot);
    expect(rays.length).toBe(0);
  });

  it('sends the main round to vehicles as auger (bossDamage) and its exit spall fragments as auger_spall', () => {
    const calls: { amount: number; source: string }[] = [];
    const vehicles = {
      shot: (_c: unknown, _p: THREE.Vector3, amount: number, source: string) => {
        calls.push({ amount, source });
        return true;
      },
      blast: () => {},
    };
    (r.enemies as unknown as { vehicles: typeof vehicles }).vehicles = vehicles;
    // Enemy in front of a vehicle box so the round exits him (throwing body spall) before stopping on the vehicle.
    r.enemies.add(0, -10);
    r.wall(-12, 2);
    r.combat.fireRay(r.player.eye, DOWN, round({ spallSeed: 9 }));
    const main = calls.filter(c => c.source === 'auger');
    const spall = calls.filter(c => c.source === 'auger_spall');
    expect(main.length).toBe(1);
    expect(main[0]!.amount).toBeGreaterThan(300);
    expect(spall.length).toBeGreaterThan(0);
    for (const s of spall) expect(s.amount).toBeLessThanOrEqual(AUGER.spall.body.damage);
  });
});

describe('the AUGER crack and shove', () => {
  let r: Range;
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
  });

  it('dazes men inside 1.2 m beside its path for 0.6 s, never the one it struck, a boss or a machine, and never knocks one flat', () => {
    const dazed = new Map<EnemyInstance, number>();
    r.enemies.afflict = ((e: EnemyInstance, kind: string, s: number) => { if (kind === 'daze') dazed.set(e, s); }) as typeof r.enemies.afflict;
    const knockdown = vi.fn(() => true);
    (r.enemies as unknown as { knockdown: typeof knockdown }).knockdown = knockdown;
    const struck = r.enemies.add(0, -10);
    const near = r.enemies.add(0.8, -8);
    const far = r.enemies.add(1.6, -8);
    const boss = r.enemies.add(-0.8, -8);
    boss.isBoss = true;
    const machine = r.enemies.add(-0.9, -6);
    (machine as { machine: boolean }).machine = true;
    const n = augerWave(r.ctx, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, -10), []);
    expect(n).toBe(1);
    expect(dazed.get(near)).toBe(0.6);
    expect(dazed.has(far)).toBe(false);
    expect(dazed.has(struck)).toBe(false);
    expect(dazed.has(boss)).toBe(false);
    expect(dazed.has(machine)).toBe(false);
    expect(knockdown).not.toHaveBeenCalled();
  });

  it('shoves the shooter 2.2 m/s back level on the ground, 3.5 back along the aim in the air, and not in a dash', () => {
    const p = r.player as unknown as Parameters<typeof augerPush>[0];
    r.player.forward.set(0, -0.5, -1).normalize();
    r.player.velocity.set(0, 0, 0);
    r.player.grounded = true;
    expect(augerPush(p)).toBe(2.2);
    expect(r.player.velocity.z).toBeCloseTo(2.2, 6);
    expect(r.player.velocity.y).toBe(0);
    r.player.velocity.set(0, 0, 0);
    r.player.grounded = false;
    expect(augerPush(p)).toBe(3.5);
    expect(r.player.velocity.length()).toBeCloseTo(3.5, 6);
    r.player.velocity.set(0, 0, 0);
    (r.player as unknown as { dashing: boolean }).dashing = true;
    expect(augerPush(p)).toBe(0);
    expect(r.player.velocity.length()).toBe(0);
  });
});
