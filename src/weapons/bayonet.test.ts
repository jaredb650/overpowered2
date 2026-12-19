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
import { arm } from '../campaign/watch';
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

function setup(mods: ModId[] = ['furrowBayonet'], weapon: WeaponId = 'furrow', enter = true): void {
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
  if (enter && bay().fitted) toggle();
}

function toggle(): void {
  r.input.simulate('reload', true);
  r.run(BAYONET.switchHold + DT, FPS);
  r.input.simulate('reload', false);
  r.run(DT, FPS);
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

/** Fire down for one frame (the press), held `seconds` more, then let go and one frame run (the release). */
function hold(seconds: number, moving = false, fps = FPS): void {
  const dt = 1 / fps;
  const step = moving ? runMoving : (s: number) => r.run(s, fps);
  // Fire is down from the press frame to the release frame: `seconds` of player time between the two edges, at any frame rate.
  const held = Math.max(0, Math.round(seconds * fps) - 1);
  r.input.simulate('fire', true);
  step(dt);
  if (held > 0) step(held * dt);
  r.input.simulate('fire', false);
  step(dt);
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

/** The player's own seconds (a hit-stop holds them still) until the next press can load. */
function recoverySeconds(limit = 200): number {
  let t = 0;
  for (let n = 0; bay().state === 'recover' && n < limit; n++) {
    r.run(DT, FPS);
    t += r.ctx.time.playerDt;
  }
  return t;
}

describe('the Furrow selector and bayonet stance', () => {
  it('a tap stabs and a hold charges from the sword threshold', () => {
    for (const [held, want] of [[0, 'stab'], [0.1, 'stab'], [0.11, 'stab'], [0.12, 'lunge'], [0.34, 'lunge'], [0.35, 'lunge'], [2, 'lunge']] as const) {
      setup();
      const kick = spyKick();
      hold(held);
      expect(bay().state, `held ${held} s`).toBe(want);
      expect(kick).not.toHaveBeenCalled();
      kick.mockRestore();
    }
  });

  it('shows charge on the directional reticle without requesting the interaction ring', () => {
    setup();
    const ring = vi.fn();
    r.ctx.hud.hold = ring;
    try {
      r.input.simulate('fire', true);
      r.run(0.4, FPS);
      expect(bay().indicator).toMatchObject({ mode: 'thrust', tier: 'charged', charge: 1 });
      expect(ring).not.toHaveBeenCalled();
    } finally {
      delete r.ctx.hud.hold;
      r.input.simulate('fire', false);
    }
  });

  it('a full charge is ready at 0.35 s, with a shorter burst one frame earlier', () => {
    for (const fps of [60, 100]) {
      setup();
      hold(0.35, false, fps);
      expect(bay().state, `0.35 s at ${fps} Hz`).toBe('lunge');
      expect(r.player.velocity.length()).toBeCloseTo(BAYONET.lunge.speed);
      setup();
      hold(0.35 - 1 / fps, false, fps);
      expect(r.player.velocity.length()).toBeLessThan(BAYONET.lunge.speed);
      expect(r.player.velocity.length()).toBeGreaterThan(0);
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

  it('tap R reloads, holding it toggles once even mid-reload, and the rifle fires again on return', () => {
    setup(['furrowBayonet'], 'furrow', false);
    r.weapons.ammo().mag = 3;
    r.tap('reload');
    expect(r.weapons.reloading).toBe(true);
    r.input.simulate('reload', true);
    r.run(1.2, FPS);
    expect(r.weapons.reloading).toBe(false);
    expect(r.weapons.bayonetUp).toBe(true);
    expect(r.weapons.ammoMode).toBe('BAYONET');
    r.input.simulate('reload', false);
    r.run(DT, FPS);
    r.tap('reload');
    expect(r.weapons.reloading).toBe(false);
    toggle();
    expect(r.weapons.bayonetUp).toBe(false);
    r.tap('fire');
    expect(r.weapons.ammo().mag).toBe(2);
  });

  it('F kicks in either stance and still yields to an execution', () => {
    for (const enter of [false, true]) {
      setup(['furrowBayonet'], 'furrow', enter);
      const kick = spyKick();
      const begin = vi.fn();
      r.weapons.meleeHold = { offer: () => true, begin };
      r.tap('melee');
      expect(begin).toHaveBeenCalledOnce();
      expect(kick).not.toHaveBeenCalled();
      r.weapons.meleeHold = null;
      r.tap('melee');
      expect(kick).toHaveBeenCalledOnce();
      expect(bay().busy).toBe(false);
      kick.mockRestore();
    }
  });

  it('keeps the selected stance across the execution park and redraw without spending a round', () => {
    for (const enter of [false, true]) {
      setup(['furrowBayonet'], 'furrow', enter);
      const mag = r.weapons.ammo().mag;
      r.weapons.meleeHold = { offer: () => true, begin: () => true, locked: () => true };
      const player = r.player as unknown as { parked: boolean };
      player.parked = true;
      r.weapons.setHolstered(true);
      r.run(1.1, FPS);
      r.weapons.setHolstered(false);
      r.run(0.15, FPS);
      player.parked = false;
      r.weapons.meleeHold = null;
      r.run(0.5, FPS);
      expect(r.weapons.bayonetUp).toBe(enter);
      expect(r.weapons.ammo().mag).toBe(mag);
      expect(bay().busy).toBe(false);
    }
  });

  it.each(['neutral', 'forward', 'back'] as const)('chains buffered %s taps into two jabs and a piercing drive', direction => {
    setup();
    const man = manAt(1.5, 5000);
    const side = manAt(1.1, 5000, 1.1);
    if (direction !== 'neutral') r.input.simulate(direction, true);
    const mag = r.weapons.ammo().mag;
    hold(0.04);
    r.run(0.26, FPS);
    hold(0.03);
    r.run(0.3, FPS);
    expect(bay().state).toBe('stab2');
    expect(side.hits).toHaveLength(0);
    framesToIdle();
    hold(0.05);
    expect(bay().state).toBe('drive');
    framesToIdle();
    expect(man.hits.map(h => h.amount)).toEqual([150, 175, 340]);
    expect(man.hits[2]!.armorPiercing).toBe(true);
    expect(r.weapons.ammo().mag).toBe(mag);
    r.run(0.5, FPS);
    hold(0.03);
    expect(bay().state).toBe('stab');
  });

  it.each(['left', 'right'] as const)('locks a %s cut on press, including on diagonals, and never dashes', side => {
    for (const heavy of [false, true]) {
      setup();
      const swing = vi.spyOn(r.ctx.viewmodel, 'swing');
      const center = manAt(1.4, 5000);
      const crowd = [manAt(1.1, 5000, 1.1), manAt(1.1, 5000, -1.1)];
      const mask = vi.fn();
      r.ctx.viewmodel.setStabBody = mask;
      r.input.simulate('forward', true);
      r.input.simulate(side, true);
      r.input.simulate('fire', true);
      r.run(0.03, FPS);
      r.input.simulate(side, false);
      if (heavy) r.run(0.4, FPS);
      expect(bay().indicator).toMatchObject({
        mode: 'slash', tier: heavy ? 'charged' : 'light', angleDeg: side === 'left' ? 14 : 166,
      });
      r.input.simulate('fire', false);
      r.run(DT, FPS);
      expect(bay().state).toBe(heavy ? 'heavyHook' : 'hook');
      expect(swing.mock.calls[0]![0]).toBe(side === 'left' ? (heavy ? 'heavyLeft' : 'light1') : (heavy ? 'heavyRight' : 'light2'));
      framesToIdle();
      expect(Math.sign(center.hits[0]!.dir.x)).toBe(side === 'left' ? 1 : -1);
      for (const target of [center, ...crowd]) {
        expect(target.hits.map(h => h.amount)).toEqual([heavy ? BAYONET.heavyHook.damage : BAYONET.hook.damage]);
        expect(target.hits[0]!.pierces).toBeFalsy();
      }
      expect(r.player.velocity.length()).toBe(0);
      expect(r.record.sounds).not.toContain('blade_dash');
      expect(mask).not.toHaveBeenCalled();
      delete r.ctx.viewmodel.setStabBody;
      swing.mockRestore();
    }
  });

  it('cancels opposing directions and keeps a charged thrust when strafing after the press', () => {
    setup();
    r.input.simulate('left', true);
    r.input.simulate('right', true);
    r.input.simulate('fire', true);
    r.run(0.04, FPS);
    r.input.simulate('right', false);
    r.run(0.36, FPS);
    expect(bay().indicator).toMatchObject({ mode: 'thrust', tier: 'charged', charge: 1 });
    r.input.simulate('fire', false);
    r.run(DT, FPS);
    expect(bay().state).toBe('lunge');
  });

  it('remembers the side of a released buffered tap and counts held time through recovery', () => {
    setup();
    hold(0.03);
    r.run(0.21, FPS);
    r.input.simulate('left', true);
    hold(0.05);
    r.input.simulate('left', false);
    r.run(0.12, FPS);
    expect(bay().indicator).toMatchObject({ mode: 'slash', angleDeg: 14 });
    hold(0.36);
    expect(bay().state).toBe('lunge');
    expect(r.player.velocity.length()).toBeCloseTo(BAYONET.lunge.speed);
  });

  it('takes a side counter as a heavy slash and leaves a downed target alone on a side press', () => {
    setup();
    floored(0, -1.4);
    r.input.simulate('right', true);
    hold(0.04);
    expect(bay().state).toBe('hook');
    framesToIdle();
    r.tap('aim');
    expect(r.weapons.guard(new THREE.Vector3(0, 0, 1))).toBe('block');
    hold(0.02);
    expect(bay().state).toBe('heavyHook');
    expect(bay().indicator.tier).toBe('charged');
    expect(r.player.velocity.length()).toBe(0);
  });

  it('a timed frontal check primes a countercharge, a whiff leaves an opening', () => {
    setup();
    const incoming = new THREE.Vector3(0, 0, 1);
    r.tap('aim');
    expect(r.weapons.guard(r.player.forward)).toBe('none');
    expect(r.weapons.guard(incoming, 20, { explosive: true })).toBe('none');
    expect(r.weapons.guard(incoming)).toBe('block');
    expect(bay().counterReady).toBe(true);
    hold(0.03);
    expect(bay().state).toBe('lunge');
    setup();
    r.tap('aim');
    r.run(0.19, FPS);
    expect(r.weapons.guard(incoming)).toBe('none');
    framesToIdle();
    hold(0.03);
    expect(bay().state).toBe('stab');
  });

  it('shows the next direction, resets the chain and drops the stance when unfitted', () => {
    setup();
    expect(r.weapons.katanaSlashIndicator?.mode).toBe('thrust');
    hold(0.04);
    framesToIdle();
    expect(r.weapons.katanaSlashIndicator?.mode).toBe('thrust');
    r.input.simulate('right', true);
    expect(r.weapons.katanaSlashIndicator?.mode).toBe('slash');
    r.input.simulate('right', false);
    hold(0.04);
    framesToIdle();
    expect(r.weapons.katanaSlashIndicator?.tier).toBe('heavy');
    r.run(BAYONET.chainGrace + DT, FPS);
    expect(r.weapons.katanaSlashIndicator?.tier).toBe('light');
    expect(r.weapons.katanaSlashIndicator?.mode).toBe('thrust');
    r.input.simulate('fire', true);
    r.run(0.2, FPS);
    r.weapons.fitMod('furrowBayonet', false);
    r.input.simulate('fire', false);
    r.run(0.5, FPS);
    expect(bay().busy).toBe(false);
    expect(r.weapons.bayonetUp).toBe(false);
    expect(r.weapons.katanaSlashIndicator).toBeNull();
    expect(r.weapons.ammo().mag).toBe(5);
  });

  it('stops a melee attack from the front and loses the counter after its window', () => {
    setup();
    r.tap('aim');
    expect(r.weapons.parryMelee(new THREE.Vector3(0, 0, 1))).toBe(false);
    expect(r.weapons.parryMelee(new THREE.Vector3(0, 0, -1))).toBe(true);
    expect(r.weapons.katanaSlashIndicator?.instantReady).toBe(true);
    r.run(BAYONET.check.counter + 0.1, FPS);
    expect(bay().counterReady).toBe(false);
    hold(0.02);
    expect(bay().state).toBe('stab');
  });

  it('keeps the stance through a temporary holster but drops it on switching weapons', () => {
    setup();
    r.weapons.setHolstered(true);
    r.weapons.setHolstered(false);
    r.run(0.5, FPS);
    expect(r.weapons.bayonetUp).toBe(true);
    r.weapons.give('smg');
    r.weapons.switchTo('smg');
    r.weapons.switchTo('furrow');
    expect(r.weapons.bayonetUp).toBe(false);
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
      r.input.simulate('fire', true);
      r.run(0.2, FPS);
      expect(bay().holding).toBe(true);
      if (end === 'switch') r.weapons.switchTo('smg');
      else if (end === 'holster') r.weapons.setHolstered(true);
      else {
        r.input.simulate('grenade', true);
        r.run(DT, FPS);
      }
      r.input.simulate('fire', false);
      r.input.simulate('grenade', false);
      r.run(0.5, FPS);
      expect(bay().busy, end).toBe(false);
      expect(man.hits, end).toHaveLength(0);
    }
  });
});

describe('the stab', () => {
  it('masks a distant jab inside its victim, brings the blade back out and leaves the hook clear', () => {
    setup();
    const target = manAt(1.85, 5000);
    const root = new THREE.Group();
    Object.assign(target.char, { root });
    const mask = vi.fn();
    const spray = vi.fn();
    const sinks: number[] = [];
    const previousSink = r.ctx.viewmodel.setSink;
    r.ctx.viewmodel.setSink = m => { sinks.push(m); };
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, { get: (t, k) => k === 'bloodStab' ? spray : Reflect.get(t, k) });
    r.ctx.viewmodel.setStabBody = mask;
    try {
      hold(0.04);
      r.run(0.11, FPS);
      expect(spray).toHaveBeenCalledTimes(1);
      expect(mask).toHaveBeenNthCalledWith(1, root, expect.any(Number), expect.any(THREE.Vector3));
      const depth = mask.mock.calls[0]![1];
      expect(depth).toBeCloseTo(BAYONET.embedDepth / (1.85 + R));
      framesToIdle();
      expect(mask.mock.calls.some(([body, scale]) => body === root && scale > depth && scale < 1)).toBe(true);
      expect(mask).toHaveBeenLastCalledWith(null);
      expect(Math.max(...sinks)).toBeCloseTo(BAYONET.sink);
      expect(sinks.at(-1)).toBe(0);
      sinks.length = 0;
      mask.mockClear();
      r.input.simulate('right', true);
      hold(0.04);
      expect(bay().state).toBe('hook');
      framesToIdle();
      expect(target.hits).toHaveLength(2);
      expect(mask).not.toHaveBeenCalled();
      expect(spray).toHaveBeenCalledTimes(2);
      expect(sinks.some(m => m > 0)).toBe(false);
    } finally {
      r.ctx.viewmodel.setSink = previousSink;
      r.ctx.fx = fx;
      delete r.ctx.viewmodel.setStabBody;
    }
  });

  it('clears the contact mask when interrupted during a charge or floor finisher', () => {
    for (const floor of [false, true]) {
      setup();
      const victim = floor ? floored(0, -1.4) : manAt(0.75, 5000);
      const root = new THREE.Group();
      Object.assign(victim.char, { root });
      const mask = vi.fn();
      r.ctx.viewmodel.setStabBody = mask;
      try {
        hold(floor ? 0.04 : 0.4);
        for (let i = 0; i < 40 && !mask.mock.calls.length; i++) r.run(DT, FPS);
        expect(mask).toHaveBeenCalledWith(root, expect.any(Number));
        bay().cancel();
        expect(mask).toHaveBeenLastCalledWith(null);
      } finally {
        delete r.ctx.viewmodel.setStabBody;
      }
    }
  });

  it('keeps the blade visible on a miss, a blocked jab and a machine hit', () => {
    const mask = vi.fn();
    r.ctx.viewmodel.setStabBody = mask;
    try {
      for (const kind of ['miss', 'blocked', 'machine']) {
        setup();
        mask.mockClear(); // Equipping clears the previous weapon's mask.
        const target = manAt(kind === 'miss' ? 3 : 1.4, 5000);
        Object.assign(target.char, { root: new THREE.Group() });
        target.armor = kind === 'blocked' ? 100 : 0;
        Object.assign(target, { machine: kind === 'machine' });
        hold(0.04);
        framesToIdle();
        expect(target.hits).toHaveLength(kind === 'miss' ? 0 : 1);
        expect(mask).not.toHaveBeenCalled();
      }
    } finally {
      delete r.ctx.viewmodel.setStabBody;
    }
  });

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
    const man = manAt(0.6);
    hold(0.1);
    // The release frame ran; the blade lands impactAt later.
    r.run(BAYONET.stab.impactAt - 2 * DT, FPS);
    expect(man.hits).toHaveLength(0);
    r.run(3 * DT, FPS);
    expect(man.hits).toHaveLength(1);
    expect(man.alive).toBe(false);
  });

  it('the jab recovers in 0.34 s', () => {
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
    r.combat.spawnProjectile({
      kind: 'grenade',
      team: 'enemy',
      origin: new THREE.Vector3(0, 1.2, -2),
      velocity: new THREE.Vector3(0, 0, 0),
      gravity: 0,
      fuse: 2,
      damage: 100,
      explosion: { radius: 5, damage: 100, kind: 'grenade' },
      source: 'frag',
    });
    const bat = vi.spyOn(r.combat, 'batGrenade');
    hold(0.05);
    r.run(0.4, FPS);
    expect(bat).toHaveBeenCalled();
    expect(r.record.sounds).toContain('grenade_punt');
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

  it.each([20, 30, 60, 144])('stops a locked charge at the target even at %i Hz', fps => {
    setup();
    manAt(5.5, 100);
    hold(0.4, false, fps);
    const p = r.player;
    for (let i = 0; i < fps && bay().lunging; i++) {
      p.position.addScaledVector(p.velocity, 1 / fps);
      p.eye.copy(p.position).setY(1.6);
      r.run(1 / fps, fps);
    }
    expect(bay().last.locked).toBe(true);
    expect(5.5 + bay().last.to.z).toBeGreaterThanOrEqual(BAYONET.lunge.stop - 0.001);
    expect(5.5 + bay().last.to.z).toBeLessThan(1.42);
  });

  it('the blow is 600, through a plate, and stops the lunge dead on a survivor', () => {
    setup();
    const man = manAt(0.6, 100000);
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

  it('the blow waits for the point: a man met at the edge of the reach is struck when the blade is in his chest', () => {
    setup();
    // The real rig's muzzle is about 1.2 m ahead of the eye (the range probe: the point 1.57 m ahead at rest); the stub's is 0.6.
    const vm = r.ctx.viewmodel as unknown as { muzzle: (out: THREE.Vector3) => THREE.Vector3 };
    const stub = vm.muzzle;
    vm.muzzle = out => out.copy(r.player.eye).addScaledVector(r.player.forward, 1.18);
    try {
      // His middle 4.4 m off: inside the 2.3 m reach once the charge is under way, but the point reaches him later.
      const man = manAt(4, 100000);
      hold(BAYONET.armAt, true);
      let n = 0;
      let metFrom = -1;
      while (man.hits.length === 0 && n++ < 40) {
        runMoving(DT);
        const surface = -(man.center.z - r.player.eye.z) - R;
        if (metFrom < 0 && surface <= BAYONET.lunge.reach) metFrom = surface;
      }
      expect(man.hits).toHaveLength(1);
      // Met inside the reach first, then struck with the point (eye + 1.18 + 0.393) at his middle less 0.1 m, give or take a
      // frame of the charge.
      expect(metFrom).toBeGreaterThan(1);
      const point = r.player.eye.z - 1.18 - 0.393;
      expect(point - man.center.z).toBeLessThanOrEqual(0.1 + 28 * DT + 1e-6);
      expect(point - man.center.z).toBeGreaterThanOrEqual(-0.1);
    } finally {
      vm.muzzle = stub;
    }
  });

  it('a man-sized kill rides on: the lunge goes on, he is run through', () => {
    setup();
    const man = manAt(0.6, 100);
    hold(BAYONET.armAt);
    expect(man.alive).toBe(false);
    expect(bay().state).toBe('lunge');
    expect(bay().last.killed).toBe(true);
    expect(bay().last.carry).toBe('waiting');
  });

  it('a Brute or a boss takes the 600 and is not carried: the charge stops dead on him', () => {
    for (const kind of ['brute', 'boss'] as const) {
      setup();
      const man = manAt(0.6, 100);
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
    expect(bay().state).toBe('drive');
    framesToIdle();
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
      if (hit) manAt(0.6, 100000);
      hold(BAYONET.armAt);
      let n = 0;
      while (bay().state === 'lunge' && n++ < 100) r.run(DT, FPS);
      expect(bay().state).toBe('recover');
      const mag = r.weapons.ammo().mag;
      r.input.simulate('fire', true);
      const seconds = recoverySeconds();
      expect(bay().state).toBe('hold');
      r.input.simulate('fire', false);
      expect(Math.abs(seconds - want), `hit ${hit}`).toBeLessThanOrEqual(DT + 1e-9);
      expect(r.weapons.ammo().mag, 'no round leaves during the lockout').toBe(mag);
    }
  });

  it('cannot fire, aim or reload while the charge is held', () => {
    setup();
    const mag = r.weapons.ammo().mag;
    r.input.simulate('fire', true);
    r.run(0.1, FPS);
    r.input.simulate('reload', true);
    r.run(0.15, FPS);
    r.input.simulate('reload', false);
    r.run(0.35, FPS);
    expect(r.weapons.ammo().mag).toBe(mag);
    expect(r.weapons.aim).toBe(0);
    expect(bay().holding).toBe(true);
    r.input.simulate('fire', false);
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
    manAt(0.6, 100000);
    hold(0.05);
    r.run(0.5, FPS);
    hold(BAYONET.armAt);
    r.run(0.6, FPS);
    expect(report.shots).toBe(0);
    expect(report.hits).toBe(0);
    toggle();
    r.tap('fire');
    expect(report.shots).toBe(1);
  });

  it('a mission\'s cue on the first shot (the Outpost\'s knock) waits for a round, not a stab', () => {
    let hear: ((payload: unknown) => void) | null = null;
    const host = { listen: (_event: string, fn: (payload: unknown) => void) => { hear = fn; return () => {}; } };
    const watch = arm({ event: 'weapon:fired' }, { host } as never);
    hear!({ weapon: 'furrow', note: { kind: 'swing' } });
    expect(watch.test(0)).toBe(false);
    hear!({ weapon: 'furrow' });
    expect(watch.test(0)).toBe(true);
  });

  it('each listener that treats weapon:fired as a gunshot asks bladeNotShot first', () => {
    const files = [
      '../enemies/outpost/index.ts', '../enemies/outpost/chatter/notice.ts', '../enemies/outpost/chatter/quiet.ts',
      '../enemies/commander/index.ts', '../progression/hardware.ts', '../progression/streaksV2.ts', '../ui/runreport.ts',
      '../enemies/EnemyManager.ts', '../net/world/crowd.ts', '../pvp/bridge.ts',
      '../allies/index.ts', '../ui/Hud.ts', '../contracts/chipsTactical.ts', '../campaign/watch.ts',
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

describe('the code check\'s cases (pass 3)', () => {
  type W = { slots: Record<string, { ammo: { mag: number; reserve: number } }>; drySwap: number; cooking: boolean };
  const w = () => r.weapons as unknown as W;

  it('a dry rifle\'s swap waits while the bayonet has the hands, and happens once it lets go', () => {
    setup();
    r.weapons.give('smg');
    w().slots.furrow!.ammo.mag = 0;
    w().slots.furrow!.ammo.reserve = 0;
    w().drySwap = 0.2;
    r.input.simulate('fire', true);
    r.run(0.6, FPS);
    expect(r.weapons.current).toBe('furrow');
    expect(bay().holding).toBe(true);
    r.input.simulate('fire', false);
    r.run(1, FPS);
    expect(r.weapons.current).toBe('furrow');
    toggle();
    expect(r.weapons.current).toBe('smg');
  });

  it('a weapon switch or a seat lets go of a body on the blade, or of the wait for one', () => {
    setup();
    r.weapons.give('smg');
    manAt(0.6, 100);
    hold(BAYONET.armAt);
    expect(bay().last.carry).toBe('waiting');
    expect(bay().ownsHands).toBe(true);
    r.weapons.switchTo('smg');
    expect(bay().ownsHands).toBe(false);
    expect(bay().last.carry).toBe('lost');

    setup();
    manAt(0.6, 100);
    hold(BAYONET.armAt);
    (r.player as unknown as { parked: boolean }).parked = true;
    r.run(DT, FPS);
    (r.player as unknown as { parked: boolean }).parked = false;
    expect(bay().ownsHands).toBe(false);
    expect(bay().last.carry).toBe('lost');
  });

  it('a guest says RUN THROUGH at once only on a near-certain guess, and drops an unconfirmed one after 0.25 s', () => {
    const ctx = r.ctx as unknown as { coop: unknown; hud: { callout?: (t: string) => void } };
    const callout = vi.fn();
    const real = r.enemies.applyDamage.bind(r.enemies);
    try {
      // `soon`: the guest's own prediction says killSoon (as a live guest's damage model does): still only a guess.
      for (const [health, sure, soon] of [[200, true, false], [450, false, false], [450, false, true]] as const) {
        setup();
        ctx.hud.callout = callout;
        callout.mockClear();
        const man = manAt(0.6, health);
        // On a guest the blow is a claim: the host's word on his death comes later (here: never).
        ctx.coop = { world: { notMine: () => false }, hosting: false };
        r.enemies.applyDamage = (_e, d) => ({ dealt: d.amount, killed: false, killSoon: soon, headshot: false, severed: [], blocked: false });
        hold(BAYONET.armAt);
        expect(bay().last.killed, `health ${health}`).toBe(true);
        expect(callout.mock.calls.some(c => c[0] === 'RUN THROUGH'), `health ${health}`).toBe(sure);
        // 0.25 s of the player's time (the hit-stop's 0.09 s at a twentieth of the pace comes on top here; none in a real match).
        r.run(0.5, FPS);
        expect(bay().last.carry, `health ${health}`).toBe('lost');
        expect(bay().last.killed, `health ${health}`).toBe(false);
        expect(man.alive).toBe(true);
        ctx.coop = undefined;
        r.enemies.applyDamage = real;
      }
    } finally {
      ctx.coop = undefined;
      r.enemies.applyDamage = real;
    }
  });

  it('lets go at withdrawal, before a buffered cut can pull the body sideways', () => {
    setup();
    const man = manAt(0.6);
    const gore = r.ctx.gore;
    const carry = vi.fn(() => new THREE.Vector3(0, 1.4, -1));
    const fling = vi.fn();
    r.ctx.gore = new Proxy(gore, { get: (t, k) => k === 'carry' ? carry : k === 'fling' ? fling : Reflect.get(t, k) });
    try {
      hold(BAYONET.armAt);
      // A dead enemy is reset by the pool even when the ragdoll is still there.
      man.center.set(0, 0, 0);
      r.run(0.4, FPS);
      expect(bay().last.carry).toBe('carried');
      r.input.simulate('left', true);
      hold(0.04);
      r.run(0.18, FPS);
      expect(bay().state).toBe('hook');
      expect(bay().last.carry).toBe('thrown');
      expect(fling).toHaveBeenCalledExactlyOnceWith(man.char, expect.any(THREE.Vector3), 0);
      const calls = carry.mock.calls.length;
      framesToIdle();
      expect(carry.mock.calls.length).toBe(calls);
    } finally {
      r.ctx.gore = gore;
    }
  });

  it('cannot hit a stale charge candidate that moved out of reach while the tip was travelling', () => {
    setup();
    const man = manAt(1.8);
    hold(BAYONET.armAt);
    man.position.x = man.center.x = 10;
    framesToIdle();
    expect(man.hits).toHaveLength(0);
    expect(bay().last.carry).toBe('');
  });

  it('drops a separated ragdoll without dragging it through the camera or leaving the mask', () => {
    setup();
    const man = manAt(0.6);
    Object.assign(man.char, { root: new THREE.Group() });
    const gore = r.ctx.gore;
    const mask = vi.fn();
    r.ctx.viewmodel.setStabBody = mask;
    const chest = new THREE.Vector3(0, 1.4, -1.1);
    const velocity = new THREE.Vector3();
    const carry: NonNullable<typeof gore.carry> = (_body, pull) => {
      pull(chest, velocity);
      return chest;
    };
    r.ctx.gore = new Proxy(gore, { get: (t, k) => k === 'carry' ? carry : Reflect.get(t, k) });
    try {
      hold(BAYONET.armAt);
      r.run(DT, FPS);
      expect(bay().last.carry).toBe('carried');
      expect(velocity.length()).toBeGreaterThan(0);
      velocity.setScalar(0);
      r.player.forward.negate();
      r.run(DT, FPS);
      expect(bay().last.carry).toBe('lost');
      expect(velocity.length()).toBe(0);
      expect(mask).toHaveBeenLastCalledWith(null);
    } finally {
      r.ctx.gore = gore;
      delete r.ctx.viewmodel.setStabBody;
    }
  });

  it('a body waited for is never taken from an enemy reused for a new man', () => {
    setup();
    const man = manAt(0.6, 100);
    hold(BAYONET.armAt);
    expect(bay().last.carry).toBe('waiting');
    // The pool hands the same enemy object to a new man: a new number, alive again.
    (man as { uid: number }).uid = 999;
    man.alive = true;
    r.run(DT, FPS);
    expect(bay().last.carry).toBe('lost');
    expect(bay().ownsHands).toBe(true); // still the charge's lockout, but nothing on the blade
    r.run(0.4, FPS);
    expect(bay().ownsHands).toBe(false);
  });

  it('a body already on the blade stays there when the enemy object is reused for a new man', () => {
    setup();
    const gore = r.ctx.gore;
    const held = new THREE.Vector3(0, 1.2, -1.5);
    // Gore holds the corpse (the test kit's gore holds nothing): the carry reads where its chest is.
    r.ctx.gore = new Proxy(gore, { get: (t, k) => (k === 'carry' ? () => held : Reflect.get(t, k)) });
    try {
      const man = manAt(0.6, 100);
      hold(BAYONET.armAt);
      r.run(DT, FPS);
      expect(bay().last.carry).toBe('carried');
      // The pool hands the enemy object to a new man while his corpse rides the blade.
      (man as { uid: number }).uid = 999;
      man.alive = true;
      r.run(DT, FPS);
      expect(bay().last.carry).toBe('carried');
    } finally {
      r.ctx.gore = gore;
    }
  });

  it('an air lunge locked on a man above never climbs past 15 degrees', () => {
    setup();
    r.player.grounded = false;
    r.enemies.add(0, -4, 100000, 3);
    r.player.forward.set(0, 0.6, -0.8).normalize();
    hold(BAYONET.armAt);
    for (let i = 0; i < 10 && bay().lunging; i++) {
      const v = r.player.velocity;
      expect(Math.atan2(v.y, Math.hypot(v.x, v.z))).toBeLessThanOrEqual((15 * Math.PI) / 180 + 1e-6);
      r.run(DT, FPS);
    }
  });

  it('a jump out of an air lunge keeps its lift', () => {
    setup();
    r.player.grounded = false;
    hold(BAYONET.armAt);
    r.run(0.05, FPS);
    // The player's jump has put its lift on (the player runs before the arsenal in a frame).
    r.player.velocity.y = 9;
    r.input.simulate('jump', true);
    r.run(DT, FPS);
    r.input.simulate('jump', false);
    expect(bay().last.ended).toBe('jump');
    expect(r.player.velocity.y).toBe(9);
  });

  it('a blow in the lockout after a lunge never takes away a dash made since', () => {
    setup();
    hold(BAYONET.armAt);
    let n = 0;
    while (bay().lunging && n++ < 100) r.run(DT, FPS);
    expect(bay().state).toBe('recover');
    // A man steps onto the point inside the live-after window, as the player dashes.
    manAt(0.6, 100000);
    r.player.velocity.set(0, 0, -26);
    r.run(DT, FPS);
    expect(bay().last.hit).toBe(true);
    expect(r.player.velocity.z).toBe(-26);
  });

  it('a cooking grenade keeps the bayonet from starting, and a held right button is no aim while it works', () => {
    setup();
    r.input.simulate('grenade', true);
    r.run(0.05, FPS);
    expect(w().cooking).toBe(true);
    r.input.simulate('fire', true);
    r.run(0.1, FPS);
    expect(bay().busy).toBe(false);
    r.input.simulate('fire', false);
    r.input.simulate('grenade', false);
    r.run(0.5, FPS);
    r.input.simulate('aim', true);
    r.run(0.2, FPS);
    expect(bay().state).toBe('check');
    expect(r.weapons.aimHeld).toBe(false);
    r.input.simulate('aim', false);
  });
});

describe('no allocation per frame', () => {
  it('every `new` in bayonet.ts is a field, a module constant or the constructor', () => {
    const src = readFileSync(new URL('./bayonet.ts', import.meta.url), 'utf8').split('\n');
    const bad = src.filter(l => /\bnew\s/.test(l) && !/^\s*(\*|\/\/)/.test(l))
      .filter(l => !/^(const |  private readonly |  readonly |    kind: 'swing'|    from: |    this\.(?:show|stabHold) = new )/.test(l));
    expect(bad).toEqual([]);
    expect(src.join('\n')).not.toMatch(/\.clone\(\)|performance\.now|setTimeout/);
  });
});
