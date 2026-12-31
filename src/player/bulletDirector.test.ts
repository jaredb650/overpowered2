import { describe, expect, it, vi } from 'vitest';
import {
  Bone, BoxGeometry, DataTexture, FloatType, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, NormalBlending, Object3D, PerspectiveCamera, RGBAFormat, Scene, Skeleton, SkinnedMesh, Vector3,
} from 'three';
import type { Ctx, GameEvents } from '../core/contracts';
import type { EnemyInstance, KillEvent } from '../core/gameplay';
import { EventBus } from '../core/events';
import { GameTime } from '../core/time';
import { WEAPONS } from '../weapons/data';
import { BulletCam, REACTION_SCALE, STRETCH } from './bulletCam';
import { BulletDirector } from './bulletDirector';
import { shapeOf, ShotVisual } from './shotVisual';

const from = new Vector3(0, 1.5, 0);
const point = new Vector3(0, 1.5, -12);
const dir = new Vector3(0, 0, -1);
const enemy = {
  uid: 9, yaw: 0, center: point, alive: true, position: new Vector3(0, 1.5, -15),
  char: { root: new Group(), bakePose: () => new BoxGeometry(), skinMaterial: new MeshBasicMaterial() },
} as unknown as EnemyInstance;
const kill = { enemy, damage: { source: 'smg', type: 'bullet', point, dir } } as KillEvent;

function setup() {
  const events = new EventBus<GameEvents>();
  const time = new GameTime();
  time.tick(1 / 60);
  const pressed = new Set<string>();
  const render = { post: { bulletDrift: 0 }, scene: new Scene(), camera: new PerspectiveCamera(90), viewScene: new Scene(), render: vi.fn() };
  const c = {
    events, time, render, game: { state: 'playing' }, player: { alive: true, position: from },
    enemies: { remaining: 1, alive: [] }, campaign: { active: false },
    input: { isDown: (a: string) => pressed.has(a), pressed: (a: string) => pressed.has(a), consumeLook: vi.fn() },
    physics: { sweepCapsule: vi.fn(() => null) }, audio: { play: vi.fn() },
  } as unknown as Ctx;
  const director = new BulletDirector(c);
  const fire = () => {
    director.beginVolley(WEAPONS.smg, from);
    director.beforeHit(enemy, kill.damage);
    events.emit('enemy:killed', kill);
    director.endVolley();
  };
  const clear = () => {
    events.emit('wave:clear', { wave: 2, bonus: 800 });
    director.resolve();
  };
  return { c, events, time, director, render, fire, clear, pressed };
}

describe('solo final shot', () => {
  it('only borrows the camera while drawing and returns the prior time scale', () => {
    const { fire, clear, director, render, time } = setup();
    time.pushScale('other', 0.8, 0, 0);
    const traces = ['fx.lines', 'fx.vapor', 'fx.trailRings', 'fx.waves'].map(name => {
      const part = new Object3D();
      part.name = name;
      return part;
    });
    render.scene.add(...traces);
    fire();
    director.resolve();
    expect(director.draw()).toBe(false);
    clear();
    expect(time.scale).toBe(0);
    render.render.mockImplementationOnce(() => {
      expect(render.camera.position.length()).toBeGreaterThan(0);
      expect(render.viewScene.visible).toBe(false);
      expect(traces.every(part => !part.visible)).toBe(true);
      expect(render.post.bulletDrift).toBeGreaterThan(0);
      throw new Error('test draw failure');
    });
    expect(() => director.draw()).toThrow('test draw failure');
    expect(render.scene.children).toEqual(traces);
    expect(traces.every(part => part.visible)).toBe(true);
    expect(render.post.bulletDrift).toBe(0);
    expect(render.camera.position.length()).toBe(0);
    expect(render.viewScene.visible).toBe(true);
    expect(render.camera.fov).toBe(90);
    for (let i = 0; i < 240; i++) { time.tick(1 / 60); director.advance(); }
    expect(director.draw()).toBe(false);
    expect(time.scale).toBeCloseTo(0.8);
  });

  it('holds the blood stream and fresh debris until contact and restores visibility after each draw', () => {
    const { fire, clear, director, render, time } = setup();
    const stream = new Object3D(), fresh = new Object3D(), old = new Object3D();
    stream.name = 'fx.bloodHose';
    fresh.userData.detachedFrame = time.frame;
    old.userData.detachedFrame = time.frame - 1;
    render.scene.add(stream, fresh, old);
    fire();
    clear();
    const visible = () => [stream.visible, fresh.visible, old.visible];
    render.render.mockImplementationOnce(() => expect(visible()).toEqual([false, false, true]));
    expect(director.draw()).toBe(true);
    expect(visible()).toEqual([true, true, true]);
    for (let i = 0; i < 80; i++) { time.tick(1 / 60); director.advance(); }
    render.render.mockImplementationOnce(() => expect(visible()).toEqual([true, true, true]));
    expect(director.draw()).toBe(true);
  });

  it('holds the first pellet pose, previous wounds and dented visor until the exact contact draw', () => {
    const { director, events, clear, render, time } = setup();
    const root = new Group(), head = new Bone();
    const mask = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    mask.userData.deformed = true;
    const mat = new MeshBasicMaterial();
    const skin = new SkinnedMesh(new BoxGeometry(), mat);
    const skeleton = new Skeleton([head], [new Matrix4()]);
    const rows = skeleton.boneMatrices = new Float32Array(64);
    rows[16] = 2; // two older wounds
    skeleton.boneTexture = new DataTexture(rows, 4, 4, RGBAFormat, FloatType);
    skin.bind(skeleton, new Matrix4());
    head.position.set(1, 2, 3);
    head.add(mask);
    root.add(head, skin);
    render.scene.add(root);
    const target = { ...enemy, alive: true, position: point, char: { root, mesh: skin } } as unknown as EnemyInstance;
    const damage = { ...kill.damage, type: 'pellet' as const, source: 'shotgun' as const };
    const oldX = mask.geometry.attributes.position.getX(0);
    const oldCount = mask.geometry.drawRange.count;
    const onDispose = vi.fn();
    mask.geometry.addEventListener('dispose', onDispose);
    skin.geometry.addEventListener('dispose', onDispose);
    director.beginVolley(WEAPONS.shotgun, from);
    director.ray(dir);
    director.beforeHit(target, damage);
    rows[16] = 3;
    head.position.x = 5;
    mask.geometry.attributes.position.setX(0, 123);
    mask.geometry.setDrawRange(0, 3);
    mask.visible = false;
    director.ray(dir);
    director.beforeHit(target, damage);
    events.emit('enemy:killed', { enemy: target, damage } as KillEvent);
    director.endVolley();
    clear();
    const dispose = vi.fn();
    const check = () => {
      expect(root.visible).toBe(false);
      const group = render.scene.children[1] as Group;
      const body = group.children.find(o => o instanceof SkinnedMesh) as SkinnedMesh;
      const helmet = group.children.find(o => !(o instanceof SkinnedMesh)) as Mesh;
      expect(body.boundingSphere).not.toBeNull();
      body.skeleton.update();
      expect(body.skeleton.boneMatrices![12]).toBe(1);
      expect(body.skeleton.boneMatrices![16]).toBe(2);
      expect(helmet.matrix.elements[12]).toBe(1);
      expect(helmet.geometry.attributes.position.getX(0)).toBe(oldX);
      expect(helmet.geometry.drawRange.count).toBe(oldCount);
      body.skeleton.boneTexture!.addEventListener('dispose', dispose);
      helmet.geometry.addEventListener('dispose', dispose);
    };
    render.render.mockImplementationOnce(check);
    expect(director.draw()).toBe(true);
    expect(root.visible).toBe(true);
    expect(rows[16]).toBe(3);
    for (let i = 0; i < 240 && director.advance(); i++) time.tick(1 / 60);
    render.render.mockImplementationOnce(() => {
      expect(root.visible).toBe(true);
      expect(mask.visible).toBe(false);
      expect(skin.skeleton.boneMatrices![16]).toBe(3);
    });
    expect(director.draw()).toBe(true);
    events.emit('player:damaged', { amount: 10, type: 'fire' });
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(onDispose).not.toHaveBeenCalled();
  });

  it('discards a nonlethal pose before the next shot and releases held marks if skipped in flight', () => {
    const { c, director, clear, render, pressed, time } = setup();
    const replayChunks = vi.fn();
    Object.assign(c, { gore: { chunks: { replayChunks } } });
    const early = new BoxGeometry(), next = new BoxGeometry();
    const bakePose = vi.fn().mockReturnValueOnce(early).mockReturnValueOnce(next);
    const target = { ...enemy, alive: true, position: point, char: {
      root: new Group(), bakePose, skinMaterial: new MeshBasicMaterial(),
    } } as unknown as EnemyInstance;
    const decals = { markSequence: 12, replayMarks: vi.fn() };
    Object.assign(render, { decals });
    const free = vi.spyOn(early, 'dispose');
    director.beginVolley(WEAPONS.smg, from);
    director.beforeHit(target, kill.damage);
    director.endVolley();
    expect(free).toHaveBeenCalledOnce();
    decals.markSequence++;
    director.beforeHit(target, kill.damage);
    decals.markSequence++;
    director.projectile('stake', from, point, dir, target);
    clear();
    expect(decals.replayMarks).toHaveBeenCalledWith(13);
    expect(replayChunks).toHaveBeenCalledWith(time.frame);
    expect(bakePose).toHaveBeenCalledTimes(2);
    pressed.add('jump');
    director.advance();
    expect(decals.replayMarks).toHaveBeenLastCalledWith();
    expect(replayChunks).toHaveBeenLastCalledWith();
    expect(director.draw()).toBe(false);
  });

  it('skips a replay if the first pellet could not save the target', () => {
    const { director, clear, events } = setup();
    director.beginVolley(WEAPONS.shotgun, from);
    director.beforeHit(enemy, { ...kill.damage, throughWall: true });
    director.beforeHit(enemy, kill.damage);
    events.emit('enemy:killed', { ...kill, damage: { ...kill.damage, source: 'shotgun', type: 'pellet' } });
    director.endVolley();
    clear();
    expect(director.draw()).toBe(false);
  });

  it('buffers one press through the full approach and lets the weapon run faster than the reaction', () => {
    const { fire, clear, director, pressed, events, time } = setup();
    const shots = vi.fn();
    events.on('weapon:fired', shots);
    fire(); clear();
    expect(director.advance()).toBe(true);
    expect(time.playerDt).toBe(0);
    pressed.add('fire');
    expect(director.advance()).toBe(true);
    expect(director.takePress()).toBe(false);
    pressed.clear();
    for (let i = 0; i < 32; i++) { time.tick(1 / 60); director.advance(); }
    expect(time.dt).toBeCloseTo(time.realDt * REACTION_SCALE);
    expect(time.playerDt).toBeCloseTo(time.realDt * 0.23);
    expect(director.takePress()).toBe(true);
    expect(director.takePress()).toBe(false);
    expect(director.draw()).toBe(true);
    expect(shots).not.toHaveBeenCalled();
    pressed.add('jump');
    director.advance();
    expect(time.scale).toBe(1);
  });

  it('stretches only on a fresh slide press, scales both clocks and sounds the cut once', () => {
    const { c, fire, clear, director, pressed, time } = setup();
    const held = new Set(['slide']);
    c.input.isDown = key => held.has(key);
    const tracked = vi.fn((_id: string) => ({ stop: vi.fn() }));
    Object.assign(c.audio, { playTracked: tracked });
    fire(); clear();
    director.advance();
    expect(director.stretching).toBe(false);
    pressed.add('slide');
    pressed.add('fire');
    director.advance();
    pressed.clear();
    expect(director.stretching).toBe(true);
    for (let i = 0; i < 30; i++) { time.tick(1 / 60); director.advance(); }
    expect(time.scale).toBe(0);
    for (let i = 0; i < 20; i++) { time.tick(1 / 60); director.advance(); }
    expect(time.scale).toBeCloseTo(REACTION_SCALE * STRETCH);
    expect(time.playerDt / time.realDt).toBeCloseTo(0.23 * STRETCH);
    held.clear();
    director.advance();
    expect(time.scale).toBeCloseTo(REACTION_SCALE);
    expect(tracked.mock.calls.map(call => call[0])).toEqual(['bullet_whizz', 'bullet_flyby', 'katana_whoosh_low', 'cam_wound']);
    expect(c.audio.play).not.toHaveBeenCalled();
    pressed.add('jump');
    director.advance();
    expect(time.scale).toBe(1);
    expect(director.stretching).toBe(false);
  });

  it.each(['spear', 'stake', 'shell'] as const)('accepts a real %s clearing on the next update', kind => {
    const { time, director, clear, events } = setup();
    director.beforeHit(enemy, kill.damage);
    director.projectile(kind, from, point, dir, enemy);
    director.resolve();
    time.tick(1 / 60);
    clear();
    expect(director.draw()).toBe(true);
    events.emit('player:damaged', { amount: 10, type: 'fire' });
    expect(director.draw()).toBe(false);
    expect(time.scale).toBe(1);
  });

  it.each(['disabled', 'coop', 'pvp', 'parked', 'stale', 'different kill', 'blocked', 'menu'])('skips %s', reason => {
    const { c, director, fire, clear, events, time } = setup();
    if (reason === 'disabled') director.enabled = false;
    if (reason === 'coop') Object.assign(c, { coop: {} });
    if (reason === 'pvp') Object.assign(c, { pvp: { active: true } });
    if (reason === 'parked') Object.assign(c.player, { parked: true });
    if (reason === 'blocked') Object.assign(c.physics, { sweepCapsule: () => ({}) });
    fire();
    if (reason === 'different kill') events.emit('enemy:killed', kill);
    if (reason === 'stale') { time.tick(0.02); time.tick(0.02); }
    if (reason === 'menu') events.emit('game:state', { from: 'playing', to: 'paused' });
    clear();
    expect(director.draw()).toBe(false);
    expect(time.scale).toBe(1);
  });

  it('shows the last local kill without wave:clear, then returns control if a guard acquires the player', () => {
    const { c, director, events, render, time } = setup();
    const guard = { uid: 8, alive: true, position: new Vector3(32, 0, 0), hasLos: false };
    Object.assign(c.enemies, { alive: [guard], remaining: 12 });
    const geometry = new BoxGeometry();
    const dispose = vi.spyOn(geometry, 'dispose');
    const root = new Object3D();
    const target = { ...enemy, alive: true, position: new Vector3(0, 0, -9),
      char: { root, bakePose: () => geometry, skinMaterial: new MeshBasicMaterial() } } as unknown as EnemyInstance;
    director.beginVolley(WEAPONS.smg, from);
    director.beforeHit(target, kill.damage);
    events.emit('enemy:killed', { ...kill, enemy: target });
    director.endVolley();
    director.resolve();
    render.render.mockImplementationOnce(() => expect(root.visible).toBe(false));
    expect(director.draw()).toBe(true);
    expect(root.visible).toBe(true);
    for (let i = 0; i < 80; i++) { time.tick(1 / 60); director.advance(); }
    guard.hasLos = true;
    director.resolve();
    expect(director.draw()).toBe(false);
    expect(dispose).toHaveBeenCalledOnce();
    expect(time.scale).toBe(1);
  });

  it('draws follow-ups as separate moving rounds from the real shot paths', () => {
    const { director, time, fire, clear, render } = setup();
    const line = new Object3D();
    line.name = 'fx.lines';
    render.scene.add(line);
    fire(); clear();
    for (let i = 0; i < 85; i++) { time.tick(1 / 60); director.advance(); }
    for (let i = 0; i < 2; i++) {
      director.beginVolley(WEAPONS.smg, from);
      director.followRay('smg', from, dir, point);
      director.endVolley();
      time.tick(0.04);
      director.advance();
    }
    render.render.mockImplementationOnce(() => {
      expect(line.visible).toBe(false);
      const pieces = render.scene.children[1].children[0].children;
      expect(pieces.length).toBeGreaterThan(1);
      expect(pieces.every(mesh => 'count' in mesh && mesh.count === 2)).toBe(true);
    });
    director.draw();
    expect(line.visible).toBe(true);
    expect(render.scene.children).toEqual([line]);
  });

  it('matches a campaign squad clear to the actual victim', () => {
    const { c, director, fire } = setup();
    Object.assign(c.campaign, { active: true });
    fire();
    director.encounterCleared(enemy.uid + 1);
    director.resolve();
    expect(director.draw()).toBe(false);
    director.encounterCleared(enemy.uid);
    director.resolve();
    expect(director.draw()).toBe(true);
  });
});

describe('projectile presentation', () => {
  it('reads the modified load, including single darts and slug conversions', () => {
    expect(shapeOf(WEAPONS.shotgun)).toBe('pellet');
    expect(shapeOf({ ...WEAPONS.shotgun, load: 'flechette' })).toBe('flechette');
    expect(shapeOf({ ...WEAPONS.tacker, load: 'needle' })).toBe('needle');
    expect(shapeOf({ ...WEAPONS.billhook, pellets: 1 })).toBe('slug');
    expect(shapeOf({ ...WEAPONS.mattock, pellets: 1, slug: true })).toBe('mattockSlug');
    expect(shapeOf(WEAPONS.sabot)).toBe('sabot');
    expect(shapeOf(WEAPONS.smg)).toBe('pistol');
  });

  it('batches dark lead shot and alpha-blended condensation in the same fan', () => {
    const visual = new ShotVisual();
    const cam = BulletCam.replay(from, point, dir, 0.29, () => true)!;
    const fan = visual.place('pellet', cam, [{origin: from, dir, stop: 12}], 0);
    const pellet = fan.children[0] as InstancedMesh;
    const lead = pellet.material as MeshStandardMaterial;
    expect(lead.color.getHex()).toBe(0x535357);
    expect(lead.emissive.getHex()).toBe(0);
    const wake = fan.getObjectByName('bullet.vapor') as InstancedMesh;
    expect(wake.count).toBe(2);
    expect(wake.material).toMatchObject({ transparent: true, depthWrite: false, blending: NormalBlending });
    const round = visual.place('rifle', cam, [], 0);
    expect(round.getObjectByName('bullet.vapor')).toBeDefined();
    expect(round.children.every(piece => (piece as InstancedMesh).material instanceof MeshStandardMaterial
      || piece.name === 'bullet.vapor')).toBe(true);
  });

  it('retains all rays before and after the killing pellet and shrinks the next batch', () => {
    const { director, events, clear, render } = setup();
    director.beginVolley(WEAPONS.shotgun, from);
    const ray = dir.clone();
    director.ray(ray.setX(0.02));
    director.ray(ray.setX(0));
    director.beforeHit(enemy, kill.damage);
    events.emit('enemy:killed', { ...kill, damage: { ...kill.damage, type: 'pellet', source: 'shotgun' } });
    director.ray(ray.setX(-0.02));
    director.endVolley();
    ray.setScalar(50);
    clear();
    render.render.mockImplementation(() => expect(render.scene.children.at(-1)!.children[0]).toMatchObject({ count: 3 }));
    director.draw();
    const visual = new ShotVisual();
    const cam = BulletCam.replay(from, point, dir, 0.3, () => true)!;
    const pellet = { origin: from, dir, stop: 12 };
    visual.place('flechette', cam, Array(139).fill(pellet), 0);
    expect(visual.place('flechette', cam, [pellet], 0).children[0]).toMatchObject({ count: 2 });
  });

  it('puts pellet noses on their recorded hits at contact, excluding cover and preserving misses', () => {
    const { director, events, clear, render, time } = setup();
    director.beginVolley(WEAPONS.shotgun, from);
    const root = new Object3D();
    const target = { ...enemy, alive: true, position: point, char: {
      root, bakePose: () => new BoxGeometry(), skinMaterial: new MeshBasicMaterial(),
    } } as unknown as EnemyInstance;
    const ray = new Vector3();
    const fire = (end: Vector3, lethal = false, corpseAt?: number, entry?: Vector3) => {
      ray.subVectors(end, from).normalize();
      director.ray(ray);
      if (entry) director.pelletHit('shotgun', enemy.uid, entry);
      if (lethal) {
        const damage = { ...kill.damage, type: 'pellet' as const, source: 'shotgun' as const };
        director.beforeHit(target, damage);
        events.emit('enemy:killed', { ...kill, enemy: target, damage });
      }
      if (corpseAt) director.pelletBodyHit('shotgun', root, from.clone().addScaledVector(ray, corpseAt));
      director.followRay('shotgun', from, ray, end, corpseAt);
    };
    const first = new Vector3(0.32, 1.62, -11.8);
    const last = new Vector3(-0.25, 1.35, -12.2);
    // A penetrating hit continues to the wall behind the body.
    fire(first.clone().sub(from).multiplyScalar(2).add(from), false, undefined, first);
    fire(new Vector3(0.1, 1.5, -11.6));
    fire(point, true);
    fire(last.clone().sub(from).multiplyScalar(3).add(from), false, last.distanceTo(from));
    const miss = new Vector3(2, 1.5, -30);
    fire(miss);
    director.endVolley();
    ray.setScalar(0);
    clear();
    for (let i = 0; i < 120; i++) {
      time.tick(1 / 60);
      if (!director.advance()) break;
    }
    render.render.mockImplementation(() => {
      const mesh = render.scene.children[0].children[0] as InstancedMesh;
      for (const p of [point, first, last]) {
        const screen = p.clone().project(render.camera);
        expect(Math.abs(screen.x)).toBeLessThan(1);
        expect(Math.abs(screen.y)).toBeLessThan(1);
      }
      expect(mesh.count).toBe(4);
      mesh.updateWorldMatrix(true, false);
      const expected = [point, first, last, miss.clone().sub(from).setLength(12).add(from)];
      expected.forEach((hit, i) => {
        const m = new Matrix4();
        mesh.getMatrixAt(i, m);
        const tip = new Vector3().setFromMatrixPosition(m.premultiply(mesh.matrixWorld))
          .addScaledVector(hit.clone().sub(from).normalize(), 0.009);
        expect(tip.distanceTo(hit)).toBeLessThan(1e-5);
      });
    });
    expect(director.draw()).toBe(true);
    expect(render.render).toHaveBeenCalledOnce();
  });

  it.each(['shotgun', 'smg'] as const)('keeps a %s miss moving after the lead stops, then retires it at cover', source => {
    const { director, events, clear, render, time } = setup();
    const miss = new Vector3(0.04, 0, -1).normalize();
    director.beginVolley(WEAPONS[source], from);
    director.ray(dir);
    director.beforeHit(enemy, kill.damage);
    events.emit('enemy:killed', { ...kill, damage: { ...kill.damage, source } });
    director.followRay(source, from, dir, point);
    director.ray(miss);
    director.followRay(source, from, miss, from.clone().addScaledVector(miss, 16));
    director.endVolley();
    clear();
    let last = 0, stopped = false;
    render.render.mockImplementation(() => {
      const mesh = render.scene.children.at(-1)?.children[0] as InstancedMesh | undefined;
      if (!mesh?.count) {
        expect(last).toBeGreaterThan(15.7);
        stopped = true;
        return;
      }
      expect(stopped).toBe(false);
      const matrix = new Matrix4();
      mesh.getMatrixAt(mesh.count - 1, matrix);
      const pos = new Vector3().setFromMatrixPosition(matrix).sub(from);
      const travel = pos.dot(miss);
      expect(travel).toBeGreaterThan(last);
      expect(travel).toBeLessThan(16);
      expect(pos.cross(miss).length()).toBeLessThan(1e-5);
      if (travel > 12.3) expect(mesh.count).toBe(1);
      last = travel;
    });
    for (let i = 0; i < 140; i++) {
      time.tick(1 / 60);
      director.advance();
      expect(director.draw()).toBe(true);
    }
    expect(stopped).toBe(true);
  });

  it('keeps a piercing lead in flight past its victim until its recorded wall', () => {
    const { director, events, clear, render, time } = setup();
    director.beginVolley(WEAPONS.smg, from);
    director.ray(dir);
    director.beforeHit(enemy, kill.damage);
    events.emit('enemy:killed', kill);
    director.followRay('smg', from, dir, from.clone().addScaledVector(dir, 15));
    director.endVolley();
    clear();
    for (let i = 0; i < 94; i++) { time.tick(1 / 60); director.advance(); }
    render.render.mockImplementationOnce(() => {
      const travel = render.scene.children[0].position.clone().sub(from).dot(dir);
      expect(travel).toBeGreaterThan(13);
      expect(travel).toBeLessThan(15);
    });
    expect(director.draw()).toBe(true);
    for (let i = 0; i < 30; i++) { time.tick(1 / 60); director.advance(); }
    render.render.mockImplementationOnce(() => expect(render.scene.children).toHaveLength(0));
    expect(director.draw()).toBe(true);
  });

  it.each(['rifle', 'slug', 'pellet', 'flechette', 'sabot', 'shell', 'stake', 'spear'] as const)(
    'continues a follow-up %s beyond the old cutoff without restarting', kind => {
      const visual = new ShotVisual();
      const rounds = [{ kind, origin: from, dir, plane: 12, stop: 16, launch: 0 }];
      let last = 0;
      for (const age of [0.1, 1, 1.6, 1.9, 2.1]) {
        const mesh = visual.follow(rounds, age).children[0].children[0] as InstancedMesh;
        expect(mesh.count).toBe(1);
        const matrix = new Matrix4();
        mesh.getMatrixAt(0, matrix);
        const travel = new Vector3().setFromMatrixPosition(matrix).sub(from).dot(dir);
        expect(travel).toBeGreaterThan(last);
        last = travel;
      }
      expect(visual.follow(rounds, 2.2).children).toHaveLength(0);
      expect(visual.follow(rounds, 2.3).children).toHaveLength(0);
    });

  it('follows a curved path and rejects impossible camera angles', () => {
    const cam = BulletCam.replay(from, point, new Vector3(0, -0.2, -1), 1.6, () => true)!;
    expect(cam.sample(cam.cut * 0.5).bullet.y).toBeGreaterThan(2);
    expect(cam.sample(cam.contact).bullet.distanceTo(point)).toBeCloseTo(0);
    expect(BulletCam.replay(from, point, dir, 1.6, () => false)).toBeNull();
    expect(BulletCam.replay(from, from, dir, 1.6, () => true)).toBeNull();
  });
});

describe('through a wall', () => {
  const normal = new Vector3(0, 0, 1), away = new Vector3(0, 0, -1);
  const through: KillEvent = { ...kill, damage: { ...kill.damage, throughWall: true } };
  const at = (d: number) => from.clone().addScaledVector(dir, d);

  function wallSetup() {
    const s = setup();
    const film = { root: new Group(), start: vi.fn(), burst: vi.fn(), shatter: vi.fn(), show: vi.fn(), clear: vi.fn() };
    let tag = 0;
    const fx = { film, beginWallCapture: vi.fn((more?: number) => more || ++tag), endWallCapture: vi.fn(), dropWallCapture: vi.fn() };
    const decals = { markSequence: 10, replayMarks: vi.fn() };
    const objects = { noteWear: vi.fn(), showWear: vi.fn() };
    Object.assign(s.c, { fx, world: { objects } });
    Object.assign(s.render, { decals });
    /** What Combat tells the camera as a round meets a wall `near` metres out. */
    const wall = (near: number, thick = 0.5) => {
      s.director.wallHit('smg');
      decals.markSequence++;
      s.director.wallPass(at(near), normal, at(near + thick), away, 'concrete', 1);
      decals.markSequence++;
      s.director.wallDone();
    };
    const shoot = (walls: number[], event = through, after: number[] = []) => {
      s.director.beginVolley(WEAPONS.smg, from);
      s.director.ray(dir);
      for (const w of walls) wall(w);
      s.director.beforeHit(enemy, event.damage);
      s.events.emit('enemy:killed', event);
      for (const w of after) wall(w);
      s.director.endVolley();
      s.clear();
    };
    const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 120) { s.time.tick(1 / 120); s.director.advance(); } };
    return { ...s, film, fx, decals, objects, shoot, run };
  }

  it('follows a round through one wall and brings its marks up in the order it makes them', () => {
    const { shoot, run, director, render, decals, film, fx } = wallSetup();
    shoot([6]);
    // Before anything the shot did to the wall.
    expect(decals.replayMarks).toHaveBeenLastCalledWith(10);
    expect(fx.dropWallCapture).toHaveBeenCalledExactlyOnceWith(1);
    expect(film.burst.mock.calls.map(c => [c[1].z, c[6]])).toEqual([[-6, 'entry'], [-6.5, 'exit']]);
    render.render.mockImplementationOnce(() => expect(render.scene.children).toContain(film.root));
    expect(director.draw()).toBe(true);
    expect(render.scene.children).not.toContain(film.root);
    run(0.5);
    expect(decals.replayMarks).toHaveBeenLastCalledWith(11);
    run(0.35);
    expect(decals.replayMarks).toHaveBeenLastCalledWith(12);
    run(1);
    expect(decals.replayMarks).toHaveBeenLastCalledWith();
    run(2);
    expect(film.clear).toHaveBeenCalled();
    expect(director.draw()).toBe(false);
  });

  it('keeps to the wall in front of him when the round goes on into the one behind', () => {
    const { shoot, film, fx, decals, director } = wallSetup();
    shoot([6], through, [14]);
    expect(director.draw()).toBe(true);
    expect(film.burst.mock.calls[0][1].z).toBe(-6);
    expect(fx.dropWallCapture).toHaveBeenCalledExactlyOnceWith(1);
    expect(decals.replayMarks).toHaveBeenLastCalledWith(10);
  });

  it('sets a shell off where it comes out of the wall, and only there', () => {
    const { events, director, clear, film, fx, decals } = wallSetup();
    const blast = vi.fn();
    Object.assign(film, { blast });
    director.beginVolley(WEAPONS.smg, from);
    director.ray(dir);
    director.wallHit('smg');
    director.wallPass(at(6), normal, at(6.5), away, 'concrete', 1);
    director.wallDone();
    decals.markSequence++;
    director.beforeHit(enemy, through.damage);
    events.emit('enemy:killed', through);
    director.wallBlast(at(12), 0.9);
    expect(fx.beginWallCapture).toHaveBeenCalledTimes(1);
    director.wallBlast(at(6.5), 0.9);
    director.wallDone();
    // Its fire belongs to the same wall, so the replay takes it back too.
    expect(fx.beginWallCapture).toHaveBeenLastCalledWith(1);
    director.endVolley();
    clear();
    expect(blast).toHaveBeenCalledOnce();
    expect(blast.mock.calls[0][1].z).toBe(-6.5);
  });

  it('stays in first person for two walls, and for a fragment that left the line of the shot', () => {
    const two = wallSetup();
    two.shoot([4, 8]);
    expect(two.director.draw()).toBe(false);
    const stray = wallSetup();
    stray.shoot([6], { ...through, damage: { ...through.damage, point: new Vector3(1, 1.5, -12) } });
    expect(stray.director.draw()).toBe(false);
    expect(stray.film.start).not.toHaveBeenCalled();
  });

  it('puts the wall back as it is when the player leaves before the strike', () => {
    const { shoot, run, objects, pressed, director, time } = wallSetup();
    shoot([6]);
    expect(objects.showWear.mock.calls.map(c => c[1])).toEqual([true, true]);
    run(0.2);
    pressed.add('jump');
    time.tick(1 / 60);
    director.advance();
    expect(objects.showWear.mock.calls.slice(-2).map(c => c.slice(1))).toEqual([[false], [false]]);
    expect(director.draw()).toBe(false);
  });

  it('a press jumps past the wall to the last cut with the wall already broken', () => {
    const { shoot, run, pressed, director, decals, time } = wallSetup();
    shoot([6]);
    run(0.1);
    pressed.add('fire');
    time.tick(1 / 120);
    director.advance();
    pressed.delete('fire');
    expect(decals.replayMarks).toHaveBeenLastCalledWith(12);
  });
});
