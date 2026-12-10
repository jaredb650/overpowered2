/**
 * Redesigned Katana Combat Rework & Instant Standing Kicks Regression:
 *  - Katana Offense (LMB): explicit taps for 3-hit light slashes (`light1..3`) & S+tap 3-hit light stabs (`stab1..3`),
 *    NO hold-to-auto-slash spam, nerfed light damage (`39 / 43.5 / 51`), buffered rapid tapping, all 4 combos
 *    (`sst` cleave, `ssst` tornado, `tts` wave, `stt` flurry), non-katana melee weapons untouched.
 *  - Katana Directional Heavies (hold LMB >= HOLD_THRESHOLD): all 5 load stances (`up`, `overhead`, `left`, `right`,
 *    `thrust`), direction locked at press/charge start so the player can move freely while charging, linear charge
 *    scaling (`0 -> 1`, faster with `swordEnergy`), exact authored timings & damage ranges (`117->168`, `120->177`,
 *    `126->192`, `129->198`), `heavyThrust` stabSink burial, and clean cancellation on RMB, kick (F), holster, weapon
 *    switch, execution lock, sheath, and death (dashing does NOT cancel heavy load).
 *  - Katana Defense & Instinct (RMB): NO tap-RMB stab; quick-tap RMB (`< GUARD_HOLD_THRESHOLD`) opens zero-lag perfect
 *    parry (`guarding === false`) and immediately snaps into `parryWhiff` on frame 0 when no lookahead hit occurs
 *    (skipping `parryWhiff` on an immediate lookahead parry), chain-parries on hit, and applies `whiffCooldown` on miss
 *    without replaying `parryWhiff`; hold RMB (`>= GUARD_HOLD_THRESHOLD`) cancels cleanly into Guard + Instinct
 *    (`guarding === true`, `parrying === false`, zero whiff cooldown).
 *  - Grounded Kicks (F): standing grounded F fires instant heavy `kick` (neutral/W), `roundhouseL` (A), or
 *    `roundhouseR` (D) immediately on press.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { KickMove, SwordLoad, WeaponId } from '../../core/gameplay';
import { WEAPONS } from '../data';
import { makeRange, type Dummy, type Range } from '../testkit';
import {
  ENERGY,
  GUARD_HOLD_THRESHOLD,
  HEAVY_CHARGE_SECONDS,
  HOLD_THRESHOLD,
  KATANA,
  KATANA_CHAIN_CANCEL,
  KATANA_HEAVY_CANCEL,
  KATANA_PARRY,
  KATANA_PARRY_CANCEL,
  KATANA_SPECIAL_CANCEL,
  KATANA_STAB_HEADSHOT_MULT,
  MELEE,
  PARRY_WHIFF_SECONDS,
} from './data';
import { STAB_SINK } from './stabSink';
import {
  GROUND_SIDE_KICK,
  KICK,
  ROUNDHOUSE,
} from './Kick';

let r: Range;
const FPS = 60;
let raycastRegion: 'chest' | 'head' = 'chest';
let raycastBone = 0;
let carryHook: ((target: unknown, pull: (p: THREE.Vector3, v: THREE.Vector3) => void, share?: number, float?: number) => THREE.Vector3 | null) | null = null;

interface Recorded {
  swings: { move: string; seconds: number; impact: number }[];
  swingCharges: number[];
  deflects: { x: number; y: number; z: number; parry: boolean }[];
  loads: (SwordLoad | null)[];
  charges: number[];
  sinks: number[];
  kicks: { move: KickMove; seconds: number }[];
}

const rec: Recorded = { swings: [], swingCharges: [], deflects: [], loads: [], charges: [], sinks: [], kicks: [] };

beforeAll(async () => {
  r = await makeRange();
  const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
  vm.swing = (move: string, seconds: number, impact = 0, charge = 0) => {
    rec.swings.push({ move, seconds, impact });
    rec.swingCharges.push(charge);
  };
  vm.deflect = (x: number, y: number, z: number, parry: boolean) => rec.deflects.push({ x, y, z, parry });
  vm.load = (dir: SwordLoad | null) => rec.loads.push(dir);
  vm.setCharge = (v: number) => rec.charges.push(v);
  vm.setSink = (m: number) => rec.sinks.push(m);
  vm.kick = (move: KickMove, seconds: number) => rec.kicks.push({ move, seconds });
  const gore = r.ctx.gore;
  r.ctx.gore = new Proxy(gore, {
    get: (t, k) => (k === 'raycastCharacter'
      ? (_c: unknown, eye: THREE.Vector3, dir: THREE.Vector3) => ({ point: eye.clone().addScaledVector(dir, 2), region: raycastRegion, bone: raycastBone })
      : k === 'carry' && carryHook ? carryHook : Reflect.get(t, k)),
  }) as Ctx['gore'];
});

function clearRec(): void {
  rec.swings.length = 0;
  rec.swingCharges.length = 0;
  rec.deflects.length = 0;
  rec.loads.length = 0;
  rec.charges.length = 0;
  rec.sinks.length = 0;
  rec.kicks.length = 0;
}

function setupWeapon(id: WeaponId = 'sword', energy = false): void {
  raycastRegion = 'chest';
  raycastBone = 0;
  carryHook = null;
  r.reset();
  r.player.alive = true;
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.yaw = 0;
  r.player.velocity.set(0, 0, 0);
  r.player.grounded = true;
  r.player.sliding = false;
  r.player.wallRunning = false;
  r.player.wallSide = 0;
  const loose = r.player as unknown as {
    crouched?: boolean;
    dashing?: boolean;
    vaulting?: boolean;
    mantling?: boolean;
    state?: string;
    parked?: boolean;
  };
  loose.crouched = false;
  loose.dashing = false;
  loose.vaulting = false;
  loose.mantling = false;
  loose.state = 'ground';
  loose.parked = false;
  r.weapons.meleeHold = null;
  r.weapons.give(id);
  if (id === 'sword') {
    r.weapons.grantMod('swordEnergy');
    r.weapons.fitMod('swordEnergy', energy);
  }
  r.weapons.switchTo(id);
  if (id === 'sword') r.weapons.katanaSheath.state = 'drawn';
  r.run(0.5);
  clearRec();
}

const ahead = (surface: number, x = 0, hp = 1000): Dummy => r.enemies.add(x, -(surface + 0.35), hp);

function tapLmb(withBack = false): void {
  if (withBack) r.input.simulate('back', true);
  r.input.simulate('fire', true);
  r.run(1 / FPS, FPS);
  r.input.simulate('fire', false);
  r.run(1 / FPS, FPS);
  if (withBack) r.input.simulate('back', false);
}

function holdAndReleaseHeavy(
  dirKey: 'forward' | 'back' | 'left' | 'right' | null,
  extraChargeSeconds: number,
): void {
  if (dirKey) r.input.simulate(dirKey, true);
  r.input.simulate('fire', true);
  const thresholdFrames = Math.ceil(HOLD_THRESHOLD * FPS) + 1;
  for (let i = 0; i < thresholdFrames; i++) r.run(1 / FPS, FPS);
  const chargeFrames = Math.round(extraChargeSeconds * FPS);
  for (let i = 0; i < chargeFrames; i++) r.run(1 / FPS, FPS);
  r.input.simulate('fire', false);
  r.run(1 / FPS, FPS);
  if (dirKey) r.input.simulate(dirKey, false);
}

// =================================================================================================
// A. Katana Offense: Explicit Taps, Light Stabs, Combos, Rebalanced Damage & Non-Katana Safety
// =================================================================================================

describe('Katana Offense: explicit taps, no auto-slash on hold, and rebalanced light damage', () => {
  it('holding LMB on the katana NEVER auto-chains light slashes; it enters Heavy Load Stance instead', () => {
    setupWeapon('sword');
    const d = ahead(1.5);
    r.input.simulate('fire', true);
    r.run(0.5);
    expect(rec.swings).toEqual([]);
    expect(d.hits).toHaveLength(0);
    expect(rec.loads).toEqual(['up']);
    expect(rec.charges.at(-1)!).toBeGreaterThan(0.5);
    // Cancel cleanly so no swing fires on release.
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    r.input.simulate('fire', false);
    r.run(0.3);
    expect(rec.swings.filter(s => s.move.startsWith('light'))).toHaveLength(0);
  });

  it('explicit LMB taps cycle light1 -> light2 -> light3 -> light1 with fast timings and lowered light damage (27 / 30 / 36 = 93 total)', () => {
    setupWeapon('sword');
    const d = ahead(1.5, 0, 500);
    const expectedDmg = MELEE.sword.chain.map(s => WEAPONS.sword.damage * s.mult);
    expect(expectedDmg).toEqual([expect.closeTo(27, 5), expect.closeTo(30, 5), expect.closeTo(36, 5)]);
    expect(expectedDmg.reduce((a, b) => a + b, 0)).toBeCloseTo(93, 5);
    expect(MELEE.sword.chain.map(s => s.seconds)).toEqual([0.19, 0.22, 0.26]);
    expect(MELEE.sword.chain.map(s => s.impact)).toEqual([0.14, 0.14, 0.18]);

    for (let i = 0; i < 4; i++) {
      tapLmb(false);
      r.run(0.32);
    }
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'light2', 'light3', 'light1']);
    expect(d.hits).toHaveLength(4);
    expect(d.hits[0]!.amount).toBeCloseTo(27, 5);
    expect(d.hits[1]!.amount).toBeCloseTo(30, 5);
    expect(d.hits[2]!.amount).toBeCloseTo(36, 5);
    expect(d.hits[3]!.amount).toBeCloseTo(27, 5);

    // A 100-HP trooper survives 3 quick light taps (93 dmg) and dies on the 4th (120 dmg).
    setupWeapon('sword');
    const trooper = ahead(1.5, 0, 100);
    tapLmb(false);
    r.run(0.28);
    tapLmb(false);
    r.run(0.28);
    tapLmb(false);
    r.run(0.28);
    expect(trooper.alive).toBe(true);
    tapLmb(false);
    r.run(0.28);
    expect(trooper.alive).toBe(false);
  });

  it('rapid explicit tapping during an active light swing buffers the next light attack (slash or S+tap stab)', () => {
    setupWeapon('sword');
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    // Mid-swing (~60 ms in), tap LMB again to buffer light2.
    r.run(0.06);
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    // Finish light1 -> buffered light2 starts immediately without dropping the tap.
    r.run(0.25);
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'light2']);

    // Mid-light2, buffer S+tap LMB -> triggers SST combo (cleave) once light2 finishes!
    r.run(0.06);
    tapLmb(true);
    r.run(0.35);
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'light2', 'cleave']);
  });

  it('non-katana melee weapons (knife, crowbar, shovel, baton) keep hold-to-auto-chain and RMB heavy untouched', () => {
    // Baton still auto-chains all 3 swings while holding LMB.
    setupWeapon('baton');
    const d = ahead(1.3);
    r.input.simulate('fire', true);
    r.run(0.95);
    r.input.simulate('fire', false);
    expect(d.hits.length).toBeGreaterThanOrEqual(3);
    expect(rec.loads).toEqual([]);

    // Knife still performs heavy thrust on RMB.
    setupWeapon('knife');
    const k = ahead(1.3);
    r.input.simulate('aim', true);
    r.run(0.05);
    r.input.simulate('aim', false);
    r.run(0.3);
    expect(k.hits).toHaveLength(1);
    expect(k.hits[0]!.amount).toBeCloseTo(WEAPONS.knife.damage * MELEE.knife.heavy!.mult, 5);
  });
});

describe('Katana Light Stab Chain (S + tap LMB) and Combos', () => {
  it('S + tap LMB cycles stab1 -> stab2 -> stab3 -> stab1 with exact timings, piercing impale damage, and stabSink burial', () => {
    setupWeapon('sword');
    const d = ahead(2.0, 0, 500);
    for (let i = 0; i < 4; i++) {
      tapLmb(true);
      r.run(0.38);
    }
    expect(rec.swings.map(s => s.move)).toEqual(['stab1', 'stab2', 'stab3', 'stab1']);
    expect(rec.swings[0]!.seconds).toBeCloseTo(KATANA.stabs[0]!.seconds, 5);
    expect(rec.swings[1]!.seconds).toBeCloseTo(KATANA.stabs[1]!.seconds, 5);
    expect(rec.swings[2]!.seconds).toBeCloseTo(KATANA.stabs[2]!.seconds, 5);
    expect(d.hits).toHaveLength(4);
    expect(d.hits.every(h => h.source === 'sword_stab' && h.slicePlaneNormal === undefined)).toBe(true);
    expect(d.hits[0]!.amount).toBeCloseTo(51, 5);
    expect(d.hits[1]!.amount).toBeCloseTo(57, 5);
    expect(d.hits[2]!.amount).toBeCloseTo(72, 5);
    // Blade burial triggered during light stabs and pulled cleanly back to 0.
    expect(Math.max(...rec.sinks)).toBeGreaterThanOrEqual(0.38 - 1e-3);
    expect(rec.sinks.at(-1)).toBe(0);
  });

  it('mixing light slashes and S + tap light stabs completes all 4 katana combos (sst, ssst, tts, stt)', () => {
    const cases: [string, string, string][] = [
      ['sst', 'CLEAVE', 'cleave'],
      ['ssst', 'TORNADO', 'spin'],
      ['tts', 'FLYING SLASH', 'wave'],
      ['stt', 'FLURRY', 'flurry'],
    ];
    for (const [seq, calloutName, move] of cases) {
      setupWeapon('sword');
      ahead(1.5);
      const called: string[] = [];
      r.ctx.hud.callout = name => called.push(name);
      try {
        for (const ch of seq) {
          tapLmb(ch === 't');
          r.run(0.3);
        }
        r.run(0.6);
      } finally {
        r.ctx.hud.callout = undefined;
      }
      expect(called, seq).toEqual([calloutName]);
      expect(rec.swings.at(-1)!.move, seq).toBe(move);
    }
  });
});

// =================================================================================================
// A2. Katana Directional Heavy Loads (hold LMB >= HOLD_THRESHOLD)
// =================================================================================================

describe('Katana Directional Heavy Loads (hold LMB >= HOLD_THRESHOLD)', () => {
  const directions: {
    label: string;
    key: 'forward' | 'back' | 'left' | 'right' | null;
    loadDir: SwordLoad;
    move: string;
    seconds: number;
    impact: number;
    unchargedDmg: number;
    fullChargeDmg: number;
    source: string;
  }[] = [
    { label: 'Neutral -> heavyUp', key: null, loadDir: 'up', move: 'heavyUp', seconds: 0.52, impact: 135 / 520, unchargedDmg: 117, fullChargeDmg: 168, source: 'sword_heavy' },
    { label: 'W -> heavyOverhead', key: 'forward', loadDir: 'overhead', move: 'heavyOverhead', seconds: 0.60, impact: 160 / 600, unchargedDmg: 129, fullChargeDmg: 198, source: 'sword_heavy' },
    { label: 'A -> heavyLeft', key: 'left', loadDir: 'left', move: 'heavyLeft', seconds: 0.56, impact: 150 / 560, unchargedDmg: 120, fullChargeDmg: 177, source: 'sword_heavy' },
    { label: 'D -> heavyRight', key: 'right', loadDir: 'right', move: 'heavyRight', seconds: 0.56, impact: 150 / 560, unchargedDmg: 120, fullChargeDmg: 177, source: 'sword_heavy' },
    { label: 'S -> heavyThrust', key: 'back', loadDir: 'thrust', move: 'heavyThrust', seconds: 0.66, impact: 145 / 660, unchargedDmg: 138.75, fullChargeDmg: 210, source: 'sword_stab' },
  ];

  for (const c of directions) {
    it(`${c.label}: loads dir, matches authored timing, and scales damage linearly from uncharged (${c.unchargedDmg}) to full charge (${c.fullChargeDmg})`, () => {
      // Uncharged heavy (released immediately upon entering load stance).
      setupWeapon('sword');
      const dLow = ahead(1.6);
      holdAndReleaseHeavy(c.key, 0);
      r.run(0.75);
      expect(rec.loads[0]).toBe(c.loadDir);
      expect(rec.loads.at(-1)).toBeNull();
      expect(rec.swings).toHaveLength(1);
      expect(rec.swings[0]!.move).toBe(c.move);
      expect(rec.swings[0]!.seconds).toBeCloseTo(c.seconds, 5);
      expect(rec.swings[0]!.impact).toBeCloseTo(c.impact, 5);
      expect(dLow.hits).toHaveLength(1);
      expect(dLow.hits[0]!.source).toBe(c.source);
      expect(dLow.hits[0]!.amount).toBeGreaterThanOrEqual(c.unchargedDmg - 1e-3);
      expect(dLow.hits[0]!.amount).toBeLessThan(c.unchargedDmg + 12);

      // Full-charge heavy (held >= HEAVY_CHARGE_SECONDS after entering load stance).
      setupWeapon('sword');
      const dFull = ahead(1.6);
      holdAndReleaseHeavy(c.key, HEAVY_CHARGE_SECONDS + 0.05);
      r.run(0.75);
      expect(Math.max(...rec.charges)).toBeCloseTo(1, 5);
      expect(dFull.hits).toHaveLength(1);
      expect(dFull.hits[0]!.amount).toBeCloseTo(c.fullChargeDmg, 4);
      if (c.loadDir === 'thrust') {
        expect(dFull.hits[0]!.slicePlaneNormal).toBeUndefined();
        expect(Math.max(...rec.sinks)).toBeCloseTo(KATANA.heavies.thrust.sinkHit!, 5);
      } else {
        expect(dFull.hits[0]!.slicePlaneNormal).toBeDefined();
      }
    });
  }

  it('locks Heavy Load Stance direction once entered so moving freely (W/D/S/neutral) while holding LMB does not change loadDir or re-call viewmodel.load', () => {
    setupWeapon('sword');
    const d = ahead(1.8);
    r.input.simulate('left', true);
    r.input.simulate('fire', true);
    r.run(HOLD_THRESHOLD + 0.05);
    expect(rec.loads).toEqual(['left']);

    // Release A, then move forward (W), right (D), back (S), and neutral while still holding LMB.
    r.input.simulate('left', false);
    r.input.simulate('forward', true);
    r.run(0.08);
    r.input.simulate('forward', false);
    r.input.simulate('right', true);
    r.run(0.08);
    r.input.simulate('right', false);
    r.input.simulate('back', true);
    r.run(0.08);
    r.input.simulate('back', false);
    r.run(0.08);

    // Direction stayed locked to 'left' with zero extra viewmodel.load() calls.
    expect(rec.loads).toEqual(['left']);

    r.input.simulate('fire', false);
    r.run(0.65);

    expect(rec.loads).toEqual(['left', null]);
    expect(rec.swings).toHaveLength(1);
    expect(rec.swings[0]!.move).toBe('heavyLeft');
    expect(d.hits).toHaveLength(1);
  });

  it('commits Heavy Load Stance direction at LMB press even if movement keys switch during the pre-threshold hold window', () => {
    setupWeapon('sword');
    const d = ahead(1.8);
    // Press A + LMB, then switch from A to W before HOLD_THRESHOLD elapses.
    r.input.simulate('left', true);
    r.input.simulate('fire', true);
    r.run(HOLD_THRESHOLD * 0.4);
    // Frame-0 anticipation previews 'left' immediately, while Heavy Load & charge have not committed yet.
    expect(rec.loads).toEqual(['left']);
    expect(r.weapons.loading).toBe(false);
    expect(rec.charges).toEqual([]);

    r.input.simulate('left', false);
    r.input.simulate('forward', true);
    r.run(HOLD_THRESHOLD + 0.05);
    expect(r.weapons.loading).toBe(true);
    expect(rec.loads).toEqual(['left']);

    r.input.simulate('fire', false);
    r.run(0.65);
    r.input.simulate('forward', false);

    expect(rec.loads).toEqual(['left', null]);
    expect(rec.swings).toHaveLength(1);
    expect(rec.swings[0]!.move).toBe('heavyLeft');
    expect(d.hits).toHaveLength(1);
  });

  it('swordEnergy accelerates heavy charge, speeds up heavy swings by ENERGY.speed, and extends heavyThrust reach by ENERGY.thrust', () => {
    // Plain vs energy charge speed after 0.30 s in load stance.
    setupWeapon('sword', false);
    r.input.simulate('fire', true);
    r.run(HOLD_THRESHOLD + 0.30);
    const plainCharge = rec.charges.at(-1)!;
    r.input.simulate('fire', false);

    setupWeapon('sword', true);
    r.input.simulate('fire', true);
    r.run(HOLD_THRESHOLD + 0.30);
    const energyCharge = rec.charges.at(-1)!;
    r.input.simulate('fire', false);
    expect(energyCharge).toBeGreaterThan(plainCharge * 1.25);

    // Energy heavyThrust reaches beyond steel heavyThrust reach.
    const farDist = KATANA.heavies.thrust.reach + ENERGY.thrust * 0.5;
    setupWeapon('sword', false);
    const plainTarget = ahead(farDist);
    holdAndReleaseHeavy('back', 0.1);
    r.run(0.7);
    expect(plainTarget.hits).toHaveLength(0);

    setupWeapon('sword', true);
    const energyTarget = ahead(farDist);
    holdAndReleaseHeavy('back', 0.1);
    r.run(0.7);
    expect(rec.swings[0]!.seconds).toBeCloseTo(KATANA.heavies.thrust.seconds / ENERGY.speed, 5);
    expect(energyTarget.hits).toHaveLength(1);
    expect(energyTarget.hits[0]!.source).toBe('sword_stab');
  });

  it('cancels Heavy Load cleanly (rig.load(null), rig.setCharge(0), no swing) on RMB, kick, holster, weapon switch, execution, and death', () => {
    const enterLoad = (): void => {
      setupWeapon('sword');
      r.weapons.give('smg');
      r.input.simulate('fire', true);
      r.run(HOLD_THRESHOLD + 0.12);
      expect(rec.loads.at(-1)).toBe('up');
      expect(rec.charges.at(-1)!).toBeGreaterThan(0);
    };

    const verifyCanceled = (): void => {
      expect(rec.loads.at(-1)).toBeNull();
      expect(rec.charges.at(-1)).toBe(0);
      r.input.simulate('fire', false);
      r.run(0.2);
      expect(rec.swings.filter(s => s.move.startsWith('heavy'))).toHaveLength(0);
    };

    // 1. RMB press
    enterLoad();
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    verifyCanceled();

    // 2. Kick (F)
    enterLoad();
    r.input.simulate('melee', true);
    r.run(1 / FPS);
    r.input.simulate('melee', false);
    verifyCanceled();

    // 3. Holster
    enterLoad();
    r.weapons.setHolstered(true);
    verifyCanceled();

    // 4. Weapon switch
    enterLoad();
    r.weapons.switchTo('smg');
    verifyCanceled();

    // 5. Execution lock
    enterLoad();
    r.weapons.meleeHold = { offer: () => false, begin: vi.fn(), locked: () => true };
    r.run(1 / FPS);
    r.weapons.meleeHold = null;
    verifyCanceled();

    // 6. Player death
    enterLoad();
    r.player.alive = false;
    r.run(1 / FPS);
    r.player.alive = true;
    verifyCanceled();
  });

  it('does NOT allow a dash to cancel Heavy Load or pre-threshold hold anticipation; charge advances and releases cleanly', () => {
    // 1. Dashing while already in Heavy Load keeps loading=true, continues charging, and fires heavy on release.
    setupWeapon('sword');
    r.input.simulate('forward', true);
    r.input.simulate('fire', true);
    r.run(HOLD_THRESHOLD + 0.10, FPS);
    expect(r.weapons.loading).toBe(true);
    const chargeBeforeDash = rec.charges.at(-1)!;
    expect(chargeBeforeDash).toBeGreaterThan(0);

    (r.player as unknown as { dashing: boolean }).dashing = true;
    r.run(0.14, FPS);
    expect(r.weapons.loading).toBe(true);
    const chargeDuringDash = rec.charges.at(-1)!;
    expect(chargeDuringDash).toBeGreaterThan(chargeBeforeDash);
    expect(rec.loads.at(-1)).toBe('overhead');

    // Release mid-dash still fires the charged heavyOverhead cleanly.
    r.input.simulate('fire', false);
    r.input.simulate('forward', false);
    r.run(1 / FPS, FPS);
    (r.player as unknown as { dashing: boolean }).dashing = false;
    expect(r.weapons.loading).toBe(false);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);
    expect(rec.swingCharges[0]!).toBeGreaterThan(chargeBeforeDash);

    // 2. Dashing during pre-threshold LMB hold preview transitions seamlessly into Heavy Load without canceling.
    setupWeapon('sword');
    r.input.simulate('left', true);
    r.input.simulate('fire', true);
    r.run(2 / FPS, FPS);
    expect(r.weapons.loading).toBe(false);
    expect(rec.loads).toEqual(['left']);

    (r.player as unknown as { dashing: boolean }).dashing = true;
    r.run(HOLD_THRESHOLD + 0.08, FPS);
    (r.player as unknown as { dashing: boolean }).dashing = false;
    expect(r.weapons.loading).toBe(true);
    expect(rec.charges.at(-1)!).toBeGreaterThan(0);

    r.input.simulate('fire', false);
    r.input.simulate('left', false);
    r.run(1 / FPS, FPS);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyLeft']);
  });
});

// =================================================================================================
// B. Katana Defense & Instinct (RMB — Pure Defense & Instinct, NO Stabs)
// =================================================================================================

describe('Katana Defense & Instinct (RMB): instant quick-parry check vs hold guard + Instinct, zero stabs', () => {
  const incoming = new THREE.Vector3(0, 0, 1); // bullet travelling +Z into player facing -Z

  it('on frame 0 of RMB press with no lookahead hit: plays parryWhiff immediately, never stabs, keeps guarding=false, and opens parry window', () => {
    setupWeapon('sword');
    const d = ahead(2.0);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    // Frame 0: blade snaps immediately into CHECK (`parryWhiff`), reactive parry is open, guarding/Instinct is false.
    expect(rec.swings).toEqual([{ move: 'parryWhiff', seconds: PARRY_WHIFF_SECONDS, impact: 0 }]);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);
    r.run(0.04);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    // Never stabs or damages enemies, and never replays a second parryWhiff after window expiry.
    r.run(0.4);
    expect(d.hits).toHaveLength(0);
    expect(rec.swings.some(s => s.move.startsWith('stab'))).toBe(false);
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
  });

  it('on frame 0 of RMB press with an enemy shot in lookahead: golden parry returns the shot and parryWhiff is NOT played', () => {
    setupWeapon('sword');
    const shooter = r.enemies.add(0, -14, 10000);
    const from = shooter.center.clone();
    const dir = r.player.eye.clone().sub(from).normalize();
    // Spawn an enemy projectile ~0.10 s from reaching the player (well inside KATANA_PARRY.parryLookahead = 0.25 s).
    r.combat.spawnProjectile({
      origin: r.player.eye.clone().addScaledVector(dir, -6),
      velocity: dir.clone().multiplyScalar(60),
      kind: 'bullet',
      team: 'enemy',
      damage: 20,
      source: 'enemy_rifle',
      shooter,
    });

    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);

    // Golden parry returned the shot on frame 0 and skipped parryWhiff completely.
    expect(shooter.hits.some(h => h.source === 'sword_parry')).toBe(true);
    expect(rec.deflects.some(df => df.parry)).toBe(true);
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(0);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');

    // No delayed parryWhiff after window expiry, and zero whiffCooldown (immediately chainable).
    r.run(KATANA_PARRY.parryWindow + 0.03);
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(0);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);
  });

  it('quick-tap RMB whiff plays parryWhiff ONCE (on press, not on expiry) and applies whiffCooldown, while a mid-window parry returns sword_parry with zero cooldown and no second parryWhiff', () => {
    // 1. Whiff: release < GUARD_HOLD_THRESHOLD with 0 parries -> parryWhiff played once on press, whiffCooldown on expiry.
    setupWeapon('sword');
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
    r.input.simulate('aim', false);
    r.run(KATANA_PARRY.parryWindow + 0.03);
    // Still only the single press-frame parryWhiff — never replayed 200 ms later on expiry.
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
    expect(r.weapons.guard(incoming)).toBe('none');
    // During whiffCooldown, another RMB tap cannot open parry or play parryWhiff.
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    expect(r.weapons.guard(incoming)).toBe('none');
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
    // After whiffCooldown expires, quick-tap parry works again and plays parryWhiff immediately on press.
    r.run(KATANA_PARRY.whiffCooldown + 0.05);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    expect(r.weapons.guard(incoming)).toBe('parry');
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(2);
    r.input.simulate('aim', false);

    // 2. Shot arriving mid-window during parryWhiff: returns aimed sword_parry shot, zero whiffCooldown, immediately chainable, NO delayed second parryWhiff.
    setupWeapon('sword');
    const shooter = r.enemies.add(0, -14, 10000);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    const from = shooter.center.clone();
    const dir = r.player.eye.clone().sub(from).normalize();
    r.combat.fireRay(from, dir, {
      damage: 20, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
    });
    expect(shooter.hits.some(h => h.source === 'sword_parry')).toBe(true);
    expect(rec.deflects.some(df => df.parry)).toBe(true);
    r.run(KATANA_PARRY.parryWindow + 0.03);
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
    // Immediately chain another quick-tap parry with zero cooldown!
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);
  });

  it('holding RMB >= GUARD_HOLD_THRESHOLD cancels cleanly out of initial parryWhiff into Guard + Instinct (windup, guarding=true, parrying=false, zero whiffCooldown)', () => {
    setupWeapon('sword');
    const d = ahead(1.6);
    r.input.simulate('aim', true);
    // Frame 0 starts parryWhiff immediately while guard/Instinct is not active yet.
    r.run(1 / FPS);
    expect(rec.swings).toEqual([{ move: 'parryWhiff', seconds: PARRY_WHIFF_SECONDS, impact: 0 }]);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.parrying).toBe(true);
    // Still below threshold: guarding stays false.
    r.run(GUARD_HOLD_THRESHOLD * 0.5);
    expect(r.weapons.guarding).toBe(false);
    // Cross GUARD_HOLD_THRESHOLD: cancels parryWhiff cleanly into windup (Guard + Instinct), zero whiffCooldown!
    r.run(GUARD_HOLD_THRESHOLD);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.parrying).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('block');
    expect(rec.swings.map(s => s.move)).toEqual(['parryWhiff', 'windup']);

    // Tapping LMB inside Guard opens the parry window immediately (zero whiffCooldown) without slashing enemies.
    r.input.simulate('fire', true);
    r.run(1 / FPS);
    r.input.simulate('fire', false);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.run(0.3);
    expect(d.hits).toHaveLength(0);
    expect(r.weapons.guard(incoming)).toBe('block');

    // Release RMB drops Guard cleanly without triggering any extra parryWhiff.
    r.input.simulate('aim', false);
    r.run(2 / FPS);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('none');
    expect(rec.swings.filter(s => s.move === 'parryWhiff')).toHaveLength(1);
  });

  it('pressing RMB near the end of a swing enters quick-parry immediately on recovery instead of dropping the press', () => {
    setupWeapon('sword');
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    // Advance near the end of light1, then press RMB (< GUARD_HOLD_THRESHOLD before swing ends).
    r.run(MELEE.sword.chain[0]!.seconds - 0.06);
    r.input.simulate('aim', true);
    r.run(0.08);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'parryWhiff']);
    r.input.simulate('aim', false);
  });
});

// =================================================================================================
// C. Standing Grounded Kicks (F) — Instant Heavy Regression
// =================================================================================================

describe('Standing Grounded Kicks (F): instant Sparta kick, grounded side kick, and roundhouses on press', () => {
  it('standing grounded F fires instant kick (Neutral), groundSideKick (W), roundhouseL (A), and roundhouseR (D) immediately on press', () => {
    const cases: [undefined | 'forward' | 'left' | 'right', KickMove, number][] = [
      [undefined, 'kick', KICK.duration],
      ['forward', 'groundSideKick', GROUND_SIDE_KICK.duration],
      ['left', 'roundhouseL', ROUNDHOUSE.duration],
      ['right', 'roundhouseR', ROUNDHOUSE.duration],
    ];
    for (const [key, expectedMove, expectedDuration] of cases) {
      setupWeapon('smg');
      if (key) r.input.simulate(key, true);
      r.input.simulate('melee', true);
      // Fires immediately on the very first press frame (no hold delay, no tap/hold split).
      r.run(1 / FPS);
      expect(rec.kicks, String(key)).toEqual([{ move: expectedMove, seconds: expectedDuration }]);
      r.input.simulate('melee', false);
      if (key) r.input.simulate(key, false);
    }
  });
});

// =================================================================================================
// D. Katana Smoothness Upgrades: Frame-0 Anticipation, Early Recovery Chaining & Post-Hit RMB Cancel
// =================================================================================================

describe('Katana Smoothness: frame-0 anticipation, early recovery chaining, and post-hit RMB parry/guard cancel', () => {
  const incoming = new THREE.Vector3(0, 0, 1);

  it('frame-0 LMB press previews viewmodel.load(dir) while loading=false; tap fires light cleanly, hold commits loading without re-calling load, and RMB cancel clears load(null)', () => {
    // 1. Tap < HOLD_THRESHOLD: frame-0 calls load(dir) with loading=false, release fires light slash directly.
    setupWeapon('sword');
    r.input.simulate('right', true);
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    expect(rec.loads).toEqual(['right']);
    expect(r.weapons.loading).toBe(false);
    expect(rec.charges).toEqual([]);
    r.input.simulate('fire', false);
    r.run(1 / FPS, FPS);
    r.input.simulate('right', false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    expect(rec.loads).toEqual(['right']); // swing clears load on the rig; no extra load(null) hitch
    expect(r.weapons.loading).toBe(false);

    // 2. S + tap < HOLD_THRESHOLD: frame-0 previews 'thrust', release fires stab1 cleanly.
    setupWeapon('sword');
    r.input.simulate('back', true);
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    expect(rec.loads).toEqual(['thrust']);
    expect(r.weapons.loading).toBe(false);
    r.input.simulate('fire', false);
    r.run(1 / FPS, FPS);
    r.input.simulate('back', false);
    expect(rec.swings.map(s => s.move)).toEqual(['stab1']);
    expect(r.weapons.loading).toBe(false);

    // 3. Hold >= HOLD_THRESHOLD: seamlessly commits loading=true without re-calling viewmodel.load with a different dir.
    setupWeapon('sword');
    r.input.simulate('forward', true);
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    expect(rec.loads).toEqual(['overhead']);
    expect(r.weapons.loading).toBe(false);
    r.input.simulate('forward', false);
    r.input.simulate('left', true);
    r.run(HOLD_THRESHOLD + 0.04, FPS);
    expect(r.weapons.loading).toBe(true);
    expect(rec.loads).toEqual(['overhead']);
    expect(rec.charges.length).toBeGreaterThan(0);
    r.input.simulate('left', false);
    r.input.simulate('fire', false);
    r.run(1 / FPS, FPS);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);

    // 4. RMB cancel before HOLD_THRESHOLD clears load(null) so blade never sticks in load.
    setupWeapon('sword');
    r.input.simulate('fire', true);
    r.run(2 / FPS, FPS);
    expect(rec.loads).toEqual(['up']);
    expect(r.weapons.loading).toBe(false);
    r.input.simulate('aim', true);
    r.run(1 / FPS, FPS);
    expect(rec.loads).toEqual(['up', null]);
    expect(r.weapons.loading).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);
    r.input.simulate('fire', false);
    r.run(0.25, FPS);
    expect(rec.swings.filter(s => s.move.startsWith('light') || s.move.startsWith('heavy'))).toHaveLength(0);
  });

  it('early recovery chaining fires buffered light taps at ~KATANA_CHAIN_CANCEL / KATANA_HEAVY_CANCEL and transitions held LMB into load strictly before 100% swing length', () => {
    // 1. Light1 -> buffered Light2 chains right at KATANA_CHAIN_CANCEL (strictly before 100% of light1.seconds).
    setupWeapon('sword');
    const light1Len = MELEE.sword.chain[0]!.seconds;
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    // Buffer a second light tap early in light1.
    r.run(0.05, FPS);
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    // Advance frame-by-frame until light2 fires and measure elapsed time since light1 started.
    let elapsedLight = 0.05 + 2 / FPS;
    while (rec.swings.length < 2 && elapsedLight < light1Len + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedLight += 1 / FPS;
    }
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'light2']);
    expect(elapsedLight).toBeGreaterThanOrEqual(light1Len * KATANA_CHAIN_CANCEL - 1 / FPS);
    expect(elapsedLight).toBeLessThan(light1Len * 0.85);

    // 2. HeavyOverhead -> buffered light1 chains right at KATANA_HEAVY_CANCEL (strictly before 100% of heavyOverhead.seconds).
    setupWeapon('sword');
    const heavyLen = KATANA.heavies.overhead.seconds;
    holdAndReleaseHeavy('forward', 0);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);
    // Wait past impact, then buffer a light tap well before KATANA_HEAVY_CANCEL.
    r.run(0.20, FPS);
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);
    let elapsedHeavy = 0.20 + 2 / FPS;
    while (rec.swings.length < 2 && elapsedHeavy < heavyLen + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedHeavy += 1 / FPS;
    }
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead', 'light1']);
    expect(elapsedHeavy).toBeGreaterThanOrEqual(heavyLen * KATANA_HEAVY_CANCEL - 1 / FPS);
    expect(elapsedHeavy).toBeLessThan(heavyLen * 0.80);

    // 3. Holding LMB during a heavy swing transitions directly into Heavy Load at KATANA_HEAVY_CANCEL (before 100%).
    setupWeapon('sword');
    holdAndReleaseHeavy('forward', 0);
    clearRec();
    r.run(0.18, FPS);
    r.input.simulate('left', true);
    r.input.simulate('fire', true);
    let elapsedToLoad = 0.18;
    while (!r.weapons.loading && elapsedToLoad < heavyLen + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedToLoad += 1 / FPS;
    }
    expect(r.weapons.loading).toBe(true);
    expect(rec.loads).toEqual(['left']);
    expect(elapsedToLoad).toBeGreaterThanOrEqual(heavyLen * KATANA_HEAVY_CANCEL - 1 / FPS);
    expect(elapsedToLoad).toBeLessThan(heavyLen * 0.80);
    r.input.simulate('fire', false);
    r.input.simulate('left', false);

    // 4. Combo special (cleave) early-chains at ~KATANA_SPECIAL_CANCEL (before 100%).
    setupWeapon('sword');
    tapLmb(false);
    r.run(0.28, FPS);
    tapLmb(false);
    r.run(0.30, FPS);
    tapLmb(true);
    expect(rec.swings.at(-1)!.move).toBe('cleave');
    const cleaveLen = KATANA.moves.cleave.swing.seconds;
    const countAtCleave = rec.swings.length;
    r.run(0.22, FPS);
    tapLmb(false);
    let elapsedCleave = 0.22 + 2 / FPS;
    while (rec.swings.length === countAtCleave && elapsedCleave < cleaveLen + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedCleave += 1 / FPS;
    }
    expect(rec.swings.at(-1)!.move).toBe('light1');
    expect(elapsedCleave).toBeGreaterThanOrEqual(cleaveLen * KATANA_SPECIAL_CANCEL - 1 / FPS);
    expect(elapsedCleave).toBeLessThan(cleaveLen * 0.90);

    // 5. Buried heavyThrust waits until blade pull-out (sinkHold = 455/660) before early-chaining so burial isn't skipped.
    setupWeapon('sword');
    ahead(1.8, 0, 1000);
    const thrustLen = KATANA.heavies.thrust.seconds;
    const thrustHold = KATANA.heavies.thrust.sinkHold!;
    holdAndReleaseHeavy('back', 0);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyThrust']);
    r.run(0.20, FPS);
    tapLmb(false);
    let elapsedThrust = 0.20 + 2 / FPS;
    while (rec.swings.length < 2 && elapsedThrust < thrustLen + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedThrust += 1 / FPS;
    }
    expect(rec.swings.map(s => s.move)).toEqual(['heavyThrust', 'light1']);
    expect(Math.max(...rec.sinks)).toBeCloseTo(KATANA.heavies.thrust.sinkHit!, 5);
    expect(elapsedThrust).toBeGreaterThanOrEqual(thrustLen * thrustHold - 1 / FPS);
    expect(elapsedThrust).toBeLessThan(thrustLen * 0.85);

    // 6. Flurry is never early-cancelled by buffered taps or RMB.
    setupWeapon('sword');
    tapLmb(false);
    r.run(0.28, FPS);
    tapLmb(true);
    r.run(0.28, FPS);
    tapLmb(true);
    expect(rec.swings.at(-1)!.move).toBe('flurry');
    const flurryLen = KATANA.moves.flurry.swing.seconds;
    const countAtFlurry = rec.swings.length;
    r.run(0.10, FPS);
    tapLmb(false);
    let elapsedFlurry = 0.10 + 2 / FPS;
    while (rec.swings.length === countAtFlurry && elapsedFlurry < flurryLen + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedFlurry += 1 / FPS;
    }
    expect(rec.swings.at(-1)!.move).toBe('light1');
    expect(elapsedFlurry).toBeGreaterThanOrEqual(flurryLen - 1 / FPS);
  });

  it('instant post-hit RMB parry/guard cancel interrupts light and heavy swing recovery strictly before swing length', () => {
    // 1. Light slash -> RMB press at KATANA_PARRY_CANCEL cancels recovery immediately into quick-parry.
    setupWeapon('sword');
    const light1Len = MELEE.sword.chain[0]!.seconds;
    tapLmb(false);
    expect(rec.swings.map(s => s.move)).toEqual(['light1']);
    const lightParryAt = light1Len * KATANA_PARRY_CANCEL;
    r.run(lightParryAt + 0.01, FPS);
    r.input.simulate('aim', true);
    r.run(1 / FPS, FPS);
    expect(lightParryAt + 0.01 + 1 / FPS).toBeLessThan(light1Len);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'parryWhiff']);
    r.input.simulate('aim', false);

    // 2. Heavy overhead -> RMB press after impact + 0.14 / KATANA_PARRY_CANCEL cancels recovery immediately into quick-parry.
    setupWeapon('sword');
    const heavyLen = KATANA.heavies.overhead.seconds;
    const heavyImpact = KATANA.heavies.overhead.impact ?? 0;
    const heavyParryAt = Math.max(heavyImpact + 0.14, KATANA_PARRY_CANCEL) * heavyLen;
    holdAndReleaseHeavy('forward', 0);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);
    r.run(heavyParryAt + 0.01, FPS);
    r.input.simulate('aim', true);
    r.run(1 / FPS, FPS);
    expect(heavyParryAt + 0.01 + 1 / FPS).toBeLessThan(heavyLen);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead', 'parryWhiff']);
    r.input.simulate('aim', false);

    // 3. Holding RMB during a heavy swing cancels straight into Guard + Instinct strictly before length.
    setupWeapon('sword');
    holdAndReleaseHeavy('forward', 0);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);
    // Start holding RMB during windup so aimHoldTime >= GUARD_HOLD_THRESHOLD by the time parryAt arrives.
    r.run(0.08, FPS);
    r.input.simulate('aim', true);
    let elapsedGuard = 0.08;
    while (!r.weapons.guarding && elapsedGuard < heavyLen + 0.05) {
      r.run(1 / FPS, FPS);
      elapsedGuard += 1 / FPS;
    }
    expect(r.weapons.guarding).toBe(true);
    expect(elapsedGuard).toBeGreaterThanOrEqual(heavyParryAt - 1 / FPS);
    expect(elapsedGuard).toBeLessThan(heavyLen * 0.75);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead', 'windup']);
    r.input.simulate('aim', false);
  });
});

// =================================================================================================
// D. Katana Feel v2: Armor-Piercing Impales, Carotid Vitals, Zero Knockback & StabHold Hang
// =================================================================================================

describe('Katana Feel v2: Armor-Piercing Impales, Carotid/Head Vitals, Zero Push & StabHold Hang', () => {
  it('stab1..stab3 and heavyThrust (uncharged & charged) pierce armor, preserve head/neck region with 2.4x mult, emit arterial bloodJet, and keep force = 1e-3 with no fling', () => {
    expect(KATANA_STAB_HEADSHOT_MULT).toBe(2.4);
    expect(KATANA.heavies.thrust.fling).toBeUndefined();
    for (const s of KATANA.stabs) expect(s.fling).toBeUndefined();

    // 1. Light stabs (stab1..stab3) into an armored enemy's neck/head preserve region='head', bone=4, pierces=true, headshotMult=2.4, force=1e-3.
    setupWeapon('sword');
    raycastRegion = 'head';
    raycastBone = 4;
    const jets: { intensity: number }[] = [];
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, {
      get: (t, k) => (k === 'bloodJet' ? (_at: THREE.Vector3, _dir: THREE.Vector3, intensity = 1) => jets.push({ intensity }) : Reflect.get(t, k)),
    });
    try {
      const armored = ahead(1.9, 0, 1000);
      armored.armor = 100;
      for (let i = 0; i < 3; i++) {
        tapLmb(true);
        r.run(0.38, FPS);
      }
      expect(rec.swings.map(s => s.move)).toEqual(['stab1', 'stab2', 'stab3']);
      expect(armored.hits).toHaveLength(3);
      for (let i = 0; i < 3; i++) {
        const h = armored.hits[i]!;
        expect(h.armorPiercing).toBe(true);
        expect(h.pierces).toBe(true);
        expect(h.region).toBe('head');
        expect(h.bone).toBe(4);
        expect(h.headshotMult).toBeCloseTo(KATANA_STAB_HEADSHOT_MULT, 5);
        expect(h.force).toBeCloseTo(1e-3, 6);
      }
      // Each neck/head stab emits an arterial blood jet (0.85 on non-kill) in addition to the pull-out jet.
      expect(jets.some(j => Math.abs(j.intensity - 0.85) < 1e-4)).toBe(true);

      // 2. Plain light slash still clamps 'head' -> 'chest' and does NOT set pierces on steel katana.
      setupWeapon('sword');
      raycastRegion = 'head';
      raycastBone = 4;
      const slashTarget = ahead(1.5, 0, 500);
      slashTarget.armor = 100;
      tapLmb(false);
      r.run(0.25, FPS);
      expect(slashTarget.hits).toHaveLength(1);
      expect(slashTarget.hits[0]!.region).toBe('chest');
      expect(slashTarget.hits[0]!.pierces).toBeFalsy();

      // 3. Charged heavyThrust preserves force = 1e-3 (never rounded to 0!), pierces armor, preserves region='head' + 2.4x mult, and emits 1.3 kill bloodJet.
      jets.length = 0;
      setupWeapon('sword');
      raycastRegion = 'head';
      raycastBone = 4;
      const heavyTarget = ahead(2.0, 0, 100);
      heavyTarget.armor = 100;
      holdAndReleaseHeavy('back', HEAVY_CHARGE_SECONDS + 0.05);
      r.run(0.75, FPS);
      expect(heavyTarget.hits).toHaveLength(1);
      const hh = heavyTarget.hits[0]!;
      expect(hh.armorPiercing).toBe(true);
      expect(hh.pierces).toBe(true);
      expect(hh.region).toBe('head');
      expect(hh.bone).toBe(4);
      expect(hh.headshotMult).toBeCloseTo(KATANA_STAB_HEADSHOT_MULT, 5);
      expect(hh.force).toBeCloseTo(1e-3, 6);
      expect(hh.amount).toBeCloseTo(210, 4);
      expect(jets.some(j => Math.abs(j.intensity - 1.3) < 1e-4)).toBe(true);
    } finally {
      r.ctx.fx = fx;
    }
  });

  it('heavyThrust and light stab kills engage StabHold to hang the ragdoll on the blade until pullOut() releases it', () => {
    const verifyHang = (kind: 'lightStab' | 'heavyThrust') => {
      setupWeapon('sword');
      const calls: { target: unknown; share: number; v: THREE.Vector3 }[] = [];
      const chest = new THREE.Vector3(0, 1.3, -2.2);
      carryHook = (target, pull, share = 0) => {
        const v = new THREE.Vector3();
        pull(chest, v);
        calls.push({ target, share, v: v.clone() });
        chest.addScaledVector(v, 1 / FPS);
        return chest;
      };
      const victim = ahead(1.9, 0, 20);
      if (kind === 'lightStab') {
        tapLmb(true);
        r.run(0.35, FPS);
      } else {
        holdAndReleaseHeavy('back', 0.2);
        r.run(0.75, FPS);
      }
      expect(victim.alive).toBe(false);
      expect(victim.hits).toHaveLength(1);
      expect(victim.hits[0]!.force).toBeCloseTo(1e-3, 6);
      // Multiple frames held on the blade before the single release throw (share === 1).
      expect(calls.length).toBeGreaterThan(5);
      expect(calls.every(c => c.target === victim.char)).toBe(true);
      const releases = calls.filter(c => c.share === 1);
      expect(releases).toHaveLength(1);
      expect(calls.at(-1)).toBe(releases[0]);
      // Pull-out pulls the corpse off toward the player (+z) and drops it down (-y).
      expect(releases[0]!.v.z).toBeGreaterThan(1);
      expect(releases[0]!.v.y).toBeLessThan(0);
    };

    verifyHang('lightStab');
    verifyHang('heavyThrust');
  });
});

// =================================================================================================
// E. Katana Polish v3: Directional Slash Indicator, Realistic World Slash FX & Blade Motion Charge
// =================================================================================================

describe('Katana Polish v3: Directional Slash Indicator, World Slash FX & Heavy Charge Propagation', () => {
  it('katanaSlashIndicator reports exact mode, angleDeg, and tier across all 5 heavy loads, full charge, lights, stabs, and inactive states', () => {
    setupWeapon('sword');
    // Idle katana -> inactive
    expect(r.weapons.katanaSlashIndicator?.active).toBe(false);

    // 1. All 5 heavy loads: left (0°), right (180°), overhead (90°), up (-90°), thrust ('thrust')
    const cases: {
      key: 'left' | 'right' | 'forward' | 'back' | null;
      mode: 'slash' | 'thrust';
      angleDeg: number;
    }[] = [
      { key: 'left', mode: 'slash', angleDeg: 0 },
      { key: 'right', mode: 'slash', angleDeg: 180 },
      { key: 'forward', mode: 'slash', angleDeg: 90 },
      { key: null, mode: 'slash', angleDeg: -90 },
      { key: 'back', mode: 'thrust', angleDeg: 0 },
    ];

    for (const c of cases) {
      setupWeapon('sword');
      if (c.key) r.input.simulate(c.key, true);
      r.input.simulate('fire', true);
      const thresholdFrames = Math.ceil(HOLD_THRESHOLD * FPS) + 1;
      for (let i = 0; i < thresholdFrames; i++) r.run(1 / FPS, FPS);

      // Early load -> tier === 'heavy'
      const early = r.weapons.katanaSlashIndicator;
      expect(early).not.toBeNull();
      expect(early!.active).toBe(true);
      expect(early!.mode).toBe(c.mode);
      expect(early!.tier).toBe('heavy');
      if (c.mode === 'slash') expect(early!.angleDeg).toBeCloseTo(c.angleDeg, 2);

      // Charge past 0.85 -> tier === 'charged'
      r.run(HEAVY_CHARGE_SECONDS, FPS);
      const full = r.weapons.katanaSlashIndicator;
      expect(full!.active).toBe(true);
      expect(full!.mode).toBe(c.mode);
      expect(full!.tier).toBe('charged');
      if (c.mode === 'slash') expect(full!.angleDeg).toBeCloseTo(c.angleDeg, 2);

      // Release -> stays active with same angle/mode & 'charged' tier during the swing
      r.input.simulate('fire', false);
      r.run(2 / FPS, FPS);
      if (c.key) r.input.simulate(c.key, false);
      const swinging = r.weapons.katanaSlashIndicator;
      expect(swinging!.active).toBe(true);
      expect(swinging!.mode).toBe(c.mode);
      expect(swinging!.tier).toBe('charged');
      if (c.mode === 'slash') expect(swinging!.angleDeg).toBeCloseTo(c.angleDeg, 2);

      // Settle back to idle -> inactive
      r.run(1.0, FPS);
      expect(r.weapons.katanaSlashIndicator?.active).toBe(false);
    }

    // 2. Light slashes (light1..light3) report mode='slash', tier='light', and exact sweep angles
    setupWeapon('sword');
    const expectedLightAngles = MELEE.sword.chain.map(l => {
      const [sx, sy] = l.sweep;
      return Math.atan2(sy === 0 ? 0 : -sy, sx) * (180 / Math.PI);
    });
    for (let i = 0; i < 3; i++) {
      tapLmb(false);
      const ind = r.weapons.katanaSlashIndicator;
      expect(ind!.active).toBe(true);
      expect(ind!.mode).toBe('slash');
      expect(ind!.tier).toBe('light');
      expect(ind!.angleDeg).toBeCloseTo(expectedLightAngles[i]!, 2);
      // Wait just long enough to chain the next light step
      r.run(0.22, FPS);
    }
    r.run(0.6, FPS);
    expect(r.weapons.katanaSlashIndicator?.active).toBe(false);

    // 3. Light stabs report mode='thrust', tier='light'
    setupWeapon('sword');
    tapLmb(true);
    const stabInd = r.weapons.katanaSlashIndicator;
    expect(stabInd!.active).toBe(true);
    expect(stabInd!.mode).toBe('thrust');
    expect(stabInd!.tier).toBe('light');
    r.run(0.5, FPS);

    // 4. Guarding & sheathed katana -> inactive; non-katana weapon -> null
    r.input.simulate('aim', true);
    r.run(GUARD_HOLD_THRESHOLD + 0.05, FPS);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.katanaSlashIndicator?.active).toBe(false);
    r.input.simulate('aim', false);
    r.run(0.2, FPS);

    r.weapons.katanaSheath.state = 'sheathed';
    expect(r.weapons.katanaSlashIndicator?.active).toBe(false);

    setupWeapon('knife');
    expect(r.weapons.katanaSlashIndicator).toBeNull();
  });

  it('world slash FX uses light for light3, heavy for uncharged heavy, and heavyCharged + warm sparks + charge>=0.85 for fully charged heavy', () => {
    const slashes: { kind: string; radius: number; arc: number }[] = [];
    const sparks: { count: number; color: number }[] = [];
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, {
      get: (t, k) => {
        if (k === 'slash') {
          return (
            _origin: THREE.Vector3,
            _n: THREE.Vector3,
            _start: THREE.Vector3,
            arc: number,
            radius: number,
            kind: string,
          ) => {
            slashes.push({ kind, radius, arc });
          };
        }
        if (k === 'sparks') {
          return (_at: THREE.Vector3, _dir: THREE.Vector3, count: number, color: number) => {
            sparks.push({ count, color });
          };
        }
        return Reflect.get(t, k);
      },
    });

    try {
      // 1. Light chain light1..light3 ALWAYS emits 'light' (never 'heavy' on light3) with charge === 0
      setupWeapon('sword');
      for (let i = 0; i < 3; i++) {
        tapLmb(false);
        r.run(0.24, FPS);
      }
      r.run(0.4, FPS);
      expect(rec.swings.map(s => s.move)).toEqual(['light1', 'light2', 'light3']);
      expect(rec.swingCharges).toEqual([0, 0, 0]);
      expect(slashes.map(s => s.kind)).toEqual(['light', 'light', 'light']);
      expect(slashes[2]!.radius).toBeCloseTo(2.95, 2);

      // 2. Uncharged heavy emits 'heavy' (no warm edge sparks) and low charge
      slashes.length = 0;
      sparks.length = 0;
      setupWeapon('sword');
      holdAndReleaseHeavy('left', 0);
      r.run(0.8, FPS);
      expect(rec.swings.map(s => s.move)).toEqual(['heavyLeft']);
      expect(rec.swingCharges[0]!).toBeLessThan(0.85);
      expect(slashes.map(s => s.kind)).toEqual(['heavy']);
      expect(slashes[0]!.radius).toBeCloseTo(2.9, 2);
      expect(slashes[0]!.arc).toBeCloseTo(2.4, 2);
      expect(sparks.some(s => s.color === 0xffd28a)).toBe(false);

      // 3. Fully charged heavy emits 'heavyCharged' + warm edge sparks (0xffd28a) and passes charge >= 0.85 to viewmodel.swing
      slashes.length = 0;
      sparks.length = 0;
      setupWeapon('sword');
      holdAndReleaseHeavy('left', HEAVY_CHARGE_SECONDS + 0.05);
      r.run(0.8, FPS);
      expect(rec.swings.map(s => s.move)).toEqual(['heavyLeft']);
      expect(rec.swingCharges[0]!).toBeGreaterThanOrEqual(0.85);
      expect(slashes.map(s => s.kind)).toEqual(['heavyCharged']);
      expect(slashes[0]!.radius).toBeCloseTo(3.15, 2);
      expect(slashes[0]!.arc).toBeCloseTo(2.65, 2);
      expect(sparks.some(s => s.count === 6 && s.color === 0xffd28a)).toBe(true);
    } finally {
      r.ctx.fx = fx;
    }
  });
});

// =================================================================================================
// E. Sheathed Katana Iaido Persistence During Kicks & Parkour Occupy
// =================================================================================================

describe('Sheathed katana Iaido view persists during kicks and parkour occupy', () => {
  it('kicking while holding a sheathed katana keeps setKatanaIaido active with state === "sheathed" on start and every kick frame', () => {
    const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
    const prevSet = vm.setKatanaIaido;
    const iaido: { current: { state: string } | null } = { current: null };
    const seenNonNull: string[] = [];
    vm.setKatanaIaido = (view: { state: string } | null) => {
      iaido.current = view ? { state: view.state } : null;
      if (view) seenNonNull.push(view.state);
    };
    try {
      // 1. Sheathed katana + kick: stays 'sheathed' on start frame and across the entire kick duration.
      setupWeapon('sword');
      r.weapons.give('smg');
      r.weapons.switchTo('smg');
      r.run(0.1, FPS);
      r.weapons.switchTo('sword');
      r.run(0.1, FPS);
      expect(r.weapons.katanaSheath.state).toBe('sheathed');
      expect(iaido.current?.state).toBe('sheathed');

      r.input.simulate('melee', true);
      r.run(1 / FPS, FPS);
      r.input.simulate('melee', false);
      expect(rec.kicks).toHaveLength(1);
      expect(iaido.current).not.toBeNull();
      expect(iaido.current!.state).toBe('sheathed');

      // Step through every frame of the kick and verify Iaido never drops to null.
      const frames = Math.ceil((KICK.duration + 0.1) * FPS);
      for (let i = 0; i < frames; i++) {
        r.run(1 / FPS, FPS);
        expect(iaido.current, `kick frame ${i}`).not.toBeNull();
        expect(iaido.current!.state, `kick frame ${i}`).toBe('sheathed');
      }

      // 2. Sheathed katana + occupy (parkour/climb): stays 'sheathed' on occupy start and every occupied frame.
      r.weapons.occupy(0.2);
      expect(iaido.current).not.toBeNull();
      expect(iaido.current!.state).toBe('sheathed');
      for (let i = 0; i < 15; i++) {
        r.run(1 / FPS, FPS);
        expect(iaido.current, `occupy frame ${i}`).not.toBeNull();
        expect(iaido.current!.state, `occupy frame ${i}`).toBe('sheathed');
      }

      // 3. Drawn katana + kick: leaves setKatanaIaido(null) so drawn blade dips normally.
      setupWeapon('sword'); // setupWeapon sets katanaSheath.state = 'drawn'
      expect(r.weapons.katanaSheath.state).toBe('drawn');
      expect(iaido.current).toBeNull();
      r.input.simulate('melee', true);
      r.run(1 / FPS, FPS);
      r.input.simulate('melee', false);
      expect(rec.kicks).toHaveLength(1);
      expect(iaido.current).toBeNull();
      for (let i = 0; i < Math.ceil(KICK.duration * FPS); i++) {
        r.run(1 / FPS, FPS);
        expect(iaido.current, `drawn kick frame ${i}`).toBeNull();
      }

      // 4. Firearm + kick: never activates katana Iaido.
      setupWeapon('smg');
      seenNonNull.length = 0;
      iaido.current = null;
      r.input.simulate('melee', true);
      r.run(1 / FPS, FPS);
      r.input.simulate('melee', false);
      expect(rec.kicks).toHaveLength(1);
      r.run(KICK.duration + 0.05, FPS);
      expect(seenNonNull).toEqual([]);
      expect(iaido.current).toBeNull();
    } finally {
      vm.setKatanaIaido = prevSet;
    }
  });
});

// =================================================================================================
// F. Layered Landed-Slash SFX (Played ON TOP of Existing Sounds)
// =================================================================================================

describe('Katana layered landed-slash SFX (played ON TOP of existing sounds)', () => {
  it('light slash plays BOTH katana_flesh_hit AND layered katana_slash_light_hit', () => {
    setupWeapon('sword');
    const d = ahead(1.5, 0, 500);
    r.record.sounds.length = 0;
    tapLmb(false);
    r.run(0.3, FPS);
    expect(d.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_flesh_hit');
    expect(r.record.sounds).toContain('katana_slash_light_hit');
    expect(r.record.sounds).not.toContain('katana_slash_heavy_hit');
    expect(r.record.sounds).not.toContain('katana_slash_charged_hit');
  });

  it('uncharged heavy slash plays BOTH existing contact sound AND layered katana_slash_heavy_hit', () => {
    setupWeapon('sword');
    const d = ahead(1.6, 0, 500);
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('left', 0);
    r.run(0.75, FPS);
    expect(d.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_flesh_hit');
    expect(r.record.sounds).toContain('katana_slash_heavy_hit');
    expect(r.record.sounds).not.toContain('katana_slash_charged_hit');
  });

  it('charged heavy slash (charge >= 0.65) plays BOTH existing contact sound AND layered katana_slash_charged_hit, including on a bisecting kill', () => {
    // 1. Non-killing charged heavy slash: both katana_flesh_hit and katana_slash_charged_hit.
    setupWeapon('sword');
    const tank = ahead(1.6, 0, 1000);
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('left', HEAVY_CHARGE_SECONDS + 0.05);
    r.run(0.75, FPS);
    expect(tank.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_flesh_hit');
    expect(r.record.sounds).toContain('katana_slash_charged_hit');

    // 2. Bisecting kill (slicePlaneNormal present): still layers katana_slash_charged_hit on top of gore's slice sound.
    setupWeapon('sword');
    const target = ahead(1.6, 0, 100);
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('left', HEAVY_CHARGE_SECONDS + 0.05);
    r.run(0.75, FPS);
    expect(target.alive).toBe(false);
    expect(target.hits[0]!.slicePlaneNormal).toBeDefined();
    expect(r.record.sounds).toContain('katana_slash_charged_hit');
  });

  it('draw slash from sheath plays BOTH existing contact sound AND layered katana_slash_heavy_hit', () => {
    setupWeapon('sword');
    r.weapons.katanaSheath.onEquip();
    r.run(0.05, FPS);
    const d = ahead(1.5, 0, 500);
    r.record.sounds.length = 0;
    tapLmb(false);
    r.run(0.35, FPS);
    expect(d.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_flesh_hit');
    expect(r.record.sounds).toContain('katana_slash_heavy_hit');
  });

  it('stabs (stab1 and heavyThrust) and energy-blade slashes do NOT play any katana_slash_*_hit layer', () => {
    const isSlashLayer = (id: string) => id.startsWith('katana_slash_') && id.endsWith('_hit');

    // 1. Light stab (stab1)
    setupWeapon('sword');
    const d1 = ahead(2.0, 0, 500);
    r.record.sounds.length = 0;
    tapLmb(true);
    r.run(0.38, FPS);
    expect(d1.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_stab_in_out');
    expect(r.record.sounds.some(isSlashLayer)).toBe(false);

    // 2. Heavy thrust (heavyThrust)
    setupWeapon('sword');
    const d2 = ahead(1.6, 0, 500);
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('back', HEAVY_CHARGE_SECONDS + 0.05);
    r.run(0.75, FPS);
    expect(d2.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_stab_in_out');
    expect(r.record.sounds.some(isSlashLayer)).toBe(false);

    // 3. Energy blade slash (vaporize === true)
    setupWeapon('sword', true);
    const d3 = ahead(1.5, 0, 500);
    r.record.sounds.length = 0;
    tapLmb(false);
    r.run(0.3, FPS);
    expect(d3.hits).toHaveLength(1);
    expect(r.record.sounds).toContain('katana_energy_sear');
    expect(r.record.sounds.some(isSlashLayer)).toBe(false);
  });
});

// =================================================================================================
// G. Katana Directional Heavy Charge Audio Cues (Layered ON TOP of Existing Sounds)
// =================================================================================================

describe('Katana directional heavy-charge audio cues', () => {
  it('entering Heavy Load plays katana_heavy_charge', () => {
    setupWeapon('sword');
    r.record.sounds.length = 0;
    r.input.simulate('forward', true);
    r.input.simulate('fire', true);
    const thresholdFrames = Math.ceil(HOLD_THRESHOLD * FPS) + 1;
    for (let i = 0; i < thresholdFrames; i++) r.run(1 / FPS, FPS);
    expect(r.weapons.loading).toBe(true);
    expect(r.record.sounds.filter(s => s === 'katana_heavy_charge')).toHaveLength(1);
    r.input.simulate('fire', false);
    r.input.simulate('forward', false);
    r.run(0.7, FPS);
  });

  it('holding to full charge plays katana_heavy_ready exactly once even if held for extra frames', () => {
    setupWeapon('sword');
    r.record.sounds.length = 0;
    r.input.simulate('fire', true);
    const thresholdFrames = Math.ceil(HOLD_THRESHOLD * FPS) + 1;
    for (let i = 0; i < thresholdFrames; i++) r.run(1 / FPS, FPS);
    expect(r.record.sounds.filter(s => s === 'katana_heavy_ready')).toHaveLength(0);

    // Hold past full charge plus 20 extra frames.
    const fullFrames = Math.ceil(HEAVY_CHARGE_SECONDS * FPS) + 20;
    for (let i = 0; i < fullFrames; i++) r.run(1 / FPS, FPS);
    expect(r.record.sounds.filter(s => s === 'katana_heavy_charge')).toHaveLength(1);
    expect(r.record.sounds.filter(s => s === 'katana_heavy_ready')).toHaveLength(1);

    // Cancel and re-enter load to confirm loadReadyCued resets cleanly for the next charge.
    r.input.simulate('aim', true);
    r.run(1 / FPS, FPS);
    r.input.simulate('aim', false);
    r.input.simulate('fire', false);
    r.run(0.35, FPS);

    r.record.sounds.length = 0;
    r.input.simulate('fire', true);
    for (let i = 0; i < thresholdFrames + fullFrames; i++) r.run(1 / FPS, FPS);
    expect(r.record.sounds.filter(s => s === 'katana_heavy_charge')).toHaveLength(1);
    expect(r.record.sounds.filter(s => s === 'katana_heavy_ready')).toHaveLength(1);
    r.input.simulate('fire', false);
    r.run(0.7, FPS);
  });

  it('releasing an uncharged or partial heavy (charge < 0.85) does NOT play katana_heavy_ready or katana_heavy_release_charged', () => {
    // 1. Uncharged heavy (released right after entering load).
    setupWeapon('sword');
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('forward', 0);
    r.run(0.7, FPS);
    expect(r.record.sounds).toContain('katana_heavy_charge');
    expect(r.record.sounds).toContain('katana_swing_heavy');
    expect(r.record.sounds).not.toContain('katana_heavy_ready');
    expect(r.record.sounds).not.toContain('katana_heavy_release_charged');

    // 2. Partial heavy (~50% charge, well below 0.85 threshold).
    setupWeapon('sword');
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('back', HEAVY_CHARGE_SECONDS * 0.5);
    r.run(0.75, FPS);
    expect(r.record.sounds).toContain('katana_heavy_charge');
    expect(r.record.sounds).toContain('katana_stab');
    expect(r.record.sounds).not.toContain('katana_heavy_ready');
    expect(r.record.sounds).not.toContain('katana_heavy_release_charged');
  });

  it('releasing a fully charged heavy (heavyOverhead and heavyThrust) plays BOTH the existing swing sound AND layers katana_heavy_release_charged on top', () => {
    // 1. Fully charged heavyOverhead -> katana_swing_heavy + katana_heavy_release_charged
    setupWeapon('sword');
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('forward', HEAVY_CHARGE_SECONDS + 0.05);
    r.run(0.7, FPS);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyOverhead']);
    expect(r.record.sounds).toContain('katana_heavy_charge');
    expect(r.record.sounds).toContain('katana_heavy_ready');
    expect(r.record.sounds).toContain('katana_swing_heavy');
    expect(r.record.sounds).toContain('katana_heavy_release_charged');

    // 2. Fully charged heavyThrust -> katana_stab + katana_heavy_release_charged
    setupWeapon('sword');
    r.record.sounds.length = 0;
    holdAndReleaseHeavy('back', HEAVY_CHARGE_SECONDS + 0.05);
    r.run(0.75, FPS);
    expect(rec.swings.map(s => s.move)).toEqual(['heavyThrust']);
    expect(r.record.sounds).toContain('katana_heavy_charge');
    expect(r.record.sounds).toContain('katana_heavy_ready');
    expect(r.record.sounds).toContain('katana_stab');
    expect(r.record.sounds).toContain('katana_heavy_release_charged');
  });
});



