import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { EventBus } from '../core/events';
import { AntiAir, type Sky } from '../progression/callins/antiAir';
import type { Aircraft } from '../progression/callins/shared';
import type { Combat } from '../weapons/Combat';
import { Projectiles } from '../weapons/Projectiles';
import { PointDefShoulder } from './shoulders/pointdef';
import type { ShoulderUpdateContext } from './shoulders/types';
import { FrameThreats, MAX_THREATS, bearingOf, type Bearing } from './threats';

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('where a threat is drawn', () => {
  const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 1000);
  camera.updateMatrixWorld();
  const look = (p: THREE.Vector3): Bearing => bearingOf(p, camera, { onScreen: false, x: 0, y: 0 });

  it('puts it on the attacker ahead, and on the ring to the sides, above and behind', () => {
    const ahead = look(at(2, 1, -30));
    expect(ahead.onScreen).toBe(true);
    expect(ahead.x).toBeGreaterThan(0);
    expect(ahead.y).toBeGreaterThan(0);
    for (const [p, x, y] of [[at(-20, 0, 0), -1, 0], [at(20, 0, 0), 1, 0], [at(0, 40, -2), 0, 1], [at(0, 0, 30), 0, -1], [at(0, -40, -2), 0, -1]] as const) {
      const b = look(p);
      expect(b.onScreen).toBe(false);
      expect(b.x).toBeCloseTo(x, 1);
      expect(b.y).toBeCloseTo(y, 1);
    }
  });

  it('keeps straight behind at the foot of the ring for a missile that climbs, and never jumps across the side', () => {
    expect(look(at(0, 15, 30)).y).toBeCloseTo(-1);
    const before = look(at(20, 6, -0.01)), after = look(at(20, 6, 0.01));
    expect(after.x).toBeCloseTo(before.x, 2);
    expect(after.y).toBeCloseTo(before.y, 2);
  });

  it('turns with the pilot', () => {
    const turned = new THREE.PerspectiveCamera(75, 1.6, 0.1, 1000);
    turned.rotation.y = Math.PI / 2;
    turned.position.set(5, 2, 5);
    turned.updateMatrixWorld();
    const b: Bearing = { onScreen: false, x: 0, y: 0 };
    expect(bearingOf(at(-30, 2, 5), turned, b).onScreen).toBe(true);
    expect(bearingOf(at(5, 2, -30), turned, b)).toMatchObject({ onScreen: false, x: 1 });
  });
});

describe('who has the Frame', () => {
  const harness = () => {
    const events = new EventBus<Record<string, never>>() as unknown as Ctx['events'];
    const play = vi.fn();
    return { events, play, ctx: { events, audio: { play } } as unknown as Ctx };
  };

  it('lists missiles first, then the nearest, keeps the worst when there are too many, and forgets them all at once', () => {
    const { events, ctx } = harness();
    const threats = new FrameThreats();
    let on = true;
    events.on('frame:threats', sink => {
      if (!on) return;
      for (let i = 0; i < MAX_THREATS + 2; i++) sink.add(at(0, 0, 50 - i), false);
      sink.add(at(0, 0, 200), true);
      sink.add(at(0, 0, 90), true);
    });
    threats.gather(ctx, at(0, 0, 0));
    expect(threats.list.slice(0, threats.count).map(t => [t.missile, t.distance])).toEqual([[true, 90], [true, 200], [false, 43], [false, 44], [false, 45], [false, 46]]);
    expect(new Set(threats.list).size).toBe(MAX_THREATS);
    on = false;
    threats.gather(ctx, at(0, 0, 0));
    expect(threats.count).toBe(0);
  });

  it('sounds one warning as a silent threat starts, and none for one that has its own', () => {
    const { events, play, ctx } = harness();
    const threats = new FrameThreats();
    let say: [missile: boolean, voiced: boolean] | null = [false, false];
    events.on('frame:threats', sink => { if (say) sink.add(at(0, 0, 9), ...say); });
    const heard = () => { play.mockClear(); threats.gather(ctx, at(0, 0, 0)); return play.mock.calls.map(c => c[0]); };
    expect(heard()).toEqual(['aa_lock']);
    expect(heard()).toEqual([]);
    say = [true, false];
    expect(heard()).toEqual(['aa_launch']);
    expect(heard()).toEqual([]);
    say = null;
    expect(heard()).toEqual([]);
    say = [true, true];
    expect(heard()).toEqual([]);
  });

  function hunterScenario() {
    const { events, play, ctx } = harness();
    Object.assign(ctx, {
      enemies: { alive: [], vehicles: null }, time: { dt: 0.1 }, camera: { addTrauma: vi.fn() },
      fx: { attachEmitter: vi.fn(), muzzleFlash: vi.fn(), smoke: vi.fn(), explosion: vi.fn() }, render: { scene: new THREE.Scene() },
    });
    const sky = { flash: vi.fn(), flare: vi.fn(), update: vi.fn(), clear: vi.fn() } as unknown as Sky;
    const antiAir = new AntiAir(ctx, sky, new Set());
    const plane = (sources: string, x: number) => ({
      position: at(x, 4, 0), sources, flown: true, huntable: true, flares: 3, autoFlares: false, rounds: 0, hits: 9,
      hit: vi.fn(() => false), popFlares: vi.fn(),
    }) as unknown as Aircraft;
    const frame = plane('frame_', 0), gunship = plane('ac130_', 90);
    const hunter = { alive: true, isBoss: false, uid: 4, id: 'rocketeer', center: at(0, 1, 120) };
    return { ctx, play, antiAir, frame, gunship, hunter };
  }

  it('lets passive Point Defence stop a rocketeer top attack before it hits the Frame', () => {
    const { ctx, antiAir, frame, hunter } = hunterScenario();
    Object.assign(ctx, { combat: { interceptEnemyProjectiles: () => 0 } });
    const turret = new PointDefShoulder(ctx);
    const update = {
      online: true, feet: at(0, 0, 0), mountPos: (out: THREE.Vector3) => out.set(1, 6, 0),
    } as ShoulderUpdateContext;
    antiAir.hunts.push({ enemy: hunter as never, target: frame, boss: false, lock: 0, lockFor: 1, beepIn: 9, missile: null });
    antiAir.update(0.1, [frame]);
    const body = antiAir.missiles[0]!.body;
    turret.update(0.1, update);
    expect(turret.charges).toBe(6);
    for (let i = 0; i < 60 && antiAir.hunts.length; i++) {
      antiAir.update(0.1, [frame]);
      turret.update(0.1, update);
    }
    expect(frame.hit).not.toHaveBeenCalled();
    expect(turret.charges).toBe(5);
    expect(body.parent).toBeNull();
    expect(antiAir.hunts).toHaveLength(0);
  });

  it('follows a hunter through its lock, its missile and the smoke that draws it off, and ignores one after another aircraft', () => {
    const { ctx, play, antiAir, frame, gunship, hunter } = hunterScenario();
    const other = { ...hunter, uid: 5 };
    for (const [enemy, target] of [[hunter, frame], [other, gunship]] as const) {
      antiAir.hunts.push({ enemy: enemy as never, target, boss: false, lock: 0.3, lockFor: 0.3, beepIn: 9, missile: null });
    }
    const threats = new FrameThreats();
    const now = () => { threats.gather(ctx, frame.position); return threats.list.slice(0, threats.count); };
    expect(now()).toMatchObject([{ missile: false, at: hunter.center }]);
    for (let i = 0; i < 4; i++) antiAir.update(0.1, [frame, gunship]);
    const missile = antiAir.hunts.find(h => h.target === frame)!.missile!;
    expect(now()).toMatchObject([{ missile: true, at: missile.body.position }]);
    const was = threats.list[0]!.distance;
    for (let i = 0; i < 8; i++) antiAir.update(0.1, [frame, gunship]);
    expect(now()[0]!.distance).toBeLessThan(was);
    frame.flares--;
    antiAir.update(0.1, [frame, gunship]);
    expect(now()).toEqual([]);
    expect(play.mock.calls.filter(c => c[0] === 'aa_launch')).toHaveLength(2);
  });

  it('marks a rocket that steers at the pilot, never a straight one, the pilot\'s own or one a decoy has drawn off', () => {
    const { ctx } = harness();
    const decoys = { count: 0, pickTarget: () => at(9, 0, 9) };
    Object.assign(ctx, { render: { scene: new THREE.Scene() }, decoys });
    const rockets = new Projectiles(ctx, { watching: 0 } as unknown as Combat);
    rockets.init();
    const fire = (z: number, team: 'enemy' | 'player', homing: number) => rockets.spawn({
      origin: at(0, 1, z), velocity: at(0, 0, -1), kind: 'rocket', team, damage: 1, source: 'test', lifetime: 9, trail: 'none', homing,
    });
    fire(30, 'enemy', 0);
    fire(40, 'player', 2);
    fire(50, 'enemy', 2);
    const threats = new FrameThreats();
    threats.gather(ctx, at(0, 1, 0));
    expect(threats.list.slice(0, threats.count)).toMatchObject([{ missile: true, distance: 50 }]);
    decoys.count = 1;
    threats.gather(ctx, at(0, 1, 0));
    expect(threats.count).toBe(0);
  });
});
