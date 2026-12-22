import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { rocketDef } from './rocket';

let def: ViewDef;
beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow() {
      const light = new THREE.MeshBasicMaterial();
      light.userData.base = light.color.clone();
      return light;
    },
  } as unknown as VmMaterials;
  def = rocketDef(new Kit(mats));
});
afterAll(() => { vi.unstubAllGlobals(); });

function pose(reload: number, mods: ModId[], mag = 0, reserve = 2) {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.mag = mag;
  a.reserve = reserve;
  a.mods = new Set(mods);
  a.magSize = a.mods.has('rocketTwin') ? 2 : 1;
  a.reload = reload;
  def.model.resetParts();
  a.left.begin(def.left);
  def.animate(a);
  dressModel(def.model.root, def, a.mods);
  def.model.root.updateMatrixWorld(true);
  return a.parts;
}

describe('Mule loading bed', () => {
  it('fits the complete motor, fins and every nose between the collars before ramming', () => {
    for (const [mod, nose] of [
      [null, 'he'], ['rocketTandem', 'tandem'], ['rocketWp', 'wp'], ['rocketThermo', 'thermo'],
      ['rocketTripwire', 'tripwire'], ['rocketBunker', 'bunker'],
    ] as const) {
      const parts = pose(0.51, ['rocketTwin', 'rocketTube', 'rocketAirburst', 'rocketBooster', ...(mod ? [mod] : [])]);
      for (const [round, suffix, muzzle] of [['rocket', '', 'muzzle'], ['twinRocket', '2', 'muzzle1']] as const) {
        const axis = def.model.sockets[muzzle]!.position;
        const body = parts[round]!;
        expect(body.visible).toBe(true);
        expect(parts[nose + 'Nose' + suffix]!.visible).toBe(true);
        const bounds = new THREE.Box3();
        const v = new THREE.Vector3();
        let radius = 0;
        body.traverseVisible(o => {
          if (!(o instanceof THREE.Mesh)) return;
          const pos = o.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            bounds.expandByPoint(v);
            radius = Math.max(radius, Math.hypot(v.x - axis.x, v.y - axis.y));
          }
        });
        expect(bounds.min.z, nose).toBeGreaterThan(-0.55);
        expect(bounds.max.z, nose).toBeLessThan(0);
        expect(bounds.max.z - bounds.min.z).toBeGreaterThan(0.39);
        expect(radius, nose).toBeLessThan(0.045);
      }
    }
  });

  it('clears the rail before crossing, drops vertically, then feeds along the bore at full size', () => {
    for (const mods of [[], ['rocketTwin']] as ModId[][]) {
      for (let frame = 18; frame <= 80; frame++) {
        const parts = pose(frame / 100, mods);
        const round = parts.rocket!;
        expect(round.visible).toBe(true);
        expect(round.scale.toArray()).toEqual([1, 1, 1]);
        if (frame >= 44) {
          expect(round.position.x).toBeCloseTo(0);
          expect(round.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0);
        } else if (round.position.x > -0.1) {
          expect(round.position.y).toBeGreaterThan(0.082 + 0.045);
        }
        if (frame <= 51) expect(round.position.z).toBeCloseTo(-0.018, 5);
        else expect(round.position.y).toBeCloseTo(0.082);
        if (frame < 67) expect(parts.breech!.rotation.z).toBeLessThan(-Math.PI / 2);
        if (frame >= 67) expect(round.position.z).toBeCloseTo(-0.3);
      }
    }
  });

  it('extends both muzzles and their firing sockets when the twin rack has long tubes', () => {
    for (const extended of [false, true]) {
      const parts = pose(-1, extended ? ['rocketTwin', 'rocketTube'] : ['rocketTwin'], 2);
      for (const suffix of ['', '2']) {
        expect(parts['tubeLong' + suffix]!.visible).toBe(extended);
        expect(parts['muzzleStd' + suffix]!.visible).toBe(!extended);
      }
      const socket = extended ? 'muzzleLong' : 'muzzle';
      expect(def.model.sockets[socket + '1']!.position.z).toBe(def.model.sockets[socket]!.position.z);
    }
  });

  it('keeps a loaded far tube seated and fills only that tube when down to one spare', () => {
    const mods: ModId[] = ['rocketTwin'];
    const partial = pose(0.35, mods, 1, 1);
    expect(partial.twinRocket!.visible).toBe(true);
    expect(partial.twinRocket!.position.z).toBeCloseTo(-0.3);
    expect(partial.rocket!.position.z).toBeGreaterThan(-0.3);
    expect(partial.carrier!.visible).toBe(false);
    const last = pose(0.7, mods, 0, 1);
    expect(last.rocket!.visible).toBe(false);
    expect(last.twinRocket!.visible).toBe(true);
    expect(last.twinRocket!.position.z).toBeCloseTo(-0.3);
    const cancelled = pose(-1, mods);
    expect(cancelled.carrier!.visible).toBe(false);
    expect(cancelled.breech!.rotation.z).toBeCloseTo(0);
    expect(cancelled.twinRocket!.visible).toBe(false);
    expect(cancelled.rocket!.visible).toBe(false);
  });

  it('carries the siege round outside the muzzle, one nose a warhead, and forward with the longer tube', () => {
    const z: number[] = [];
    for (const tube of [false, true]) for (const [mod, nose] of [
      [null, 'He'], ['rocketTandem', 'Tandem'], ['rocketWp', 'Wp'], ['rocketThermo', 'Thermo'], ['rocketTripwire', 'Tripwire'], ['rocketBunker', 'Bunker'],
    ] as const) {
      const parts = pose(-1, ['rocketSiege', ...(tube ? ['rocketTube' as const] : []), ...(mod ? [mod] : [])], 1);
      expect(parts.plainLoad!.visible).toBe(false);
      expect(parts.siegeLoad!.visible && parts.siegeRound!.visible && parts.siegeCradle!.visible).toBe(true);
      for (const n of ['He', 'Tandem', 'Wp', 'Thermo', 'Tripwire', 'Bunker']) expect(parts['siege' + n]!.visible, `${nose} ${n}`).toBe(n === nose);
      z.push(parts.siegeRound!.getWorldPosition(new THREE.Vector3()).z);
    }
    expect(z[6]! - z[0]!).toBeCloseTo(-0.268);
    const bare = pose(-1, [], 1);
    expect(bare.siegeKit!.visible || bare.siegeLoad!.visible || bare.siegeCradle!.visible).toBe(false);
    expect(bare.plainLoad!.visible).toBe(true);
  });

  it('loads the siege round from the front: empty until it is brought up, straight before it goes in, then home', () => {
    const mods: ModId[] = ['rocketSiege'];
    expect(pose(-1, mods, 0).siegeRound!.visible).toBe(false);
    expect(pose(0.1, mods, 0).siegeRound!.visible).toBe(false);
    for (let f = 51; f <= 65; f++) {
      const round = pose(f / 100, mods, 0).siegeRound!;
      expect(round.position.x).toBeCloseTo(0);
      expect(round.position.y).toBeCloseTo(0.082);
      expect(round.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0);
    }
    expect(pose(0.5, mods, 0).siegeRound!.position.z).toBeCloseTo(-0.47);
    expect(pose(0.67, mods, 0).siegeRound!.position.z).toBeCloseTo(0);
  });
});
