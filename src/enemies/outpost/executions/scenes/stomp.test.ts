/**
 * Animated Head Stomp Execution Scene (`stomp`) + Unified Tap-F Grounded Finisher tests:
 * - Scene contract, timing, framing, bodies (`['floor', 'downed']`), headWhole gate, weight (1.6 floor / 1 downed).
 * - Pool picking: sole automatic finisher on `downed` ragdolls, weighted in pool on `floor`.
 * - Chatter `deathFlags` (`stomped: true`) + real DamageModel head burst (`gore.headshot(..., 'burst')`).
 * - Full real-Outpost runs on both `floor` and `downed` (`goreDown` physics ragdoll):
 *   - Strict 3D look-at activation (level/upward rejected, downward 3D cone accepted).
 *   - Ragdoll preservation: `gore.giveBack`, `setPosture`, `blendFrom`, and ragdoll `position`/`yaw` are NEVER overwritten.
 *   - Boot animation `viewmodel.kick('stomp', KICK_DURATION, variant)` fires at `WINDUP`.
 *   - `stomp_hit`, `bloodHit`, `bloodJet`, shake, kick, `execute_stomp` head kill fire at `KILL`.
 *   - Weapon holster/draw lifecycle and player unpark at `LENGTH`.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KickMove, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { EnemyManager } from '../../../EnemyManager';
import { deathFlags, type DeathFacts } from '../../chatter/kit';
import type { Outpost } from '../../index';
import { Executions, isSound } from '../index';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type PickFacts, type SceneApi } from '../scene';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import { Legs } from '../../../../weapons/viewmodels/legs';
import stomp, { DIST, DRAW, DROP, KICK_DURATION, KILL, LENGTH, WINDUP } from './stomp';

const sounds = new Set(stomp.cues.flatMap((c: Cue) => ('sound' in c && isSound(c.sound) ? [c.sound] : [])));

describe('the stomp scene: contract, times, weight & pool', () => {
  it('passes checkScene and meets choreography timing bounds', () => {
    expect(checkScene(stomp, sounds)).toEqual([]);
    expect(stomp.id).toBe('stomp');
    expect(stomp.bodies).toEqual(['floor', 'downed']);
    expect(stomp.length).toBeCloseTo(LENGTH, 6);
    expect(stomp.killAt).toBeCloseTo(KILL, 6);
    expect(stomp.drawAt).toBeCloseTo(DRAW, 6);
    expect(WINDUP).toBeGreaterThan(0.05);
    expect(WINDUP).toBeLessThan(KILL);
    expect(KILL).toBeLessThan(DRAW);
    expect(DRAW).toBeLessThan(LENGTH);
    expect(KICK_DURATION).toBeGreaterThan(0.5);
    expect(stomp.framing.floor).toEqual({ dist: DIST, aim: 'head', drop: DROP });
    expect(stomp.framing.downed).toEqual({ dist: DIST, aim: 'head', drop: DROP });
  });

  it('requires an intact head and weights 1.6 on floor, 1 on downed', () => {
    const floorF: PickFacts = { body: 'floor', state: 'floor', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper' };
    const downedF: PickFacts = { ...floorF, body: 'downed', state: 'downed' };
    expect(stomp.allowed!(floorF)).toBe(true);
    expect(stomp.allowed!({ ...floorF, headWhole: false })).toBe(false);
    expect(stomp.allowed!(downedF)).toBe(true);
    expect(stomp.allowed!({ ...downedF, headWhole: false })).toBe(false);
    expect(stomp.weight!(floorF)).toBeCloseTo(1.6, 6);
    expect(stomp.weight!(downedF)).toBeCloseTo(1, 6);
  });

  it('is the sole automatic finisher on downed ragdolls and mixes with floorPistol/floorKnife on floor', () => {
    const downedF: PickFacts = { body: 'downed', state: 'downed', headWhole: true, armR: true, armL: true, lane: true, weapon: 'ultramag', type: 'trooper' };
    const downedList = allowedScenes(SCENES, downedF);
    expect(downedList.map(s => s.id)).toEqual(['stomp']);
    expect(pickScene(downedList, downedF, ['stomp'])?.id).toBe('stomp');

    const floorF: PickFacts = { body: 'floor', state: 'floor', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper' };
    const floorList = allowedScenes(SCENES, floorF);
    expect(floorList.map(s => s.id).sort()).toEqual(['floorKnife', 'floorPistol', 'stomp']);
    const counts = new Map<string, number>();
    for (let i = 0; i < 300; i++) {
      const p = pickScene(floorList, floorF, []);
      expect(p).not.toBeNull();
      counts.set(p!.id, (counts.get(p!.id) ?? 0) + 1);
    }
    expect(counts.get('stomp') ?? 0).toBeGreaterThan(80);
    expect(counts.get('floorPistol') ?? 0).toBeGreaterThan(30);
    expect(counts.get('floorKnife') ?? 0).toBeGreaterThan(30);
  });

  it('maps execute_stomp to stomped chatter flag', () => {
    const flags = {} as DeathFacts;
    const hit = deathFlags(
      {
        gibbed: false,
        damage: {
          amount: 200,
          type: 'melee',
          source: 'execute_stomp',
          point: new THREE.Vector3(),
          dir: new THREE.Vector3(0, -1, 0),
          force: 150,
        },
      },
      true,
      flags,
    );
    expect(hit).toBe(true);
    expect(flags.stomped).toBe(true);
  });

  it('plays all four stomps once per shuffle without repeating across shuffles', () => {
    const kick = vi.fn<(move: KickMove, duration: number, variant: number) => void>();
    const api = { ctx: { viewmodel: { kick } } } as unknown as SceneApi;
    for (let i = 0; i < 40; i++) stomp.hooks!.cue!(api, 'windup');
    const variants = kick.mock.calls.map(([, , variant]) => variant);
    expect(variants).toHaveLength(40);
    for (let i = 0; i < variants.length; i += 4) {
      expect(variants.slice(i, i + 4).sort()).toEqual([0, 1, 2, 3]);
      if (i) expect(variants[i]).not.toBe(variants[i - 1]);
    }
  });

  it.each([
    { variant: 0, foot: 'R', name: 'straight' },
    { variant: 1, foot: 'L', name: 'heel drag' },
    { variant: 2, foot: 'R', name: 'side stomp' },
    { variant: 3, foot: 'L', name: 'jump stomp' },
    { variant: 3, foot: 'R', name: 'jump stomp' },
  ])('$name brings the $foot foot to the head at KILL and clears the view', ({ variant, foot }) => {
    const mat = new THREE.MeshStandardMaterial();
    const mats = new Proxy({}, { get: () => mat });
    const legs = new Legs(new Kit(mats as never));
    const first = foot === 'R' ? 3 : 0;
    const thigh = legs.root.children[first]!;
    const shin = legs.root.children[first + 1]!;
    const boot = legs.root.children[first + 2]!;
    const otherBoot = legs.root.children[foot === 'R' ? 2 : 5]!;

    const sampleAt = (u: number) => {
      legs.kick('stomp', KICK_DURATION, variant);
      legs.update(null, 0, KICK_DURATION * u);
      expect(boot.visible).toBe(true);
      expect(otherBoot.visible).toBe(variant === 3);
      const hip = thigh.position.clone();
      const knee = shin.position.clone();
      const ankle = boot.position.clone();
      const sole = new THREE.Vector3(0, -0.112, -0.07).applyQuaternion(boot.quaternion).add(ankle);
      const vT = hip.clone().sub(knee).normalize();
      const vS = ankle.clone().sub(knee).normalize();
      const kneeDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(vT.dot(vS), -1, 1)));
      const thCapDot = knee.clone().sub(hip).normalize().dot(knee.clone().negate().normalize());
      const toe = new THREE.Vector3(0, 0, -1).applyQuaternion(boot.quaternion);
      return { hip, knee, ankle, sole, toe, other: otherBoot.position.clone(), reach: ankle.distanceTo(hip), kneeDeg, thCapDot };
    };

    const tuck = sampleAt(0.12);
    const apex = sampleAt(variant === 1 ? 0.20 : variant === 2 ? 0.22 : 0.29);
    const midSlam = sampleAt(0.35);
    const impact = sampleAt((KILL - WINDUP) / KICK_DURATION);
    const hold = sampleAt(0.52);
    const exit = sampleAt(0.78);

    if (variant === 0) {
      // Original high knee above a centred boot.
      expect(tuck.kneeDeg).toBeLessThan(65);
      expect(apex.reach).toBeLessThan(0.56);
      expect(apex.knee.y / -apex.knee.z).toBeGreaterThan(apex.ankle.y / -apex.ankle.z + 0.15);
      expect(Math.abs(apex.ankle.x)).toBeLessThan(0.03);
      expect(sampleAt(0.85).kneeDeg).toBeLessThan(100);
    } else if (variant === 1) {
      // Low left approach, then pull back across the floor while the heel is still down.
      expect(apex.ankle.x).toBeLessThan(-0.26);
      expect(apex.ankle.y).toBeLessThan(-0.15);
      expect(exit.ankle.x).toBeLessThan(-0.17);
      expect(exit.ankle.z).toBeLessThan(-0.93);
    } else if (variant === 2) {
      // A horizontal boot and the hip off to the right throughout contact.
      expect(apex.ankle.x).toBeGreaterThan(0.32);
      expect(impact.hip.x).toBeGreaterThan(0.45);
      expect(impact.toe.x).toBeLessThan(-0.88);
      expect(hold.toe.x).toBeLessThan(-0.88);
      expect(exit.ankle.x).toBeGreaterThan(0.3);
    } else {
      // Staggered takeoff and recovery, even contact with a gap between the boots.
      expect(Math.abs(tuck.ankle.y - tuck.other.y)).toBeGreaterThan(0.1);
      expect(Math.abs(impact.ankle.x - impact.other.x)).toBeGreaterThan(0.14);
      expect(Math.abs(exit.ankle.y - exit.other.y)).toBeGreaterThan(0.1);
    }

    expect(apex.kneeDeg).toBeLessThan(81);
    expect(midSlam.kneeDeg).toBeGreaterThan(apex.kneeDeg);
    expect(midSlam.kneeDeg).toBeLessThan(impact.kneeDeg - 25);
    expect(impact.kneeDeg).toBeGreaterThan(145);
    expect(impact.kneeDeg - apex.kneeDeg).toBeGreaterThan(75);
    expect(impact.ankle.z).toBeLessThan(apex.ankle.z - 0.28);
    expect(Math.abs(impact.sole.x)).toBeLessThan(variant === 3 ? 0.10 : 0.06);
    expect(Math.abs(impact.sole.y + 0.10)).toBeLessThan(0.05);
    expect(impact.sole.z).toBeLessThan(-1.07);
    expect(hold.kneeDeg).toBeGreaterThan(150);

    // The thigh cap stays hidden. A side stomp exits through the right edge.
    for (const s of [tuck, apex, midSlam, impact, hold, exit]) expect(s.thCapDot).toBeLessThanOrEqual(0);
    const end = sampleAt(0.999);
    if (variant === 2) expect(end.ankle.x).toBeGreaterThan(1);
    else expect(end.ankle.y).toBeLessThan(-0.9);
  });
});

// ---------------------------------------------------------------------------------------------
// Real Outpost integration: both scripted `floor` and physics `downed` (`goreDown`) ragdolls
// ---------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const anim = {
    state: 'idle',
    prone: false,
    posture: 'none',
    flinch: vi.fn(),
    stumble: vi.fn(),
    play: vi.fn(),
    daze: vi.fn(),
    guard: vi.fn(),
    holdWound: vi.fn(),
    getUp: vi.fn(),
    setLocomotion: vi.fn(),
    update: vi.fn(),
    setPosture: vi.fn(),
    scriptPosture: vi.fn(),
    blendFrom: vi.fn(),
    reset: vi.fn(),
    step: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
    setShape: vi.fn(), setPose: vi.fn(),
  } as unknown as CharacterInstance;
}

function game() {
  let goreDowned = false;
  let goreLanded = true;
  let blockLos = false;
  const giveBack = vi.fn(() => true);
  const headshot = vi.fn(() => true);
  const gore = {
    wound: vi.fn(() => false),
    headPellets: vi.fn(() => 1),
    sever: vi.fn(() => null),
    knockdown: vi.fn(() => false),
    downed: vi.fn(() => (goreDowned ? { standing: false, led: false, landed: goreLanded, groundY: 0 } : null)),
    handedBack: vi.fn(() => null),
    rouse: vi.fn(),
    ragdoll: vi.fn(),
    collapse: vi.fn(),
    headshot,
    gib: vi.fn(),
    slice: vi.fn(),
    blowOut: vi.fn(),
    vaporize: vi.fn(),
    owns: () => false,
    fling: vi.fn(() => true),
    giveBack,
    pinned: () => false,
  };
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3, max: number) => {
      if (d.y >= -1e-4) return null;
      const t = o.y / -d.y;
      return t <= max ? { distance: t, point: new THREE.Vector3(o.x + d.x * t, 0, o.z + d.z * t), normal: new THREE.Vector3(0, 1, 0) } : null;
    },
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (blockLos && d.y > -0.95) {
        out.distance = Math.min(0.4, max * 0.5);
        out.point.copy(o).addScaledVector(d, out.distance);
        return true;
      }
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false,
    sweepCapsule: () => null,
    radialListeners: new Set(),
    bandListeners: new Set(),
    preStep: new Set(),
  };
  const log: { what: string; t: number }[] = [];
  const kicks: { move: KickMove; duration: number | undefined; t: number }[] = [];
  let started = -1;
  const fx = {
    bloodHit: vi.fn(() => log.push({ what: 'fx.bloodHit', t: ctx.time.playerElapsed - started })),
    bloodJet: vi.fn(() => log.push({ what: 'fx.bloodJet', t: ctx.time.playerElapsed - started })),
    impact: vi.fn(() => log.push({ what: 'fx.impact', t: ctx.time.playerElapsed - started })),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
    fx: fx as unknown as Ctx['fx'],
  });
  (ctx as { camera: unknown }).camera = new Proxy({}, {
    get: (_t, name) => (...a: number[]) => {
      log.push({ what: `camera.${String(name)}(${a.join(',')})`, t: ctx.time.playerElapsed - started });
    },
  });
  const player = {
    position: new THREE.Vector3(0, 0, 5.6),
    eye: new THREE.Vector3(0, 1.62, 5.6),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, -0.58, -0.81).normalize(),
    yaw: 0,
    pitch: -0.62,
    health: 40,
    maxHealth: 100,
    armor: 20,
    armorCap: 200,
    alive: true,
    state: 'ground',
    parked: false,
    grace: 0,
    grounded: true,
    sliding: false,
    wallRunning: false,
    speed: 0,
    crouched: false,
    interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
    takeDamage(d: { amount: number }) {
      if (player.parked || player.grace > 0) return;
      player.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  (ctx as { player: unknown }).player = player;
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const hands = {
    owns: false,
    L: side(),
    R: side(),
    endL: new THREE.Vector3(0, -2, 0),
    endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(),
    setHand: vi.fn(),
    solve: vi.fn(),
    propShown: () => false,
    prop: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  const setHolstered = vi.fn((on: boolean) => { log.push({ what: `holster:${on}`, t: ctx.time.playerElapsed - started }); });
  (ctx as { weapons: unknown }).weapons = { current: 'smg', setHolstered, meleeHold: null as unknown };
  (ctx as { viewmodel: unknown }).viewmodel = {
    execHands: hands,
    toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w),
    kick: vi.fn((move: KickMove, duration?: number) => {
      kicks.push({ move, duration, t: ctx.time.playerElapsed - started });
    }),
  };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = (mode: 'floored' | 'goreDown') => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    s.e.center.set(0, 0.25, 4);
    s.e.yaw = 0.77;
    s.e.char.root.position.set(0, 0, 4);
    s.e.char.root.rotation.y = 0.77;
    // Lay his head near floor height on the spot where he fell.
    s.e.char.bones[HB.hips]!.position.set(0, 0.16, 0);
    s.e.char.bones[HB.hips]!.rotation.x = 1.4;
    s.e.char.root.updateMatrixWorld(true);
    if (mode === 'floored') {
      s.injuries.floored = true;
    } else {
      goreDowned = true;
      s.e.health = Math.round(s.e.maxHealth * 0.5);
    }
    return s;
  };
  return {
    ctx, o, x, player, hands, log, kicks, giveBack, headshot, setHolstered, fx, frame, run, man,
    setGoreLanded: (v: boolean) => { goreLanded = v; },
    setBlockLos: (v: boolean) => { blockLos = v; },
    markStart: () => { started = ctx.time.playerElapsed; },
    now: () => ctx.time.playerElapsed - started,
  };
}

describe('the stomp scene on the real Outpost (floor & downed physics ragdoll)', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  it('rejects healthy crouching shooters & full-HP unhurt downed soldiers, while opening dazed/hurt standing soldiers for glory kills', () => {
    // 1) Healthy crouching shooter (low headY < 1.0, full HP): NEVER offered.
    const g1 = game();
    const crouch = g1.man('floored');
    crouch.injuries.floored = false;
    crouch.e.health = crouch.e.maxHealth;
    crouch.e.center.set(0, 0.75, 4);
    crouch.e.char.bones[HB.hips]!.position.set(0, 0.55, 0);
    crouch.e.char.bones[HB.hips]!.rotation.x = 0.25;
    crouch.e.char.root.updateMatrixWorld(true);
    g1.run(0.25);
    expect(g1.x.focused).toBeNull();
    expect(g1.x.hold.offer()).toBe(false);

    // 2) Full-HP unhurt, non-dazed goreDown soldier (Sparta-kick freebie): rejected until hurt or dazed.
    const g2 = game();
    const kd = g2.man('goreDown');
    kd.e.health = kd.e.maxHealth;
    g2.run(0.25);
    expect(g2.x.focused).toBeNull();
    // Dazing/concussing him opens the stomp finisher immediately.
    kd.injuries.concussedUntil = 999;
    g2.run(0.25);
    expect(g2.x.focused).toBe(kd);
    expect(g2.x.hold.offer()).toBe(true);

    // 3) Standing soldier who is flashed/concussed OR shot down to <= 40% HP opens for a Doom-style standing finisher.
    const g3 = game();
    const stand = g3.man('floored');
    stand.injuries.floored = false;
    stand.e.health = stand.e.maxHealth;
    stand.e.center.set(0, 1.2, 4);
    stand.e.char.bones[HB.hips]!.position.set(0, 0.95, 0);
    stand.e.char.bones[HB.hips]!.rotation.x = 0;
    stand.e.char.root.updateMatrixWorld(true);
    g3.player.forward.set(0, -0.15, -0.99).normalize();
    g3.run(0.25);
    expect(g3.x.focused).toBeNull();

    // Shot down to 35% HP -> standing glory kill offered!
    stand.e.health = Math.round(stand.e.maxHealth * 0.35);
    g3.run(0.25);
    expect(g3.x.focused).toBe(stand);
    expect(g3.x.hold.offer()).toBe(true);
    g3.x.hold.begin();
    expect(g3.x.metrics.body).toBe('stand');
  });

  it('opens and completes a head stomp on a burning landed soldier at full health', () => {
    const g = game();
    const s = g.man('goreDown');
    s.e.health = s.e.maxHealth;
    s.e.burning = 5;
    g.run(0.25);
    expect(g.x.hold.offer()).toBe(true);
    g.x.hold.begin();
    expect(g.x.metrics.id).toBe('stomp');
    g.run(1.1);
    expect(g.x.metrics.kills).toBe(1);
    expect(s.e.alive).toBe(false);
  });

  it('matches the Sparta kick hitbox over a downed ragdoll (level/downward in cone executes; outside cone drops)', () => {
    const g = game();
    const s = g.man('goreDown');
    // Looking straight ahead while downed target sits inside the Sparta kick hitbox: focused so F executes instead of kicking.
    g.player.forward.set(0, 0, -1);
    g.run(0.25);
    expect(g.x.focused).toBe(s);
    expect(g.x.hold.offer()).toBe(true);

    // Looking down directly at the downed enemy's body/skull: also focused & offered.
    g.player.forward.set(0, -0.58, -0.81).normalize();
    g.run(0.25);
    expect(g.x.focused).toBe(s);
    expect(g.x.hold.offer()).toBe(true);

    // Turning away outside the Sparta kick horizontal cone: dropped.
    g.player.forward.set(0, 0, 1);
    g.frame();
    expect(g.x.focused).toBeNull();
    expect(g.x.hold.offer()).toBe(false);
  });

  for (const mode of ['floored', 'goreDown'] as const) {
    it(`${mode}: glides beside live skull, preserves ragdoll if downed, drives boot kick & bursts skull at KILL`, () => {
      const g = game();
      const s = g.man(mode);
      g.run(0.25);
      expect(g.x.focused).toBe(s);
      const savedPos = s.e.position.clone();
      const savedRootPos = s.e.char.root.position.clone();
      const savedYaw = s.e.yaw;
      const headBefore = victimPoint(s.e.char, 'head', undefined, new THREE.Vector3());

      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));

      g.markStart();
      if (mode === 'goreDown') {
        g.x.hold.begin();
      } else {
        expect(g.x.startOn(s, 'stomp')).toBe(true);
      }

      expect(g.x.metrics.id).toBe('stomp');
      expect(g.x.metrics.body).toBe(mode === 'goreDown' ? 'downed' : 'floor');

      for (let i = 0; i < Math.round(1.1 * 60); i++) {
        g.frame();
      }

      if (mode === 'goreDown') {
        // Physics ragdoll is NEVER snapped upright or given back to animation.
        expect(g.giveBack).not.toHaveBeenCalled();
        expect((s.e.char.anim as unknown as { setPosture: ReturnType<typeof vi.fn> }).setPosture).not.toHaveBeenCalled();
        expect((s.e.char.anim as unknown as { blendFrom: ReturnType<typeof vi.fn> }).blendFrom).not.toHaveBeenCalled();
        expect(s.e.position.distanceTo(savedPos)).toBeLessThan(1e-5);
        expect(s.e.char.root.position.distanceTo(savedRootPos)).toBeLessThan(1e-5);
        expect(s.e.yaw).toBeCloseTo(savedYaw, 6);
      }

      // Player glided to ~DIST metres from the victim's live skull floor projection.
      const horizDist = Math.hypot(g.player.position.x - headBefore.x, g.player.position.z - headBefore.z);
      expect(horizDist).toBeCloseTo(DIST, 2);

      // Boot stomp animation fired at WINDUP with KICK_DURATION.
      expect(g.kicks.length).toBe(1);
      expect(g.kicks[0]!.move).toBe('stomp');
      expect(g.kicks[0]!.duration).toBeCloseTo(KICK_DURATION, 6);
      expect(g.kicks[0]!.t).toBeGreaterThanOrEqual(WINDUP - 1e-6);
      expect(g.kicks[0]!.t).toBeLessThan(WINDUP + 1 / 60 + 1e-6);

      // Kill fired at KILL with execute_stomp downward head hit & DamageModel head burst.
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_stomp');
      expect(kills[0]!.k.headshot).toBe(false);
      expect(kills[0]!.k.damage.type).toBe('melee');
      expect(kills[0]!.k.damage.region).toBe('head');
      expect(kills[0]!.k.damage.dir.y).toBeCloseTo(-1, 5);
      expect(g.x.metrics.kills).toBe(1);
      expect(g.headshot).toHaveBeenCalledTimes(1);
      expect((g.headshot.mock.calls[0] as unknown[])[3]).toBe('burst');

      // Impact audio, fx, camera kick & shake all fired.
      expect(g.log.some(l => l.what === 'stomp_hit')).toBe(true);
      expect(g.log.some(l => l.what === 'fx.bloodHit')).toBe(true);
      expect(g.log.some(l => l.what === 'fx.bloodJet')).toBe(true);
      expect(g.log.some(l => l.what === 'camera.addTrauma(0.45)')).toBe(true);
      expect(g.log.some(l => l.what === 'camera.kick(-0.07,0)')).toBe(true);

      // Weapon holstered at start and drawn back at DRAW; player freed at LENGTH.
      expect(g.log.some(l => l.what === 'holster:true')).toBe(true);
      const drawEntry = g.log.find(l => l.what === 'holster:false');
      expect(drawEntry).toBeDefined();
      expect(drawEntry!.t).toBeGreaterThanOrEqual(DRAW - 1e-6);
      expect(drawEntry!.t).toBeLessThan(DRAW + 1 / 60 + 1e-6);

      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      // Reward granted (health > initial 40).
      expect(g.player.health).toBeGreaterThan(40);
    });
  }

  it('cancels a live ragdoll stomp cleanly without kill, impact cues, or reward if a blast knocks the victim out from under the boot', () => {
    for (const cause of ['displaced', 'airborne', 'occluded'] as const) {
      const g = game();
      const s = g.man('goreDown');
      const kills: KillEvent[] = [];
      const ends: boolean[] = [];
      g.ctx.events.on('enemy:killed', k => kills.push(k));
      g.ctx.events.on('execution:end', e => ends.push(e.aborted));

      g.markStart();
      expect(g.x.startOn(s, 'stomp')).toBe(true);
      // Run into wind-up (0.22 s), well before stomp_hit (0.33 s) and KILL (0.36 s).
      g.run(0.22);
      expect(g.x.active).toBe(true);
      expect(s.e.alive).toBe(true);

      // Simulate a grenade blast throwing the ragdoll away, launching it airborne, or knocking it behind cover.
      if (cause === 'displaced') {
        s.e.char.root.position.set(3.5, 0, 4);
        s.e.char.root.updateMatrixWorld(true);
      } else if (cause === 'airborne') {
        g.setGoreLanded(false);
      } else {
        g.setBlockLos(true);
      }

      // Step past original KILL & LENGTH: victim must survive with zero kill/reward/impact cues and player freed.
      g.run(0.4);
      expect(g.x.active).toBe(false);
      expect(g.player.parked).toBe(false);
      expect(s.e.alive).toBe(true);
      expect(s.executing).toBeNull();
      expect(s.e.damageFilter).toBeNull();
      expect(kills).toHaveLength(0);
      expect(g.x.metrics.kills).toBe(0);
      expect(g.headshot).not.toHaveBeenCalled();
      expect(g.log.some(l => l.what === 'stomp_hit')).toBe(false);
      expect(g.fx.bloodHit).not.toHaveBeenCalled();
      expect(g.player.health).toBe(40);
      expect(g.player.armor).toBe(20);
      expect(ends).toEqual([true]);
    }
  });
});
