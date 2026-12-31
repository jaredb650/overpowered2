import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { KNEE_BEAT_LEVEL, lookup } from '../../audio/catalog';
import { humanoidRig } from '../../characters/rig';
import type { AudioSystem, Ctx, DamageInfo, GoreSystem, HeldSliceTarget, PlayOptions } from '../../core/contracts';
import type { EnemyInstance, WeaponId } from '../../core/gameplay';
import { EmitterPool, FLURRY_TRAIL_MAX_BEATS, FLURRY_TRAIL_SPACING } from '../../fx/emitters';
import { FlurryStainBudget, KNEE_FLURRY_RIBBON_BANDS, KNEE_FLURRY_STAIN_BANDS } from '../../fx/flurryStains';
import { FxCore } from '../../fx/core';
import { bloodHit, bloodPuff } from '../../fx/recipes/blood';
import { kickBurst, makeKickBurstBudget } from '../../fx/recipes/kickBurst';
import { BloodField } from '../../gore/blood';
import { createGoreSystem } from '../../gore/index';
import { RopeField } from '../../gore/rope';
import { SliceTuning } from '../../gore/sliced';
import { TestDummy } from '../../gore/testDummy';
import { FastTrailTuning, GibTrail } from '../../gore/trail';
import { applyFlags, loadSettings } from '../../lab/settings';
import { Physics } from '../../physics/Physics';
import { makeCtx } from '../../sandbox/harness';
import { Combat } from '../Combat';
import { Weapons } from '../Weapons';
import { MELEE } from './data';
import { DRAW_SLASH_DURATION, DRAW_SLASH_IMPACT } from './katanaSheath';
import { KNEE_HOLD_S, KNEE_SLOW_SCALE, KneeBeat } from './kneeBeat';
import {
  FLURRY_SPEED,
  FLURRY_SPEED_MAX,
  FLURRY_SPEED_MIN,
  KNEE_FLURRY_BLINK_DIST,
  KNEE_FLURRY_BLINK_DIST_MAX,
  KNEE_FLURRY_BLINK_DIST_MIN,
  KNEE_FLURRY_BLINK_FOV_PUNCH,
  KNEE_FLURRY_BLINK_FOV_S,
  KNEE_FLURRY_BLINK_HEIGHT_OFFSET,
  KNEE_FLURRY_BLINK_SOUND,
  KNEE_FLURRY_BLINK_STREAK_S,
  KNEE_FLURRY_DROP_STAIN_RATE,
  KNEE_FLURRY_MAX_CUTS,
  KNEE_FLURRY_POP_MAX,
  KNEE_FLURRY_POP_MIN,
  KNEE_FLURRY_PROMPT_S,
  KNEE_FLURRY_PUFF_SCALE_MAX,
  KNEE_FLURRY_PUFF_SCALE_MIN,
  KNEE_FLURRY_PUSH_MAX,
  KNEE_FLURRY_PUSH_MIN,
  KNEE_FLURRY_RETURN_DELAY_S,
  KNEE_FLURRY_STAIN_CAP,
  KNEE_FLURRY_STAIN_SPACING,
  KNEE_FLURRY_TRAIL_S,
  KNEE_FLURRY_TUMBLE_MAX,
  KNEE_FLURRY_TUMBLE_MIN,
  KneeFlurry,
  KneeFlurryTuning,
  kneeFlurryPuffScale,
  resolveKneeFlurryBlinkSpot,
} from './kneeFlurry';
import { MOVE } from '../../player/tuning';
import { Melee } from './Melee';

interface PlayRec {
  id: string;
  options: PlayOptions;
}

interface PuffRec {
  pos: THREE.Vector3;
  scale: number;
  kind?: string;
}

interface MockHeld {
  handle: { id: number };
  center: THREE.Vector3;
  radius: number;
  cuts: number;
  maxCuts: number;
  carryVelocity?: THREE.Vector3;
  pushRange?: readonly [number, number];
  tumbleRange?: readonly [number, number];
  popRange?: readonly [number, number];
  trailSeconds?: number;
  released: boolean;
}

function makeEnemy(alive = true, pos = new THREE.Vector3(0, 0, -2.0)): EnemyInstance {
  const char = { id: 1, rig: { height: 1.8, radius: 0.35, bones: [] }, archetype: 'trooper' };
  const center = pos.clone().add(new THREE.Vector3(0, 1.0, 0));
  const e = {
    id: 1,
    archetype: 'trooper',
    alive,
    health: alive ? 100 : 0,
    maxHealth: 100,
    armor: 0,
    maxArmor: 0,
    isBoss: false,
    position: pos.clone(),
    center,
    yaw: 0,
    char,
    takeDamage(info: DamageInfo) {
      if (!e.alive) return false;
      e.health -= info.amount;
      if (e.health <= 0) {
        e.health = 0;
        e.alive = false;
        return true;
      }
      return false;
    },
  };
  return e as unknown as EnemyInstance;
}

function makeHarness(opts: {
  askBlade?: boolean;
  coop?: boolean;
  timeGate?: boolean;
  meleeKey?: string;
  ragVel?: THREE.Vector3;
  ownsSword?: boolean;
  startWeapon?: WeaponId;
  chestPos?: THREE.Vector3;
  physics?: Partial<Ctx['physics']>;
} = {}) {
  const plays: PlayRec[] = [];
  const trackedPlays: { id: string; options: PlayOptions; stopped: boolean }[] = [];
  const prompts: { text: string; color?: string; cleared: boolean }[] = [];
  const helds: MockHeld[] = [];
  const puffs: PuffRec[] = [];
  const mists: { pos: THREE.Vector3; radius?: number }[] = [];
  const sprays: { pos: THREE.Vector3; count?: number }[] = [];
  const blinkStreaks: { from: THREE.Vector3; to: THREE.Vector3; duration: number }[] = [];
  const blinkPoses: { pos: THREE.Vector3; yaw: number; pitch: number; eyeHeight?: number }[] = [];
  const fovPunches: { amount: number; duration?: number }[] = [];
  let clearRollCalls = 0;
  let audioNow = 0;
  let nextHandleId = 1;
  const ragVel = opts.ragVel ?? new THREE.Vector3(0, 1.4, -22);
  const chestPos = opts.chestPos ?? new THREE.Vector3(0, 1.35, -2.0);
  let cancelKickCalls = 0;
  let lastEquip: { id: WeaponId; draw: number } | null = null;

  const pressedSet = new Set<string>();
  const downSet = new Set<string>();

  const audio: Partial<AudioSystem> = {
    play: (id: string, options: PlayOptions = {}) => {
      plays.push({ id, options });
    },
    clock: () => audioNow,
    playTracked: (id: string, options: PlayOptions = {}) => {
      plays.push({ id, options });
      const rec = { id, options, stopped: false };
      trackedPlays.push(rec);
      return { startedAt: audioNow, stop: () => { rec.stopped = true; } };
    },
  };

  const hud: Partial<Ctx['hud']> = {
    follow: (_pos: THREE.Vector3, text: string, color?: string) => {
      const rec = { text, color, cleared: false };
      prompts.push(rec);
      return () => { rec.cleared = true; };
    },
    hitMarker: () => {},
    callout: () => {},
  };

  const gore: Partial<GoreSystem> = {
    centerOf: (_char, out) => {
      out.copy(chestPos);
      return true;
    },
    velocityOf: (_char, out) => {
      out.copy(ragVel);
      return true;
    },
    raycastCharacter: () => null,
    slice: (_char, point, _normal, damage) => {
      const mh: MockHeld = {
        handle: { id: nextHandleId++ },
        center: point.clone(),
        radius: 0.7,
        cuts: 1,
        maxCuts: damage.flurrySlice?.maxCuts ?? SliceTuning.maxStackedCuts,
        carryVelocity: damage.flurrySlice?.carryVelocity?.clone(),
        pushRange: damage.flurrySlice?.pushRange,
        tumbleRange: damage.flurrySlice?.tumbleRange,
        popRange: damage.flurrySlice?.popRange,
        trailSeconds: damage.flurrySlice?.trailSeconds,
        released: false,
      };
      helds.push(mh);
    },
    lastHeldSlice: () => {
      for (let i = helds.length - 1; i >= 0; i--) {
        if (!helds[i]!.released) return helds[i]!.handle;
      }
      return null;
    },
    heldSliceCuts: handle => helds.find(h => h.handle === handle && !h.released)?.cuts ?? 0,
    releaseHeldSlice: handle => {
      const h = helds.find(x => x.handle === handle);
      if (!h || h.released) return false;
      h.released = true;
      return true;
    },
    queryHeldSlices: (origin, dir, reach, minDot = -1) => {
      const out: HeldSliceTarget[] = [];
      for (const h of helds) {
        if (h.released) continue;
        const d = h.center.distanceTo(origin);
        if (d > reach + h.radius) continue;
        const to = h.center.clone().sub(origin).normalize();
        if (to.dot(dir) < minDot) continue;
        out.push({ handle: h.handle, center: h.center, radius: h.radius, cuts: h.cuts, maxCuts: h.maxCuts });
      }
      return out;
    },
    addSliceCut: handle => {
      const h = helds.find(x => x.handle === handle && !x.released);
      if (!h || h.cuts >= h.maxCuts) return false;
      h.cuts++;
      return true;
    },
    extendHeldSlices: () => {},
  };

  const player = {
    alive: true,
    parked: false,
    state: 'air',
    position: new THREE.Vector3(0, 0.8, 0),
    eye: new THREE.Vector3(0, 1.6, 0),
    forward: new THREE.Vector3(0, 0, -1),
    velocity: new THREE.Vector3(0, 0, -10),
    yaw: 0,
    pitch: 0,
    speed: 10,
    grounded: false,
    modifiers: { speed: 1 },
    kickLunge: () => {},
    teleport: (pos: THREE.Vector3, yaw?: number) => {
      player.position.copy(pos);
      if (yaw !== undefined) player.yaw = yaw;
      player.velocity.set(0, 0, 0);
      player.eye.set(pos.x, pos.y + MOVE.eyeStand, pos.z);
    },
    blinkPose: (pos: THREE.Vector3, yaw: number, pitch: number, eyeHeight = MOVE.eyeStand) => {
      blinkPoses.push({ pos: pos.clone(), yaw, pitch, eyeHeight });
      player.position.copy(pos);
      player.velocity.set(0, 0, 0);
      player.yaw = yaw;
      player.pitch = pitch;
      player.eye.set(pos.x, pos.y + eyeHeight, pos.z);
      const cp = Math.cos(pitch);
      player.forward.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    },
  };

  const cameraSpies: Record<string, unknown> = {
    clearRoll: () => { clearRollCalls++; },
    fovPunch: (amount: number, duration?: number) => { fovPunches.push({ amount, duration }); },
  };
  const camera = new Proxy(cameraSpies, {
    get: (target, prop: string) => (prop in target ? target[prop] : () => {}),
  });

  const input = {
    pressed: (action: string) => pressedSet.has(action),
    isDown: (action: string) => downSet.has(action),
    wheel: () => 0,
    labelFor: (action: string) => (action === 'melee' ? (opts.meleeKey ?? 'F') : action.toUpperCase()),
  };

  const viewmodel = {
    equip: (id: WeaponId, draw: number) => { lastEquip = { id, draw }; },
    holster: () => {},
    swing: () => {},
    setCharge: () => {},
    setAkimbo: () => {},
    setAim: () => {},
    setKatanaIaido: () => {},
    cancelKick: () => { cancelKickCalls++; },
    contact: () => {},
    spatter: () => {},
    fire: () => {},
    kick: () => {},
  };

  const fxSpies: Record<string, unknown> = {
    flurryReleasePuff: (pos: THREE.Vector3, _dir: THREE.Vector3, scale = 1) => {
      puffs.push({ pos: pos.clone(), scale, kind: 'flurryRelease' });
    },
    bloodPuff: (pos: THREE.Vector3, _dir: THREE.Vector3, _weight?: number, scale = 1, kind?: string) => {
      puffs.push({ pos: pos.clone(), scale, kind });
    },
    bloodMist: (pos: THREE.Vector3, size?: number) => {
      mists.push({ pos: pos.clone(), radius: size });
    },
    bloodSpray: (pos: THREE.Vector3, _dir: THREE.Vector3, weight?: number) => {
      sprays.push({ pos: pos.clone(), count: weight });
    },
    blinkStreak: (from: THREE.Vector3, to: THREE.Vector3, duration = KNEE_FLURRY_BLINK_STREAK_S) => {
      blinkStreaks.push({ from: from.clone(), to: to.clone(), duration });
    },
  };
  const fx = new Proxy(fxSpies, {
    get: (target, prop: string) => (prop in target ? target[prop] : () => {}),
  });

  const enemiesList: EnemyInstance[] = [];
  const ctx = makeCtx({
    audio: audio as AudioSystem,
    hud: hud as Ctx['hud'],
    gore: gore as GoreSystem,
    fx: fx as unknown as Ctx['fx'],
    player: player as unknown as Ctx['player'],
    camera: camera as unknown as Ctx['camera'],
    input: input as unknown as Ctx['input'],
    viewmodel: viewmodel as unknown as Ctx['viewmodel'],
    physics: { raycast: () => null, overlapCapsule: () => false, ...opts.physics } as unknown as Ctx['physics'],
    enemies: {
      alive: enemiesList,
      query: (_o: THREE.Vector3, _r: number, out: EnemyInstance[]) => {
        for (let i = 0; i < enemiesList.length; i++) out[i] = enemiesList[i]!;
        return enemiesList.length;
      },
    } as unknown as Ctx['enemies'],
    coop: opts.coop ? ({ hosting: true } as unknown as Ctx['coop']) : undefined,
  });
  if (opts.timeGate) {
    ctx.time.gate = { pauseable: () => false, slowable: () => false } as unknown as Ctx['time']['gate'];
  }

  // Wire minimal Combat whose strike kills and calls gore.slice with DamageInfo.
  const combat = {
    feel: {
      stop: () => {},
      shake: () => {},
    },
    strikeOptions: (type: string, source: string) => ({
      type,
      source,
      force: 0,
      headshotMult: 1,
      severMult: 0,
      charge: { direct: 100, splash: 1, most: 100 },
      killStop: 0,
      quiet: true,
      vaporize: false,
      slicePlaneNormal: undefined as THREE.Vector3 | undefined,
      flurrySlice: undefined,
    }),
    strike: (
      e: EnemyInstance,
      point: THREE.Vector3,
      _normal: THREE.Vector3,
      dir: THREE.Vector3,
      _bone: unknown,
      _region: unknown,
      amount: number,
      o: Record<string, unknown>,
    ) => {
      const info: DamageInfo = {
        amount,
        type: 'slash',
        point: point.clone(),
        dir: dir.clone(),
        force: 0,
        source: String(o.source ?? 'sword'),
        vaporize: o.vaporize as boolean | undefined,
        slicePlaneNormal: o.slicePlaneNormal as THREE.Vector3 | undefined,
        flurrySlice: o.flurrySlice as DamageInfo['flurrySlice'],
      };
      const killed = (e as unknown as { takeDamage(d: DamageInfo): boolean }).takeDamage(info);
      if (killed && info.slicePlaneNormal) {
        ctx.gore.slice(e.char, point, info.slicePlaneNormal, info);
      }
      return { hit: true, killed, blocked: false, headshot: false, damage: amount };
    },
    projectiles: {
      clearStickies: () => {},
      stickyCount: () => 0,
      detonateStickies: () => 0,
    },
    batGrenade: () => null,
  } as unknown as Combat;

  (ctx as unknown as { combat: Combat }).combat = combat;
  const weapons = new Weapons(ctx);
  (ctx as unknown as { weapons: Weapons }).weapons = weapons;
  weapons.init();
  // These tests are of the cut itself, from any weapon. In the game it is only offered with the katana in hand (its own test below).
  if (opts.askBlade !== true) (weapons as unknown as { kicker: { bladeInHand: () => boolean } }).kicker.bladeInHand = () => weapons.owned.has('sword');
  if (opts.ownsSword !== false) weapons.give('sword');
  else weapons.owned.delete('sword');
  const startWeapon: WeaponId = opts.startWeapon ?? 'smg';
  weapons.give(startWeapon);
  weapons.switchTo(startWeapon);
  // Settle initial draw.
  for (let i = 0; i < 40; i++) {
    ctx.time.tick(1 / 60);
    weapons.update();
  }

  const step = (dt = 1 / 60) => {
    audioNow += dt;
    ctx.time.tick(dt);
    weapons.update();
    pressedSet.clear();
  };

  const press = (action: string) => {
    pressedSet.add(action);
  };

  return {
    ctx,
    combat,
    weapons,
    player,
    plays,
    trackedPlays,
    prompts,
    helds,
    puffs,
    mists,
    sprays,
    blinkStreaks,
    blinkPoses,
    fovPunches,
    enemiesList,
    step,
    press,
    downSet,
    get clearRollCalls() { return clearRollCalls; },
    get cancelKickCalls() { return cancelKickCalls; },
    get lastEquip() { return lastEquip; },
  };
}

afterEach(() => {
  KneeFlurryTuning.speed = FLURRY_SPEED;
  KneeFlurryTuning.maxCuts = KNEE_FLURRY_MAX_CUTS;
  KneeFlurryTuning.blinkDistance = KNEE_FLURRY_BLINK_DIST;
});

describe('Katana Knee Flurry', () => {
  it('shows the execute prompt immediately on flying-knee contact with the real binding and expires after 0.8 s', () => {
    const h = makeHarness({ meleeKey: 'E' });
    const e = makeEnemy(true);
    const beat = new KneeBeat(h.ctx);
    beat.onContact();
    const ok = h.weapons.kneeFlurry.onKneeContact(e, new THREE.Vector3(0, 0.1, -1), 22, true);
    expect(ok).toBe(true);
    expect(h.weapons.kneeFlurry.prompting).toBe(true);
    expect(h.prompts).toHaveLength(1);
    expect(h.prompts[0]!.text).toBe('Press [E] to execute');
    expect(h.prompts[0]!.cleared).toBe(false);

    // Still prompting at 0.75 s real time.
    for (let i = 0; i < 45; i++) h.step(1 / 60);
    expect(h.weapons.kneeFlurry.prompting).toBe(true);
    expect(h.prompts[0]!.cleared).toBe(false);

    // Expires after 0.8 s real time without changing weapon.
    for (let i = 0; i < 6; i++) h.step(1 / 60);
    expect(h.weapons.kneeFlurry.prompting).toBe(false);
    expect(h.weapons.kneeFlurry.phase).toBe('idle');
    expect(h.prompts[0]!.cleared).toBe(true);
    expect(h.weapons.current).toBe('smg');
    expect(KNEE_FLURRY_PROMPT_S).toBe(0.8);
    beat.abort();
  });

  it('never offers prompt in co-op, under time.gate, without owning sword, or on a boss', () => {
    const strikeDir = new THREE.Vector3(0, 0, -1);

    const coopH = makeHarness({ coop: true });
    expect(coopH.weapons.kneeFlurry.onKneeContact(makeEnemy(true), strikeDir, 20, true)).toBe(false);
    expect(coopH.prompts).toHaveLength(0);

    const gateH = makeHarness({ timeGate: true });
    expect(gateH.weapons.kneeFlurry.onKneeContact(makeEnemy(true), strikeDir, 20, true)).toBe(false);
    expect(gateH.prompts).toHaveLength(0);

    const noSwordH = makeHarness({ ownsSword: false });
    expect(noSwordH.weapons.kneeFlurry.onKneeContact(makeEnemy(true), strikeDir, 20, false)).toBe(false);
    expect(noSwordH.prompts).toHaveLength(0);

    const bossH = makeHarness();
    const boss = makeEnemy(true);
    (boss as unknown as { isBoss: boolean }).isBoss = true;
    expect(bossH.weapons.kneeFlurry.onKneeContact(boss, strikeDir, 20, true)).toBe(false);
    expect(bossH.prompts).toHaveLength(0);
  });

  it('is offered only with the katana in hand (owner, 2026-12-31): a gun, or a katana only owned, gets no prompt', () => {
    for (const [weapon, offered] of [['smg', false], ['sword', true]] as const) {
      const h = makeHarness({ askBlade: true, startWeapon: weapon });
      expect(h.weapons.owned.has('sword')).toBe(true);
      const { kicker } = h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; bladeInHand: () => boolean; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } };
      expect(kicker.bladeInHand()).toBe(offered);
      kicker.kneeBeat.onContact();
      kicker.onFlyingKneeContact?.(makeEnemy(true), new THREE.Vector3(0, 0.1, -1), 60);
      expect(h.weapons.kneeFlurry.prompting, weapon).toBe(offered);
      expect(h.prompts, weapon).toHaveLength(offered ? 1 : 0);
    }
  });

  it('switches instantly to katana on F, runs draw slash at 2x (~0.14 s), kills and holds alive target with up to 10 cuts, plays exempt pitch-1 audio, releases with carry velocity and returns weapon after 0.3 s', () => {
    const preVel = new THREE.Vector3(0.5, 1.8, -23.5);
    const h = makeHarness({ startWeapon: 'smg', ragVel: preVel });
    const e = makeEnemy(true);
    h.enemiesList.push(e);

    // Start knee beat via internal kicker hook to match live wiring.
    const kicker = (h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    expect(kicker.kneeBeat.onContact()).toBe(true);
    kicker.onFlyingKneeContact?.(e, new THREE.Vector3(0, 0.1, -1), 23.5);
    expect(h.weapons.kneeFlurry.prompting).toBe(true);
    expect(h.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);

    // Press F on the next frame.
    h.plays.length = 0;
    h.press('melee');
    h.step(1 / 60);

    // Instant switch to sword, zero draw delay, leg kick cancelled, world & player still at 0.01x, swordDt at 2x realDt.
    expect(h.weapons.current).toBe('sword');
    expect(h.lastEquip).toEqual({ id: 'sword', draw: 0 });
    expect(h.cancelKickCalls).toBeGreaterThanOrEqual(1);
    expect(h.weapons.kneeFlurry.active).toBe(true);
    expect(h.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);
    expect(h.ctx.time.playerDt).toBeCloseTo((1 / 60) * KNEE_SLOW_SCALE, 6);
    expect(h.weapons.kneeFlurryDt).toBeCloseTo((1 / 60) * FLURRY_SPEED, 6);

    // Measure draw slash real duration: sheath starts 'drawing' on trigger frame, transitions to 'drawn' at DRAW_SLASH_DURATION / 2 = 0.14 s.
    const sword = (h.weapons as unknown as { sword: Melee }).sword;
    const isSwinging = () => (sword as unknown as { state: string }).state === 'swing';
    let drawRealT = 1 / 60;
    while (h.weapons.katanaSheath.state === 'drawing' && drawRealT < 0.5) {
      h.step(1 / 60);
      drawRealT += 1 / 60;
    }
    const expectedDraw = DRAW_SLASH_DURATION / FLURRY_SPEED;
    expect(drawRealT).toBeGreaterThanOrEqual(expectedDraw * 0.9);
    expect(drawRealT).toBeLessThanOrEqual(expectedDraw * 1.15);

    // Draw slash killed the target and created an externally held slice carrying knee flight velocity and 10-cut cap.
    expect(e.alive).toBe(false);
    expect(h.helds).toHaveLength(1);
    const held = h.helds[0]!;
    expect(held.released).toBe(false);
    expect(held.cuts).toBe(1);
    expect(held.maxCuts).toBe(KNEE_FLURRY_MAX_CUTS);
    expect(held.carryVelocity!.distanceTo(preVel)).toBeLessThan(1e-4);
    expect(held.pushRange).toEqual([KNEE_FLURRY_PUSH_MIN, KNEE_FLURRY_PUSH_MAX]);
    expect(held.tumbleRange).toEqual([KNEE_FLURRY_TUMBLE_MIN, KNEE_FLURRY_TUMBLE_MAX]);
    expect(held.popRange).toEqual([KNEE_FLURRY_POP_MIN, KNEE_FLURRY_POP_MAX]);
    expect(held.trailSeconds).toBe(KNEE_FLURRY_TRAIL_S);

    // Measure follow-up swing duration at 2x and stack cuts by clicking LMB repeatedly.
    h.press('fire');
    let firstSwingRealT = 0;
    h.step(1 / 60);
    firstSwingRealT += 1 / 60;
    while (isSwinging() && firstSwingRealT < 0.5) {
      h.step(1 / 60);
      firstSwingRealT += 1 / 60;
    }
    const expectedSwing = MELEE.sword.chain[1]!.seconds / FLURRY_SPEED;
    expect(firstSwingRealT).toBeGreaterThanOrEqual(expectedSwing * 0.88);
    // 1 step to start the swing + up to 1 step of 60 Hz frame quantization.
    expect(firstSwingRealT).toBeLessThanOrEqual(expectedSwing + 2 / 60);
    expect(held.cuts).toBe(2);

    // Stack 5 more swings during the remaining hold window (7 cuts total, still inside the exact 1.5 s beat).
    for (let s = 0; s < 5; s++) {
      h.press('fire');
      h.step(1 / 60);
      let guard = 0;
      while (isSwinging() && guard++ < 25) h.step(1 / 60);
      if (!h.weapons.kneeFlurry.active) break;
    }
    expect(held.cuts).toBeGreaterThanOrEqual(6);
    expect(held.cuts).toBeLessThanOrEqual(KNEE_FLURRY_MAX_CUTS);
    expect(held.released).toBe(false);

    // Every katana sound played during the hold is exempt from slow-mo and plays at playbackRate 1.
    const katanaPlays = h.plays.filter(p => p.id.startsWith('katana_') || p.id === 'sword_flesh');
    expect(katanaPlays.length).toBeGreaterThanOrEqual(6);
    for (const p of katanaPlays) {
      expect(p.options.unaffectedByTime).toBe(true);
      expect(p.options.pitch ?? 1).toBe(1);
      expect(p.options.pitchJitter ?? 0).toBe(0);
    }

    // Advance until kneeBeat releases at 1.5 s real time.
    let guard = 0;
    while (h.weapons.kneeFlurry.active && guard++ < 150) {
      h.step(1 / 60);
    }
    expect(h.ctx.time.scale).toBe(1);
    expect(held.released).toBe(true);
    expect(h.weapons.kneeFlurry.phase).toBe('returning');
    expect(h.weapons.current).toBe('sword');

    // Still on sword at 0.2 s after release; switches back to smg at 0.3 s.
    for (let i = 0; i < 12; i++) h.step(1 / 60);
    expect(h.weapons.current).toBe('sword');
    for (let i = 0; i < 8; i++) h.step(1 / 60);
    expect(h.weapons.current).toBe('smg');
    expect(h.weapons.kneeFlurry.phase).toBe('idle');
    expect(KNEE_HOLD_S).toBe(1.5);
    expect(KNEE_FLURRY_RETURN_DELAY_S).toBe(0.3);
  });

  it('works when the flying knee already killed the man (slices ragdoll directly into a held slice)', () => {
    const h = makeHarness({ startWeapon: 'shotgun' });
    const deadMan = makeEnemy(false);
    const kicker = (h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker.kneeBeat.onContact();
    kicker.onFlyingKneeContact?.(deadMan, new THREE.Vector3(0, 0.1, -1), 20);
    expect(h.weapons.kneeFlurry.prompting).toBe(true);

    h.press('melee');
    // Step past DRAW_SLASH_IMPACT / FLURRY_SPEED (~0.055 s real time -> 5 frames).
    for (let i = 0; i < 6; i++) h.step(1 / 60);
    expect(h.helds).toHaveLength(1);
    expect(h.helds[0]!.cuts).toBe(1);
    expect(h.helds[0]!.maxCuts).toBe(KNEE_FLURRY_MAX_CUTS);
    expect(DRAW_SLASH_IMPACT).toBeCloseTo(0.11, 5);
  });

  it('keeps normal katana SliceTuning caps untouched (maxStackedCuts = 4, maxHoldSeconds = 1.5)', () => {
    expect(SliceTuning.maxStackedCuts).toBe(4);
    expect(SliceTuning.maxHoldSeconds).toBe(1.5);
    expect(KNEE_FLURRY_MAX_CUTS).toBe(10);
  });

  it('respects KneeFlurryTuning.speed and clamps lab flurrySpeed setting to [0.5, 4.0]', () => {
    const lab = loadSettings();
    expect(lab.flurrySpeed).toBe(FLURRY_SPEED);

    lab.flurrySpeed = 0.1;
    applyFlags(lab);
    expect(KneeFlurryTuning.speed).toBe(FLURRY_SPEED_MIN);

    lab.flurrySpeed = 9.0;
    applyFlags(lab);
    expect(KneeFlurryTuning.speed).toBe(FLURRY_SPEED_MAX);

    lab.flurrySpeed = 3.0;
    applyFlags(lab);
    expect(KneeFlurryTuning.speed).toBe(3.0);

    const h = makeHarness();
    const kf = new KneeFlurry(h.ctx);
    h.ctx.time.tick(1 / 60);
    kf.onKneeContact(makeEnemy(true), new THREE.Vector3(0, 0, -1), 20, true);
    kf.tryTrigger('smg', true);
    expect(kf.swordDt()).toBeCloseTo((1 / 60) * 3.0, 6);
  });

  it('aborts cleanly on player death and cutscene (parked / holstered / leaving playing): time back, body released, weapon restored', () => {
    // 1. Cutscene via player.parked = true
    const h1 = makeHarness({ startWeapon: 'smg' });
    const kicker1 = (h1.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker1.kneeBeat.onContact();
    kicker1.onFlyingKneeContact?.(makeEnemy(true), new THREE.Vector3(0, 0, -1), 20);
    h1.press('melee');
    for (let i = 0; i < 6; i++) h1.step(1 / 60);
    expect(h1.helds[0]!.released).toBe(false);
    expect(h1.weapons.current).toBe('sword');

    h1.player.parked = true;
    h1.step(1 / 60);
    expect(h1.ctx.time.scale).toBe(1);
    expect(h1.helds[0]!.released).toBe(true);
    expect(h1.weapons.kneeFlurry.phase).toBe('idle');
    expect(h1.weapons.current).toBe('smg');

    // 2. Player death
    const h2 = makeHarness({ startWeapon: 'smg' });
    const kicker2 = (h2.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker2.kneeBeat.onContact();
    kicker2.onFlyingKneeContact?.(makeEnemy(true), new THREE.Vector3(0, 0, -1), 20);
    h2.press('melee');
    for (let i = 0; i < 6; i++) h2.step(1 / 60);
    expect(h2.helds[0]!.released).toBe(false);

    h2.player.alive = false;
    h2.ctx.events.emit('player:died', { cause: 'test' } as never);
    expect(h2.ctx.time.scale).toBe(1);
    expect(h2.helds[0]!.released).toBe(true);
    expect(h2.weapons.kneeFlurry.phase).toBe('idle');

    // 3. Holster (cutscene/vehicle)
    const h3 = makeHarness({ startWeapon: 'smg' });
    const kicker3 = (h3.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker3.kneeBeat.onContact();
    kicker3.onFlyingKneeContact?.(makeEnemy(true), new THREE.Vector3(0, 0, -1), 20);
    h3.press('melee');
    for (let i = 0; i < 6; i++) h3.step(1 / 60);
    expect(h3.helds[0]!.released).toBe(false);

    h3.weapons.setHolstered(true);
    expect(h3.ctx.time.scale).toBe(1);
    expect(h3.helds[0]!.released).toBe(true);
    expect(h3.weapons.kneeFlurry.phase).toBe('idle');
    expect(h3.weapons.current).toBe('smg');
    expect(h3.puffs).toHaveLength(0);
    expect(h3.mists).toHaveLength(0);
    expect(h3.sprays).toHaveLength(0);
  });

  it('keeps full flying-knee carry velocity uncapped (e.g. 61 m/s) alongside 4-7 m/s spread, 3-8 rad/s tumble, 1-2 m/s pop, and 1 s blood trails', () => {
    const fastKneeVel = new THREE.Vector3(0.4, 3.2, -61.0);
    const h = makeHarness({ startWeapon: 'smg', ragVel: fastKneeVel });
    const e = makeEnemy(true);
    h.enemiesList.push(e);
    const kicker = (h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker.kneeBeat.onContact();
    kicker.onFlyingKneeContact?.(e, new THREE.Vector3(0, 0.05, -1), 61.0);

    h.press('melee');
    for (let i = 0; i < 6; i++) h.step(1 / 60);
    expect(h.helds).toHaveLength(1);
    const held = h.helds[0]!;
    expect(held.carryVelocity!.length()).toBeCloseTo(fastKneeVel.length(), 3);
    expect(held.carryVelocity!.distanceTo(fastKneeVel)).toBeLessThan(1e-4);
    expect(KNEE_FLURRY_PUSH_MIN).toBe(4.0);
    expect(KNEE_FLURRY_PUSH_MAX).toBe(7.0);
    expect(KNEE_FLURRY_TUMBLE_MIN).toBe(3.0);
    expect(KNEE_FLURRY_TUMBLE_MAX).toBe(8.0);
    expect(KNEE_FLURRY_POP_MIN).toBe(1.0);
    expect(KNEE_FLURRY_POP_MAX).toBe(2.0);
    expect(KNEE_FLURRY_TRAIL_S).toBe(1.0);
  });

  it('pops a scaled blood puff with wet burst audio once at release when extra cuts > 0, and never when extra cuts === 0', () => {
    // Curve sanity: 0 for draw slash only, 1.0x at 1 extra cut (2 total), 2.0x at cap (10 total).
    expect(kneeFlurryPuffScale(0)).toBe(0);
    expect(kneeFlurryPuffScale(1)).toBe(0);
    expect(kneeFlurryPuffScale(2)).toBeCloseTo(KNEE_FLURRY_PUFF_SCALE_MIN, 6);
    expect(kneeFlurryPuffScale(KNEE_FLURRY_MAX_CUTS)).toBeCloseTo(KNEE_FLURRY_PUFF_SCALE_MAX, 6);
    expect(kneeFlurryPuffScale(5)).toBeGreaterThan(kneeFlurryPuffScale(2));
    expect(kneeFlurryPuffScale(5)).toBeLessThan(kneeFlurryPuffScale(KNEE_FLURRY_MAX_CUTS));

    // Case A: draw slash only (0 extra cuts -> totalCuts === 1) -> NO puff and NO release gore burst sound.
    const h0 = makeHarness({ startWeapon: 'smg' });
    const e0 = makeEnemy(true);
    h0.enemiesList.push(e0);
    const kicker0 = (h0.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker0.kneeBeat.onContact();
    kicker0.onFlyingKneeContact?.(e0, new THREE.Vector3(0, 0.1, -1), 22);
    h0.press('melee');
    h0.step(1 / 60);
    let guard = 0;
    while (h0.weapons.kneeFlurry.active && guard++ < 150) h0.step(1 / 60);
    expect(h0.helds).toHaveLength(1);
    expect(h0.helds[0]!.cuts).toBe(1);
    expect(h0.helds[0]!.released).toBe(true);
    expect(h0.puffs).toHaveLength(0);
    expect(h0.mists).toHaveLength(0);
    expect(h0.sprays).toHaveLength(0);
    expect(h0.plays.some(p => p.id === 'torso_gib' || p.id === 'blood_splash')).toBe(false);

    // Case B: 1 extra cut (totalCuts === 2) -> puff fires ONCE with 1.0x scale + wet burst audio.
    const h1 = makeHarness({ startWeapon: 'smg' });
    const e1 = makeEnemy(true);
    h1.enemiesList.push(e1);
    const kicker1 = (h1.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker1.kneeBeat.onContact();
    kicker1.onFlyingKneeContact?.(e1, new THREE.Vector3(0, 0.1, -1), 22);
    h1.press('melee');
    h1.step(1 / 60);
    while (h1.weapons.katanaSheath.state === 'drawing') h1.step(1 / 60);
    h1.press('fire');
    h1.step(1 / 60);
    const sword1 = (h1.weapons as unknown as { sword: Melee }).sword;
    while ((sword1 as unknown as { state: string }).state === 'swing') h1.step(1 / 60);
    expect(h1.helds[0]!.cuts).toBe(2);
    expect(h1.puffs).toHaveLength(0);

    guard = 0;
    while (h1.weapons.kneeFlurry.active && guard++ < 150) h1.step(1 / 60);
    expect(h1.puffs).toHaveLength(1);
    expect(h1.puffs[0]!.kind).toBe('flurryRelease');
    expect(h1.puffs[0]!.scale).toBeCloseTo(KNEE_FLURRY_PUFF_SCALE_MIN, 4);
    expect(h1.plays.filter(p => p.id === 'torso_gib')).toHaveLength(1);
    expect(h1.plays.filter(p => p.id === 'blood_splash')).toHaveLength(1);

    // Stepping further after release never double-fires the puff.
    for (let i = 0; i < 30; i++) h1.step(1 / 60);
    expect(h1.puffs).toHaveLength(1);

    // Case C: many extra cuts -> puff fires ONCE with larger scale (> 1.0x and <= 2.0x).
    const hMax = makeHarness({ startWeapon: 'smg' });
    const eMax = makeEnemy(true);
    hMax.enemiesList.push(eMax);
    const kickerMax = (hMax.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kickerMax.kneeBeat.onContact();
    kickerMax.onFlyingKneeContact?.(eMax, new THREE.Vector3(0, 0.1, -1), 22);
    hMax.press('melee');
    hMax.step(1 / 60);
    while (hMax.weapons.katanaSheath.state === 'drawing') hMax.step(1 / 60);
    const swordMax = (hMax.weapons as unknown as { sword: Melee }).sword;
    for (let s = 0; s < 8; s++) {
      if (!hMax.weapons.kneeFlurry.active) break;
      hMax.press('fire');
      hMax.step(1 / 60);
      let sw = 0;
      while ((swordMax as unknown as { state: string }).state === 'swing' && sw++ < 25) hMax.step(1 / 60);
    }
    guard = 0;
    while (hMax.weapons.kneeFlurry.active && guard++ < 150) hMax.step(1 / 60);
    expect(hMax.helds[0]!.cuts).toBeGreaterThanOrEqual(6);
    expect(hMax.puffs).toHaveLength(1);
    expect(hMax.puffs[0]!.kind).toBe('flurryRelease');
    expect(hMax.puffs[0]!.scale).toBeGreaterThan(h1.puffs[0]!.scale);
    expect(hMax.puffs[0]!.scale).toBeLessThanOrEqual(KNEE_FLURRY_PUFF_SCALE_MAX);
  });

  it('caps a flurry at KNEE_FLURRY_STAIN_CAP (140) floor marks and spreads them across the 150 m/s flight path', () => {
    expect(KNEE_FLURRY_DROP_STAIN_RATE).toBe(0.25);
    expect(KNEE_FLURRY_STAIN_SPACING).toBe(1.2);
    expect(KNEE_FLURRY_STAIN_CAP).toBe(140);
    expect(KNEE_FLURRY_STAIN_BANDS).toEqual([6, 13, 21, 30]);

    const pieces = 18;
    const budget = new FlurryStainBudget(0, 0, pieces);
    const emitters = Array.from({ length: pieces }, () => budget.registerEmitter());

    // Simulate 18 pieces flying 42 m downrange at 150 m/s, stepping every 1.2 m with heavy airborne drop emission
    // and landing splashes/pools well past the cap.
    for (let dist = 0.5; dist <= 42; dist += KNEE_FLURRY_STAIN_SPACING) {
      for (let i = 0; i < pieces; i++) {
        const lateral = (i - pieces * 0.5) * 0.15;
        budget.tryBookPath(lateral, -dist, emitters[i]!);
        budget.tryBookDrop(lateral, -dist);
        budget.tryBookDrop(lateral, -dist);
      }
    }
    for (let i = 0; i < pieces; i++) {
      budget.tryBookLanding(2);
    }

    // Hard ceiling never exceeded, while actually filling cleanly into the 80..140 target window.
    expect(budget.used).toBeLessThanOrEqual(KNEE_FLURRY_STAIN_CAP);
    expect(budget.used).toBeGreaterThanOrEqual(100);

    // Marks are distributed across ALL 5 distance bands (not all consumed in the first 6 m).
    const bands = budget.bandTotals();
    expect(bands).toHaveLength(5);
    for (const count of bands) {
      expect(count).toBeGreaterThanOrEqual(12);
    }
    expect(budget.landUsed).toBeGreaterThanOrEqual(16);
  });

  it('books airborne trail and release-puff drops at the 1-in-4 KNEE_FLURRY_DROP_STAIN_RATE', () => {
    const budget = new FlurryStainBudget(0, 0, 12);
    let booked = 0;
    // Spread 80 airborne drops across all 5 distance bands so band quotas do not throttle before the rate test.
    const bandDistances = [2, 9, 16, 25, 34];
    for (let i = 0; i < 80; i++) {
      const z = -bandDistances[i % bandDistances.length]!;
      if (budget.tryBookDrop(0, z)) booked++;
    }
    expect(budget.dropsSeen).toBe(80);
    expect(booked).toBe(20);
    expect(booked / budget.dropsSeen).toBeCloseTo(KNEE_FLURRY_DROP_STAIN_RATE, 6);
  });

  it('restarts the 1.5 s slow-mo hold from the F press and reschedules knee_slowmo_undo to land on the new release', () => {
    const h = makeHarness({ startWeapon: 'smg' });
    const e = makeEnemy(true);
    h.enemiesList.push(e);
    const kicker = (h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker.kneeBeat.onContact();
    kicker.onFlyingKneeContact?.(e, new THREE.Vector3(0, 0.1, -1), 24);

    // Wait 0.50 s real time (still inside the 0.8 s prompt window) before pressing F.
    const delaySteps = 30;
    for (let i = 0; i < delaySteps; i++) h.step(1 / 60);
    expect(h.weapons.kneeFlurry.prompting).toBe(true);

    // Press F at t = 0.50 s after contact.
    h.press('melee');
    h.step(1 / 60);
    expect(h.weapons.kneeFlurry.active).toBe(true);
    expect(h.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);

    // Count how many real-time seconds pass from F until release.
    let holdFromF = 1 / 60;
    while (h.weapons.kneeFlurry.active && holdFromF < 3.0) {
      h.step(1 / 60);
      holdFromF += 1 / 60;
    }
    expect(h.ctx.time.scale).toBe(1);
    expect(holdFromF).toBeGreaterThanOrEqual(KNEE_HOLD_S - 0.05);
    expect(holdFromF).toBeLessThanOrEqual(KNEE_HOLD_S + 0.05);

    // knee_slowmo_undo was scheduled for the restarted beat (and not left on the old earlier beat).
    const undos = h.trackedPlays.filter(p => p.id === 'knee_slowmo_undo');
    expect(undos.length).toBeGreaterThanOrEqual(1);
    expect(undos[undos.length - 1]!.stopped).toBe(false);
  });

  it('blinks from above-head knee to ~1.7 m on the approach side at chest-to-neck height with zero roll, streak, FOV punch, and exempt whoosh', () => {
    const chest = new THREE.Vector3(0, 1.35, -4.0);
    const flightVel = new THREE.Vector3(0, 1.0, -24.0);
    const h = makeHarness({ startWeapon: 'smg', ragVel: flightVel, chestPos: chest });
    const e = makeEnemy(true, new THREE.Vector3(0, 0, -4.0));
    h.enemiesList.push(e);

    // Player lands a flying knee from above the enemy's head, falling down onto him.
    h.player.position.set(0.2, 2.7, -3.7);
    h.player.eye.set(0.2, 4.32, -3.7);
    h.player.velocity.set(0, -5.5, -9.0);
    const oldEye = h.player.eye.clone();

    const kicker = (h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker.kneeBeat.onContact();
    kicker.onFlyingKneeContact?.(e, new THREE.Vector3(0, -0.3, -1), 24);

    h.plays.length = 0;
    h.press('melee');
    h.step(1 / 60);

    // Blink moved player into ideal vantage in front of chest on the +Z approach side.
    expect(h.blinkPoses).toHaveLength(1);
    const horizDist = Math.hypot(h.player.eye.x - chest.x, h.player.eye.z - chest.z);
    expect(horizDist).toBeCloseTo(KNEE_FLURRY_BLINK_DIST, 2);
    expect(Math.abs(h.player.eye.y - chest.y)).toBeCloseTo(KNEE_FLURRY_BLINK_HEIGHT_OFFSET, 2);
    expect(Math.abs(h.player.eye.y - chest.y)).toBeLessThanOrEqual(0.3);

    // Camera forward aligns with flight velocity (< 60°; enemy flies away from camera at release).
    const flightDir = flightVel.clone().normalize();
    const angleDeg = (Math.acos(Math.min(1, Math.max(-1, h.player.forward.dot(flightDir)))) * 180) / Math.PI;
    expect(angleDeg).toBeLessThan(15);

    // Velocity zeroed so post-release fall starts normally from rest with no fall damage/slam.
    expect(h.player.velocity.length()).toBe(0);

    // Blink look: zero roll, small FOV punch, 0.12 s real-time streak from old to new eye, slow-mo-exempt whoosh.
    expect(h.clearRollCalls).toBeGreaterThanOrEqual(1);
    expect(h.fovPunches).toContainEqual({ amount: KNEE_FLURRY_BLINK_FOV_PUNCH, duration: KNEE_FLURRY_BLINK_FOV_S });
    expect(h.blinkStreaks).toHaveLength(1);
    expect(h.blinkStreaks[0]!.from.distanceTo(oldEye)).toBeLessThan(1e-4);
    expect(h.blinkStreaks[0]!.to.distanceTo(h.player.eye)).toBeLessThan(1e-4);
    expect(h.blinkStreaks[0]!.duration).toBeCloseTo(KNEE_FLURRY_BLINK_STREAK_S, 5);
    expect(KNEE_FLURRY_BLINK_SOUND).toBe('ninja_teleport');
    const blinkDef = lookup(KNEE_FLURRY_BLINK_SOUND);
    expect(blinkDef?.file).toBe('ninja_teleport.mp3');
    expect(blinkDef?.exempt).toBe(true);
    expect(blinkDef?.keepStart).toBe(true);
    expect(KNEE_BEAT_LEVEL.blink).toBeLessThanOrEqual(KNEE_BEAT_LEVEL.hit);
    const whoosh = h.plays.find(p => p.id === KNEE_FLURRY_BLINK_SOUND);
    expect(whoosh).toBeDefined();
    expect(whoosh!.options.unaffectedByTime).toBe(true);
    expect(whoosh!.options.position).toBeUndefined();
  });

  it('never puts the player inside a wall right behind the ideal spot, rotating 30° toward the approach side first, then nearest free, then staying put', () => {
    const chest = new THREE.Vector3(0, 1.35, -4.0);
    const flightVel = new THREE.Vector3(0, 0, -24.0); // ideal blink is (0, *, -2.3)

    // 1. Solid wall at z >= -2.9 (right behind the ideal spot z = -2.3, blocking 0° and ±30° at 1.7 m).
    const wallZ = -2.9;
    const wallPhysics = {
      raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
        if (dir.y < -0.9) return { point: new THREE.Vector3(origin.x, 0, origin.z), distance: origin.y, normal: new THREE.Vector3(0, 1, 0) };
        if (dir.z > 1e-4) {
          const t = (wallZ - origin.z) / dir.z;
          if (t >= 0 && t <= maxDist) {
            return { point: origin.clone().addScaledVector(dir, t), distance: t, normal: new THREE.Vector3(0, 0, -1) };
          }
        }
        return null;
      },
      overlapCapsule: (center: THREE.Vector3, radius: number) => center.z + radius > wallZ,
    };

    // Player approached from -X side -> should pick a safe -X rotated spot outside the wall.
    const spotLeft = resolveKneeFlurryBlinkSpot(
      wallPhysics as never,
      undefined,
      chest,
      flightVel,
      new THREE.Vector3(-0.8, 2.2, -3.5),
    );
    expect(spotLeft).not.toBeNull();
    expect(spotLeft!.feet.z + MOVE.radius).toBeLessThanOrEqual(wallZ + 1e-4);
    expect(wallPhysics.overlapCapsule(spotLeft!.feet, MOVE.radius)).toBe(false);
    expect(spotLeft!.feet.x).toBeLessThan(0);
    expect(Math.hypot(spotLeft!.feet.x - chest.x, spotLeft!.feet.z - chest.z)).toBeCloseTo(KNEE_FLURRY_BLINK_DIST, 2);
    expect(Math.abs(spotLeft!.angleDeg) % 30).toBe(0);

    // Player approached from +X side -> should pick the mirrored +X rotated spot outside the wall.
    const spotRight = resolveKneeFlurryBlinkSpot(
      wallPhysics as never,
      undefined,
      chest,
      flightVel,
      new THREE.Vector3(0.8, 2.2, -3.5),
    );
    expect(spotRight).not.toBeNull();
    expect(spotRight!.feet.z + MOVE.radius).toBeLessThanOrEqual(wallZ + 1e-4);
    expect(wallPhysics.overlapCapsule(spotRight!.feet, MOVE.radius)).toBe(false);
    expect(spotRight!.feet.x).toBeGreaterThan(0);

    // 2. Tight room (radius 1.45 m around chest): every full 1.7 m ring spot is inside walls,
    //    so solver falls back to the nearest free spot to ideal (pulled in just clear of the wall).
    const tightRoomPhysics = {
      raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
        if (dir.y < -0.9) return { point: new THREE.Vector3(origin.x, 0, origin.z), distance: origin.y, normal: new THREE.Vector3(0, 1, 0) };
        const horiz = Math.hypot(dir.x, dir.z);
        if (horiz > 1e-4 && 1.45 <= maxDist) {
          return { point: origin.clone().addScaledVector(dir, 1.45), distance: 1.45, normal: dir.clone().negate() };
        }
        return null;
      },
      overlapCapsule: (center: THREE.Vector3, radius: number) =>
        Math.hypot(center.x - chest.x, center.z - chest.z) + radius > 1.45,
    };
    const tightSpot = resolveKneeFlurryBlinkSpot(
      tightRoomPhysics as never,
      undefined,
      chest,
      flightVel,
      new THREE.Vector3(0, 2.0, -3.4),
    );
    expect(tightSpot).not.toBeNull();
    expect(tightRoomPhysics.overlapCapsule(tightSpot!.feet, MOVE.radius)).toBe(false);
    expect(tightSpot!.dist).toBeLessThan(KNEE_FLURRY_BLINK_DIST);
    expect(tightSpot!.feet.z).toBeGreaterThan(chest.z); // still nearest to the ideal +Z approach spot

    // 3. Completely blocked geometry: solver returns null, player stays put, and flurry still runs in place.
    const blockedPhysics = {
      raycast: () => null,
      overlapCapsule: () => true,
    };
    const blockedH = makeHarness({ startWeapon: 'smg', ragVel: flightVel, chestPos: chest, physics: blockedPhysics as never });
    const eBlocked = makeEnemy(true, new THREE.Vector3(0, 0, -4.0));
    blockedH.enemiesList.push(eBlocked);
    blockedH.player.position.set(0.3, 2.5, -3.6);
    blockedH.player.eye.set(0.3, 4.12, -3.6);
    const beforePos = blockedH.player.position.clone();
    const kickerB = (blockedH.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kickerB.kneeBeat.onContact();
    kickerB.onFlyingKneeContact?.(eBlocked, new THREE.Vector3(0, -0.3, -1), 24);
    blockedH.press('melee');
    for (let i = 0; i < 6; i++) blockedH.step(1 / 60);
    expect(blockedH.weapons.kneeFlurry.lastBlink?.blinked).toBe(false);
    expect(blockedH.blinkPoses).toHaveLength(0);
    expect(blockedH.player.position.distanceTo(beforePos)).toBeLessThan(1e-6);
    expect(blockedH.weapons.kneeFlurry.active).toBe(true);
    expect(blockedH.helds).toHaveLength(1);
  });

  it('clamps lab flurryBlinkDist to [1.0, 3.0] and applies it to KneeFlurryTuning.blinkDistance', () => {
    const lab = loadSettings();
    expect(lab.flurryBlinkDist).toBe(KNEE_FLURRY_BLINK_DIST);

    lab.flurryBlinkDist = 0.2;
    applyFlags(lab);
    expect(KneeFlurryTuning.blinkDistance).toBe(KNEE_FLURRY_BLINK_DIST_MIN);

    lab.flurryBlinkDist = 6.5;
    applyFlags(lab);
    expect(KneeFlurryTuning.blinkDistance).toBe(KNEE_FLURRY_BLINK_DIST_MAX);

    lab.flurryBlinkDist = 2.3;
    applyFlags(lab);
    expect(KneeFlurryTuning.blinkDistance).toBe(2.3);
  });

  it('keeps 150 m/s flurryBloodTrail and GibTrail continuous (max gap <= 1.5 m) across 60 Hz and 33 ms frames for 1 s', () => {
    expect(FLURRY_TRAIL_SPACING).toBe(0.85);
    expect(FLURRY_TRAIL_MAX_BEATS).toBe(4);
    expect(FastTrailTuning.gap).toBeGreaterThanOrEqual(8.0);

    const beats: THREE.Vector3[] = [];
    const beatsPerFrame: number[] = [];
    let frameBeats = 0;

    const scene = new THREE.Scene();
    const piece = new THREE.Object3D();
    piece.position.set(0, 1.35, -2.0);
    scene.add(piece);

    const ctx = makeCtx({ render: { scene } as unknown as Ctx['render'] });
    const fakeCore = {
      ctx,
      bloodNow: 0,
      flurryStains: new FlurryStainBudget(0, -2.0, 10),
      floorAt: () => 0,
      stains: { book: () => {} },
      blood: {
        begin: () => ({
          setTone: () => {},
          add: (x: number, y: number, z: number) => {
            beats.push(new THREE.Vector3(x, y, z));
            frameBeats++;
            return { time: 0.25, x, y: 0, z, vx: 0, vy: -5, vz: -15, nx: 0, ny: 1, nz: 0 };
          },
          mist: () => {},
        }),
      },
    } as unknown as FxCore;

    const pool = new EmitterPool(fakeCore);
    pool.attach(piece, 'flurryBloodTrail', undefined, KNEE_FLURRY_TRAIL_S);

    const gibTrail = new GibTrail(ctx);
    const ribbon = gibTrail.open(piece, true);
    const vel = new THREE.Vector3(0, 0, -150);

    // Run 1.0 s of 150 m/s flight mixing normal 60 Hz frames and 33 ms dips every 5th frame.
    let elapsed = 0;
    let stepIdx = 0;
    const chain = new Float32Array(128 * 7);
    let ribbonBreaks = 0;
    while (elapsed < 0.99) {
      const dt = stepIdx % 5 === 3 ? 1 / 30 : 1 / 60;
      stepIdx++;
      elapsed += dt;
      ctx.time.tick(dt);
      (fakeCore as { bloodNow: number }).bloodNow = ctx.time.elapsed;
      piece.position.addScaledVector(vel, dt);
      frameBeats = 0;
      pool.update();
      beatsPerFrame.push(frameBeats);
      gibTrail.feed(ribbon, piece, piece.position, vel);
      gibTrail.update(dt);
      const pts = gibTrail.append(chain, 0);
      // Skip point 0 (head start always sets break = 1); no interior point should break the ribbon.
      for (let pi = 1; pi < pts; pi++) {
        if (chain[pi * 7 + 5] === 1) ribbonBreaks++;
      }
    }

    expect(beats.length).toBeGreaterThan(100);
    // First beat starts right after release (no 2.5 m initial priming gap).
    expect(beats[0]!.distanceTo(new THREE.Vector3(0, 1.35, -2.0))).toBeLessThanOrEqual(1.0);

    let maxGap = 0;
    for (let i = 1; i < beats.length; i++) {
      const d = beats[i]!.distanceTo(beats[i - 1]!);
      if (d > maxGap) maxGap = d;
    }
    expect(maxGap).toBeLessThanOrEqual(1.5);
    // Normal 60 Hz frames emit <= 3 beats/frame; slow 33 ms frames emit <= 4 beats/frame.
    expect(Math.max(...beatsPerFrame)).toBeLessThanOrEqual(FLURRY_TRAIL_MAX_BEATS);
    expect(ribbonBreaks).toBe(0);
  });

  it('preserves ~150 m/s carryVelocity and retires the single-body kneeTrail on draw slash', () => {
    const preVel = new THREE.Vector3(1.2, 6.3, -149.8);
    const stoppedChars: unknown[] = [];
    const h = makeHarness({ startWeapon: 'smg', ragVel: preVel });
    (h.ctx.fx as unknown as { kneeTrailStop?: (c: unknown) => void }).kneeTrailStop = c => stoppedChars.push(c);

    const e = makeEnemy(true);
    h.enemiesList.push(e);
    const kicker = (h.weapons as unknown as { kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number) => void } }).kicker;
    kicker.kneeBeat.onContact();
    kicker.onFlyingKneeContact?.(e, new THREE.Vector3(0, 0.04, -1), 150);

    h.press('melee');
    for (let i = 0; i < 8; i++) h.step(1 / 60);

    expect(h.helds).toHaveLength(1);
    expect(h.helds[0]!.carryVelocity!.length()).toBeGreaterThanOrEqual(145);
    expect(h.helds[0]!.carryVelocity!.length()).toBeLessThanOrEqual(155);
    expect(stoppedChars).toContain(e.char);
  });

  it('enables Rapier CCD on all 150 m/s released flurry pieces so zero pieces tunnel through a 0.3 m thin wall', async () => {
    const physics = await Physics.create();
    const scene = new THREE.Scene();
    // Floor at y = 0 and a 0.3 m thin wall at z in [-10.3, -10.0].
    physics.addStaticBox(new THREE.Vector3(0, -0.5, -10), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    physics.addStaticBox(new THREE.Vector3(0, 6, -10.15), new THREE.Vector3(16, 6, 0.15), null, 'concrete');

    const fx = new Proxy({}, {
      get: (_, name) => (name === 'attachEmitter' ? () => ({ stop() {}, alive: true }) : () => {}),
    }) as Ctx['fx'];
    const ctx = makeCtx({
      physics,
      fx,
      render: {
        scene,
        camera: new THREE.PerspectiveCamera(),
        lights: { flash() {} },
        decals: { add() {}, splat() {}, clear() {} },
      } as unknown as Ctx['render'],
    });
    const gore = createGoreSystem(ctx);
    gore.init();
    physics.flushQueries();
    ctx.gore = gore;

    const rig = humanoidRig('test');
    const dummy = new TestDummy(rig);
    dummy.root.position.set(0, 0, -2.0);
    scene.add(dummy.root);
    dummy.root.updateMatrixWorld(true);
    ctx.time.tick(1 / 60);

    const throwVel = new THREE.Vector3(0, 6.3, -149.8);
    const throwDir = throwVel.clone().normalize();
    const drawInfo: DamageInfo = {
      amount: 9999,
      type: 'slash',
      point: new THREE.Vector3(0, 1.25, -2.0),
      dir: new THREE.Vector3(1, 0, 0),
      force: 0,
      source: 'sword',
      flurrySlice: {
        maxCuts: KNEE_FLURRY_MAX_CUTS,
        carryVelocity: throwVel.clone(),
        pushRange: [KNEE_FLURRY_PUSH_MIN, KNEE_FLURRY_PUSH_MAX],
        tumbleRange: [KNEE_FLURRY_TUMBLE_MIN, KNEE_FLURRY_TUMBLE_MAX],
        popRange: [KNEE_FLURRY_POP_MIN, KNEE_FLURRY_POP_MAX],
        trailSeconds: KNEE_FLURRY_TRAIL_S,
      },
    };
    gore.slice(dummy, new THREE.Vector3(0, 1.25, -2.0), new THREE.Vector3(0.3, 0.95, 0).normalize(), drawInfo);
    const handle = gore.lastHeldSlice();
    expect(handle).not.toBeNull();

    // Stack 4 additional cuts across the body so we release a real multi-piece flurry cloud.
    const extraPlanes = [
      { pt: new THREE.Vector3(0, 0.95, -2.0), n: new THREE.Vector3(-0.4, 0.9, 0.1).normalize() },
      { pt: new THREE.Vector3(0, 1.45, -2.0), n: new THREE.Vector3(0.85, 0.5, 0.15).normalize() },
      { pt: new THREE.Vector3(0, 1.15, -2.0), n: new THREE.Vector3(-0.7, 0.65, -0.3).normalize() },
      { pt: new THREE.Vector3(0, 0.70, -2.0), n: new THREE.Vector3(0.2, 0.97, -0.1).normalize() },
    ];
    for (const p of extraPlanes) {
      gore.addSliceCut(handle, p.pt, p.n, {
        amount: 9999,
        type: 'slash',
        point: p.pt,
        dir: new THREE.Vector3(1, 0, 0),
        force: 0,
        source: 'sword',
      });
    }

    expect(gore.releaseHeldSlice(handle)).toBe(true);
    const halves = (gore as unknown as {
      sliced: { halves: { body: { isCcdEnabled(): boolean; linvel(): { x: number; y: number; z: number }; translation(): { x: number; y: number; z: number } } | null; rag: { parts: { body: { translation(): { x: number; y: number; z: number } } }[] } | null; sinking: number }[] };
    }).sliced.halves.filter(h => h.sinking < 0);

    expect(halves.length).toBeGreaterThanOrEqual(4);
    let projSum = 0;
    for (const half of halves) {
      expect(half.body).not.toBeNull();
      expect(half.body!.isCcdEnabled()).toBe(true);
      const lv = half.body!.linvel();
      projSum += lv.x * throwDir.x + lv.y * throwDir.y + lv.z * throwDir.z;
    }
    const avgProj = projSum / halves.length;
    expect(avgProj).toBeGreaterThanOrEqual(throwVel.length() * 0.9);

    // Step 1.0 s (60 frames) of real Rapier physics: zero pieces may ever cross past the thin wall (z < -10.35).
    let minZ = Infinity;
    for (let step = 0; step < 60; step++) {
      ctx.time.tick(1 / 60);
      physics.step(1 / 60);
      gore.update();
      for (const half of halves) {
        if (half.body) {
          const z = half.body.translation().z;
          if (z < minZ) minZ = z;
        }
        if (half.rag) {
          for (const part of half.rag.parts) {
            const z = part.body.translation().z;
            if (z < minZ) minZ = z;
          }
        }
      }
    }
    expect(minZ).toBeGreaterThan(-10.35);
    gore.clear();
  });

  it('stamps budgeted floor stains across all runway bands when fast blood ribbon globs reach the floor', () => {
    const stains: { pos: THREE.Vector3; vel: THREE.Vector3; id: number }[] = [];
    const budget = new FlurryStainBudget(0, 0, 18);
    const ctx = makeCtx({
      physics: {
        raycastInto: (origin: THREE.Vector3, _dir: THREE.Vector3, _max: number, _mask: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number }) => {
          out.point.set(origin.x, 0, origin.z);
          out.normal.set(0, 1, 0);
          out.distance = origin.y;
          return true;
        },
      } as unknown as Ctx['physics'],
      fx: {
        flurryRibbonStain: (pos: THREE.Vector3, vel: THREE.Vector3, ribbonId?: number) => {
          if (!budget.tryBookRibbon(pos.x, pos.z, ribbonId ?? 0)) return false;
          stains.push({ pos: pos.clone(), vel: vel.clone(), id: ribbonId ?? 0 });
          return true;
        },
      } as unknown as Ctx['fx'],
    });

    const trail = new GibTrail(ctx);
    const pieces = Array.from({ length: 12 }, (_, i) => ({
      owner: { id: i },
      pos: new THREE.Vector3((i - 5.5) * 0.15, 0.85 + (i % 3) * 0.2, 0),
      vel: new THREE.Vector3((i - 5.5) * 0.6, -0.5, -150),
      ribbon: null as ReturnType<GibTrail['open']> | null,
    }));
    for (const p of pieces) p.ribbon = trail.open(p.owner, true);

    // Fly for 1.0 s (feeding ribbons down 150 m runway), then let globs finish falling for 1.8 s.
    for (let step = 0; step < 170; step++) {
      const dt = 1 / 60;
      ctx.time.tick(dt);
      if (step < 60) {
        for (const p of pieces) {
          p.pos.addScaledVector(p.vel, dt);
          p.pos.y = Math.max(0.15, p.pos.y);
          trail.feed(p.ribbon, p.owner, p.pos, p.vel);
        }
      }
      trail.update(dt);
    }

    expect(stains.length).toBeGreaterThanOrEqual(25);
    expect(budget.used).toBeLessThanOrEqual(KNEE_FLURRY_STAIN_CAP);
    expect(budget.ribbonUsed).toBe(stains.length);
    const rBands = budget.ribbonBandTotals();
    expect(rBands).toHaveLength(KNEE_FLURRY_RIBBON_BANDS.length + 1);
    for (const count of rBands) {
      expect(count).toBeGreaterThan(0);
    }
  });

  it('keeps fast flurry blood ribbons alive >= 1.0 s without ring overwrite and fades out by FastTrailTuning.life', () => {
    expect(FastTrailTuning.life).toBeGreaterThanOrEqual(1.5);
    expect(FastTrailTuning.globs).toBeGreaterThanOrEqual(32);

    const ctx = makeCtx({});
    const trail = new GibTrail(ctx);
    const owner = {};
    const ribbon = trail.open(owner, true);
    const pos = new THREE.Vector3(0, 1.3, 0);
    const vel = new THREE.Vector3(0, 0, -150);
    const chain = new Float32Array(256 * 7);

    // Feed for 0.9 s at 150 m/s, then stop feeding and step until 1.0 s after launch.
    for (let step = 0; step < 60; step++) {
      ctx.time.tick(1 / 60);
      if (step < 54) {
        pos.addScaledVector(vel, 1 / 60);
        trail.feed(ribbon, owner, pos, vel);
      }
      trail.update(1 / 60);
    }

    // At t = 1.0 s, near globs from t = 0..0.1 s are still present (not overwritten) with push > 1.45.
    const ptsAt1s = trail.append(chain, 0);
    expect(ptsAt1s).toBeGreaterThanOrEqual(25);
    let maxZ = -Infinity;
    let maxAge = 0;
    let minPush = Infinity;
    for (let i = 0; i < ptsAt1s; i++) {
      const z = chain[i * 7 + 2]!;
      const age = chain[i * 7 + 3]!;
      const push = chain[i * 7 + 6]!;
      if (z > maxZ) maxZ = z;
      if (age > maxAge) maxAge = age;
      if (push < minPush) minPush = push;
    }
    expect(maxZ).toBeGreaterThan(-12); // near end still anchored near the launch point
    expect(maxAge).toBeGreaterThanOrEqual(0.95);
    expect(minPush).toBeGreaterThan(1.45);

    // Stepping past FastTrailTuning.life + 1.0 s cleanly expires the ribbon.
    for (let step = 0; step < 120; step++) {
      ctx.time.tick(1 / 60);
      trail.update(1 / 60);
    }
    expect(trail.live).toBe(0);
  });

  it('detaches hanging gut ropes on high-speed anchor jumps and strips hangRopes on 150 m/s Knee Flurry releases', () => {
    const scene = new THREE.Scene();
    const ctx = makeCtx({
      render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    });
    const blood = new BloodField(ctx);
    const ropes = new RopeField(ctx, blood);
    const piece = new THREE.Object3D();
    piece.position.set(0, 1.2, 0);
    scene.add(piece);
    piece.updateMatrixWorld(true);

    ropes.hang(piece, new THREE.Vector3(0, 0, 0), piece, 1.0);
    expect(ropes.hangingFrom(piece)).toBe(1);

    // Normal slow movement (0.05 m/frame) stays attached.
    ctx.time.tick(1 / 60);
    piece.position.set(0, 1.2, -0.05);
    piece.updateMatrixWorld(true);
    ropes.update(1 / 60);
    expect(ropes.hangingFrom(piece)).toBe(1);

    // 150 m/s jump (~2.5 m in 1/60 s) tears the hanging rope cleanly loose instead of stretching into a rod.
    ctx.time.tick(1 / 60);
    piece.position.set(0, 1.2, -2.55);
    piece.updateMatrixWorld(true);
    ropes.update(1 / 60);
    expect(ropes.hangingFrom(piece)).toBe(0);
    ropes.clear();
  });

  it('cuts flat-concrete bounce height for 150 m/s flurry pieces to <= 1.5 m while keeping low tumbling skid speed and zero hanging rods', async () => {
    const physics = await Physics.create();
    const scene = new THREE.Scene();
    // Long flat concrete runway at y = 0 (z in [-450, 50]).
    physics.addStaticBox(new THREE.Vector3(0, -0.5, -200), new THREE.Vector3(40, 0.5, 250), null, 'concrete');

    const fx = new Proxy({}, {
      get: (_, name) => (name === 'attachEmitter' ? () => ({ stop() {}, alive: true }) : () => {}),
    }) as Ctx['fx'];
    const ctx = makeCtx({
      physics,
      fx,
      render: {
        scene,
        camera: new THREE.PerspectiveCamera(),
        lights: { flash() {} },
        decals: { add() {}, splat() {}, clear() {} },
      } as unknown as Ctx['render'],
    });
    const gore = createGoreSystem(ctx);
    gore.init();
    physics.flushQueries();
    ctx.gore = gore;

    const rig = humanoidRig('test');
    const dummy = new TestDummy(rig);
    dummy.root.position.set(0, 0, -2.0);
    scene.add(dummy.root);
    dummy.root.updateMatrixWorld(true);
    ctx.time.tick(1 / 60);

    // 150 m/s flat/slightly downward throw so pieces strike the flat concrete runway at ~140 m/s.
    const throwVel = new THREE.Vector3(0, -2.0, -149.8);
    const drawInfo: DamageInfo = {
      amount: 9999,
      type: 'slash',
      point: new THREE.Vector3(0, 1.05, -2.0),
      dir: new THREE.Vector3(1, 0, 0),
      force: 0,
      source: 'sword',
      flurrySlice: {
        maxCuts: KNEE_FLURRY_MAX_CUTS,
        carryVelocity: throwVel.clone(),
        pushRange: [KNEE_FLURRY_PUSH_MIN, KNEE_FLURRY_PUSH_MAX],
        tumbleRange: [KNEE_FLURRY_TUMBLE_MIN, KNEE_FLURRY_TUMBLE_MAX],
        popRange: [KNEE_FLURRY_POP_MIN, KNEE_FLURRY_POP_MAX],
        trailSeconds: KNEE_FLURRY_TRAIL_S,
      },
    };
    // Waist cut triggers gut-spill plan in normal cuts; high-speed flurry must strip hangRopes.
    gore.slice(dummy, new THREE.Vector3(0, 1.05, -2.0), new THREE.Vector3(0.05, 0.99, 0).normalize(), drawInfo);
    const handle = gore.lastHeldSlice();
    expect(handle).not.toBeNull();

    const extraPlanes = [
      { pt: new THREE.Vector3(0, 1.35, -2.0), n: new THREE.Vector3(-0.35, 0.93, 0.1).normalize() },
      { pt: new THREE.Vector3(0, 0.85, -2.0), n: new THREE.Vector3(0.45, 0.89, -0.08).normalize() },
      { pt: new THREE.Vector3(0, 1.20, -2.0), n: new THREE.Vector3(0.85, 0.50, 0.15).normalize() },
    ];
    for (const p of extraPlanes) {
      gore.addSliceCut(handle, p.pt, p.n, {
        amount: 9999,
        type: 'slash',
        point: p.pt,
        dir: new THREE.Vector3(1, 0, 0),
        force: 0,
        source: 'sword',
      });
    }

    expect(gore.releaseHeldSlice(handle)).toBe(true);
    const halves = (gore as unknown as {
      sliced: {
        halves: {
          mesh: THREE.Mesh;
          body: { linvel(): { x: number; y: number; z: number }; translation(): { x: number; y: number; z: number } } | null;
          sinking: number;
        }[];
      };
    }).sliced.halves.filter(h => h.sinking < 0);

    // Zero hanging gut ropes attached to any 150 m/s flurry piece.
    for (const half of halves) {
      expect(gore.ropes.hangingFrom(half.mesh)).toBe(0);
    }

    const hit = new Map<object, { hitAt: number; maxYAfter: number; postHitHorizSpeed: number }>();
    let maxBounceY = 0;
    let maxSkidHoriz = 0;

    for (let step = 0; step < 120; step++) {
      ctx.time.tick(1 / 60);
      physics.step(1 / 60);
      gore.update();
      for (const half of halves) {
        if (!half.body) continue;
        const p = half.body.translation();
        const v = half.body.linvel();
        let rec = hit.get(half);
        if (!rec && step >= 2 && p.y <= 0.45) {
          rec = { hitAt: step, maxYAfter: p.y, postHitHorizSpeed: Math.hypot(v.x, v.z) };
          hit.set(half, rec);
          if (rec.postHitHorizSpeed > maxSkidHoriz) maxSkidHoriz = rec.postHitHorizSpeed;
        }
        if (rec) {
          if (p.y > rec.maxYAfter) rec.maxYAfter = p.y;
          if (p.y > maxBounceY) maxBounceY = p.y;
        }
      }
    }

    expect(hit.size).toBeGreaterThanOrEqual(4);
    expect(maxBounceY).toBeLessThanOrEqual(1.5);
    expect(maxSkidHoriz).toBeGreaterThan(60);
    gore.clear();
  });

  it('despawns only the knee-contact blood/dust particles on F press while preserving unrelated FX, floor stains, and the no-F path', () => {
    const makeFxCore = () => {
      const decals: string[] = [];
      const time = { elapsed: 10, playerElapsed: 10, paused: false, realDt: 1 / 60, slowmo: 0.01, dt: 1 / 6000, scale: 0.01 };
      const fxCtx = {
        time,
        physics: {
          raycastInto: (
            origin: THREE.Vector3,
            _dir: THREE.Vector3,
            maxDist: number,
            _mask: number,
            out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number },
          ) => {
            if (origin.y < 0 || origin.y > maxDist) return false;
            out.point.set(origin.x, 0, origin.z);
            out.normal.set(0, 1, 0);
            out.distance = origin.y;
            return true;
          },
        },
        render: {
          scene: new THREE.Scene(),
          viewScene: new THREE.Scene(),
          camera: new THREE.PerspectiveCamera(),
          renderer: { domElement: { width: 1280, height: 720 }, info: { programs: [] } },
          materials: { patch: () => {} },
          decals: {
            add: (kind: string) => { decals.push(kind); },
            splat: () => { decals.push('blood'); },
            clear: () => {},
          },
        },
      } as unknown as Ctx;
      const core = new FxCore(fxCtx);
      return { core, time, decals };
    };

    // 1. F-press path: knee-contact particles vanish immediately; unrelated particles + floor stains + post-F particles survive.
    {
      const { core, decals } = makeFxCore();
      const h = makeHarness({ startWeapon: 'smg' });
      const fx = h.ctx.fx as unknown as {
        beginImpactCapture?: () => number;
        endImpactCapture?: (t: number) => void;
        despawnImpactCapture?: (t: number) => number;
        fadeImpactRings?: (t: number, d: number) => number;
      };
      fx.beginImpactCapture = () => core.beginImpactCapture();
      fx.endImpactCapture = t => core.endImpactCapture(t);
      fx.despawnImpactCapture = t => core.despawnImpactCapture(t);
      fx.fadeImpactRings = (t, d) => core.fadeImpactRings(t, d);

      // Unrelated blood puff & dust elsewhere in the scene BEFORE the knee hits.
      const unrelatedPos = new THREE.Vector3(6, 1.2, -5);
      const dir = new THREE.Vector3(0, 0.05, -1).normalize();
      bloodPuff(core, unrelatedPos, dir, 0.8, 1.0, 'blowout');
      const budget = makeKickBurstBudget();
      kickBurst(core, unrelatedPos, dir, 22, budget);
      core.syncFrame();

      const unrelatedBloodNow = core.blood.ring.countLive(core.bloodNow);
      const unrelatedBloodTotal = core.blood.ring.highCount;
      const unrelatedSmokeNow = core.smoke.ring.countLive(core.now);
      const unrelatedSmokeTotal = core.smoke.ring.highCount;
      const unrelatedChipsNow = core.chips.countLive(core.now);
      const unrelatedRealWavesNow = core.realWaves.ring.countLive(core.realNow);
      expect(unrelatedBloodNow).toBeGreaterThan(0);
      expect(unrelatedSmokeNow).toBeGreaterThan(0);
      expect(unrelatedChipsNow).toBeGreaterThan(0);

      // Knee contact bracket: emits knee blowout puff, bloodHit (books floor stains), and kickBurst dust/chips + held shock ring.
      const kneePos = new THREE.Vector3(0, 1.25, -2.5);
      const tag = core.beginImpactCapture();
      bloodPuff(core, kneePos, dir, 1, 1.1, 'blowout');
      bloodHit(core, kneePos, dir, 1.6);
      kickBurst(core, kneePos, dir, 150, budget);
      core.endImpactCapture(tag);
      core.syncFrame();

      expect(core.blood.ring.countLive(core.bloodNow)).toBeGreaterThan(unrelatedBloodNow);
      expect(core.smoke.ring.countLive(core.now)).toBeGreaterThan(unrelatedSmokeNow);
      expect(core.chips.countLive(core.now)).toBeGreaterThan(unrelatedChipsNow);
      expect(core.realWaves.ring.countLive(core.realNow)).toBe(unrelatedRealWavesNow + 1);
      expect(core.realShimmer.wake.countLive(core.realNow)).toBe(unrelatedRealWavesNow + 1);

      const e = makeEnemy(true);
      h.enemiesList.push(e);
      const kicker = (h.weapons as unknown as {
        kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number, tag?: number) => void };
      }).kicker;
      kicker.kneeBeat.onContact();
      kicker.onFlyingKneeContact?.(e, dir, 150, tag);

      // Press F -> blink + surgical despawn of ONLY the knee contact's tagged particles; shock ring + refraction hoop stay alive and fade over 0.3 s.
      h.press('melee');
      h.step(1 / 60);
      core.syncFrame();

      expect(h.weapons.kneeFlurry.active).toBe(true);
      expect(core.blood.ring.countLive(core.bloodNow)).toBe(unrelatedBloodNow);
      expect(core.smoke.ring.countLive(core.now)).toBe(unrelatedSmokeNow);
      expect(core.chips.countLive(core.now)).toBe(unrelatedChipsNow);
      // Shock hairline & refraction hoop are STILL alive right on arrival after the blink, then fade out within 0.35 s real time.
      expect(core.realWaves.ring.countLive(core.realNow)).toBe(unrelatedRealWavesNow + 1);
      expect(core.realShimmer.wake.countLive(core.realNow)).toBe(unrelatedRealWavesNow + 1);
      for (let i = 0; i < 21; i++) core.syncFrame(); // +0.35 s real time (21 * 1/60)
      expect(core.realWaves.ring.countLive(core.realNow)).toBe(unrelatedRealWavesNow);
      expect(core.realShimmer.wake.countLive(core.realNow)).toBe(unrelatedRealWavesNow);

      // Even after advancing past staggered future birth times, zero knee-contact particles reappear.
      const bloodCheckTime = core.bloodNow + 0.08;
      const smokeCheckTime = core.now + 0.08;
      // Count slots above the unrelated prefix that would be alive at the staggered future time.
      let kneeBloodLater = 0;
      for (let i = unrelatedBloodTotal; i < core.blood.ring.highCount; i++) {
        const o = i * core.blood.ring.stride;
        const age = bloodCheckTime - core.blood.ring.data[o + core.blood.ring.birthAt]!;
        if (age >= 0 && age < core.blood.ring.data[o + core.blood.ring.lifeAt]!) kneeBloodLater++;
      }
      let kneeSmokeLater = 0;
      for (let i = unrelatedSmokeTotal; i < core.smoke.ring.highCount; i++) {
        const o = i * core.smoke.ring.stride;
        const age = smokeCheckTime - core.smoke.ring.data[o + core.smoke.ring.birthAt]!;
        if (age >= 0 && age < core.smoke.ring.data[o + core.smoke.ring.lifeAt]!) kneeSmokeLater++;
      }
      expect(kneeBloodLater).toBe(0);
      expect(kneeSmokeLater).toBe(0);

      // Floor stains booked during the knee contact are preserved and stamp decals when their drops land.
      core.bloodNow += 2.0;
      core.runStains();
      expect(decals.length).toBeGreaterThan(0);

      // Post-F flurry blood spawned after despawn is untagged and survives untouched.
      const beforeSlashBlood = core.blood.ring.countLive(core.bloodNow);
      bloodHit(core, kneePos, dir, 1.2);
      core.syncFrame();
      expect(core.blood.ring.countLive(core.bloodNow)).toBeGreaterThan(beforeSlashBlood);
    }

    // 2. No-F path: letting the knee beat expire without pressing F leaves all knee-contact particles intact and lets the ring & hoop fade naturally at 1.5 s.
    {
      const { core } = makeFxCore();
      const h = makeHarness({ startWeapon: 'smg' });
      let despawnCalls = 0;
      let fadeCalls = 0;
      const fx = h.ctx.fx as unknown as {
        despawnImpactCapture?: (t: number) => number;
        fadeImpactRings?: (t: number, d: number) => number;
      };
      fx.despawnImpactCapture = t => {
        despawnCalls++;
        return core.despawnImpactCapture(t);
      };
      fx.fadeImpactRings = (t, d) => {
        fadeCalls++;
        return core.fadeImpactRings(t, d);
      };

      const kneePos = new THREE.Vector3(0, 1.25, -2.5);
      const dir = new THREE.Vector3(0, 0.05, -1).normalize();
      const tag = core.beginImpactCapture();
      bloodPuff(core, kneePos, dir, 1, 1.1, 'blowout');
      kickBurst(core, kneePos, dir, 150, makeKickBurstBudget());
      core.endImpactCapture(tag);
      core.syncFrame();

      const bloodCount = core.blood.ring.countLive(core.bloodNow);
      const smokeCount = core.smoke.ring.countLive(core.now);
      expect(bloodCount).toBeGreaterThan(0);
      expect(smokeCount).toBeGreaterThan(0);
      expect(core.realWaves.ring.countLive(core.realNow)).toBe(1);
      expect(core.realShimmer.wake.countLive(core.realNow)).toBe(1);

      const e = makeEnemy(true);
      h.enemiesList.push(e);
      const kicker = (h.weapons as unknown as {
        kicker: { kneeBeat: KneeBeat; onFlyingKneeContact?: (e: EnemyInstance, d: THREE.Vector3, s: number, tag?: number) => void };
      }).kicker;
      kicker.kneeBeat.onContact();
      kicker.onFlyingKneeContact?.(e, dir, 150, tag);

      // Let the prompt expire without pressing F (~0.85 s real time: ring & refraction hoop are still alive on their 1.5 s hold).
      for (let i = 0; i < 51; i++) {
        h.step(1 / 60);
        core.syncFrame();
      }
      expect(h.weapons.kneeFlurry.phase).toBe('idle');
      expect(despawnCalls).toBe(0);
      expect(fadeCalls).toBe(0);
      expect(core.blood.ring.countLive(core.bloodNow)).toBeGreaterThanOrEqual(bloodCount);
      expect(core.smoke.ring.countLive(core.now)).toBeGreaterThanOrEqual(smokeCount);
      expect(core.realWaves.ring.countLive(core.realNow)).toBe(1);
      expect(core.realShimmer.wake.countLive(core.realNow)).toBe(1);

      // Finish the rest of the 1.5 s beat: ring & hoop fade out on their own.
      for (let i = 0; i < 45; i++) core.syncFrame();
      expect(core.realWaves.ring.countLive(core.realNow)).toBe(0);
      expect(core.realShimmer.wake.countLive(core.realNow)).toBe(0);
    }
  });
});


