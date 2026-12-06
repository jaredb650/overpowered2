/**
 * The flight tracker (kicks-and-parkour plan 3.11, 3.12): body bowling and the wall splat, with a stub gore whose bodies the
 * test moves by hand, stub enemies that record their hits, and a stub ray against one wall.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterInstance, CorpseHit, Ctx, DamageInfo, RayHit } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { makeCtx } from '../../sandbox/harness';
import { KICK_RULES } from './kickData';
import { bowlDamage, inTheAir, KickFlight, splatDamage } from './kickFlight';

const DT = 1 / 60;

interface Man { uid: number; alive: boolean; center: THREE.Vector3; char: CharacterInstance; hits: DamageInfo[]; dies?: boolean }

function rig(wall: { z: number; normalY?: number } | null = null) {
  const bodies = new Map<unknown, THREE.Vector3>();
  const men: Man[] = [];
  const carries: THREE.Vector3[] = [];
  const gore = {
    centerOf: (t: CharacterInstance | CorpseHit, out: THREE.Vector3) => {
      const key = 'handle' in t ? t.handle : t;
      const at = bodies.get(key);
      if (!at) return false;
      out.copy(at);
      return true;
    },
    carry: vi.fn((t: CharacterInstance | CorpseHit, pull: (p: THREE.Vector3, v: THREE.Vector3) => void) => {
      const key = 'handle' in t ? t.handle : t;
      const at = bodies.get(key);
      if (!at) return null;
      const v = new THREE.Vector3();
      pull(at, v);
      carries.push(v);
      return at;
    }),
    downed: () => null,
  };
  const enemies = {
    query: (c: THREE.Vector3, r: number, out: EnemyInstance[]) => {
      let n = 0;
      for (const m of men) if (m.center.distanceTo(c) <= r + 2) out[n++] = m as unknown as EnemyInstance;
      return n;
    },
    applyDamage: (e: EnemyInstance, d: DamageInfo) => {
      (e as unknown as Man).hits.push({ ...d, point: d.point.clone(), dir: d.dir.clone() });
      return { killed: (e as unknown as Man).dies === true, dealt: d.amount } as never;
    },
  };
  const physics = {
    raycastInto: (o: THREE.Vector3, dir: THREE.Vector3, max: number, _m: number, out: RayHit) => {
      if (!wall || dir.z >= -1e-4) return false;
      const t = (wall.z - o.z) / dir.z;
      if (t < 0 || t > max) return false;
      out.point.copy(o).addScaledVector(dir, t);
      const ny = wall.normalY ?? 0;
      out.normal.set(0, ny, Math.sqrt(1 - ny * ny));
      out.distance = t;
      out.surface = 'concrete';
      return true;
    },
  };
  const hud = { hitMarker: vi.fn(), callout: vi.fn() };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], physics: physics as unknown as Ctx['physics'],
    fx: { bloodHit: vi.fn(), impact: vi.fn() } as unknown as Ctx['fx'],
    audio: { play: vi.fn() } as unknown as Ctx['audio'],
    camera: { addTrauma: vi.fn() } as unknown as Ctx['camera'],
    player: { eye: new THREE.Vector3(0, 1.6, 0) } as unknown as Ctx['player'],
    render: { decals: { add: vi.fn() } } as unknown as Ctx['render'],
  });
  Object.assign(ctx as object, { enemies, hud });
  const flight = new KickFlight(ctx);
  let uid = 1;
  const man = (x: number, y: number, z: number): Man => {
    const m: Man = { uid: uid++, alive: true, center: new THREE.Vector3(x, y, z), char: {} as CharacterInstance, hits: [] };
    men.push(m);
    return m;
  };
  /** A thrown living man's body: `watch` it, then move it with `step`. */
  const thrown = (at: THREE.Vector3) => {
    const m = man(at.x, at.y, at.z);
    bodies.set(m.char, at.clone());
    flight.watch(m as unknown as EnemyInstance, 'kick');
    flight.tick(DT);
    return m;
  };
  const corpse = (at: THREE.Vector3): CorpseHit => {
    const handle = {};
    bodies.set(handle, at.clone());
    const hit: CorpseHit = { distance: 1, point: at.clone(), normal: new THREE.Vector3(), handle, bone: 2, region: 'chest' };
    flight.watchCorpse(hit, 'flyingSideKick');
    flight.tick(DT);
    return hit;
  };
  const move = (key: unknown, v: THREE.Vector3): void => {
    bodies.get(key)!.addScaledVector(v, DT);
    flight.tick(DT);
  };
  return { flight, man, thrown, corpse, move, bodies, carries, hud, ctx };
}

describe('what the tracker follows (a friend\'s kick on the host leaves those bodies alone)', () => {
  it('watches answers for a thrown man by his character and a punted corpse by its handle, and not once the flight ends', () => {
    const r = rig();
    const body = r.thrown(new THREE.Vector3(0, 1, -2));
    const hit = r.corpse(new THREE.Vector3(2, 0.4, -3));
    expect(r.flight.watches(body.char, null)).toBe(true);
    expect(r.flight.watches(null, hit.handle)).toBe(true);
    expect(r.flight.watches({} as CharacterInstance, {})).toBe(false);
    r.flight.clear();
    expect(r.flight.watches(body.char, null)).toBe(false);
    expect(r.flight.watches(null, hit.handle)).toBe(false);
  });
});

describe('body bowling (plan 3.11)', () => {
  it('a body passing 0.8 m from a man at 12 m/s strikes him once with 35 damage, and the next frame not again', () => {
    const r = rig();
    const target = r.man(0.8, 1, -3);
    const body = r.thrown(new THREE.Vector3(0, 1, -2.6));
    const v = new THREE.Vector3(0, 0, -12);
    r.move(body.char, v);
    expect(target.hits).toHaveLength(1);
    const h = target.hits[0]!;
    expect(h.source).toBe('bodyBowl');
    expect(h.type).toBe('crush');
    expect(h.amount).toBeCloseTo(35, 5);
    expect(h.force).toBeCloseTo(600, 5);
    expect(h.dir.z).toBeLessThan(0);
    expect(h.dir.y).toBeGreaterThan(0.2);
    r.move(body.char, v);
    expect(target.hits).toHaveLength(1);
    expect(body.hits).toHaveLength(0);
  });

  it('a body that kills the man it bowls over gives the kicker the kick kill: its sound and the red kill marker; one that does not, neither', () => {
    const r = rig();
    const play = r.ctx.audio.play as unknown as ReturnType<typeof vi.fn>;
    const dies = r.man(0.8, 1, -3);
    dies.dies = true;
    const body = r.thrown(new THREE.Vector3(0, 1, -2.6));
    r.move(body.char, new THREE.Vector3(0, 0, -12));
    expect(dies.hits).toHaveLength(1);
    expect(play.mock.calls.filter(c => c[0] === 'kick_kill')).toHaveLength(1);
    expect(r.hud.hitMarker).toHaveBeenLastCalledWith('kill');

    const q = rig();
    const qplay = q.ctx.audio.play as unknown as ReturnType<typeof vi.fn>;
    const lives = q.man(0.8, 1, -3);
    const b2 = q.thrown(new THREE.Vector3(0, 1, -2.6));
    q.move(b2.char, new THREE.Vector3(0, 0, -12));
    expect(lives.hits).toHaveLength(1);
    expect(qplay.mock.calls.filter(c => c[0] === 'kick_kill')).toHaveLength(0);
    expect(q.hud.hitMarker).toHaveBeenLastCalledWith('body');
  });

  it('at 5 m/s it strikes nobody', () => {
    const r = rig();
    const target = r.man(0.8, 1, -3);
    const body = r.thrown(new THREE.Vector3(0, 1, -2.9));
    r.move(body.char, new THREE.Vector3(0, 0, -5));
    expect(target.hits).toHaveLength(0);
  });

  it('strikes at most four men a throw', () => {
    const r = rig();
    const men = [0.3, 0.5, -0.4, -0.6, 0.1].map(x => r.man(x, 1, -3));
    const body = r.thrown(new THREE.Vector3(0, 1, -2.8));
    r.move(body.char, new THREE.Vector3(0, 0, -12));
    expect(men.filter(m => m.hits.length > 0)).toHaveLength(4);
  });

  it('damage and force by speed, capped', () => {
    expect(bowlDamage(7)).toBe(25);
    expect(bowlDamage(12)).toBe(35);
    expect(bowlDamage(40)).toBe(55);
  });
});

describe('the wall splat (plan 3.12)', () => {
  it('12 m/s into a wall 0.4 m ahead splats once with 42.5 damage, into the wall', () => {
    const r = rig({ z: -3 });
    const body = r.thrown(new THREE.Vector3(0, 1, -2.6));
    r.move(body.char, new THREE.Vector3(0, 0, -12));
    const splats = body.hits.filter(h => h.source === 'wallSplat');
    expect(splats).toHaveLength(1);
    expect(splats[0]!.amount).toBeCloseTo(42.5, 5);
    expect(splats[0]!.dir.z).toBeCloseTo(-1, 5);
    expect(r.hud.callout).toHaveBeenCalledWith('WALL SPLAT');
    r.move(body.char, new THREE.Vector3(0, 0, -12));
    expect(body.hits.filter(h => h.source === 'wallSplat')).toHaveLength(1);
    expect(splatDamage(7)).toBe(30);
    expect(splatDamage(40)).toBe(70);
  });

  it('5 m/s into it does not', () => {
    const r = rig({ z: -3 });
    const body = r.thrown(new THREE.Vector3(0, 1, -2.6));
    r.move(body.char, new THREE.Vector3(0, 0, -5));
    expect(body.hits).toHaveLength(0);
  });

  it('a floor (normal y 1) does not', () => {
    const r = rig({ z: -3, normalY: 1 });
    const body = r.thrown(new THREE.Vector3(0, 1, -2.6));
    r.move(body.char, new THREE.Vector3(0, 0, -12));
    expect(body.hits).toHaveLength(0);
  });

  it('after 7 m of flight it does not', () => {
    const r = rig({ z: -10 });
    const body = r.thrown(new THREE.Vector3(0, 1, -1));
    // 9 m at 21 m/s to the wall, past the 6 m a splat is allowed: it reaches the wall and does not splat.
    const v = new THREE.Vector3(0, 0, -21);
    for (let i = 0; i < 30; i++) r.move(body.char, v);
    expect(r.bodies.get(body.char)!.z).toBeLessThan(-10);
    expect(body.hits.filter(h => h.source === 'wallSplat')).toHaveLength(0);
  });

  it('the knees, the sweep and the hop never splat', () => {
    const r = rig({ z: -3 });
    const m = r.man(0, 1, -2.6);
    r.bodies.set(m.char, new THREE.Vector3(0, 1, -2.6));
    r.flight.watch(m as unknown as EnemyInstance, 'groundKnee');
    r.flight.tick(DT);
    r.move(m.char, new THREE.Vector3(0, 0, -12));
    expect(m.hits).toHaveLength(0);
  });

  it('a dead body is held to the wall here for a second, then let go', () => {
    const r = rig({ z: -3 });
    const hit = r.corpse(new THREE.Vector3(0, 1, -2.6));
    r.move(hit.handle, new THREE.Vector3(0, 0, -12));
    expect(r.flight.stats.corpseSplats).toBe(1);
    const n0 = r.carries.length;
    for (let i = 0; i < 90; i++) r.flight.tick(DT);
    const held = r.carries.length - n0;
    expect(held).toBeGreaterThanOrEqual(57);
    expect(held).toBeLessThanOrEqual(61);
    expect(r.flight.active).toBe(0);
  });
});

describe('inTheAir (plan 3.13)', () => {
  it('down, not landed, and hips 0.35 m or more over standing height', () => {
    const hips = new THREE.Vector3();
    let landed = false;
    const gore = {
      downed: () => ({ center: hips, standing: false, led: false, strength: 0, gap: 0, landed, groundY: 0 }),
      centerOf: (_c: unknown, out: THREE.Vector3) => (out.copy(hips), true),
    };
    const c = {} as CharacterInstance;
    hips.set(0, 1.4, 0);
    expect(inTheAir(gore as never, c)).toBe(true);
    hips.set(0, 1.3, 0);
    expect(inTheAir(gore as never, c)).toBe(false);
    hips.set(0, 2, 0);
    landed = true;
    expect(inTheAir(gore as never, c)).toBe(false);
    expect(inTheAir({ downed: () => null, centerOf: () => false } as never, c)).toBe(false);
    expect(KICK_RULES.juggle.airborneRise).toBe(0.35);
  });
});
