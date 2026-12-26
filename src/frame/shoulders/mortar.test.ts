/**
 * Tests for the Mortar Rack shoulder weapon (`shoulders/mortar.ts`): six-shell barrages, six a rack, 6.5 s reload, mark and
 * round fixed at release, barrages cut short, HE / WP / Cluster, 25–180 m range clamping, 2.5 s flight time at 100 m, the
 * pools at their worst, and the one co-op note a barrage sends.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Ctx, RayHit } from '../../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../../core/gameplay';
import type { Ac130Rounds } from '../../progression/callins/ac130Rounds';
import type { GunnerWeapon } from '../../vehicles/hud';
import type { Sight } from '../arms/types';
import { activeBombletCount, clearBomblets, updateBomblets } from '../bomblets';
import {
  activeMortarShellCount,
  activeWpPatchCount,
  clearMortarWorld,
  MAX_MORTAR_SHELLS,
  MORTAR_PLUGIN,
  MORTAR_REACH,
  MORTAR_ROUNDS,
  MORTAR_TUNING,
  mortarFlightTime,
  MortarRack,
  MortarShoulder,
  mortarTargetPoint,
  updateMortarWorld,
} from './mortar';
import type { ShoulderUpdateContext } from './types';

const DT = 1 / 60;

interface RecordedBlast {
  at: THREE.Vector3;
  time: number;
  spec: ExplosionSpec;
}

interface MortarHarness {
  ctx: Ctx;
  blasts: RecordedBlast[];
  sounds: string[];
  napalmCalls: { at: THREE.Vector3; radius: number; heat: number }[];
  smokes: { at: THREE.Vector3; color: THREE.ColorRepresentation | undefined }[];
  burned: { uid: number; seconds: number }[];
  news: { kind: string; values: number[] }[];
  preStep: Set<(dt: number) => void>;
  now: { t: number };
}

function makeHarness(opts: {
  groundY?: number;
  enemies?: EnemyInstance[];
  withPreStep?: boolean;
} = {}): MortarHarness {
  const blasts: RecordedBlast[] = [];
  const sounds: string[] = [];
  const napalmCalls: { at: THREE.Vector3; radius: number; heat: number }[] = [];
  const smokes: { at: THREE.Vector3; color: THREE.ColorRepresentation | undefined }[] = [];
  const burned: { uid: number; seconds: number }[] = [];
  const news: { kind: string; values: number[] }[] = [];
  const preStep = new Set<(dt: number) => void>();
  const now = { t: 0 };
  const groundY = opts.groundY ?? 0;
  const enemies = opts.enemies ?? [];

  const raycast = (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null => {
    if (dir.y < -1e-5) {
      const t = (groundY - origin.y) / dir.y;
      if (t >= 0 && t <= maxDist) {
        return {
          point: new THREE.Vector3().copy(origin).addScaledVector(dir, t),
          normal: new THREE.Vector3(0, 1, 0),
          distance: t,
          surface: 'dirt',
          collider: null,
        };
      }
    }
    return null;
  };

  const ctx = {
    audio: { play: (id: string) => sounds.push(id) },
    camera: { addTrauma: () => undefined },
    fx: {
      ring: () => undefined,
      smoke: (at: THREE.Vector3, color?: THREE.ColorRepresentation) => smokes.push({ at: at.clone(), color }),
      sparks: () => undefined,
      chips: () => undefined,
      embers: () => undefined,
      napalm: (at: THREE.Vector3, _n: THREE.Vector3, radius: number, heat: number) => {
        napalmCalls.push({ at: at.clone(), radius, heat });
      },
    },
    combat: {
      explode: (at: THREE.Vector3, spec: ExplosionSpec) => {
        blasts.push({ at: at.clone(), time: now.t, spec: { ...spec } });
      },
    },
    enemies: {
      alive: enemies,
      query: (center: THREE.Vector3, radius: number, out: EnemyInstance[]) => {
        out.length = 0;
        for (const e of enemies) {
          if (e.alive && e.position.distanceTo(center) <= radius) out.push(e);
        }
        return out.length;
      },
      afflict: (e: EnemyInstance, kind: string, seconds: number) => {
        if (kind === 'burn') burned.push({ uid: e.uid, seconds });
      },
    },
    physics: {
      raycast,
      radialImpulse: () => undefined,
      ...(opts.withPreStep ? { preStep } : {}),
    },
    world: {
      nav: { groundHeight: () => groundY },
    },
    render: {
      lights: { flash: () => undefined },
      decals: { add: () => undefined },
    },
  } as unknown as Ctx;

  return { ctx, blasts, sounds, napalmCalls, smokes, burned, news, preStep, now };
}

function makeEnemy(uid: number, x: number, y: number, z: number): EnemyInstance {
  return {
    uid,
    alive: true,
    position: new THREE.Vector3(x, y, z),
    center: new THREE.Vector3(x, y + 1, z),
  } as unknown as EnemyInstance;
}

function makeSight(x: number, y: number, z: number, range = 100): Sight {
  const viewPos = new THREE.Vector3(0, 5, 0);
  const point = new THREE.Vector3(x, y, z);
  const aim = point.clone().sub(viewPos).normalize();
  return {
    view: { position: viewPos } as Sight['view'],
    aim,
    point,
    range,
  };
}

function makeShoulderUpdate(
  h: MortarHarness,
  sight: Sight,
  overrides: Partial<ShoulderUpdateContext> = {},
): ShoulderUpdateContext {
  return {
    ctx: h.ctx,
    rounds: {} as Ac130Rounds,
    slot: 0,
    keyLabel: 'G',
    cycleKeyLabel: '3',
    sight,
    mountPos: out => out.set(1, 5, 0),
    feet: new THREE.Vector3(0, 0, 0),
    torsoYaw: 0,
    held: false,
    pressed: false,
    cyclePressed: false,
    online: true,
    gatherTargets: () => [],
    onMissile: null,
    onNews: (kind, values) => h.news.push({ kind, values }),
    popFreeFlares: () => undefined,
    ...overrides,
  };
}

/** Hold for a frame, let go: one barrage ordered, its first shell away. */
function release(h: MortarHarness, mortar: MortarShoulder, sight: Sight): void {
  mortar.update(DT, makeShoulderUpdate(h, sight, { held: true, pressed: true }));
  mortar.update(DT, makeShoulderUpdate(h, sight));
}

function run(h: MortarHarness, mortar: MortarShoulder, seconds: number, sight = makeSight(0, 0, -100, 100), over: Partial<ShoulderUpdateContext> = {}): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    h.now.t += DT;
    mortar.update(DT, makeShoulderUpdate(h, sight, over));
  }
}

/** Another player's screen: the shells fly on the physics hook alone. */
function hooks(h: MortarHarness, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    h.now.t += DT;
    for (const hook of [...h.preStep]) hook(DT);
  }
}

afterEach(() => {
  clearMortarWorld();
  clearBomblets();
});

describe('MortarRack clock, cycling, range, and flight time', () => {
  it('fires 6 barrages of 6 shells 0.09 s apart, and reloads 6.5 s after the last shell has left', () => {
    const rack = new MortarRack();
    const step = 0.01;
    let clock = 0;
    let lastShell = 0;
    for (let barrage = 0; barrage < 6; barrage++) {
      expect(rack.ammo).toBe(6 - barrage);
      rack.update(0, true);
      expect(rack.aiming).toBe(true);
      expect(rack.update(0, false)).toBe(true);
      const left = [clock];
      expect(rack.due).toBe(1);
      while (rack.pending > 0) {
        // Another tap while shells are still leaving orders nothing.
        rack.update(0, true);
        expect(rack.update(0, false)).toBe(false);
        expect(rack.reloading).toBe(-1);
        rack.update(step, false);
        clock += step;
        for (let i = 0; i < rack.due; i++) left.push(clock);
      }
      expect(left).toHaveLength(MORTAR_TUNING.barrage);
      for (let i = 1; i < 6; i++) expect(left[i]! - left[i - 1]!).toBeCloseTo(MORTAR_TUNING.gap, 5);
      lastShell = clock;
      if (barrage < 5) for (let t = 0; t < MORTAR_TUNING.cadence + step; t += step) { rack.update(step, false); clock += step; }
    }
    expect(rack.ammo).toBe(0);
    expect(rack.reloading).toBe(MORTAR_TUNING.reload);
    while (rack.reloading >= 0) { rack.update(step, false); clock += step; }
    expect(clock - lastShell).toBeCloseTo(6.5, 1);
    expect(rack.ammo).toBe(6);
  });

  it('loses no shell on a slow frame', () => {
    const rack = new MortarRack();
    rack.update(0.2, true);
    rack.update(0.2, false);
    let shells = rack.due;
    for (let i = 0; i < 4; i++) { rack.update(0.2, false); shells += rack.due; }
    expect(shells).toBe(6);
  });

  it('cycles HE -> WP -> CLUSTER -> HE on cyclePressed and formats HUD rows', () => {
    const h = makeHarness();
    const mortar = new MortarShoulder(h.ctx);
    expect(mortar.hasCycle).toBe(true);

    const row: GunnerWeapon = { name: '', ammo: 0, max: 0, reload: -1 };
    const sight = makeSight(0, 0, -100, 100);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      mortar.fillRow(row, 'G', '3', true);
      seen.push(row.name);
      mortar.update(DT, makeShoulderUpdate(h, sight, { cyclePressed: true }));
    }
    expect(seen).toEqual([
      'G MORTAR HE // 3',
      'G MORTAR WP // 3',
      'G MORTAR CLUSTER // 3',
      'G MORTAR HE // 3',
    ]);
    expect(MORTAR_ROUNDS).toEqual(['HE', 'WP', 'CLUSTER']);

    mortar.fillRow(row, 'G', '3', false);
    expect(row.name).toBe('G MORTAR // OFFLINE');
    expect(row.ammo).toBe(0);
  });

  it('clamps target range to 25–180 m and scales flight time (~2.5 s at 100 m, clamped 1.2..4.0 s)', () => {
    const h = makeHarness({ groundY: 2 });
    const feet = new THREE.Vector3(0, 2, 0);
    const out = new THREE.Vector3();

    // Too close (10 m) -> clamped to 25 m.
    const nearRange = mortarTargetPoint(h.ctx, feet, makeSight(0, 2, -10, 10), out);
    expect(nearRange).toBe(25);
    expect(out.z).toBeCloseTo(-25, 2);
    expect(out.y).toBeCloseTo(2, 2);

    // Mid range (100 m) -> exact 100 m.
    const midRange = mortarTargetPoint(h.ctx, feet, makeSight(0, 2, -100, 100), out);
    expect(midRange).toBeCloseTo(100, 2);
    expect(out.z).toBeCloseTo(-100, 2);

    // Too far (260 m) -> clamped to 180 m.
    const farRange = mortarTargetPoint(h.ctx, feet, makeSight(0, 2, -260, 260), out);
    expect(farRange).toBe(180);
    expect(out.z).toBeCloseTo(-180, 2);

    // Flight time checks.
    expect(mortarFlightTime(100)).toBeCloseTo(2.5, 3);
    expect(mortarFlightTime(0)).toBeGreaterThanOrEqual(1.2);
    expect(mortarFlightTime(25)).toBeGreaterThanOrEqual(1.2);
    expect(mortarFlightTime(500)).toBeLessThanOrEqual(4.0);
  });
});

describe('Mortar Rack munitions (HE, WP, Cluster) and co-op', () => {
  it('HE barrage: six 260-damage blasts one after another, the first on the mark 2.5 s after release at 100 m', () => {
    const h = makeHarness({ groundY: 0 });
    const mortar = new MortarShoulder(h.ctx);
    const sight = makeSight(0, 0, -100, 100);

    // Hold to aim landing circle, then release to fire HE.
    mortar.update(DT, makeShoulderUpdate(h, sight, { held: true, pressed: true }));
    mortar.update(DT, makeShoulderUpdate(h, sight, { held: false }));

    expect(activeMortarShellCount(h.ctx)).toBe(1);
    expect(h.news.length).toBe(1);
    expect(h.news[0]!.kind).toBe('mortar');
    expect(h.news[0]!.values[0]).toBe(0); // HE index
    expect(h.news[0]!.values[3]).toBeCloseTo(-100, 1);
    expect(h.news[0]!.values[4]).toBeCloseTo(2.5, 2);
    expect(h.news[0]!.values.slice(5, 8)).toEqual([1, 5, 0]);

    // Step 2.0 s: in flight, descending whistle triggered, not landed yet.
    for (let i = 0; i < Math.round(2.0 / DT); i++) {
      h.now.t += DT;
      mortar.update(DT, makeShoulderUpdate(h, sight));
    }
    expect(h.sounds).toContain('missile_incoming');
    expect(h.blasts.length).toBe(0);

    run(h, mortar, 1.2);
    expect(activeMortarShellCount(h.ctx)).toBe(0);
    expect(h.news.length).toBe(1);
    expect(h.sounds.filter(s => s === 'mgl_shot')).toHaveLength(6);
    expect(h.blasts).toHaveLength(6);
    const off = h.blasts.map(b => Math.hypot(b.at.x, b.at.z + 100));
    expect(off[0]).toBeCloseTo(0, 5);
    for (let i = 0; i < 6; i++) {
      expect(h.blasts[i]!.spec).toMatchObject({ kind: 'shell', radius: 6, damage: 260 });
      expect(off[i]! + 6).toBeLessThanOrEqual(MORTAR_REACH[0]!);
      if (i > 0) {
        expect(off[i]).toBeGreaterThan(2);
        expect(h.blasts[i]!.time - h.blasts[i - 1]!.time).toBeCloseTo(MORTAR_TUNING.gap, 1);
      }
    }
  });

  it('keeps the mark and the round of the release, whatever the pilot does next', () => {
    const h = makeHarness();
    const mortar = new MortarShoulder(h.ctx);
    release(h, mortar, makeSight(0, 0, -100, 100));
    // Straight after: another round, and the key held on a mark 100 m away.
    mortar.update(DT, makeShoulderUpdate(h, makeSight(100, 0, 0, 100), { cyclePressed: true, held: true, pressed: true }));
    run(h, mortar, 3.5, makeSight(100, 0, 0, 100), { held: true });
    expect(mortar.clock.round).toBe('WP');
    expect(h.blasts).toHaveLength(6);
    expect(h.blasts.every(b => b.spec.source === 'frame_mortar_he' && Math.hypot(b.at.x, b.at.z + 100) <= 4.001)).toBe(true);
    expect(activeWpPatchCount(h.ctx)).toBe(0);
  });

  it('stops the shells in the tubes when the pilot leaves, the mount is lost or the Frame is reset', () => {
    const stops: Record<string, (h: MortarHarness, m: MortarShoulder) => void> = {
      leaves: (_h, m) => m.silence(),
      'stands empty': (_h, m) => m.idleUpdate(DT),
      'loses the mount': (h, m) => m.update(DT, makeShoulderUpdate(h, makeSight(0, 0, -100, 100), { online: false })),
    };
    for (const [name, stop] of Object.entries(stops)) {
      const h = makeHarness();
      const mortar = new MortarShoulder(h.ctx);
      release(h, mortar, makeSight(0, 0, -100, 100));
      run(h, mortar, 0.2);
      const left = 6 - mortar.clock.pending;
      expect(left, name).toBe(3);
      stop(h, mortar);
      expect(mortar.clock.pending, name).toBe(0);
      expect(mortar.clock.ammo, name).toBe(5);
      for (let i = 0; i < 240; i++) mortar.idleUpdate(DT);
      // What was in the air lands; nothing else leaves. The others are told how many did.
      expect(h.blasts, name).toHaveLength(left);
      expect(h.news.slice(1), name).toEqual([{ kind: 'mortar', values: [-1, h.news[0]!.values[8], left] }]);
    }
    const h = makeHarness();
    const mortar = new MortarShoulder(h.ctx);
    release(h, mortar, makeSight(0, 0, -100, 100));
    mortar.reset();
    for (let i = 0; i < 240; i++) mortar.idleUpdate(DT);
    expect(h.blasts).toHaveLength(0);
    expect(mortar.clock.ammo).toBe(6);
  });

  it('reloads after a last barrage that was cut short', () => {
    const rack = new MortarRack();
    rack.ammo = 1;
    rack.update(0, true);
    rack.update(0, false);
    expect(rack.cut()).toBe(1);
    expect(rack.reloading).toBe(MORTAR_TUNING.reload);
  });

  it('holds every shell and bomblet of racks fired back to back at full range, none recycled', () => {
    const h = makeHarness({ withPreStep: true });
    const racks = [0, 1, 2].map(() => new MortarShoulder(h.ctx));
    const far = makeSight(0, 0, -180, 180);
    for (const m of racks) m.clock.roundIndex = 2;
    let most = 0;
    let fired = 0;
    for (let i = 0; i < 12 / DT; i++) {
      h.now.t += DT;
      for (const hook of [...h.preStep]) hook(DT);
      for (const m of racks) {
        // The trigger as fast as the rack allows, for one full rack.
        const empty = m.clock.reloading >= 0 || i > 6 / DT;
        m.update(DT, makeShoulderUpdate(h, far, { held: !empty && !m.clock.aiming && m.clock.ready }));
        fired += m.clock.due;
      }
      most = Math.max(most, activeMortarShellCount(h.ctx));
    }
    expect(fired).toBe(3 * 36);
    expect(most).toBeGreaterThan(80);
    expect(most).toBeLessThan(MAX_MORTAR_SHELLS);
    expect(h.blasts).toHaveLength(3 * 36 * 24);
  });

  it('WP barrage: one burning patch, 9 m growing to at most 13 m, for 14 s, that ignites enemies inside', () => {
    const inside = makeEnemy(1, 3, 0, -96);   // ~5 m from the mark: inside
    const outside = makeEnemy(2, 15, 0, -100); // 15 m away: outside
    const h = makeHarness({ groundY: 0, enemies: [inside, outside] });
    const mortar = new MortarShoulder(h.ctx);
    const sight = makeSight(0, 0, -100, 100);

    // Cycle to WP (index 1), hold, release.
    mortar.update(DT, makeShoulderUpdate(h, sight, { cyclePressed: true }));
    expect(mortar.clock.round).toBe('WP');
    mortar.update(DT, makeShoulderUpdate(h, sight, { held: true, pressed: true }));
    mortar.update(DT, makeShoulderUpdate(h, sight, { held: false }));

    // Step 3.1 s: all six shells are down.
    for (let i = 0; i < Math.round(3.1 / DT); i++) {
      h.now.t += DT;
      mortar.update(DT, makeShoulderUpdate(h, sight));
    }
    expect(activeWpPatchCount(h.ctx)).toBe(1);

    // Step 1.0 s of burning: napalm FX called with radius 9, white smoke emitted, inside enemy burned, outside spared.
    for (let i = 0; i < Math.round(1.0 / DT); i++) {
      h.now.t += DT;
      mortar.update(DT, makeShoulderUpdate(h, sight));
    }
    expect(h.napalmCalls.length).toBeGreaterThan(10);
    expect(h.napalmCalls[0]!.radius).toBe(9);
    const widest = h.napalmCalls[h.napalmCalls.length - 1]!.radius;
    expect(widest).toBeGreaterThan(11);
    expect(widest).toBeLessThanOrEqual(MORTAR_REACH[1]!);
    expect(h.blasts.map(b => b.spec.damage)).toEqual([90, 90, 90, 90, 90, 90]);
    expect(h.smokes.some(s => s.color === 0xf4f6f8)).toBe(true);
    expect(h.burned.some(b => b.uid === 1)).toBe(true);
    expect(h.burned.some(b => b.uid === 2)).toBe(false);
    // What it burns him with is white phosphorus (enemies/phosphorus.ts): its own burn, not napalm's.
    expect(inside.burnKind).toBe('wp');
    expect(outside.burnKind).toBeUndefined();

    // Step another 13.5 s (total > 14 s): WP patch expires cleanly.
    for (let i = 0; i < Math.round(13.5 / DT); i++) {
      h.now.t += DT;
      mortar.update(DT, makeShoulderUpdate(h, sight));
    }
    expect(activeWpPatchCount(h.ctx)).toBe(0);
  });

  it('Cluster barrage: six airbursts, 144 bomblets, all inside the circle', () => {
    const h = makeHarness({ groundY: 0 });
    const mortar = new MortarShoulder(h.ctx);
    mortar.clock.roundIndex = 2;
    release(h, mortar, makeSight(0, 0, -100, 100));
    run(h, mortar, 5);
    expect(activeMortarShellCount(h.ctx)).toBe(0);
    expect(activeBombletCount(h.ctx)).toBe(0);
    expect(h.blasts).toHaveLength(144);
    expect(h.blasts.every(b => b.spec.radius === 2.4 && b.spec.damage === 70 && b.spec.source === 'frame_mortar_cluster')).toBe(true);
    // On the ground or in the hop off it, not in the air over everyone.
    expect(h.blasts.filter(b => b.at.y > 2.1)).toHaveLength(0);
    const off = h.blasts.map(b => Math.hypot(b.at.x, b.at.z + 100)).sort((p, q) => p - q);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(MORTAR_REACH[2]!);
    expect(off[off.length - 1]).toBeGreaterThan(9);
  });

  it("shows a friend's barrage from its one note: the same six places, the same rhythm, and no harm done", () => {
    for (const round of [0, 1, 2]) {
      const mine = makeHarness();
      const mortar = new MortarShoulder(mine.ctx);
      mortar.clock.roundIndex = round;
      release(mine, mortar, makeSight(0, 0, -100, 100));
      run(mine, mortar, 5);
      expect(mine.news).toHaveLength(1);

      const enemy = makeEnemy(7, 0, 0, -100);
      const theirs = makeHarness({ enemies: [enemy], withPreStep: true });
      const heard = (id: string) => theirs.sounds.filter(s => s === id).length;
      MORTAR_PLUGIN.remoteNews?.(theirs.ctx, 'mortar', mine.news[0]!.values);
      expect(heard('mgl_shot')).toBe(1);
      hooks(theirs, 5);
      expect(heard('mgl_shot')).toBe(6);
      expect(theirs.blasts).toHaveLength(mine.blasts.length);
      expect(theirs.blasts.every(b => b.spec.cosmetic === true)).toBe(true);
      expect(theirs.burned).toHaveLength(0);
      if (round === 2) continue;
      for (let i = 0; i < 6; i++) {
        expect(theirs.blasts[i]!.at.distanceTo(mine.blasts[i]!.at)).toBeLessThan(1e-6);
        expect(Math.abs(theirs.blasts[i]!.time - mine.blasts[i]!.time)).toBeLessThan(0.05);
      }
      expect(activeWpPatchCount(theirs.ctx)).toBe(round);
    }
  });

  it("flies only the shells that left when a friend's barrage was cut short", () => {
    const h = makeHarness({ withPreStep: true });
    MORTAR_PLUGIN.remoteNews?.(h.ctx, 'mortar', [0, 0, 0, -60, 1.9, 0, 5, 0, 4242]);
    hooks(h, 0.3);
    MORTAR_PLUGIN.remoteNews?.(h.ctx, 'mortar', [-1, 4242, 2]);
    expect(activeMortarShellCount(h.ctx)).toBe(2);
    hooks(h, 3);
    expect(h.blasts).toHaveLength(2);
    // Nothing left to do: off the physics hook.
    expect(h.preStep.size).toBe(0);
    updateMortarWorld(DT, h.ctx);
    updateBomblets(DT, h.ctx);
  });
});
