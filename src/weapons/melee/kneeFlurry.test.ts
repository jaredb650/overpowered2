import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { AudioSystem, Ctx, DamageInfo, GoreSystem, HeldSliceTarget, PlayOptions } from '../../core/contracts';
import type { EnemyInstance, WeaponId } from '../../core/gameplay';
import { SliceTuning } from '../../gore/sliced';
import { applyFlags, loadSettings } from '../../lab/settings';
import { makeCtx } from '../../sandbox/harness';
import { Combat } from '../Combat';
import { Weapons } from '../Weapons';
import { MELEE } from './data';
import { DRAW_SLASH_DURATION, DRAW_SLASH_IMPACT } from './katanaSheath';
import { KNEE_HOLD_S, KNEE_SLOW_SCALE, KneeBeat } from './kneeBeat';
import { FlurryStainBudget } from '../../fx/flurryStains';
import {
  FLURRY_SPEED,
  FLURRY_SPEED_MAX,
  FLURRY_SPEED_MIN,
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
} from './kneeFlurry';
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
  coop?: boolean;
  timeGate?: boolean;
  meleeKey?: string;
  ragVel?: THREE.Vector3;
  ownsSword?: boolean;
  startWeapon?: WeaponId;
} = {}) {
  const plays: PlayRec[] = [];
  const prompts: { text: string; color?: string; cleared: boolean }[] = [];
  const helds: MockHeld[] = [];
  const puffs: PuffRec[] = [];
  const mists: { pos: THREE.Vector3; radius?: number }[] = [];
  const sprays: { pos: THREE.Vector3; count?: number }[] = [];
  let nextHandleId = 1;
  const ragVel = opts.ragVel ?? new THREE.Vector3(0, 1.4, -22);
  let cancelKickCalls = 0;
  let lastEquip: { id: WeaponId; draw: number } | null = null;

  const pressedSet = new Set<string>();
  const downSet = new Set<string>();

  const audio: Partial<AudioSystem> = {
    play: (id: string, options: PlayOptions = {}) => {
      plays.push({ id, options });
    },
    clock: () => 0,
    playTracked: (id: string, options: PlayOptions = {}) => {
      plays.push({ id, options });
      return { startedAt: 0, stop: () => {} };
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
      out.set(0, 1.1, -2.0);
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
  };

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
    input: input as unknown as Ctx['input'],
    viewmodel: viewmodel as unknown as Ctx['viewmodel'],
    physics: { raycast: () => null } as unknown as Ctx['physics'],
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
    prompts,
    helds,
    puffs,
    mists,
    sprays,
    enemiesList,
    step,
    press,
    downSet,
    get cancelKickCalls() { return cancelKickCalls; },
    get lastEquip() { return lastEquip; },
  };
}

afterEach(() => {
  KneeFlurryTuning.speed = FLURRY_SPEED;
  KneeFlurryTuning.maxCuts = KNEE_FLURRY_MAX_CUTS;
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
    expect(firstSwingRealT).toBeLessThanOrEqual(expectedSwing * 1.15);
    expect(held.cuts).toBe(2);

    // Stack 7 more swings during the remaining hold window.
    for (let s = 0; s < 7; s++) {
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

  it('caps a flurry at KNEE_FLURRY_STAIN_CAP (140) floor marks and spreads them across the flight path', () => {
    expect(KNEE_FLURRY_DROP_STAIN_RATE).toBe(0.25);
    expect(KNEE_FLURRY_STAIN_SPACING).toBe(0.8);
    expect(KNEE_FLURRY_STAIN_CAP).toBe(140);

    const pieces = 18;
    const budget = new FlurryStainBudget(0, 0, pieces);
    const emitters = Array.from({ length: pieces }, () => budget.registerEmitter());

    // Simulate 18 pieces flying 38 m downrange, stepping every 0.8 m with heavy airborne drop emission
    // and landing splashes/pools well past the cap.
    for (let dist = 0.5; dist <= 38; dist += KNEE_FLURRY_STAIN_SPACING) {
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

    // Marks are distributed across ALL 5 distance bands (not all consumed in the first 5 m).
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
    const bandDistances = [2, 8, 14, 21, 30];
    for (let i = 0; i < 80; i++) {
      const z = -bandDistances[i % bandDistances.length]!;
      if (budget.tryBookDrop(0, z)) booked++;
    }
    expect(budget.dropsSeen).toBe(80);
    expect(booked).toBe(20);
    expect(booked / budget.dropsSeen).toBeCloseTo(KNEE_FLURRY_DROP_STAIN_RATE, 6);
  });
});
