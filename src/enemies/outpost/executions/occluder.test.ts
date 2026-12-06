/**
 * Execution-only viewmodel occlusion on/off switch:
 *   - outside execution scenes, `render.setViewOccluder` is never enabled (`null`);
 *   - during an execution scene, it stays `null` while the player's gun lowers (`t < HOLSTERED`),
 *     switches to the victim's `char.root` while execution hands own the viewmodel (`HOLSTERED <= t < drawAt`),
 *     and switches back to `null` as soon as the player's gun begins rising (`t >= drawAt`) and after `finish()`;
 *   - on early `abort()`, it immediately clears back to `null`.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { noop } from '../../../core/stubs';
import { makeCtx } from '../../../sandbox/harness';
import { EnemyManager } from '../../EnemyManager';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import type { Executions } from './index';
import takedownSlit from './scenes/takedownSlit';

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
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
    getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(),
    setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

const physics = {
  raycast: (o: THREE.Vector3, d: THREE.Vector3) =>
    (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
  raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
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

let saved: ActiveContract;
beforeAll(() => {
  saved = { ...ACTIVE };
  Object.assign(ACTIVE, pickContract('outpost', null));
});
afterAll(() => {
  Object.assign(ACTIVE, saved);
});

function setup() {
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
    downed: vi.fn((): unknown => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(),
    collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(),
    owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true),
  };
  let currentOccluder: THREE.Object3D | null = null;
  const setViewOccluder = vi.fn((root: THREE.Object3D | null) => {
    currentOccluder = root;
  });
  const baseRender = noop('render') as Record<string | symbol, unknown>;
  const cam = new THREE.PerspectiveCamera(80, 16 / 9, 0.1, 100);
  const viewCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.01, 12);
  const beforeDraw = new Set<() => void>();
  const render = new Proxy(baseRender, {
    get(target, prop, receiver) {
      if (prop === 'camera') return cam;
      if (prop === 'viewCamera') return viewCam;
      if (prop === 'beforeDraw') return beforeDraw;
      if (prop === 'setViewOccluder') return setViewOccluder;
      return Reflect.get(target, prop, receiver);
    },
  });
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
    render: render as unknown as Ctx['render'],
  });

  const player = {
    position: new THREE.Vector3(0, 0, 5.2), eye: new THREE.Vector3(0, 1.62, 5.2), velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1), yaw: 0, pitch: 0, health: 100, maxHealth: 100, armor: 0, armorCap: 200,
    alive: true, state: 'ground', parked: false, grace: 0, grounded: true, sliding: false, wallRunning: false,
    speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal: vi.fn(), addArmor: vi.fn(), takeDamage: vi.fn(),
  };
  (ctx as { player: unknown }).player = player;

  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const arm = { bones: [bone(), bone(), bone(), bone()] };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(), arm: () => arm,
  };
  (ctx as { weapons: unknown }).weapons = { current: 'smg', setHolstered: vi.fn(), meleeHold: null };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };

  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;

  const squad = o.muster(1, new THREE.Vector3(0, 0, 4));
  const e = o.enlistInto(squad, 'trooper', new THREE.Vector3(0, 0, 4))!;
  // Facing away (-Z) from the player at (0, 0, 5.2), unaware, so rear takedown is offered.
  e.yaw = Math.PI;
  const s = o.soldierOf(e) as Soldier;

  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    x.update();
    (x as unknown as { late(): void }).late();
  };

  return { ctx, x, s, frame, setViewOccluder, occluder: () => currentOccluder };
}

describe('execution viewmodel occlusion switch', () => {
  it('enables victim occlusion only during the active execution hands window and clears it on drawAt and finish', () => {
    const { x, s, frame, occluder } = setup();

    // Outside executions: stays null.
    frame();
    expect(x.active).toBe(false);
    expect(occluder()).toBeNull();

    // Start takedownSlit from behind.
    expect(x.begin('takedownSlit')).toBe(true);
    expect(x.active).toBe(true);

    // While player weapon is still holstering (t < 0.18 s): occluder stays null.
    let elapsed = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 8; i++) {
      frame(dt);
      elapsed += dt;
      expect(elapsed).toBeLessThan(0.18);
      expect(occluder()).toBeNull();
    }

    // Advance into the active execution hands window (0.18 <= t < drawAt): occluder is the victim's root.
    while (elapsed < 0.30) {
      frame(dt);
      elapsed += dt;
    }
    expect(occluder()).toBe(s.e.char.root);

    // Still enabled mid-slit (around 0.56 s).
    while (elapsed < 0.60) {
      frame(dt);
      elapsed += dt;
    }
    expect(occluder()).toBe(s.e.char.root);

    // Once player weapon begins rising (t >= drawAt = 1.24 s): occluder turns off immediately.
    while (elapsed < takedownSlit.drawAt + 0.03) {
      frame(dt);
      elapsed += dt;
    }
    expect(x.active).toBe(true);
    expect(occluder()).toBeNull();

    // After execution finishes: stays null.
    while (x.active) frame(dt);
    expect(occluder()).toBeNull();
    frame(dt);
    expect(occluder()).toBeNull();
  });

  it('clears victim occlusion immediately if an execution is aborted mid-scene', () => {
    const { x, s, frame, occluder } = setup();
    frame();
    expect(x.begin('takedownSlit')).toBe(true);

    for (let i = 0; i < 20; i++) frame(1 / 60);
    expect(occluder()).toBe(s.e.char.root);

    x.abort('test');
    expect(x.active).toBe(false);
    expect(occluder()).toBeNull();
  });
});
