/**
 * The Tallow kit builds without a page, stays inside the model sheet's triangle budgets, and its switches switch.
 * What it looks like is a job for a screenshot; this guards the numbers.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  BORE_LID, CLONE_VAT, LID_BRAKE, MISPRINT_WINCH, SHROUD, TALLOW_LAMP, countTriangles, createBoilingSumpSurface, createBoreLid,
  createBureauNoticeSign, createCloneVat, createCrackedNewsMonitor, createHangingShroud, createHoldfastCrate, createLidBrake,
  createMeatRailSpan, createMisprintWinch, createRenderingPot, createTallowLamp, instanceTallowProp,
} from '../tallowKit';
import { MISPRINT_WINCHES } from '../../../campaign/sump/ids';

const size = (o: THREE.Object3D): THREE.Vector3 => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
const box = (o: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(o);

describe('tallow kit: budgets', () => {
  it('a winch is at most 2,500 triangles, in every kind and state', () => {
    for (const kind of MISPRINT_WINCHES) {
      const w = createMisprintWinch(kind);
      expect(countTriangles(w.group), kind).toBeLessThanOrEqual(2500);
      expect(countTriangles(w.group), kind).toBeGreaterThan(1200);
    }
  });

  it('the Bore Lid is at most 6,000 and a brake at most 3,000', () => {
    expect(countTriangles(createBoreLid().group)).toBeLessThanOrEqual(6000);
    expect(countTriangles(createLidBrake().group)).toBeLessThanOrEqual(3000);
  });

  it('dressing that is placed many times stays cheap', () => {
    const budget: [string, THREE.Object3D, number][] = [
      ['vat', createCloneVat({ hasSilhouette: true }).group, 3400],
      ['vat, shattered', createCloneVat({ shattered: true, hasSilhouette: true }).group, 3600],
      ['rail, 6 m', createMeatRailSpan({ length: 6 }).group, 1900],
      ['shroud', createHangingShroud({ seed: 2 }).group, 1000],
      ['carcass', createHangingShroud({ kind: 'carcass' }).group, 900],
      ['lamp', createTallowLamp().group, 1200],
      ['crate', createHoldfastCrate().group, 1300],
      ['notice', createBureauNoticeSign('FIRE IS LIGHT').group, 250],
      ['pot', createRenderingPot().group, 2400],
      ['monitor', createCrackedNewsMonitor().group, 1500],
      ['sump', createBoilingSumpSurface(12, 8).group, 2000],
    ];
    for (const [name, o, max] of budget) expect(countTriangles(o), name).toBeLessThanOrEqual(max);
  });
});

describe('tallow kit: geometry is clean', () => {
  it('no piece has a vertex, normal or colour that is not a number', () => {
    // One NaN colour is a NaN pixel, and the bloom pass spreads it over half the screen.
    const pieces: THREE.Object3D[] = [
      createCloneVat({ hasSilhouette: true }).group, createCloneVat({ shattered: true, hasSilhouette: true }).group,
      createMeatRailSpan().group, createHangingShroud({ seed: 1 }).group, createHangingShroud({ kind: 'carcass' }).group,
      ...MISPRINT_WINCHES.map(k => createMisprintWinch(k).group), createTallowLamp().group, createBoreLid().group,
      createLidBrake().group, createHoldfastCrate().group, createBureauNoticeSign('SUB-LEVEL 2').group, createRenderingPot().group,
      createRenderingPot({ full: false }).group, createCrackedNewsMonitor().group, createBoilingSumpSurface(8, 4).group,
    ];
    for (const piece of pieces) {
      piece.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        for (const name of ['position', 'normal', 'color']) {
          const attr = m.geometry.getAttribute(name);
          if (!attr) continue;
          const bad = (attr.array as Float32Array).findIndex(v => !Number.isFinite(v));
          expect(bad, `${piece.name} / ${m.name} / ${name}`).toBe(-1);
        }
      });
    }
  });
});

describe('tallow kit: sizes from the model sheet', () => {
  it('the vat is 4.6 m tall on a 2.3 m foot', () => {
    const b = box(createCloneVat().group);
    expect(b.max.y).toBeCloseTo(CLONE_VAT.height, 2);
    expect(b.min.y).toBeCloseTo(0, 2);
    expect(b.max.x).toBeCloseTo(CLONE_VAT.footRadius, 1);
  });

  it('a winch carriage is 2.6 by 1.6 m and its body hangs 1.25 m under the rail', () => {
    const w = createMisprintWinch('tether');
    const s = size(w.shutter);
    expect(s.x).toBeCloseTo(MISPRINT_WINCH.shutterWidth, 1);
    const carriage = box(w.body.getObjectByName('steel')!);
    expect(carriage.max.x - carriage.min.x).toBeCloseTo(MISPRINT_WINCH.length, 0);
    expect(carriage.max.z - carriage.min.z).toBeGreaterThan(1.55);
    expect(carriage.max.z - carriage.min.z).toBeLessThan(1.75);
  });

  it('the Lid is 18 m across and 1.1 m thick, and opens downward', () => {
    const lid = createBoreLid();
    const leaf = box(lid.leaves[0].getObjectByName('leaf')!);
    expect(leaf.max.x - leaf.min.x).toBeCloseTo(BORE_LID.diameter, 0);
    expect(leaf.max.y).toBeGreaterThan(BORE_LID.thickness - 0.01);
    lid.setOpen(1);
    lid.group.updateMatrixWorld(true);
    const open = box(lid.leaves[0]);
    expect(open.min.y).toBeLessThan(-8);
    lid.setLeafOpen(1, 0);
    lid.group.updateMatrixWorld(true);
    expect(box(lid.leaves[1]).min.y).toBeGreaterThan(-0.2);
  });

  it('a brake housing is 2.7 by 2.2 by 2 m round a 2 m disc', () => {
    const brake = createLidBrake();
    const s = size(brake.group.getObjectByName('steel')!);
    expect(s.x).toBeCloseTo(LID_BRAKE.length, 1);
    expect(s.z).toBeCloseTo(LID_BRAKE.width, 0);
    expect(s.y).toBeGreaterThan(1.9);
    expect(s.y).toBeLessThan(2.15);
    const disc = size(brake.disc.getObjectByName('steel')!);
    expect(disc.x).toBeCloseTo(LID_BRAKE.discRadius * 2, 1);
  });

  it('a shroud is the height of a person hung by the head', () => {
    const s = size(createHangingShroud().group);
    expect(s.y).toBeGreaterThan(SHROUD.drop - 0.15);
    expect(s.y).toBeLessThan(SHROUD.drop + 0.2);
    expect(s.x).toBeGreaterThan(0.42);
    expect(s.x).toBeLessThan(0.62);
  });

  it('a lamp hangs 0.82 m', () => {
    expect(box(createTallowLamp().group).min.y).toBeCloseTo(-TALLOW_LAMP.drop, 1);
  });
});

describe('tallow kit: switches', () => {
  it('a lamp snaps to black and back', () => {
    const lamp = createTallowLamp();
    const lens = lamp.group.getObjectByName('lens') as THREE.Mesh;
    const mat = lens.material as THREE.MeshBasicMaterial;
    expect(mat.color.r).toBe(1);
    lamp.setLit(false);
    expect(lamp.lit).toBe(false);
    expect(mat.color.r + mat.color.g + mat.color.b).toBe(0);
    lamp.setLit(true);
    expect(mat.color.g).toBe(1);
  });

  it('one lamp going out leaves the next one lit', () => {
    const a = createTallowLamp(), b = createTallowLamp();
    a.setLit(false);
    expect(((b.group.getObjectByName('lens') as THREE.Mesh).material as THREE.MeshBasicMaterial).color.r).toBe(1);
  });

  it('a lamp given a light switches it with the lens', () => {
    const calls: [number, boolean][] = [];
    const lights = {
      flash: () => {},
      addFixture: () => 7,
      setFixtureEnabled: (id: number, on: boolean) => { calls.push([id, on]); },
    };
    const lamp = createTallowLamp();
    lamp.attachLight(lights);
    lamp.setLit(false);
    expect(calls).toEqual([[7, false]]);
  });

  it('the shutter rolls up out of the opening and back', () => {
    const w = createMisprintWinch('feed');
    const shut = box(w.shutter);
    w.setShutterOpen(1);
    w.shutter.geometry.computeBoundingBox();
    const open = w.shutter.geometry.boundingBox!;
    // Open, the whole curtain is wound in the top eighth of where it hung.
    expect(open.min.y).toBeGreaterThan(shut.max.y - 0.2);
    w.setShutterOpen(0);
    w.shutter.geometry.computeBoundingBox();
    expect(w.shutter.geometry.boundingBox!.min.y).toBeCloseTo(shut.min.y, 4);
  });

  it('a destroyed winch has no shutter, no glow and sags', () => {
    const w = createMisprintWinch('repair');
    const core = (w.body.getObjectByName('core') as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(core.color.r).toBe(1);
    w.setDestroyed(true);
    expect(w.shutter.visible).toBe(false);
    expect(core.color.r).toBe(0);
    expect(w.body.rotation.x).not.toBe(0);
    w.setDestroyed(false);
    expect(w.shutter.visible).toBe(true);
    expect(core.color.r).toBe(1);
  });

  it('each winch has its own gear: needle arms on REPAIR, a hook block on TETHER', () => {
    expect(createMisprintWinch('repair').needleArms).toHaveLength(2);
    expect(createMisprintWinch('tether').hookBlock).not.toBeNull();
    expect(createMisprintWinch('feed').needleArms).toHaveLength(0);
    expect(createMisprintWinch('feed').hookBlock).toBeNull();
  });

  it('a brake brightens under strain and goes dark when destroyed', () => {
    const brake = createLidBrake();
    const heat = (brake.group.getObjectByName('heat') as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const rest = heat.color.r;
    brake.setStrain(1);
    expect(heat.color.r).toBeGreaterThan(rest);
    brake.setDestroyed(true);
    expect(brake.destroyed).toBe(true);
    expect(heat.color.r).toBe(0);
    expect(brake.group.getObjectByName('pads')!.visible).toBe(false);
    expect(brake.group.getObjectByName('burst')!.visible).toBe(true);
  });

  it('dimming one vat does not dim its neighbour', () => {
    const a = createCloneVat({ hasSilhouette: true }), b = createCloneVat({ hasSilhouette: true });
    a.setGoggles(0);
    const of = (v: typeof a) => (v.group.getObjectByName('goggles') as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(of(a).color.r).toBe(0);
    expect(of(b).color.r).toBe(1);
  });

  it('a shattered vat has glass, spilled tallow and no fluid', () => {
    const v = createCloneVat({ shattered: true });
    expect(v.group.getObjectByName('wax')).toBeDefined();
    expect(v.group.getObjectByName('fluid')).toBeUndefined();
    expect(v.group.getObjectByName('backlight')).toBeUndefined();
    expect(countTriangles(v.glass)).toBeGreaterThan(40);
  });

  it('the boiling surface bubbles the same way every time', () => {
    const run = () => {
      const s = createBoilingSumpSurface(10, 6, { seed: 3 });
      for (let i = 0; i < 240; i++) s.update(1 / 60);
      return Array.from((s.group.getObjectByName('bubbles') as THREE.InstancedMesh).instanceMatrix.array as Float32Array);
    };
    expect(run()).toEqual(run());
  });

  it('copies of a piece draw in as many calls as the piece has meshes', () => {
    const vat = createCloneVat({ hasSilhouette: true });
    let meshes = 0;
    vat.group.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes++; });
    const row = instanceTallowProp(vat.group, [0, 1, 2, 3].map(i => new THREE.Matrix4().makeTranslation(i * 3, 0, 0)));
    expect(row.children).toHaveLength(meshes);
    expect(countTriangles(row)).toBe(countTriangles(vat.group) * 4);
  });
});
