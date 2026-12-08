/**
 * Redesigned Katana & Grounded Kick Combat Rework:
 *  - Katana Offense (LMB): explicit taps for 3-hit light slashes (`light1..3`) & S+tap 3-hit light stabs (`stab1..3`),
 *    NO hold-to-auto-slash spam, nerfed light damage (`39 / 43.5 / 51`), buffered rapid tapping, all 4 combos
 *    (`sst` cleave, `ssst` tornado, `tts` wave, `stt` flurry), non-katana melee weapons untouched.
 *  - Katana Directional Heavies (hold LMB >= HOLD_THRESHOLD): all 5 load stances (`up`, `overhead`, `left`, `right`,
 *    `thrust`), live direction switching, linear charge scaling (`0 -> 1`, faster with `swordEnergy`), exact authored
 *    timings & damage ranges (`117->168`, `120->177`, `126->192`, `129->198`), `heavyThrust` stabSink burial, and clean
 *    cancellation on RMB, kick (F), holster, weapon switch, dash, execution lock, sheath, and death.
 *  - Katana Defense & Instinct (RMB): NO tap-RMB stab; quick-tap RMB (`< GUARD_HOLD_THRESHOLD`) opens zero-lag perfect
 *    parry (`guarding === false`), chain-parries on hit, plays `parryWhiff` + whiffCooldown on miss; hold RMB
 *    (`>= GUARD_HOLD_THRESHOLD`) enters Guard + Instinct (`guarding === true`, `parrying === false`, zero whiff cooldown).
 *  - Grounded Kicks Tap vs. Hold (F): standing grounded tap (`< KICK_HOLD_THRESHOLD`) fires `lightKick` / `lightSideL` /
 *    `lightSideR`; holding to `KICK_HOLD_THRESHOLD` fires `kick` / `roundhouseL` / `roundhouseR` immediately at threshold
 *    without waiting for release (no chamber pose); aerial, parkour, crouch, dash, stomp, `groundKnee` (`S+F`), and
 *    `groundKnee` follow-ups stay 100% instant on press.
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
  KATANA_PARRY,
  MELEE,
} from './data';
import { STAB_SINK } from './stabSink';
import {
  GROUND_KNEE,
  KICK,
  KICK_HOLD_THRESHOLD,
  LIGHT_KICK,
  LIGHT_SIDE,
  ROUNDHOUSE,
} from './Kick';

let r: Range;
const FPS = 60;

interface Recorded {
  swings: { move: string; seconds: number; impact: number }[];
  loads: (SwordLoad | null)[];
  charges: number[];
  sinks: number[];
  kicks: { move: KickMove; seconds: number }[];
}

const rec: Recorded = { swings: [], loads: [], charges: [], sinks: [], kicks: [] };

beforeAll(async () => {
  r = await makeRange();
  const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
  vm.swing = (move: string, seconds: number, impact = 0) => rec.swings.push({ move, seconds, impact });
  vm.load = (dir: SwordLoad | null) => rec.loads.push(dir);
  vm.setCharge = (v: number) => rec.charges.push(v);
  vm.setSink = (m: number) => rec.sinks.push(m);
  vm.kick = (move: KickMove, seconds: number) => rec.kicks.push({ move, seconds });
  const gore = r.ctx.gore;
  r.ctx.gore = new Proxy(gore, {
    get: (t, k) => (k === 'raycastCharacter'
      ? (_c: unknown, eye: THREE.Vector3, dir: THREE.Vector3) => ({ point: eye.clone().addScaledVector(dir, 2), region: 'chest', bone: 0 })
      : Reflect.get(t, k)),
  }) as Ctx['gore'];
});

function clearRec(): void {
  rec.swings.length = 0;
  rec.loads.length = 0;
  rec.charges.length = 0;
  rec.sinks.length = 0;
  rec.kicks.length = 0;
}

function setupWeapon(id: WeaponId = 'sword', energy = false): void {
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

function tapKick(key?: 'forward' | 'back' | 'left' | 'right'): void {
  if (key) r.input.simulate(key, true);
  r.input.simulate('melee', true);
  r.run(1 / FPS, FPS);
  r.input.simulate('melee', false);
  r.run(1 / FPS, FPS);
  if (key) r.input.simulate(key, false);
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

  it('explicit LMB taps cycle light1 -> light2 -> light3 -> light1 with nerfed light damage (39 / 43.5 / 51 = 133.5 total)', () => {
    setupWeapon('sword');
    const d = ahead(1.5, 0, 500);
    const expectedDmg = MELEE.sword.chain.map(s => WEAPONS.sword.damage * s.mult);
    expect(expectedDmg).toEqual([expect.closeTo(39, 5), expect.closeTo(43.5, 5), expect.closeTo(51, 5)]);
    expect(expectedDmg.reduce((a, b) => a + b, 0)).toBeCloseTo(133.5, 5);

    for (let i = 0; i < 4; i++) {
      tapLmb(false);
      r.run(0.32);
    }
    expect(rec.swings.map(s => s.move)).toEqual(['light1', 'light2', 'light3', 'light1']);
    expect(d.hits).toHaveLength(4);
    expect(d.hits[0]!.amount).toBeCloseTo(39, 5);
    expect(d.hits[1]!.amount).toBeCloseTo(43.5, 5);
    expect(d.hits[2]!.amount).toBeCloseTo(51, 5);
    expect(d.hits[3]!.amount).toBeCloseTo(39, 5);

    // A 100-HP trooper survives 2 quick light taps (82.5 dmg) and dies on the 3rd (133.5 dmg).
    setupWeapon('sword');
    const trooper = ahead(1.5, 0, 100);
    tapLmb(false);
    r.run(0.3);
    tapLmb(false);
    r.run(0.3);
    expect(trooper.alive).toBe(true);
    tapLmb(false);
    r.run(0.3);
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
  it('S + tap LMB cycles stab1 -> stab2 -> stab3 -> stab1 with exact timings, light damage, and stabSink burial', () => {
    setupWeapon('sword');
    const d = ahead(2.0, 0, 500);
    for (let i = 0; i < 4; i++) {
      tapLmb(true);
      r.run(0.34);
    }
    expect(rec.swings.map(s => s.move)).toEqual(['stab1', 'stab2', 'stab3', 'stab1']);
    expect(rec.swings[0]!.seconds).toBeCloseTo(KATANA.stabs[0]!.seconds, 5);
    expect(rec.swings[1]!.seconds).toBeCloseTo(KATANA.stabs[1]!.seconds, 5);
    expect(rec.swings[2]!.seconds).toBeCloseTo(KATANA.stabs[2]!.seconds, 5);
    expect(d.hits).toHaveLength(4);
    expect(d.hits.every(h => h.source === 'sword_stab' && h.slicePlaneNormal === undefined)).toBe(true);
    expect(d.hits[0]!.amount).toBeCloseTo(39, 5);
    expect(d.hits[1]!.amount).toBeCloseTo(43.5, 5);
    expect(d.hits[2]!.amount).toBeCloseTo(51, 5);
    // Blade burial triggered during light stabs and pulled cleanly back to 0.
    expect(Math.max(...rec.sinks)).toBeGreaterThanOrEqual(0.30 - 1e-3);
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
    { label: 'S -> heavyThrust', key: 'back', loadDir: 'thrust', move: 'heavyThrust', seconds: 0.62, impact: 150 / 620, unchargedDmg: 126, fullChargeDmg: 192, source: 'sword_stab' },
  ];

  for (const c of directions) {
    it(`${c.label}: loads dir, matches authored timing, and scales damage linearly from uncharged (${c.unchargedDmg}) to full charge (${c.fullChargeDmg})`, () => {
      // Uncharged heavy (released immediately upon entering load stance).
      setupWeapon('sword');
      const dLow = ahead(1.6);
      holdAndReleaseHeavy(c.key, 0);
      r.run(0.7);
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
      r.run(0.7);
      expect(Math.max(...rec.charges)).toBeCloseTo(1, 5);
      expect(dFull.hits).toHaveLength(1);
      expect(dFull.hits[0]!.amount).toBeCloseTo(c.fullChargeDmg, 4);
      if (c.loadDir === 'thrust') {
        expect(dFull.hits[0]!.slicePlaneNormal).toBeUndefined();
        expect(Math.max(...rec.sinks)).toBeCloseTo(STAB_SINK.hit, 5);
      } else {
        expect(dFull.hits[0]!.slicePlaneNormal).toBeDefined();
      }
    });
  }

  it('supports live direction switching while holding Heavy Load Stance and fires the latest held direction on release', () => {
    setupWeapon('sword');
    const d = ahead(1.8);
    r.input.simulate('fire', true);
    r.run(HOLD_THRESHOLD + 0.05);
    expect(rec.loads).toEqual(['up']);

    r.input.simulate('left', true);
    r.run(0.08);
    r.input.simulate('left', false);
    r.input.simulate('forward', true);
    r.run(0.08);
    r.input.simulate('forward', false);
    r.input.simulate('right', true);
    r.run(0.08);

    expect(rec.loads).toEqual(['up', 'left', 'overhead', 'right']);
    r.input.simulate('fire', false);
    r.run(0.65);
    r.input.simulate('right', false);

    expect(rec.swings).toHaveLength(1);
    expect(rec.swings[0]!.move).toBe('heavyRight');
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

  it('cancels Heavy Load cleanly (rig.load(null), rig.setCharge(0), no swing) on RMB, kick, holster, weapon switch, dash, execution, and death', () => {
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

    // 5. Player dash
    enterLoad();
    (r.player as unknown as { dashing: boolean }).dashing = true;
    r.run(1 / FPS);
    (r.player as unknown as { dashing: boolean }).dashing = false;
    verifyCanceled();

    // 6. Execution lock
    enterLoad();
    r.weapons.meleeHold = { offer: () => false, begin: vi.fn(), locked: () => true };
    r.run(1 / FPS);
    r.weapons.meleeHold = null;
    verifyCanceled();

    // 7. Player death
    enterLoad();
    r.player.alive = false;
    r.run(1 / FPS);
    r.player.alive = true;
    verifyCanceled();
  });
});

// =================================================================================================
// B. Katana Defense & Instinct (RMB — Pure Defense & Instinct, NO Stabs)
// =================================================================================================

describe('Katana Defense & Instinct (RMB): quick-tap perfect parry vs hold guard + Instinct, zero stabs', () => {
  const incoming = new THREE.Vector3(0, 0, 1); // bullet travelling +Z into player facing -Z

  it('tapping RMB NEVER stabs and opens zero-lag quick perfect parry without entering Guard/Instinct', () => {
    setupWeapon('sword');
    const d = ahead(2.0);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    // Zero-lag reactive parry is active immediately on press while guarding stays false!
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);
    r.run(0.04);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    // Never stabs or damages enemies.
    r.run(0.4);
    expect(d.hits).toHaveLength(0);
    expect(rec.swings.some(s => s.move.startsWith('stab'))).toBe(false);
  });

  it('quick-tap RMB whiff plays parryWhiff and applies whiffCooldown, while a successful parry returns a golden sword_parry shot and chains with zero whiff penalty', () => {
    // 1. Whiff: release < GUARD_HOLD_THRESHOLD with 0 parries -> parryWhiff + whiffCooldown.
    setupWeapon('sword');
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    r.run(KATANA_PARRY.parryWindow + 0.03);
    expect(rec.swings.some(s => s.move === 'parryWhiff')).toBe(true);
    expect(r.weapons.guard(incoming)).toBe('none');
    // During whiffCooldown, another RMB tap cannot open parry.
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    expect(r.weapons.guard(incoming)).toBe('none');
    // After whiffCooldown expires, quick-tap parry works again.
    r.run(KATANA_PARRY.whiffCooldown + 0.05);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);

    // 2. Successful deflection during quick-tap parry: returns aimed sword_parry shot, NO parryWhiff, NO whiffCooldown, chainable immediately!
    setupWeapon('sword');
    const shooter = r.enemies.add(0, -14, 10000);
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    r.input.simulate('aim', false);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('parry');
    const from = shooter.center.clone();
    const dir = r.player.eye.clone().sub(from).normalize();
    r.combat.fireRay(from, dir, {
      damage: 20, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
    });
    expect(shooter.hits.some(h => h.source === 'sword_parry')).toBe(true);
    r.run(KATANA_PARRY.parryWindow + 0.03);
    expect(rec.swings.some(s => s.move === 'parryWhiff')).toBe(false);
    // Immediately chain another quick-tap parry with zero cooldown!
    r.input.simulate('aim', true);
    r.run(1 / FPS);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.input.simulate('aim', false);
  });

  it('holding RMB >= GUARD_HOLD_THRESHOLD transitions smoothly into Guard + Instinct with zero parryWhiff and ordinary block + LMB parry', () => {
    setupWeapon('sword');
    const d = ahead(1.6);
    r.input.simulate('aim', true);
    // Before threshold: quick parry active, guard/Instinct NOT active yet.
    r.run(GUARD_HOLD_THRESHOLD * 0.5);
    expect(r.weapons.guarding).toBe(false);
    // Cross GUARD_HOLD_THRESHOLD: enters Guard + Instinct cleanly with zero parryWhiff!
    r.run(GUARD_HOLD_THRESHOLD);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.guard(incoming)).toBe('block');
    expect(rec.swings.some(s => s.move === 'parryWhiff')).toBe(false);

    // Tapping LMB inside Guard opens the parry window without slashing enemies.
    r.input.simulate('fire', true);
    r.run(1 / FPS);
    r.input.simulate('fire', false);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.guard(incoming)).toBe('parry');
    r.run(0.3);
    expect(d.hits).toHaveLength(0);
    expect(r.weapons.guard(incoming)).toBe('block');

    // Release RMB drops Guard cleanly.
    r.input.simulate('aim', false);
    r.run(2 / FPS);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.guard(incoming)).toBe('none');
  });
});

// =================================================================================================
// C. Grounded Kicks Tap vs. Hold (F) & Strict Instant Exclusions
// =================================================================================================

describe('Grounded Kicks Tap vs. Hold (F) and strict instant exclusions', () => {
  it('standing grounded tap F (< KICK_HOLD_THRESHOLD) fires lightKick (Neutral/W), lightSideL (A), lightSideR (D) with setup stats', () => {
    // Neutral -> lightKick
    setupWeapon('smg');
    const dNeutral = ahead(1.2);
    tapKick();
    expect(rec.kicks).toEqual([{ move: 'lightKick', seconds: LIGHT_KICK.duration }]);
    r.run(LIGHT_KICK.impactAt + 0.04);
    expect(dNeutral.hits).toHaveLength(1);
    expect(dNeutral.hits[0]!.source).toBe('kickLight');
    expect(dNeutral.hits[0]!.amount).toBe(LIGHT_KICK.damage);
    expect(dNeutral.hits[0]!.force).toBe(LIGHT_KICK.force);

    // W -> lightKick
    setupWeapon('smg');
    tapKick('forward');
    expect(rec.kicks).toEqual([{ move: 'lightKick', seconds: LIGHT_KICK.duration }]);

    // A -> lightSideL (sweeps left)
    setupWeapon('smg');
    const dLeft = ahead(1.2);
    tapKick('left');
    expect(rec.kicks).toEqual([{ move: 'lightSideL', seconds: LIGHT_SIDE.duration }]);
    r.run(LIGHT_SIDE.liveEnd + 0.04);
    expect(dLeft.hits).toHaveLength(1);
    expect(dLeft.hits[0]!.source).toBe('kickLightSide');
    expect(dLeft.hits[0]!.amount).toBe(LIGHT_SIDE.damage);
    expect(dLeft.hits[0]!.force).toBe(LIGHT_SIDE.force);
    expect(dLeft.hits[0]!.dir.x).toBeLessThan(-0.5);

    // D -> lightSideR (sweeps right)
    setupWeapon('smg');
    const dRight = ahead(1.2);
    tapKick('right');
    expect(rec.kicks).toEqual([{ move: 'lightSideR', seconds: LIGHT_SIDE.duration }]);
    r.run(LIGHT_SIDE.liveEnd + 0.04);
    expect(dRight.hits).toHaveLength(1);
    expect(dRight.hits[0]!.source).toBe('kickLightSide');
    expect(dRight.hits[0]!.amount).toBe(LIGHT_SIDE.damage);
    expect(dRight.hits[0]!.dir.x).toBeGreaterThan(0.5);
  });

  it('standing grounded hold F (>= KICK_HOLD_THRESHOLD) fires kick / roundhouseL / roundhouseR IMMEDIATELY at threshold while F is still held (no chamber pose)', () => {
    const cases: [undefined | 'forward' | 'left' | 'right', KickMove, number][] = [
      [undefined, 'kick', KICK.duration],
      ['forward', 'kick', KICK.duration],
      ['left', 'roundhouseL', ROUNDHOUSE.duration],
      ['right', 'roundhouseR', ROUNDHOUSE.duration],
    ];
    for (const [key, expectedMove, expectedDuration] of cases) {
      setupWeapon('smg');
      if (key) r.input.simulate(key, true);
      r.input.simulate('melee', true);
      // Before threshold: nothing fired yet, no chamber pose emitted.
      r.run(KICK_HOLD_THRESHOLD * 0.5);
      expect(rec.kicks, String(key)).toEqual([]);
      // Cross KICK_HOLD_THRESHOLD while STILL holding F: fires immediately without waiting for release!
      r.run(KICK_HOLD_THRESHOLD * 0.65);
      expect(rec.kicks, String(key)).toEqual([{ move: expectedMove, seconds: expectedDuration }]);
      // Releasing F later does not fire a second kick.
      r.input.simulate('melee', false);
      if (key) r.input.simulate(key, false);
      r.run(0.1);
      expect(rec.kicks, String(key)).toHaveLength(1);
    }
  });

  it('strict exclusions stay 100% instant on F press (frame 1): groundKnee, groundKnee follow-up, aerial, crouch, slide, dash, back, wall, vault, stomp', () => {
    const pressInstant = (key?: 'forward' | 'back' | 'left' | 'right'): void => {
      if (key) r.input.simulate(key, true);
      r.input.simulate('melee', true);
      r.run(1 / FPS);
      r.input.simulate('melee', false);
      if (key) r.input.simulate(key, false);
    };

    // 1. S + F -> instant groundKnee, AND early follow-up F after knee contact -> instant heavy kick!
    setupWeapon('smg');
    ahead(1.1);
    pressInstant('back');
    expect(rec.kicks.map(k => k.move)).toEqual(['groundKnee']);
    r.run(GROUND_KNEE.impactAt + GROUND_KNEE.hitStop + GROUND_KNEE.earlyFrom + 0.03);
    pressInstant();
    expect(rec.kicks.map(k => k.move)).toEqual(['groundKnee', 'kick']);

    // 2. Aerial kicks (diveKick, flyingSideKick, flyingKnee, tornadoL, tornadoR)
    const airCases: [undefined | 'forward' | 'back' | 'left' | 'right', KickMove][] = [
      [undefined, 'diveKick'],
      ['forward', 'flyingSideKick'],
      ['back', 'flyingKnee'],
      ['left', 'tornadoL'],
      ['right', 'tornadoR'],
    ];
    for (const [key, move] of airCases) {
      setupWeapon('smg');
      r.player.grounded = false;
      r.player.position.set(0, 1.5, 0);
      r.player.eye.set(0, 3.1, 0);
      pressInstant(key);
      expect(rec.kicks.map(k => k.move), `air ${String(key)}`).toEqual([move]);
    }

    // 3. Crouched kicks (legSweepL, legSweepR, crouched neutral kick)
    for (const [key, move] of [['left', 'legSweepL'], ['right', 'legSweepR'], [undefined, 'kick']] as const) {
      setupWeapon('smg');
      (r.player as unknown as { crouched: boolean }).crouched = true;
      pressInstant(key);
      expect(rec.kicks.map(k => k.move), `crouch ${String(key)}`).toEqual([move]);
    }

    // 4. Slide tackle
    setupWeapon('smg');
    r.player.sliding = true;
    r.player.velocity.set(0, 0, -10);
    pressInstant();
    expect(rec.kicks.map(k => k.move)).toEqual(['slideTackle']);

    // 5. Dash kick & Back kick
    setupWeapon('smg');
    (r.player as unknown as { dashing: boolean }).dashing = true;
    r.player.velocity.set(0, 0, -26);
    r.run(1 / FPS);
    pressInstant();
    expect(rec.kicks.map(k => k.move)).toEqual(['dashKick']);

    setupWeapon('smg');
    (r.player as unknown as { dashing: boolean }).dashing = true;
    r.player.velocity.set(0, 0, 26);
    r.run(1 / FPS);
    pressInstant();
    expect(rec.kicks.map(k => k.move)).toEqual(['backKick']);

    // 6. Wall kick
    setupWeapon('smg');
    r.player.grounded = false;
    r.player.wallRunning = true;
    r.player.wallSide = 1;
    pressInstant();
    expect(['wallKickL', 'wallKickR']).toContain(rec.kicks[0]!.move);

    // 7. Vault kick
    setupWeapon('smg');
    (r.player as unknown as { vaulting: boolean }).vaulting = true;
    r.run(1 / FPS);
    pressInstant();
    expect(rec.kicks.map(k => k.move)).toEqual(['vaultKick']);

    // 8. Head stomp on prone grounded foe
    setupWeapon('smg');
    r.player.forward.set(0, -1.35, -1.5).normalize();
    const prone = r.enemies.add(0, -1.5, 50);
    prone.center.set(0, 0.35, -1.5);
    const headIdx = prone.char.rig.bones.findIndex(b => b.name === 'head');
    if (headIdx >= 0) {
      prone.char.bones[headIdx]!.position.set(0, 0.25, -1.5);
      prone.char.bones[headIdx]!.updateMatrixWorld(true);
    }
    (prone.char as unknown as { anim: { prone: boolean } }).anim = { prone: true };
    pressInstant();
    expect(rec.kicks.map(k => k.move)).toEqual(['stomp']);
  });
});
