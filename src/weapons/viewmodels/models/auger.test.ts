/** The AUGER's model (docs/proposals/auger.md sections 5 and 6): the names the gameplay code needs, its size and layout, its budget, and its motion. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { WEAPONS } from '../../data';
import { moddedDef } from '../../mods';
import type { ModId } from '../../../core/gameplay';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { AUGER_RELOAD, AUGER_SIZE, augerBarrel, augerBolt, augerDef, augerHit } from './auger';

let def: ViewDef;
beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    screen: () => material,
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  def = augerDef(new Kit(mats));
});

interface Pose { sinceFire?: number; reload?: number; mag?: number; reserve?: number; charge?: number; draw?: number; aim?: number; mods?: ModId[]; }

function pose(o: Pose = {}): Anim {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.sinceFire = o.sinceFire ?? 99;
  a.reload = o.reload ?? -1;
  a.mag = o.mag ?? 10;
  a.magSize = 10;
  a.reserve = o.reserve ?? 30;
  a.aim = o.aim ?? 0;
  a.charge = o.charge ?? 0;
  a.draw = o.draw ?? 1;
  a.mods = new Set(o.mods ?? []);
  def.model.resetParts();
  a.right.begin(def.right);
  a.left.begin(def.left);
  def.animate(a);
  // As the rig and the shop's studio dress it: only the fitted mods' parts show.
  dressModel(def.model.root, def, a.mods);
  def.model.root.updateMatrixWorld(true);
  return a;
}

/** The box round what is drawn of a part: a hidden mod part (the spades under the feet) is not counted. */
function box(name: string): THREE.Box3 {
  const out = new THREE.Box3();
  const walk = (o: THREE.Object3D) => {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh) out.expandByObject(o);
    for (const c of o.children) walk(c);
  };
  walk(def.model.parts[name]!);
  return out;
}
function at(socket: string): THREE.Vector3 {
  return def.model.sockets[socket]!.getWorldPosition(new THREE.Vector3());
}
/** Triangles and draw calls of what is shown with `mods` fitted, as the shop's studio dresses it. */
function shown(mods: ModId[]): { triangles: number; draws: number } {
  pose();
  dressModel(def.model.root, def, new Set(mods));
  let triangles = 0;
  let draws = 0;
  const walk = (o: THREE.Object3D) => {
    if (!o.visible) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) { triangles += (mesh.geometry.index?.count ?? 0) / 3; draws++; }
    for (const c of o.children) walk(c);
  };
  walk(def.model.root);
  def.model.resetParts();
  return { triangles, draws };
}

describe('the AUGER\'s names', () => {
  it('has every socket and part the gameplay code is promised', () => {
    for (const s of ['muzzle', 'eject', 'gripR', 'gripL', 'magHold', 'crankHold', 'scopeEye']) expect(def.model.sockets[s], s).toBeDefined();
    for (const p of ['barrel', 'mag', 'r0', 'r1', 'tipTungsten', 'tipScab', 'crank', 'crankStd', 'crankGeared', 'bolt', 'bipod', 'spades', 'scope', 'scopeInner', 'rearLeaf', 'frontPost', 'monopod', 'trigger']) {
      expect(def.model.parts[p], p).toBeDefined();
    }
    const P = def.model.parts;
    expect(def.model.sockets.muzzle!.parent).toBe(P.barrel);
    expect(def.model.sockets.magHold!.parent).toBe(P.mag);
    expect(def.model.sockets.scopeEye!.parent).toBe(P.scope);
    // The knob's hand socket rides the crank.
    let up: THREE.Object3D | null = def.model.sockets.crankHold!;
    while (up && up !== P.crank) up = up.parent;
    expect(up).toBe(P.crank);
    for (const child of ['r0', 'r1', 'tipTungsten', 'tipScab']) {
      let o: THREE.Object3D | null = P[child]!;
      while (o && o !== P.mag) o = o.parent;
      expect(o, child).toBe(P.mag);
    }
    expect(P.crankStd!.parent).toBe(P.crank);
    expect(P.crankGeared!.parent).toBe(P.crank);
    expect(P.scopeInner!.parent).toBe(P.scope);
  });

  it('shows each of its five mods as a part', () => {
    expect(Object.keys(def.mods ?? {}).sort()).toEqual(['augerBipod', 'augerCrank', 'augerScab', 'augerScope', 'augerTungsten']);
    const P = def.model.parts;
    for (const [id, look] of Object.entries(def.mods!)) {
      expect(P[look.part], id).toBeDefined();
      for (const also of [look.also ?? []].flat()) expect(P[also], `${id} ${also}`).toBeDefined();
      for (const hides of [look.hides ?? []].flat()) expect(P[hides], `${id} ${hides}`).toBeDefined();
    }
    expect(def.mods!.augerCrank).toMatchObject({ part: 'crankGeared', hides: 'crankStd' });
    expect(def.mods!.augerBipod!.part).toBe('spades');
    expect(def.mods!.augerTungsten!.part).toBe('tipTungsten');
    expect(def.mods!.augerScab!.part).toBe('tipScab');
    // The telescope: an optic (level, no rear sight), its eyepiece masked, its hood hidden once aimed.
    expect(def.mods!.augerScope).toMatchObject({ part: 'scope', inner: 'scopeInner', rear: null, eye: { socket: 'scopeEye' } });
  });
});

describe('the AUGER\'s size and layout', () => {
  it('is 2.05 m long with a third and more of that bare barrel', () => {
    pose();
    const all = new THREE.Box3().setFromObject(def.model.root);
    const length = all.max.z - all.min.z;
    expect(length).toBeGreaterThan(2.05 * 0.97);
    expect(length).toBeLessThan(2.05 * 1.03);
    expect(AUGER_SIZE.length).toBeCloseTo(length, 2);
    expect(AUGER_SIZE.bare / length).toBeGreaterThan(0.35);
    // The muzzle is the front of everything, on the bore line, and it rides the barrel.
    const muzzle = at('muzzle');
    expect(muzzle.z).toBeCloseTo(all.min.z, 3);
    expect(Math.abs(muzzle.x)).toBeLessThan(1e-6);
    // The bipod's clamp is a little over half way back from the muzzle, as on the real gun (0.54).
    expect((AUGER_SIZE.bipod - AUGER_SIZE.muzzle) / length).toBeGreaterThan(0.52);
    expect((AUGER_SIZE.bipod - AUGER_SIZE.muzzle) / length).toBeLessThan(0.57);
  });

  it('carries a plain brake no wider than twice the barrel, with the barrel thinner at the muzzle than at the collar', () => {
    pose();
    const barrel = box('barrel');
    // The brake's collar is the widest thing on the barrel: under 5 cm across.
    expect(barrel.max.x - barrel.min.x).toBeLessThan(0.05);
    expect(barrel.max.x - barrel.min.x).toBeGreaterThan(0.04);
    expect(AUGER_SIZE.brake).toBeGreaterThan(0.1);
    expect(AUGER_SIZE.brake).toBeLessThan(0.13);
  });

  it('has the magazine out of the left flank and the crank and the port on the right', () => {
    pose();
    const mag = box('mag');
    expect(mag.min.x).toBeLessThan(-0.19);
    expect(mag.max.x).toBeLessThan(0);
    const crank = box('crankStd');
    expect(crank.min.x).toBeGreaterThan(0.02);
    expect(crank.max.x).toBeGreaterThan(0.07);
    expect(at('eject').x).toBeGreaterThan(0.03);
    expect(box('bolt').min.x).toBeGreaterThan(0);
    // The crank is behind the grip, the magazine over it.
    expect(crank.min.z).toBeGreaterThan(0.15);
    expect(mag.max.z).toBeGreaterThan(0.06);
    expect(mag.min.z).toBeLessThan(-0.1);
  });

  it('puts the sights left of the bore, level, the leaf behind the ring', () => {
    const sight = def.sight!;
    const rear = def.rear!;
    expect(sight[0]).toBeLessThan(-0.05);
    expect(rear[0]).toBe(sight[0]);
    expect(rear[1]).toBe(sight[1]);
    expect(rear[2] - sight[2]).toBeGreaterThan(0.25);
    pose();
    // The front ring's post ends on the sight point; the leaf's ring is round the rear one.
    const front = box('frontPost');
    expect(front.max.y).toBeGreaterThan(sight[1]);
    expect(Math.abs((front.min.x + front.max.x) / 2 - sight[0])).toBeLessThan(0.001);
    const leaf = box('rearLeaf');
    expect(Math.abs((leaf.min.x + leaf.max.x) / 2 - rear[0])).toBeLessThan(0.001);
    expect(Math.abs((leaf.min.z + leaf.max.z) / 2 - rear[2])).toBeLessThan(0.004);
    // The telescope's eye is on the same flank, lower, behind the leaf.
    const eye = at('scopeEye');
    expect(Math.abs(eye.x - sight[0])).toBeLessThan(0.001);
    expect(eye.y).toBeLessThan(sight[1]);
    expect(eye.z).toBeGreaterThan(rear[2]);
    expect(def.mods!.augerScope!.sight![0]).toBe(sight[0]);
  });

  it('marks a special load with a thin band of its colour on the magazine\'s top lip, and nothing else on the magazine', () => {
    const P = def.model.parts;
    for (const [mod, band, other] of [['augerTungsten', 'bandTungsten', 'bandScab'], ['augerScab', 'bandScab', 'bandTungsten']] as const) {
      expect(P[band]!.parent).toBe(P.mag);
      expect([def.mods![mod]!.also ?? []].flat()).toContain(band);
      pose({ mods: [mod] });
      expect(P[band]!.visible).toBe(true);
      expect(P[other]!.visible).toBe(false);
      // Thin, along the outer end's top edge: under 1 cm wide and deep, on the part of the magazine that is outside the gun.
      const b = box(band);
      const mag = box('mag');
      expect(b.max.x - b.min.x).toBeLessThan(0.035);
      expect(b.max.y - b.min.y).toBeLessThan(0.009);
      expect(b.max.x).toBeLessThan(-0.17);
      expect(b.max.y).toBeGreaterThan(mag.max.y - 0.004);
    }
    pose();
    expect(P.bandTungsten!.visible || P.bandScab!.visible).toBe(false);
    // Every other part a special load shows is a bullet on a round.
    for (const look of [def.mods!.augerTungsten!, def.mods!.augerScab!]) {
      for (const name of [look.part, ...[look.also ?? []].flat()]) {
        if (name.startsWith('band')) continue;
        expect(P[name]!.parent === P.r0 || P[name]!.parent === P.r1, name).toBe(true);
      }
    }
  });

  it('does not draw the eyepiece cone once aimed through the open sights, and does with the telescope fitted', () => {
    const P = def.model.parts;
    expect(P.eyepiece).toBeDefined();
    expect(pose().parts.eyepiece!.visible).toBe(true);
    expect(pose({ aim: 0.5 }).parts.eyepiece!.visible).toBe(true);
    expect(pose({ aim: 0.9 }).parts.eyepiece!.visible).toBe(false);
    expect(pose({ aim: 1 }).parts.eyepiece!.visible).toBe(false);
    expect(pose({ aim: 1, mods: ['augerScope'] }).parts.eyepiece!.visible).toBe(true);
    // It is the cone behind the sight's body, under the open sights' line.
    pose();
    const cone = box('eyepiece');
    expect(cone.max.y).toBeLessThan(def.sight![1]);
    expect(cone.min.z).toBeGreaterThan(def.rear![2] - 0.01);
  });

  it('rakes the grip back about 15 degrees, the right hand with it', () => {
    pose();
    const hand = def.model.sockets.gripR!;
    const down = new THREE.Vector3(1, 0, 0).applyQuaternion(hand.quaternion);
    // The right hand's pinky side runs down the grip: raked back 15 degrees from straight down.
    expect(Math.atan2(down.z, -down.y) * 180 / Math.PI).toBeGreaterThan(13);
    expect(Math.atan2(down.z, -down.y) * 180 / Math.PI).toBeLessThan(17);
  });

  it('folds the ring leaf forward when the telescope is fitted, and stands it again without', () => {
    pose({ mods: ['augerScope'] });
    expect(def.model.parts.rearLeaf!.rotation.x).toBeLessThan(-1);
    pose();
    expect(def.model.parts.rearLeaf!.rotation.x).toBe(0);
  });

  it('stands on a monopod under the butt and a bipod under the sleeve', () => {
    pose({ charge: 1 });
    const mono = box('monopod');
    const bipod = box('bipod');
    expect(mono.min.y).toBeLessThan(-0.17);
    expect(mono.min.z).toBeGreaterThan(0.25);
    // Braced, the bipod's feet are down about level with the monopod's, either side of the gun.
    expect(bipod.min.y).toBeLessThan(-0.17);
    expect(Math.abs(bipod.min.y - mono.min.y)).toBeLessThan(0.05);
    expect(bipod.max.x - bipod.min.x).toBeGreaterThan(0.25);
    // Folded, it lies forward under the collars, legs together, nothing below the trigger plate.
    pose({ charge: 0 });
    const folded = box('bipod');
    expect(folded.min.y).toBeGreaterThan(-0.07);
    expect(folded.min.z).toBeLessThan(AUGER_SIZE.bipod - 0.2);
    expect(folded.max.x - folded.min.x).toBeLessThan(0.19);
  });
});

describe('the AUGER\'s budget', () => {
  it('is under 60,000 triangles built, 40,000 and 22 draws as issued', () => {
    expect(def.model.triangles).toBeLessThan(60000);
    const issued = shown([]);
    expect(issued.triangles).toBeLessThan(40000);
    expect(issued.draws).toBeLessThanOrEqual(22);
    // Every mod at once is still inside the same numbers but for the draws of the parts it adds.
    const all = shown(['augerScope', 'augerBipod', 'augerTungsten', 'augerCrank']);
    expect(all.triangles).toBeLessThan(45000);
    expect(all.draws).toBeLessThanOrEqual(30);
    expect(def.model.draws).toBeLessThanOrEqual(32);
  });

  it('has no glow on it but the telescope\'s reticle', () => {
    expect(Object.keys(def.model.glows)).toEqual(['reticle']);
    // Unlit black: drawn through the eyepiece's mask.
    expect(def.model.glows.reticle!.color.getHex()).toBe(0);
  });
});

describe('the AUGER\'s shot', () => {
  it('runs the barrel 6 cm back inside 0.02 s, holds it, and has it home with a small overshoot', () => {
    expect(augerBarrel(0)).toBe(0);
    expect(augerBarrel(0.02)).toBeCloseTo(1, 5);
    for (let t = 0.02; t <= 0.08; t += 0.005) expect(augerBarrel(t)).toBeCloseTo(1, 5);
    let last = 1;
    for (let t = 0.09; t <= 0.26; t += 0.01) {
      const now = augerBarrel(t);
      expect(now).toBeLessThan(last);
      last = now;
    }
    expect(Math.min(...[0.27, 0.28, 0.29, 0.3].map(augerBarrel))).toBeLessThan(0);
    expect(Math.min(...[0.27, 0.28, 0.29, 0.3].map(augerBarrel))).toBeGreaterThan(-0.08);
    expect(augerBarrel(0.32)).toBe(0);
    const rest = pose().parts.barrel!.position.z;
    expect(pose({ sinceFire: 0.03 }).parts.barrel!.position.z - rest).toBeCloseTo(AUGER_SIZE.barrelKick, 5);
    expect(AUGER_SIZE.barrelKick).toBe(0.06);
    // The muzzle goes with it.
    const home = pose().model!.sockets.muzzle!.getWorldPosition(new THREE.Vector3()).z;
    pose({ sinceFire: 0.03 });
    expect(at('muzzle').z - home).toBeCloseTo(0.06, 5);
  });

  it('runs the bolt back and forward in the window between 0.04 and 0.26 s', () => {
    expect(augerBolt(0.03)).toBe(0);
    expect(augerBolt(0.12)).toBeCloseTo(1, 5);
    expect(augerBolt(0.26)).toBe(0);
    const rest = pose().parts.bolt!.position.z;
    expect(pose({ sinceFire: 0.12 }).parts.bolt!.position.z - rest).toBeCloseTo(AUGER_SIZE.boltRun, 5);
  });

  it('shoves and climbs only: no roll, no twist, and all of it home by 0.5 s and before the next round', () => {
    for (let t = 0; t <= 0.7; t += 0.005) {
      const a = pose({ sinceFire: t });
      expect(Math.abs(a.gunR.y)).toBeLessThan(1e-9);
      expect(Math.abs(a.gunR.z)).toBeLessThan(1e-9);
    }
    expect(augerHit(0.012)).toBeCloseTo(1, 5);
    for (const t of [0.5, WEAPONS.auger.interval, moddedDef('auger', new Set<ModId>(['augerBipod'])).interval]) {
      const a = pose({ sinceFire: Math.max(t, 0.5) });
      expect(a.gunP.length()).toBeLessThan(1e-9);
      expect(a.gunR.length()).toBeLessThan(1e-9);
      expect(augerBarrel(Math.max(t, 0.5))).toBe(0);
      expect(augerBolt(Math.max(t, 0.5))).toBe(0);
    }
    expect(WEAPONS.auger.interval).toBeGreaterThanOrEqual(0.5);
    // The rig's own spring is told the same: straight back and up.
    expect(def.recoil.roll).toBe(0);
    expect(def.recoil.yaw).toBe(0);
  });
});

describe('the AUGER\'s reload', () => {
  const row = WEAPONS.auger;
  const cue = (list: readonly (readonly [number, string])[], id: string) => list.filter(c => c[1] === id).map(c => c[0]);

  it('never rolls or twists the gun, in any of its three reloads', () => {
    for (const [mag, mods] of [[0, []], [4, []], [0, ['augerCrank']], [4, ['augerCrank']]] as const) {
      for (let p = 0; p <= 1.0001; p += 0.005) {
        const a = pose({ reload: Math.min(p, 1), mag, mods: [...mods] });
        expect(Math.abs(a.gunR.y)).toBeLessThan(1e-9);
        expect(Math.abs(a.gunR.z)).toBeLessThan(1e-9);
      }
      // And ends where it began.
      const end = pose({ reload: 1, mag, mods: [...mods] });
      expect(end.gunP.length()).toBeLessThan(1e-6);
      expect(end.gunR.length()).toBeLessThan(1e-6);
    }
  });

  it('takes the magazine out to the left on its sound and seats the new one on its sound, from empty', () => {
    const rest = pose().parts.mag!.position.clone();
    const [out] = cue(row.reloadFoley!, 'harrow2_mag_out');
    const [into] = cue(row.reloadFoley!, 'harrow2_mag_in');
    expect(out).toBe(0.14);
    expect(into).toBe(0.52);
    expect(pose({ reload: AUGER_RELOAD.empty.out, mag: 0 }).parts.mag!.position.x).toBeCloseTo(rest.x, 6);
    expect(pose({ reload: out! + 0.02, mag: 0 }).parts.mag!.position.x).toBeLessThan(rest.x - 0.005);
    // Straight out to the left first, then down: clear of the gun and out of view by `clear`.
    const mid = pose({ reload: 0.21, mag: 0 }).parts.mag!.position;
    expect(mid.x).toBeLessThan(rest.x - 0.12);
    expect(mid.z).toBeCloseTo(rest.z, 6);
    expect(pose({ reload: AUGER_RELOAD.empty.clear, mag: 0 }).parts.mag!.position.y).toBeLessThan(rest.y - 0.3);
    // The fresh one is in within 0.03 of its sound.
    expect(pose({ reload: into! - 0.06, mag: 0 }).parts.mag!.position.x).toBeLessThan(rest.x - 0.02);
    // It goes home with a knock: a few millimetres past its seat, then still.
    const seated = pose({ reload: AUGER_RELOAD.empty.seated, mag: 0 }).parts.mag!.position;
    expect(Math.abs(seated.x - rest.x)).toBeLessThan(0.005);
    expect(seated.y).toBeCloseTo(rest.y, 2);
    expect(pose({ reload: AUGER_RELOAD.empty.seated + 0.08, mag: 0 }).parts.mag!.position.x).toBeCloseTo(rest.x, 6);
    expect(Math.abs(AUGER_RELOAD.empty.seated - into!)).toBeLessThan(0.03);
  });

  it('shows the rounds at the magazine\'s lips by the count, each with its own bullet', () => {
    const seen = (o: Pose) => { const P = pose(o).parts; return [P.r0!.visible, P.r1!.visible]; };
    // In the gun: two while there are two, one with one left, none when it is empty.
    expect(seen({ mag: 10 })).toEqual([true, true]);
    expect(seen({ mag: 2 })).toEqual([true, true]);
    expect(seen({ mag: 1 })).toEqual([true, false]);
    expect(seen({ mag: 0 })).toEqual([false, false]);
    // The magazine going out shows what it has left; the fresh one coming in is full.
    for (const kind of ['empty', 'mag', 'geared'] as const) {
      const mods: ModId[] = kind === 'geared' ? ['augerCrank'] : [];
      const R = AUGER_RELOAD[kind];
      const out = (R.out + R.clear) / 2;
      const into = (R.clear + R.seated) / 2;
      if (kind === 'mag') {
        expect(seen({ reload: out, mag: 1, mods })).toEqual([true, false]);
        expect(seen({ reload: out, mag: 4, mods })).toEqual([true, true]);
        expect(seen({ reload: into, mag: 1, mods })).toEqual([true, true]);
      } else {
        expect(seen({ reload: out, mag: 0, mods })).toEqual([false, false]);
        expect(seen({ reload: into, mag: 0, mods })).toEqual([true, true]);
        expect(seen({ reload: 1, mag: 0, mods })).toEqual([true, true]);
      }
    }
    // Each bullet hangs off its own round, so hiding a round takes its bullet with it, whatever the load.
    const P = def.model.parts;
    for (const tip of ['tipStd', 'tipTungsten', 'tipScab']) {
      expect(P[tip]!.parent, tip).toBe(P.r0);
      expect(P[`${tip}1`]!.parent, `${tip}1`).toBe(P.r1);
    }
    for (const [mod, tip] of [['augerTungsten', 'tipTungsten'], ['augerScab', 'tipScab']] as const) {
      const one = pose({ mag: 1, mods: [mod] }).parts;
      expect(one.r1!.visible).toBe(false);
      expect(one[tip]!.visible).toBe(true);
      expect(one.tipStd!.visible).toBe(false);
      const two = pose({ mag: 2, mods: [mod] }).parts;
      expect(two[`${tip}1`]!.visible).toBe(true);
      expect(two.tipStd1!.visible).toBe(false);
    }
    const plain = pose({ mag: 2 }).parts;
    expect(plain.tipStd!.visible && plain.tipStd1!.visible).toBe(true);
    expect(plain.tipTungsten!.visible || plain.tipTungsten1!.visible || plain.tipScab!.visible || plain.tipScab1!.visible).toBe(false);
    // A fresh magazine holds what the reserve can fill: one round shows when one is all there is, none when there is none.
    const mid = (AUGER_RELOAD.empty.clear + AUGER_RELOAD.empty.seated) / 2;
    expect(seen({ reload: mid, mag: 0, reserve: 30 })).toEqual([true, true]);
    expect(seen({ reload: mid, mag: 0, reserve: 2 })).toEqual([true, true]);
    expect(seen({ reload: mid, mag: 0, reserve: 1 })).toEqual([true, false]);
    expect(seen({ reload: mid, mag: 0, reserve: 0 })).toEqual([false, false]);
    const tac = (AUGER_RELOAD.mag.clear + AUGER_RELOAD.mag.seated) / 2;
    expect(seen({ reload: tac, mag: 1, reserve: 0 })).toEqual([true, false]);
    expect(seen({ reload: tac, mag: 1, reserve: 1 })).toEqual([true, true]);
  });

  it('works the crank three times on the three clicks, the bolt coming back a third each stroke, and lets it go on the slap', () => {
    const clicks = cue(row.reloadFoley!, 'fire_select');
    const [slap] = cue(row.reloadFoley!, 'harrow2_bolt_slap');
    expect(clicks).toEqual([0.66, 0.74, 0.82]);
    expect(AUGER_RELOAD.empty.strokes.length).toBe(3);
    const rest = pose().parts.bolt!.position.z;
    AUGER_RELOAD.empty.strokes.forEach(([s0, s1], i) => {
      // Each click falls inside its stroke, with the crank well up.
      expect(clicks[i]).toBeGreaterThan(s0);
      expect(clicks[i]).toBeLessThan(s1);
      const up = pose({ reload: clicks[i]!, mag: 0 });
      expect(up.parts.crank!.rotation.x).toBeGreaterThan(0.6);
      // The knob's frame is turned back by the same angle, so the hand keeps its wrist.
      expect(up.parts.crankGrip!.rotation.x).toBeCloseTo(-up.parts.crank!.rotation.x, 9);
      // Down again between strokes, the bolt a third further back each time.
      const down = pose({ reload: s1 + 0.005, mag: 0 });
      expect(down.parts.crank!.rotation.x).toBeCloseTo(0, 5);
      expect(down.parts.bolt!.position.z - rest).toBeCloseTo(AUGER_SIZE.boltRun * (i + 1) / 3, 4);
    });
    // The right hand is on the knob through the strokes and back on the grip at the end.
    const working = pose({ reload: 0.75, mag: 0 }).right;
    expect(working.names.slice(0, working.steps)).toContain('crankHold');
    expect(working.weights[working.names.indexOf('crankHold')]).toBeCloseTo(1, 5);
    const done = pose({ reload: 1, mag: 0 }).right;
    expect(done.names[done.steps - 1]).toBe('gripR');
    expect(done.weights[done.steps - 1]).toBeCloseTo(1, 5);
    // The bolt runs home round the slap.
    expect(slap).toBe(0.9);
    expect(pose({ reload: AUGER_RELOAD.empty.release[0], mag: 0 }).parts.bolt!.position.z - rest).toBeCloseTo(AUGER_SIZE.boltRun, 4);
    expect(pose({ reload: slap! + 0.02, mag: 0 }).parts.bolt!.position.z - rest).toBeLessThan(0.002);
    // The left hand has the magazine, then is back under the gun before the crank is worked.
    const left = pose({ reload: 0.2, mag: 0 }).left;
    expect(left.names[0]).toBe('magHold');
    expect(left.weights[0]).toBeCloseTo(1, 5);
    const back = pose({ reload: AUGER_RELOAD.empty.leftHome, mag: 0 }).left;
    expect(back.names[back.steps - 1]).toBe('gripL');
    expect(back.weights[back.steps - 1]).toBeCloseTo(1, 5);
    expect(AUGER_RELOAD.empty.leftHome).toBeLessThanOrEqual(AUGER_RELOAD.empty.strokes[0][0]);
  });

  it('changes the magazine only when a round is still chambered: no crank, the right hand never leaves the grip', () => {
    const tac = row.tacticalReload!;
    expect(tac.scale * row.reloadTime).toBeCloseTo(1.87, 2);
    const [out] = cue(tac.foley!, 'harrow2_mag_out');
    const [into] = cue(tac.foley!, 'harrow2_mag_in');
    const rest = pose().parts.mag!.position.clone();
    expect(pose({ reload: out! - 0.02, mag: 4 }).parts.mag!.position.x).toBeCloseTo(rest.x, 6);
    expect(pose({ reload: out! + 0.04, mag: 4 }).parts.mag!.position.x).toBeLessThan(rest.x - 0.005);
    expect(Math.abs(AUGER_RELOAD.mag.seated - into!)).toBeLessThan(0.03);
    expect(Math.abs(pose({ reload: AUGER_RELOAD.mag.seated, mag: 4 }).parts.mag!.position.x - rest.x)).toBeLessThan(0.005);
    for (let p = 0; p <= 1; p += 0.01) {
      const a = pose({ reload: p, mag: 4 });
      expect(a.parts.crank!.rotation.x).toBe(0);
      expect(a.right.steps).toBe(0);
      expect(a.parts.bolt!.position.z).toBeCloseTo(pose().parts.bolt!.position.z, 9);
    }
  });

  it('works the geared crank once, on its one click, in a 2.0 s reload', () => {
    const geared = moddedDef('auger', new Set<ModId>(['augerCrank']));
    expect(geared.reloadTime).toBe(2);
    const clicks = cue(geared.reloadFoley!, 'fire_select');
    const [out] = cue(geared.reloadFoley!, 'harrow2_mag_out');
    const [into] = cue(geared.reloadFoley!, 'harrow2_mag_in');
    expect(clicks.length).toBe(1);
    expect(AUGER_RELOAD.geared.strokes.length).toBe(1);
    const [s0, s1] = AUGER_RELOAD.geared.strokes[0];
    expect(clicks[0]).toBeGreaterThan(s0);
    expect(clicks[0]).toBeLessThan(s1);
    const mods: ModId[] = ['augerCrank'];
    const rest = pose({ mods }).parts.mag!.position.x;
    expect(pose({ reload: out! - 0.02, mag: 0, mods }).parts.mag!.position.x).toBeCloseTo(rest, 6);
    expect(pose({ reload: out! + 0.04, mag: 0, mods }).parts.mag!.position.x).toBeLessThan(rest - 0.005);
    expect(Math.abs(AUGER_RELOAD.geared.seated - into!)).toBeLessThan(0.03);
    expect(pose({ reload: clicks[0]!, mag: 0, mods }).parts.crank!.rotation.x).toBeGreaterThan(0.6);
    // One stroke draws the whole bolt.
    const bolt = pose({ mods }).parts.bolt!.position.z;
    expect(pose({ reload: s1 + 0.005, mag: 0, mods }).parts.bolt!.position.z - bolt).toBeCloseTo(AUGER_SIZE.boltRun, 4);
    // Its knob is further out along the longer arm, and the hand's frame goes with it.
    const std = pose().parts.crankGrip!.position.z;
    expect(pose({ mods }).parts.crankGrip!.position.z).toBeLessThan(std - 0.02);
    // With a round chambered it is the same magazine-only reload, the same length.
    expect(geared.tacticalReload!.scale * geared.reloadTime).toBeCloseTo(1.87, 2);
  });

  it('comes up straight on the draw, the muzzle last', () => {
    const a = pose({ draw: 0.2 });
    expect(a.gunP.y).toBeLessThan(0);
    expect(a.gunR.x).toBeLessThan(0);
    expect(a.gunR.y).toBe(0);
    expect(a.gunR.z).toBe(0);
    expect(row.drawTime).toBe(0.4);
  });
});
