import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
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
const enemy = { uid: 9, yaw: 0, center: point } as EnemyInstance;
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
    director.beforeDeath(target, kill.damage);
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
    events.emit('enemy:killed', { ...kill, damage: { ...kill.damage, type: 'pellet', source: 'shotgun' } });
    director.ray(ray.setX(-0.02));
    director.endVolley();
    ray.setScalar(50);
    clear();
    render.render.mockImplementation(() => expect(render.scene.children[0].children[0]).toMatchObject({ count: 3 }));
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
        director.beforeDeath(target, damage);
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
    events.emit('enemy:killed', { ...kill, damage: { ...kill.damage, source } });
    director.followRay(source, from, dir, point);
    director.ray(miss);
    director.followRay(source, from, miss, from.clone().addScaledVector(miss, 16));
    director.endVolley();
    clear();
    let last = 0, stopped = false;
    render.render.mockImplementation(() => {
      const mesh = render.scene.children[0]?.children[0] as InstancedMesh | undefined;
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
