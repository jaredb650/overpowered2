/**
 * Lane A (Rifles) of the weapons wishlist: verifies all 8 new rifle mod viewmodel parts, sockets, shop-turntable dressing
 * (`dressModel`), and mod-stacking geometry invariants on the Gimlet, Harrow, and Flail.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId, WeaponId } from '../core/gameplay';
import { WEAPONS } from './data';
import { MODS, moddedDef } from './mods';
import { Anim, type ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { buildDefs } from './viewmodels/models';
import { dressModel, restingModel } from './viewmodels/rest';

const LANE_A_MODS: readonly (readonly [WeaponId, ModId])[] = [
  ['gimlet', 'gimletLong'],
  ['gimlet', 'gimletMagwell'],
  ['harrow', 'harrowShort'],
  ['harrow', 'harrowBrake'],
  ['harrow', 'harrowMag'],
  ['harrow', 'harrowMagwell'],
  ['flail', 'flailHeavy'],
  ['flail', 'flailStock'],
];

let defs: Record<string, ViewDef>;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  const kit = new Kit({
    hard: material,
    glass: material,
    decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
  defs = buildDefs(kit);
});

afterAll(() => vi.unstubAllGlobals());

function vertexCount(obj: THREE.Object3D): number {
  let total = 0;
  obj.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) total += mesh.geometry.getAttribute('position')?.count ?? 0;
  });
  return total;
}

describe('Lane A rifle mod viewmodels', () => {
  it.each(LANE_A_MODS)('%s -> %s has its ViewDef.mods entry, referenced parts, geometry, and sockets', (weapon, modId) => {
    const def = defs[weapon]!;
    expect(def, weapon).toBeDefined();
    expect(MODS[modId].weapon).toBe(weapon);
    const look = def.mods?.[modId];
    expect(look, `${weapon}.mods.${modId}`).toBeDefined();

    const part = def.model.parts[look!.part];
    expect(part, `${weapon}.parts.${look!.part}`).toBeDefined();
    expect(vertexCount(part!), `${weapon}.${modId} vertices`).toBeGreaterThan(24);

    if (look!.hides) {
      const hidden = typeof look!.hides === 'string' ? [look!.hides] : look!.hides;
      for (const h of hidden) expect(def.model.parts[h], `${weapon}.parts.${h}`).toBeDefined();
    }
    if (look!.moves) {
      expect(def.model.parts[look!.moves.part], `${weapon}.parts.${look!.moves.part}`).toBeDefined();
    }
    if (look!.muzzle) {
      expect(def.model.sockets[look!.muzzle], `${weapon}.sockets.${look!.muzzle}`).toBeDefined();
    }
  });

  it('Gimlet: long barrel swaps stdFront cleanly, extends muzzle forward, shifts suppressor cleanly, and preserves short barrel', () => {
    const def = defs.gimlet!;
    const stdMuzzleZ = def.model.sockets.muzzle!.position.z;
    const longMuzzleZ = def.model.sockets.muzzleLong!.position.z;
    const shortMuzzleZ = def.model.sockets.muzzleShort!.position.z;
    expect(longMuzzleZ).toBeLessThan(stdMuzzleZ - 0.08);
    expect(shortMuzzleZ).toBeGreaterThan(stdMuzzleZ + 0.06);

    // Suppressor comes before both barrel mods so muzzleCan wins whenever the can is fitted.
    const keys = Object.keys(def.mods!);
    expect(keys.indexOf('gimletCan')).toBeLessThan(keys.indexOf('gimletLong'));
    expect(keys.indexOf('gimletCan')).toBeLessThan(keys.indexOf('gimletShort'));

    // Shop turntable dressModel: long barrel + can + GL + magwell.
    const { root } = restingModel('gimlet', def);
    dressModel(root, def, new Set<ModId>(['gimletLong', 'gimletCan', 'gimletGl', 'gimletMagwell']));
    expect(root.getObjectByName('longBarrel')!.visible).toBe(true);
    expect(root.getObjectByName('stdFront')!.visible).toBe(false);
    expect(root.getObjectByName('shortBarrel')!.visible).toBe(false);
    expect(root.getObjectByName('can')!.visible).toBe(true);
    expect(root.getObjectByName('gl')!.visible).toBe(true);
    expect(root.getObjectByName('magwell')!.visible).toBe(true);
    const canShiftLongZ = root.getObjectByName('canShift')!.position.z;
    expect(canShiftLongZ).toBeLessThan(-0.08);

    // Switching to short barrel + can must still hide standard barrel and shift can back without clashing with gimletLong.
    dressModel(root, def, new Set<ModId>(['gimletShort', 'gimletCan']));
    expect(root.getObjectByName('stdFront')!.visible).toBe(true);
    expect(root.getObjectByName('barrel')!.visible).toBe(false);
    expect(root.getObjectByName('shortBarrel')!.visible).toBe(true);
    expect(root.getObjectByName('longBarrel')!.visible).toBe(false);
    expect(root.getObjectByName('canShift')!.position.z).toBeCloseTo(0, 6);
    expect(root.getObjectByName('can')!.position.z).toBeGreaterThan(def.model.parts.can!.position.z + 0.05);
  });

  it('Harrow: short barrel, muzzle brake, 40-rd mag (parented to animated mag), and magwell stack cleanly', () => {
    const def = defs.harrow!;
    const stdMuzzleZ = def.model.sockets.muzzle!.position.z;
    const shortMuzzleZ = def.model.sockets.muzzleShort!.position.z;
    expect(shortMuzzleZ).toBeGreaterThan(stdMuzzleZ + 0.07);

    // Extended 40-rd mag lives inside the animated `mag` group so reloads carry it automatically.
    const mag = def.model.parts.mag!;
    const magExt = def.model.parts.magExt!;
    const magStd = def.model.parts.magStd!;
    expect(magExt.parent).toBe(mag);
    expect(magStd.parent).toBe(mag);

    // Brake comes before short barrel so muzzleBrake (parented inside muzzleMount) wins when both are fitted.
    const keys = Object.keys(def.mods!);
    expect(keys.indexOf('harrowBrake')).toBeLessThan(keys.indexOf('harrowShort'));
    expect(def.model.sockets.muzzleBrake!.parent).toBe(def.model.parts.brake);

    // Shop turntable dressModel with all four new Harrow mods fitted together.
    const { root } = restingModel('harrow', def);
    dressModel(root, def, new Set<ModId>(['harrowShort', 'harrowBrake', 'harrowMag', 'harrowMagwell']));
    expect(root.getObjectByName('barrelShort')!.visible).toBe(true);
    expect(root.getObjectByName('barrelStd')!.visible).toBe(false);
    expect(root.getObjectByName('brake')!.visible).toBe(true);
    expect(root.getObjectByName('muzzleStd')!.visible).toBe(false);
    expect(root.getObjectByName('magExt')!.visible).toBe(true);
    expect(root.getObjectByName('magStd')!.visible).toBe(false);
    expect(root.getObjectByName('magwell')!.visible).toBe(true);
    // muzzleMount shifted back toward the gas block.
    expect(root.getObjectByName('muzzleMount')!.position.z).toBeGreaterThan(def.model.parts.muzzleMount!.position.z + 0.07);
  });

  it('Flail: heavy M60/MG42 fore-end and enhanced cheek-rest stock swap cleanly in FP and shop studio', () => {
    const def = defs.flail!;
    expect(def.model.sockets.muzzleHeavy!.position.z).toBeLessThan(def.model.sockets.muzzle!.position.z - 0.03);
    // Heavy barrel front is detailed (shroud + fluted barrel + bipod + carry handle + flash hider).
    expect(vertexCount(def.model.parts.frontHeavy!)).toBeGreaterThan(1500);
    expect(vertexCount(def.model.parts.stockEnh!)).toBeGreaterThan(300);

    const { root } = restingModel('flail', def);
    dressModel(root, def, new Set<ModId>(['flailHeavy', 'flailStock', 'flailBox']));
    expect(root.getObjectByName('frontHeavy')!.visible).toBe(true);
    expect(root.getObjectByName('frontStd')!.visible).toBe(false);
    expect(root.getObjectByName('stockEnh')!.visible).toBe(true);
    expect(root.getObjectByName('stockStd')!.visible).toBe(false);
    expect(root.getObjectByName('boxExt')!.visible).toBe(true);
    expect(root.getObjectByName('boxStd')!.visible).toBe(false);
  });

  it('matches Phase 0 stat patches for all 8 Lane A mods', () => {
    const gLong = moddedDef('gimlet', new Set<ModId>(['gimletLong']));
    expect(gLong.damage).toBeCloseTo(48, 5);
    expect(60 / gLong.interval).toBeCloseTo(760, 5);
    expect(moddedDef('gimlet', new Set<ModId>(['gimletLong', 'gimletAp'])).armorPiercing).toBe(true);
    expect(moddedDef('gimlet', new Set<ModId>(['gimletMagwell'])).reloadTime).toBeCloseTo(WEAPONS.gimlet.reloadTime * 0.85, 5);

    expect(60 / moddedDef('harrow', new Set<ModId>(['harrowShort'])).interval).toBeCloseTo(690, 5);
    expect(60 / moddedDef('harrow', new Set<ModId>(['harrowBrake'])).interval).toBeCloseTo(630, 5);
    expect(moddedDef('harrow', new Set<ModId>(['harrowMag'])).magSize).toBe(40);
    expect(moddedDef('harrow', new Set<ModId>(['harrowMagwell'])).reloadTime).toBeCloseTo(WEAPONS.harrow.reloadTime * 0.85, 5);

    const fHeavy = moddedDef('flail', new Set<ModId>(['flailHeavy']));
    expect(fHeavy.damage).toBeCloseTo(44, 5);
    expect(60 / fHeavy.interval).toBeCloseTo(880, 5);
    expect(moddedDef('flail', new Set<ModId>(['flailStock'])).breath!.hold).toBeGreaterThan(5);
  });
});

describe('first-person rifle reloads', () => {
  it.each([
    ['harrow', true, 0.64],
    ['harrow', false, 0.60],
    ['gimlet', true, 0.51],
    ['gimlet', false, 0.63],
  ] as const)('%s (empty=%s) reacts after contact and settles back to rest', (id, empty, contact) => {
    const def = defs[id]!;
    const sample = (progress: number, mods: ReadonlySet<ModId> | null = null) => {
      const a = new Anim();
      a.mods = mods;
      a.model = def.model;
      a.parts = def.model.parts;
      a.mag = empty ? 0 : 8;
      a.magSize = WEAPONS[id].magSize;
      a.reloadFromEmpty = empty;
      a.reload = progress;
      a.left.begin(def.left);
      def.model.resetParts();
      def.animate(a);
      return a;
    };

    const rest = sample(0);
    const home = rest.parts.mag!.position.clone();
    expect(rest.parts.magRound!.visible).toBe(!empty);
    if (id === 'gimlet') {
      const reach = sample(empty ? 0.11 : 0.135);
      expect(reach.left.names.slice(0, reach.left.steps)).toEqual(['pouchL']);
      expect(reach.parts.fallingMag!.visible).toBe(true);
      expect(reach.parts.fallingRound!.visible).toBe(!empty);
      expect(reach.parts.mag!.visible).toBe(false);
      const overlap = sample(contact * 0.5);
      const outgoing = overlap.parts.fallingMag!;
      const incoming = overlap.parts.mag!;
      expect(outgoing.visible && incoming.visible).toBe(true);
      const outgoingY = outgoing.position.y;
      const incomingY = incoming.position.y;
      sample(contact * 0.55);
      expect(outgoing.position.y).toBeLessThan(outgoingY);
      expect(incoming.position.y).toBeGreaterThan(incomingY);
      expect(sample(-1).parts.fallingMag!.visible).toBe(false);
    } else {
      // The front comes up while the right wrist stays near its original position.
      const raised = sample(0.35);
      const wrist = def.model.sockets.gripR!.position;
      const moved = wrist.clone().applyEuler(new THREE.Euler().setFromVector3(raised.gunR)).add(raised.gunP);
      expect(raised.gunR.x).toBeGreaterThan(0.45);
      expect(moved.distanceTo(wrist)).toBeLessThan(0.05);
      expect(Math.abs(moved.x - wrist.x)).toBeLessThan(0.01);
    }

    const before = sample(contact - 0.025);
    expect(before.parts.mag!.position.y).toBeLessThan(home.y);
    const hit = sample(contact);
    expect(hit.parts.mag!.position.distanceTo(home)).toBeLessThan(1e-6);
    expect(hit.parts.magRound!.visible).toBe(true);
    const pressed = sample(contact + 0.035);
    expect(pressed.gunP.y).toBeGreaterThan(hit.gunP.y);
    expect(pressed.gunR.x).toBeGreaterThan(hit.gunR.x);
    if (id === 'gimlet') {
      // Reconstruct each pad in view space. It stays tucked while the front
      // rises, settles and takes the contact, including with the longer stock.
      for (const fixed of [false, true]) {
        const mods = fixed ? new Set<ModId>(['gimletStock']) : null;
        const pad = fixed ? new THREE.Vector3(0, 0.021, 0.365) : new THREE.Vector3(0, 0.035, 0.358);
        const homePad = pad.clone().applyEuler(new THREE.Euler(...def.rot));
        for (let i = 34; i <= (empty ? 77 : 66); i++) {
          const pose = sample(i / 100, mods);
          const r = pose.gunR;
          const rotation = new THREE.Euler(def.rot[0] + r.x, def.rot[1] + r.y, def.rot[2] + r.z);
          const offset = pad.clone().applyEuler(rotation).add(pose.gunP).sub(homePad);
          expect(Math.abs(offset.x)).toBeLessThan(0.001);
          expect(offset.y).toBeCloseTo(-0.032, 3);
          expect(offset.z).toBeCloseTo(0.032, 3);
          expect(r.x).toBeGreaterThan(0.2);
        }
      }
      // The hand leads the front, which takes weight before contact.
      const early = sample(0.13);
      const raised = sample(0.31);
      expect(early.gunP.z).toBeGreaterThan(0.02);
      expect(early.gunR.x).toBeLessThan(raised.gunR.x * 0.4);
      expect(raised.gunR.x - hit.gunR.x).toBeGreaterThan(0.015);
      expect(raised.gunR.x - hit.gunR.x).toBeLessThan(0.035);
      expect(pressed.gunP.y - hit.gunP.y).toBeGreaterThan(0.005);
      expect(pressed.gunP.y - hit.gunP.y).toBeLessThan(0.01);
      // Absorb contact without a second swing or a dip past rest.
      let prev = sample(contact + 0.045);
      for (let i = Math.ceil((contact + 0.05) * 100); i <= 100; i++) {
        const pose = sample(i / 100);
        expect(pose.gunP.y).toBeLessThanOrEqual(prev.gunP.y);
        expect(pose.gunR.x).toBeLessThanOrEqual(prev.gunR.x);
        expect(pose.gunR.z).toBeGreaterThanOrEqual(prev.gunR.z);
        prev = pose;
      }
    } else {
      expect(sample(0.935).gunR.x).toBeLessThan(rest.gunR.x);
    }
    const end = sample(1);
    expect(end.gunP.distanceTo(rest.gunP)).toBeLessThan(1e-6);
    expect(end.gunR.distanceTo(rest.gunR)).toBeLessThan(1e-6);
    expect(end.left.nudge.length()).toBe(0);
  });
});
