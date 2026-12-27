/**
 * The Harrow's polymer stock (`harrowPoly`) and integrated sight (`harrowIsight`): slots and clashes, the sight's 3x view, the
 * stock changing nothing but the look, the shop and co-op rows, the parts they show and hide, and the reticle's drawing.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { previewMods, replacedMods } from '../ui/screens/catalogue';
import { REMOTE_MODS } from './watch';
import { WEAPONS } from './data';
import { HARROW_ISIGHT, HARROW_STOCK, MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { makeRange } from './testkit';
import { Anim, type ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { harrowDef } from './viewmodels/models/harrow';
import { HOLDOVER_ROWS, drawHoldoverReticle, holdoverReach } from './viewmodels/models/reticle';
import { dressModel } from './viewmodels/rest';

let def: ViewDef;
/** The Kit's glass, kept apart from the hard surfaces so a sight-line test can see through it. */
const glassMat = new THREE.MeshStandardMaterial();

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

/** Magnification of an `ads.zoom` over the 90 degree hip view, as the docs count it (tan of the half angles). */
const power = (zoom: number) => Math.tan(Math.PI / 4) / Math.tan((Math.PI / 4) * (1 - zoom));

describe('Harrow integrated sight', () => {
  it('is a 3x sight in the optic slot, between the holo (2x) and the ACOG (4x), a touch quicker than the ACOG', () => {
    expect(MODS.harrowIsight.slot).toBe('sight');
    expect(MODS.harrowIsight.weapon).toBe('harrow');
    const ads = moddedDef('harrow', new Set<ModId>(['harrowIsight'])).ads!;
    expect(ads).toEqual(HARROW_ISIGHT);
    expect(power(ads.zoom)).toBeCloseTo(3, 1);
    expect(power(moddedDef('harrow', new Set<ModId>(['harrowAcog'])).ads!.zoom)).toBeCloseTo(4, 1);
    expect(ads.time).toBeLessThan(MODS.harrowAcog.patch.ads!.time);
    // Only the view: damage, rate and handling are the bare gun's.
    const { ads: _a, ...rest } = moddedDef('harrow', new Set<ModId>(['harrowIsight']));
    const { ads: _b, ...bare } = moddedDef('harrow', new Set());
    expect(rest).toEqual(bare);
  });

  it('stacks with the long barrel and the folding stock as the ACOG does', () => {
    const long = moddedDef('harrow', new Set<ModId>(['harrowIsight', 'harrowLong'])).ads!;
    expect(long.time).toBeCloseTo(HARROW_ISIGHT.time + 0.03, 6);
    expect(long.zoom).toBe(HARROW_ISIGHT.zoom);
    const fold = moddedDef('harrow', new Set<ModId>(['harrowIsight', 'harrowStock'])).ads!;
    expect(fold.time).toBeCloseTo(HARROW_ISIGHT.time * HARROW_STOCK.ads, 6);
  });

  it('excludes the red dot, holo and ACOG, the Flat Top (no handle to build it into), and nothing else of the Harrow', () => {
    for (const m of ['reddot', 'harrowHolo', 'harrowAcog'] as const) {
      expect(modsClash('harrowIsight', m)).toBe(true);
      expect(modsClash(m, 'harrowIsight')).toBe(true);
    }
    for (const m of MOD_ORDER.filter(m => MODS[m].weapon === 'harrow' && MODS[m].slot !== 'sight')) {
      expect(modsClash('harrowIsight', m), m).toBe(m === 'harrowFlatTop');
    }
    expect(replacedMods(new Set<ModId>(['harrowAcog', 'harrowLong']), 'harrowIsight')).toEqual(['harrowAcog']);
    expect([...previewMods(new Set<ModId>(['harrowAcog', 'harrowLong']), 'harrowIsight')].sort()).toEqual(['harrowIsight', 'harrowLong']);
  });

  it('takes the ACOG off when fitted in the game', async () => {
    const r = await makeRange();
    const w = r.weapons;
    for (const m of ['harrowAcog', 'harrowIsight', 'harrowPoly'] as const) w.grantMod(m);
    w.fitMod('harrowAcog');
    w.fitMod('harrowPoly');
    expect(w.fitMod('harrowIsight')).toBe(true);
    expect([...w.fitted].filter(m => MODS[m].weapon === 'harrow').sort()).toEqual(['harrowIsight', 'harrowPoly']);
  });

  it('is the handle: shows its housing, hides the rail and the rear peep, aims through its eyepiece level', () => {
    const clone = def.model.root.clone();
    const vis = (n: string) => clone.getObjectByName(n)!.visible;
    dressModel(clone, def, new Set<ModId>(['harrowIsight', 'harrowLong']));
    expect(vis('isight')).toBe(true);
    expect(vis('handleRail')).toBe(false);
    expect(vis('rearSight')).toBe(false);
    expect(vis('handleArch')).toBe(false);
    expect(vis('barrelLong')).toBe(true);
    dressModel(clone, def, new Set<ModId>(['harrowAcog']));
    expect(vis('isight')).toBe(false);
    expect(vis('handleRail')).toBe(true);
    expect(vis('rearSight')).toBe(true);
    expect(vis('handleArch')).toBe(true);

    const look = def.mods!.harrowIsight!;
    expect(look.rear).toBeNull();
    expect(look.eye?.socket).toBe('isightEye');
    expect(def.model.sockets.isightEye).toBeDefined();
    // The eyepiece's clear circle subtends the ACOG's angle, so it frames the same share of the screen.
    const acog = def.mods!.harrowAcog!;
    def.model.root.updateMatrixWorld(true);
    const z = (s: string) => new THREE.Vector3().setFromMatrixPosition(def.model.sockets[s]!.matrixWorld).z;
    const eye = (l: typeof look) => l.sight![2] + l.relief!;
    expect(look.eye!.radius / (eye(look) - z('isightEye'))).toBeCloseTo(acog.eye!.radius / (eye(acog) - z('acogEye')), 2);
    // The glass sits behind where the rear sight tower ended (z 0.108): the housing stands there now, and the picture is clear.
    expect(z('isightEye')).toBeGreaterThanOrEqual(0.108);
    // Its look comes before the barrels', so its sight wins over their iron-sight points.
    const keys = Object.keys(def.mods!);
    expect(keys.indexOf('harrowIsight')).toBeLessThan(keys.indexOf('harrowShort'));
    expect(keys.indexOf('harrowIsight')).toBeLessThan(keys.indexOf('harrowLong'));
    expect(keys.indexOf('harrowIsight')).toBeLessThan(keys.indexOf('harrowSd'));
  });

  it('looks forward through the window and the round hole in the handle\'s front post, clear past the objective', () => {
    const clone = def.model.root.clone();
    dressModel(clone, def, new Set<ModId>(['harrowIsight']));
    expect(clone.getObjectByName('handleArch')!.visible).toBe(false);
    clone.updateMatrixWorld(true);
    const meshes: THREE.Object3D[] = [];
    clone.traverseVisible(o => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.material !== glassMat && !(mesh.material instanceof THREE.MeshBasicMaterial)) meshes.push(mesh);
    });
    const look = def.mods!.harrowIsight!;
    const y = look.sight![1];
    const ray = new THREE.Raycaster();
    // The axis and a ring 4 mm out from it, from just ahead of the housing's front face to well past the post.
    const offs: [number, number][] = [[0, 0]];
    for (let i = 0; i < 8; i++) offs.push([Math.cos((i / 8) * Math.PI * 2) * 0.004, Math.sin((i / 8) * Math.PI * 2) * 0.004]);
    for (const [dx, dy] of offs) {
      ray.set(new THREE.Vector3(dx, y + dy, 0.031), new THREE.Vector3(0, 0, -1));
      ray.far = 0.2;
      expect(ray.intersectObjects(meshes, false).map(h => h.point.z.toFixed(3))).toEqual([]);
    }
    // And the plain handle's post, fitted without it, is solid there.
    const plain = def.model.root.clone();
    dressModel(plain, def, new Set<ModId>());
    plain.updateMatrixWorld(true);
    ray.set(new THREE.Vector3(0, y, 0.031), new THREE.Vector3(0, 0, -1));
    ray.far = 0.2;
    expect(ray.intersectObject(plain.getObjectByName('handleArch')!, true).length).toBeGreaterThan(0);
  });

  it('darkens its glint window once the sight is up (glows are not masked inside the eyepiece\'s circle)', () => {
    const levels = (aim: number) => {
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = new Set<ModId>(['harrowIsight']);
      a.mag = a.magSize = 24;
      a.aim = aim;
      def.model.resetParts();
      let seen = -1;
      a.glow = (name: string, v: number) => { if (name === 'isightGlint') seen = v; };
      def.animate(a);
      return seen;
    };
    expect(levels(0)).toBe(1);
    expect(levels(1)).toBe(0);
  });

  it('hides every barrel\'s front sight post and hood under it, keeps them for the other sights', () => {
    const posts = { harrowShort: 'frontSightShort', harrowSd: 'frontSightSd', harrowLong: 'frontSightLong' } as const;
    const clone = def.model.root.clone();
    const vis = (n: string) => clone.getObjectByName(n)!.visible;
    for (const barrel of [null, 'harrowShort', 'harrowSd', 'harrowLong'] as const) {
      const post = barrel ? posts[barrel] : 'frontSightStd';
      const base = barrel ? [barrel] : [];
      dressModel(clone, def, new Set<ModId>([...base, 'harrowIsight']));
      expect(vis(post)).toBe(false);
      // Its clamp block stays with the barrel.
      expect(vis(barrel ? ({ harrowShort: 'barrelShort', harrowSd: 'barrelSd', harrowLong: 'barrelLong' } as const)[barrel] : 'barrelStd')).toBe(true);
      for (const other of [null, 'harrowAcog', 'reddot', 'harrowHolo'] as const) {
        dressModel(clone, def, new Set<ModId>(other ? [...base, other] : base));
        expect(vis(post)).toBe(true);
      }
    }
  });

  it('lets only the barrels glow with heat, never the cocking tube above them', () => {
    def.model.root.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    for (const barrel of ['barrelStd', 'barrelShort', 'barrelSd', 'barrelLong']) {
      let hot = 0;
      let tube = 0;
      def.model.root.getObjectByName(barrel)!.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const pos = mesh.geometry.getAttribute('position');
        const surf = mesh.geometry.getAttribute('aSurf');
        if (!surf) return;
        for (let i = 0; i < pos.count; i++) {
          if (surf.getW(i) <= 0) continue;
          hot++;
          p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          // The cocking tube's axis runs at y 0.0725, radius 0.0108, back to the receiver (z -0.145).
          if (Math.abs(p.y - 0.0725) < 0.006 && Math.abs(p.x) < 0.012 && p.z > -0.36) tube++;
        }
      });
      expect(hot, barrel).toBeGreaterThan(0);
      expect(tube, barrel).toBe(0);
    }
  });

  it('puts the front sight tritium out under it', () => {
    const a = new Anim();
    a.parts = def.model.parts;
    a.model = def.model;
    a.mods = new Set<ModId>(['harrowIsight']);
    a.mag = a.magSize = 24;
    def.model.resetParts();
    let seen = -1;
    a.glow = (name: string, v: number) => { if (name === 'sight') seen = v; };
    def.animate(a);
    expect(seen).toBe(0);
  });
});

describe('Harrow polymer stock', () => {
  it('is a stock-slot mod that changes nothing but the look, and replaces the folding stock', () => {
    expect(MODS.harrowPoly.slot).toBe('stock');
    expect(moddedDef('harrow', new Set<ModId>(['harrowPoly']))).toEqual(WEAPONS.harrow);
    expect(modsClash('harrowPoly', 'harrowStock')).toBe(true);
    for (const m of MOD_ORDER.filter(m => MODS[m].weapon === 'harrow' && MODS[m].slot !== 'stock')) expect(modsClash('harrowPoly', m)).toBe(false);
    expect(replacedMods(new Set<ModId>(['harrowStock']), 'harrowPoly')).toEqual(['harrowStock']);
  });

  it('shows its own part in place of the walnut stock and the folding one', () => {
    const clone = def.model.root.clone();
    const vis = (n: string) => clone.getObjectByName(n)!.visible;
    dressModel(clone, def, new Set<ModId>(['harrowPoly']));
    expect(vis('stockPoly')).toBe(true);
    expect(vis('stockStd')).toBe(false);
    expect(vis('stockFold')).toBe(false);
    dressModel(clone, def, new Set());
    expect(vis('stockPoly')).toBe(false);
    expect(vis('stockStd')).toBe(true);
    // It starts on the receiver's rear cap (z 0.164) and ends near the walnut stock's butt.
    const box = new THREE.Box3().setFromObject(def.model.parts.stockPoly!);
    expect(box.min.z).toBeLessThan(0.164);
    expect(box.max.z).toBeGreaterThan(0.40);
    expect(box.max.z).toBeLessThan(0.43);
  });
});

describe('Harrow stock and sight rows', () => {
  it.each([
    ['harrowIsight', 800],
    ['harrowPoly', 350],
  ] as const)('%s costs %i, unlocks before round 10 of Endless Humans, and has a co-op row', (id, price) => {
    expect(MOD_WARES[id].price).toBe(price);
    expect(lockWave('outpost', MOD_WARES[id].wave)).toBeLessThanOrEqual(9);
    expect(MOD_WARES[id].lore.length).toBeGreaterThan(40);
    expect(REMOTE_MODS[id].look).toBe('none');
  });
});

describe('integrated sight reticle', () => {
  it('draws numbers only, rows of holdover dots each wider than the last, red inner cross and black outer arms', () => {
    const texts: string[] = [];
    const strokes = new Set<string>();
    let dots = 0;
    const g = {
      clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() { dots++; },
      arc() {}, stroke() { strokes.add(String(g.strokeStyle)); },
      fillText(t: string) { texts.push(t); },
      strokeStyle: '', fillStyle: '', lineWidth: 1, lineCap: 'butt', font: '', textAlign: 'left', textBaseline: 'top',
    };
    drawHoldoverReticle(g as unknown as CanvasRenderingContext2D, 1024);
    expect(texts.length).toBeGreaterThan(10);
    for (const t of texts) expect(t).toMatch(/^\d+$/);
    expect(strokes.size).toBe(2);
    for (let i = 1; i < HOLDOVER_ROWS.length; i++) expect(holdoverReach(HOLDOVER_ROWS[i]!)).toBeGreaterThan(holdoverReach(HOLDOVER_ROWS[i - 1]!));
    expect(dots).toBe(HOLDOVER_ROWS.reduce((n, y) => n + 2 * holdoverReach(y), 0));
  });
});
