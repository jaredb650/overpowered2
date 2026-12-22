/** The hound's executions on the real EnemyManager and damage model; gore, the hands and the ground are stand-ins. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { BONE_TEXTURE_SIZE } from '../../characters/anatomy/glsl';
import { parseModel } from '../../characters/model';
import { HoundBone as B } from '../../characters/rig';
import type { CharacterInstance, Ctx } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';
import { noop } from '../../core/stubs';
import { makeCtx } from '../../sandbox/harness';
import type { Enemy } from '../Enemy';
import { EnemyManager } from '../EnemyManager';
import { END_AT, KILL_AT } from './direction';
import { choose, type HoundExecution, POUNCE_OPENS } from './rules';
import { tearHound } from './split';

/** The baked hound as `Character.bakePose(true, true)` gives it. */
function hide(): THREE.BufferGeometry {
  const raw = readFileSync('public/assets/characters/hound.bin');
  const m = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const g = new THREE.BufferGeometry();
  const nrm = m.attributes.normal, n = nrm.count, normal = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) normal[i * 3 + c] = nrm.array[i * 4 + c]! / 127;
  g.setAttribute('position', m.attributes.position);
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  for (const k of ['aColor', 'aMat', 'uv', 'skinIndex', 'skinWeight'] as const) g.setAttribute(k, m.attributes[k]!);
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  return g;
}

describe('the tear', () => {
  const source = hide();
  const [upper, lower] = tearHound(source);

  it('runs from the mouth to the tail: jaw and legs on one half, skull and tail on the other', () => {
    const owners = (g: THREE.BufferGeometry) => {
      const seen = new Set<number>();
      const si = g.getAttribute('skinIndex').array, sw = g.getAttribute('skinWeight').array;
      for (let i = 0; i < si.length; i++) if (sw[i]! > 200) seen.add(si[i]!);
      return seen;
    };
    const top = owners(upper), low = owners(lower);
    for (const b of [B.head, B.tail]) { expect(top.has(b)).toBe(true); }
    expect(top.has(B.jaw)).toBe(false);
    for (const b of [B.jaw, B.pawFL, B.pawFR, B.pawBL, B.pawBR]) { expect(low.has(b)).toBe(true); expect(top.has(b)).toBe(false); }
    expect(low.has(B.tail)).toBe(false);
    for (const g of [upper, lower]) {
      g.computeBoundingBox();
      // Each half is the whole length of the trunk.
      expect(g.boundingBox!.max.z).toBeGreaterThan(1.1);
      expect(g.boundingBox!.min.z).toBeLessThan(-0.6);
    }
  });

  it('keeps every bit of skin, fills both halves, and leaves no bad vertex', () => {
    const area = (g: THREE.BufferGeometry, from: number, count: number) => {
      const p = g.getAttribute('position'), ix = g.getIndex()!, t = new THREE.Triangle();
      let sum = 0;
      for (let i = from; i < from + count; i += 3) {
        t.a.fromBufferAttribute(p, ix.getX(i)); t.b.fromBufferAttribute(p, ix.getX(i + 1)); t.c.fromBufferAttribute(p, ix.getX(i + 2));
        sum += t.getArea();
      }
      return sum;
    };
    const skin = [upper, lower].reduce((n, g) => n + area(g, g.groups[0]!.start, g.groups[0]!.count), 0);
    expect(skin).toBeCloseTo(area(source, 0, source.getIndex()!.count), 3);
    for (const g of [upper, lower]) {
      expect(area(g, g.groups[1]!.start, g.groups[1]!.count)).toBeGreaterThan(0.3);
      for (const name of ['position', 'normal', 'color', 'uv']) expect([...g.getAttribute(name).array].every(Number.isFinite)).toBe(true);
      const sw = g.getAttribute('skinWeight').array;
      for (let i = 0; i < sw.length; i += 4) expect(sw[i]! + sw[i + 1]! + sw[i + 2]! + sw[i + 3]!).toBe(255);
    }
  });
});

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => { (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!); bones[i]!.position.fromArray(def.offset); });
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  skeleton.boneMatrices = new Float32Array(BONE_TEXTURE_SIZE ** 2 * 4);
  mesh.bind(skeleton);
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), blendFrom: vi.fn() };
  return { archetype: id, rig, root, bones, mesh, skinMaterial: mesh.material, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    bakePose: () => hide(), release: vi.fn(), setLod: vi.fn(), setFrost: vi.fn(), burn: 0, setBurn: vi.fn(), setEmber: vi.fn(), setBurnOrigin: vi.fn(),
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop) } as unknown as CharacterInstance;
}

function setup(before?: Ctx['weapons']['meleeHold']) {
  const p = {
    position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.63, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0, state: 'ground', parked: false, health: 40, maxHealth: 100, armor: 0, yaw: 0, pitch: 0,
    park() { p.parked = true; }, unpark: vi.fn(() => { p.parked = false; }),
    carry(at: THREE.Vector3) { p.position.copy(at); p.eye.copy(at); p.eye.y += 1.63; },
    heal: vi.fn((n: number) => { p.health += n; }), addArmor: vi.fn(), damage: vi.fn(),
  };
  let down: object | null = null;
  const gore = {
    ragdoll: vi.fn(), headshot: vi.fn(), slice: vi.fn(), collapse: vi.fn(), wound: vi.fn(() => false), headPellets: vi.fn(() => 1), gib: vi.fn(),
    downed: vi.fn(() => down), handedBack: vi.fn(() => null), owns: () => false, knockdown: vi.fn(() => true), rouse: vi.fn(),
    releaseChar: vi.fn(() => { down = null; }), giveBack: vi.fn(), tornFlesh: new THREE.MeshBasicMaterial(), dropTorn: vi.fn((t: { root: THREE.Object3D }) => t.root.removeFromParent()),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: p as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  const walls = { near: Infinity, beside: Infinity };
  const hands = { own: vi.fn() };
  const weapons = { setHolstered: vi.fn(), meleeHold: before } as unknown as Ctx['weapons'];
  const follow = vi.fn((_at: THREE.Vector3, _text: string, _color?: string) => () => {});
  Object.assign(ctx, {
    hud: { follow, feed: vi.fn(), dazzle: vi.fn() }, weapons, viewmodel: { execHands: hands },
    input: { labelFor: () => 'F' },
    render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera(), scene: new THREE.Scene(), beforeDraw: new Set(), post: noop('post') },
    physics: { overlapCapsule: () => false, raycastInto: (o: THREE.Vector3, d: THREE.Vector3, far: number) => d.y === -1 || far > walls.near || Math.abs(o.x) > walls.beside },
    progression: { isActive: () => false },
  });
  const manager = new EnemyManager(ctx);
  (manager as unknown as { telegraphs: unknown }).telegraphs = noop('telegraphs');
  const dogs = manager.houndExecutions;
  dogs.init();
  const spawn = (x = 0, z = -5): Enemy => {
    const e = manager.spawn('hound', new THREE.Vector3(x, 0, z))!;
    e.entrance = 'none';
    e.inView = true;
    e.yaw = Math.atan2(-x, -z);
    e.char.root.position.copy(e.position);
    e.char.root.rotation.y = e.yaw;
    e.char.root.updateMatrixWorld(true);
    return e;
  };
  const attack = (e: Enemy, name: string, phase: Enemy['attackPhase'], clock: number, stage = 0) => {
    e.attack = e.attacks.find(a => a.name === name)!;
    e.attackPhase = phase;
    e.attackClock = clock;
    e.attackStage = stage;
  };
  const floor = (e: Enemy, landed = true) => { e.downed = true; down = { landed, standing: false, led: false, center: e.center }; };
  const seen: { event: string; kind: string; aborted?: boolean }[] = [];
  ctx.events.on('execution:start', x => seen.push({ event: 'start', kind: x.kind }));
  ctx.events.on('execution:kill', x => seen.push({ event: 'kill', kind: x.kind }));
  ctx.events.on('execution:end', x => seen.push({ event: 'end', kind: x.kind, aborted: x.aborted }));
  let killed = 0;
  ctx.events.on('enemy:killed', () => { killed++; });
  const tick = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) { ctx.time.tick(1 / 60); dogs.update(); }
  };
  return { ctx, manager, dogs, p, gore, hands, follow, walls, seen, spawn, attack, floor, tick, killed: () => killed, key: weapons.meleeHold! };
}

beforeEach(() => { vi.stubEnv('PROD', true); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('the counter window', () => {
  it('opens part way into the pounce, stays open in the air, and shuts on the bite', () => {
    const { key, spawn, attack } = setup();
    const e = spawn();
    expect(key.offer()).toBe(false);
    attack(e, 'pounce', 'windup', POUNCE_OPENS - 0.01);
    expect(key.offer()).toBe(false);
    attack(e, 'pounce', 'windup', POUNCE_OPENS);
    expect(key.offer()).toBe(true);
    attack(e, 'pounce', 'active', 0.2, 1);
    e.velocity.set(0, 0, 9);
    expect(key.offer()).toBe(true);
    attack(e, 'pounce', 'active', 0.36, 2);
    expect(key.offer()).toBe(false);
    attack(e, 'pounce', 'recover', 0.1, 2);
    expect(key.offer()).toBe(false);
    // A press outside it is not taken, so it is an ordinary kick.
    expect(key.begin()).toBe(false);
    attack(e, 'maul', 'windup', 0);
    expect(key.offer()).toBe(true);
    attack(e, 'maul', 'active', 0);
    expect(key.offer()).toBe(false);
  });

  it('wants the dog that is coming at this player, in front, in sight, at any health', () => {
    const { key, spawn, attack, p, walls } = setup();
    const e = spawn();
    attack(e, 'pounce', 'windup', 0.2);
    e.health = 1;
    expect(key.offer()).toBe(true);
    e.health = e.maxHealth;
    expect(key.offer()).toBe(true);
    p.forward.set(1, 0, 0);
    expect(key.offer()).toBe(false);
    p.forward.set(0, 0, -1);
    walls.near = 1;
    expect(key.offer()).toBe(false);
    walls.near = Infinity;
    // A pillar at the elbow would stand between the eye and the dog.
    walls.beside = 0.4;
    expect(key.offer()).toBe(false);
    walls.beside = Infinity;
    // Leaping past, at somebody else.
    e.yaw = Math.PI / 2;
    expect(key.offer()).toBe(false);
    e.yaw = 0;
    p.state = 'air';
    expect(key.offer()).toBe(false);
  });

  it('says so on screen, and stops saying so', () => {
    const { spawn, attack, tick, follow } = setup();
    const e = spawn();
    attack(e, 'pounce', 'windup', 0.2);
    tick(0.02);
    expect(follow).toHaveBeenCalledTimes(1);
    expect(follow.mock.calls[0]![1]).toBe('[F] Counter');
  });
});

describe('the floor', () => {
  it('any health once it has landed, and only within reach', () => {
    const { key, spawn, floor, p } = setup();
    const e = spawn(0, -1.4);
    p.forward.set(0, -0.6, -0.8).normalize();
    expect(key.offer()).toBe(false);
    floor(e, false);
    expect(key.offer()).toBe(false);
    floor(e);
    for (const health of [1, e.maxHealth]) { e.health = health; expect(key.offer()).toBe(true); }
    e.position.z = e.char.root.position.z = -6;
    e.char.root.updateMatrixWorld(true);
    expect(key.offer()).toBe(false);
  });
});

describe('playing', () => {
  const start = (kind: HoundExecution) => {
    const g = setup();
    const lying = kind === 'houndStomp' || kind === 'houndWrench';
    const e = g.spawn(0, lying ? -1.4 : -5);
    if (lying) { g.floor(e); g.p.forward.set(0, -0.6, -0.8).normalize(); } else g.attack(e, 'pounce', 'windup', 0.2);
    g.dogs.force = kind;
    expect(g.key.begin()).toBe(true);
    return { ...g, e };
  };

  it.each(['houndJawRip', 'houndSlam', 'houndStomp', 'houndWrench'] as const)('%s: one kill, health back, no harm to the player, everything returned', kind => {
    const { e, p, ctx, gore, hands, seen, tick, killed, dogs, key } = start(kind);
    expect(p.parked).toBe(true);
    expect(e.attack).toBeNull();
    expect(key.locked!()).toBe(true);
    // Nothing else may finish it first.
    expect(e.damageFilter!({} as never)).toBe(false);
    tick(KILL_AT[kind] - 0.05);
    expect(e.alive).toBe(true);
    tick(0.45);
    expect(e.alive).toBe(false);
    expect(killed()).toBe(1);
    expect(p.health).toBeGreaterThan(40);
    tick(END_AT[kind]);
    expect(killed()).toBe(1);
    expect(p.damage).not.toHaveBeenCalled();
    expect(seen).toEqual([{ event: 'start', kind }, { event: 'kill', kind }, { event: 'end', kind, aborted: false }]);
    expect(p.unpark).toHaveBeenCalledWith(0.5);
    expect(ctx.weapons.setHolstered).toHaveBeenLastCalledWith(false);
    expect(hands.own).toHaveBeenLastCalledWith(false);
    expect(dogs.victim).toBeUndefined();
    if (kind === 'houndJawRip') {
      // Torn, not sliced: the body is only given back, and both halves go on as corpses.
      expect((gore.slice.mock.calls[0] as unknown[])[3]).toMatchObject({ source: 'execute_houndJawRip', sliceOpts: { torn: true } });
      expect(gore.dropTorn).toHaveBeenCalledTimes(2);
    } else if (kind === 'houndStomp') expect(gore.headshot).toHaveBeenCalledTimes(1);
    else expect(gore.ragdoll).toHaveBeenCalledTimes(1);
  });

  it.each([['execution:abort', 0.3], ['player:died', 0.3], ['shop:open', 1.0]] as const)('%s lets a living dog go and gives the player back', (event, when) => {
    const { e, p, ctx, hands, seen, tick, killed, key } = start('houndJawRip');
    tick(when);
    ctx.events.emit(event, {} as never);
    expect(e.alive).toBe(true);
    expect(e.scriptedNpc || e.carried || e.pinned || !!e.damageFilter).toBe(false);
    expect(e.char.root.visible).toBe(true);
    expect(p.parked).toBe(false);
    expect(hands.own).toHaveBeenLastCalledWith(false);
    expect(killed()).toBe(0);
    expect(seen.at(-1)).toEqual({ event: 'end', kind: 'houndJawRip', aborted: true });
    expect(key.locked!()).toBe(false);
  });

  it('holds the rest of the pack off while it plays', () => {
    const { p, spawn, attack, tick, dogs } = start('houndSlam');
    const other = spawn(0.4, -1.6);
    attack(other, 'pounce', 'active', 0.1, 1);
    other.velocity.set(-2, 0, 9);
    tick(0.1);
    expect(dogs.victim).not.toBe(other);
    // Net of its leap, it is on its way out.
    const x = other.position.x - p.position.x, z = other.position.z - p.position.z + 0.9;
    expect((other.velocity.x + other.push.x) * x + (other.velocity.z + other.push.z) * z).toBeGreaterThan(0);
    const far = spawn(0, -6);
    tick(0.1);
    expect(far.push.lengthSq()).toBe(0);
  });

  it('cut short between the tear and the throws, drops both halves', () => {
    const { ctx, gore, tick, killed } = start('houndJawRip');
    tick(KILL_AT.houndJawRip + 0.4);
    expect(killed()).toBe(1);
    ctx.events.emit('execution:abort', undefined as never);
    expect(gore.dropTorn).toHaveBeenCalledTimes(2);
  });
});

describe('sharing the key', () => {
  it('never the same one twice while another can play', () => {
    let last: HoundExecution | null = null;
    for (let i = 0; i < 40; i++) {
      const next: HoundExecution = choose(['houndJawRip', 'houndSlam'] as const, last, (i * 0.37) % 1)!;
      expect(next).not.toBe(last);
      last = next;
    }
    expect(choose(['houndSlam'] as const, 'houndSlam', 0.5)).toBe('houndSlam');
  });

  it('leaves the key to what had it before, and goes ahead of it only for a dog in the air', () => {
    const before = { offer: vi.fn(() => true), begin: vi.fn(() => true), locked: () => false };
    const { key, spawn, attack, floor, dogs, p } = setup(before);
    expect(key.begin()).toBe(true);
    expect(before.begin).toHaveBeenCalledTimes(1);
    const e = spawn(0, -1.4);
    floor(e);
    p.forward.set(0, -0.6, -0.8).normalize();
    key.begin();
    expect(before.begin).toHaveBeenCalledTimes(2);
    expect(dogs.victim).toBeUndefined();
    e.downed = false;
    p.forward.set(0, 0, -1);
    attack(e, 'pounce', 'windup', 0.2);
    e.position.z = e.char.root.position.z = -4;
    e.char.root.updateMatrixWorld(true);
    key.begin();
    expect(before.begin).toHaveBeenCalledTimes(2);
    expect(dogs.victim).toBe(e);
  });
});
