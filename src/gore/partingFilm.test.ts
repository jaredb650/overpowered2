import { Bone, Group, Quaternion, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { BLOOD_STRIDE } from '../fx/layers/hose';
import { PartingFilm } from './partingFilm';

const origin = new Vector3(0, 1, 0), vertical = new Vector3(0, 1, 0);
const loose = () => ({ generation: 1, p: origin.clone(), q: new Quaternion(), alive: true, dry: false });

function scene(distance = 2, starved = false) {
  const time = { elapsed: 1 };
  const render = { camera: { position: new Vector3(0, 1, distance) }, dynamicResolution: { starved } };
  const film = new PartingFilm({ time, render } as unknown as Ctx);
  const release = vi.fn(() => true);
  film.release = release;
  const root = new Group(), a = new Bone(), b = new Bone();
  root.add(a, b);
  a.position.copy(origin);
  b.position.copy(origin);
  const join = (end: Bone | ReturnType<typeof loose> = b) => film.join(a, end, origin, vertical, 0.09);
  const draw = (age: number, limit = 220) => {
    time.elapsed = 1 + age;
    const buf = new Float32Array(220 * BLOOD_STRIDE).fill(19);
    const count = film.append(buf, 0, limit, time.elapsed);
    expect(count).toBeLessThanOrEqual(limit);
    expect(buf.subarray(count * BLOOD_STRIDE).every(x => x === 19)).toBe(true);
    const used = buf.slice(0, count * BLOOD_STRIDE);
    expect(used.every(Number.isFinite)).toBe(true);
    return { count, used };
  };
  return { film, join, draw, root, a, b, release };
}

const enabled = Gore4.liquid;
afterEach(() => { Gore4.liquid = enabled; });

describe('wet film across real parting surfaces', () => {
  it('sags, thins, breaks sequentially and sheds only once despite repeated draws', () => {
    const { join, draw, b, release } = scene();
    join();
    expect(draw(0).count).toBe(0);
    b.position.x = 0.13;
    const sheet = draw(0.04);
    expect(sheet.count).toBe(45);
    const centre = 4 * BLOOD_STRIDE;
    expect(sheet.used[centre + 1]).toBeLessThan(1);
    expect(-sheet.used[centre + 6]!).toBeLessThan(-sheet.used[6]!);
    expect(draw(0.04)).toEqual(sheet);
    b.position.x = 0.43;
    const partial = draw(0.065);
    expect(partial.count).toBeGreaterThan(40);
    expect(partial.count).toBeLessThan(45);
    expect(release).not.toHaveBeenCalled();
    b.position.x = 0.63;
    expect(draw(0.09).count).toBe(40);
    draw(0.09);
    expect(release).toHaveBeenCalledTimes(1);
    expect(draw(0.192).count).toBe(0);
  });

  it('holds the same world anchor across both a skin handoff and a fragment in the same tick', () => {
    const { join, draw, film, a, b, root } = scene();
    join();
    b.position.x = 0.14;
    const start = draw(0.04);
    expect(start.count).toBeGreaterThan(0);
    const proxy = new Bone();
    proxy.position.set(0.04, 1.1, -0.12);
    proxy.rotation.z = 0.8;
    root.add(proxy);
    film.reanchor(a, proxy);
    const piece = loose();
    piece.p.set(0.19, 1.03, 0.11);
    piece.q.setFromAxisAngle(vertical, 1.7);
    film.fragment(b, piece);
    film.forget(a); film.forget(b);
    a.removeFromParent(); b.removeFromParent();
    const current = draw(0.04);
    expect(current.count).toBe(start.count);
    const err = current.used.reduce((m, x, i) => Math.max(m, Math.abs(x - start.used[i]!)), 0);
    expect(err).toBeLessThan(1e-6);
    piece.p.x += 0.061;
    expect(draw(0.06).used[8 * BLOOD_STRIDE]).toBeCloseTo(start.used[8 * BLOOD_STRIDE]! + 0.061);
    piece.generation++;
    expect(draw(0.07).count).toBe(0);
  });

  it('respects spare points, distance, quality, capacity and the master switch', () => {
    const full = scene();
    for (let i = 0; i < 9; i++) full.join();
    full.b.position.x = 0.12;
    expect(full.draw(0.04).count).toBe(180);
    expect(full.draw(0.04, 8).count).toBe(0);
    expect(full.draw(0.04, 17).count).toBe(9);
    full.film.clear();
    expect(full.draw(0.04).count).toBe(0);
    for (const [distance, starved, count] of [[7, false, 9], [14, false, 0], [4, true, 9], [7, true, 0]] as const) {
      const s = scene(distance, starved);
      s.join(); s.b.position.x = 0.11;
      expect(s.draw(0.05).count).toBe(count);
    }
    Gore4.liquid = false;
    full.join();
    expect(full.draw(0.06).count).toBe(0);
  });

  it('does not leave orphaned films or cast beads from still, retired, dry or teleported points', () => {
    for (const mode of ['still', 'retire', 'miss', 'dry', 'hidden', 'forget', 'recycle']) {
      const { join, draw, a, root, film, release } = scene();
      const piece = loose();
      join(piece);
      if (mode === 'retire') piece.alive = false;
      if (mode === 'miss') piece.p.x += 3;
      if (mode === 'dry') piece.dry = true;
      if (mode === 'hidden') a.visible = false;
      if (mode === 'forget') film.forget(root);
      if (mode === 'recycle') piece.generation++;
      if (mode !== 'still') piece.p.x += 0.52;
      expect(draw(0.07).count).toBe(0);
      expect(draw(0.29).count).toBe(0);
      expect(release).not.toHaveBeenCalled();
    }
  });
});
