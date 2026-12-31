import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { WEAPONS } from '../../data';
import { COMP, moddedDef } from '../../mods';
import { HYPER_FLASH } from '../../../fx/recipes/muzzle';
import { Anim, movedSight, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import { dressModel, restingModel } from '../rest';
import type { VmMaterials } from '../kit/materials';
import { ultramagDef } from './ultramag';

let def: ViewDef;
let hardMaterial: THREE.Material;

beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  hardMaterial = material;
  const mats = {
    hard: material,
    decal: material,
    decalRegions: {},
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  def = ultramagDef(new Kit(mats));
});

function pose(time = 99, mag = 6, reload = -1, shots = 1, mods: readonly ModId[] = []): Anim {
  const anim = new Anim();
  anim.mods = new Set(mods);
  anim.model = def.model;
  anim.parts = def.model.parts;
  anim.mag = mag;
  anim.magSize = WEAPONS.ultramag.magSize;
  anim.reserve = 42;
  anim.sinceFire = time;
  anim.shots = shots;
  anim.reload = reload;
  def.model.resetParts();
  def.animate(anim);
  def.model.root.updateMatrixWorld(true);
  return anim;
}

function position(name: string): THREE.Vector3 {
  return def.model.parts[name]!.getWorldPosition(new THREE.Vector3());
}

/** The gun at rest wearing `mods` as it does in the hands: their parts shown and moved, every other mod's part hidden. */
function dress(mods: readonly ModId[]): void {
  pose(99, 7, -1, 0, mods);
  dressModel(def.model.root, def, new Set(mods));
  def.model.root.updateMatrixWorld(true);
}

/** Whether a mesh and every part above it is shown: a ray finds hidden parts too. */
function shown(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

describe('Ultramag viewmodel', () => {
  // Authored a tenth larger and built at S: every model-space length here is the authored one times S.
  const S = 0.9;
  const TRAVEL = 0.074 * S;
  const BORE = 0.0475 * S;
  const BREECH = 0.012 * S;
  const FEED = [0.017 * S, 0.084 * S] as const;

  it('rests closed, with the top round waiting in the magazine under the slide', () => {
    const anim = pose(99, 7, -1, 0);
    expect(anim.parts.slide!.position.z).toBeCloseTo(0);
    const round = position('feedRound');
    expect(round.y).toBeCloseTo(FEED[0]);
    expect(round.z).toBeCloseTo(FEED[1]);
    expect(def.model.sockets.muzzle!.position.z).toBeLessThan(-0.3);
  });

  it('runs the slide fully back and hangs there with the breech face behind the next round', () => {
    expect(pose(0.02).parts.slide!.position.z).toBeGreaterThan(0.03);
    for (const time of [0.045, 0.08, 0.12]) {
      const anim = pose(time);
      expect(anim.parts.slide!.position.z, String(time)).toBeCloseTo(TRAVEL);
      const face = BREECH + anim.parts.slide!.position.z;
      expect(face).toBeGreaterThan(position('feedRound').z);
    }
  });

  it('pushes the round up out of the magazine, then strips it forward into the chamber', () => {
    pose(0.045);
    const start = position('feedRound');
    pose(0.12);
    const popped = position('feedRound');
    expect(popped.y).toBeGreaterThan(BORE);
    expect(popped.z).toBeCloseTo(start.z);
    const mid = pose(0.19);
    const stripped = position('feedRound');
    expect(mid.parts.feedRound!.visible).toBe(true);
    expect(stripped.z).toBeLessThan(popped.z - 0.02);
    expect(Math.abs(stripped.y - BORE)).toBeLessThan(0.003);
    pose(0.244);
    const chambered = position('feedRound');
    expect(chambered.y).toBeCloseTo(BORE, 2);
    expect(chambered.z).toBeLessThan(BREECH + 0.001);
  });

  it('is home well inside the unchanged refire interval', () => {
    const anim = pose(0.25);
    expect(anim.parts.slide!.position.z).toBeCloseTo(0);
    expect(position('feedRound').z).toBeCloseTo(FEED[1]);
    expect(WEAPONS.ultramag.interval).toBeGreaterThan(0.3);
  });

  it('locks back on the last shot with no round to feed', () => {
    for (const time of [0.05, 0.18, 0.3, 99]) {
      const anim = pose(time, 0);
      expect(anim.parts.feedRound!.visible, String(time)).toBe(false);
      expect(anim.parts.stack!.visible).toBe(false);
      expect(anim.parts.slide!.position.z).toBeCloseTo(TRAVEL);
    }
  });

  it('clicks the slide release on an empty reload to drop the slide and chamber its top round', () => {
    expect(pose(99, 0, 0.3).parts.mag!.visible).toBe(false);
    expect(pose(99, 0, 0.6).parts.feedRound!.visible).toBe(true);
    const releasing = pose(99, 0, 0.78);
    expect(releasing.parts.slide!.position.z).toBeCloseTo(TRAVEL);
    expect(releasing.left.names.slice(0, releasing.left.steps)).toContain('slideReleaseHold');
    expect(releasing.parts.slideStop!.position.y).toBeLessThan(0);
    pose(99, 0, 0.86);
    expect(position('feedRound').z).toBeLessThan(0.07 * S);
    const closed = pose(99, 0, 0.95);
    expect(closed.parts.slide!.position.z).toBeCloseTo(0);
  });

  it('swaps only the magazine on a tactical reload without racking the slide', () => {
    expect(pose(99, 3, 0.5).parts.slide!.position.z).toBeCloseTo(0);
    const anim = pose(99, 3, 0.78);
    expect(anim.parts.slide!.position.z).toBeCloseTo(0);
    expect(anim.left.names.slice(0, anim.left.steps)).not.toContain('boltHold');
    expect(anim.left.names.slice(0, anim.left.steps)).not.toContain('slideReleaseHold');
    expect(pose(99, 3, 0.98).parts.slide!.position.z).toBeCloseTo(0);
  });

  it('fits its cycle inside the laser module\'s faster interval', () => {
    const interval = moddedDef('ultramag', new Set(['ultramagLam'])).interval;
    expect(interval).toBeLessThan(WEAPONS.ultramag.interval);
    const anim = pose(interval - 0.02);
    expect(anim.parts.slide!.position.z).toBeCloseTo(0);
    expect(position('feedRound').z).toBeCloseTo(FEED[1]);
  });

  it('shows each mod as a part, the extended magazine riding with the magazine', () => {
    for (const [id, look] of Object.entries(def.mods ?? {})) expect(def.model.parts[look!.part], id).toBeDefined();
    expect(Object.keys(def.mods ?? {}).sort()).toEqual([
      'ultramagCan', 'ultramagComp', 'ultramagDot', 'ultramagHyper', 'ultramagLam', 'ultramagLight',
      'ultramagMag', 'ultramagMagwell', 'ultramagShield', 'ultramagSlide', 'ultramagTrigger',
    ]);
    // The laser's emitter faces down the bore, ahead of the module.
    const laser = def.model.sockets[def.mods!.ultramagLam!.laser!]!.getWorldPosition(new THREE.Vector3());
    expect(laser.z).toBeLessThan(-0.25);
    expect(laser.y).toBeLessThan(def.model.sockets.muzzle!.position.y - 0.05);
    // It rides the module's part, so a mod that moves the module moves the beam with it.
    expect(def.model.sockets[def.mods!.ultramagLam!.laser!]!.parent).toBe(def.model.parts.lam);
    expect(def.model.parts.magExt!.parent).toBe(def.model.parts.mag);
    // The reflex sight rides the slide, so it cycles with it.
    expect(def.model.parts.rmr!.parent).toBe(def.model.parts.slide);
    // Lightened slide, Hyper Mag slide, and Hair Trigger ride inside their moving parent groups.
    expect(def.model.parts.slideLight!.parent).toBe(def.model.parts.slide);
    expect(def.model.parts.slideHyper!.parent).toBe(def.model.parts.slide);
    expect(def.model.parts.triggerRace!.parent).toBe(def.model.parts.trigger);
    // What the Hyper Mag adds to the suppressor and the reflex sight rides inside their parts, so it shows only with both fitted.
    expect(def.model.parts.canHyper!.parent).toBe(def.model.parts.can);
    expect(def.model.parts.rmrHyper!.parent).toBe(def.model.parts.rmr);
  });

  it('keeps the suppressor under the sight line and the reflex dot over the irons', () => {
    pose(99, 7, -1, 0);
    const can = new THREE.Box3().setFromObject(def.model.parts.can!);
    expect(can.max.y).toBeLessThan(def.sight![1] - 0.004);
    expect(can.min.z).toBeLessThan(def.model.sockets.muzzle!.position.z - 0.12);
    expect(def.model.sockets.muzzleCan!.parent).toBe(def.model.parts.can);
    expect(def.model.sockets.muzzleCan!.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(can.min.z + 0.003);
    const dot = def.mods!.ultramagDot!;
    expect(dot.rear).toBeNull();
    // The rear blade stands behind the sight, nearer the eye: its top must fall under the window's bottom edge (10.5 mm
    // authored under the dot) as the eye sees them, and it must still be ahead of the eye.
    const toBlade = dot.relief! - (def.rear![2] - dot.sight![2]);
    expect(toBlade).toBeGreaterThan(0.05);
    const bladeDrop = dot.sight![1] - (def.rear![1] + 0.0052 * S);
    expect(bladeDrop / toBlade).toBeGreaterThan((0.0105 * S) / dot.relief!);
  });

  it('fits the compensator on the barrel past the muzzle, under the sight line, its own muzzle at its face', () => {
    pose(99, 7, -1, 0);
    const comp = new THREE.Box3().setFromObject(def.model.parts.comp!);
    const muzzle = def.model.sockets.muzzle!.position.z;
    expect(comp.max.y).toBeLessThan(def.sight![1] - 0.004);
    expect(comp.min.z).toBeLessThan(muzzle - 0.06);
    expect(comp.max.z).toBeLessThan(muzzle + 0.006);
    expect(def.model.sockets.muzzleComp!.parent).toBe(def.model.parts.comp);
    expect(def.model.sockets.muzzleComp!.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(comp.min.z + 0.003);
    expect(def.mods!.ultramagComp!.flip).toBe(COMP.flip);
  });

  it('flips less with the compensator, and the slide still runs its whole cycle in the stacked interval', () => {
    for (const time of [0.01, 0.02, 0.06]) {
      const bare = pose(time).gunR.x;
      const comp = pose(time, 6, -1, 1, ['ultramagComp']).gunR.x;
      expect(comp, String(time)).toBeCloseTo(bare * COMP.flip);
      expect(comp).toBeGreaterThan(0);
    }
    expect(pose(0.08, 6, -1, 1, ['ultramagComp']).parts.slide!.position.z).toBeCloseTo(TRAVEL);
    const interval = moddedDef('ultramag', new Set(['ultramagComp', 'ultramagLam'])).interval;
    pose(interval - 0.002, 6, -1, 1, ['ultramagComp', 'ultramagLam']);
    expect(def.model.parts.slide!.position.z).toBeCloseTo(0);
    expect(position('feedRound').z).toBeCloseTo(FEED[1]);
  });

  it('speeds up slide cycling with Lightened Slide so it finishes cleanly inside the full race-gun interval', () => {
    // At t = 0.145 s the stock slide is still halfway back, while the lightened slide is already closed and ready.
    expect(pose(0.145, 6, -1, 1).parts.slide!.position.z).toBeGreaterThan(TRAVEL * 0.5);
    expect(pose(0.145, 6, -1, 1, ['ultramagSlide']).parts.slide!.position.z).toBeCloseTo(0);
    const raceInterval = moddedDef('ultramag', new Set(['ultramagSlide', 'ultramagTrigger', 'ultramagComp', 'ultramagLam'])).interval;
    expect(pose(raceInterval - 0.002, 6, -1, 1, ['ultramagSlide', 'ultramagTrigger', 'ultramagComp', 'ultramagLam']).parts.slide!.position.z).toBeCloseTo(0);
  });

  it('swaps the upper for the Hyper Mag\'s Twin Tail: a longer, wider, deeper upper, and a much harder kick straight up and back', () => {
    pose(99, 7, -1, 0);
    const hyperBox = new THREE.Box3().setFromObject(def.model.parts.hyperShroud!);
    const stockBox = new THREE.Box3().setFromObject(def.model.parts.slideStd!);
    const stockMuzzle = def.model.sockets.muzzle!.position.z;
    const hyperMuzzle = def.model.sockets.muzzleHyper!.position.z;
    const look = def.mods!.ultramagHyper!;
    // The barrel is 3.9 cm longer, and the jaw under it runs on past the muzzle: an underbite.
    expect(hyperMuzzle).toBeLessThan(stockMuzzle - 0.03);
    expect(hyperBox.min.z).toBeLessThan(hyperMuzzle - 0.02);
    // Chunky: half as wide again as the stock slide, and twice its height side on, the jaw down over the whole frame.
    const size = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
    expect(size(hyperBox).x).toBeGreaterThan(size(stockBox).x * 1.5);
    expect(size(hyperBox).y).toBeGreaterThan(size(stockBox).y * 2);
    expect(hyperBox.min.y).toBeLessThan(-0.035);
    // Its sight line is higher than the stock gun's, and nothing on the block stands over the front sight's blade.
    expect(look.sight![1]).toBeGreaterThan(def.sight![1] + 0.008);
    expect(look.rear![1]).toBeCloseTo(look.sight![1]);
    expect(hyperBox.max.y).toBeLessThan(look.sight![1] + 0.005 * S);
    expect(look.hides).toEqual(['slideStd', 'barrelStd', 'compStd']);
    expect(look.also).toEqual(['slideHyper', 'compHyper', 'canHyper', 'rmrHyper']);
    // The slide is the middle slab's width, inside the jaw's, and the hands are where they were: the grip sockets are the frame's.
    const slideBox = new THREE.Box3().setFromObject(def.model.parts.slideHyper!);
    expect(size(slideBox).x).toBeGreaterThan(size(stockBox).x * 1.4);
    expect(size(slideBox).x).toBeLessThan(size(hyperBox).x);
    expect(def.model.sockets.gripR!.parent).toBe(def.model.root);
    expect(def.model.sockets.gripL!.parent).toBe(def.model.root);

    // A dramatic kick against the stock gun's at the peak, with the slide thrown further: and no roll, no twist.
    const bareKick = pose(0.026, 6, -1, 1);
    const hyperKick = pose(0.026, 6, -1, 1, ['ultramagHyper']);
    expect(hyperKick.gunR.x).toBeGreaterThan(bareKick.gunR.x * 2.2);
    expect(hyperKick.gunP.z).toBeGreaterThan(bareKick.gunP.z * 2);
    for (const time of [0.01, 0.026, 0.08, 0.2]) {
      for (const shots of [1, 2]) {
        const kick = pose(time, 6, -1, shots, ['ultramagHyper']);
        expect(kick.gunR.z, `roll at ${time}`).toBe(0);
        expect(kick.gunR.y, `twist at ${time}`).toBe(0);
      }
    }
    expect(pose(0.08, 6, -1, 1, ['ultramagHyper']).parts.slide!.position.z).toBeGreaterThan(TRAVEL * 1.1);
  });

  it('raises two fins at the Twin Tail\'s back with the sight line down the trench between them', () => {
    dress(['ultramagHyper']);
    const look = def.mods!.ultramagHyper!;
    const slide = def.model.parts.slideHyper!;
    const cast = (from: [number, number, number], dir: [number, number, number]): THREE.Vector3 | null => {
      const hits = new THREE.Raycaster(new THREE.Vector3(...from).multiplyScalar(S), new THREE.Vector3(...dir)).intersectObject(slide, true);
      return hits.length ? hits[0]!.point.clone().divideScalar(S) : null;
    };
    // Authored numbers: the crests are 0.078 high and 0.01 out from the middle, the fins 0.09, the trench's floor 0.069.
    const sightY = look.sight![1] / S;
    // Along the sight line from behind, nothing of the slide is in the way: through the rear sight's notch and down the trench.
    expect(cast([0, sightY, 1], [0, 0, -1])).toBeNull();
    // Either side of it a fin stands over the sight line at the back, and only the crest's height further forward.
    for (const side of [1, -1]) {
      const fin = cast([side, sightY + 0.004, 0.077], [-side, 0, 0])!;
      expect(Math.abs(fin.x), 'fin').toBeGreaterThan(0.009);
      expect(Math.abs(fin.x), 'fin').toBeLessThan(0.013);
      expect(cast([side, sightY + 0.004, 0.03], [-side, 0, 0]), 'no fin over the crest').toBeNull();
      // Down from above: the fin's tip, the crest ahead of it, and the trench's floor between them.
      expect(cast([side * 0.0102, 1, 0.077], [0, -1, 0])!.y).toBeGreaterThan(0.088);
      const crest = cast([side * 0.0102, 1, 0.03], [0, -1, 0])!.y;
      expect(crest).toBeGreaterThan(0.076);
      expect(crest).toBeLessThan(0.079);
    }
    expect(cast([0, 1, 0.03], [0, -1, 0])!.y).toBeLessThan(0.0705);
    // The rear sight sits down in the channel between the fins: its ears under their tips.
    expect(cast([0.006, 1, 0.08], [0, -1, 0])!.y).toBeLessThan(0.0875);
    expect(cast([0.006, 1, 0.08], [0, -1, 0])!.y).toBeGreaterThan(0.085);
    // Four raked cuts in each roof slope: a level ray lands deeper in a cut than on the slope between two.
    for (const side of [1, -1]) {
      const land = Math.abs(cast([side, 0.056, 0.0075], [-side, 0, 0])!.x);
      for (const z of [0.0016, 0.0136, 0.0256, 0.0376]) expect(Math.abs(cast([side, 0.056, z], [-side, 0, 0])!.x), `cut at ${z}`).toBeLessThan(land - 0.0015);
    }
  });

  it('wears its own compensator on the Hyper Mag: a wider ported block in the stock one\'s place, its muzzle at its face', () => {
    pose(99, 7, -1, 0);
    const parts = def.model.parts;
    expect(parts.compStd!.parent).toBe(parts.comp);
    expect(parts.compHyper!.parent).toBe(parts.comp);
    const stock = new THREE.Box3().setFromObject(parts.compStd!);
    const hyper = new THREE.Box3().setFromObject(parts.compHyper!);
    expect(hyper.max.x - hyper.min.x).toBeGreaterThan((stock.max.x - stock.min.x) * 1.5);
    expect(hyper.max.y).toBeLessThan(def.sight![1] - 0.004);
    // The same length as the stock one, so the one muzzle socket is at both faces.
    expect(hyper.min.z).toBeCloseTo(stock.min.z, 2);
    expect(def.model.sockets.muzzleComp!.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(hyper.min.z + 0.003);

    // As the shop's studio and a dropped gun dress it (rest.ts), and so as the hands do: one body at a time.
    const copy = restingModel('ultramag', def).root;
    const shown = (name: string): boolean => {
      let node: THREE.Object3D | null = copy.getObjectByName(name) ?? null;
      expect(node, name).not.toBeNull();
      for (; node; node = node.parent) if (!node.visible) return false;
      return true;
    };
    dressModel(copy, def, new Set(['ultramagComp']));
    expect([shown('compStd'), shown('compHyper'), shown('hyperShroud'), shown('slideStd')]).toEqual([true, false, false, true]);
    dressModel(copy, def, new Set(['ultramagHyper', 'ultramagComp']));
    expect([shown('compStd'), shown('compHyper'), shown('hyperShroud'), shown('slideStd')]).toEqual([false, true, true, false]);
    dressModel(copy, def, new Set(['ultramagHyper']));
    expect([shown('compStd'), shown('compHyper'), shown('hyperShroud'), shown('slideHyper')]).toEqual([false, false, true, true]);
    dressModel(copy, def, new Set(['ultramagComp', 'ultramagSlide']));
    expect([shown('compStd'), shown('compHyper'), shown('hyperShroud'), shown('slideLight')]).toEqual([true, false, false, true]);
  });

  it('cuts the Twin Tail\'s window, bore, ports and slots into the block: every one is open', () => {
    pose(99, 7, -1, 0);
    const hit = (part: string, from: [number, number, number], dir: [number, number, number]): THREE.Vector3 | null => {
      const origin = new THREE.Vector3(...from).multiplyScalar(S);
      const hits = new THREE.Raycaster(origin, new THREE.Vector3(...dir)).intersectObject(def.model.parts[part]!, true);
      return hits.length ? hits[0]!.point.clone().divideScalar(S) : null;
    };
    // Authored numbers, as in the model: the jaw's flank is 0.033 from the middle, the middle slab's 0.03, the rib's 0.013.
    for (const side of [1, -1]) {
      // The jaw's long window is cut right through, on to the frame's flute: nothing of the block behind it. Jaw under it.
      expect(hit('hyperShroud', [side, 0.005, -0.22], [-side, 0, 0]), 'jaw window').toBeNull();
      expect(Math.abs(hit('hyperShroud', [side, -0.02, -0.22], [-side, 0, 0])!.x)).toBeCloseTo(0.033, 3);
      // The slab: its flank, the name plate let 0.8 mm into it, and the two raked ports ahead of that, 5 mm deep.
      expect(Math.abs(hit('hyperShroud', [side, 0.053, -0.25], [-side, 0, 0])!.x)).toBeCloseTo(0.03, 3);
      expect(Math.abs(hit('hyperShroud', [side, 0.037, -0.25], [-side, 0, 0])!.x)).toBeCloseTo(0.0292, 3);
      for (const z of [-0.361, -0.345]) expect(Math.abs(hit('hyperShroud', [side, 0.0375, z], [-side, 0, 0])!.x), `port at ${z}`).toBeCloseTo(0.025, 3);
      // The rib's seven slots, 2.5 mm deep, and its flank between two of them.
      for (let index = 0; index < 7; index++) {
        expect(Math.abs(hit('hyperShroud', [side, 0.065, -0.3026 + index * 0.024], [-side, 0, 0])!.x), `slot ${index}`).toBeCloseTo(0.0105, 3);
      }
      expect(Math.abs(hit('hyperShroud', [side, 0.065, -0.2906], [-side, 0, 0])!.x)).toBeCloseTo(0.013, 3);
    }
    // The bore, from in front: open for 3 cm at least.
    const muzzle = def.model.sockets.muzzleHyper!.position.z / S;
    expect(hit('hyperShroud', [0, 0.0475, -1], [0, 0, 1])!.z).toBeGreaterThan(muzzle + 0.03);
    // The trench runs the whole rib: from above, its floor in the middle and a crest each side.
    expect(hit('hyperShroud', [0, 1, -0.2], [0, -1, 0])!.y).toBeLessThan(0.0705);
    expect(hit('hyperShroud', [0.0102, 1, -0.2], [0, -1, 0])!.y).toBeGreaterThan(0.076);
    // Its compensator (z from the stock muzzle face here: the part moves forward when it is fitted): both chambers open
    // through the top and through each flank, the bore through all three walls, and the chin's two slots right through.
    for (const z of [-0.335 - 0.02375, -0.335 - 0.05425]) {
      expect(hit('compHyper', [0, 1, z], [0, -1, 0])!.y, `top port at ${z}`).toBeLessThan(0.03);
      for (const side of [1, -1]) expect(hit('compHyper', [side, 0.037, z], [-side, 0, 0]), `side port at ${z}`).toBeNull();
    }
    expect(hit('compHyper', [0, 0.0475, -1], [0, 0, 1])).toBeNull();
    expect(hit('compHyper', [0.02, 0.04, -1], [0, 0, 1])!.z).toBeCloseTo(-0.335 - 0.072, 2);
    for (const z of [-0.335 - 0.0425, -0.335 - 0.0585]) expect(hit('compHyper', [1, -0.007, z], [-1, 0, 0]), `chin slot at ${z}`).toBeNull();
    expect(Math.abs(hit('compHyper', [1, -0.007, -0.335 - 0.0505], [-1, 0, 0])!.x)).toBeCloseTo(0.033, 3);
  });

  it('throws the compensator\'s fire from where its ports are (`HYPER_FLASH.jet`: move those numbers with the model)', () => {
    pose(99, 7, -1, 0);
    const jet = HYPER_FLASH.jet;
    const body = new THREE.Box3().setFromObject(def.model.parts.compHyper!);
    const muzzle = def.model.sockets.muzzleComp!.getWorldPosition(new THREE.Vector3());
    // Out of each flank at the block's own half width, and off the top at the deck's height over the bore.
    expect(Math.abs(jet.half - (body.max.x - body.min.x) / 2)).toBeLessThan(0.004);
    expect(Math.abs(jet.deck - (body.max.y - muzzle.y))).toBeLessThan(0.004);
    // Each chamber's distance behind the muzzle point is inside the block, and the two are apart.
    const length = body.max.z - muzzle.z;
    for (const back of jet.back) {
      expect(back).toBeGreaterThan(0.008);
      expect(back).toBeLessThan(length - 0.008);
    }
    expect(Math.abs(jet.back[1] - jet.back[0])).toBeGreaterThan(0.02);
  });

  it('seats the compensator on the Twin Tail\'s muzzle face and the suppressor against its jaw, the laser and light on the jaw', () => {
    const copy = restingModel('ultramag', def).root;
    const box = (name: string) => new THREE.Box3().setFromObject(copy.getObjectByName(name)!);
    const world = (name: string) => copy.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    const sightY = (): number => copy.getObjectByName('hyperShroud')!.localToWorld(new THREE.Vector3(...def.mods!.ultramagHyper!.sight!)).y;
    // The compensator bolts to the middle slab's face (the muzzle socket is 4 mm ahead of it) and sits on the jaw's step.
    dressModel(copy, def, new Set(['ultramagHyper', 'ultramagComp']));
    copy.updateMatrixWorld(true);
    let face = world('muzzleHyper').z + 0.004 * S;
    const comp = box('compHyper');
    expect(comp.max.z).toBeGreaterThan(face - 0.0015);
    expect(comp.max.z).toBeLessThan(face + 0.001);
    expect(comp.max.y).toBeLessThan(sightY() - 0.004);
    expect(world('muzzleComp').z).toBeLessThan(box('hyperShroud').min.z - 0.03);
    // The suppressor is the stock one, further out: its own barrel stub runs back over the jaw's step to the muzzle face, and
    // its body starts ahead of the jaw's nose, a millimetre off it. Nothing of it but the stub and its shoulder over the step.
    dressModel(copy, def, new Set(['ultramagHyper', 'ultramagCan']));
    copy.updateMatrixWorld(true);
    face = world('muzzleHyper').z + 0.004 * S;
    const nose = box('hyperShroud').min.z;
    const stub = box('canHyper');
    expect(stub.max.z).toBeGreaterThan(face - 0.0005);
    expect(stub.max.z).toBeLessThan(face + 0.003);
    const can = copy.getObjectByName('can')!;
    // The resting copy is centred in its holder: across the gun is measured from the block's middle.
    const middle = (box('hyperShroud').max.x + box('hyperShroud').min.x) / 2;
    const down = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(middle + x, 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(can, true).length;
    expect(down(0.015, nose - 0.003), 'its collar ahead of the nose').toBeGreaterThan(0);
    expect(down(0.015, nose + 0.0005), 'nothing of its body over the step').toBe(0);
    expect(down(0, nose + 0.01), 'the barrel stub over the step').toBeGreaterThan(0);
    expect(box('can').max.y).toBeLessThan(sightY() - 0.004);
    expect(world('muzzleCan').z).toBeLessThan(nose - 0.3);
    // The laser hangs under the jaw, inside its width, its beam leaving from the module; the light clamps to the jaw's left flank.
    dressModel(copy, def, new Set(['ultramagLam']));
    copy.updateMatrixWorld(true);
    const restBeam = world('laser').y;
    dressModel(copy, def, new Set(['ultramagHyper', 'ultramagLam', 'ultramagLight']));
    copy.updateMatrixWorld(true);
    const block = box('hyperShroud');
    const lam = box('lam');
    const light = box('light');
    const half = (block.max.x - block.min.x) / 2;
    const centre = (block.max.x + block.min.x) / 2;
    expect(lam.max.x - centre).toBeLessThan(half - 0.008 * S);
    expect(lam.min.x - centre).toBeGreaterThan(-half + 0.008 * S);
    expect(lam.max.y).toBeLessThan(block.min.y + 0.001);
    expect(lam.max.y).toBeGreaterThan(block.min.y - 0.001);
    // The jaw's foot is 8 mm under the dust cover's.
    expect(world('laser').y).toBeCloseTo(restBeam - 0.008 * S, 4);
    expect(light.max.x - centre).toBeLessThan(-half + 0.002);
    expect(light.max.x - centre).toBeGreaterThan(-half - 0.002);
    expect(light.min.y).toBeGreaterThan(block.min.y);
  });

  it('leaves the reflex sight\'s window open from the aimed eye: nothing but its glass and its dot in the way', () => {
    // Across the window, 10 mm wide and 7 mm high around the dot at the built size: the test's materials have no glass.
    const open = (sight: readonly [number, number, number], relief: number, label: string): void => {
      const eye = new THREE.Vector3(sight[0], sight[1], sight[2] + relief);
      for (const [dx, dy] of [[0, 0.002], [0.008, 0.005], [-0.008, 0.005], [0.008, -0.006], [-0.008, -0.006], [0, 0.007]]) {
        const target = new THREE.Vector3(sight[0] + dx!, sight[1] + dy!, sight[2]);
        const ray = new THREE.Raycaster(eye, target.sub(eye).normalize());
        const hits = ray.intersectObject(def.model.root, true).filter(h => (h.object as THREE.Mesh).material === hardMaterial && shown(h.object));
        expect(hits.length, `${label}: ${dx}, ${dy}`).toBe(0);
      }
    };
    const dot = def.mods!.ultramagDot!;
    dress(['ultramagDot']);
    expect(movedSight(def, dot, new Set<ModId>(['ultramagDot']))).toBeUndefined();
    open(dot.sight!, dot.relief!, 'stock');
    dress(['ultramagDot', 'ultramagSlide']);
    open(dot.sight!, dot.relief!, 'lightened slide');
  });

  it('carries the reflex sight on the Twin Tail on a cradle across both crests, and aims by the dot where it then is', () => {
    const fitted = new Set<ModId>(['ultramagHyper', 'ultramagDot']);
    const dot = def.mods!.ultramagDot!;
    const look = def.mods!.ultramagHyper!;
    dress([...fitted]);
    // The Hyper Mag moves the sight's part forward and up, and the aim point is the dot's glow wherever the part goes.
    const sight = movedSight(def, dot, fitted)!;
    expect(sight[1]).toBeGreaterThan(dot.sight![1] + 0.005);
    expect(sight[2]).toBeLessThan(dot.sight![2] - 0.03);
    const glow = new THREE.Box3();
    def.model.parts.rmr!.traverse(node => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && mesh.material !== hardMaterial && mesh.geometry.boundingBox === null) mesh.geometry.computeBoundingBox();
      if (mesh.isMesh && mesh.material !== hardMaterial) {
        const b = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
        // The dot is the one glow a millimetre across: the sight has no other light.
        if (b.max.x - b.min.x < 0.0015) glow.union(b);
      }
    });
    const centre = glow.getCenter(new THREE.Vector3());
    expect(centre.x).toBeCloseTo(sight[0], 4);
    expect(centre.y).toBeCloseTo(sight[1], 4);
    expect(centre.z).toBeCloseTo(sight[2], 3);
    // From the aimed eye the window is open: nothing but its glass and its dot in the way.
    const eye = new THREE.Vector3(sight[0], sight[1], sight[2] + dot.relief!);
    const seen = (target: THREE.Vector3) => new THREE.Raycaster(eye, target.clone().sub(eye).normalize())
      .intersectObject(def.model.root, true).filter(h => (h.object as THREE.Mesh).material === hardMaterial && shown(h.object));
    for (const [dx, dy] of [[0, 0.002], [0.008, 0.005], [-0.008, 0.005], [0.008, -0.006], [-0.008, -0.006], [0, 0.007]]) {
      expect(seen(new THREE.Vector3(sight[0] + dx!, sight[1] + dy!, sight[2])).length, `${dx}, ${dy}`).toBe(0);
    }
    // The dot sits low: just over the fins' tips (0.09 authored), and they stand outside the window, one each side of it.
    const finTop = 0.09 * S;
    expect(sight[1]).toBeGreaterThan(finTop);
    expect(sight[1]).toBeLessThan(finTop + 0.006);
    const toFin = eye.z - 0.086 * S;
    expect((0.01 * S) / toFin).toBeGreaterThan((0.0108 * 1.12 * S) / dot.relief!);
    // The rear sight's ears (0.087) fall under the window's bottom edge (10.5 mm authored under the dot) as the eye sees them.
    const toEars = eye.z - look.rear![2];
    expect(toEars).toBeGreaterThan(0.05);
    expect((sight[1] - 0.087 * S) / toEars).toBeGreaterThan((0.0105 * S) / dot.relief!);
    // The cradle shows only on the Twin Tail, and it seats the sight: its top at the sight's plate, its ears down each roof slope.
    const cradle = new THREE.Box3().setFromObject(def.model.parts.rmrHyper!);
    expect(shown(def.model.parts.rmrHyper!)).toBe(true);
    expect(cradle.max.y).toBeLessThan(sight[1] - 0.012);
    expect(cradle.min.y).toBeLessThan(0.066 * S);
    expect(cradle.max.x - cradle.min.x).toBeGreaterThan(0.034 * S);
    dress(['ultramagDot']);
    expect(shown(def.model.parts.rmrHyper!)).toBe(false);
  });

  it('snaps the slide home: faster at the end of its run than at the start', () => {
    const at = (t: number): number => pose(t).parts.slide!.position.z;
    expect(at(0.200) - at(0.214)).toBeGreaterThan((at(0.126) - at(0.140)) * 2);
  });

  it('drops the old magazine free and brings the new one up with its rounds showing', () => {
    for (const mag of [0, 3]) {
      const [falling, coming] = mag === 0 ? [0.17, 0.36] : [0.2, 0.46];
      const rest = pose(99, 7, -1, 0).parts.mag!.position.y;
      const old = pose(99, mag, falling);
      expect(old.parts.mag!.visible).toBe(true);
      expect(old.parts.mag!.position.y).toBeLessThan(rest - 0.1);
      // The left hand is on its way to the belt by then, not on the old magazine.
      expect(old.left.names.slice(0, old.left.steps)).toEqual(['pouchL']);
      const next = pose(99, mag, coming);
      expect([next.parts.mag!.visible, next.parts.feedRound!.visible]).toEqual([true, true]);
      expect(next.parts.mag!.position.y).toBeLessThan(rest - 0.05);
      expect(pose(99, mag, 0.7).parts.mag!.position.y).toBeCloseTo(rest);
    }
  });

  it('kicks the Hyper Mag\'s heat shutters open with the shot, and they are shut before the next', () => {
    const open = (t: number): number[] => { const p = pose(t, 6, -1, 1, ['ultramagHyper']).parts; return [p.flapR!.rotation.z, p.flapL!.rotation.z]; };
    expect(open(0.06)[0]).toBeGreaterThan(0.6);
    expect(open(0.06)[1]).toBeLessThan(-0.6);
    expect(Math.abs(open(0.45)[0]!)).toBeLessThan(0.01);
  });

  it('resets deterministically and stays within budget', () => {
    pose(0.16);
    const first = position('feedRound');
    pose(0.27, 0);
    pose(0.16);
    expect(position('feedRound').distanceTo(first)).toBeLessThan(1e-9);
    // Everything, every mod's parts with it: hidden until fitted.
    expect(def.model.draws).toBeLessThanOrEqual(58);
    expect(def.model.triangles).toBeLessThan(125000);
    // What is really drawn, as issued and with the Hyper Mag on.
    const drawn = (mods: readonly ModId[]): number => {
      dress(mods);
      let n = 0;
      def.model.root.traverse(node => { if (node instanceof THREE.Mesh && shown(node)) n += (node.geometry.index?.count ?? 0) / 3; });
      return n;
    };
    expect(drawn([])).toBeLessThan(52000);
    expect(drawn(['ultramagHyper'])).toBeLessThan(55000);
    pose(0.16);
    def.model.root.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const positions = node.geometry.getAttribute('position');
      expect(Array.from(positions.array).every(Number.isFinite)).toBe(true);
    });
  });
});
