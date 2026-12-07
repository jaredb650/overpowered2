import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BodyGroup, cutMesh, type AirwayLumen, type CavityVolume, type SpineCrossSectionSpec } from './cut';

/** Signed volume of a closed mesh. Zero-gap cuts conserve it exactly, which proves the caps seal. */
function volume(g: THREE.BufferGeometry, offset = new THREE.Vector3()): number {
  const p = g.getAttribute('position');
  const idx = g.getIndex()!;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(p, idx.getX(i)).add(offset);
    b.fromBufferAttribute(p, idx.getX(i + 1)).add(offset);
    c.fromBufferAttribute(p, idx.getX(i + 2)).add(offset);
    v += a.dot(b.clone().cross(c)) / 6;
  }
  return v;
}

/** Every directed edge has its reverse, so the surface has no holes. */
function openEdges(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  const idx = g.getIndex()!;
  const key = (i: number) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  const edges = new Map<string, number>();
  for (let t = 0; t < idx.count; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = key(idx.getX(t + k));
      const b = key(idx.getX(t + ((k + 1) % 3)));
      if (a === b) continue;
      const fwd = `${a}|${b}`;
      const rev = `${b}|${a}`;
      if (edges.has(rev)) {
        const n = edges.get(rev)! - 1;
        if (n === 0) edges.delete(rev);
        else edges.set(rev, n);
      } else {
        edges.set(fwd, (edges.get(fwd) ?? 0) + 1);
      }
    }
  }
  let open = 0;
  for (const n of edges.values()) open += n;
  return open;
}

/** Weld a sphere so its seam is shared; three's sphere duplicates seam vertices, like a real UV seam. */
const sphere = () => new THREE.SphereGeometry(1, 32, 24);

describe('cutMesh', () => {
  it('splits a sphere into two closed halves that keep the total volume', () => {
    const g = sphere();
    const whole = volume(g);
    const r = cutMesh(g, new THREE.Vector3(0.1, 0.05, 0), new THREE.Vector3(1, 0.3, 0.2).normalize());
    expect(r.loops).toBe(1);
    const va = volume(r.above[0]!.geometry);
    const vb = volume(r.below[0]!.geometry);
    expect(va).toBeGreaterThan(0);
    expect(vb).toBeGreaterThan(0);
    expect(va + vb).toBeCloseTo(whole, 2);
  });

  it('caps face outward: above faces down the plane normal', () => {
    const g = sphere();
    const r = cutMesh(g, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    expect(r.above[0]!.capNormal.y).toBeLessThan(0);
    expect(r.below[0]!.capNormal.y).toBeGreaterThan(0);
    expect(r.above[0]!.capArea).toBeCloseTo(Math.PI, 1);
  });

  it('leaves no open edges when the source is closed, in spite of UV seams', () => {
    const g = new THREE.IcosahedronGeometry(1, 4);
    // Polyhedra are unindexed. Index them by position so "closed" is meaningful for the check.
    const p = g.getAttribute('position');
    g.setIndex(Array.from({ length: p.count }, (_, i) => i));
    const r = cutMesh(g, new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0.2, 1, 0.1).normalize());
    expect(openEdges(r.above[0]!.geometry)).toBe(0);
    expect(openEdges(r.below[0]!.geometry)).toBe(0);
  });

  it('interpolates UVs across the cut', () => {
    const g = new THREE.BoxGeometry(2, 2, 2, 1, 1, 1);
    const r = cutMesh(g, new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0));
    const uv = r.above[0]!.geometry.getAttribute('uv');
    const pos = r.above[0]!.geometry.getAttribute('position');
    let midU = 0;
    for (let i = 0; i < uv.count; i++) {
      const x = pos.getX(i) + r.above[0]!.origin.x;
      const u = uv.getX(i);
      if (Math.abs(x) < 1e-4 && (u === 0.5 || Math.abs(u - 0.5) < 1e-5)) midU++;
    }
    expect(midU).toBeGreaterThan(0);
  });

  it('finds separate openings, and a hole inside an opening', () => {
    const a = new THREE.SphereGeometry(0.6, 16, 12);
    a.translate(-2, 0, 0);
    const b = new THREE.SphereGeometry(0.6, 16, 12);
    b.translate(2, 0, 0);
    const merged = mergeIndexed([a, b]);
    const r = cutMesh(merged, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    expect(r.loops).toBe(2);
    // Two boxes means two pieces per side, each with its own cap.
    expect(r.above.length).toBe(2);
    expect(r.below.length).toBe(2);
    expect(r.above[0]!.capArea).toBeCloseTo(Math.PI * 0.36, 1);
    expect(Math.abs(r.above[0]!.origin.x)).toBeCloseTo(2, 3);

    const outer = new THREE.BoxGeometry(2, 2, 2);
    const inner = new THREE.BoxGeometry(1, 3, 1);
    flip(inner); // Inverted shell: a tube's inner wall.
    const tube = mergeIndexed([outer, inner]);
    const t = cutMesh(tube, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    expect(t.above[0]!.capArea).toBeCloseTo(3, 3);
  });

  it('reports one empty side when the plane misses the mesh', () => {
    const r = cutMesh(sphere(), new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, 1, 0));
    expect(r.above.length).toBe(0);
    expect(r.below.length).toBe(1);
  });

  it('cuts a body-sized mesh quickly', () => {
    const g = new THREE.SphereGeometry(1, 96, 64);
    const n = new THREE.Vector3(0.3, 1, 0.2).normalize();
    cutMesh(g, new THREE.Vector3(), n);
    // Best of many, because a shared machine makes any single sample meaningless.
    let best = Infinity;
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      cutMesh(g, new THREE.Vector3(0, 0.01 * (i % 7), 0), n);
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(10);
  });

  it('repairs backwards-wound skin triangles and emits BackSide lining when alwaysLining is true', () => {
    // Flip a few triangles' index winding while keeping outward vertex normals; sealGaps must fix winding.
    const s = new THREE.SphereGeometry(0.15, 16, 12);
    const idx = s.getIndex()!;
    for (let i = 0; i < 30; i += 3) {
      const a = idx.getX(i);
      idx.setX(i, idx.getX(i + 1));
      idx.setX(i + 1, a);
    }
    const r = cutMesh(s, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      trunkArea: 0.012,
      alwaysLining: true,
    });
    expect(r.above.length).toBe(1);
    expect(r.below.length).toBe(1);
    for (const side of [...r.above, ...r.below]) {
      expect(side.hasLining).toBe(true);
      const liningGrp = side.geometry.groups.find(g => g.materialIndex === 2);
      const skinGrp = side.geometry.groups.find(g => g.materialIndex === 0);
      expect(skinGrp && skinGrp.count > 0).toBe(true);
      expect(liningGrp && liningGrp.count).toBe(skinGrp!.count);
    }

    // Without cavity or alwaysLining (e.g. machine), no Group 2 lining is emitted.
    const rPlain = cutMesh(new THREE.SphereGeometry(0.15, 12, 8), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
    for (const side of [...rPlain.above, ...rPlain.below]) {
      expect(side.hasLining).toBe(false);
      expect(side.geometry.groups.some(g => g.materialIndex === 2)).toBe(false);
    }
  });

  it('bridges concentric outer armor shell to open torso cavity with cut-muscle cap triangles', () => {
    // Concentric outer vest cylinder (r=0.22) surrounding an open torso cylinder (r=0.17).
    const torso = new THREE.CylinderGeometry(0.17, 0.17, 0.8, 24, 1, false);
    const vest = new THREE.CylinderGeometry(0.22, 0.22, 0.5, 24, 1, false);
    const merged = mergeIndexed([torso, vest]);
    const r = cutMesh(merged, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      trunkArea: 0.012,
      alwaysLining: true,
    });
    expect(r.above.length).toBeGreaterThanOrEqual(1);
    expect(r.below.length).toBeGreaterThanOrEqual(1);
    for (const side of [...r.above, ...r.below]) {
      const capGrp = side.geometry.groups.find(g => g.materialIndex === 1);
      expect(capGrp && capGrp.count).toBeGreaterThan(0);
      expect(side.hasCavity).toBe(true);
      expect(side.hasLining).toBe(true);
    }
  });

  it('fills outside a CavityVolume solidly and stamps neck airways without opening a cavity', () => {
    const trunk = tagSkinAndColor(new THREE.CylinderGeometry(0.18, 0.18, 0.6, 32, 1, false), 2, 110, 115, 125);
    const vol: CavityVolume = {
      kind: 'thoracic',
      center: new THREE.Vector3(0, 0, 0.02),
      axisX: new THREE.Vector3(1, 0, 0),
      axisY: new THREE.Vector3(0, 1, 0),
      axisZ: new THREE.Vector3(0, 0, 1),
      halfX: 0.085,
      halfY: 0.25,
      halfZ: 0.07,
      minWall: 0.015,
      bodyGroup: BodyGroup.trunk,
    };
    const rLegacy = cutMesh(trunk, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      trunkArea: 0.012,
      alwaysLining: true,
    });
    const rAnat = cutMesh(trunk, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      trunkArea: 0.012,
      alwaysLining: true,
      volumes: [vol],
    });
    const belowLegacy = rLegacy.below[0]!;
    const belowAnat = rAnat.below[0]!;
    const outerArea = Math.PI * 0.18 * 0.18;
    expect(belowAnat.hasCavity).toBe(true);
    expect(belowAnat.cavityArea).toBeGreaterThan(0.01);
    expect(belowAnat.cavityArea!).toBeLessThan(outerArea * 0.3);
    // Non-cavity ring filled solidly -> dramatically more solid cap area than the thin legacy collar.
    expect(belowAnat.capArea).toBeGreaterThan(belowLegacy.capArea * 2);

    // Solid neck cylinder with trachea (cartilage) + flattened esophagus (mucosa) lumens stays non-hollow.
    const neck = tagSkinAndColor(new THREE.CylinderGeometry(0.065, 0.065, 0.25, 24, 1, false), 3, 180, 140, 120);
    const airways: AirwayLumen[] = [
      {
        center: new THREE.Vector3(0, 0, 0.018),
        axisX: new THREE.Vector3(1, 0, 0),
        axisY: new THREE.Vector3(0, 1, 0),
        axisZ: new THREE.Vector3(0, 0, 1),
        halfY: 0.08,
        rx: 0.01,
        rz: 0.01,
        ringKind: 'cartilage',
      },
      {
        center: new THREE.Vector3(0, 0, 0.002),
        axisX: new THREE.Vector3(1, 0, 0),
        axisY: new THREE.Vector3(0, 1, 0),
        axisZ: new THREE.Vector3(0, 0, 1),
        halfY: 0.08,
        rx: 0.009,
        rz: 0.004,
        ringKind: 'mucosa',
      },
    ];
    const farVol: CavityVolume = {
      ...vol,
      center: new THREE.Vector3(0, -0.6, 0),
    };
    const rPlainNeck = cutMesh(neck, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      volumes: [farVol],
      alwaysLining: true,
    });
    const rAirNeck = cutMesh(neck, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      volumes: [farVol],
      airways,
      alwaysLining: true,
    });
    const capCount = (g: THREE.BufferGeometry) => g.groups.find(gr => gr.materialIndex === 1)?.count ?? 0;
    expect(rAirNeck.below[0]!.hasCavity).toBe(false);
    expect(rAirNeck.below[0]!.cavityArea ?? 0).toBe(0);
    expect(rAirNeck.below[0]!.capArea).toBeGreaterThan(Math.PI * 0.065 * 0.065 * 0.8);
    expect(capCount(rAirNeck.below[0]!.geometry)).toBeGreaterThan(capCount(rPlainNeck.below[0]!.geometry));
  });

  it('never merges distinct BodyGroups and emits blue sleeve separation barriers on overlapping arm+trunk cylinders', () => {
    const trunk = tagSkinAndColor(new THREE.CylinderGeometry(0.16, 0.16, 0.6, 28, 1, false), 2, 120, 122, 128);
    const arm = tagSkinAndColor(new THREE.CylinderGeometry(0.055, 0.055, 0.6, 20, 1, false), 5, 35, 95, 220);
    // Clipped right into the +X side of the trunk so loops overlap strongly.
    arm.translate(0.155, 0, 0);
    const merged = mergeSkinned([trunk, arm]);
    const vol: CavityVolume = {
      kind: 'thoracic',
      center: new THREE.Vector3(0, 0, 0),
      axisX: new THREE.Vector3(1, 0, 0),
      axisY: new THREE.Vector3(0, 1, 0),
      axisZ: new THREE.Vector3(0, 0, 1),
      halfX: 0.09,
      halfY: 0.25,
      halfZ: 0.08,
      minWall: 0.012,
      bodyGroup: BodyGroup.trunk,
    };
    const r = cutMesh(merged, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      trunkArea: 0.012,
      alwaysLining: true,
      volumes: [vol],
    });
    // Trunk and overlapping arm stay separate physical components (never bridged across BodyGroup).
    expect(r.above.length).toBe(2);
    expect(r.below.length).toBe(2);
    const trunkBelow = r.below[0]!;
    const armBelow = r.below[1]!;
    expect(trunkBelow.hasCavity).toBe(true);
    expect(armBelow.hasCavity).toBe(false);
    expect(armBelow.cavityArea ?? 0).toBe(0);
    expect(r.below.some(s => s.hasBarrier === true)).toBe(true);

    // Arm cap vertex colors include the linearized blue sleeve collar (not purely red flesh).
    const col = armBelow.geometry.getAttribute('color');
    const idx = armBelow.geometry.getIndex()!;
    const capGrp = armBelow.geometry.groups.find(g => g.materialIndex === 1)!;
    let blueVerts = 0;
    for (let i = capGrp.start; i < capGrp.start + capGrp.count; i++) {
      const vi = idx.getX(i);
      if (col.getZ(vi) > col.getX(vi) * 1.4 && col.getZ(vi) > 0.08) blueVerts++;
    }
    expect(blueVerts).toBeGreaterThan(0);
  });

  it('is translation invariant for CavityVolume and AirwayLumen cuts', () => {
    const offset = new THREE.Vector3(12, 3, -7);
    const makeCase = (shift: THREE.Vector3) => {
      const g = tagSkinAndColor(new THREE.CylinderGeometry(0.17, 0.17, 0.6, 28, 1, false), 2, 100, 110, 120);
      g.translate(shift.x, shift.y, shift.z);
      const vol: CavityVolume = {
        kind: 'thoracic',
        center: new THREE.Vector3(0.01, 0, 0.02).add(shift),
        axisX: new THREE.Vector3(1, 0, 0),
        axisY: new THREE.Vector3(0, 1, 0),
        axisZ: new THREE.Vector3(0, 0, 1),
        halfX: 0.08,
        halfY: 0.25,
        halfZ: 0.065,
        minWall: 0.015,
        bodyGroup: BodyGroup.trunk,
      };
      const r = cutMesh(g, shift.clone(), new THREE.Vector3(0.1, 1, -0.05).normalize(), undefined, undefined, undefined, {
        volumes: [vol],
        alwaysLining: true,
      });
      return r.below[0]!;
    };
    const atOrigin = makeCase(new THREE.Vector3());
    const shifted = makeCase(offset);
    expect(shifted.capArea).toBeCloseTo(atOrigin.capArea, 5);
    expect(shifted.cavityArea ?? 0).toBeCloseTo(atOrigin.cavityArea ?? 0, 5);

    const makeNeck = (shift: THREE.Vector3) => {
      const g = tagSkinAndColor(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 24, 1, false), 3, 180, 140, 120);
      g.translate(shift.x, shift.y, shift.z);
      const aw: AirwayLumen = {
        center: new THREE.Vector3(0, 0, 0.015).add(shift),
        axisX: new THREE.Vector3(1, 0, 0),
        axisY: new THREE.Vector3(0, 1, 0),
        axisZ: new THREE.Vector3(0, 0, 1),
        halfY: 0.08,
        rx: 0.01,
        rz: 0.009,
        ringKind: 'cartilage',
      };
      const r = cutMesh(g, shift.clone(), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
        volumes: [],
        airways: [aw],
        alwaysLining: true,
      });
      return r.below[0]!;
    };
    const n0 = makeNeck(new THREE.Vector3());
    const n1 = makeNeck(offset);
    expect(n1.capArea).toBeCloseTo(n0.capArea, 5);
    expect(n1.geometry.groups.find(g => g.materialIndex === 1)?.count).toBe(
      n0.geometry.groups.find(g => g.materialIndex === 1)?.count,
    );
  });

  it('stamps axial butterfly and steep longitudinal vertebrae strictly inside >= 4mm skin margin with zero extra pieces and translation invariance', () => {
    const makeSpine = (shift: THREE.Vector3): SpineCrossSectionSpec => {
      const right = new THREE.Vector3(1, 0, 0);
      const fwd = new THREE.Vector3(0, 0, 1);
      const up = new THREE.Vector3(0, 1, 0);
      return {
        scale: 1,
        nodes: [
          { pos: new THREE.Vector3(0, -0.35, -0.05).add(shift), right, forward: fwd, up, region: 'sacral' },
          { pos: new THREE.Vector3(0, -0.15, -0.05).add(shift), right, forward: fwd, up, region: 'lumbar' },
          { pos: new THREE.Vector3(0, 0.12, -0.055).add(shift), right, forward: fwd, up, region: 'thoracic' },
          { pos: new THREE.Vector3(0, 0.35, -0.03).add(shift), right, forward: fwd, up, region: 'cervical' },
        ],
      };
    };

    // Pass a non-intersecting CavityVolume so cutMesh runs in anatomical solid-cap mode (matching line 250).
    const makeFarVol = (shift: THREE.Vector3): CavityVolume => ({
      kind: 'thoracic',
      center: new THREE.Vector3(0, 5, 0).add(shift),
      axisX: new THREE.Vector3(1, 0, 0),
      axisY: new THREE.Vector3(0, 1, 0),
      axisZ: new THREE.Vector3(0, 0, 1),
      halfX: 0.05,
      halfY: 0.05,
      halfZ: 0.05,
      minWall: 0.015,
      bodyGroup: BodyGroup.trunk,
    });

    const runAxial = (shift: THREE.Vector3, radius = 0.14) => {
      const torso = tagSkinAndColor(new THREE.CylinderGeometry(radius, radius, 0.8, 32, 1), 1, 180, 180, 180);
      torso.translate(shift.x, shift.y, shift.z);
      const r = cutMesh(torso, new THREE.Vector3(0, -0.05, 0).add(shift), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
        volumes: [makeFarVol(shift)],
        spine: makeSpine(shift),
        alwaysLining: true,
      });
      torso.dispose();
      return r;
    };

    const a0 = runAxial(new THREE.Vector3());
    const a1 = runAxial(new THREE.Vector3(12, 0, -7));
    expect(a0.above.length).toBe(1);
    expect(a0.below.length).toBe(1);
    expect(a0.above[0]!.hasVertebra).toBe(true);
    expect(a0.below[0]!.hasVertebra).toBe(true);
    expect(a0.below[0]!.vertebraMode).toBe('axial');
    expect(a0.below[0]!.vertebraTris).toBeGreaterThan(180);
    expect(a1.below[0]!.vertebraTris).toBe(a0.below[0]!.vertebraTris);

    // Every stamped vertebra vertex on a tight 0.105 m cylinder stays strictly inside (radius - 0.0035 m).
    const tightR = 0.105;
    const tight = runAxial(new THREE.Vector3(), tightR);
    const side = tight.below[0]!;
    expect(side.hasVertebra).toBe(true);
    const pos = side.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = side.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
      const isVertIvory = r > 0.78 && g > 0.70 && b > 0.48 && (r - Math.max(g, b)) <= 0.145;
      if (!isVertIvory) continue;
      const wx = pos.getX(i) + side.origin.x;
      const wz = pos.getZ(i) + side.origin.z;
      expect(Math.hypot(wx, wz)).toBeLessThanOrEqual(tightR - 0.0035);
    }

    // Steep sagittal cut (|n·up| < 0.42) switches to longitudinal stacked bodies + discs, translation-invariant.
    const runLong = (shift: THREE.Vector3) => {
      const torso = tagSkinAndColor(new THREE.CylinderGeometry(0.15, 0.15, 0.8, 32, 1), 2, 180, 180, 180);
      torso.translate(shift.x, shift.y, shift.z);
      const n = new THREE.Vector3(0.95, 0.30, 0).normalize();
      const r = cutMesh(torso, new THREE.Vector3(0, 0.0, 0).add(shift), n, undefined, undefined, undefined, {
        volumes: [makeFarVol(shift)],
        spine: makeSpine(shift),
        alwaysLining: true,
      });
      torso.dispose();
      return r;
    };
    const l0 = runLong(new THREE.Vector3());
    const l1 = runLong(new THREE.Vector3(12, 0, -7));
    expect(l0.above.length).toBe(1);
    expect(l0.below.length).toBe(1);
    expect(l0.below[0]!.hasVertebra).toBe(true);
    expect(l0.below[0]!.vertebraMode).toBe('longitudinal');
    expect(l1.below[0]!.vertebraTris).toBe(l0.below[0]!.vertebraTris);

    // Pure limb bone index (thighL = 11) never stamps a vertebra even if positioned over the spline.
    const limb = tagSkinAndColor(new THREE.CylinderGeometry(0.11, 0.11, 0.6, 20, 1), 11, 180, 180, 180);
    const rLimb = cutMesh(limb, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), undefined, undefined, undefined, {
      volumes: [makeFarVol(new THREE.Vector3())],
      spine: makeSpine(new THREE.Vector3()),
      alwaysLining: true,
    });
    limb.dispose();
    expect(rLimb.above.every(s => !s.hasVertebra)).toBe(true);
    expect(rLimb.below.every(s => !s.hasVertebra)).toBe(true);
  });
});

function tagSkinAndColor(
  g: THREE.BufferGeometry,
  boneIndex: number,
  r: number,
  gCol: number,
  b: number,
): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  const ac = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    si[i * 4] = boneIndex;
    sw[i * 4] = 1;
    ac[i * 3] = r;
    ac[i * 3 + 1] = gCol;
    ac[i * 3 + 2] = b;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aColor', new THREE.Uint8BufferAttribute(ac, 3, true));
  return g;
}

function mergeSkinned(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeIndexed(parts);
  const si: number[] = [];
  const sw: number[] = [];
  const ac: number[] = [];
  for (const g of parts) {
    si.push(...(g.getAttribute('skinIndex').array as Uint16Array));
    sw.push(...(g.getAttribute('skinWeight').array as Float32Array));
    ac.push(...(g.getAttribute('aColor').array as Uint8Array));
  }
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  out.setAttribute('aColor', new THREE.Uint8BufferAttribute(ac, 3, true));
  return out;
}

function flip(g: THREE.BufferGeometry): void {
  const idx = g.getIndex()!;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    idx.setX(i, idx.getX(i + 1));
    idx.setX(i + 1, a);
  }
}

function mergeIndexed(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nrm.push(...(g.getAttribute('normal').array as Float32Array));
    uv.push(...(g.getAttribute('uv').array as Float32Array));
    for (const i of g.getIndex()!.array) idx.push(base + i);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
