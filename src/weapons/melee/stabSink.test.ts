import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterInstance, Ctx } from '../../core/contracts';
import { STAB_SINK, StabHold, nextShare, stabPullAt, stabSinkDepth } from './stabSink';

describe('the stab\'s blade in a body, by share of the move', () => {
  const S = STAB_SINK;
  it('buries most of the 0.86 m blade, a little more on a kill, keeping the guard and some steel in view', () => {
    expect(S.hit).toBeGreaterThanOrEqual(0.55);
    expect(S.kill).toBeGreaterThan(S.hit);
    expect(S.kill).toBeLessThanOrEqual(0.76);
  });
  it('the shares run in order: in, held, out, inside the move', () => {
    expect(S.enter).toBeGreaterThan(0);
    expect(S.enter).toBeLessThan(0.15);
    expect(S.hold).toBeLessThan(S.withdraw);
    expect(S.withdraw).toBeLessThanOrEqual(1);
  });
  it('nothing before contact; in fast from the contact frame; all the way in by `enter`', () => {
    const at = 0.31;
    expect(stabSinkDepth(0.6, at, 0.3)).toBe(0);
    expect(stabSinkDepth(0.6, at, at)).toBe(0);
    // Fast: three quarters in halfway through `enter`.
    expect(stabSinkDepth(0.6, at, at + S.enter / 2)).toBeCloseTo(0.6 * 0.75, 6);
    expect(stabSinkDepth(0.6, at, at + S.enter)).toBeCloseTo(0.6, 6);
  });
  it('held to `hold`, half out halfway to `withdraw`, all out by it and after', () => {
    expect(stabSinkDepth(0.6, 0, S.hold)).toBeCloseTo(0.6, 6);
    expect(stabSinkDepth(0.6, 0, (S.hold + S.withdraw) / 2)).toBeCloseTo(0.3, 6);
    expect(stabSinkDepth(0.6, 0, S.withdraw)).toBe(0);
    expect(stabSinkDepth(0.6, 0, 1)).toBe(0);
  });
  it('a body met late still takes the blade all the way in before it comes out', () => {
    const at = S.hold - S.enter / 2;
    expect(stabSinkDepth(0.7, at, at + S.enter)).toBeCloseTo(0.7, 6);
    expect(stabPullAt(at)).toBeCloseTo(at + S.enter, 9);
    expect(stabPullAt(0)).toBe(S.hold);
  });
  it('never more than the depth, never less than nothing, across the move', () => {
    for (let i = 0; i <= 200; i++) {
      const m = stabSinkDepth(0.7, 0.2, i / 200);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(0.7 + 1e-9);
    }
  });
});

describe('the viewmodel\'s share, a frame on', () => {
  it('steps on by its last step, scaled to this frame\'s time, and holds still on a fresh move', () => {
    expect(nextShare(0.5, 0.4, 1 / 60, 1 / 60)).toBeCloseTo(0.6, 9);
    expect(nextShare(0.5, 0.4, 1 / 120, 1 / 60)).toBeCloseTo(0.55, 9);
    expect(nextShare(0.2, 0.6, 1 / 60, 1 / 60)).toBe(0.2);
    expect(nextShare(0.2, 0, 1 / 60, 0)).toBe(0.2);
  });
});

describe('a body held on the blade (StabHold)', () => {
  const DT = 1 / 60;
  const fwd = new THREE.Vector3(0, 0, -1);
  function world(found = 0) {
    const chest = new THREE.Vector3(0, 1.3, -2.2);
    const calls: { target: unknown; share: number; v: THREE.Vector3 }[] = [];
    let frames = 0;
    let missing = 0;
    let stuck = false;
    const ctx = {
      time: { dt: DT },
      gore: {
        carry(target: unknown, pull: (p: THREE.Vector3, v: THREE.Vector3) => void, share = 0) {
          if (missing > 0) {
            missing--;
            return null;
          }
          const v = new THREE.Vector3();
          pull(chest, v);
          calls.push({ target, share, v: v.clone() });
          if (!stuck) chest.addScaledVector(v, DT);
          return chest;
        },
        raycastCorpses: () => (frames++ < found ? null : { distance: 1, point: chest.clone(), normal: new THREE.Vector3(), handle: 'body', bone: 3, region: 'chest' }),
      },
    } as unknown as Ctx;
    return { ctx, chest, calls, hold: new StabHold(ctx), set missing(n: number) { missing = n; }, set stuck(s: boolean) { stuck = s; } };
  }
  const eye = new THREE.Vector3(0, 1.6, 0);

  it('keeps the part where the blade has it, then throws it off toward the player and down on the pull-out', () => {
    const w = world();
    const char = {} as CharacterInstance;
    w.hold.start(char);
    for (let i = 0; i < 10; i++) w.hold.tick(DT, eye, fwd);
    expect(w.calls.length).toBe(10);
    expect(w.calls.every(c => c.target === char)).toBe(true);
    expect(w.chest.distanceTo(new THREE.Vector3(0, 1.3, -2.2))).toBeLessThan(1e-6);
    w.hold.release(new THREE.Vector3(0, 0, 1));
    const last = w.calls.at(-1)!;
    expect(last.share).toBe(1);
    expect(last.v.z).toBeCloseTo(STAB_SINK.held.back, 6);
    expect(last.v.y).toBeCloseTo(-STAB_SINK.held.down, 6);
    expect(w.hold.on).toBe(false);
    expect(w.hold.ended).toBe('pull');
    w.hold.tick(DT, eye, fwd);
    expect(w.calls.length).toBe(11);
  });

  it('follows the swinger: the part stays the same distance down their line as they move', () => {
    const w = world();
    w.hold.start({} as CharacterInstance);
    w.hold.tick(DT, eye, fwd);
    const moved = eye.clone().add(new THREE.Vector3(0, 0, -0.3));
    for (let i = 0; i < 5; i++) w.hold.tick(DT, moved, fwd);
    expect(w.chest.z).toBeCloseTo(-2.5, 6);
  });

  it('waits for gore to have the body (the kill on its way), and the cap counts from the start', () => {
    const w = world();
    w.missing = 5;
    w.hold.start({} as CharacterInstance);
    for (let i = 0; i < 5; i++) w.hold.tick(DT, eye, fwd);
    expect(w.hold.on).toBe(true);
    expect(w.hold.held).toBe(false);
    w.hold.tick(DT, eye, fwd);
    expect(w.hold.held).toBe(true);
  });

  it('lets go at the cap however the move goes, throwing nothing', () => {
    const w = world();
    w.hold.start({} as CharacterInstance);
    let t = 0;
    while (w.hold.on && t < 2) {
      w.hold.tick(DT, eye, fwd);
      t += DT;
    }
    expect(w.hold.ended).toBe('cap');
    expect(t).toBeGreaterThanOrEqual(STAB_SINK.held.cap - 1e-9);
    expect(t).toBeLessThanOrEqual(STAB_SINK.held.cap + DT + 1e-9);
    expect(w.calls.some(c => c.share === 1)).toBe(false);
  });

  it('lets go when the part slips off the blade: the swinger was thrown clear', () => {
    const w = world();
    w.hold.start({} as CharacterInstance);
    w.hold.tick(DT, eye, fwd);
    w.stuck = true;
    w.hold.tick(DT, eye.clone().add(new THREE.Vector3(0, 0, 2)), fwd);
    expect(w.hold.on).toBe(false);
    expect(w.hold.ended).toBe('slip');
  });

  it('dropped: let go where it is', () => {
    const w = world();
    w.hold.start({} as CharacterInstance);
    w.hold.tick(DT, eye, fwd);
    w.hold.drop();
    expect(w.hold.ended).toBe('drop');
    w.hold.release(new THREE.Vector3(0, 0, 1));
    expect(w.calls.some(c => c.share === 1)).toBe(false);
  });

  it('on a teammate\'s screen: the first dead body on the blade\'s line, held by the part the line meets, let go at their pull-out', () => {
    // No body there for three frames: three looks a frame (the line, then 0.35 and 0.7 m lower) find nothing.
    const w = world(9);
    w.hold.watch(new THREE.Vector3(0, 1.3, -2.2), fwd);
    for (let i = 0; i < 3; i++) w.hold.tick(DT, eye, fwd);
    expect(w.calls.length).toBe(0);
    w.hold.tick(DT, eye, fwd);
    expect(w.calls.length).toBe(1);
    const held = w.calls[0]!.target as { handle: unknown; bone: number };
    expect(held.handle).toBe('body');
    expect(held.bone).toBe(3);
    w.hold.release(new THREE.Vector3(0, 0, 1));
    expect(w.calls.at(-1)!.share).toBe(1);
    expect(w.calls.at(-1)!.v.z).toBeGreaterThan(0);
  });

  it('on a teammate\'s screen: a body already falling under the line is found lower down it', () => {
    const w = world();
    const looked: number[] = [];
    const g = w.ctx.gore as unknown as { raycastCorpses: (from: THREE.Vector3, dir: THREE.Vector3, max: number) => unknown };
    const real = g.raycastCorpses;
    // The body is 0.6 m under the line: only the look 0.7 m lower meets it.
    g.raycastCorpses = (from, dir, max) => { looked.push(from.y); return from.y < 0.7 ? real(from, dir, max) : null; };
    w.hold.watch(new THREE.Vector3(0, 1.3, -2.2), fwd);
    w.hold.tick(DT, eye, fwd);
    expect(looked.map(y => +y.toFixed(2))).toEqual([1.3, 0.95, 0.6]);
    expect(w.calls).toHaveLength(1);
  });
});
