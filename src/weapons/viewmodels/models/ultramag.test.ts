import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { WEAPONS } from '../../data';
import { COMP, moddedDef } from '../../mods';
import { HYPER_FLASH } from '../../../fx/recipes/muzzle';
import { Anim, type ViewDef } from '../def';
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
    const laser = def.model.sockets[def.mods!.ultramagLam!.laser!]!;
    expect(laser.position.z).toBeLessThan(-0.25);
    expect(laser.position.y).toBeLessThan(def.model.sockets.muzzle!.position.y - 0.05);
    expect(def.model.parts.magExt!.parent).toBe(def.model.parts.mag);
    // The reflex sight rides the slide, so it cycles with it.
    expect(def.model.parts.rmr!.parent).toBe(def.model.parts.slide);
    // Lightened slide, Hyper Mag slide, and Hair Trigger ride inside their moving parent groups.
    expect(def.model.parts.slideLight!.parent).toBe(def.model.parts.slide);
    expect(def.model.parts.slideHyper!.parent).toBe(def.model.parts.slide);
    expect(def.model.parts.triggerRace!.parent).toBe(def.model.parts.trigger);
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

  it('swaps the upper for the Hyper Mag\'s: a longer, wider, deeper block, and a much harder kick straight up and back', () => {
    pose(99, 7, -1, 0);
    const hyperBox = new THREE.Box3().setFromObject(def.model.parts.hyperShroud!);
    const stockBox = new THREE.Box3().setFromObject(def.model.parts.slideStd!);
    const stockMuzzle = def.model.sockets.muzzle!.position.z;
    const hyperMuzzle = def.model.sockets.muzzleHyper!.position.z;
    expect(hyperMuzzle).toBeLessThan(stockMuzzle - 0.05);
    expect(hyperBox.min.z).toBeLessThan(stockMuzzle - 0.05);
    // Chunky: half as wide again as the stock slide, and twice its height side on, its flanks down over the frame.
    const size = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
    expect(size(hyperBox).x).toBeGreaterThan(size(stockBox).x * 1.5);
    expect(size(hyperBox).y).toBeGreaterThan(size(stockBox).y * 2);
    expect(hyperBox.min.y).toBeLessThan(-0.025);
    // Nothing on it stands over the sight line, and the front sight's dot is on it.
    expect(hyperBox.max.y).toBeLessThan(def.mods!.ultramagHyper!.sight![1] + 0.005 * S);
    expect(def.mods!.ultramagHyper!.sight![1]).toBeCloseTo(def.sight![1]);
    expect(def.mods!.ultramagHyper!.hides).toEqual(['slideStd', 'barrelStd', 'compStd']);
    expect(def.mods!.ultramagHyper!.also).toEqual(['slideHyper', 'compHyper']);
    // The Hyper Mag's slide is the block's width, and the hands are where they were: the grip sockets are the frame's.
    const slideBox = new THREE.Box3().setFromObject(def.model.parts.slideHyper!);
    expect(size(slideBox).x).toBeCloseTo(size(hyperBox).x, 2);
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

  it('cuts the Hyper Mag\'s windows, bore and ports right through: every one is open', () => {
    pose(99, 7, -1, 0);
    const hit = (part: string, from: [number, number, number], dir: [number, number, number]): THREE.Vector3 | null => {
      const origin = new THREE.Vector3(...from).multiplyScalar(S);
      const hits = new THREE.Raycaster(origin, new THREE.Vector3(...dir)).intersectObject(def.model.parts[part]!, true);
      return hits.length ? hits[0]!.point.clone().divideScalar(S) : null;
    };
    // Authored numbers, as in the model: the plates' outer face is 0.03 from the middle, the frame's flank 0.0206.
    for (const side of [1, -1]) {
      // The four raked windows over the barrel: the ray passes the plate and lands on the barrel behind it.
      for (let index = 0; index < 4; index++) {
        const at = hit('hyperShroud', [side, 0.0375, -0.138 - index * 0.058], [-side, 0, 0])!;
        expect(Math.abs(at.x), `window ${index}`).toBeLessThan(0.0206);
      }
      // The long one over the frame's flute: nothing of the block behind it.
      expect(hit('hyperShroud', [side, 0.008, -0.22], [-side, 0, 0]), 'flute window').toBeNull();
      // And the plate is there between them.
      expect(Math.abs(hit('hyperShroud', [side, 0.022, -0.22], [-side, 0, 0])!.x)).toBeCloseTo(0.03, 3);
    }
    // The bore, from in front: open for 3 cm at least. And the port under it, down to its back wall.
    const muzzle = def.model.sockets.muzzleHyper!.position.z / S;
    expect(hit('hyperShroud', [0, 0.0475, -1], [0, 0, 1])!.z).toBeGreaterThan(muzzle + 0.03);
    expect(hit('hyperShroud', [0.008, 0.012, -1], [0, 0, 1])!.z).toBeGreaterThan(muzzle + 0.02);
    // Its compensator (z from the stock muzzle face here: the part moves forward when it is fitted): both chambers open
    // through the top and through each flank, and the bore through its front wall.
    for (const z of [-0.335 - 0.024, -0.335 - 0.057]) {
      expect(hit('compHyper', [0, 1, z], [0, -1, 0])!.y, `top port at ${z}`).toBeLessThan(0.03);
      for (const side of [1, -1]) expect(hit('compHyper', [side, 0.037, z], [-side, 0, 0]), `side port at ${z}`).toBeNull();
    }
    expect(hit('compHyper', [0, 0.0475, -1], [0, 0, 1])).toBeNull();
    expect(hit('compHyper', [0.02, 0.04, -1], [0, 0, 1])!.z).toBeCloseTo(-0.335 - 0.08, 2);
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

  it('seats the suppressor and the compensator on the Hyper Mag\'s muzzle face, and the laser and light clear of its skirts', () => {
    const copy = restingModel('ultramag', def).root;
    const box = (name: string) => new THREE.Box3().setFromObject(copy.getObjectByName(name)!);
    for (const [mod, part] of [['ultramagCan', 'can'], ['ultramagComp', 'compHyper']] as const) {
      dressModel(copy, def, new Set(['ultramagHyper', mod]));
      copy.updateMatrixWorld(true);
      const block = box('hyperShroud');
      const fitted = box(part);
      // Its back is at the muzzle face: no gap, and no more of it inside the block than the barrel stub.
      expect(fitted.max.z, mod).toBeGreaterThan(block.min.z - 0.0015);
      expect(fitted.max.z, mod).toBeLessThan(block.min.z + 0.012);
      // Under the sight line, and its muzzle ahead of the block's.
      const socket = copy.getObjectByName(def.mods![mod]!.muzzle!)!.getWorldPosition(new THREE.Vector3());
      const sightY = copy.getObjectByName('hyperShroud')!.localToWorld(new THREE.Vector3(...def.mods!.ultramagHyper!.sight!)).y;
      expect(fitted.max.y, mod).toBeLessThan(sightY - 0.004);
      expect(socket.z, mod).toBeLessThan(block.min.z - 0.06);
    }
    // The laser hangs under the frame between the skirts, and the light clamps outside the left one.
    dressModel(copy, def, new Set(['ultramagHyper', 'ultramagLam', 'ultramagLight']));
    copy.updateMatrixWorld(true);
    const block = box('hyperShroud');
    const lam = box('lam');
    const light = box('light');
    const halfSkirt = (block.max.x - block.min.x) / 2 - 0.0025 * S;
    const centre = (block.max.x + block.min.x) / 2;
    expect(lam.max.x - centre).toBeLessThan(halfSkirt - 0.008 * S);
    expect(lam.min.x - centre).toBeGreaterThan(-halfSkirt + 0.008 * S);
    expect(light.max.x - centre).toBeLessThan(-halfSkirt + 0.002);
    expect(light.max.x - centre).toBeGreaterThan(-halfSkirt - 0.002);
  });

  it('leaves the reflex sight\'s window open from the aimed eye: nothing but its glass and its dot in the way', () => {
    pose(99, 7, -1, 0);
    const dot = def.mods!.ultramagDot!;
    const eye = new THREE.Vector3(dot.sight![0], dot.sight![1], dot.sight![2] + dot.relief!);
    // Across the window, 10 mm wide and 7 mm high around the dot at the built size: the test's materials have no glass.
    for (const [dx, dy] of [[0, 0.002], [0.008, 0.005], [-0.008, 0.005], [0.008, -0.006], [-0.008, -0.006], [0, 0.007]]) {
      const target = new THREE.Vector3(dot.sight![0] + dx, dot.sight![1] + dy, dot.sight![2]);
      const ray = new THREE.Raycaster(eye, target.sub(eye).normalize());
      const hits = ray.intersectObject(def.model.root, true).filter(h => (h.object as THREE.Mesh).material === hardMaterial);
      expect(hits.length, `${dx}, ${dy}`).toBe(0);
    }
  });

  it('resets deterministically and stays within budget', () => {
    pose(0.16);
    const first = position('feedRound');
    pose(0.27, 0);
    pose(0.16);
    expect(position('feedRound').distanceTo(first)).toBeLessThan(1e-9);
    // Includes the baked mod meshes (all hidden until fitted: the Lightened Slide, Hair Trigger, Hyper Mag Rebarrel and its own compensator).
    expect(def.model.draws).toBeLessThanOrEqual(50);
    expect(def.model.triangles).toBeLessThan(70000);
    def.model.root.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const positions = node.geometry.getAttribute('position');
      expect(Array.from(positions.array).every(Number.isFinite)).toBe(true);
    });
  });
});
