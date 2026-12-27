/**
 * The Harrow's Flat Top (`harrowFlatTop`): free, the look only, the carry handle and every barrel's tall front post gone with or
 * without an optic, each optic low on the receiver with its aim, and its own flip-up irons when there is none.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { clashNote, replacedMods, slotTitle } from '../ui/screens/catalogue';
import { REMOTE_MODS } from './watch';
import { MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { makeRange } from './testkit';
import { Anim, movedSight, type ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { harrowDef } from './viewmodels/models/harrow';
import { dressModel } from './viewmodels/rest';

const FLAT = 'harrowFlatTop';
const OPTICS = { reddot: 'reddot', harrowHolo: 'holo', harrowAcog: 'acog' } as const;
const BARRELS = { '': 'Std', harrowShort: 'Short', harrowSd: 'Sd', harrowLong: 'Long' } as const;
const HANDLE = ['handleFeet', 'handleArch', 'handleRail', 'rearSight'];
const glassMat = new THREE.MeshStandardMaterial();
let def: ViewDef;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  });
  const material = new THREE.MeshStandardMaterial();
  def = harrowDef(new Kit({
    hard: material, glass: glassMat, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number) { const g = new THREE.MeshBasicMaterial({ color }); g.userData.base = g.color.clone(); return g; },
  } as unknown as VmMaterials));
});

function dressed(...mods: string[]): THREE.Object3D {
  const root = def.model.root.clone();
  root.visible = true;
  dressModel(root, def, new Set(mods.filter(Boolean) as ModId[]));
  root.updateMatrixWorld(true);
  return root;
}
/** Whether a part really shows: it and everything it hangs from. */
function shows(root: THREE.Object3D, name: string): boolean {
  let o: THREE.Object3D | null = root.getObjectByName(name) ?? null;
  expect(o, name).not.toBeNull();
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

describe('Harrow Flat Top', () => {
  it('is free from the first shop, changes no number, and has its co-op row', () => {
    expect(MOD_WARES[FLAT].price).toBe(0);
    expect(MOD_WARES[FLAT].wave).toBe(0);
    expect(lockWave('outpost', MOD_WARES[FLAT].wave)).toBe(0);
    expect(moddedDef('harrow', new Set<ModId>([FLAT]))).toEqual(moddedDef('harrow', new Set()));
    expect(REMOTE_MODS[FLAT].look).toBe('none');
    expect(slotTitle(MODS[FLAT].slot)).toBe('Carry handle');
  });

  it('goes with every other Harrow mod but the integrated sight, which is part of the handle', async () => {
    for (const m of MOD_ORDER.filter(m => MODS[m].weapon === 'harrow' && m !== FLAT)) expect(modsClash(FLAT, m), m).toBe(m === 'harrowIsight');
    expect(replacedMods(new Set<ModId>(['harrowAcog', FLAT]), 'harrowIsight')).toEqual(['harrowAcog', FLAT]);
    expect(clashNote('harrowIsight', ['harrowAcog', FLAT])).toMatch(/integrated sight is built into the carry handle the Flat Top removes/);
    expect(clashNote(FLAT, ['harrowIsight'])).toMatch(/integrated sight is built into the carry handle the Flat Top removes/);

    const w = (await makeRange()).weapons;
    for (const m of ['harrowIsight', 'harrowAcog', FLAT] as const) { w.grantMod(m); w.fitMod(m, true); }
    const on = () => [...w.fitted].filter(m => MODS[m].weapon === 'harrow').sort();
    expect(on()).toEqual(['harrowAcog', FLAT]);
    w.fitMod('harrowIsight', true);
    expect(on()).toEqual(['harrowIsight']);
  });

  it('takes the handle and the front post off every barrel, bare and under every optic', () => {
    for (const [barrel, tag] of Object.entries(BARRELS)) {
      for (const optic of ['', ...Object.keys(OPTICS)]) {
        const root = dressed(barrel, optic, FLAT);
        const note = `${barrel}+${optic}`;
        for (const part of [...HANDLE, `frontSight${tag}`]) expect(shows(root, part), `${note} ${part}`).toBe(false);
        expect(shows(root, 'flatTop'), note).toBe(true);
        // Its own irons stand up only without an optic: under one there is nothing at all in front of it.
        for (const t of Object.values(BARRELS)) expect(shows(root, `flatFront${t}`), `${note} flatFront${t}`).toBe(!optic && t === tag);
        expect(shows(root, 'flatRearSight'), note).toBe(!optic);
      }
    }
  });

  it('leaves the plain Harrow as it was', () => {
    for (const optic of ['', ...Object.keys(OPTICS)]) {
      const root = dressed(optic);
      for (const part of [...HANDLE, 'frontSightStd']) expect(shows(root, part), part).toBe(true);
      for (const part of ['flatTop', 'flatRearSight', 'flatFrontStd']) expect(shows(root, part), part).toBe(false);
    }
  });

  it('brings each optic down onto the rail, its aim with it', () => {
    for (const [optic, part] of Object.entries(OPTICS)) {
      const look = def.mods![optic as ModId]!;
      const y = (root: THREE.Object3D) => root.getObjectByName(part)!.getWorldPosition(new THREE.Vector3()).y;
      const drop = y(dressed(optic)) - y(dressed(optic, FLAT));
      expect(drop).toBeGreaterThan(0.03);
      const aim = movedSight(def, look, new Set<ModId>([optic as ModId, FLAT]))!;
      expect(look.sight![1] - aim[1]).toBeCloseTo(drop, 6);
      expect([aim[0], aim[2]]).toEqual([look.sight![0], look.sight![2]]);
      // Its clamp closes over the rail's teeth, neither floating nor sunk through the plate.
      const rail = new THREE.Box3().setFromObject(dressed(FLAT).getObjectByName('flatTop')!).max.y;
      const foot = y(dressed(optic, FLAT));
      expect(rail - foot).toBeGreaterThan(0.001);
      expect(rail - foot).toBeLessThan(0.005);
    }
  });

  it('aims its irons level along one low line with every barrel: clear through the peep, the post\'s tip on it', () => {
    const look = def.mods![FLAT]!;
    expect(look.sight![1]).toBe(look.rear![1]);
    expect(look.sight![1]).toBeLessThan(def.sight![1]);
    const keys = Object.keys(def.mods!);
    for (const optic of Object.keys(OPTICS)) expect(keys.indexOf(optic)).toBeLessThan(keys.indexOf(FLAT));
    for (const barrel of ['harrowShort', 'harrowSd', 'harrowLong']) expect(keys.indexOf(FLAT)).toBeLessThan(keys.indexOf(barrel));

    const ray = new THREE.Raycaster();
    const eye = look.sight![2] + look.relief!;
    for (const barrel of Object.keys(BARRELS)) {
      const meshes: THREE.Object3D[] = [];
      dressed(barrel, FLAT).traverseVisible(o => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.material !== glassMat && !(mesh.material instanceof THREE.MeshBasicMaterial)) meshes.push(mesh);
      });
      const hits = (y: number) => {
        ray.set(new THREE.Vector3(0, y, eye), new THREE.Vector3(0, 0, -1));
        ray.far = 2;
        return ray.intersectObjects(meshes, false);
      };
      expect(hits(look.sight![1] + 0.0008).length, `${barrel} over the tip`).toBe(0);
      const tip = hits(look.sight![1] - 0.0015);
      expect(tip.length, `${barrel} post`).toBeGreaterThan(0);
      expect(tip[0]!.point.z, `${barrel} post is the front sight`).toBeLessThan(-0.38);
    }
  });

  it('has a drum and a hooded post with the 9 mm conversion and with nothing else, the line of sight clear through both', () => {
    const irons = (root: THREE.Object3D, tag: string) => ['Bright', 'Dark', 'Drum'].filter(k => shows(root, `flatRearSight${k}`) && shows(root, `flatFront${tag}${k}`));
    const look = def.mods![FLAT]!;
    const eye = look.sight![2] + look.relief!;
    for (const [barrel, tag] of Object.entries(BARRELS)) {
      expect(irons(dressed(barrel, FLAT), tag), barrel).toEqual(['Bright']);
      expect(irons(dressed(barrel, FLAT, 'harrow556'), tag), barrel).toEqual(['Dark']);
      expect(irons(dressed(barrel, 'harrow9mm'), tag), barrel).toEqual([]);
      for (const optic of Object.keys(OPTICS)) expect(irons(dressed(barrel, FLAT, 'harrow9mm', optic), tag), `${barrel} ${optic}`).toEqual([]);
      for (const forend of ['', 'harrowForend']) {
        const root = dressed(barrel, FLAT, 'harrow9mm', forend);
        expect(irons(root, tag), barrel).toEqual(['Drum']);
        const meshes: THREE.Object3D[] = [];
        root.traverseVisible(o => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh && mesh.material !== glassMat && !(mesh.material instanceof THREE.MeshBasicMaterial)) meshes.push(mesh);
        });
        const first = (x: number, y: number) => {
          const dir = new THREE.Vector3(x, look.sight![1] + y, look.rear![2]).sub(new THREE.Vector3(0, look.sight![1], eye)).normalize();
          return new THREE.Raycaster(new THREE.Vector3(0, look.sight![1], eye), dir, 0, 2).intersectObjects(meshes, false)[0]?.point.z ?? -9;
        };
        // Nothing of the gun in the peep hole but the post and its hood, far ahead; the drum's wall round it.
        for (let i = 0; i < 12; i++) {
          const a = i / 12 * Math.PI * 2;
          expect(first(Math.cos(a) * 0.0032, Math.sin(a) * 0.0032), `${barrel} hole ${i}`).toBeLessThan(-0.35);
          expect(first(Math.cos(a) * 0.0060, Math.sin(a) * 0.0060), `${barrel} wall ${i}`).toBeGreaterThan(0.07);
        }
        expect(first(0, 0.0004), barrel).toBe(-9);
        expect(first(0, -0.0005), barrel).toBeLessThan(-0.38);
      }
    }
  });

  it('lights the front dot bare and puts it out under an optic', () => {
    const glow = (...mods: ModId[]) => {
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = new Set(mods);
      a.mag = a.magSize = 24;
      def.model.resetParts();
      let seen = -1;
      a.glow = (name: string, v: number) => { if (name === 'sight') seen = v; };
      def.animate(a);
      return seen;
    };
    expect(glow(FLAT)).toBe(1);
    for (const optic of Object.keys(OPTICS)) expect(glow(FLAT, optic as ModId)).toBe(0);
  });
});
