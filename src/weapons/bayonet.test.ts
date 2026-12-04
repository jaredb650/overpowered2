/**
 * The Furrow's bayonet (bayonet.ts; docs/proposals/furrow-rifle.md section 4, finish line "Piece 3"), on the real Weapons and
 * Combat over real Rapier (testkit.ts `makeRange`). The stub player does not move by itself, so the tests that measure a
 * lunge's travel move it by the velocity the bayonet writes, frame by frame, with no friction: the range probe
 * (tools/scripts/furrow-bayonet.mjs) measures the same on the game's own player.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GoreRegion } from '../characters/rig';
import type { ModId, WeaponId } from '../core/gameplay';
import { RunReport } from '../ui/runreport';
import { BAYONET } from './bayonetData';
import { bladeNotShot, type Bayonet } from './bayonet';
import { makeRange, type Dummy, type Range } from './testkit';

const FPS = 100;
const DT = 1 / FPS;
/** The test kit's bodies have no row: their radius is the melee code's fallback. */
const R = 0.35;

let r: Range;

beforeAll(async () => {
  r = await makeRange();
});

const bay = (): Bayonet => (r.weapons as unknown as { bayonet: Bayonet }).bayonet;
const spyKick = () => vi.spyOn(r.weapons as unknown as { startKick(): void }, 'startKick');

function setup(mods: ModId[] = ['furrowBayonet'], weapon: WeaponId = 'furrow'): void {
  r.reset();
  const p = r.player;
  p.position.set(0, 0, 0);
  p.eye.set(0, 1.6, 0);
  p.forward.set(0, 0, -1);
  p.yaw = 0;
  p.velocity.set(0, 0, 0);
  p.grounded = true;
  p.sliding = false;
  p.wallRunning = false;
  r.weapons.give(weapon);
  for (const m of mods) {
    r.weapons.grantMod(m);
    r.weapons.fitMod(m, true);
  }
  r.weapons.switchTo(weapon);
  r.run(0.6, FPS);
}

/** Frames with the stub player moved by its velocity (no friction): what the lunge's writes add up to. */
function runMoving(seconds: number): void {
  const p = r.player;
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    r.run(DT, FPS);
    p.position.addScaledVector(p.velocity, DT);
    p.eye.set(p.position.x, p.position.y + 1.6, p.position.z);
  }
}

/** F down for one frame (the press), held `seconds` more, then let go and one frame run (the release). */
function hold(seconds: number, moving = false): void {
  const step = moving ? runMoving : (s: number) => r.run(s, FPS);
  r.input.simulate('melee', true);
  step(DT);
  if (seconds > 0) step(seconds);
  r.input.simulate('melee', false);
  step(DT);
}

/** A body whose front (its surface on the line of the look) is `front` metres from the eye, straight ahead. */
function manAt(front: number, health = 100, x = 0): Dummy {
  return r.enemies.add(x, -(front + R), health);
}

function floored(x: number, z: number): Dummy {
  const d = r.enemies.add(x, z, 100);
  d.center.set(x, 0.35, z);
  const head = d.char.rig.bones.findIndex(b => b.name === 'head');
  d.char.bones[head]!.position.set(x, 0.25, z);
  d.char.bones[head]!.updateMatrixWorld(true);
  (d.char as unknown as { anim: { prone: boolean } }).anim = { prone: true };
  return d;
}

/** Frames from now until the bayonet is idle again. */
function framesToIdle(limit = 200): number {
  let n = 0;
  while (bay().busy && n < limit) {
    r.run(DT, FPS);
    n++;
  }
  return n;
}

/** The player's own seconds (a hit-stop holds them still) from now until the bayonet is idle again. */
function playerSecondsToIdle(limit = 200): number {
  let t = 0;
  for (let n = 0; bay().busy && n < limit; n++) {
    r.run(DT, FPS);
    t += r.ctx.time.playerDt;
  }
  return t;
}

describe('the hook: F on the Furrow with the bayonet', () => {
  it('a release before armAt stabs, at armAt and after it lunges', () => {
    for (const [held, want] of [[0, 'stab'], [0.1, 'stab'], [0.34, 'stab'], [0.35, 'lunge'], [2, 'lunge']] as const) {
      setup();
      const kick = spyKick();
      hold(held);
      expect(bay().state, `held ${held} s`).toBe(want);
      expect(kick).not.toHaveBeenCalled();
      kick.mockRestore();
    }
  });

  it('without the bayonet, or with another gun in hand, the press is the kick exactly as before', () => {
    for (const [weapon, mods] of [['furrow', []], ['smg', []], ['awl', []], ['furrow', ['furrowScope']]] as [WeaponId, ModId[]][]) {
      setup(mods, weapon);
      const kick = spyKick();
      r.tap('melee');
      expect(kick, `${weapon} ${mods.join(',')}`).toHaveBeenCalledTimes(1);
      expect(bay().busy).toBe(false);
      kick.mockRestore();
    }
  });

  it('Kick.ts is untouched by this work', () => {
    // The file the kick lives in is the base branch's, byte for byte (git diff is the proof in the report; this is the cheap one).
    const src = readFileSync(new URL('./melee/Kick.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/bayonet|furrow/i);
  });

  it('meleePress and quickMelee keep the order and the comment of the executions contract', () => {
    const src = readFileSync(new URL('./Weapons.ts', import.meta.url), 'utf8');
    const at = src.indexOf('private meleePress(): void {');
    expect(at).toBeGreaterThan(0);
    const body = src.slice(at, src.indexOf('\n  }\n', at));
    const exec = body.indexOf('// 1. EXECUTIONS (branch exec-a-core, not merged): a target in focus owns this press.');
    const comment = body.indexOf('//    if (this.meleeHold?.offer()) { <start the 0.45 s execution hold>; return; }');
    const blade = body.indexOf('if (this.bayonet.fitted) { this.bayonet.press(); return; }');
    const kick = body.indexOf('this.startKick();');
    expect(exec).toBeGreaterThan(0);
    expect(comment).toBeGreaterThan(exec);
    expect(blade).toBeGreaterThan(comment);
    expect(kick).toBeGreaterThan(blade);
    expect(src).toContain('quickMelee(): void {\n    if (this.bayonet.fitted) this.bayonet.stabNow(); else this.startKick();\n  }');
  });

  it('an execution offering the press owns it: the bayonet takes nothing, and the tap it decides on is the stab', () => {
    setup();
    const kick = spyKick();
    const begin = vi.fn();
    r.weapons.meleeHold = { offer: () => true, begin };
    hold(0.6);
    expect(bay().busy).toBe(false);
    expect(kick).not.toHaveBeenCalled();
    r.weapons.quickMelee();
    expect(bay().state).toBe('stab');
    r.weapons.meleeHold = null;
    kick.mockRestore();
  });

  it('quickMelee without the bayonet is the kick', () => {
    setup([], 'smg');
    const kick = spyKick();
    r.weapons.quickMelee();
    expect(kick).toHaveBeenCalledTimes(1);
    kick.mockRestore();
  });

  it('a weapon switch, the holster or a grenade ends a hold with no stab', () => {
    for (const end of ['switch', 'holster', 'grenade'] as const) {
      setup();
      r.weapons.give('smg');
      const man = manAt(1.5);
      r.input.simulate('melee', true);
      r.run(0.2, FPS);
      expect(bay().holding).toBe(true);
      if (end === 'switch') r.weapons.switchTo('smg');
      else if (end === 'holster') r.weapons.setHolstered(true);
      else {
        r.input.simulate('grenade', true);
        r.run(DT, FPS);
      }
      r.input.simulate('melee', false);
      r.input.simulate('grenade', false);
      r.run(0.5, FPS);
      expect(bay().busy, end).toBe(false);
      expect(man.hits, end).toHaveLength(0);
    }
  });
});

describe('the stab', () => {
  it('150 to one man whose front is within 2.1 m, none at 2.4 m', () => {
    setup();
    const near = manAt(2.0, 1000);
    hold(0.05);
    r.run(0.5, FPS);
    expect(near.hits).toHaveLength(1);
    expect(near.hits[0]!.amount).toBe(BAYONET.stab.damage);
    expect(near.hits[0]!.type).toBe('slash');
    expect(near.hits[0]!.source).toBe('furrow');
    expect(near.hits[0]!.severMult).toBe(0);

    setup();
    const far = manAt(2.4, 1000);
    hold(0.05);
    r.run(0.5, FPS);
    expect(far.hits).toHaveLength(0);
  });

  it('the long barrel reaches 0.16 m further', () => {
    setup(['furrowBayonet', 'furrowLong']);
    const man = manAt(2.2, 1000);
    hold(0.05);
    r.run(0.5, FPS);
    expect(man.hits).toHaveLength(1);

    setup();
    const short = manAt(2.2, 1000);
    hold(0.05);
    r.run(0.5, FPS);
    expect(short.hits).toHaveLength(0);
  });

  it('one man a stab: the nearest of two in line', () => {
    setup();
    const a = manAt(0.8, 1000);
    const b = manAt(1.6, 1000, 0.2);
    hold(0.05);
    r.run(0.5, FPS);
    expect(a.hits.length + b.hits.length).toBe(1);
    expect(a.hits).toHaveLength(1);
  });

  it('kills a 100 health man, and lands 0.06 s after the release', () => {
    setup();
    const man = manAt(1.2);
    hold(0.1);
    // The release frame ran; the blade lands impactAt later.
    r.run(BAYONET.stab.impactAt - 2 * DT, FPS);
    expect(man.hits).toHaveLength(0);
    r.run(3 * DT, FPS);
    expect(man.hits).toHaveLength(1);
    expect(man.alive).toBe(false);
  });

  it('about two a second: 0.34 s and 0.08 s before the next', () => {
    setup();
    hold(0);
    const n = framesToIdle();
    expect(n * DT).toBeCloseTo(BAYONET.stab.seconds, 1);
  });

  it('a tap on a man on the floor is the downward stab, and kills him', () => {
    setup();
    const man = floored(0, -1.4);
    hold(0.05);
    expect(bay().state).toBe('floor');
    r.run(0.6, FPS);
    expect(man.hits).toHaveLength(1);
    expect(man.hits[0]!.amount).toBe(BAYONET.floor.damage);
    expect(man.hits[0]!.region as GoreRegion).toBe('head');
    expect(man.alive).toBe(false);
  });

  it('a live grenade in reach is batted away', () => {
    setup();
    const bat = vi.spyOn(r.combat, 'batGrenade').mockReturnValue(new THREE.Vector3(0, 1.2, -2));
    hold(0.05);
    r.run(0.4, FPS);
    expect(bat).toHaveBeenCalled();
    expect(r.record.sounds).toContain('kick_hit');
    bat.mockRestore();
  });

  it('a stab with nothing in reach but a wall: sparks, the clang and a cut', () => {
    setup();
    // Out at x = 60, so the wall (which stays in the range) stands in no other test's way.
    r.wall(-1.8, 0.4, 'concrete', 60, 2);
    r.player.position.set(60, 0, 0);
    r.player.eye.set(60, 1.6, 0);
    hold(0.05);
    r.run(0.4, FPS);
    expect(r.record.sounds).toContain('sword_hit2');
    expect(r.record.decals.some(d => d.kind === 'slash')).toBe(true);
  });
});

describe('the charge', () => {
  it('a free lunge on flat ground carries 24 m/s for 0.22 s: about 5.3 m, then run speed', () => {
    setup();
    hold(BAYONET.armAt, true);
    expect(bay().state).toBe('lunge');
    runMoving(0.4);
    const last = bay().last;
    const dist = last.to.distanceTo(last.from);
    expect(dist).toBeGreaterThan(5.0);
    expect(dist).toBeLessThan(5.6);
    expect(last.endSpeed).toBeGreaterThanOrEqual(11);
    expect(last.endSpeed).toBeLessThanOrEqual(14);
    expect(last.locked).toBe(false);
  });

  it('at a man 6 m off it steers at him and ends 1.2 m from his front', () => {
    setup();
    // A man the blow kills, off the line of the look but inside the lock cone: the charge goes on to its stop.
    const man = r.enemies.add(1, -6, 100);
    const front = new THREE.Vector3(man.position.x, 0, man.position.z);
    hold(BAYONET.armAt, true);
    expect(bay().last.locked).toBe(true);
    runMoving(0.5);
    const last = bay().last;
    const flat = Math.hypot(front.x - last.to.x, front.z - last.to.z) - R;
    expect(flat).toBeGreaterThanOrEqual(1.0);
    expect(flat).toBeLessThanOrEqual(1.4);
  });

  it('the blow is 600, through a plate, and stops the lunge dead on a survivor', () => {
    setup();
    const man = manAt(1.2, 100000);
    man.armor = 50;
    hold(BAYONET.armAt);
    r.run(0.1, FPS);
    expect(man.hits).toHaveLength(1);
    expect(man.hits[0]!.amount).toBe(BAYONET.lunge.damage);
    expect(man.hits[0]!.pierces).toBe(true);
    expect(man.hits[0]!.armorPiercing).toBe(true);
    expect(man.health).toBe(100000 - BAYONET.lunge.damage);
    expect(bay().last.ended).toBe('stopped');
    expect(Math.hypot(r.player.velocity.x, r.player.velocity.z)).toBe(0);
  });

  it('a man-sized kill rides on: the lunge goes on, he is run through', () => {
    setup();
    const man = manAt(1.2, 100);
    hold(BAYONET.armAt);
    expect(man.alive).toBe(false);
    expect(bay().state).toBe('lunge');
    expect(bay().last.killed).toBe(true);
    expect(bay().last.carry).toBe('waiting');
  });

  it('a Brute or a boss takes the 600 and is not carried: the charge stops dead on him', () => {
    for (const kind of ['brute', 'boss'] as const) {
      setup();
      const man = manAt(1.2, 100);
      if (kind === 'brute') (man as unknown as { def: { radius: number } }).def = { radius: 0.72 };
      else man.isBoss = true;
      hold(BAYONET.armAt);
      expect(man.hits[0]!.amount, kind).toBe(BAYONET.lunge.damage);
      expect(bay().last.carry, kind).toBe('');
      expect(bay().last.ended, kind).toBe('stopped');
    }
  });

  it('one air lunge per time off the ground; landing gives it back', () => {
    setup();
    r.player.grounded = false;
    hold(BAYONET.armAt);
    expect(bay().state).toBe('lunge');
    framesToIdle();
    hold(BAYONET.armAt);
    expect(bay().state).toBe('stab');
    framesToIdle();
    r.run(BAYONET.stab.cooldown + DT, FPS);
    r.player.grounded = true;
    r.run(DT, FPS);
    r.player.grounded = false;
    hold(BAYONET.armAt);
    expect(bay().state).toBe('lunge');
  });

  it('in the air it follows the look down, never more than 15 degrees up', () => {
    setup();
    r.player.grounded = false;
    r.player.forward.set(0, 0.8, -0.6).normalize();
    hold(BAYONET.armAt);
    const v = r.player.velocity;
    expect(Math.atan2(v.y, Math.hypot(v.x, v.z))).toBeLessThanOrEqual((15 * Math.PI) / 180 + 1e-6);
    setup();
    r.player.grounded = false;
    r.player.forward.set(0, -0.6, -0.8).normalize();
    hold(BAYONET.armAt);
    expect(r.player.velocity.y).toBeLessThan(-10);
  });

  it('a dash pressed during the lunge ends it; a jump ends it and keeps run speed', () => {
    for (const key of ['dash', 'jump'] as const) {
      setup();
      hold(BAYONET.armAt);
      r.run(0.05, FPS);
      r.input.simulate(key, true);
      r.run(DT, FPS);
      r.input.simulate(key, false);
      expect(bay().last.ended).toBe(key);
      if (key === 'jump') expect(Math.hypot(r.player.velocity.x, r.player.velocity.z)).toBeLessThanOrEqual(BAYONET.lunge.keep + 1e-6);
    }
  });

  it('a miss locks F and the trigger for 0.30 s, a hit for 0.20 s', () => {
    for (const [hit, want] of [[false, BAYONET.lunge.missRecover], [true, BAYONET.lunge.hitRecover]] as const) {
      setup();
      if (hit) manAt(1.2, 100000);
      hold(BAYONET.armAt);
      let n = 0;
      while (bay().state === 'lunge' && n++ < 100) r.run(DT, FPS);
      expect(bay().state).toBe('recover');
      const mag = r.weapons.ammo().mag;
      r.input.simulate('fire', true);
      const seconds = playerSecondsToIdle();
      r.input.simulate('fire', false);
      expect(Math.abs(seconds - want), `hit ${hit}`).toBeLessThanOrEqual(DT + 1e-9);
      expect(r.weapons.ammo().mag, 'no round leaves during the lockout').toBe(mag);
    }
  });

  it('cannot fire, aim or reload while the charge is held', () => {
    setup();
    const mag = r.weapons.ammo().mag;
    r.input.simulate('melee', true);
    r.run(0.1, FPS);
    r.input.simulate('fire', true);
    r.input.simulate('aim', true);
    r.run(0.5, FPS);
    expect(r.weapons.ammo().mag).toBe(mag);
    expect(r.weapons.aim).toBe(0);
    expect(bay().holding).toBe(true);
    r.input.simulate('fire', false);
    r.input.simulate('aim', false);
    r.input.simulate('melee', false);
  });
});

describe('a stab is not a shot', () => {
  it('every weapon:fired the bayonet sends is a swing a listener can tell from a shot; a gun and a sword are not', () => {
    setup();
    const seen: { weapon: string; note?: unknown }[] = [];
    const off = r.ctx.events.on('weapon:fired', e => seen.push({ weapon: e.weapon, note: e.note ? { ...e.note } : undefined }));
    hold(0.05);
    r.run(0.5, FPS);
    hold(BAYONET.armAt);
    r.run(0.6, FPS);
    off();
    expect(seen.length).toBe(2);
    for (const f of seen) expect(bladeNotShot(f as never)).toBe(true);
    expect(bladeNotShot({ weapon: 'furrow' })).toBe(false);
    expect(bladeNotShot({ weapon: 'sword', note: { kind: 'swing' } as never })).toBe(false);
  });

  it('the run report counts no shot and no hit for a stab or a charge, and does for a round', () => {
    setup();
    const report = new RunReport(r.ctx);
    manAt(1.2, 100000);
    hold(0.05);
    r.run(0.5, FPS);
    hold(BAYONET.armAt);
    r.run(0.6, FPS);
    expect(report.shots).toBe(0);
    expect(report.hits).toBe(0);
    r.tap('fire');
    expect(report.shots).toBe(1);
  });

  it('each listener that treats weapon:fired as a gunshot asks bladeNotShot first', () => {
    const files = [
      '../enemies/outpost/index.ts', '../enemies/outpost/chatter/notice.ts', '../enemies/outpost/chatter/quiet.ts',
      '../enemies/commander/index.ts', '../progression/hardware.ts', '../progression/streaksV2.ts', '../ui/runreport.ts',
      '../enemies/EnemyManager.ts', '../net/world/crowd.ts', '../pvp/bridge.ts',
    ];
    for (const f of files) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src, f).toContain('bladeNotShot');
    }
    // The witness listens only for a satchel's throw: a stab never matches it.
    const witness = readFileSync(new URL('../enemies/outpost/chatter/witness.ts', import.meta.url), 'utf8');
    expect(witness).toMatch(/f\.weapon === 'satchel'/);
  });
});

describe('no allocation per frame', () => {
  it('every `new` in bayonet.ts is a field, a module constant or the constructor', () => {
    const src = readFileSync(new URL('./bayonet.ts', import.meta.url), 'utf8').split('\n');
    const bad = src.filter(l => /\bnew\s/.test(l) && !/^\s*(\*|\/\/)/.test(l))
      .filter(l => !/^(const |  private readonly |  readonly |    kind: 'swing'|    from: |    this\.show = new )/.test(l));
    expect(bad).toEqual([]);
    expect(src.join('\n')).not.toMatch(/\.clone\(\)|performance\.now|setTimeout/);
  });
});
