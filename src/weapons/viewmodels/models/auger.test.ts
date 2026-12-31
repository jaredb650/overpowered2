/** The AUGER's model (docs/proposals/auger.md sections 5 and 6): the names the gameplay code needs, its size and layout, its budget, and its motion. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { WEAPONS } from '../../data';
import { MODS, MOD_ORDER, moddedDef } from '../../mods';
import type { ModId } from '../../../core/gameplay';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { AUGER_RELOAD, AUGER_SIZE, augerBarrel, augerBolt, augerDef, augerHit } from './auger';
import { LOW, LOW_ROUNDS, PITCH, ROUNDS, loadNames, lowName, roundName } from './augerMag';
import { GEAR_R, LOADS } from './augerParts';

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
  a.magSize = o.mods?.includes('augerTray') ? 20 : 10;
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
    for (const s of ['muzzle', 'eject', 'gripR', 'gripL', 'magHold', 'crankHold']) expect(def.model.sockets[s], s).toBeDefined();
    for (const p of ['barrel', 'spring', 'gear', 'mag', 'follow', 'r0', 'r9', 'r0Tungsten', 'r9Scab', 'crank', 'crankStd', 'crankGeared', 'bolt', 'bipod', 'spades', 'scope', 'reflector', 'monopod', 'trigger']) {
      expect(def.model.parts[p], p).toBeDefined();
    }
    const P = def.model.parts;
    // Both brakes' muzzles ride the barrel, whichever tube is on it.
    for (const m of ['muzzle', 'muzzleBrake']) { expect(def.model.sockets[m]!.parent, m).toBe(P.mouth); expect(P.mouth!.parent).toBe(P.barrel); }
    expect(def.model.sockets.magHold!.parent).toBe(P.mag);
    // The knob's hand socket rides the crank.
    let up: THREE.Object3D | null = def.model.sockets.crankHold!;
    while (up && up !== P.crank) up = up.parent;
    expect(up).toBe(P.crank);
    for (const child of ['r0', 'r9', 'follow', 'r0Tungsten', 'r9Scab']) {
      let o: THREE.Object3D | null = P[child]!;
      while (o && o !== P.mag) o = o.parent;
      expect(o, child).toBe(P.mag);
    }
    expect(P.crankStd!.parent).toBe(P.crank);
    expect(P.crankGeared!.parent).toBe(P.crank);
  });

  it('shows each of its sixteen mods as a part', () => {
    expect(Object.keys(def.mods ?? {}).sort()).toEqual(MOD_ORDER.filter(id => MODS[id].weapon === 'auger').sort());
    const P = def.model.parts;
    for (const [id, look] of Object.entries(def.mods!)) {
      expect(P[look.part], id).toBeDefined();
      for (const also of [look.also ?? []].flat()) expect(P[also], `${id} ${also}`).toBeDefined();
      for (const hides of [look.hides ?? []].flat()) expect(P[hides], `${id} ${hides}`).toBeDefined();
    }
    expect(def.mods!.augerCrank).toMatchObject({ part: 'crankGeared', hides: 'crankStd' });
    expect(def.mods!.augerBipod!.part).toBe('spades');
    // A special load dresses all ten rounds in the tray.
    for (const load of LOADS) {
      const id = `auger${load}` as const;
      const look = def.mods![id]!;
      expect([look.part, ...[look.also ?? []].flat()]).toEqual([...loadNames(load), lowName(load)]);
      loadNames(load).forEach((name, i) => expect(P[name]!.parent).toBe(P[roundName(i)]));
    }
    // The telescope stands where the reflector stood, and goes up to a full picture: no sight point of its own.
    expect(def.mods!.augerScope).toEqual({ part: 'scope', hides: 'reflector' });
    pose({ mods: ['augerScope'] });
    expect(P.scope!.visible && !P.reflector!.visible).toBe(true);
    pose();
    expect(!P.scope!.visible && P.reflector!.visible).toBe(true);
  });
});

describe('the AUGER\'s size and layout', () => {
  it('is 1.79 m long, with more than a third of that barrel ahead of the yoke', () => {
    pose();
    // What is drawn: the parts of mods that are not on are not counted.
    const all = new THREE.Box3();
    def.model.root.traverseVisible(o => { if ((o as THREE.Mesh).isMesh) all.union(new THREE.Box3().setFromObject(o)); });
    const length = all.max.z - all.min.z;
    expect(length).toBeGreaterThan(1.76);
    expect(length).toBeLessThan(1.83);
    expect(AUGER_SIZE.length).toBeCloseTo(length, 1);
    expect(AUGER_SIZE.bare / length).toBeGreaterThan(0.35);
    // The muzzle is the front of everything, on the bore line, and it rides the barrel.
    const muzzle = at('muzzle');
    expect(muzzle.z).toBeCloseTo(all.min.z, 2);
    expect(Math.abs(muzzle.x)).toBeLessThan(1e-6);
  });

  it('has the magazine out of the left flank and the crank and the port on the right', () => {
    pose();
    const mag = box('mag');
    expect(mag.min.x).toBeLessThan(-0.19);
    expect(mag.max.x).toBeLessThan(-0.02);
    const crank = box('crankStd');
    expect(crank.min.x).toBeGreaterThan(0.02);
    expect(crank.max.x).toBeGreaterThan(0.07);
    expect(at('eject').x).toBeGreaterThan(0.03);
    expect(box('bolt').min.x).toBeGreaterThan(0);
    // The crank is behind the grip, the magazine over it.
    expect(crank.min.z).toBeGreaterThan(0.15);
    expect(mag.max.z).toBeGreaterThan(0.05);
    expect(mag.min.z).toBeLessThan(-0.1);
  });

  it('puts both sights on the middle of the gun, over everything between them and the muzzle', () => {
    const sight = def.sight!;
    expect(sight[0]).toBe(0);
    expect(def.rear).toBeUndefined();
    expect(def.scopeEye![0]).toBe(0);
    pose();
    // The aiming mark is drawn on the sight point.
    const glass = box('reflector');
    expect(glass.max.y).toBeGreaterThan(sight[1] + 0.012);
    expect(glass.min.z < sight[2] && glass.max.z > sight[2]).toBe(true);
    for (const p of ['barrel', 'mag', 'bipod']) expect(box(p).max.y, p).toBeLessThan(sight[1] - 0.03);
  });

  it('rakes the grip back about 15 degrees, the right hand with it', () => {
    pose();
    const hand = def.model.sockets.gripR!;
    const down = new THREE.Vector3(1, 0, 0).applyQuaternion(hand.quaternion);
    // The right hand's pinky side runs down the grip: raked back 15 degrees from straight down.
    expect(Math.atan2(down.z, -down.y) * 180 / Math.PI).toBeGreaterThan(13);
    expect(Math.atan2(down.z, -down.y) * 180 / Math.PI).toBeLessThan(17);
  });

  it('stands on a monopod under the butt and a bipod under the nose', () => {
    pose({ charge: 1 });
    const mono = box('monopod');
    const bipod = box('bipod');
    expect(mono.min.y).toBeLessThan(-0.15);
    expect(mono.min.z).toBeGreaterThan(0.24);
    // Braced, the bipod's feet are down about level with the monopod's, either side of the gun.
    expect(bipod.min.y).toBeLessThan(-0.17);
    expect(Math.abs(bipod.min.y - mono.min.y)).toBeLessThan(0.05);
    expect(bipod.max.x - bipod.min.x).toBeGreaterThan(0.25);
    // Folded, it lies forward under the collars, legs together, nothing below the trigger plate.
    pose({ charge: 0 });
    const folded = box('bipod');
    expect(folded.min.y).toBeGreaterThan(-0.07);
    expect(folded.min.z).toBeLessThan(AUGER_SIZE.bipod - 0.16);
    expect(folded.max.x - folded.min.x).toBeLessThan(0.19);
  });
});

describe('the AUGER\'s budget', () => {
  it('is under 150,000 triangles built for all sixteen mods, 65,000 and 36 draws as issued', () => {
    expect(def.model.triangles).toBeLessThan(150000);
    const issued = shown([]);
    expect(issued.triangles).toBeLessThan(65000);
    expect(issued.draws).toBeLessThanOrEqual(36);
    // Every mod at once adds a draw for each round's nose and the parts it brings, no more.
    const all = shown(['augerScope', 'augerBipod', 'augerTungsten', 'augerCrank']);
    expect(all.triangles).toBeLessThan(72000);
    expect(all.draws).toBeLessThanOrEqual(46);
  });

  it('moves the muzzle with the barrel: further out on the long one, back on the cut-down one, further with the tank brake', () => {
    const z = (...mods: ModId[]) => { pose({ mods }); return at(mods.includes('augerBrake') ? 'muzzleBrake' : 'muzzle').z; };
    const plain = z();
    expect(z('augerLong')).toBeLessThan(plain - 0.25);
    expect(z('augerShort')).toBeGreaterThan(plain + 0.3);
    expect(z('augerBrake')).toBeLessThan(plain - 0.04);
    expect(def.mods!.augerBrake!.muzzle).toBe('muzzleBrake');
  });

  it('empties the top deck of the two-deck tray first, then lifts the lower one into its place', () => {
    const mods: ModId[] = ['augerTray'];
    const seen = (mag: number, sinceFire = 99) => {
      const P = pose({ mag, mods, sinceFire }).parts;
      return { top: Array.from({ length: ROUNDS }, (_, i) => P[roundName(i)]!.visible).filter(Boolean).length, low: P[LOW]!.visible && P[LOW_ROUNDS]!.visible, y: P.r0!.position.y };
    };
    expect(seen(20)).toMatchObject({ top: 10, low: true });
    expect(seen(13)).toMatchObject({ top: 3, low: true });
    expect(seen(10)).toMatchObject({ top: 10, low: false });
    expect(seen(4)).toMatchObject({ top: 4, low: false });
    // The shot that empties the top: the lower deck starts down where it was and is up before the next.
    expect(seen(10, 0.05).y).toBeLessThan(seen(10).y - 0.05);
    expect(seen(10, 0.42).y).toBeCloseTo(seen(10).y, 5);
    pose();
    expect(def.model.parts[LOW]!.visible).toBe(false);
  });

  it('has nothing lit on it but the reflector', () => {
    expect(Object.keys(def.model.glows).sort()).toEqual(['lamp', 'mark']);
  });
});

describe('the AUGER\'s shot', () => {
  it('runs the barrel 8.5 cm back inside 0.02 s, holds it, and has it home with a small overshoot', () => {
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
    expect(AUGER_SIZE.barrelKick).toBe(0.085);
    // The muzzle goes with it.
    const home = pose().model!.sockets.muzzle!.getWorldPosition(new THREE.Vector3()).z;
    pose({ sinceFire: 0.03 });
    expect(at('muzzle').z - home).toBeCloseTo(0.085, 5);
  });

  it('squeezes the spring by what the barrel comes back, and spins the wheel by what the rack does while the handle stays', () => {
    expect(pose().parts.spring!.scale.z).toBe(1);
    const P = pose({ sinceFire: 0.03 }).parts;
    // The spring's front end is on the barrel's collar: it moves exactly as far.
    const len = 0.0850 / (1 - P.spring!.scale.z);
    expect(len).toBeGreaterThan(0.18);
    expect(len).toBeLessThan(0.23);
    const shot = pose({ sinceFire: 0.12 }).parts;
    expect(shot.gear!.rotation.x).toBeCloseTo(AUGER_SIZE.boltRun / GEAR_R, 5);
    expect(shot.crank!.rotation.x).toBeCloseTo(0, 9);
  });

  it('steps the tray one round toward the bolt on each shot, and is still before the next', () => {
    const x = (mag: number, sinceFire: number, i: number) => pose({ mag, sinceFire }).parts[roundName(i)]!.position.x;
    expect(x(9, 0.1, 5)).toBeCloseTo(x(10, 99, 5), 6);
    expect(x(9, 0.45, 5) - x(10, 99, 5)).toBeCloseTo(PITCH, 6);
    expect(x(3, 99, 9) - x(10, 99, 9)).toBeCloseTo(PITCH * 7, 6);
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

  it('shows as many rounds in the tray as there are, whatever the load, and as many in the fresh one as the reserve can fill', () => {
    const seen = (o: Pose) => { const P = pose(o).parts; return Array.from({ length: ROUNDS }, (_, i) => P[roundName(i)]!.visible).filter(Boolean).length; };
    for (let mag = 0; mag <= 10; mag++) expect(seen({ mag }), `${mag}`).toBe(mag);
    for (const kind of ['empty', 'mag', 'geared'] as const) {
      const mods: ModId[] = kind === 'geared' ? ['augerCrank'] : [];
      const R = AUGER_RELOAD[kind], mag = kind === 'mag' ? 4 : 0;
      expect(seen({ reload: (R.out + R.clear) / 2, mag, mods })).toBe(mag);
      expect(seen({ reload: (R.clear + R.seated) / 2, mag, mods })).toBe(10);
      expect(seen({ reload: 1, mag, mods })).toBe(10);
      expect(seen({ reload: (R.clear + R.seated) / 2, mag, reserve: 2, mods })).toBe(mag + 2);
      expect(seen({ reload: (R.clear + R.seated) / 2, mag, reserve: 0, mods })).toBe(mag);
    }
    // A special load's nose hangs off its own round, so it goes with it.
    const P = pose({ mag: 1, mods: ['augerTungsten'] }).parts;
    expect(P.r0!.visible).toBe(false);
    expect(P.r9!.visible && P.r9Tungsten!.visible).toBe(true);
    expect(P.r9Scab!.visible).toBe(false);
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
