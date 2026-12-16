import { type BufferAttribute, Mesh, Object3D, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, RayHit } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import { RopeField, RopeTuning as T } from './rope';
import { Tracks, TrackTuning } from './tracks';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const sides = 9, vertices = (2 * T.points - 1) * sides;

function stage(Field = RopeField) {
  const scene = new Scene();
  const world = { y: 0, rays: 0 };
  const ctx = makeCtx({
    render: { scene } as unknown as Ctx['render'],
    physics: {
      raycastInto(o: Vector3, d: Vector3, max: number, _g: number, hit: RayHit) {
        world.rays++;
        if (d.y !== -1 || o.y < world.y || o.y > world.y + max) return false;
        hit.point.set(o.x, world.y, o.z);
        hit.normal.set(0, 1, 0);
        hit.distance = o.y - world.y;
        return true;
      },
    } as unknown as Ctx['physics'],
  });
  const field = new Field(ctx, { droplet() {}, spray() {}, burst() {} } as unknown as BloodField);
  field.ensure();
  const geometry = (scene.getObjectByName('gore.guts') as Mesh).geometry;
  const pos = geometry.getAttribute('position') as BufferAttribute;
  const normal = geometry.getAttribute('normal') as BufferAttribute;
  const fold = geometry.getAttribute('aFold') as BufferAttribute;
  const step = (frames = 1, dt = 1 / 60) => {
    for (let i = 0; i < frames; i++) {
      ctx.time.elapsed += dt;
      field.update(dt);
    }
  };
  const hang = () => {
    const owner = new Object3D();
    scene.add(owner);
    owner.position.y = 3;
    field.hang(owner, v(), owner);
    return owner;
  };
  const line = () => {
    field.spill(v(), v());
    const points = field.loosePoints()[0]!;
    for (let i = 0; i < T.points; i++) points.set([(i - 5) * T.segment, T.radius * 1.2, 0], i * 3);
    field.unsettle(v(-1, -1, -1), v(1, 1, 1)); // Re-seed floors and zero velocity on the straight fixture.
    step(130);
    return points;
  };
  return { field, scene, world, step, hang, line, pos, normal, fold, time: ctx.time };
}

/** Read back the actual polygon. Twice the mean squared distance
 * from its centre is the sum of the squared ellipse radii. */
function section(pos: BufferAttribute, ring: number) {
  const p = Array.from({ length: sides }, (_, i) => v().fromBufferAttribute(pos, ring * sides + i));
  const centre = p.reduce((sum, point) => sum.add(point), v()).divideScalar(sides);
  const radial = p.map(point => point.sub(centre));
  const area = radial.reduce((sum, r, i) => sum.add(v().crossVectors(r, radial[(i + 1) % sides]!)), v()).length() * 0.5;
  const product = 2 * area / (sides * Math.sin(2 * Math.PI / sides));
  const squares = 2 * radial.reduce((sum, r) => sum + r.lengthSq(), 0) / sides;
  const major = Math.sqrt((squares + Math.sqrt(Math.max(0, squares ** 2 - 4 * product ** 2))) * 0.5);
  const height = Math.sqrt(2 * radial.reduce((sum, r) => sum + r.y ** 2, 0) / sides);
  return { centre, radial, area, height, major, minor: product / major };
}

describe('organ motion on the shared strand mesh', () => {
  it('trades cross-sectional area for a sustained increase in loop length', () => {
    const { scene, field, step, pos } = stage();
    const anchor = new Object3D();
    scene.add(anchor);
    anchor.position.y = 3;
    field.hang(anchor, v(), anchor, 1, v(0.1));
    const link = (i: number) => field.pointOf(anchor, i, v())!.distanceTo(field.pointOf(anchor, i + 1, v())!);
    step(90);
    const baseline = Array.from({ length: T.points - 1 }, (_, i) => link(i) * section(pos, i * 2 + 1).area);
    for (let i = 0; i < 110; i++) {
      anchor.scale.x += 0.15;
      step();
    }
    step(90);
    const ratios = baseline.map((volume, i) => link(i) * section(pos, i * 2 + 1).area / volume);
    expect(link(5)).toBeGreaterThan(T.segment * T.loopSlack * 1.15);
    expect(Math.max(...ratios.map(r => Math.abs(r - 1)))).toBeLessThan(0.05);
  });

  it('narrows under a moving anchor, then recovers while the same folds keep drying', () => {
    const { hang, step, pos, fold } = stage();
    const anchor = hang();
    step(90);
    const prior = section(pos, 1);
    const material = fold.array.slice();
    anchor.position.y += 0.2;
    step();
    const loaded = section(pos, 1);
    expect(loaded.area).toBeLessThan(prior.area * 0.7);
    step(90);
    expect(section(pos, 1).area / prior.area).toBeCloseTo(1, 2);
    expect(fold.array).toEqual(material);
  });

  it('flattens on support, rounds in free fall and squashes on the lower landing', () => {
    const { line, step, pos, field, world } = stage();
    const points = line();
    const floor = section(pos, 10);
    expect(floor.major / floor.minor).toBeCloseTo(1.5, 2);
    expect(floor.centre.y).toBeCloseTo(floor.height, 5);
    world.y = -1;
    expect(field.unsettle(v(-1, -1, -1), v(1, 1, 1))).toBe(1);
    step(12);
    const air = section(pos, 10);
    expect(air.major / air.minor).toBeLessThan(1.03);
    expect(air.area / floor.area).toBeCloseTo(1, 3);
    expect(field.press(0, -1, 0)).toBe(0);
    let peak = 1;
    for (let i = 0; i < 27; i++) {
      step();
      const at = section(pos, 10);
      if (points[16]! < -1 + T.radius * 1.2 + 0.0001) expect(at.centre.y - at.height).toBeCloseTo(-1, 4);
      peak = Math.max(peak, at.major / at.minor);
    }
    expect(peak).toBeGreaterThan(1.8);
    step(90);
    const settled = section(pos, 10);
    expect(settled.centre.y - settled.height).toBeCloseTo(-1, 5);
    expect(settled.major / floor.major).toBeCloseTo(1, 3);
  });

  it('carries an interrupted press along a sleeping strand with no new rays, centre-line motion or perpetual uploads', () => {
    const { line, step, world, field, pos, normal } = stage();
    const points = line();
    const before = points.slice();
    const initial = section(pos, 10), next = section(pos, 12);
    const rays = world.rays, version = pos.version;
    expect(field.press(0, 0.09, 0)).toBe(0);
    expect(field.press(0, 0, 0.3)).toBe(0);
    expect(field.press(0, 0, 0, 0)).toBe(0);
    step();
    expect(pos.version).toBe(version);
    expect(field.press(0, 0, 0)).toBe(1);
    step(1, 0);
    expect(pos.version).toBe(version);
    step();
    const first = section(pos, 10);
    expect(first.height).toBeLessThan(initial.height * 0.88);
    expect(first.area / initial.area).toBeCloseTo(1, 4);
    const neighbour = section(pos, 12);
    expect(neighbour.height / next.height).toBeGreaterThan(0.98);
    step(3);
    expect(section(pos, 12).height).toBeLessThan(next.height * 0.94);
    expect(world.rays).toBe(rays);
    const loaded = section(pos, 10);
    expect(field.press(0, 0, 0)).toBe(1);
    step();
    const again = section(pos, 10);
    expect(again.height).toBeLessThan(loaded.height);
    expect(again.area / initial.area).toBeCloseTo(1, 4);
    for (let i = 0; i < sides; i++) {
      const n = v().fromBufferAttribute(normal, 10 * sides + i);
      const tangent = v().subVectors(again.radial[(i + 1) % sides]!, again.radial[(i + sides - 1) % sides]!);
      expect(n.length()).toBeCloseTo(1, 5);
      expect(n.dot(tangent.normalize())).toBeCloseTo(0, 5);
    }
    step(120);
    expect(points).toEqual(before);
    expect(section(pos, 10).height / initial.height).toBeCloseTo(1, 5);
    const settled = pos.version;
    step(30);
    expect(pos.version).toBe(settled);
  });

  it('uses actual dry boot plants, including the player stride offset, even without a print', () => {
    const { line, step, field, pos } = stage();
    line();
    const player = { position: v(TrackTuning.stance), yaw: 0, stridePhase: 0, grounded: false };
    const ctx = makeCtx({ player: player as Ctx['player'] });
    const tracks = new Tracks(ctx, { wetAt: () => false } as unknown as BloodField);
    const contacts: Vector3[] = [];
    tracks.onPlant = (x, y, z) => {
      contacts.push(v(x, y, z));
      field.press(x, y, z);
    };
    const initial = section(pos, 10);
    player.stridePhase++;
    tracks.update(1 / 60);
    expect(contacts).toHaveLength(0);
    player.grounded = true;
    player.stridePhase++;
    tracks.update(1 / 60);
    tracks.update(1 / 60);
    step();
    expect(contacts).toEqual([v()]);
    expect(section(pos, 10).height).toBeLessThan(initial.height * 0.88);
    step(90);
    tracks.footfall({}, 0, 0, 0, 1, 0);
    step();
    expect(contacts).toEqual([v(), v()]);
    expect(section(pos, 10).height).toBeLessThan(initial.height * 0.88);
    expect(tracks.laid).toBe(0);
  });

  it('keeps a local pulse and original wet time through a five-minute reanchor and release', () => {
    const { step, time, scene, field, hang, pos, fold } = stage();
    time.elapsed = 1.5;
    const owner = hang();
    step(120);
    time.elapsed += 300;
    const a = field.pointOf(owner, 5, v())!;
    const b = field.pointOf(owner, 6, v())!;
    const contact = v().lerpVectors(a, b, 0.5);
    expect(field.disturb(contact.x + 0.2, contact.y, contact.z)).toBe(0);
    expect(field.disturb(contact.x, contact.y, contact.z)).toBe(1);
    step();
    const bent = section(pos, 11);
    expect(bent.major / bent.minor).toBeGreaterThan(1.12);
    const target = new Object3D();
    target.position.set(0.5, 3.2, 0.1);
    scene.add(target);
    expect(field.reanchor(owner, target, target)).toBe(1);
    owner.removeFromParent();
    step();
    expect(section(pos, 11).major).toBeGreaterThan(bent.major);
    expect(field.drop(target)).toBe(1);
    step();
    expect(field.loose).toBe(1);
    expect(section(pos, 11).major).toBeGreaterThan(bent.major);
    expect(fold.getW(11 * sides)).toBe(1.5);
    step(100);
    const free = section(pos, 11);
    expect(free.major / free.minor).toBeLessThan(1.6);
  });

  it('tapers both released loop ends gradually', () => {
    const { step, scene, field, pos } = stage();
    const owner = new Object3D();
    scene.add(owner);
    owner.position.y = 3;
    field.hang(owner, v(), owner, 1, v(0.14));
    step(90);
    const ends = [0, 2 * T.points - 2];
    const open = ends.map(i => section(pos, i).area);
    field.drop(owner);
    step();
    ends.forEach((end, i) => expect(section(pos, end).area / open[i]!).toBeGreaterThan(0.9));
    step(10);
    ends.forEach((end, i) => expect(section(pos, end).area / open[i]!).toBeLessThan(0.2));
  });

  it('propagates at the same rate from 30 to 120 Hz and bounds repeated impulses', () => {
    const samples = [30, 60, 120].map(hz => {
      const { line, step, field, pos } = stage();
      line();
      const start = section(pos, 10);
      field.press(0, 0, 0);
      const wave = [];
      for (let i = 0; i < 5; i++) {
        step(hz / 30, 1 / hz);
        const at = section(pos, 10), near = section(pos, 12);
        wave.push(at.height, near.height);
      }
      for (let i = 0; i < 30; i++) {
        field.press(0, 0, 0, 100);
        step(1, 1 / hz);
        const at = section(pos, 10);
        expect(at.major / at.minor).toBeLessThan(3);
        expect(at.area / start.area).toBeCloseTo(1, 4);
      }
      return wave;
    });
    expect(samples[1]).toEqual(samples[0]);
    expect(samples[2]).toEqual(samples[0]);
  });

  it('fully resets a loaded slot on replacement, including wet time and transported axes', () => {
    const { line, step, field, pos, fold, time } = stage();
    line();
    field.press(0, 0, 0);
    step(2);
    for (let i = 1; i < T.max; i++) field.spill(v(i, 3), v());
    const clean = stage();
    clean.time.elapsed = time.elapsed;
    const birth = time.elapsed;
    for (const f of [field, clean.field]) f.spill(v(0, 2), v(0.5, 0.1), 1, 30);
    step();
    clean.step();
    expect(pos.array.slice(0, vertices * 3)).toEqual(clean.pos.array.slice(0, vertices * 3));
    expect(fold.getW(0)).toBeCloseTo(birth, 5);
    expect(fold.getW(vertices - 1)).toBeCloseTo(birth, 5);
    field.clear();
    expect(field.press(0, 0, 0)).toBe(0);
    expect(field.disturb(0, 2, 0)).toBe(0);
  });

  it('retains the legacy geometry and identical physics with viscera4 disabled', async () => {
    vi.resetModules();
    vi.stubGlobal('location', { search: '?viscera4=0' });
    try {
      const legacy = stage((await import('./rope')).RopeField);
      const current = stage();
      expect(legacy.pos.count).toBe(T.max * (2 * T.points - 1) * 7);
      expect(legacy.fold).toBeUndefined();
      const original = legacy.line(), modern = current.line();
      expect(legacy.field.press(0, 0, 0)).toBe(0);
      expect(legacy.field.disturb(0, T.radius, 0)).toBe(0);
      expect(current.field.press(0, 0, 0)).toBe(1);
      for (const stage of [legacy, current]) {
        stage.world.y = -0.6;
        stage.field.unsettle(v(-1, -1, -1), v(1, 1, 1));
      }
      for (const dt of [1e-4, 1 / 30, 1 / 60, 1 / 120]) {
        current.step(14, dt);
        legacy.step(14, dt);
        expect(modern).toEqual(original);
        expect(current.world.rays).toBe(legacy.world.rays);
      }
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
