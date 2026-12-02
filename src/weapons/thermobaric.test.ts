/**
 * The Rocket's thermobaric round (`rocketThermo`) and the blast wave that travels (pressure.ts): the mod and its slot, its
 * numbers against the rocket's, its shop row, what the other screens are told, and the wave itself: bodies struck and
 * thrown when the wall of air reaches them, each once, and not on the frame the charge goes off.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { lockWave, modWares } from '../contracts/shop/data';
import { CG, type RadialBand } from '../core/contracts';
import type { ModId, ProjectileSpec } from '../core/gameplay';
import { BLAST } from '../enemies/blast';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { EXPLOSION_RECIPES, SHOCK_WALLS } from '../fx/recipes/explosions';
import { modCheat } from '../lab/mods';
import { groups, Physics } from '../physics/Physics';
import { EXPLOSIONS, TUNING, WEAPONS } from './data';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { MAX_WAVES, waveDelay, waveReach } from './pressure';
import { makeRange, type Range } from './testkit';
import { REMOTE_MODS } from './watch';

const T = TUNING.rocketThermo;
const THERMO = EXPLOSIONS.thermoRocket;
const WAVE = THERMO.wave!;

describe('the mod', () => {
  it('is an ammo mod of the Rocket, in the slot white phosphorus has, and each takes the other off', () => {
    expect(MODS.rocketThermo.weapon).toBe('rocket');
    expect(MODS.rocketThermo.slot).toBe('ammo');
    expect(MODS.rocketWp.slot).toBe('ammo');
    expect(MOD_ORDER).toContain('rocketThermo');
    const def = moddedDef('rocket', new Set<ModId>(['rocketThermo']));
    expect(def.thermo).toBe(true);
    expect(def.wp).toBeFalsy();
    expect(def.altAmmo).toBeUndefined();
    // The barrel is another slot, and stacks.
    const both = moddedDef('rocket', new Set<ModId>(['rocketTube', 'rocketThermo']));
    expect(both.thermo).toBe(true);
    expect(both.rocket?.speed).toBe(56);
  });

  it('reaches further and throws harder than the rocket, for a little less at the centre', () => {
    expect(T.radius).toBeGreaterThan(TUNING.rocket.radius * 1.5);
    expect(T.damage).toBeLessThan(1);
    expect(T.damage).toBeGreaterThanOrEqual(0.75);
    expect(T.playerPush).toBeGreaterThan(TUNING.rocket.playerPush);
    // The strength a blast throws with is its impulse a metre times its radius.
    expect(THERMO.impulse * T.radius).toBeGreaterThan(EXPLOSIONS.rocket.impulse * TUNING.rocket.radius * 1.5);
    // And the ceiling on a thrown body's speed is lifted, where every other blast keeps the game's own.
    expect(WAVE.top).toBeGreaterThan(1.5);
    expect(WAVE.reach).toBeGreaterThan(1);
    expect(EXPLOSIONS.rocket.wave).toBeUndefined();
    // No fiercer on the shooter than the rocket.
    expect(THERMO.selfCap).toBe(EXPLOSIONS.rocket.selfCap);
    expect(THERMO.selfDamage).toBe(EXPLOSIONS.rocket.selfDamage);
  });

  it('maims about as far out as a rocket and only throws past that', () => {
    const [fire, maim] = BLAST.rings.thermoRocket;
    const [rocketFire, rocketMaim] = BLAST.rings.rocket;
    expect(fire * T.radius).toBeLessThanOrEqual(rocketFire * TUNING.rocket.radius);
    expect(maim * T.radius).toBeCloseTo(rocketMaim * TUNING.rocket.radius, 0);
    expect((1 - maim) * T.radius).toBeGreaterThan((1 - rocketMaim) * TUNING.rocket.radius * 2);
  });

  it('is sold with a line of its own, and before the last round of Endless Humans', () => {
    // The Crucible reads the catalogue's own waves; Endless Humans halves them and caps them under its last round.
    const ware = modWares('crucible').rocketThermo;
    expect(ware.price).toBeGreaterThan(0);
    expect(ware.lore).not.toMatch(/Hold R/);
    expect(lockWave('outpost', ware.wave)).toBeLessThan(FINAL_WAVE);
    expect(modWares('outpost').rocketThermo.wave).toBeLessThan(FINAL_WAVE);
    // Never before the launcher it fits is sold.
    expect(ware.wave).toBeGreaterThanOrEqual(4);
  });

  it('has a row in the cheat panel and a line for the other screens', () => {
    // The lab's mod rows are every mod in MOD_ORDER (lab/panel.ts), each fitted through `modCheat`.
    expect(MOD_ORDER).toContain('rocketThermo');
    const mods = new Set<ModId>();
    const fitted = new Set<ModId>();
    modCheat({ mods, fitted, grantMod: id => { mods.add(id); }, fitMod: (id, on) => { if (on) fitted.add(id); else fitted.delete(id); return on; } }, 'rocketThermo', 'fit');
    expect(mods.has('rocketThermo') && fitted.has('rocketThermo')).toBe(true);
    expect(REMOTE_MODS.rocketThermo.look).toBe('shell');
    expect(REMOTE_MODS.rocketThermo.sees).toMatch(/wall of air/);
  });
});

describe('the wall that is drawn', () => {
  it('leaves at the speed the wave that throws does', () => {
    expect(SHOCK_WALLS.thermoRocket!.speed).toBe(EXPLOSIONS.thermoRocket.wave!.speed);
    expect(SHOCK_WALLS.thermobaric!.speed).toBe(EXPLOSIONS.thermobaric.wave!.speed);
    // It is seen at least as far as it throws.
    expect(SHOCK_WALLS.thermoRocket!.reach).toBeGreaterThanOrEqual(EXPLOSIONS.thermoRocket.wave!.reach);
    expect(SHOCK_WALLS.thermobaric!.reach).toBeGreaterThanOrEqual(EXPLOSIONS.thermobaric.wave!.reach);
  });

  it('is the round, where the fire is not: a smaller fireball than a rocket of its size would have', () => {
    const r = EXPLOSION_RECIPES.thermoRocket;
    expect(r.fireScale).toBeLessThan(EXPLOSION_RECIPES.rocket.fireScale);
    expect(r.fireScale * T.radius).toBeGreaterThan(4);
    expect(r.lingerFlames ?? 0).toBe(0);
  });

  it('gives a 105 a fast front that is only drawn, and the bomb the wave that throws', () => {
    expect(SHOCK_WALLS.howitzer).toBeDefined();
    expect(EXPLOSIONS.howitzer.wave).toBeUndefined();
    expect(EXPLOSIONS.thermobaric.wave).toBeDefined();
    expect(waveDelay('rocket', 5)).toBe(0);
    expect(waveDelay('thermoRocket', WAVE.speed)).toBeCloseTo(1);
    expect(waveReach('thermoRocket', 10)).toBeCloseTo(10 * WAVE.reach);
    expect(waveReach('rocket', 10)).toBe(10);
  });
});

describe('the launcher', () => {
  let r: Range;
  let spawned: ProjectileSpec[];
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    spawned = [];
    const spawn = r.combat.spawnProjectile.bind(r.combat);
    r.combat.spawnProjectile = (spec: ProjectileSpec) => {
      spawned.push({ ...spec, explosion: spec.explosion && { ...spec.explosion } });
      spawn(spec);
    };
    r.weapons.give('rocket');
    r.weapons.switchTo('rocket');
    r.run(0.6);
  });

  const holdR = (): void => {
    r.input.simulate('reload', true);
    r.run(0.4);
    r.input.simulate('reload', false);
    r.run(1 / 60);
  };
  const fit = (id: ModId, on = true): void => {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, on);
  };

  it('overrides plain HE immediately when fitted, and holding R never toggles back to HE', () => {
    expect(r.weapons.ammoMode).toBe('');
    fit('rocketThermo');
    expect(r.weapons.ammoMode).toBe('THERMOBARIC');
    holdR();
    expect(r.weapons.ammoMode).toBe('THERMOBARIC');
    fit('rocketThermo', false);
    expect(r.weapons.ammoMode).toBe('');
  });

  it('holds one kind of special round: white phosphorus takes it off and loads WP immediately without hold R', () => {
    fit('rocketThermo');
    fit('rocketWp');
    expect(r.weapons.fitted.has('rocketThermo')).toBe(false);
    expect(r.weapons.fitted.has('rocketWp')).toBe(true);
    expect(r.weapons.ammoMode).toBe('WP');
    fit('rocketThermo');
    expect(r.weapons.fitted.has('rocketWp')).toBe(false);
    expect(r.weapons.ammoMode).toBe('THERMOBARIC');
    fit('rocketThermo', false);
    expect(r.weapons.ammoMode).toBe('');
  });

  it('fires a thermobaric rocket whenever fitted, and plain HE only when unfitted', () => {
    fit('rocketThermo');
    r.tap('fire');
    const p = spawned.at(-1)!;
    expect(p.kind).toBe('rocket');
    expect(p.thermo).toBe(true);
    expect(p.wp).toBeFalsy();
    expect(p.explosion!.kind).toBe('thermoRocket');
    expect(p.explosion!.radius).toBe(T.radius);
    expect(p.explosion!.damage).toBeCloseTo(WEAPONS.rocket.damage * T.damage);
    expect(p.explosion!.playerPush).toBe(T.playerPush);
    // Holding R does not revert to HE while fitted; unfitting restores plain HE.
    r.run(3);
    holdR();
    r.tap('fire');
    expect(spawned.at(-1)!.thermo).toBe(true);
    r.run(3);
    fit('rocketThermo', false);
    r.tap('fire');
    const he = spawned.at(-1)!;
    expect(he.thermo).toBeFalsy();
    expect(he.explosion!.kind).toBe('rocket');
    expect(he.explosion!.radius).toBe(TUNING.rocket.radius);
    expect(he.explosion!.damage).toBe(WEAPONS.rocket.damage);
  });

  it('with white phosphorus fitted fires WP immediately with no toggle', () => {
    fit('rocketWp');
    expect(r.weapons.ammoMode).toBe('WP');
    r.tap('fire');
    expect(spawned.at(-1)!.wp).toBe(true);
    expect(spawned.at(-1)!.thermo).toBeFalsy();
  });

  it('runs the thermobaric shockwave and visual wall in lockstep at 92 m/s', () => {
    expect(WAVE.speed).toBe(92);
    expect(SHOCK_WALLS.thermoRocket!.speed).toBe(92);
  });
});

describe('the wave', () => {
  let r: Range;
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
  });

  const at = new THREE.Vector3(0, 1, 0);
  const blast = (kind: 'thermoRocket' | 'rocket' = 'thermoRocket'): void => {
    r.combat.explode(at, {
      kind, source: 'rocket', team: 'player',
      radius: kind === 'rocket' ? TUNING.rocket.radius : T.radius,
      damage: kind === 'rocket' ? WEAPONS.rocket.damage : WEAPONS.rocket.damage * T.damage,
    });
  };

  it('strikes each body when the wall reaches it, the near before the far, with the blast a rocket would give it', () => {
    const near = r.enemies.add(0.4, 0);
    const mid = r.enemies.add(6, 0);
    const far = r.enemies.add(0, 11.5);
    const out = r.enemies.add(0, T.radius + 2.5);
    const t0 = r.ctx.time.elapsed;
    const struckAt = new Map<number, number>();
    const all = [near, mid, far, out];
    blast();
    // The frame of the blast: only what stood at the centre.
    expect(near.hits.length).toBe(1);
    expect(mid.hits.length).toBe(0);
    expect(far.hits.length).toBe(0);
    for (let i = 0; i < 60; i++) {
      r.run(1 / 60);
      for (const e of all) if (e.hits.length > 0 && !struckAt.has(e.uid)) struckAt.set(e.uid, r.ctx.time.elapsed - t0);
    }
    expect(mid.hits.length).toBe(1);
    expect(far.hits.length).toBe(1);
    // Past the radius the wall still throws what lies loose, and hurts nobody.
    expect(out.hits.length).toBe(0);
    // On time: the distance over the wave's speed, to within the two frames a step and its report take.
    expect(struckAt.get(mid.uid)!).toBeCloseTo(waveDelay('thermoRocket', 5), 1);
    expect(struckAt.get(far.uid)!).toBeCloseTo(waveDelay('thermoRocket', 11.5), 1);
    expect(struckAt.get(mid.uid)!).toBeLessThan(struckAt.get(far.uid)!);
    // What it was struck with is a blast like any other: its kind, where in its reach, the damage falling off with it.
    const m = mid.hits[0]!;
    const f = far.hits[0]!;
    expect(m.type).toBe('explosive');
    expect(m.blastKind).toBe('thermoRocket');
    expect(m.reach!).toBeGreaterThan(0.3);
    expect(f.reach!).toBeGreaterThan(m.reach!);
    expect(f.amount).toBeLessThan(m.amount);
    expect(f.amount).toBeGreaterThanOrEqual(WEAPONS.rocket.damage * T.damage * THERMO.edgeDamage - 1e-6);
    expect(m.explosionId).toBe(f.explosionId);
    expect(r.combat.waves.active).toBe(0);
  });

  it('pushes a body harder than a rocket would, and one the rocket cannot reach at all', () => {
    const mid = r.enemies.add(5, 0);
    const far = r.enemies.add(0, 11);
    blast();
    r.run(1);
    const thermo = mid.hits[0]!.force;
    expect(far.hits.length).toBe(1);
    r.reset();
    const mid2 = r.enemies.add(5, 0);
    const far2 = r.enemies.add(0, 11);
    blast('rocket');
    r.run(1);
    expect(mid2.hits.length).toBe(1);
    expect(far2.hits.length).toBe(0);
    expect(thermo).toBeGreaterThan(mid2.hits[0]!.force * 1.5);
  });

  it('never strikes a body twice, and a rocket still does all its work on its own frame', () => {
    const body = r.enemies.add(4, 0);
    blast();
    r.run(1.5);
    expect(body.hits.length).toBe(1);
    r.reset();
    const other = r.enemies.add(4, 0);
    blast('rocket');
    expect(other.hits.length).toBe(1);
    expect(r.combat.waves.active).toBe(0);
  });

  it('throws what lies loose in bands that follow one another out to its reach', () => {
    const bands: RadialBand[] = [];
    const whole: number[] = [];
    const band = r.physics.radialBand.bind(r.physics);
    r.physics.radialBand = (c, radius, force, b) => {
      bands.push({ ...b });
      band(c, radius, force, b);
    };
    const impulse = r.physics.radialImpulse.bind(r.physics);
    r.physics.radialImpulse = (c, radius, force) => {
      whole.push(radius);
      impulse(c, radius, force);
    };
    blast();
    expect(bands.length).toBe(1);
    expect(bands[0]!.inner).toBe(0);
    r.run(1);
    // A wave never throws the lot at once.
    expect(whole.length).toBe(0);
    for (let i = 1; i < bands.length; i++) {
      expect(bands[i]!.inner).toBeCloseTo(bands[i - 1]!.outer);
      expect(bands[i]!.id).toBe(bands[0]!.id);
      expect(bands[i]!.top).toBe(WAVE.top);
    }
    expect(bands.at(-1)!.outer).toBeCloseTo(T.radius * WAVE.reach);
    // And it took about as long as that far at that speed.
    expect(bands.length).toBeGreaterThan((T.radius * WAVE.reach) / WAVE.speed * 60 - 2);
    // A second wave has its own number, so it throws again what the first threw.
    blast();
    expect(bands.at(-1)!.id).not.toBe(bands[0]!.id);
  });

  it('is a copy on another screen: thrown, on time, and nobody hurt', () => {
    const body = r.enemies.add(3, 0);
    const bands: RadialBand[] = [];
    const band = r.physics.radialBand.bind(r.physics);
    r.physics.radialBand = (c, radius, force, b) => {
      bands.push({ ...b });
      band(c, radius, force, b);
    };
    expect(r.combat.pressureWave(at, 'thermoRocket', T.radius)).toBe(true);
    expect(r.combat.pressureWave(at, 'rocket', 8)).toBe(false);
    r.run(1);
    expect(body.hits.length).toBe(0);
    expect(bands.at(-1)!.outer).toBeCloseTo(T.radius * WAVE.reach);
  });

  it('falls back to a blast that goes off at once when every wave is busy', () => {
    for (let i = 0; i < MAX_WAVES; i++) expect(r.combat.pressureWave(at, 'thermoRocket', T.radius)).toBe(true);
    expect(r.combat.pressureWave(at, 'thermoRocket', T.radius)).toBe(false);
    const body = r.enemies.add(9, 0);
    blast();
    // No slot: struck on this frame, as by any blast.
    expect(body.hits.length).toBe(1);
    r.run(1);
    expect(r.combat.waves.active).toBe(0);
  });
});

describe('a band of a wave on loose bodies', () => {
  const chunk = (physics: Physics, x: number): RAPIER.RigidBody => {
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 1, 0).setGravityScale(0));
    physics.world.createCollider(RAPIER.ColliderDesc.ball(0.2).setMass(1).setCollisionGroups(groups(CG.Debris, CG.World)), body);
    return body;
  };
  const speed = (b: RAPIER.RigidBody): number => {
    const v = b.linvel();
    return Math.hypot(v.x, v.y, v.z);
  };

  it('throws only what the front passed, once, and faster than any other blast may', async () => {
    const physics = await Physics.create();
    const near = chunk(physics, 2);
    const far = chunk(physics, 6);
    physics.world.step();
    const center = new THREE.Vector3(0, 1, 0);
    const band: RadialBand = { id: 1, inner: 0, outer: 3, top: 2 };
    physics.radialBand(center, 20, 4000, band);
    expect(speed(near)).toBeGreaterThan(16);
    expect(speed(near)).toBeLessThanOrEqual(32 + 1e-3);
    expect(speed(far)).toBe(0);
    // The same wave's next band: the far one goes, and the near one, though it has flown into the band, is left alone.
    const was = speed(near);
    near.setTranslation({ x: 5, y: 1, z: 0 }, true);
    physics.world.step();
    band.inner = 3;
    band.outer = 7;
    physics.radialBand(center, 20, 4000, band);
    expect(speed(far)).toBeGreaterThan(16);
    expect(speed(near)).toBeCloseTo(was, 3);
    // Another wave throws it again.
    physics.radialBand(center, 20, 4000, { id: 2, inner: 3, outer: 7, top: 2 });
    expect(speed(near)).toBeGreaterThan(was);
  });

  it('tells a listener that throws things of each band, and one that does not of the wave once', async () => {
    const physics = await Physics.create();
    const plain: number[] = [];
    const banded: (RadialBand | undefined)[] = [];
    physics.radialListeners.add((_c, radius) => plain.push(radius));
    const hear = (_c: THREE.Vector3, _r: number, _s: number, band?: RadialBand): void => { banded.push(band && { ...band }); };
    physics.radialListeners.add(hear);
    physics.bandListeners.add(hear);
    const center = new THREE.Vector3();
    physics.radialBand(center, 20, 100, { id: 1, inner: 0, outer: 2 });
    physics.radialBand(center, 20, 100, { id: 1, inner: 2, outer: 4 });
    physics.radialBand(center, 20, 100, { id: 1, inner: 4, outer: 6 });
    expect(plain).toEqual([20]);
    expect(banded.map(b => b?.inner)).toEqual([0, 2, 4]);
    // Any other blast is one call to each, with no band.
    physics.radialImpulse(center, 8, 100);
    expect(plain).toEqual([20, 8]);
    expect(banded.at(-1)).toBeUndefined();
  });
});
