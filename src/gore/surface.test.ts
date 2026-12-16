import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { humanoidRig } from '../characters/rig';
import { MAX_WOUNDS, newWoundSpec, WOUND_TEXELS, WoundKind } from '../characters/anatomy/wounds';
import { SurfaceWoundBook } from '../characters/surfaceWounds';
import { packSurface, unpackSurface } from '../net/world/hitWire';
import { nextCapsuleHit } from './raycast';
import { forgetPose, prepareSkinRay, rayKit, raySkin, registerImpactPlate, SkinRayTuning } from './surface';

const forward = new THREE.Vector3(0, 0, -1);

function triangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex([0, 1, 2]);
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  return g;
}

describe('visible impacts', () => {
  it('maps the posed triangle back through both of its bones without moving the mark', () => {
    const g = triangle();
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([1, 2, 0, 0, 2, 1, 0, 0, 2, 1, 0, 0], 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 0.75, 0.25, 0, 0], 4));
    const rig = humanoidRig('test');
    const bones = rig.bones.map(() => new THREE.Bone());
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    mesh.add(...bones);
    mesh.bind(new THREE.Skeleton(bones));
    bones[2]!.position.z = 0.4;
    mesh.updateMatrixWorld(true);

    const hit = nextCapsuleHit();
    expect(raySkin(mesh, rig, null, new THREE.Vector3(0.4, 0.2, 1), forward, 2, hit)).toBe(true);
    expect(hit.point.distanceTo(new THREE.Vector3(0.4, 0.2, 0.22))).toBeLessThan(1e-6);
    expect(hit.bone).toBe(2);
    expect(hit.region).toBe('chest');
    expect(hit.surface!.point.distanceTo(new THREE.Vector3(0.4, 0.2, 0))).toBeLessThan(1e-6);
    expect(hit.surface!.normal.toArray()).toEqual([0, 0, 1]);

    // The next shot must use the new pose, even if the geometry and skeleton objects are reused.
    bones[2]!.position.z = 0.8;
    mesh.updateMatrixWorld(true);
    expect(raySkin(mesh, rig, null, new THREE.Vector3(0.4, 0.2, 1), forward, 2, hit)).toBe(true);
    expect(hit.point.z).toBeCloseTo(0.44);
    expect(hit.surface!.point.z).toBe(0);
  });

  // A chain of bones, each with a ring of quads round it weighted to it and its parent, posed, scaled and moved. `bytes`
  // stores the weights as the baked models do (normalised bytes), whose sums miss 1 by a rounding (0.3 and 0.7 of 255).
  function chain(bytes: boolean) {
    const rig = humanoidRig('test');
    const n = rig.bones.length;
    const bones = rig.bones.map(() => new THREE.Bone());
    for (let i = 1; i < n; i++) { bones[i - 1]!.add(bones[i]!); bones[i]!.position.y = 0.12; }
    const pos: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        for (const dy of [0, 0.12]) {
          pos.push(Math.cos(a) * 0.1, i * 0.12 + dy, Math.sin(a) * 0.1);
          si.push(i, Math.max(0, i - 1), 0, 0);
          sw.push(dy ? 0.7 : 1, dy ? 0.3 : 0, 0, 0);
        }
      }
      for (let k = 0; k < 8; k++) {
        const v = i * 16 + k * 2, w = i * 16 + ((k + 1) % 8) * 2;
        idx.push(v, w, v + 1, w, w + 1, v + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(idx);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', bytes
      ? new THREE.BufferAttribute(Uint8Array.from(sw, w => Math.round(w * 255) - (w > 0 && w < 1 ? 1 : 0)), 4, true)
      : new THREE.Float32BufferAttribute(sw, 4));
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    mesh.add(bones[0]!);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    bones[3]!.rotation.z = 0.6;
    bones[7]!.rotation.x = -0.8;
    bones[9]!.scale.setScalar(1.15);
    mesh.position.set(2, 0.5, -3);
    mesh.rotation.y = 0.7;
    mesh.updateMatrixWorld(true);
    return { rig, bones, mesh };
  }

  for (const bytes of [false, true]) {
    it(`culls by cluster and skins from the pose, and finds the same point as the full test (${bytes ? 'byte' : 'float'} weights)`, () => {
      const { rig, bones, mesh } = chain(bytes);
      const a = nextCapsuleHit(), b = nextCapsuleHit();
      let hits = 0;
      let exits = 0;
      let seed = 5;
      const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      try {
        for (let k = 0; k < 1200; k++) {
          // A limb is cut off: its bone collapses to nothing (COLLAPSED), dragging the skin blended with it.
          if (k === 400) { bones[6]!.scale.setScalar(1e-5); mesh.updateMatrixWorld(true); }
          // And then one folded through its bind inverse, as `Character.fold` does under a partial head stump.
          if (k === 600) {
            const inverses = mesh.skeleton.boneInverses.slice();
            inverses[12] = new THREE.Matrix4().makeScale(1e-5, 1e-5, 1e-5).multiply(inverses[12]!);
            mesh.skeleton.boneInverses = inverses;
          }
          // Bent double, as a ragdoll can be.
          if (k === 800) { bones[4]!.rotation.x = 2.9; bones[10]!.rotation.z = -2.6; mesh.updateMatrixWorld(true); }
          const exit = k % 3 === 2;
          const o = new THREE.Vector3(2 + (rnd() - 0.5) * 4, 0.5 + rnd() * 2.5, -3 + (rnd() - 0.5) * 4);
          const to = new THREE.Vector3(2 + (rnd() - 0.5) * 0.4, 0.5 + rnd() * 2.2, -3 + (rnd() - 0.5) * 0.4);
          const d = to.clone().sub(o).normalize();
          // An exit ray starts past the middle of the body and looks back a short way, as a rifle's exit does.
          if (exit) o.copy(to).addScaledVector(d, 0.3);
          const dir = exit ? d.clone().negate() : d;
          const limit = exit ? 0.6 : 10;
          SkinRayTuning.cull = false; SkinRayTuning.fastSkin = false; forgetPose(mesh);
          const full = raySkin(mesh, rig, null, o, dir, limit, a, exit);
          SkinRayTuning.cull = true; SkinRayTuning.fastSkin = true;
          // Every third ray shares the pose the last one skinned, as the pellets of one blast do.
          if (k % 3 !== 1) forgetPose(mesh);
          const quick = raySkin(mesh, rig, null, o, dir, limit, b, exit);
          expect(quick).toBe(full);
          if (!full) continue;
          hits++;
          if (exit) exits++;
          expect(b.point.distanceTo(a.point)).toBeLessThan(1e-5);
          expect(b.bone).toBe(a.bone);
          expect(b.surface!.point.distanceTo(a.surface!.point)).toBeLessThan(1e-5);
        }
      } finally {
        SkinRayTuning.cull = true; SkinRayTuning.fastSkin = true;
      }
      expect(hits).toBeGreaterThan(80);
      expect(exits).toBeGreaterThan(10);
    });
  }

  it('prepares a geometry ahead of time without changing what a ray finds', () => {
    const { rig, mesh } = chain(true);
    const hit = nextCapsuleHit();
    const o = new THREE.Vector3(2, 0.6, 0), d = new THREE.Vector3(0, 0, -1);
    expect(raySkin(mesh, rig, null, o, d, 10, hit)).toBe(true);
    const before = hit.point.clone();
    const again = chain(true);
    prepareSkinRay(again.mesh.geometry);
    expect(raySkin(again.mesh, again.rig, null, o, d, 10, hit)).toBe(true);
    expect(hit.point.distanceTo(before)).toBeLessThan(1e-6);
  });

  it('changes two fitted surfaces and appends caps at the same pose without moving an entry, exit or bind point', () => {
    const { mesh, rig, bones } = chain(true);
    const body = mesh.geometry, original = Array.from(body.index!.array);
    const perRing = 16 * 3;
    // Keep the first ring for the cap. Doubled faces force splits and equal-distance ties.
    const rest = original.slice(perRing);
    body.setIndex([...rest, ...rest]);
    const variant = (source: THREE.BufferGeometry) => {
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(source.attributes)) g.setAttribute(k, a);
      g.setIndex(source.index);
      return g;
    };
    const shift = (source: THREE.BufferGeometry, ring: number, x: number) => {
      const g = variant(source), p = g.attributes.position!.clone();
      for (let i = ring * 16; i < (ring + 1) * 16; i++) p.setX(i, p.getX(i) + x);
      g.setAttribute('position', p);
      return g;
    };
    const cap = variant(body);
    // An earlier bone appears ahead of all the others, and another gains triangles.
    cap.setIndex([...rest, ...rest, ...original.slice(0, perRing + 6)]);
    const first = shift(body, 5, 1.6), second = shift(first, 8, -1.4);
    const fittedCap = variant(second);
    fittedCap.setIndex(cap.index);
    prepareSkinRay(body, cap);
    const check = (g: THREE.BufferGeometry) => {
      const unprepared = g.clone();
      for (let t = 0; t < g.index!.count; t += perRing) {
        mesh.geometry = g;
        const [a, b, c] = [0, 1, 2].map(i =>
          mesh.getVertexPosition(g.index!.getX(t + i), new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
        const n = THREE.Triangle.getNormal(a!, b!, c!, new THREE.Vector3());
        const mid = a!.add(b!).add(c!).multiplyScalar(1 / 3);
        for (const exit of [false, true]) {
          const d = n.clone().multiplyScalar(exit ? 1 : -1);
          const o = mid.clone().addScaledVector(d, -0.01);
          const expected = nextCapsuleHit(), actual = nextCapsuleHit();
          mesh.geometry = unprepared;
          expect(raySkin(mesh, rig, null, o, d, 0.02, expected, exit)).toBe(true);
          mesh.geometry = g;
          expect(raySkin(mesh, rig, null, o, d, 0.02, actual, exit)).toBe(true);
          expect(actual).toEqual(expected);
        }
      }
    };
    check(first);
    check(second);
    check(fittedCap);
    bones[4]!.rotation.z = 0.75;
    mesh.updateMatrixWorld(true);
    prepareSkinRay(cap);
    check(cap);
    check(first);
    check(body);
  });

  it('discards a suggested prefix when a sibling has different triangles or skin weights', () => {
    const body = triangle();
    const corners = Array.from(body.attributes.position!.array);
    body.setAttribute('position', new THREE.Float32BufferAttribute([...corners, ...corners], 3));
    const ids = [1, 2, 0, 0, 1, 2, 0, 0, 1, 2, 0, 0];
    const one = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], two = [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0];
    body.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([...ids, ...ids], 4));
    body.setAttribute('skinWeight', new THREE.Float32BufferAttribute([...one, ...two], 4));
    const other = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(body.attributes)) other.setAttribute(k, a);
    other.setIndex([3, 4, 5]);
    prepareSkinRay(body, other);
    const rig = humanoidRig('test'), bones = rig.bones.map(() => new THREE.Bone());
    const mesh = new THREE.SkinnedMesh(other, new THREE.MeshBasicMaterial());
    mesh.add(...bones);
    mesh.bind(new THREE.Skeleton(bones));
    bones[2]!.position.x = 3;
    mesh.updateMatrixWorld(true);
    const hit = nextCapsuleHit(), start = new THREE.Vector3(3.2, 0.2, 1);
    expect(raySkin(mesh, rig, null, start, forward, 2, hit)).toBe(true);
    expect(hit.bone).toBe(2);
    const changed = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(body.attributes)) changed.setAttribute(k, a);
    changed.setAttribute('skinWeight', new THREE.Float32BufferAttribute([...two, ...one], 4));
    changed.setIndex(body.index);
    mesh.geometry = changed;
    expect(raySkin(mesh, rig, null, start, forward, 2, hit)).toBe(true);
    expect(hit.bone).toBe(2);
  });

  it('places a rifle exit past a fold near the entry', () => {
    const g = new THREE.BufferGeometry();
    g.setIndex([2, 1, 0, 5, 4, 3]);
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.02, 1, 0, -0.02, 0, 1, -0.02,
      0, 0, -0.2, 1, 0, -0.2, 0, 1, -0.2,
    ], 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(24), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 24 }, (_, i) => i % 4 === 0 ? 1 : 0), 4));
    const rig = humanoidRig('test');
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    mesh.bind(new THREE.Skeleton(rig.bones.map(() => new THREE.Bone())));
    const hit = nextCapsuleHit();
    expect(raySkin(mesh, rig, null, new THREE.Vector3(0.4, 0.2, 0), forward, 0.5, hit, true)).toBe(true);
    expect(hit.distance).toBeCloseTo(0.2);
  });

  it('only reports a plate with visible geometry ahead of the skin', () => {
    const rig = humanoidRig('test');
    const bones = rig.bones.map(() => new THREE.Bone());
    const plate = new THREE.Mesh(triangle(), new THREE.MeshBasicMaterial());
    bones[2]!.add(plate);
    plate.position.z = 0.2;
    bones[2]!.updateMatrixWorld(true);
    registerImpactPlate(plate, 3);
    const hit = nextCapsuleHit();
    const shot = (x: number, range: number) => rayKit(bones, rig, null, new THREE.Vector3(x, 0.2, 1), forward, range, hit);
    expect(shot(0.2, 1)).toBe(true);
    expect(hit.distance).toBeCloseTo(0.8);
    expect(hit.surface!.part).toBe(3);
    expect(hit.surface!.point.distanceTo(new THREE.Vector3(0.2, 0.2, 0))).toBeLessThan(1e-6);
    expect(shot(0.9, 1)).toBe(false);
    expect(shot(0.2, 0.75)).toBe(false);
    plate.visible = false;
    expect(shot(0.2, 1)).toBe(false);
  });

  it('keeps the same skin anchor on the hit wire to within a millimetre', () => {
    const point = new THREE.Vector3(0.12345, 1.2345, -0.23456);
    const normal = new THREE.Vector3(0.21, -0.12, 1).normalize();
    const packed = packSurface({ point, normal, part: -1, mask: 4 });
    const decoded = unpackSurface(packed)!;
    expect(decoded.point.distanceTo(point)).toBeLessThan(0.001);
    expect(decoded.normal.dot(normal)).toBeGreaterThan(0.9999);
    expect(decoded.mask).toBe(4);
    expect(decoded.part).toBe(-1);
    expect(unpackSurface([...packed.slice(0, 4), 39])).toBeUndefined();
    expect(unpackSurface([...packed, 0])).toBeUndefined();
    for (const part of [-2, 0, 5, 31]) expect(unpackSurface(packSurface({ point, normal, part, mask: 0 }))).toMatchObject({ part, mask: 0 });
  });
});

it('keeps the fresh hole at its own point when all 32 wound slots are full', () => {
  const stride = WOUND_TEXELS * 4;
  const data = new Float32Array(MAX_WOUNDS * stride);
  const book = new SurfaceWoundBook(data, 0, () => {});
  const wound = newWoundSpec();
  wound.kind = WoundKind.crater;
  wound.cx = -1;
  book.add(wound, true);
  wound.kind = WoundKind.hole;
  wound.radius = 0.01;
  for (let i = 1; i < MAX_WOUNDS; i++) {
    wound.cx = i * 0.01;
    book.add(wound, true);
  }
  wound.cx = 0.325;
  book.add(wound, true);
  expect(book.count).toBe(MAX_WOUNDS);
  expect(book.kind(0)).toBe(WoundKind.crater);
  expect(data[stride]).toBeCloseTo(0.02);
  expect(data[(MAX_WOUNDS - 1) * stride]).toBeCloseTo(wound.cx);
});
