import { describe, expect, it, vi } from 'vitest';
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import type { Ctx, GameEvents } from '../core/contracts';
import type { EnemyInstance, KillEvent } from '../core/gameplay';
import { EventBus } from '../core/events';
import { GameTime } from '../core/time';
import { WEAPONS } from '../weapons/data';
import { BulletCam } from './bulletCam';
import { BulletDirector } from './bulletDirector';
import { shapeOf, ShotVisual } from './shotVisual';

const from = new Vector3(0, 1.5, 0);
const point = new Vector3(0, 1.5, -12);
const dir = new Vector3(0, 0, -1);
const enemy = { uid: 9 } as EnemyInstance;
const kill = { enemy, damage: { source: 'smg', type: 'bullet', point, dir } } as KillEvent;

function setup() {
  const events = new EventBus<GameEvents>();
  const time = new GameTime();
  time.tick(1 / 60);
  const pressed = new Set<string>();
  const render = { scene: new Scene(), camera: new PerspectiveCamera(90), viewScene: new Scene(), render: vi.fn() };
  const c = {
    events, time, render, game: { state: 'playing' }, player: { alive: true, position: from },
    enemies: { remaining: 1, alive: [] }, campaign: { active: false },
    input: { pressed: (a: string) => pressed.has(a), consumeLook: vi.fn() },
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
    const tracer = new Object3D();
    tracer.name = 'fx.lines';
    render.scene.add(tracer);
    fire();
    director.resolve();
    expect(director.draw()).toBe(false);
    clear();
    expect(time.scale).toBe(0);
    render.render.mockImplementationOnce(() => {
      expect(render.camera.position.length()).toBeGreaterThan(0);
      expect(render.viewScene.visible).toBe(false);
      expect(tracer.visible).toBe(false);
      throw new Error('test draw failure');
    });
    expect(() => director.draw()).toThrow('test draw failure');
    expect(render.scene.children).toEqual([tracer]);
    expect(tracer.visible).toBe(true);
    expect(render.camera.position.length()).toBe(0);
    expect(render.viewScene.visible).toBe(true);
    expect(render.camera.fov).toBe(90);
    for (let i = 0; i < 90; i++) { time.tick(1 / 60); director.advance(); }
    expect(director.draw()).toBe(false);
    expect(time.scale).toBeCloseTo(0.8);
  });

  it('resumes the weapon clock immediately for a new burst without emitting another shot', () => {
    const { fire, clear, director, pressed, events, time } = setup();
    const shots = vi.fn();
    events.on('weapon:fired', shots);
    fire(); clear();
    expect(director.advance()).toBe(true);
    expect(time.playerDt).toBe(0);
    pressed.add('fire');
    expect(director.advance()).toBe(false);
    expect(time.playerDt).toBeCloseTo(time.realDt * 0.44);
    expect(director.draw()).toBe(true);
    expect(shots).not.toHaveBeenCalled();
    pressed.add('jump');
    director.advance();
    expect(time.scale).toBe(1);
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
    expect(shapeOf({ ...WEAPONS.tacker, load: 'needle' })).toBe('flechette');
    expect(shapeOf({ ...WEAPONS.billhook, pellets: 1 })).toBe('slug');
    expect(shapeOf({ ...WEAPONS.mattock, pellets: 1, slug: true })).toBe('slug');
    expect(shapeOf(WEAPONS.sabot)).toBe('sabot');
    expect(shapeOf(WEAPONS.smg)).toBe('round');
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
    expect(cam.sample(cam.contact * 0.5).bullet.y).toBeGreaterThan(2);
    expect(cam.sample(cam.contact).bullet.distanceTo(point)).toBeCloseTo(0);
    expect(BulletCam.replay(from, point, dir, 1.6, () => false)).toBeNull();
    expect(BulletCam.replay(from, from, dir, 1.6, () => true)).toBeNull();
  });
});
