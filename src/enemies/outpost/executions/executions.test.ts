/**
 * Executions on the real EnemyManager, Outpost and DamageModel (stand-ins only for the body, gore, the world's floor, the
 * player and the hands): the counts, the witnesses, the reward, the untouchable player, the victim no one else can hurt,
 * the refuse check, co-op off, and the interruptions (build plan A6 to A10, A14, S12, S17).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidAnimator } from '../../../characters/animation/HumanoidAnimator';
import { HumanoidBone as HB } from '../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { makeCtx } from '../../../sandbox/harness';
import { Physics } from '../../../physics/Physics';
import { createGoreSystem } from '../../../gore';
import { noop } from '../../../core/stubs';
import { EnemyManager } from '../../EnemyManager';
import type { Enemy } from '../../Enemy';
import type { Outpost } from '../index';
import { killDread } from '../morale';
import type { Soldier } from '../soldier';
import type { Executions } from './index';
import { CutscenePlayer } from '../../../campaign/cutscene';
import type { CampaignHud } from '../../../campaign/hud';
import { tickOutcomes } from '../chatter/outcomes';
import { EXEC_IDS, bodyDir, checkScene, victimPoint, type ExecScene } from './scene';
import { wrapAngle } from '../../../core/math';
import { palmOf } from '../../../weapons/viewmodels/execution';
import { isSound } from './index';
import { placeholder } from './placeholder';
import { layDown, realHands } from './armCheck';
import { foursScenes } from './fours/scenes';
import { furrowScenes } from './scenes/furrow';
import backhand, { FIRST, SECOND } from './scenes/backhand';
import fingerGun from './scenes/fingerGun';
import handshake from './scenes/handshake';
import pullStart from './scenes/pullStart';
import { claymoreScenes } from './scenes/claymore';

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
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(),
    update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn() } as unknown as CharacterInstance;
}

/** A player: parked means untouchable, then `grace` seconds more, as Player.takeDamage has it. */
function standInPlayer(ctx: { events: Ctx['events'] }) {
  const p = {
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { p.parked = true; p.position.copy(feet); },
    unpark(g: number) { p.parked = false; p.grace = g; },
    carry(feet: THREE.Vector3) { if (!p.parked) return; p.position.copy(feet); p.eye.copy(feet); p.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { p.position.copy(at); },
    heal(n: number) { p.health = Math.min(p.maxHealth, p.health + n); },
    addArmor(n: number) { p.armor = Math.min(p.armorCap, p.armor + n); },
    takeDamage(d: { amount: number }) {
      if (p.parked || p.grace > 0) return;
      p.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  return p;
}

/** A flat floor at y 0 and nothing else. */
const physics = {
  raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
  raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
    // The floor at y 0, and only within the ray's length.
    if (d.y >= 0) return false;
    const t = o.y / -d.y;
    if (t > max) return false;
    out.distance = t;
    out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
    return true;
  },
  overlapCapsule: () => false,
  sweepCapsule: () => null,
  radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
};

/** The two-hand layer as the core drives it (the rig's real one needs a renderer). */
function standInHands() {
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const arm = { bones: [bone(), bone(), bone(), bone()] };
  return {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(), arm: () => arm,
    /** Which hands were drawn on a frame of the scene (the late solve), each frame. */
    drawn: [] as string[],
  };
}

let saved: ActiveContract;
beforeAll(() => {
  saved = { ...ACTIVE };
  Object.assign(ACTIVE, pickContract('outpost', null));
});
afterAll(() => {
  Object.assign(ACTIVE, saved);
});

function game() {
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn((): unknown => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true) };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const player = standInPlayer(ctx);
  (ctx as { player: unknown }).player = player;
  const hands = standInHands();
  const weapons = { current: 'smg', setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { weapons: unknown }).weapons = weapons;
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  (ctx as { hud: unknown }).hud = hud;
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  // The stage A placeholders, whatever the scene files hold now: these tests are about the core, not a scene's numbers
  // (a scene builder's real scene has its own length and kill time). A test that needs a scene of its own sets its own.
  x.scenes = EXEC_IDS.map(id => placeholder(id));
  const w = (manager as unknown as { w: { now: number } }).w;
  const at = new THREE.Vector3(0, 0, 4);
  const man = (id: EnemyId = 'trooper', where = at): Soldier => {
    const squad = o.muster(1, where.clone());
    const e = o.enlistInto(squad, id, where.clone())!;
    // Face the player at +Z (enlistInto defaults toward the origin, which puts his back to the player at z = 6).
    e.yaw = 0;
    return o.soldierOf(e)!;
  };
  const surrender = (s: Soldier) => {
    s.squad.leave(s);
    s.fate = 'surrender';
    o.onSurrender(s);
  };
  /** One frame of player time: the system's update, then its late part as the renderer would call it. */
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    // What the AI knows of the player (prisoners.ts reads it), as EnemyManager.update refreshes it each frame.
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
    if (hands.owns) hands.drawn.push(`${hands.L.shown ? 'L' : '-'}${hands.R.shown ? 'R' : '-'}`);
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const events: Record<string, number> = {};
  for (const name of ['enemy:killed', 'enemy:executed', 'execution:start', 'execution:kill', 'execution:end', 'prisoner:refused'] as const) {
    events[name] = 0;
    ctx.events.on(name, () => { events[name]!++; });
  }
  return { ctx, manager, o, x, player, weapons, hands, hud, man, surrender, frame, run, events, gore };
}

describe('an execution on the real Outpost', () => {
  it('a surrendered man: the kill counts as a prisoner execution once, with its reward (A8, A9)', () => {
    const g = game();
    const s = g.man();
    g.surrender(s);
    const executed = g.o.captives.executed;
    expect(g.x.startOn(s, 'pistol')).toBe(true);
    expect(g.events['execution:start']).toBe(1);
    expect(g.player.parked).toBe(true);
    expect(g.weapons.setHolstered).toHaveBeenCalledWith(true);
    expect(g.hands.owns).toBe(true);
    g.run(0.6);
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['enemy:executed']).toBe(1);
    expect(g.o.captives.executed).toBe(executed + 1);
    expect(g.events['execution:kill']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
    // 40 health, 20 armour: h 0.6, a 0.8, w 3/7: +27 health, +33 armour.
    expect(g.player.health).toBe(67);
    expect(g.player.armor).toBe(53);
    expect(g.player.parked).toBe(false);
    expect(g.hands.owns).toBe(false);
    expect(g.weapons.setHolstered).toHaveBeenLastCalledWith(false);
  });

  it('a man who did not surrender: no prisoner execution, but the witnesses lose 27 (A8, owner 8)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    const witness = g.man('trooper', new THREE.Vector3(3, 0, 0));
    const before = witness.morale;
    const executed = g.o.captives.executed;
    expect(g.x.startOn(s, 'pistol')).toBe(true);
    g.run(0.6);
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:executed']).toBe(0);
    expect(g.o.captives.executed).toBe(executed);
    expect(before - witness.morale).toBeCloseTo(27 * witness.rankDef.fear, 6);
  });

  it('Dread: +5 for an execution on top of the kill\'s own (A8)', () => {
    const k = { gibbed: false, sliced: false, headshot: true, severed: 0 };
    expect(killDread({ ...k, executed: true }) - killDread(k)).toBe(5);
  });

  it('the player takes no damage from the start to 0.5 s after the end (S12, A6)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    const health = g.player.health;
    for (let t = 0; t < 0.45 + 0.49; t += 1 / 60) {
      g.player.takeDamage({ amount: 10 });
      g.frame();
    }
    expect(g.player.health).toBeGreaterThanOrEqual(health);
    expect(g.x.readMetrics().playerDamage).toBe(0);
  });

  it('the glide ends on the spot facing him, at 0.2 s (S2)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    g.run(0.3);
    const m = g.x.readMetrics();
    expect(m.standError).toBeLessThan(0.03);
    expect(m.framingError).toBeLessThan(1);
  });

  it('offers a standing execution on fire and keeps a scheduled roll from interrupting it', () => {
    const g = game();
    const s = g.man();
    const e = s.e as Enemy;
    e.burning = 5;
    e.burnRollAt = 0.1;
    g.run(0.2);
    expect(g.x.hold.offer()).toBe(true);
    expect(g.x.startOn(s, 'pistol')).toBe(true);
    const loop = g.manager as unknown as { updateStatus(e: Enemy, dt: number): void };
    loop.updateStatus(e, 1 / 60);
    expect(e.burnSurvivor).toBe(false);
    expect(e.alight).toBe(true);
    g.run(0.6);
    expect(g.events['execution:kill']).toBe(1);
    expect(e.alive).toBe(false);
  });

  it('the victim: nothing but the scene can hurt him, his kneeling refuse never fires, he is out of the fight (A7)', () => {
    const g = game();
    const s = g.man();
    g.surrender(s);
    g.x.startOn(s, 'pistol');
    g.frame();
    const health = s.e.health;
    const shot: DamageInfo = { amount: 500, type: 'bullet', point: s.e.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 1, source: 'smg', region: 'chest' };
    g.manager.applyDamage(s.e as Enemy, shot);
    expect(s.e.alive).toBe(true);
    expect(s.e.health).toBe(health);
    expect(s.fighting).toBe(false);
    // His own side's round at the untouchable player, through him: still nothing.
    g.manager.applyDamage(s.e as Enemy, { ...shot, source: 'trooper' });
    expect(s.e.alive).toBe(true);
    for (let i = 0; i < 10; i++) g.o.captives.update(1 / 60);
    expect(g.events['prisoner:refused']).toBe(0);
    g.run(0.5);
    expect(g.events['enemy:killed']).toBe(1);
  });

  it('no slow motion and no hit-stop: the world clock\'s scale is untouched (S17)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    const scale = g.ctx.time.scale;
    const push = vi.spyOn(g.ctx.time, 'pushScale');
    g.x.startOn(s, 'pistol');
    g.run(0.6);
    expect(push).not.toHaveBeenCalled();
    expect(g.ctx.time.scale).toBe(scale);
  });

  it('co-op or PvP: no target, no prompt, F kicks on the press (A10)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    (g.ctx as { coop?: unknown }).coop = { world: {} };
    expect(g.x.allowed()).toBe(false);
    g.run(0.3);
    expect(g.x.focused).toBeNull();
    expect(g.x.hold.offer()).toBe(false);
    expect(g.x.startOn(s, 'pistol')).toBe(false);
    (g.ctx as { coop?: unknown }).coop = undefined;
    (g.ctx as { pvp?: unknown }).pvp = { active: true };
    expect(g.x.allowed()).toBe(false);
  });

  it('a level script mid-scene: the kill is counted once, the gun is back, the player free (A14)', () => {
    const g = game();
    const s = g.man();
    g.surrender(s);
    g.x.startOn(s, 'pistol');
    g.run(0.1);
    g.ctx.events.emit('execution:abort', { reason: 'cutscene' });
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['enemy:executed']).toBe(1);
    expect(g.player.parked).toBe(false);
    expect(g.player.grace).toBe(0);
    expect(g.weapons.setHolstered).toHaveBeenLastCalledWith(false);
    g.run(0.6);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
  });

  it('a teleport mid-scene ends it the same way; a run reset ends it with no kill (A14)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    g.run(0.1);
    g.player.position.set(20, 0, 20);
    g.frame();
    expect(s.e.alive).toBe(false);
    expect(g.player.parked).toBe(false);

    const h = game();
    const t = h.man();
    t.injuries.condition = 'mortal';
    h.x.startOn(t, 'pistol');
    h.run(0.1);
    h.ctx.events.emit('run:start', {});
    expect(h.events['enemy:killed']).toBe(0);
    expect(h.player.parked).toBe(false);
    expect(h.hands.owns).toBe(false);
    expect(h.weapons.setHolstered).toHaveBeenLastCalledWith(false);
  });

  it('the prompt: "[F] Execute" in #ff6a3a; on a prisoner, one line joined to the capture prompt (A5)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.run(0.3);
    expect(g.x.focused).toBe(s);
    const call = g.hud.follow.mock.calls.at(-1) as unknown as [THREE.Vector3, string, string];
    expect(call[1]).toMatch(/^\[.*\] Execute$/);
    expect(call[2]).toBe('#ff6a3a');
    const k = game();
    const p = k.man();
    k.surrender(p);
    k.run(0.3);
    k.o.captives.update(1 / 60);
    const labels = k.hud.follow.mock.calls.map(c => (c as unknown as [unknown, string])[1]);
    expect(labels.some(l => /question · Hold .* to capture · \[.*\] Execute$/.test(l))).toBe(true);
    expect(labels.some(l => /^\[.*\] Execute$/.test(l))).toBe(false);
  });

  it('reuses the selected spot on the scan frame and rechecks it next frame', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    const place = vi.spyOn(g.x as unknown as { place(s: Soldier, state: string): boolean }, 'place');
    g.frame();
    expect(g.x.focused).toBe(s);
    expect(place).toHaveBeenCalledOnce();
    g.frame();
    expect(place).toHaveBeenCalledTimes(2);
  });

  it('no place to stand: no target, so no prompt (A5)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    (physics as { overlapCapsule: () => boolean }).overlapCapsule = () => true;
    try {
      g.run(0.3);
      expect(g.x.focused).toBeNull();
    } finally {
      (physics as { overlapCapsule: () => boolean }).overlapCapsule = () => false;
    }
  });

  it('gunRoll counts a twist about the barrel and not a gun tipping up; muzzleGap is read at the scene\'s contact (S6, B3)', () => {
    for (const twist of [false, true]) {
      const g = game();
      const s = g.man();
      s.injuries.condition = 'mortal';
      // The placeholder with a pistol in the right hand from the start, and a contact at 0.2 s at his chin.
      const scene = { ...placeholder('pistol'), placeholder: false, props: [{ t: 0, prop: 'pistol' as const, hand: 'R' as const, show: true }],
        contact: { t: 0.2, at: 'chin' as const, prop: 'pistol' as const } };
      g.x.scenes = [scene];
      const root = new THREE.Group();
      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, 0, -0.2);
      root.add(muzzle);
      new THREE.Scene().add(root);
      let frame = 0;
      Object.assign(g.hands, {
        propShown: () => true,
        prop: () => ({ root, sockets: { muzzle } }),
        // Each frame: the gun tips up 2 degrees (a swing), and with `twist` also turns 1 degree about its barrel.
        solve: () => {
          frame++;
          root.quaternion.setFromEuler(new THREE.Euler((frame * 2 * Math.PI) / 180, 0, twist ? (frame * Math.PI) / 180 : 0, 'XYZ'));
          root.position.set(0, 1, 4.5);
        },
      });
      (g.ctx as { render: unknown }).render = { camera: new THREE.PerspectiveCamera(70), viewCamera: new THREE.PerspectiveCamera(70) };
      expect(g.x.startOn(s, 'pistol')).toBe(true);
      g.run(0.4);
      const m = g.x.readMetrics();
      if (twist) expect(m.gunRoll).toBeGreaterThan(15);
      else expect(m.gunRoll).toBeLessThan(0.5);
      expect(Number.isFinite(m.muzzleGap)).toBe(true);
    }
  });

  it('muzzleGap is read at the contact\'s own moment: a socket crossing his chin at 18 m/s between frames reads 0, not a frame\'s travel', () => {
    // The socket passes the point at exactly ct.t in continuous time; the frames (1/60 s) never land on it. The first frame at
    // or after it alone reads up to 30 cm; the socket and the point carried to the moment read the true 0.
    for (const at of [0.205, 0.2125]) {
      const g = game();
      const s = g.man();
      s.injuries.condition = 'mortal';
      const scene = { ...placeholder('pistol'), placeholder: false, props: [{ t: 0, prop: 'pistol' as const, hand: 'R' as const, show: true }],
        contact: { t: at, at: 'chin' as const, prop: 'pistol' as const } };
      g.x.scenes = [scene];
      const root = new THREE.Group();
      const muzzle = new THREE.Object3D();
      root.add(muzzle);
      new THREE.Scene().add(root);
      const chin = new THREE.Vector3();
      Object.assign(g.hands, {
        propShown: () => true,
        prop: () => ({ root, sockets: { muzzle } }),
        // Each frame: the muzzle on his chin plus 18 m/s along x times how far this frame is from the contact.
        solve: () => {
          const t = (g.x as unknown as { run: { t: number } | null }).run?.t ?? 0;
          s.e.char.root.updateMatrixWorld(true);
          victimPoint(s.e.char, 'chin', undefined, chin);
          root.position.copy(chin).add(new THREE.Vector3(18 * (t - at), 0, 0));
        },
      });
      (g.ctx as { render: unknown }).render = { camera: new THREE.PerspectiveCamera(70), viewCamera: new THREE.PerspectiveCamera(70) };
      expect(g.x.startOn(s, 'pistol')).toBe(true);
      g.run(0.4);
      expect(g.x.readMetrics().muzzleGap).toBeLessThan(0.5);
    }
  });

  it('riot men are offered, while a man out of reach is not (A3, A4)', () => {
    const g = game();
    const r = g.man('riot');
    r.injuries.condition = 'mortal';
    g.run(0.3);
    expect(g.x.focused).toBe(r);
    const h = game();
    const far = h.man('trooper', new THREE.Vector3(0, 0, 2.8));
    far.injuries.condition = 'mortal';
    h.run(0.3);
    expect(h.x.focused).toBeNull();
  });
});

describe('the fix round: takeovers, one hold one man, tails, isolation (stage A checks)', () => {
  it('the real wave clear, then the shop opening mid-scene: the kill counted once, the gun back, the player free', () => {
    const g = game();
    const s = g.man();
    g.surrender(s);
    g.x.startOn(s, 'pistol');
    g.run(0.1);
    // The wave's end alone takes nothing (a banner); the scene runs on.
    g.ctx.events.emit('wave:clear', { wave: 1, bonus: 0 });
    g.frame();
    expect(g.x.active).toBe(true);
    // A supply pod's E at the break opens the shop (pods.ts `shop:open`): the scene ends now.
    g.ctx.events.emit('shop:open', {});
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['enemy:executed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
    expect(g.player.parked).toBe(false);
    expect(g.hands.owns).toBe(false);
    expect(g.weapons.setHolstered).toHaveBeenLastCalledWith(false);
    expect(g.ctx.time.scaleLock).toBe(false);
    g.ctx.events.emit('shop:open', {});
    g.run(0.6);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
  });

  it('an Outpost Defense screen too (defense:open)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    g.run(0.05);
    g.ctx.events.emit('defense:open', { screen: 'loadout' });
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.player.parked).toBe(false);
  });

  it('the real cutscene player taking the player mid-scene ends it first, kill counted once', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    g.run(0.1);
    const ui = { cinema: {}, caption: vi.fn(), curtain: vi.fn(), lift: vi.fn(), votes: vi.fn() } as unknown as CampaignHud;
    (g.ctx as { camera: unknown }).camera = noop('camera');
    new CutscenePlayer(g.ctx, ui).play({ shots: [{ from: [0, 5, 10], to: [0, 5, 0], lookFrom: [0, 5, -10], lookTo: [0, 5, -20], seconds: 1 }] }, () => {});
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
    expect(g.x.active).toBe(false);
  });

  it('a hold is for the man it started on: a better-placed man does not take it, and walking out of reach ends it', () => {
    const g = game();
    const a = g.man('trooper', new THREE.Vector3(0.6, 0, 4.2));
    a.injuries.condition = 'mortal';
    g.run(0.2);
    expect(g.x.focused).toBe(a);
    (g.weapons as { meleeHeld?: number }).meleeHeld = 0;
    g.x.hold.press();
    // A second target straight ahead, nearer and better lined up than the first.
    const b = g.man('trooper', new THREE.Vector3(0, 0, 4.8));
    b.injuries.condition = 'mortal';
    g.run(0.2);
    expect(g.x.focused).toBe(a);
    expect(g.x.hold.offer()).toBe(true);
    // The player backs off past trooper Sparta kick reach (2.6 + 0.405 = 3.005 m): the hold's offer goes, at once.
    g.player.position.set(0.6, 0, 7.4);
    g.player.eye.set(0.6, 1.62, 7.4);
    g.frame();
    expect(g.x.hold.offer()).toBe(false);
    expect(g.x.focused).toBeNull();
    // The hold ended (the weapon dropped it): the look is free again.
    (g.weapons as { meleeHeld?: number }).meleeHeld = -1;
    g.player.position.set(0, 0, 6);
    g.player.eye.set(0, 1.62, 6);
    g.run(0.2);
    expect(g.x.focused).toBe(b);
  });

  it('turning away drops the offer and the prompt the same frame, with no look to wait for', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.run(0.2);
    expect(g.x.hold.offer()).toBe(true);
    g.player.forward.set(0, 0, 1);
    g.frame();
    expect(g.x.hold.offer()).toBe(false);
    expect(g.x.focused).toBeNull();
  });

  it('the prompt marker moves to the new man when the focus changes, the text the same', () => {
    const g = game();
    const a = g.man('trooper', new THREE.Vector3(0.4, 0, 4.2));
    a.injuries.condition = 'mortal';
    g.run(0.2);
    expect(g.x.focused).toBe(a);
    const calls = g.hud.follow.mock.calls.length;
    a.injuries.condition = 'healthy';
    const b = g.man('trooper', new THREE.Vector3(-0.4, 0, 4.2));
    b.injuries.condition = 'mortal';
    g.run(0.2);
    expect(g.x.focused).toBe(b);
    const last = g.hud.follow.mock.calls.at(-1) as unknown as [THREE.Vector3, string];
    expect(g.hud.follow.mock.calls.length).toBeGreaterThan(calls);
    expect(last[0]).toBe(b.e.center);
  });

  it('a man being executed rolls no fake surrender on the morale tick', () => {
    const g = game();
    const s = g.man();
    g.surrender(s);
    s.grenades = 3;
    g.x.startOn(s, 'pistol');
    s.surrenderedAt = -10;
    s.e.dist = 2;
    s.e.hasLos = true;
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      tickOutcomes(g.o, 10);
    } finally {
      random.mockRestore();
    }
    expect(s.fakeRolled).toBe(false);
    expect(s.fake).toBeNull();
  });

  it('both arms are drawn and solved with the gun down (the placeholder punches with the right)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    g.run(0.45);
    expect(g.hands.drawn).toContain('LR');
    const sides = new Set(g.hands.setHand.mock.calls.map(c => c[0]));
    expect(sides).toEqual(new Set(['L', 'R']));
    expect(g.weapons.setHolstered).toHaveBeenCalledWith(true);
  });

  it('Dread: an execution adds 5 more than the same kill not by hand, applied on the real Outpost', () => {
    const dreadOf = (byHand: boolean): number => {
      const g = game();
      const s = g.man();
      s.injuries.condition = 'mortal';
      g.o.dread.value = 0;
      if (byHand) {
        g.x.startOn(s, 'pistol');
        g.run(0.3);
      } else {
        g.o.killOutright(s.e as Enemy, { amount: 999, type: 'melee', point: s.e.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 25, source: 'execute_pistol', region: 'chest' });
      }
      return g.o.dread.value;
    };
    expect(dreadOf(true) - dreadOf(false)).toBeCloseTo(5, 6);
  });

  it('the kill brings no hit-stop and no slow motion; an unrelated request in the same scene still works', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    // What a perk granted by the kill would do (progression on `enemy:killed`): a freeze-frame and a slow motion.
    g.ctx.events.on('enemy:killed', () => {
      g.ctx.time.hitStop(0.05);
      g.ctx.time.pushScale('slowmo', 0.25);
    });
    g.x.startOn(s, 'pistol');
    g.run(0.3);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.ctx.time.scaleLock).toBe(false);
    g.ctx.time.tick(1 / 60);
    expect(g.ctx.time.scale).toBe(1);
    // Something else in the game asking during the scene (another fight's hit-stop) is not lost.
    const h = game();
    const t = h.man();
    t.injuries.condition = 'mortal';
    h.x.startOn(t, 'pistol');
    h.run(0.1);
    h.ctx.time.hitStop(0.05);
    h.ctx.time.tick(1 / 60);
    expect(h.ctx.time.scale).toBeLessThan(1);
  });

  it('the player dying mid-scene ends it at once, and the death beat\'s slow motion still takes', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'pistol');
    g.run(0.1);
    g.ctx.events.emit('player:died', { source: 'test' });
    expect(g.x.active).toBe(false);
    expect(g.player.parked).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    g.ctx.time.pushScale('hud-death', 0.3, 0.01, 0.2);
    for (let i = 0; i < 10; i++) g.ctx.time.tick(1 / 60);
    expect(g.ctx.time.scale).toBeLessThan(0.9);
  });

  it('a tail runs on its own man, its blast death is counted and rewarded once, and it is cleaned up', () => {
    const g = game();
    const events: string[] = [];
    let tailMan: unknown = null;
    const grenade: ExecScene = {
      ...placeholder('grenade'), placeholder: false, kill: null, killAt: 1.0, tail: 1.0, length: 0.45, drawAt: 0.3,
      hooks: {
        begin: api => { tailMan = api.enemy; },
        frame: (api, t) => { if (t >= 1.0 && api.enemy.alive) api.killNow({ type: 'explosive', region: 'chest', at: 'sternum', dir: [0, 0, -1], force: 50, over: 50 }); },
        killed: api => events.push(`killed ${api.enemy === tailMan}`),
        end: (_api, aborted) => events.push(`end ${aborted}`),
      },
    };
    expect(checkScene(grenade, { has: isSound } as unknown as ReadonlySet<string>)).toEqual([]);
    g.x.scenes = [grenade];
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'grenade');
    g.run(0.5);
    // The player is free; the man lives on in the tail.
    expect(g.player.parked).toBe(false);
    expect(s.e.alive).toBe(true);
    g.run(1.1);
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
    expect(events).toEqual(['killed true', 'end false']);
    expect(g.player.health).toBeGreaterThan(40);
    expect(s.executing).toBeNull();

    // Reset while a tail runs: ended as aborted, its man let go, no kill.
    const h = game();
    const ended: boolean[] = [];
    h.x.scenes = [{ ...grenade, hooks: { frame: () => {}, end: (_a, aborted) => ended.push(aborted) } }];
    const t = h.man();
    t.injuries.condition = 'mortal';
    h.x.startOn(t, 'grenade');
    h.run(0.6);
    h.ctx.events.emit('run:start', {});
    expect(ended).toEqual([true]);
    expect(t.executing).toBeNull();
    expect(h.events['enemy:killed']).toBe(0);
  });
});

describe('the fix round 2: tails retired once, the blast held off the clock, one kill from a hook', () => {
  const sounds = { has: isSound } as unknown as ReadonlySet<string>;
  /** A fused scene: no kill of its own; at 1.0 s in its tail, its blast (the real `api.explode` path) kills him. */
  const fused = (ends: string[], blast = true): ExecScene => ({
    ...placeholder('grenade'), placeholder: false, kill: null, killAt: 1.0, tail: 1.0, length: 0.45, drawAt: 0.3,
    hooks: {
      frame: (api, t) => { if (blast && t >= 1.0 && api.enemy.alive) api.explode(api.point('sternum', new THREE.Vector3()), 7, 190); },
      end: (api, aborted) => ends.push(`${(api.enemy as Enemy).uid} ${aborted}`),
    },
  });
  /** Combat's blast as it behaves: its own freeze-frame (Combat.ts), and the man at its centre killed by it. */
  const blastOf = (g: ReturnType<typeof game>) => {
    (g.ctx as { combat: unknown }).combat = {
      explode: (_at: THREE.Vector3, spec: { source: string }) => {
        g.ctx.time.hitStop(0.052);
        for (const m of g.o.soldiers) {
          if (m.executing !== 'grenade' || !m.e.alive) continue;
          g.o.killOutright(m.e as Enemy, { amount: 999, type: 'explosive', point: m.e.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 50, source: spec.source, region: 'chest' });
        }
      },
    };
  };

  it('two fused scenes at once: each man dies once, each tail ends once, none is left behind', () => {
    const g = game();
    const ends: string[] = [];
    g.x.scenes = [fused(ends)];
    expect(checkScene(g.x.scenes[0]!, sounds)).toEqual([]);
    blastOf(g);
    const a = g.man('trooper', new THREE.Vector3(0, 0, 4));
    a.injuries.condition = 'mortal';
    g.x.startOn(a, 'grenade');
    g.run(0.5);
    // The first fuse burns; a second man, a second scene.
    const b = g.man('trooper', new THREE.Vector3(0, 0, 4));
    b.injuries.condition = 'mortal';
    expect(g.x.startOn(b, 'grenade')).toBe(true);
    g.run(2.0);
    expect(a.e.alive).toBe(false);
    expect(b.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(2);
    expect(g.events['execution:kill']).toBe(2);
    expect(ends.sort()).toEqual([`${a.e.uid} false`, `${b.e.uid} false`].sort());
    expect(a.executing).toBeNull();
    expect(b.executing).toBeNull();
    // The blast's freeze-frame was the execution's: held off the clock.
    g.ctx.time.tick(1 / 60);
    expect(g.ctx.time.scale).toBe(1);
  });

  it('a reset with a scene and a fuse both live: both let go once, no kill, nobody stranded', () => {
    const g = game();
    const ends: string[] = [];
    g.x.scenes = [fused(ends)];
    blastOf(g);
    const a = g.man('trooper', new THREE.Vector3(0, 0, 4));
    a.injuries.condition = 'mortal';
    g.x.startOn(a, 'grenade');
    g.run(0.5);
    const b = g.man('trooper', new THREE.Vector3(0, 0, 4));
    b.injuries.condition = 'mortal';
    g.x.startOn(b, 'grenade');
    g.run(0.1);
    g.ctx.events.emit('run:start', {});
    expect(g.events['enemy:killed']).toBe(0);
    expect(ends.sort()).toEqual([`${a.e.uid} true`, `${b.e.uid} true`].sort());
    for (const m of [a, b]) {
      expect(m.executing).toBeNull();
      expect(m.e.pinned).toBe(false);
      expect(m.e.scriptedNpc).toBe(false);
    }
    g.ctx.events.emit('run:start', {});
    expect(ends.length).toBe(2);
  });

  it('an abort with a scene and a fuse both live: each man killed once, each run ended once', () => {
    const g = game();
    const ends: string[] = [];
    g.x.scenes = [fused(ends, false)];
    blastOf(g);
    const a = g.man('trooper', new THREE.Vector3(0, 0, 4));
    a.injuries.condition = 'mortal';
    g.x.startOn(a, 'grenade');
    g.run(0.5);
    const b = g.man('trooper', new THREE.Vector3(0, 0, 4));
    b.injuries.condition = 'mortal';
    g.x.startOn(b, 'grenade');
    g.run(0.1);
    g.ctx.events.emit('shop:open', {});
    expect(g.events['enemy:killed']).toBe(2);
    expect(g.events['execution:kill']).toBe(2);
    expect(ends.length).toBe(2);
    expect(g.player.parked).toBe(false);
  });

  it('a hook-driven scene that never kills: the system kills once at its end (the floor under the contract check)', () => {
    const g = game();
    const scene: ExecScene = { ...placeholder('knife'), placeholder: false, kill: null, killAt: 0.3, hooks: { frame: () => {} } };
    g.x.scenes = [scene];
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'knife');
    g.run(0.8);
    expect(s.e.alive).toBe(false);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
  });

  it('a hook kill due at the very end gets its frame and is the one kill', () => {
    const g = game();
    const hookKills: number[] = [];
    const scene: ExecScene = {
      ...placeholder('knife'), placeholder: false, kill: null, killAt: 0.45,
      hooks: { frame: (api, t) => { if (t >= 0.45 && api.enemy.alive) { hookKills.push(t); api.killNow({ type: 'slash', region: 'chest', at: 'sternum', dir: [0, 0, -1], force: 40, over: 20 }); } } },
    };
    g.x.scenes = [scene];
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.startOn(s, 'knife');
    g.run(0.8);
    expect(hookKills.length).toBe(1);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
  });

  it('no offer and no prompt while a grenade cooks, or once his stand spot is blocked', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.run(0.2);
    expect(g.x.hold.offer()).toBe(true);
    (g.weapons as { grenadeCooking?: boolean }).grenadeCooking = true;
    g.frame();
    expect(g.x.hold.offer()).toBe(false);
    expect(g.x.focused).toBeNull();
    (g.weapons as { grenadeCooking?: boolean }).grenadeCooking = false;
    g.run(0.2);
    expect(g.x.focused).toBe(s);
    (physics as { overlapCapsule: () => boolean }).overlapCapsule = () => true;
    try {
      g.frame();
      expect(g.x.hold.offer()).toBe(false);
      expect(g.x.focused).toBeNull();
      expect(g.x.startOn(s, 'pistol')).toBe(false);
    } finally {
      (physics as { overlapCapsule: () => boolean }).overlapCapsule = () => false;
    }
  });

  it('rejects airborne wounded soldiers and unlanded ragdolls falling off a ledge even when skull <= 1.3 m above player feet', () => {
    const g = game();
    // Player stands on a 5 m ledge looking slightly downward at a wounded soldier falling past the ledge (floor at y = 0).
    g.player.position.set(0, 5, 5.6);
    g.player.eye.set(0, 6.62, 5.6);
    g.player.forward.set(0, -0.5, -0.866).normalize();

    const s = g.man('trooper', new THREE.Vector3(0, 5, 4));
    s.e.health = Math.round(s.e.maxHealth * 0.2);
    s.e.center.set(0, 5.4, 4);
    s.e.char.root.position.set(0, 5, 4);
    s.e.char.root.updateMatrixWorld(true);

    // 1) Non-ragdoll airborne soldier falling past the ledge: must NOT qualify as `hurt`.
    s.e.airborne = true;
    g.run(0.2);
    expect(g.x.focused).toBeNull();
    expect(g.x.hold.offer()).toBe(false);

    // 2) Physics ragdoll still in `'fall'` (`landed: false`, floor at y = 0): must NOT qualify as `downed`.
    s.e.downed = true;
    g.gore.downed.mockReturnValue({ center: new THREE.Vector3(0, 5.3, 4), standing: false, led: false, strength: 0, gap: 0, landed: false, groundY: 0 });
    g.run(0.2);
    expect(g.x.focused).toBeNull();

    // 3) Even if `landed: true` was forced, unsupported skull 5.3 m above its own y = 0 floor still fails floor support.
    g.gore.downed.mockReturnValue({ center: new THREE.Vector3(0, 5.3, 4), standing: false, led: false, strength: 0, gap: 0, landed: true, groundY: 0 });
    g.run(0.2);
    expect(g.x.focused).toBeNull();
  });

  it('only offers [F] Execute when an allowed scene passes its real placement (dist & anchor), never offering a guaranteed begin() failure', () => {
    const g = game();
    // Floor scenes with distinct real placements: body-anchored floorKnife (dist 0.62) vs skull-anchored stomp (dist 0.56).
    const floorKnife: ExecScene = {
      ...placeholder('floorKnife'),
      placeholder: false,
      bodies: ['floor'],
      framing: { floor: { dist: 0.62, aim: 'head', drop: 0.7 } },
    };
    const stomp: ExecScene = {
      ...placeholder('stomp'),
      placeholder: false,
      bodies: ['floor', 'downed'],
      framing: { floor: { dist: 0.56, aim: 'head', drop: 0.14 }, downed: { dist: 0.56, aim: 'head', drop: 0.14 } },
    };
    g.x.scenes = [floorKnife, stomp];
    const s = g.man('trooper', new THREE.Vector3(0, 0, 4));
    s.injuries.floored = true;
    s.e.center.set(0, 0.25, 4);
    // Lay his body sideways on the floor so body-anchored (0.62) and skull-anchored (0.56) spots are distinct.
    s.e.char.bones[HB.hips]!.position.set(0, 0.16, 0);
    s.e.char.bones[HB.hips]!.rotation.z = 1.4;
    s.e.char.root.updateMatrixWorld(true);
    const headW = new THREE.Vector3().setFromMatrixPosition(s.e.char.bones[HB.head]!.matrixWorld);
    g.player.position.set(0, 0, 5.6);
    g.player.eye.set(0, 1.62, 5.6);
    g.player.forward.set(0, -0.6, -0.8).normalize();

    const origOverlap = physics.overlapCapsule;
    try {
      // Tight space: ONLY a generic 0.56 m spot around s.e.position is clear, while floorKnife's real 0.62 m
      // spot and EVERY skull-anchored stomp spot around headW are blocked!
      (physics as { overlapCapsule: (a: THREE.Vector3) => boolean }).overlapCapsule = (a: THREE.Vector3) => {
        return Math.hypot(a.x - s.e.position.x, a.z - (s.e.position.z + 0.56)) > 0.03;
      };
      g.run(0.2);
      expect(g.x.focused).toBeNull();
      expect(g.x.hold.offer()).toBe(false);
      expect(g.x.hold.begin()).toBe(false);

      // Now unblock ONLY the skull-anchored stomp spot (around headW) while keeping body-anchored floorKnife blocked:
      // prompt IS offered and begin() immediately starts stomp instead of failing on floorKnife!
      (physics as { overlapCapsule: (a: THREE.Vector3) => boolean }).overlapCapsule = (a: THREE.Vector3) => {
        const dHead = Math.hypot(a.x - headW.x, a.z - headW.z);
        return dHead > 0.72;
      };
      g.run(0.2);
      expect(g.x.focused).toBe(s);
      expect(g.x.hold.offer()).toBe(true);
      expect(g.x.hold.begin()).toBe(true);
      expect(g.x.active).toBe(true);
      expect(g.x.metrics.id).toBe('stomp');
    } finally {
      (physics as { overlapCapsule: () => boolean }).overlapCapsule = origOverlap;
    }
  });

  it('shows a standalone [F] Execute when Prisoners prompts a different nearby prisoner, and clears the joined label on the same frame when turning away', () => {
    const g = game();
    // Prisoner B is slightly closer (1.3 m) to the side; Prisoner A is slightly farther (1.8 m) directly under the crosshair.
    const a = g.man('trooper', new THREE.Vector3(0, 0, 3.8));
    const b = g.man('trooper', new THREE.Vector3(0.95, 0, 4.45));
    g.surrender(a);
    g.surrender(b);
    g.player.position.set(0, 0, 5.6);
    g.player.eye.set(0, 1.62, 5.6);
    g.player.forward.set(0, -0.25, -0.97).normalize();

    g.run(0.2);
    g.o.captives.update(1 / 60);

    // Executions focuses better-aligned A, while Prisoners prompts closer B.
    expect(g.x.focused).toBe(a);
    expect(g.o.captives.promptTarget()).toBe(b);
    const calls = g.hud.follow.mock.calls as unknown as [THREE.Vector3, string, string][];
    const onA = calls.filter(c => c[0] === a.e.center).map(c => c[1]);
    const onB = calls.filter(c => c[0] === b.e.center).map(c => c[1]);
    // A gets a standalone [F] Execute prompt, and B gets only the E prisoner prompt without [F] Execute.
    expect(onA.some(l => /^\[.*\] Execute$/.test(l))).toBe(true);
    expect(onB.at(-1)).toMatch(/question · Hold .* to capture$/);

    // Single prisoner: turn out of the execution cone while staying inside the wider E cone (REACH_COS = 0.5).
    const g2 = game();
    const p = g2.man('trooper', new THREE.Vector3(0, 0, 4));
    g2.surrender(p);
    g2.run(0.2);
    g2.o.captives.update(1 / 60);
    const beforeTurn = (g2.hud.follow.mock.calls.at(-1) as unknown as [unknown, string])[1];
    expect(beforeTurn).toMatch(/· \[.*\] Execute$/);

    // Turn ~52 deg off-axis (flat dot ~0.62: inside both prisoners REACH_COS 0.55 and Sparta kick minDot 0.35).
    g2.player.forward.set(Math.sin(0.91), -0.1, -Math.cos(0.91)).normalize();
    g2.frame();
    g2.o.captives.update(1 / 60);
    expect(g2.x.focused).toBe(p);
    expect(g2.o.captives.promptTarget()).toBe(p);
    const at52 = (g2.hud.follow.mock.calls.at(-1) as unknown as [unknown, string])[1];
    expect(at52).toMatch(/· \[.*\] Execute$/);

    // Turn ~63 deg off-axis (flat dot ~0.45: outside prisoners 0.55 cone, still inside Sparta kick 0.35 cone -> standalone [F] Execute).
    g2.player.forward.set(Math.sin(1.10), -0.1, -Math.cos(1.10)).normalize();
    g2.frame();
    g2.o.captives.update(1 / 60);
    expect(g2.x.focused).toBe(p);
    expect(g2.o.captives.promptTarget()).toBeNull();
    const at63 = (g2.hud.follow.mock.calls.at(-1) as unknown as [unknown, string])[1];
    expect(at63).toMatch(/^\[.*\] Execute$/);

    // Turn ~75 deg off-axis (flat dot ~0.26 at 2 m, beyond pointBlank: outside both -> dropped on this exact frame).
    g2.player.forward.set(Math.sin(1.31), -0.1, -Math.cos(1.31)).normalize();
    g2.frame();
    g2.o.captives.update(1 / 60);
    expect(g2.x.focused).toBeNull();
    expect(g2.o.captives.promptTarget()).toBeNull();
  });

  it('matches the basic Sparta kick hitbox (reach, horizontal cone, point-blank arc, and immediate offer() between looks)', () => {
    const g = game();
    // Trooper kick body radius is 0.45 * 0.9 = 0.405 -> Sparta kick reach is 3.005 m.
    const s = g.man('trooper', new THREE.Vector3(0, 0, 4));
    s.injuries.condition = 'mortal';

    // Just inside Sparta kick reach (2.99 m) -> focused and offered.
    g.player.position.set(0, 0, 6.99);
    g.player.eye.set(0, 1.62, 6.99);
    g.player.forward.set(0, 0, -1);
    g.run(0.2);
    expect(g.x.focused).toBe(s);
    expect(g.x.hold.offer()).toBe(true);

    // Just outside Sparta kick reach (3.05 m) -> not focused.
    g.player.position.set(0, 0, 7.05);
    g.player.eye.set(0, 1.62, 7.05);
    g.frame();
    expect(g.x.focused).toBeNull();
    expect(g.x.hold.offer()).toBe(false);

    // 68 deg off-axis at 2.2 m (flat dot ~0.375 >= 0.35): focused; 72 deg (~0.309 < 0.35): dropped.
    g.player.position.set(0, 0, 6.2);
    g.player.eye.set(0, 1.62, 6.2);
    const a68 = (68 * Math.PI) / 180;
    g.player.forward.set(Math.sin(a68), 0, -Math.cos(a68));
    // Step a single frame (inside LOOK_EVERY = 0.1 s): offer() must still refresh and catch s with no dead window!
    g.frame();
    expect(g.x.hold.offer()).toBe(true);
    expect(g.x.focused).toBe(s);
    const a72 = (72 * Math.PI) / 180;
    g.player.forward.set(Math.sin(a72), 0, -Math.cos(a72));
    g.frame();
    expect(g.x.focused).toBeNull();

    // Point-blank wide arc (1.2 m <= 1.3 + 0.405 = 1.705 m): 88 deg off-axis (dot ~0.035 >= -0.05) still executes!
    g.player.position.set(0, 0, 5.2);
    g.player.eye.set(0, 1.62, 5.2);
    const a88 = (88 * Math.PI) / 180;
    g.player.forward.set(Math.sin(a88), 0, -Math.cos(a88));
    g.frame();
    expect(g.x.hold.offer()).toBe(true);
    expect(g.x.hold.begin()).toBe(true);
    expect(g.x.active).toBe(true);
  });

  it('surrendering enemies always show an execute prompt and execute (transition tick, 3.05 m edge, hurt->surrender flip, prisoners=0)', () => {
    // 1) Transition tick: fate flipped to 'surrender' before surrender.enter() ran onSurrender().
    const g1 = game();
    const t = g1.man('trooper', new THREE.Vector3(0, 0, 4));
    t.squad.leave(t);
    t.fate = 'surrender';
    expect(t.surrendered).toBe(false);
    g1.run(0.2);
    expect(g1.x.focused).toBe(t);
    const call1 = g1.hud.follow.mock.calls.at(-1) as unknown as [THREE.Vector3, string, string];
    expect(call1[1]).toMatch(/^\[.*\] Execute$/);
    expect(g1.x.hold.begin()).toBe(true);
    expect(g1.x.metrics.body).toBe('kneel');

    // 2) Edge of Prisoners [E] range (3.05 m, past old 2.8 m cap): joined prompt carries [F] Execute and F executes.
    const g2 = game();
    const p = g2.man('trooper', new THREE.Vector3(0, 0, 4));
    g2.surrender(p);
    g2.player.position.set(0, 0, 7.05);
    g2.player.eye.set(0, 1.62, 7.05);
    g2.player.forward.set(0, 0, -1);
    g2.run(0.2);
    g2.o.captives.update(1 / 60);
    expect(g2.x.focused).toBe(p);
    const edgeLabel = (g2.hud.follow.mock.calls.at(-1) as unknown as [unknown, string])[1];
    expect(edgeLabel).toMatch(/question · Hold .* to capture · \[.*\] Execute$/);
    expect(g2.x.hold.begin()).toBe(true);

    // 3) State flip hurt -> surrendered between LOOK_EVERY ticks keeps focus on the same frame without dropping prompt.
    const g3 = game();
    const h = g3.man('trooper', new THREE.Vector3(0, 0, 4));
    h.e.health = Math.round(h.e.maxHealth * 0.3);
    g3.run(0.2);
    expect(g3.x.focused).toBe(h);
    g3.surrender(h);
    g3.frame();
    g3.o.captives.update(1 / 60);
    expect(g3.x.focused).toBe(h);
    const flipLabel = (g3.hud.follow.mock.calls.at(-1) as unknown as [unknown, string])[1];
    expect(flipLabel).toMatch(/· \[.*\] Execute$/);

    // 4) If o.prisoners counter is 0, promptTarget() returns null so Executions still displays standalone [F] Execute.
    const g4 = game();
    const z = g4.man('trooper', new THREE.Vector3(0, 0, 4));
    z.squad.leave(z);
    z.fate = 'surrender';
    z.surrendered = true;
    g4.o.prisoners = 0;
    g4.run(0.2);
    g4.o.captives.update(1 / 60);
    expect(g4.o.captives.promptTarget()).toBeNull();
    expect(g4.x.focused).toBe(z);
    const soloLabel = (g4.hud.follow.mock.calls.at(-1) as unknown as [unknown, string])[1];
    expect(soloLabel).toMatch(/^\[.*\] Execute$/);
  });
});

// The blade history uses both cameras to turn view space into the world.
function bladeCameras(g: ReturnType<typeof game>, viewScene = new THREE.Scene()) {
  const camera = new THREE.PerspectiveCamera(76, 1.6, 0.05, 100);
  const viewCamera = new THREE.PerspectiveCamera(76, 1.6, 0.01, 10);
  camera.updateMatrixWorld(true);
  viewCamera.updateMatrixWorld(true);
  const base = g.ctx.render as unknown as Record<string | symbol, unknown>;
  (g.ctx as { render: unknown }).render = new Proxy({}, { get: (_t, key) => (key === 'camera' ? camera : key === 'viewCamera' ? viewCamera : key === 'viewScene' ? viewScene : base[key]) });
}

describe('paired recovery scenes on the execution core', () => {
  function braced(scene: ExecScene) {
    const g = game();
    const viewScene = new THREE.Scene();
    bladeCameras(g, viewScene);
    const hands = realHands();
    Object.assign(g.ctx.viewmodel, { execHands: hands });
    const burst = vi.fn(() => true);
    Object.assign(g.gore, { kneeBurstHead: burst });
    g.weapons.current = scene.weapons?.[0] ?? 'knife';
    if (scene.id === 'furrowFours') Object.assign(g.weapons, { fitted: new Set(['furrowBayonet']) });
    g.x.scenes = foursScenes;
    const s = g.man();
    s.e.health = .4 * s.e.maxHealth;
    Object.assign(s.e.char.anim, { recoveryPose: 'fours' });
    expect(g.x.startOn(s, scene.id)).toBe(true);
    return { ...g, s, viewScene, burst, hands };
  }

  for (const scene of foursScenes) it(scene.id + ' marks the right region at impact, hands off and releases once', () => {
    const g = braced(scene);
    const head = scene.kill!.region === 'head';
    const hits: DamageInfo[] = [];
    g.ctx.events.on('enemy:killed', e => hits.push(e.damage));
    g.run(scene.killAt - .04);
    expect(g.burst).not.toHaveBeenCalled();
    expect(g.gore.wound).not.toHaveBeenCalled();
    expect(g.x.ownsPose(g.s.e as Enemy)).toBe(true);
    g.frame(.06);
    expect(g.s.e.alive).toBe(true);
    expect((g.s.e as Enemy).doomed).toBe(true);
    if (head) expect(g.burst).toHaveBeenCalledOnce();
    else expect(g.gore.wound).toHaveBeenCalledWith(g.s.e.char, expect.objectContaining({
      region: 'chest', bone: HB.chest, ...(scene.blade ? { stab: expect.objectContaining({through:true}) } : {}),
    }), 1);
    g.run(scene.length);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ source: 'execute_' + scene.id, bone: head ? HB.head : HB.chest });
    expect(g.events['execution:kill']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
    expect(g.player.parked || g.hands.owns).toBe(false);
    expect(g.viewScene.children).toHaveLength(0);
  });

  it('removes both view layers if reset during the windup', () => {
    const g = braced(foursScenes[0]!);
    g.run(.25);
    expect(g.viewScene.children).toHaveLength(2);
    g.x.reset();
    expect(g.s.e.alive).toBe(true);
    expect(g.s.executing).toBeNull();
    expect(g.viewScene.children).toHaveLength(0);
    expect(g.player.parked || g.hands.owns).toBe(false);
  });

  describe('landing on a real physics floor', () => {
    let floor: Physics;
    beforeAll(async () => {
      floor = await Physics.create();
      floor.addStaticBox(new THREE.Vector3(0, -.5, 0), new THREE.Vector3(30, .5, 30), null, 'concrete');
      floor.flushQueries();
    });

    for (const scene of foursScenes) it(scene.id + ' settles where the animation landed', () => {
      const g = braced(scene);
      const char = g.s.e.char;
      // The interrupted get-up is still on the animator while the scene owns the drawn bones.
      const anim = new HumanoidAnimator(char.bones, char.rig, archetypeById('trooper'), char.root, char.severed, () => false);
      anim.getUp('prone', 1.25, .5, .36);
      Object.assign(char, { anim });
      const ctx = makeCtx({ physics: floor, render: {
        scene: char.root.parent, decals: { add() {}, splat() {}, clear() {} },
      } as unknown as Ctx['render'] });
      const gore = createGoreSystem(ctx);
      gore.init();
      Object.assign(g.gore, { ragdoll: gore.ragdoll.bind(gore), handOver: gore.handOver.bind(gore) });
      try {
        g.run(scene.ragdollAt! + .01);
        expect(gore.owns(char)).toBe(true);
        const hips = char.bones[HB.hips]!;
        const start = hips.getWorldPosition(new THREE.Vector3());
        const at = new THREE.Vector3();
        let travel = 0;
        for (let i = 0; i < 90; i++) {
          g.frame();
          ctx.time.tick(1 / 60);
          floor.step(ctx.time.dt);
          gore.update();
          travel = Math.max(travel, hips.getWorldPosition(at).distanceTo(start));
        }
        expect(start.y).toBeLessThan(.25);
        expect(travel).toBeLessThan(.25);
      } finally {
        gore.clear();
      }
    });
  });
});

describe('Furrow scenes on the execution core', () => {
  function setup(scene: ExecScene) {
    const g = game();
    bladeCameras(g);
    const hands = realHands();
    Object.assign(g.ctx.viewmodel, { execHands: hands });
    Object.assign(g.ctx.audio, { duck: vi.fn() });
    Object.assign(g.weapons, { current: 'furrow', fitted: new Set(['furrowBayonet', 'furrowLong', 'furrowScope']) });
    g.x.scenes = furrowScenes;
    const s = g.man();
    if (scene.ground) {
      s.injuries.floored = true;
      s.e.center.set(0, 0.25, 4);
      layDown(s.e.char, 'front');
    } else s.injuries.condition = 'mortal';
    expect(g.x.startOn(s, scene.id)).toBe(true);
    return { ...g, s, hands };
  }

  for (const scene of furrowScenes) it(scene.id + ' carries the fitted model, scores once and releases the arms', () => {
    const g = setup(scene);
    g.run(0.32);
    const m = g.hands.prop('furrow');
    expect(m.root.visible && g.hands.R.shown && g.hands.L.shown).toBe(true);
    expect(m.parts.scope!.visible).toBe(true);
    expect(m.parts.longBarrel!.visible).toBe(true);
    expect(m.parts.bayonet!.position.z).toBeCloseTo(-0.16);
    expect(m.parts.strip!.visible).toBe(false);
    expect(g.events['execution:kill']).toBe(0);
    g.run(scene.length - 0.26);
    expect(g.x.readMetrics().id).toBe(scene.id);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
    expect(g.player.parked || g.hands.owns || m.root.visible).toBe(false);
  });

  it('Corkscrew layers the recording on the roll and cuts every dry layer before the report', () => {
    const scene = furrowScenes.find(s => s.id === 'furrowTwist')!;
    const g = setup(scene);
    const starts: string[] = [], stops: string[] = [];
    const play = vi.fn((id: string) => {
      if (id === 'furrow_shot') expect(stops.slice().sort()).toEqual(starts.slice().sort());
    });
    Object.assign(g.ctx.audio, {
      play,
      playTracked(id: string, opts: { dry?: boolean }) {
        expect(opts.dry).toBe(true);
        starts.push(id);
        return { startedAt: 0, stop(fade: number) { expect(fade).toBe(0); stops.push(id); } };
      },
    });
    g.frame(scene.killAt - 0.38);
    expect(starts).toEqual([]);
    g.frame(0.03);
    expect(starts).toEqual(['exec_corkscrew_crack', 'katana_exec_stab_twist']);
    g.frame(0.32);
    expect(starts).toEqual(['exec_corkscrew_crack', 'katana_exec_stab_twist', 'bone_crack', 'exec_neck_snap']);
    expect(stops).toEqual([]);
    g.frame(0.09);
    g.run(scene.length);
    expect(stops).toHaveLength(4);
    const sounds = play.mock.calls.map(([id]) => id);
    expect(sounds).toContain('furrow_shot');
    expect(sounds).toContain('head_burst');
    expect(sounds).not.toContain('exec_chop_break');
  });

  it('Corkscrew drops expired sounds on a long frame and cuts live sounds on reset', () => {
    const scene = furrowScenes.find(s => s.id === 'furrowTwist')!;
    const stop = vi.fn(), playTracked = vi.fn(() => ({ startedAt: 0, stop }));
    const skipped = setup(scene);
    Object.assign(skipped.ctx.audio, { playTracked });
    skipped.frame(scene.killAt + 0.02);
    expect(skipped.events['execution:kill']).toBe(1);
    expect(playTracked).not.toHaveBeenCalled();
    const interrupted = setup(scene);
    Object.assign(interrupted.ctx.audio, { playTracked });
    interrupted.frame(scene.killAt - 0.1);
    interrupted.x.reset();
    expect(stop).toHaveBeenCalledTimes(4);
    expect(stop).toHaveBeenCalledWith(0);
  });

  for (const [id, shot, burst] of [
    ['furrowRam', false, false], ['furrowLift', true, false], ['furrowTwist', true, true], ['furrowReap', false, false],
  ] as const) it(id + ' holds the kill for the second beat, even across a long frame', () => {
    const scene = furrowScenes.find(s => s.id === id)!;
    const g = setup(scene);
    const sounds = vi.fn(), flash = vi.fn(), head = vi.fn(), motion = vi.fn(() => true);
    const dent = vi.fn(), open = vi.fn(), bleed = vi.fn(), jet = vi.fn();
    const leg = vi.fn(), clear = vi.fn();
    Object.assign(g.ctx.viewmodel, { poseExecLeg: leg, clearExecLeg: clear });
    Object.assign(g.gore, { kneeBurstHead: head, handOver: motion, dentFace: dent, tearOpen: open, bleedWound: bleed });
    Object.assign(g.ctx.audio, { play: sounds });
    g.ctx.fx = Object.create(g.ctx.fx, { muzzleFlash: { value: flash }, bloodJet: { value: jet } });
    const hits: DamageInfo[] = [];
    g.ctx.events.on('enemy:killed', e => hits.push(e.damage));
    g.run(scene.killAt - 0.04);
    expect(g.events['execution:kill']).toBe(0);
    expect(g.s.e.alive).toBe(true);
    expect(flash).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
    expect(dent).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(bleed).not.toHaveBeenCalled();
    expect(jet).not.toHaveBeenCalled();
    if (id === 'furrowTwist') {
      const cracks = sounds.mock.calls.map(([key]) => key).filter(k => k === 'bone_crack' || k === 'exec_neck_snap');
      expect(cracks).toEqual(['bone_crack', 'exec_neck_snap']);
    }
    g.frame(0.075);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.type).toBe(shot ? 'bullet' : 'melee');
    expect(hits[0]!.region).toBe(id === 'furrowLift' ? 'abdomen' : id === 'furrowRam' ? 'chest' : 'head');
    expect(dent).toHaveBeenCalledTimes(Number(id === 'furrowReap'));
    expect(open).toHaveBeenCalledTimes(Number(id === 'furrowLift'));
    if (id === 'furrowLift') {
      const [char, start, end, damage] = open.mock.calls[0]!;
      expect(char).toBe(g.s.e.char);
      expect(start.distanceTo(end)).toBeGreaterThan(0.25);
      expect(damage).toMatchObject({ region: 'abdomen', bone: HB.spine, type: 'bullet', amount: 0 });
      expect(start.clone().lerp(end, 0.5).distanceTo(damage.point)).toBeLessThan(0.001);
    }
    expect(motion).toHaveBeenCalledOnce();
    expect(g.gore.fling).toHaveBeenCalledWith(g.s.e.char, expect.any(THREE.Vector3), 1);
    g.run(scene.length);
    expect(flash).toHaveBeenCalledTimes(Number(shot));
    expect(sounds.mock.calls.filter(([key]) => key === 'furrow_shot')).toHaveLength(Number(shot));
    expect(head).toHaveBeenCalledTimes(Number(burst));
    expect(leg.mock.calls.length > 0).toBe(id === 'furrowRam');
    if (id === 'furrowRam') {
      expect(clear).toHaveBeenCalled();
      expect(jet).toHaveBeenCalledTimes(2);
      expect(bleed).toHaveBeenCalledExactlyOnceWith(g.s.e.char, HB.chest, expect.any(THREE.Vector3), 3,
        expect.objectContaining({ zone: 'bayonet' }));
      expect(bleed.mock.invocationCallOrder[0]).toBeGreaterThan(g.gore.fling.mock.invocationCallOrder[0]!);
    }
    expect(g.events['execution:kill']).toBe(1);
  });

  it('carries the Switchback pulse from the throat to a seizing ragdoll', () => {
    const scene = furrowScenes.find(s => s.id === 'furrowSwitchback')!;
    const g = setup(scene);
    const spray = vi.fn(), hits: DamageInfo[] = [];
    Object.assign(g.gore, { throatSpray: spray });
    g.ctx.events.on('enemy:killed', e => hits.push(e.damage));
    g.run(scene.killAt + 0.055);
    expect(hits).toHaveLength(0);
    expect(spray).not.toHaveBeenCalled();
    g.run(scene.length);
    expect(spray).toHaveBeenCalledExactlyOnceWith(g.s.e.char, expect.any(THREE.Vector3), { pulse: true, vaporize: false });
    expect(g.gore.wound).toHaveBeenCalledWith(g.s.e.char, expect.objectContaining({
      bone: HB.neck, slicePlaneNormal: expect.any(THREE.Vector3),
    }), 1);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.deathSeize).toMatchObject({ kind: 'headshot', skipTonic: true });
    expect(g.gore.fling).not.toHaveBeenCalled();
  });

  it('puts the head back on its original pivot if Corkscrew stops mid-roll', () => {
    const g = setup(furrowScenes.find(s => s.id === 'furrowTwist')!);
    const head = g.s.e.char.bones[HB.head]!;
    const rest = head.position.clone();
    g.run(0.96);
    expect(head.position.distanceTo(rest)).toBeGreaterThan(0.01);
    g.x.reset();
    expect(head.position.distanceTo(rest)).toBeLessThan(1e-6);
    expect(g.s.e.alive).toBe(true);
  });

  it('clears the raised boot and the reversed grip on an interrupted finish', () => {
    for (const id of ['furrowRam', 'furrowReap']) {
      const scene = furrowScenes.find(s => s.id === id)!;
      const g = setup(scene);
      const leg = vi.fn(), clear = vi.fn();
      Object.assign(g.ctx.viewmodel, { poseExecLeg: leg, clearExecLeg: clear });
      g.run(scene.killAt - 0.09);
      if (id === 'furrowRam') expect(leg).toHaveBeenCalled();
      else expect(g.hands.propSocket('furrow')).not.toBe('gripR');
      g.x.reset();
      if (id === 'furrowRam') expect(clear).toHaveBeenCalled();
      expect(g.hands.propSocket('furrow')).toBe('gripR');
      expect(g.s.e.alive).toBe(true);
    }
  });

  it('puts away the second model and releases the victim when interrupted before impact', () => {
    const g = setup(furrowScenes[0]!);
    g.run(0.32);
    g.x.reset();
    expect(g.s.e.alive).toBe(true);
    expect(g.s.executing).toBeNull();
    expect(g.hands.propShown('furrow') || g.player.parked || g.hands.owns).toBe(false);
  });
});

describe('Claymore scenes on the execution core', () => {
  for (const scene of claymoreScenes) it(`${scene.id} kills once and hands control back`, () => {
    const g = game();
    bladeCameras(g);
    const play = vi.fn<Ctx['audio']['play']>();
    const duck = vi.fn<Ctx['audio']['duck']>();
    Object.assign(g.ctx.audio, { play, duck });
    const bloodJet = vi.fn<Ctx['fx']['bloodJet']>();
    const bloodSpray = vi.fn<NonNullable<Ctx['fx']['bloodSpray']>>();
    const bleedWound = vi.fn<NonNullable<Ctx['gore']['bleedWound']>>();
    g.ctx.fx = Object.create(g.ctx.fx, { bloodJet: { value: bloodJet }, bloodSpray: { value: bloodSpray } });
    Object.assign(g.gore, { bleedWound });
    const hands = realHands();
    Object.assign(g.ctx.viewmodel, { execHands: hands });
    g.weapons.current = 'greatsword';
    g.x.scenes = claymoreScenes;
    const s = g.man();
    if (scene.ground) {
      s.injuries.floored = true;
      s.e.center.set(0, 0.25, 4);
      layDown(s.e.char, 'front');
    } else s.injuries.condition = 'mortal';

    expect(g.x.startOn(s, scene.id)).toBe(true);
    g.run(scene.length + 0.05);
    expect(g.x.readMetrics().id).toBe(scene.id);
    expect(g.events['enemy:killed']).toBe(1);
    expect(g.events['execution:kill']).toBe(1);
    expect(g.events['execution:end']).toBe(1);
    expect(g.player.parked).toBe(false);
    expect(hands.owns).toBe(false);
    expect(duck).toHaveBeenCalledOnce();
    expect(duck.mock.calls[0]![1]).toBeGreaterThan(scene.killAt);
    const swing = scene.id === 'claymoreStake' ? 'claymore_thrust' : 'claymore_swing_heavy';
    const hit = scene.id === 'claymoreStake' ? 'claymore_flesh_hit' : 'claymore_chop_bisect';
    expect(play).toHaveBeenCalledWith(swing, expect.objectContaining({ position: undefined }));
    expect(play).toHaveBeenCalledWith(hit, expect.objectContaining({ position: expect.any(THREE.Vector3) }));
    if (scene.kill?.slice) {
      expect(g.gore.slice).toHaveBeenCalledOnce();
      const opts = (g.gore.slice.mock.calls[0]![3] as DamageInfo).sliceOpts!;
      if (scene.id === 'claymoreSaltire') {
        expect(opts.more).toHaveLength(1);
        expect(opts.instant).toBeFalsy();
      } else if (scene.id === 'claymoreCrownfall') {
        expect(opts.hinge).toBeTruthy();
        expect(opts.instant).toBeFalsy();
      } else expect(opts.instant).toBe(true);
    }
    if (scene.id === 'claymoreReaper' || scene.id === 'claymoreMillwheel') expect(g.gore.sever).toHaveBeenCalledTimes(2);
    if (scene.id === 'claymoreStake') {
      expect(bloodJet).toHaveBeenCalledTimes(2);
      const [point, dir, power] = bloodJet.mock.calls[0]!;
      const [pullPoint, pullDir, pullPower] = bloodJet.mock.calls[1]!;
      expect(power).toBeGreaterThan(1);
      expect(pullPower).toBeGreaterThan(1);
      expect(dir.y).toBeGreaterThan(0);
      expect(pullDir.y).toBeGreaterThan(0);
      expect(dir.x * pullDir.x + dir.z * pullDir.z).toBeLessThan(0);
      expect(bloodSpray).toHaveBeenCalledWith(point, expect.any(THREE.Vector3), 1, true);
      expect(bloodSpray).toHaveBeenCalledWith(pullPoint, pullDir, 1);
      expect(g.gore.wound).toHaveBeenCalledWith(s.e.char, expect.objectContaining({
        point, bone: HB.chest, stab: expect.objectContaining({ blade: 'claymore', through: true }),
      }), 1);
      expect(bleedWound).toHaveBeenCalledOnce();
      expect(bleedWound).toHaveBeenCalledWith(s.e.char, HB.chest, point, 3, expect.objectContaining({ normal: dir }));
      expect(bleedWound.mock.calls[0]![4]?.duration).toBeGreaterThan(0.5);
    }
  });
});

describe('the katana\'s core (katana plan piece E1)', () => {
  /** A Tachi stand-in for the hand layer: a root with the sockets the core reads, hung where a scene's hook puts it. */
  function tachi() {
    const root = new THREE.Group();
    const sock = (z: number, y = 0) => { const o = new THREE.Object3D(); o.position.set(0, y, z); root.add(o); return o; };
    // The turned holds: the plain socket turned half a turn about the hilt's line (x and y negated), as models/sword.ts has them.
    const turned = (z: number) => { const o = sock(z); o.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI); return o; };
    const sockets: Record<string, THREE.Object3D> = {
      guard: sock(0), tip: sock(-0.86), mono: sock(-0.66), gripR: sock(0.04), gripL: sock(0.19), gripRrev: sock(0.04),
      gripRturn: turned(0.04), gripLturn: turned(0.19),
    };
    new THREE.Scene().add(root);
    return { root, sockets, parts: {} };
  }
  /** The game with the katana in hand, the hand layer given a katana (piece E2's members as stand-ins). */
  function katanaGame(energy = false) {
    const g = game();
    (g.weapons as { current: string }).current = 'sword';
    (g.weapons as { fitted?: Set<string> }).fitted = new Set(energy ? ['swordEnergy'] : []);
    const model = tachi();
    let shown = false;
    const hands = g.hands as unknown as Record<string, unknown>;
    hands.root = new THREE.Group();
    hands.prop = (id: string) => (id === 'katana' ? model : undefined);
    hands.propShown = (id: string) => id === 'katana' && shown;
    hands.setProp = vi.fn((id: string, _hand: string, show: boolean) => { if (id === 'katana') shown = show; });
    hands.gripTarget = vi.fn((_id: string, socket: string, p: THREE.Vector3, q: THREE.Quaternion) => {
      // As ExecHands.gripTarget: a grip socket is the wrist frame of a hand on it (the hands' root is the identity here).
      const s = model.sockets[socket]!;
      s.updateWorldMatrix(true, false);
      s.matrixWorld.decompose(p, q, new THREE.Vector3());
    });
    hands.setKatana = vi.fn();
    hands.clipBlade = vi.fn();
    hands.bladeBlood = vi.fn();
    bladeCameras(g);
    const gore = g.gore as unknown as Record<string, unknown>;
    gore.flickLine = vi.fn();
    gore.cutLine = vi.fn();
    return { ...g, model };
  }
  const draw = (o: Partial<ExecScene> = {}): ExecScene => ({ ...placeholder('katanaDraw'), placeholder: false, ...o });

  it('the eight are registered and only offered with the katana: the smg picks an ordinary scene, the katana a katana one (C8)', () => {
    const g = game();
    const s = g.man();
    s.injuries.condition = 'mortal';
    g.x.scenes = g.x.scenes.map(sc => ({ ...sc, placeholder: false }));
    expect(g.x.startOn(s, null)).toBe(true);
    expect(g.x.metrics.id!.startsWith('katana')).toBe(false);
    g.run(1.5);
    const k = katanaGame();
    const t = k.man();
    t.injuries.condition = 'mortal';
    k.x.scenes = k.x.scenes.map(sc => ({ ...sc, placeholder: false }));
    expect(k.x.startOn(t, null)).toBe(true);
    expect(k.x.metrics.id!.startsWith('katana')).toBe(true);
    // Forced: a katana scene with another weapon in hand is not allowed, so the forced kind fails over to nothing forced.
    const h = game();
    const u = h.man();
    u.injuries.condition = 'mortal';
    expect(h.x.startOn(u, 'katanaRise')).toBe(true);
    expect(h.x.metrics.id).not.toBe('katanaRise');
  });

  it('PickFacts: energy with the energy blade fitted, armed while he holds his long gun (C7)', () => {
    const k = katanaGame(true);
    const s = k.man();
    s.injuries.condition = 'mortal';
    const facts = (k.x as unknown as { pickFacts(s: Soldier, st: string): { energy: boolean; armed: boolean } }).pickFacts(s, 'mortal');
    expect(facts.energy).toBe(true);
    expect(facts.armed).toBe(s.weapon === 'primary');
    s.weapon = 'none';
    expect((k.x as unknown as { pickFacts(s: Soldier, st: string): { armed: boolean } }).pickFacts(s, 'mortal').armed).toBe(false);
    // The energy blade counts only with the katana in hand.
    (k.weapons as { current: string }).current = 'smg';
    expect((k.x as unknown as { pickFacts(s: Soldier, st: string): { energy: boolean } }).pickFacts(s, 'mortal').energy).toBe(false);
  });

  it('the prop katana is the energy blade for the whole scene when the player\'s katana has it: set after own() resets it', () => {
    for (const energy of [true, false]) {
      const k = katanaGame(energy);
      const s = k.man();
      s.injuries.condition = 'mortal';
      // As ExecHands: own() puts the prop back to steel, setKatana picks the blade.
      let propEnergy: boolean | null = null;
      const h = k.hands as unknown as { own(on: boolean): void; owns: boolean; setKatana: (o: { energy: boolean }) => void };
      h.own = (on: boolean) => { h.owns = on; if (on) propEnergy = false; };
      h.setKatana = o => { propEnergy = o.energy; };
      expect(k.x.startOn(s, 'katanaRise')).toBe(true);
      expect(propEnergy).toBe(energy);
      k.run(0.3);
      expect(propEnergy).toBe(energy);
    }
  });

  it('handoffJump leaves out a head cut off on the kill frame, and still counts one that only jumps', () => {
    for (const cutOff of [true, false]) {
      const k = katanaGame();
      const s = k.man();
      s.injuries.condition = 'mortal';
      const base = placeholder('katanaRise');
      let cutDone = false;
      // As gore does: the head taken off (it leaves with the piece, or collapses) and its region marked severed.
      (k.gore as unknown as { sever: unknown }).sever = vi.fn((char: CharacterInstance) => {
        char.bones[HB.head]!.position.y += 0.09;
        char.root.updateMatrixWorld(true);
        if (cutOff) (char.severed as Set<string>).add('head');
        return null;
      });
      k.x.scenes = [{
        ...base, placeholder: false, killAt: 0.5, length: 0.8, drawAt: 0.65, props: [],
        hooks: { frame: (api, t) => { if (!cutDone && t >= 0.5) { cutDone = true; api.sever('head'); } } },
      }];
      expect(k.x.startOn(s, 'katanaRise')).toBe(true);
      k.run(0.7);
      const m = k.x.readMetrics();
      if (cutOff) expect(m.handoffJump).toBeLessThan(1);
      else expect(m.handoffJump).toBeGreaterThan(8);
    }
  });

  it('api.sever with the energy blade cuts as the energy blade: the damage vaporizes (gore cauterizes the stump)', () => {
    for (const energy of [true, false]) {
      const k = katanaGame(energy);
      const s = k.man();
      s.injuries.condition = 'mortal';
      const sever = vi.fn(() => null);
      (k.gore as unknown as { sever: unknown }).sever = sever;
      let done = false;
      k.x.scenes = [{ ...placeholder('katanaRise'), placeholder: false, props: [],
        hooks: { frame: (api) => { if (!done) { done = true; api.sever('head'); } } } }];
      expect(k.x.startOn(s, 'katanaRise')).toBe(true);
      k.run(0.1);
      expect(sever).toHaveBeenCalledTimes(1);
      const d = (sever.mock.calls[0] as unknown as [unknown, unknown, DamageInfo])[2];
      expect(d.vaporize === true).toBe(energy);
    }
  });

  it('keepsGun: his gun stays in his hands until api.dropGun throws it (C7)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    s.weapon = 'primary';
    const drop = vi.spyOn(k.o, 'dropWeapon');
    let threw = -1;
    k.x.scenes = [draw({
      id: 'katanaDisarm', bodies: ['stand'], steps: undefined, camera: [], keepsGun: true, length: 0.6, drawAt: 0.45, killAt: 0.4,
      framing: { stand: { dist: 0.9, aim: 'sternum', drop: 0 } },
      cues: [{ t: 0.3, call: 'knock' }],
      hooks: { cue: (api, name) => { if (name === 'knock') { threw = s.weapon === 'primary' ? 1 : 0; api.dropGun([0, 0.3, 1], 4); } } },
    })];
    expect(k.x.startOn(s, 'katanaDisarm')).toBe(true);
    k.run(0.2);
    expect(drop).not.toHaveBeenCalled();
    expect(s.weapon).toBe('primary');
    k.run(0.2);
    expect(threw).toBe(1);
    expect(drop).toHaveBeenCalledTimes(1);
    expect(s.weapon).toBe('none');
    // Without keepsGun it drops at the start, as before.
    const g = katanaGame();
    const t = g.man();
    t.injuries.condition = 'mortal';
    t.weapon = 'primary';
    const d2 = vi.spyOn(g.o, 'dropWeapon');
    g.x.scenes = [draw({ steps: undefined, camera: [], length: 0.6, drawAt: 0.45, framing: { stand: { dist: 0.9, aim: 'sternum', drop: 0 } } })];
    expect(g.x.startOn(t, 'katanaDraw')).toBe(true);
    expect(d2).toHaveBeenCalledTimes(1);
  });

  it('a thrown gun leaves the floor-gun list at the asked speed', async () => {
    const { DroppedWeapons } = await import('../dropped');
    const scene = new THREE.Scene();
    const dropped = new DroppedWeapons({ render: { scene }, world: { nav: { groundHeight: () => -10 } } } as unknown as Ctx);
    const hand = new THREE.Bone();
    scene.add(hand);
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.6), new THREE.MeshBasicMaterial());
    hand.add(gun);
    const e = { velocity: new THREE.Vector3(), char: { props: [{ bone: HB.handR, object: gun }] } } as unknown as Enemy;
    const at = dropped.drop(e)!;
    const v = new THREE.Vector3(0, 1, 4);
    expect(dropped.fling(at, v)).toBe(true);
    const before = at.clone();
    dropped.update(0.05);
    // 4 m/s along z for 0.05 s: 0.2 m.
    expect(at.z - before.z).toBeCloseTo(0.2, 2);
    expect(dropped.fling(new THREE.Vector3(), v)).toBe(false);
  });

  it('steps: the player is carried along every key within 2 cm, and the scene is refused when a key is blocked (C4)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    k.x.scenes = [draw()];
    expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
    const run = (k.x as unknown as { run: { spot: THREE.Vector3; spotYaw: number } }).run;
    const spot = run.spot.clone();
    const yaw = run.spotYaw;
    // On the spot until the first key (0.30), then on the last (2.9 m on, 0.45 m left) from 0.42.
    k.run(0.29);
    expect(k.player.position.distanceTo(spot)).toBeLessThan(0.02);
    k.run(0.16);
    const end = spot.clone().add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(2.9))
      .add(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(-0.45));
    expect(k.player.position.distanceTo(end)).toBeLessThan(0.02);
    // He is now behind the player: 1.5 m past him.
    expect(k.player.position.z).toBeLessThan(s.e.position.z - 1.4);
    expect(k.x.metrics.stepErr).toBeLessThan(2);
    k.run(0.6);
    expect(k.player.parked).toBe(false);

    // A wall: every capsule more than 1.45 m from him is blocked, so the dash's end never fits.
    const g = katanaGame();
    const t = g.man();
    t.injuries.condition = 'mortal';
    g.x.scenes = [draw()];
    const orig = physics.overlapCapsule;
    try {
      (physics as { overlapCapsule: (c: THREE.Vector3) => boolean }).overlapCapsule = (c: THREE.Vector3) => Math.hypot(c.x - t.e.position.x, c.z - t.e.position.z) > 1.45;
      expect(g.x.startOn(t, 'katanaDraw')).toBe(false);
      // The sweep: a post in the path.
      (physics as { overlapCapsule: () => boolean }).overlapCapsule = orig;
      (physics as { sweepCapsule: () => unknown }).sweepCapsule = () => ({ fraction: 0.5 });
      expect(g.x.startOn(t, 'katanaDraw')).toBe(false);
    } finally {
      (physics as { overlapCapsule: unknown }).overlapCapsule = orig;
      (physics as { sweepCapsule: () => unknown }).sweepCapsule = () => null;
    }
    // Free again: it plays (a frame on, so the check is made afresh).
    g.frame();
    expect(g.x.startOn(t, 'katanaDraw')).toBe(true);
  });

  it('free: 1 holds the look within 0.5 degree while the player moves; back at 0 it aims at him again (C5)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    // The dash with the kill after the look comes back (the placeholder kills before the dash).
    k.x.scenes = [draw({ killAt: 0.88, length: 0.9, drawAt: 0.75 })];
    expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
    k.run(0.33);
    // 0.33 to 0.50: free 1 (the ramp ends at 0.32; the way back starts at 0.50), the player carried past him.
    const yaw0 = k.player.yaw, pitch0 = k.player.pitch;
    const from = k.player.position.clone();
    let worst = 0;
    for (let i = 0; i < 9; i++) {
      k.frame();
      worst = Math.max(worst, Math.abs(wrapAngle(k.player.yaw - yaw0)), Math.abs(k.player.pitch - pitch0));
    }
    expect(k.player.position.distanceTo(from)).toBeGreaterThan(1.2);
    expect(THREE.MathUtils.radToDeg(worst)).toBeLessThan(0.5);
    // By 0.80 free is 0: the look is on his sternum again, turned the short way (he is behind the player now).
    k.run(0.33);
    const aim = victimPoint(s.e.char, 'sternum', undefined, new THREE.Vector3()).sub(k.player.eye).normalize();
    expect(THREE.MathUtils.radToDeg(Math.acos(Math.min(1, aim.dot(k.player.forward))))).toBeLessThan(1);
    expect(Math.abs(wrapAngle(k.player.yaw - yaw0))).toBeGreaterThan(2.5);
  });

  it('the yaw is wrapped when a scene ends past a full turn, and the look does not move after (C5)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    const turn = 2 * Math.PI + 0.3;
    k.x.scenes = [draw({ steps: undefined, length: 0.9, drawAt: 0.75, framing: { stand: { dist: 0.9, aim: 'sternum', drop: 0 } },
      camera: [{ t: 0.3, yaw: 0 }, { t: 0.6, yaw: turn }, { t: 0.9, yaw: turn }] })];
    const yawStart = k.player.yaw;
    expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
    let lastYaw = 0;
    let lastFwd = new THREE.Vector3();
    for (let i = 0; i < 300 && k.x.active; i++) {
      lastYaw = k.player.yaw;
      lastFwd = k.player.forward.clone();
      k.frame();
    }
    expect(k.x.active).toBe(false);
    // In the scene the yaw ran past a full turn; after, within half a turn of where it started, and looking the same way.
    expect(Math.abs(lastYaw - yawStart)).toBeGreaterThan(Math.PI * 1.5);
    expect(Math.abs(k.player.yaw - yawStart)).toBeLessThanOrEqual(Math.PI + 1e-9);
    expect(Math.abs(wrapAngle(k.player.yaw - lastYaw))).toBeLessThan(1e-6);
    expect(k.player.forward.dot(lastFwd)).toBeGreaterThan(0.9999);
    k.run(0.6);
    expect(k.x.readMetrics().lookAfter).toBeLessThan(0.01);
  });

  it('a slice kill reaches gore with its plane within 0.5 degree, the options for E3, and vaporize with the energy blade (C6)', () => {
    for (const energy of [false, true]) {
      const k = katanaGame(energy);
      const s = k.man();
      s.injuries.condition = 'mortal';
      const base = placeholder('katanaRise');
      k.x.scenes = [{ ...base, placeholder: false, kill: { ...base.kill!, type: 'slash', slice: { at: 'sternum', off: [0, -0.1, 0], normal: [0.8, -0.6, 0] }, more: [{ at: 'belly', normal: [0, 1, 0] }], hold: 0.3, part: 0.5 } }];
      let yaw = NaN;
      k.ctx.events.on('execution:kill', e => { yaw = e.enemy.yaw; });
      expect(k.x.startOn(s, 'katanaRise')).toBe(true);
      k.run(0.6);
      const slice = k.gore.slice as unknown as { mock: { calls: [unknown, THREE.Vector3, THREE.Vector3, DamageInfo & { sliceOpts?: { hold?: number; part?: number; more?: unknown[] } }][] } };
      expect(slice.mock.calls).toHaveLength(1);
      const [, point, normal, d] = slice.mock.calls[0]!;
      const want = bodyDir(yaw, [0.8, -0.6, 0], new THREE.Vector3()).normalize();
      expect(THREE.MathUtils.radToDeg(normal.angleTo(want))).toBeLessThan(0.5);
      expect(point.distanceTo(d.point)).toBeLessThan(1e-9);
      expect(d.sliceOpts?.hold).toBe(0.3);
      expect(d.sliceOpts?.part).toBe(0.5);
      expect(d.sliceOpts?.more).toHaveLength(1);
      expect(d.vaporize === true).toBe(energy);
      expect(k.x.metrics.kills).toBe(1);
    }
    // No slice, the energy blade: still burned away (the weapon's own rule), and not with another weapon's scene.
    const k = katanaGame(true);
    const s = k.man();
    s.injuries.condition = 'mortal';
    k.x.scenes = [{ ...placeholder('katanaRise'), placeholder: false }];
    expect(k.x.startOn(s, 'katanaRise')).toBe(true);
    k.run(0.6);
    expect(k.gore.vaporize).toHaveBeenCalledTimes(1);
  });

  it('ground: the stab stands beside his chest where he lies and leaves his body alone (C3 is the stomp\'s own tests)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.floored = true;
    s.injuries.condition = 'mortal';
    k.player.forward.set(0, -0.6, -0.8).normalize();
    k.run(0.2);
    const pos = s.e.position.clone();
    const ok = k.x.startOn(s, 'katanaStab');
    expect(ok).toBe(true);
    const run = (k.x as unknown as { run: { spot: THREE.Vector3; vAt: THREE.Vector3 } }).run;
    const core = victimPoint(s.e.char, 'core', undefined, new THREE.Vector3());
    expect(Math.hypot(run.spot.x - core.x, run.spot.z - core.z)).toBeCloseTo(placeholder('katanaStab').framing.floor!.dist, 2);
    expect(run.vAt.distanceTo(pos)).toBeLessThan(1e-6);
  });

  it('a hand keyed to the katana\'s other grip is put on it after the frame hook, and gripErrL reads it (C9)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    const base = placeholder('katanaRise');
    k.x.scenes = [{
      ...base, placeholder: false, killAt: 0.5, length: 0.8, drawAt: 0.65,
      props: [{ t: 0.01, prop: 'katana', hand: 'R', show: true, socket: 'gripR' }, { t: 0.6, prop: 'katana', hand: 'R', show: false }],
      left: [
        { t: 0, at: { view: [-0.24, -0.6, -0.3] }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: base.left[0]!.pose },
        { t: 0.25, at: { grip: 'katana', socket: 'gripL' }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: base.left[0]!.pose },
        { t: 0.5, at: { grip: 'katana', socket: 'gripL' }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: base.left[0]!.pose },
        { t: 0.6, at: { view: [-0.24, -0.6, -0.3] }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: base.left[0]!.pose },
      ],
      // The hook hangs the katana (the real layer does it in `solve`): the guard 40 cm ahead, the blade up and forward.
      hooks: { frame: () => { k.model.root.position.set(0.1, -0.1, -0.4); k.model.root.rotation.set(0.6, 0, 0); k.model.root.updateMatrixWorld(true); } },
    }];
    expect(k.x.startOn(s, 'katanaRise')).toBe(true);
    k.run(0.4);
    expect(k.hands.setProp).toHaveBeenCalledWith('katana', 'R', true, 'gripR');
    const gl = k.model.sockets.gripL!.getWorldPosition(new THREE.Vector3());
    expect(k.hands.L.position.distanceTo(gl)).toBeLessThan(1e-6);
    k.run(0.6);
    const m = k.x.readMetrics();
    expect(m.gripErrL).toBeLessThan(0.1);
  });

  it('gripErrL compares palm with palm on every grip socket, the turned ones too, and still sees a hand off its grip', () => {
    // A left hand exactly on its grip read 6.76 cm (the palm-to-wrist offset) when the palm was compared with the socket's
    // origin, which is the wrist. Each socket: the hand on it reads under 0.1 mm; the same hand moved 3 cm reads 3 cm.
    for (const socket of ['gripL', 'gripLturn']) {
      for (const off of [0, 0.03]) {
        const k = katanaGame();
        const s = k.man();
        s.injuries.condition = 'mortal';
        const base = placeholder('katanaRise');
        const key = (t: number) => ({ t, at: { grip: 'katana' as const, socket }, palm: [0, 0, -1] as [number, number, number], fingers: [0, 1, 0] as [number, number, number], pose: base.left[0]!.pose });
        const shift = new THREE.Vector3(off, 0, 0);
        const L = k.hands.L as { position: THREE.Vector3 };
        k.x.scenes = [{
          ...base, placeholder: false, killAt: 0.5, length: 0.8, drawAt: 0.65,
          props: [{ t: 0.01, prop: 'katana', hand: 'R', show: true, socket: 'gripR' }, { t: 0.6, prop: 'katana', hand: 'R', show: false }],
          left: [key(0), key(0.6)],
          hooks: { frame: () => { k.model.root.position.set(0.1, -0.1, -0.4); k.model.root.rotation.set(0.6, 0.3, 0.2); k.model.root.updateMatrixWorld(true); } },
        }];
        // The hand put off its grip after the core places it: shifted `off` metres, as a solver that missed would leave it.
        const solve = (k.hands as { solve: (...a: unknown[]) => void }).solve;
        (k.hands as { solve: (...a: unknown[]) => void }).solve = (...a: unknown[]) => { L.position.add(shift); solve.apply(k.hands, a); };
        expect(k.x.startOn(s, 'katanaRise')).toBe(true);
        k.run(0.5);
        const m = k.x.readMetrics();
        expect(m.gripErrL).toBeCloseTo(off * 100, 2);
      }
    }
  });

  it('the katana\'s numbers come back from metrics(): roll outside and inside the turns, a cut, the flick (C9)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    const base = placeholder('katanaRise');
    const r = k.model.root;
    k.x.scenes = [{
      ...base, placeholder: false, killAt: 0.7, length: 0.9, drawAt: 0.75,
      props: [{ t: 0.01, prop: 'katana', hand: 'R', show: true }, { t: 0.74, prop: 'katana', hand: 'R', show: false }],
      cuts: [{ from: 0.36, to: 0.44 }], turns: [{ from: 0.5, to: 0.6 }],
      cues: [...base.cues, { t: 0.66, call: 'flick' }],
      hooks: {
        cue: (api, name) => { if (name === 'flick') api.flick(1.2); },
        // A swing about the view's x axis (the edge, -Y, leads as the blade comes down), a 20 degree roll before it, a 90
        // degree twist in the turn window.
        frame: (_api, t) => {
          const a = t < 0.31 ? 1.4 * (t / 0.31) : t < 0.36 ? 1.4 : t < 0.44 ? 1.4 - 2.6 * ((t - 0.36) / 0.08) : -1.2;
          const roll = (t < 0.2 ? 0 : t < 0.3 ? (t - 0.2) * 2 : 0.2) + (t < 0.5 ? 0 : t < 0.6 ? (t - 0.5) * 15.7 : 1.57);
          r.position.set(0.1, -0.2, -0.3);
          r.quaternion.setFromEuler(new THREE.Euler(a, 0, roll, 'XYZ'));
          r.updateMatrixWorld(true);
        },
      },
    }];
    expect(k.x.startOn(s, 'katanaRise')).toBe(true);
    k.run(1.2);
    const m = k.x.readMetrics();
    expect(m.bladeRoll).toBeGreaterThan(5);
    expect(m.bladeTurn).toBeGreaterThan(80);
    expect(m.windup).toHaveLength(1);
    expect(m.cutTip).toHaveLength(1);
    expect(m.stop).toHaveLength(1);
    expect(m.cutTip[0]!.metres).toBeGreaterThan(0.5);
    expect(Number.isFinite(m.edgeLead)).toBe(true);
    expect(m.flick).not.toBeNull();
    expect(m.flick!.length).toBe(1.2);
    expect((k.gore as unknown as { flickLine: unknown }).flickLine).toHaveBeenCalledTimes(1);
  });

  it('re-lock never flips side: his bearing crossing straight behind the held look turns it smoothly (review fix 2)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    k.x.scenes = [draw({ killAt: 0.88, length: 0.9, drawAt: 0.75 })];
    expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
    k.run(0.5);
    // From 0.50 to 0.80 (free 1 back to 0) his body is slid across the line straight behind the look the player held through
    // the dash (the player ends 0.45 m to one side of where he stood), so the shortest way to him swaps sides mid-turn.
    const root = s.e.char.root;
    const x0 = root.position.x;
    let worst = 0;
    let crossed = 0;
    let side = 0;
    let prev = k.player.forward.clone();
    const r = (k.x as unknown as { run: { aimYaw: number; freeYaw: number } }).run;
    for (let i = 0; i < 20; i++) {
      root.position.x = x0 + 0.3 - (1.5 * i) / 19;
      root.updateMatrixWorld(true);
      k.frame();
      // The shortest way to him: which side it is on (it must swap once, near the half turn, for this test to mean anything).
      const raw = wrapAngle(r.aimYaw - r.freeYaw);
      if (side !== 0 && Math.sign(raw) !== side && Math.abs(raw) > 2.5) crossed++;
      side = Math.sign(raw);
      worst = Math.max(worst, THREE.MathUtils.radToDeg(prev.angleTo(k.player.forward)));
      prev = k.player.forward.clone();
    }
    expect(crossed).toBe(1);
    // A turn of up to 180 degrees over 0.30 s: no frame more than 25 (the first version snapped about 165 in one frame).
    expect(worst).toBeLessThan(25);
    // And it arrives: on him by 0.85.
    k.run(0.02);
    const aim = victimPoint(s.e.char, 'sternum', undefined, new THREE.Vector3()).sub(k.player.eye).normalize();
    expect(THREE.MathUtils.radToDeg(aim.angleTo(k.player.forward))).toBeLessThan(2);
  });

  it('a free: 0 key after the kill still turns the look back, to where he was (review fix 2)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    // The shipped placeholder: the kill at 0.25, before the dash; the look comes back from 0.50 to 0.80.
    k.x.scenes = [draw()];
    expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
    k.run(0.24);
    const where = victimPoint(s.e.char, 'sternum', undefined, new THREE.Vector3());
    k.run(0.27);
    const held = k.player.forward.clone();
    k.run(0.32);
    // Turned well round (he is behind the player now) and onto where he stood when he died, from where the player is.
    expect(THREE.MathUtils.radToDeg(held.angleTo(k.player.forward))).toBeGreaterThan(120);
    const to = where.clone().sub(k.player.eye).setY(0).normalize();
    const fwd = k.player.forward.clone().setY(0).normalize();
    expect(THREE.MathUtils.radToDeg(to.angleTo(fwd))).toBeLessThan(2);
  });

  it('an abort mid-carry never leaves the player inside something: back to the last clear carried spot (review fix 1)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    k.x.scenes = [draw({ killAt: 0.88, length: 0.9, drawAt: 0.75 })];
    expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
    k.run(0.3);
    // Something appears across the end of the dash after placement (a door shut, a body of debris): z under 3.2 is solid.
    const orig = physics.overlapCapsule;
    try {
      (physics as { overlapCapsule: (c: THREE.Vector3) => boolean }).overlapCapsule = (c: THREE.Vector3) => c.z < 3.2;
      k.run(0.14);
      expect(k.player.position.z).toBeLessThan(3.2);
      k.ctx.events.emit('execution:abort', { reason: 'cutscene' });
      expect(k.player.parked).toBe(false);
      expect(k.player.position.z).toBeGreaterThanOrEqual(3.2);
      expect(k.events['enemy:killed']).toBe(1);
    } finally {
      (physics as { overlapCapsule: unknown }).overlapCapsule = orig;
    }
  });

  it('the hand layer is solved with the player\'s clock (piece E2 ages the ribbon by it)', () => {
    const k = katanaGame();
    const s = k.man();
    s.injuries.condition = 'mortal';
    k.x.scenes = [{ ...placeholder('katanaRise'), placeholder: false }];
    expect(k.x.startOn(s, 'katanaRise')).toBe(true);
    k.run(0.1);
    const calls = (k.hands.solve as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(calls.at(-1)![0]).toBe(k.ctx.time.playerElapsed);
  });

  it('abort at any time in a moving scene: one kill, the player free and unparked (C11)', () => {
    for (const at of [0.05, 0.25, 0.35, 0.45, 0.8]) {
      const k = katanaGame();
      const s = k.man();
      s.injuries.condition = 'mortal';
      k.x.scenes = [draw({ killAt: 0.88, length: 0.9, drawAt: 0.75 })];
      expect(k.x.startOn(s, 'katanaDraw')).toBe(true);
      k.run(at);
      k.ctx.events.emit('execution:abort', { reason: 'cutscene' });
      expect(k.x.active).toBe(false);
      expect(s.e.alive).toBe(false);
      expect(k.events['enemy:killed']).toBe(1);
      expect(k.player.parked).toBe(false);
      expect(k.hands.owns).toBe(false);
      k.run(0.5);
      expect(k.events['enemy:killed']).toBe(1);
    }
  });
});

describe('bare hand executions with an SMG equipped', () => {
  const scene = backhand;
  for (const body of ['stand', 'kneel']) {
    it(`${scene.id} on ${body} lands once, then returns the gun`, () => {
      const g = game();
      bladeCameras(g);
      const hands = realHands();
      Object.assign(g.ctx.viewmodel, { execHands: hands });
      g.x.scenes = [scene];
      const s = g.man();
      if (body === 'kneel') g.surrender(s);
      else s.injuries.condition = 'mortal';
      const bloodPunch = vi.fn();
      Object.assign(g.ctx, { fx: Object.create(g.ctx.fx, { bloodPunch: { value: bloodPunch } }) });
      const swaps: THREE.Object3D[] = [];
      Object.assign(s.e.char!, {
        standIn(bone: number, prop: THREE.Object3D, replace: boolean) {
          expect(bone).toBe(HB.head);
          expect(replace).toBe(true);
          swaps.push(prop);
          return true;
        },
      });
      expect(g.x.startOn(s, scene.id)).toBe(true);
      g.run(FIRST - 0.03);
      expect(swaps).toHaveLength(0);
      g.frame(0.05);
      expect(swaps.map(p => p.name)).toEqual(['dismissed:cheek']);
      expect(bloodPunch.mock.calls.map(c => c[2])).toEqual([false]);
      g.run(SECOND - g.ctx.time.elapsed - 0.03);
      expect(swaps).toHaveLength(1);
      g.frame(0.05);
      expect(swaps).toHaveLength(2);
      expect(bloodPunch.mock.calls.map(c => c[2])).toEqual([false, true]);
      const eyes = swaps[1]!.children;
      expect(eyes).toHaveLength(2);
      const angles = eyes.map(eye => eye.rotation.x);
      g.run(0.12);
      for (const [i, eye] of eyes.entries()) expect(eye.rotation.x).not.toBeCloseTo(angles[i]!);
      expect(eyes[0]!.rotation.x).not.toBeCloseTo(eyes[1]!.rotation.x);
      g.run(scene.killAt - g.ctx.time.elapsed - 0.03);
      expect(g.gore.sever).not.toHaveBeenCalled();
      expect(s.e.alive).toBe(true);
      g.frame(0.05);
      expect(s.e.alive).toBe(false);
      expect(g.x.readMetrics().id).toBe(scene.id);
      g.run(scene.length - scene.killAt);
      expect(g.events['enemy:killed']).toBe(1);
      expect(g.events['execution:kill']).toBe(1);
      expect(g.events['execution:end']).toBe(1);
      expect(hands.owns).toBe(false);
      expect(g.player.parked).toBe(false);
      expect(g.weapons.setHolstered).toHaveBeenLastCalledWith(false);
      expect(g.gore.sever).toHaveBeenCalledOnce();
      expect(g.gore.sever).toHaveBeenCalledWith(s.e.char, 'head', expect.anything());
    });
  }
});

describe('the three gags, played through', () => {
  for (const scene of [fingerGun, handshake, pullStart]) for (const body of ['stand', 'kneel']) {
    it(`${scene.id} on ${body} kills once and gives the gun back`, () => {
      const g = game();
      bladeCameras(g);
      const hands = realHands();
      Object.assign(g.ctx.viewmodel, { execHands: hands });
      g.x.scenes = [scene];
      const s = g.man();
      if (body === 'kneel') g.surrender(s);
      else s.injuries.condition = 'mortal';
      expect(g.x.startOn(s, scene.id)).toBe(true);
      const falls = scene.ragdollAt ?? scene.killAt;
      g.run(falls - g.ctx.time.elapsed - 0.03);
      // Still held up, dead or not, until he is let go.
      expect(s.e.alive).toBe(true);
      g.run(0.06);
      expect(s.e.alive).toBe(false);
      g.run(scene.length - g.ctx.time.elapsed + 0.05);
      expect(g.events['enemy:killed']).toBe(1);
      expect(g.events['execution:kill']).toBe(1);
      expect(g.events['execution:end']).toBe(1);
      expect(hands.owns).toBe(false);
      expect(g.player.parked).toBe(false);
      expect(g.weapons.setHolstered).toHaveBeenLastCalledWith(false);
    });
  }
});
