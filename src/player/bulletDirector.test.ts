import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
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
    expect(vi.mocked(c.audio.play).mock.calls.map(call => call[0])).toEqual(['bullet_whizz', 'bullet_flyby', 'bullet_body']);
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
    const fan = visual.place('pellet', cam, [dir], 0);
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
    visual.place('flechette', cam, Array(139).fill(dir), 0.1);
    expect(visual.place('flechette', cam, [dir], 0.2).children[0]).toMatchObject({ count: 2 });
  });

  it('follows a curved path and rejects impossible camera angles', () => {
    const cam = BulletCam.replay(from, point, new Vector3(0, -0.2, -1), 1.6, () => true)!;
    expect(cam.sample(cam.cut * 0.5).bullet.y).toBeGreaterThan(2);
    expect(cam.sample(cam.contact).bullet.distanceTo(point)).toBeCloseTo(0);
    expect(BulletCam.replay(from, point, dir, 1.6, () => false)).toBeNull();
    expect(BulletCam.replay(from, from, dir, 1.6, () => true)).toBeNull();
  });
});
