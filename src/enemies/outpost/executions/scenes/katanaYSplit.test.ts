/**
 * The throat pierce and upward Y-split (katanaYSplit.ts), held to the owner's spec line by line:
 *   Entry:  "Piercing stab straight into the throat."
 *   Beat:   "Brief pause as the throat opens up and starts bleeding (similar to the disarm animation)."
 *   Exit:   "Twist the blade upward and slash straight up out through the top of the head, splitting it open in a Y so it
 *            peels apart like a banana."
 *   Finish: "Player steps back; the enemy drops to their knees, then ragdolls and keels over."
 */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { postureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import type { Ctx, HeadSplit } from '../../../../core/contracts';
import type { EnemyId } from '../../../../core/gameplay';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { createGoreSystem, type Gore } from '../../../../gore/index';
import { TestDummy } from '../../../../gore/testDummy';
import { armCheck, realHands } from '../armCheck';
import { victimPoint, type PickFacts, type SceneApi, type V3 } from '../scene';
import { SHAKE } from './katanaShake';
import scene, {
  BACK_FROM, BACK_OFF, BLADE, CROWN, CUT, DEEP, ENTRY, GO, IN, KILL_SPEC, KNEES, KNEES_GIVE, LENGTH, LOAD, LUNGE, OPENS, OUT, RAGDOLL,
  SHAKE_AT, SPLIT, SPRAY_DIR, SWIPE, TWIST, depth, katanaYSplitMetrics, peel, turnAt,
} from './katanaYSplit';

const deg = (r: number): number => (r * 180) / Math.PI;
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

interface Frame { t: number; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; entry: THREE.Vector3 }

/** The scene played on a stand-in man facing +Z (his left +X) at 120 a second, keeping what it asked of the game. */
function play(until: number = scene.length, energy = false) {
  const char = new TestDummy(humanoidRig('test'));
  char.root.updateMatrixWorld(true);
  const log: string[] = [];
  const at: Record<string, number> = {};
  const blade = { guard: v(), dir: v(), edge: v() };
  const frames: Frame[] = [];
  const wounds: { cut: boolean; through: boolean }[] = [];
  const opened: { t: number; left: number; right: number }[] = [];
  const sprays: { dir: V3; pulse: boolean }[] = [];
  const throats: { t: number; k: number }[] = [];
  let now = 0;
  const note = (name: string) => {
    log.push(name);
    at[name] ??= now;
  };
  const split: HeadSplit = {
    group: new THREE.Group(), mounted: false,
    mount() {
      (this as { mounted: boolean }).mounted = true;
      note('mount');
      return true;
    },
    open: (left, right = left) => { opened.push({ t: now, left, right }); },
    throat: k => { throats.push({ t: now, k }); },
    tip: (_s, out) => out.set(0, 2, 0), base: out => out.set(0, 1.5, 0), faceNormal: (_s, out) => out.set(0, 0, 1), glow: () => {},
  };
  const none = () => {};
  const fx = new Proxy({}, { get: (_, name) => () => note(`fx:${String(name)}`) });
  const enemy = { alive: true };
  const api = {
    char, body: 'stand', energy, enemy,
    ctx: {
      fx,
      audio: { play: (id: string) => note(`sound:${id}`) },
      gore: {
        wound: (_c: unknown, d: { stab?: { through?: boolean }; slicePlaneNormal?: THREE.Vector3 }) => {
          wounds.push({ cut: !!d.slicePlaneNormal, through: !!d.stab?.through });
          note('wound');
        },
      },
      player: { eye: v(0, 1.6, 1.4), position: v(0, 0, 1.4) },
    },
    bodyDir: (d: V3, out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
    point: (p: Parameters<typeof victimPoint>[1], out: THREE.Vector3) => victimPoint(char, p, undefined, out),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
    hand: () => ({ position: v(), quaternion: new THREE.Quaternion() }),
    prop: () => undefined,
    silence: () => note('silence'), flick: none, cutLine: none,
    throatSpray: (dir: V3, o?: { pulse?: boolean }) => { sprays.push({ dir, pulse: !!o?.pulse }); note('throatSpray'); },
    headSplit: () => { note('headSplit'); return split; },
    katana: {
      pose: (g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => { blade.guard.copy(g); blade.dir.copy(d); blade.edge.copy(e); },
      poseOn: (g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => { blade.guard.copy(g); blade.dir.copy(d); blade.edge.copy(e); },
      clip: none, trail: none, blood: (k: number) => { if (k > 0) note('katana:blood'); }, beam: none, tip: (out: THREE.Vector3) => out.set(0, 0, 0),
    },
  } as unknown as SceneApi;
  scene.hooks!.begin!(api);
  const dt = 1 / 120;
  for (let t = dt, prev = 0; t <= until + 1e-9; prev = t, t += dt) {
    now = t;
    for (const c of scene.cues) if ('call' in c && c.t > prev && c.t <= t) scene.hooks!.cue!(api, c.call);
    if (t >= RAGDOLL) enemy.alive = false;
    scene.hooks!.frame!(api, t, dt);
    frames.push({ t, guard: blade.guard.clone(), dir: blade.dir.clone(), edge: blade.edge.clone(), entry: victimPoint(char, 'throat', ENTRY, v()) });
  }
  const frame = (t: number) => frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  return { api, char, log, at, frame, frames, wounds, opened, sprays, throats };
}
/** Metres from `p` to the blade's own line. */
const off = (f: { guard: THREE.Vector3; dir: THREE.Vector3 }, p: THREE.Vector3): number => v().subVectors(p, f.guard).cross(f.dir).length();

describe('katanaYSplit: the stab ("piercing stab straight into the throat")', () => {
  it('knows the blade it is placing: guard to point as the model has them', () => {
    const sword = realHands().prop('katana');
    sword.root.updateMatrixWorld(true);
    const guard = v().setFromMatrixPosition(sword.sockets.guard!.matrixWorld);
    const tip = v().setFromMatrixPosition(sword.sockets.tip!.matrixWorld);
    expect(Math.abs(guard.distanceTo(tip) - BLADE)).toBeLessThan(0.006);
  });

  it('meets his throat at the fatal moment and goes far through it, point first', () => {
    expect(scene.killAt).toBe(IN);
    expect(Math.abs(depth(IN))).toBeLessThan(0.025);
    expect(depth(DEEP)).toBeGreaterThan(0.35);
    expect(scene.cuts![0]).toMatchObject({ from: GO, to: DEEP, thrust: true });
    expect(scene.contact).toMatchObject({ t: IN, at: 'throat', socket: 'tip' });
  });

  it('goes straight in: no side angle in the blade, the step or the look, through the one point of his throat', () => {
    for (const k of scene.victim) expect(k.yaw ?? 0).toBe(0);
    for (const k of scene.steps!) expect(k.right).toBe(0);
    for (const k of scene.camera) expect(k.yaw ?? 0).toBe(0);
    const { frame, wounds } = play(TWIST - 0.01);
    for (const t of [LOAD + 0.04, GO + 0.02, IN, DEEP, TWIST - 0.02]) {
      const f = frame(t);
      expect(Math.abs(f.dir.x), `${t}`).toBeLessThan(1e-3);
      // Into him (-Z of a man facing +Z), rising only a little.
      expect(f.dir.z).toBeLessThan(-0.85);
      expect(f.dir.y).toBeGreaterThan(0);
      expect(off(f, f.entry), `${t}`).toBeLessThan(0.006);
    }
    expect(wounds[0]).toEqual({ cut: false, through: true });
  });
});

describe('katanaYSplit: the beat ("a brief pause as the throat opens up and starts bleeding")', () => {
  it('holds the blade still in him for a third of a second or so', () => {
    expect(TWIST - DEEP).toBeGreaterThanOrEqual(0.3);
    expect(TWIST - DEEP).toBeLessThanOrEqual(0.45);
    const { frames } = play(TWIST - 0.005);
    const held = frames.filter(f => f.t >= DEEP + 0.14 && f.t <= TWIST - 0.005);
    expect(held.length).toBeGreaterThan(20);
    for (const f of held) {
      expect(f.guard.distanceTo(held[0]!.guard)).toBeLessThan(0.004);
      expect(f.edge.angleTo(held[0]!.edge)).toBeLessThan(0.01);
    }
  });

  it('opens the throat and bleeds it as the disarm does: a gash across it, then the heart pumping it', () => {
    const { wounds, sprays, at } = play(TWIST - 0.01);
    expect(wounds.some(w => w.cut), 'a gash').toBe(true);
    expect(sprays).toEqual([{ dir: SPRAY_DIR, pulse: true }]);
    expect(at.throatSpray!).toBeGreaterThanOrEqual(OPENS - 0.01);
    expect(at.throatSpray!).toBeLessThan(DEEP + 0.12);
    // Down his front and to the side, never up at the lens.
    expect(SPRAY_DIR[1]).toBeLessThan(0);
    expect(at['sound:katana_throat']).toBeDefined();
    expect(at['sound:blood_spritz']).toBeDefined();
  });

  it('gapes the throat open round the blade, wider through the pause and wider still with the twist', () => {
    const { throats } = play(CUT - 0.01);
    expect(throats.filter(x => x.t < OPENS).every(x => x.k === 0)).toBe(true);
    const wide = (t: number) => throats.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)).k;
    expect(wide(OPENS + 0.01)).toBeLessThan(0.35);
    expect(wide(TWIST)).toBeGreaterThan(0.7);
    expect(wide(CUT - 0.012)).toBeGreaterThan(0.95);
  });

  it('keeps him alive and moving through it (a gag, the hands at the steel)', () => {
    const beat = scene.victim.filter(k => k.t >= IN && k.t <= TWIST);
    expect(beat.length).toBeGreaterThanOrEqual(3);
    for (const k of beat) expect((k.shape.tremble ?? 0) + (k.shape.quake ?? 0)).toBeGreaterThan(2);
    // Hands in toward the middle of him, where the blade is (a hand's `x` is out from its own shoulder).
    expect(beat.some(k => (k.shape.x ?? 0) < -0.2)).toBe(true);
    expect(scene.ragdollAt!).toBeGreaterThan(OUT);
  });
});

describe('katanaYSplit: the exit ("twist the blade upward and slash straight up out through the top of the head")', () => {
  it('goes in with the edge to the side and twists it straight up, the right hand rolling round the hilt', () => {
    const { frame } = play(CUT);
    const before = frame(TWIST - 0.02);
    // Toward the player's right (+X of the view is a man facing +Z's left).
    expect(Math.abs(before.edge.x)).toBeGreaterThan(0.99);
    const after = frame(CUT - 0.004);
    expect(after.edge.y).toBeGreaterThan(0.93);
    expect(deg(before.edge.angleTo(after.edge))).toBeGreaterThan(80);
    expect(after.guard.distanceTo(before.guard)).toBeLessThan(0.01);
    expect(turnAt(TWIST - 0.1).R).toBe(true);
    expect(turnAt(CUT).R).toBe(false);
    expect(scene.turns!.some(w => w.from <= TWIST && w.to >= CUT - 0.006)).toBe(true);
  });

  it('slashes straight up: the hands lift, nothing drifts to a side, and it ends over the top of his head', () => {
    const { frame, frames } = play(OUT + 0.012);
    const from = frame(CUT);
    const to = frame(OUT);
    expect(to.guard.y - from.guard.y).toBeGreaterThan(0.3);
    expect(katanaYSplitMetrics.drift).toBeLessThan(1e-6);
    for (const f of frames.filter(x => x.t >= CUT && x.t <= OUT)) {
      expect(Math.abs(f.dir.x)).toBeLessThan(1e-3);
      // The edge up, leading.
      expect(f.edge.y).toBeGreaterThan(0.65);
    }
    // Out: the blade over the front of his head ends well over where his crown stood.
    expect(katanaYSplitMetrics.clearedCrown).toBeGreaterThan(0.1);
    expect(to.dir.y).toBeGreaterThan(from.dir.y + 0.35);
  });

  it('is one swift motion: one build of speed and one run down, no stall and no corner', () => {
    expect(SWIPE).toBeLessThanOrEqual(0.13);
    const { frames } = play(OUT);
    const stroke = frames.filter(f => f.t >= CUT - 1e-6 && f.t <= OUT + 1e-6);
    // The part of the blade that cuts (`mono`, 0.668 m up from the guard).
    const part = stroke.map(f => f.guard.clone().addScaledVector(f.dir, 0.668));
    const steps = part.slice(1).map((p, i) => p.clone().sub(part[i]!));
    const speed = steps.map(s => s.length() * 120);
    const peak = speed.indexOf(Math.max(...speed));
    for (let i = 1; i <= peak; i++) expect(speed[i]!).toBeGreaterThanOrEqual(speed[i - 1]! * 0.98);
    for (let i = peak + 1; i < speed.length; i++) expect(speed[i]!).toBeLessThanOrEqual(speed[i - 1]! * 1.02);
    expect(speed[peak]!).toBeGreaterThan(5);
    for (let i = 1; i < steps.length; i++) if (speed[i]! > 1) expect(deg(steps[i]!.angleTo(steps[i - 1]!))).toBeLessThan(10);
  });
});

describe('katanaYSplit: the Y ("splitting it open in a Y so it peels apart like a banana")', () => {
  it('parts the head as the blade goes up through it, while he is still on his feet', () => {
    const { at } = play(OUT);
    expect(at.mount!).toBeGreaterThanOrEqual(CUT);
    expect(at.mount!).toBeLessThanOrEqual(CROWN);
    expect(SPLIT).toBeLessThan(KNEES_GIVE);
    expect(katanaYSplitMetrics.split).toBe(true);
    expect(katanaYSplitMetrics.splitStanding).toBe(true);
    // Built ahead, as the pause starts, so the stroke's own frame does no work.
    expect(at.headSplit!).toBeLessThan(TWIST);
  });

  it('peels open from shut, where it can be seen, and stays open to the end', () => {
    expect(peel(0)).toBe(0);
    // A slit as the blade leaves, half open as the hands clear, wide by a third of a second.
    expect(peel(0.07)).toBeGreaterThan(0.08);
    expect(peel(0.07)).toBeLessThan(0.3);
    expect(peel(0.17)).toBeGreaterThan(0.45);
    expect(peel(0.17)).toBeLessThan(0.75);
    for (let s = 0.3; s < 1.2; s += 0.05) {
      expect(peel(s)).toBeGreaterThan(0.9);
      expect(peel(s)).toBeLessThan(1.12);
    }
    const { opened } = play(LENGTH - 0.01);
    expect(opened[0]!.left).toBe(0);
    // Both halves, wide open from a fifth of a second after the cut, through the knees, as long as he is up.
    for (const o of opened.filter(x => x.t > SPLIT + 0.3 && x.t < RAGDOLL)) {
      expect(o.left, `${o.t}`).toBeGreaterThan(0.85);
      expect(o.right, `${o.t}`).toBeGreaterThan(0.85);
    }
    // He bobs them as his knees land.
    const land = opened.filter(x => x.t > KNEES && x.t < KNEES + 0.2).map(x => x.left);
    expect(Math.max(...land) - Math.min(...land)).toBeGreaterThan(0.03);
  });

  it('with the energy blade: no blood anywhere, the throat does not pump', () => {
    const { log, sprays } = play(LENGTH - 0.01, true);
    expect(sprays.some(s => s.pulse)).toBe(false);
    for (const wet of ['fx:bloodJet', 'fx:bloodHit', 'fx:bloodDrip', 'fx:lensBlood', 'fx:boneFlecks', 'katana:blood', 'sound:blood_spritz', 'sound:blood_spill', 'sound:blood_spray_jet', 'sound:katana_throat']) {
      expect(log, wet).not.toContain(wet);
    }
    expect(log).toContain('mount');
  });
});

describe('katanaYSplit: the finish ("player steps back; the enemy drops to their knees, then ragdolls and keels over")', () => {
  it('steps the player back once the blade is out, past where they started', () => {
    const steps = scene.steps!;
    const last = steps[steps.length - 1]!;
    expect(BACK_FROM).toBeGreaterThanOrEqual(OUT);
    expect(last.fwd).toBe(-BACK_OFF);
    expect(LUNGE - last.fwd).toBeGreaterThanOrEqual(0.35);
  });

  it('keeps him on his feet through the split, then drops him onto his knees, alive', () => {
    for (const k of scene.victim.filter(x => x.t < KNEES_GIVE)) expect(k.shape.kneel ?? 0).toBe(0);
    for (const k of scene.victim.filter(x => x.t >= KNEES_GIVE)) expect(k.shape.kneel).toBe(1);
    expect(KNEES_GIVE - SPLIT).toBeGreaterThanOrEqual(0.25);
    expect(RAGDOLL - KNEES).toBeGreaterThanOrEqual(0.18);
    expect(scene.ragdollAt).toBe(RAGDOLL);
    expect(scene.kill).toBe(KILL_SPEC);
    expect(RAGDOLL).toBeLessThan(LENGTH);
  });

  it('ragdolls him to his side', () => {
    expect(KILL_SPEC.seize).toBeDefined();
    expect(KILL_SPEC.gib).toBeFalsy();
    expect(KILL_SPEC.fling).toBeUndefined();
    expect(Math.abs(KILL_SPEC.dir[0])).toBeGreaterThan(Math.abs(KILL_SPEC.dir[2]) * 2);
    // Not the head's region: gore must not burst or cut the head that is already split.
    expect(KILL_SPEC.region).toBe('chest');
  });

  it('ends with the blood shake, as every katana execution does, and is free on time', () => {
    expect(SHAKE_AT).toBeGreaterThan(OUT);
    expect(LENGTH).toBeCloseTo(SHAKE_AT + SHAKE.length, 9);
    expect(LENGTH).toBeLessThanOrEqual(2.1);
    const calls = scene.cues.flatMap(c => ('call' in c ? [c.call] : []));
    for (const c of ['shake:whoosh', 'shake:cast', 'shake:drip', 'shake:off']) expect(calls).toContain(c);
  });
});

describe('katanaYSplit: the arms, and who it plays on', () => {
  it('keeps the arms within their limits, the point leading the stab and the edge the stroke', () => {
    for (const body of ['stand', 'kneel'] as const) expect(armCheck(scene, body).over, body).toEqual([]);
  });

  it('never shows the cut end of a sleeve on any body, however tall', () => {
    for (const type of ['trooper', 'brute', 'warden', 'riot', 'sniper'] as EnemyId[]) {
      for (const body of ['stand', 'kneel'] as const) {
        expect(armCheck(scene, body, { type }).rows.some(r => r.sleeve), `${type} ${body}`).toBe(false);
      }
    }
  });

  it('is offered with the katana, standing and kneeling, on a whole head', () => {
    expect(scene.weapons).toEqual(['sword']);
    expect(scene.bodies).toEqual(['stand', 'kneel']);
    const f = (o: Partial<PickFacts>) => ({ headWhole: true, type: 'trooper', ...o }) as PickFacts;
    expect(scene.allowed!(f({}))).toBe(true);
    expect(scene.allowed!(f({ headWhole: false }))).toBe(false);
    expect(scene.allowed!(f({ type: 'brute' }))).toBe(true);
  });

  it('cut short after the split, leaves the head fully open rather than half way', () => {
    const { api, opened } = play(SPLIT + 0.03);
    scene.hooks!.abort!(api);
    expect(opened[opened.length - 1]!.left).toBe(1);
    scene.hooks!.end!(api, true);
  });
});

// The fall, on the real gore system and real physics.
describe('katanaYSplit: from his knees he keels over', () => {
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  const world = new THREE.Scene();

  beforeAll(async () => {
    physics = await Physics.create();
    ctx = makeCtx({ physics, render: { scene: world, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.addStaticBox(v(0, -0.5, 0), v(120, 0.5, 120), null, 'concrete');
    physics.flushQueries();
  });
  afterEach(() => {
    gore.clear();
    for (let i = world.children.length - 1; i >= 0; i--) world.remove(world.children[i]!);
  });

  /** A man facing +Z on his knees as the scene's last key before the fall has him. */
  function kneeling(type: EnemyId): TestDummy {
    const arch = archetypeById(type);
    const rig = rigFor(arch);
    const c = new TestDummy(rig);
    world.add(c.root);
    c.root.updateMatrixWorld(true);
    const anim = new HumanoidAnimator(c.bones, rig, arch, c.root, c.severed, b => (c as unknown as { hidden: Uint8Array }).hidden[b] === 1);
    (c as { anim: unknown }).anim = anim;
    const last = [...scene.victim].reverse().find(k => k.t < RAGDOLL)!;
    anim.scriptPosture({ ...postureShape('stand'), ...last.shape }, last.rate);
    for (let i = 0; i < 180; i++) {
      anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      anim.update(1 / 60, 0);
    }
    c.root.updateMatrixWorld(true);
    return c;
  }

  for (const type of ['trooper', 'warden', 'sniper'] as const) {
    it(`${type}: down within 1.2 s of the kill, over to a side, not thrown`, () => {
      const c = kneeling(type);
      const hips0 = v().setFromMatrixPosition(c.bones[HB.hips]!.matrixWorld);
      const head0 = v().setFromMatrixPosition(c.bones[HB.head]!.matrixWorld);
      expect(hips0.y).toBeLessThan(0.75);
      expect(head0.y).toBeGreaterThan(0.9);
      // As the damage model hands the kill to gore: the push along the kill's direction at its point, a share of it up.
      const collar = victimPoint(c, 'collar', undefined, v());
      const impulse = v(...(KILL_SPEC.dir as [number, number, number])).normalize().multiplyScalar(KILL_SPEC.force);
      impulse.y += KILL_SPEC.force * 0.15;
      const chest = c.rig.bones.findIndex(b => b.region === 'chest');
      gore.ragdoll(c, {
        impulses: [{ bone: chest, point: collar, impulse }], velocity: v(), limp: true, seize: { ...KILL_SPEC.seize! },
      } as Parameters<Gore['ragdoll']>[1]);
      const head = v();
      let downAt = -1;
      for (let i = 0; i < 150; i++) {
        ctx.time.tick(1 / 60);
        physics.step(ctx.time.dt);
        gore.update();
        c.root.updateMatrixWorld(true);
        head.setFromMatrixPosition(c.bones[HB.head]!.matrixWorld);
        if (downAt < 0 && head.y < 0.45) downAt = (i + 1) / 60;
      }
      expect(downAt, `${type} head down`).toBeGreaterThan(0);
      expect(downAt).toBeLessThanOrEqual(1.2);
      // Over to a side: his head ends well off to one side of where it was.
      expect(Math.abs(head.x - head0.x), `${type} side ${(head.x - head0.x).toFixed(2)}, forward ${(head.z - head0.z).toFixed(2)}`).toBeGreaterThan(0.3);
      const hips = v().setFromMatrixPosition(c.bones[HB.hips]!.matrixWorld);
      // Not thrown: his hips stay about his own length of thigh from where he knelt.
      expect(hips.distanceTo(hips0), `${type} hips`).toBeLessThanOrEqual(1.0 * Math.max(1, c.rig.height / 1.85));
    });
  }
});
