import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import { bladeGashes, bladeLine, GASH, newGashLine, partOf } from './bladeGash';
import { MAX_BONES, rigInfo } from './rigInfo';

const rig = humanoidRig('trooper');
const info = rigInfo(rig);

function body(): THREE.Bone[] {
  const bones = rig.bones.map(def => {
    const b = new THREE.Bone();
    b.position.set(def.offset[0], def.offset[1], def.offset[2]);
    return b;
  });
  rig.bones.forEach((def, i) => { if (def.parent >= 0) bones[def.parent]!.add(bones[i]!); });
  bones[0]!.updateMatrixWorld(true);
  return bones;
}

const bones = body();
const skip = new Uint8Array(MAX_BONES);
const at = (i: number) => new THREE.Vector3().setFromMatrixPosition(bones[i]!.matrixWorld);
// Seen from 2 m in front (+Z), the blade looking back along -Z.
const view = new THREE.Vector3(0, 0, -1);

describe('the katana gash along the blade', () => {
  it('is drawn for the katana edge with a plane, not its thrust, nor another blade', () => {
    const n = new THREE.Vector3(0, 1, 0);
    expect(bladeGashes({ type: 'slash', source: 'sword', slicePlaneNormal: n })).toBe(true);
    expect(bladeGashes({ type: 'slash', source: 'sword_tornado', slicePlaneNormal: n })).toBe(true);
    expect(bladeGashes({ type: 'slash', source: 'sword_stab', slicePlaneNormal: n })).toBe(false);
    expect(bladeGashes({ type: 'slash', source: 'sword', slicePlaneNormal: undefined })).toBe(false);
    expect(bladeGashes({ type: 'slash', source: 'knife', slicePlaneNormal: n })).toBe(false);
  });

  it('runs the whole way across the chest a level cut meets, square to the blade, and stops short of the arms', () => {
    const y = at(H.chest).y + 0.1;
    const line = newGashLine();
    expect(bladeLine(info, bones, skip, new THREE.Vector3(0, y, 0.2), new THREE.Vector3(0, 1, 0), view, true, line)).toBe(true);
    expect(Math.abs(line.along.x)).toBeCloseTo(1, 5);
    expect(line.into.z).toBeCloseTo(-1, 5);
    // The chest capsule is 48 cm wide; the line takes most of it and none of the arms beside it.
    expect(line.half * 2).toBeGreaterThan(0.3);
    expect(line.half).toBeLessThanOrEqual(GASH.maxHalf + 1e-6);
    expect(partOf(line.bone, true)).toBe(0);
    expect(Math.max(Math.abs(line.a.x), Math.abs(line.b.x))).toBeLessThan(0.27);
    // Its lips bleed along it, from under the line.
    expect(line.lipCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < line.lipCount; i++) expect(line.lips[i * 3 + 1]!).toBeLessThan(y);
  });

  it('a diagonal cut is a diagonal gash, at most 45 cm', () => {
    const n = new THREE.Vector3(1, 1, 0).normalize();
    const line = newGashLine();
    expect(bladeLine(info, bones, skip, new THREE.Vector3(0, at(H.spine).y + 0.1, 0.2), n, view, true, line)).toBe(true);
    expect(Math.abs(line.along.x)).toBeCloseTo(Math.SQRT1_2, 3);
    expect(Math.abs(line.along.y)).toBeCloseTo(Math.SQRT1_2, 3);
    expect(line.half * 2).toBeLessThanOrEqual(0.45 + 1e-6);
  });

  it('on a leg it stays on that leg, and a nick still opens a short cut', () => {
    const knee = at(H.shinL);
    const line = newGashLine();
    expect(bladeLine(info, bones, skip, new THREE.Vector3(knee.x, knee.y + 0.12, 0.2), new THREE.Vector3(0, 1, 0), view, true, line)).toBe(true);
    expect(partOf(line.bone, true)).toBe(partOf(H.thighL, true));
    expect(line.half * 2).toBeLessThan(0.2);
    expect(line.half).toBeGreaterThanOrEqual(GASH.minHalf - 1e-6);
  });

  it('no line when the plane runs along the blade\'s view, or nothing is under the point', () => {
    const line = newGashLine();
    expect(bladeLine(info, bones, skip, new THREE.Vector3(0, 1.2, 0.2), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), true, line)).toBe(false);
    expect(bladeLine(info, bones, skip, new THREE.Vector3(3, 1.2, 0.2), new THREE.Vector3(0, 1, 0), view, true, line)).toBe(false);
  });
});
