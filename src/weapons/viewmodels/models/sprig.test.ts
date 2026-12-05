import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { WEAPONS } from '../../data';
import { MODS } from '../../mods';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { SPRIG_VIEW, sprigDef, sprigSlide } from './sprig';

let def: ViewDef;

beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material,
    glass: material,
    decal: material,
    decalRegions: {},
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  def = sprigDef(new Kit(mats));
});

interface Pose { time?: number; mag?: number; reload?: number; fromEmpty?: boolean; shots?: number; frenzy?: number; draw?: number; aim?: number; mods?: readonly ModId[]; twin?: boolean }

/** Runs the clip once on a fresh state and returns it. */
function pose(o: Pose = {}): Anim {
  const a = new Anim();
  a.mods = new Set(o.mods ?? []);
  a.model = def.model;
  a.parts = def.model.parts;
  a.mag = o.mag ?? 12;
  a.magSize = WEAPONS.sprig.magSize;
  a.sinceFire = o.time ?? 99;
  a.shots = o.shots ?? (o.time === undefined ? 0 : 1);
  a.reload = o.reload ?? -1;
  a.reloadFromEmpty = o.fromEmpty ?? false;
  a.frenzy = o.frenzy ?? 0;
  a.draw = o.draw ?? 1;
  a.aim = o.aim ?? 0;
  def.model.resetParts();
  a.right.begin(o.twin ? null : def.right);
  a.left.begin(def.left);
  def.animate(a);
  def.model.root.updateMatrixWorld(true);
  return a;
}

/** Whether a mesh and every part above it is shown. */
function shown(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

/** The gun at rest wearing `mods`, and the box round everything it shows. */
function dressed(mods: readonly ModId[] = []): { box: THREE.Box3; triangles: number; draws: number } {
  pose({ mods });
  dressModel(def.model.root, def, new Set(mods));
  def.model.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  let triangles = 0;
  let draws = 0;
  def.model.root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !shown(mesh)) return;
    draws++;
    triangles += (mesh.geometry.index?.count ?? 0) / 3;
    const at = mesh.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) box.expandByPoint(point.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld));
  });
  return { box, triangles, draws };
}

/** The box round one part's own meshes, in the gun's frame, with the model as it stands. */
function partBox(name: string): THREE.Box3 {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  def.model.parts[name]!.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !shown(mesh)) return;
    const at = mesh.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) box.expandByPoint(point.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld));
  });
  return box;
}

const within = (value: number, want: number, share = 0.03) => expect(Math.abs(value - want) / want, `${value} against ${want}`).toBeLessThanOrEqual(share);

describe('Sprig viewmodel', () => {
  it('has every name the rig and the gameplay code ask for', () => {
    for (const socket of ['muzzle', 'muzzleComp', 'muzzleCan', 'eject', 'gripR', 'gripL', 'magHold', 'magHoldExt', 'slideRackHold', 'laser', 'shieldGripL']) {
      expect(def.model.sockets[socket], socket).toBeDefined();
    }
    for (const part of [
      'slide', 'barrel', 'trigger', 'triggerBlade', 'slideStop', 'magRelease', 'takedown', 'mag', 'magStd', 'magExt', 'sear',
      'can', 'comp', 'dot', 'lam', 'light', 'magwell', 'shield',
    ]) expect(def.model.parts[part], part).toBeDefined();
    // The sockets ride the parts that carry them.
    expect(def.model.sockets.magHold!.parent).toBe(def.model.parts.mag);
    expect(def.model.sockets.magHoldExt!.parent).toBe(def.model.parts.mag);
    expect(def.model.sockets.slideRackHold!.parent).toBe(def.model.parts.slide);
    expect(def.model.sockets.laser!.parent).toBe(def.model.parts.lam);
    expect(def.model.parts.sear!.parent).toBe(def.model.parts.slide);
    expect(def.model.parts.magStd!.parent).toBe(def.model.parts.mag);
    expect(def.model.parts.magExt!.parent).toBe(def.model.parts.mag);
  });

  it('shows something for every SPRIG mod but akimbo, which is the twin', () => {
    const mine = (Object.keys(MODS) as ModId[]).filter(id => MODS[id].weapon === 'sprig');
    expect(mine.length).toBe(13);
    for (const id of mine) {
      if (id === 'sprigAkimbo') continue;
      const look = def.mods?.[id];
      expect(look, id).toBeDefined();
      expect(def.model.parts[look!.part], `${id}: ${look!.part}`).toBeDefined();
    }
    expect(def.mods!.sprigMag).toMatchObject({ part: 'magExt', hides: 'magStd' });
    expect(def.mods!.sprigCan).toMatchObject({ part: 'can', muzzle: 'muzzleCan' });
    expect(def.mods!.sprigComp).toMatchObject({ part: 'comp', muzzle: 'muzzleComp', flip: 0.65 });
    expect(def.mods!.sprigLam).toMatchObject({ part: 'lam', laser: 'laser' });
    expect(def.mods!.sprigSear).toMatchObject({ part: 'sear' });
    // The shield comes before the reflex sight, so its stance is the one the rig takes with both fitted.
    const order = Object.keys(def.mods!);
    expect(order.indexOf('sprigShield')).toBeLessThan(order.indexOf('sprigDot'));
  });

  it('is the real pistol at 1.18 of its size, within 3%', () => {
    const { box } = dressed();
    // Overall, muzzle to the heel of the grip: 202 mm. Sights to the magazine's floor: 139 mm.
    within(box.max.z - box.min.z, 0.238);
    within(box.max.y - box.min.y, 0.164);
    // 32 mm overall, across the grip's panels.
    within(box.max.x - box.min.x, 0.038);
    const slide = partBox('slide');
    within(slide.max.z - slide.min.z, 0.219);
    within(slide.max.x - slide.min.x, 0.03);
    const barrel = partBox('barrel');
    within(barrel.max.z - barrel.min.z, 0.135);
    // Sight radius 165 mm.
    within(def.rear![2] - def.sight![2], 0.195);
    // Sights level: the front dot sits in the rear notch on the eye line.
    expect(def.sight![1]).toBeCloseTo(def.rear![1]);
    expect(def.sight![0]).toBe(0);
  });

  it('stands the 33-round magazine well out of the grip', () => {
    const plain = dressed().box.min.y;
    const long = dressed(['sprigMag']).box.min.y;
    // Factory 33-round stick magazine (~115 mm along the rake, perpendicular floorplate): ~0.126 m lower than the 17-round floor.
    expect(plain - long).toBeGreaterThan(0.115);
    expect(plain - long).toBeLessThan(0.14);
  });

  it('keeps inside its triangle and draw budgets', () => {
    expect(def.model.triangles).toBeLessThanOrEqual(30000);
    const issued = dressed();
    expect(issued.triangles).toBeLessThanOrEqual(16000);
    expect(issued.draws).toBeLessThanOrEqual(14);
  });

  it('puts the Auto Sear in place of the cover plate, proud of the rear face', () => {
    dressed();
    expect(shown(def.model.parts.coverPlate!)).toBe(true);
    expect(shown(def.model.parts.sear!)).toBe(false);
    const bare = partBox('slide').max.z;
    dressed(['sprigSear']);
    expect(shown(def.model.parts.coverPlate!)).toBe(false);
    expect(shown(def.model.parts.sear!)).toBe(true);
    expect(partBox('slide').max.z - bare).toBeGreaterThan(0.01);
    dressed();
  });

  it('runs the slide its whole travel and home inside 42 ms of every shot', () => {
    const v = SPRIG_VIEW;
    expect(v.travel).toBeCloseTo(0.052);
    expect(pose({ time: 0 }).parts.slide!.position.z).toBeCloseTo(0);
    expect(pose({ time: 0.012 }).parts.slide!.position.z).toBeGreaterThanOrEqual(v.travel * 0.9);
    expect(pose({ time: 0.01 }).parts.slide!.position.z).toBeCloseTo(v.travel);
    expect(pose({ time: 0.025 }).parts.slide!.position.z).toBeGreaterThan(0.01);
    expect(pose({ time: 0.042 }).parts.slide!.position.z).toBe(0);
    expect(pose().parts.slide!.position.z).toBe(0);
    // A whole stroke fits between two rounds at 1,200 a minute, and between two pulls of the finger.
    expect(v.home).toBeLessThan(0.05);
    expect(v.home).toBeLessThan(WEAPONS.sprig.interval);
  });

  it('leaves the barrel on the frame: bare, back a little and tipped while the slide is away', () => {
    const rest = pose();
    const z = rest.parts.barrel!.position.z;
    const blade = rest.parts.triggerBlade!.position.z;
    expect(rest.parts.barrel!.rotation.x).toBe(0);
    const back = pose({ time: 0.012 });
    expect(back.parts.barrel!.position.z - z).toBeLessThan(0.006);
    expect(back.parts.barrel!.position.z - z).toBeGreaterThan(0.002);
    expect(back.parts.barrel!.rotation.x).toBeGreaterThan(0.02);
    expect(back.parts.barrel!.rotation.x).toBeLessThan(0.05);
    // The trigger and its blade press with the shot and have reset before the next pull.
    expect(back.parts.trigger!.rotation.x).toBeLessThan(-0.2);
    expect(back.parts.triggerBlade!.position.z).toBeGreaterThan(blade);
    expect(pose({ time: 0.1 }).parts.trigger!.rotation.x).toBeCloseTo(0);
  });

  it('locks the slide open on an empty magazine, through a draw too', () => {
    const v = SPRIG_VIEW;
    for (const time of [0.03, 0.2, 5]) expect(pose({ time, mag: 0 }).parts.slide!.position.z, String(time)).toBeCloseTo(v.lock);
    // It runs to full travel first, then settles on the stop.
    expect(pose({ time: 0.011, mag: 0 }).parts.slide!.position.z).toBeCloseTo(v.travel);
    expect(pose({ mag: 0 }).parts.slide!.position.z).toBeCloseTo(v.lock);
    expect(pose({ mag: 0, draw: 0.3 }).parts.slide!.position.z).toBeCloseTo(v.lock);
    const up = pose({ mag: 0 }).parts.slideStop!.position.y;
    expect(up - pose().parts.slideStop!.position.y).toBeCloseTo(0.0018);
    expect(pose({ mag: 0 }).parts.feedRound!.visible).toBe(false);
  });

  it('reloads from empty in order: magazine out, magazine in, the left hand racks the slide', () => {
    const v = SPRIG_VIEW;
    const at = (reload: number) => pose({ mag: 0, reload, fromEmpty: true });
    const seated = pose().parts.mag!.position.clone();
    // Locked open until the hand pulls it; the slide stop is never pressed down by a thumb.
    for (const p of [0, 0.2, 0.5, 0.7]) expect(at(p).parts.slide!.position.z, String(p)).toBeCloseTo(v.lock);
    // The magazine is well clear by 0.22, on its way up at 0.3, and seated from 0.5 (the seat sound).
    expect(seated.y - at(0.2).parts.mag!.position.y).toBeGreaterThan(0.15);
    expect(seated.y - at(0.3).parts.mag!.position.y).toBeGreaterThan(0.05);
    expect(seated.y - at(0.45).parts.mag!.position.y).toBeGreaterThan(0.005);
    for (const p of [0.5, 0.6, 0.9]) expect(at(p).parts.mag!.position.distanceTo(seated), String(p)).toBeLessThan(1e-9);
    // The hand pulls it the last of the way from 0.74, has it on its stop at 0.764 and lets go; it runs forward from 0.776 and
    // is home at 0.80, where the recording's slam lands.
    expect(at(0.75).parts.slide!.position.z).toBeGreaterThan(v.lock);
    expect(at(0.764).parts.slide!.position.z).toBeCloseTo(v.travel);
    expect(at(0.776).parts.slide!.position.z).toBeCloseTo(v.travel);
    expect(at(0.79).parts.slide!.position.z).toBeLessThan(v.travel);
    expect(at(0.79).parts.slide!.position.z).toBeGreaterThan(0.005);
    expect(at(0.8).parts.slide!.position.z).toBeCloseTo(0);
    expect(at(0.9).parts.slide!.position.z).toBe(0);
    // The slam nods the gun down; the pull before it had rocked it back.
    expect(at(0.8).gunR.x).toBeLessThan(at(0.785).gunR.x - 0.04);
    expect(at(0.76).gunP.z).toBeGreaterThan(at(0.69).gunP.z + 0.008);
    // The left hand is sent to the slide's rear grooves for it, and back to the grip at the end.
    const reach = at(0.7).left;
    expect(reach.names.slice(0, reach.steps)).toContain('slideRackHold');
    const home = at(0.995).left;
    expect(home.names[home.steps - 1]).toBe('gripL');
    expect(home.weights[home.steps - 1]).toBeGreaterThan(0.99);
  });

  it('swaps the magazine with a round in the chamber and never moves the slide', () => {
    const seated = pose().parts.mag!.position.clone();
    for (let p = 0; p <= 1; p += 0.02) expect(pose({ mag: 5, reload: p }).parts.slide!.position.z, String(p)).toBe(0);
    expect(seated.y - pose({ mag: 5, reload: 0.25 }).parts.mag!.position.y).toBeGreaterThan(0.15);
    expect(seated.y - pose({ mag: 5, reload: 0.55 }).parts.mag!.position.y).toBeGreaterThan(0.005);
    for (const p of [0.63, 0.8, 0.99]) expect(pose({ mag: 5, reload: p }).parts.mag!.position.distanceTo(seated), String(p)).toBeLessThan(1e-9);
  });

  it('never rolls the gun, and only yaws it for the empty-reload rack or full-auto spasm', () => {
    const check = (a: Anim, label: string, yaw = false) => {
      expect(a.gunR.z, label).toBe(0);
      if (!yaw) expect(a.gunR.y, label).toBe(0);
    };
    for (let t = 0; t <= 0.3; t += 0.004) check(pose({ time: t }), `shot ${t}`);
    for (let p = 0; p <= 1; p += 0.01) {
      const er = pose({ mag: 0, reload: p, fromEmpty: true });
      check(er, `empty reload ${p}`, true);
      expect(er.gunR.y, `empty reload ${p}`).toBeGreaterThanOrEqual(0);
      expect(er.gunR.y, `empty reload ${p}`).toBeLessThanOrEqual(0.65);
      check(pose({ mag: 5, reload: p }), `swap ${p}`);
      check(pose({ draw: p }), `draw ${p}`);
    }
    // A 17-round burst at full frenzy, both the gun in the right hand and its akimbo twin.
    let yawed = 0;
    for (let shots = 1; shots <= 17; shots++) {
      for (let t = 0; t < 0.05; t += 0.004) {
        for (const twin of [false, true]) {
          const a = pose({ time: t, shots, frenzy: 1, twin });
          check(a, `burst ${shots} ${t}`, true);
          yawed = Math.max(yawed, Math.abs(a.gunR.y));
          expect(Math.abs(a.gunR.y)).toBeLessThanOrEqual(0.035 + 1e-9);
        }
      }
    }
    expect(yawed).toBeGreaterThan(0.02);
  });

  it('thrashes in full auto by the round number alone, so a clip repeats', () => {
    const one = pose({ time: 0.02, shots: 7, frenzy: 1 });
    const two = pose({ time: 0.02, shots: 7, frenzy: 1 });
    expect(two.gunP.toArray()).toEqual(one.gunP.toArray());
    expect(two.gunR.toArray()).toEqual(one.gunR.toArray());
    expect(two.left.nudge.toArray()).toEqual(one.left.nudge.toArray());
    // The next round throws it somewhere else, and the akimbo twin never moves with the right-hand gun.
    const next = pose({ time: 0.02, shots: 8, frenzy: 1 });
    expect(next.gunP.distanceTo(one.gunP)).toBeGreaterThan(0.0005);
    const twin = pose({ time: 0.02, shots: 7, frenzy: 1, twin: true });
    expect(twin.gunP.distanceTo(one.gunP)).toBeGreaterThan(0.0005);
    // Sideways up to 6 mm, up or down up to 5 mm (on top of the 2 cm ride), back up to 10 mm and the shot's own shove.
    for (let shots = 1; shots <= 33; shots++) {
      const a = pose({ time: 0.03, shots, frenzy: 1 });
      expect(Math.abs(a.gunP.x)).toBeLessThanOrEqual(0.006 + 1e-9);
      expect(Math.abs(a.gunP.y - 0.02)).toBeLessThanOrEqual(0.005 + 1e-9);
      expect(a.gunP.z).toBeGreaterThan(0.003);
      expect(a.gunP.z).toBeLessThan(0.022);
    }
    // Aimed, all of it is halved. No frenzy, no spasm: semi mode is the plain shot.
    const aimed = pose({ time: 0.03, shots: 7, frenzy: 1, aim: 1 });
    const hip = pose({ time: 0.03, shots: 7, frenzy: 1 });
    expect(aimed.gunR.y).toBeCloseTo(hip.gunR.y / 2);
    expect(aimed.gunP.x).toBeCloseTo(hip.gunP.x / 2);
    const semi = pose({ time: 0.03, shots: 7 });
    expect(semi.gunP.x).toBe(0);
    expect(semi.gunP.y).toBe(0);
    expect(semi.left.nudge.length()).toBe(0);
  });

  it('never quite shuts the slide between rounds in full auto, then shuts it', () => {
    const v = SPRIG_VIEW;
    let least = Infinity;
    let most = 0;
    for (let shots = 2; shots <= 17; shots++) {
      for (let t = 0; t < v.interval; t += 0.002) {
        const z = pose({ time: t, shots, frenzy: 0.6 }).parts.slide!.position.z;
        least = Math.min(least, z);
        most = Math.max(most, z);
      }
    }
    expect(least).toBeCloseTo(v.travel * v.floor);
    expect(most).toBeGreaterThan(v.travel * 0.9);
    expect(pose({ time: 0.09, shots: 17, frenzy: 0.6 }).parts.slide!.position.z).toBe(0);
    // The last round of the magazine still locks it open.
    expect(pose({ time: 0.2, shots: 17, frenzy: 1, mag: 0 }).parts.slide!.position.z).toBeCloseTo(v.lock);
    expect(sprigSlide(pose({ time: 0.01, shots: 3, frenzy: 1 }))).toBeGreaterThan(v.travel * 0.85);
  });

  it('holds the muzzle down with the compensator and flips it back level by 0.14 s', () => {
    const plain = pose({ time: 0.018 });
    expect(plain.gunR.x).toBeCloseTo(0.06);
    expect(pose({ time: 0.018, mods: ['sprigComp'] }).gunR.x).toBeCloseTo(0.06 * 0.65);
    expect(pose({ time: 0.14 }).gunR.x).toBe(0);
    expect(pose({ time: 0.2 }).gunP.z).toBe(0);
  });

  it('holds the pistol one-handed at a 45-degree gangsta cant when the Auto Sear is fitted', () => {
    const hip = pose({ mods: ['sprigSear'] });
    expect(hip.gunR.z).toBeCloseTo(Math.PI / 4);
    expect(hip.left.base).toBeNull();
    // Aimed: keeps the 45-degree cant and compensates gunP so the sight stays centered on the eye line.
    const aimed = pose({ mods: ['sprigSear'], aim: 1 });
    expect(aimed.gunR.z).toBeCloseTo(Math.PI / 4);
    expect(aimed.left.base).toBeNull();
    expect(aimed.gunP.x).toBeGreaterThan(0.015);
    expect(aimed.gunP.y).toBeGreaterThan(0.005);
    // Akimbo twin tilts inward the opposite way (-45 deg) and keeps its own left grip.
    const twin = pose({ mods: ['sprigSear'], twin: true });
    expect(twin.gunR.z).toBeCloseTo(-Math.PI / 4);
    expect(twin.left.base).toBe('gripL');
    // Riot shield overrides the gangsta cant so the shield stays upright and left-hand gripped.
    const shield = pose({ mods: ['sprigSear', 'sprigShield'] });
    expect(shield.gunR.z).toBe(0);
    expect(shield.left.base).toBe('shieldGripL');
    // During reload: smoothly un-cants level and brings the left hand up from pouchL, returning it to pouchL at the end.
    const midEmpty = pose({ mods: ['sprigSear'], mag: 0, reload: 0.5, fromEmpty: true });
    expect(midEmpty.gunR.z).toBeCloseTo(0);
    expect(midEmpty.left.base).toBe('pouchL');
    const endEmpty = pose({ mods: ['sprigSear'], mag: 0, reload: 0.995, fromEmpty: true });
    expect(endEmpty.gunR.z).toBeCloseTo(Math.PI / 4);
    expect(endEmpty.left.names[endEmpty.left.steps - 1]).toBe('pouchL');
    const midSwap = pose({ mods: ['sprigSear'], mag: 5, reload: 0.5 });
    expect(midSwap.gunR.z).toBeCloseTo(0);
    expect(midSwap.left.base).toBe('pouchL');
    const endSwap = pose({ mods: ['sprigSear'], mag: 5, reload: 0.99 });
    expect(endSwap.gunR.z).toBeCloseTo(Math.PI / 4);
    expect(endSwap.left.names[endSwap.left.steps - 1]).toBe('pouchL');
  });

  it('grips the long 33-round stick magazine shaft during both empty and tactical reloads', () => {
    const seated = pose({ mods: ['sprigMag'] }).parts.mag!.position.clone();
    // Empty reload: left hand targets magHoldExt (not standard magHold) while bringing the stick up and seating it.
    const emptyBring = pose({ mods: ['sprigMag'], mag: 0, reload: 0.4, fromEmpty: true });
    expect(emptyBring.left.names.slice(0, emptyBring.left.steps)).toContain('magHoldExt');
    expect(emptyBring.left.names.slice(0, emptyBring.left.steps)).not.toContain('magHold');
    // Longer slide-in stroke at bring1 (0.40) compared to standard mag, seated by 0.50.
    const emptyY = emptyBring.parts.mag!.position.y;
    const stdY = pose({ mag: 0, reload: 0.4, fromEmpty: true }).parts.mag!.position.y;
    expect(seated.y - emptyY).toBeGreaterThan(seated.y - stdY + 0.03);
    expect(pose({ mods: ['sprigMag'], mag: 0, reload: 0.5, fromEmpty: true }).parts.mag!.position.distanceTo(seated)).toBeLessThan(1e-9);
    // Tactical swap: also grips magHoldExt and seats cleanly by 0.63.
    const swapBring = pose({ mods: ['sprigMag'], mag: 10, reload: 0.5 });
    expect(swapBring.left.names.slice(0, swapBring.left.steps)).toContain('magHoldExt');
    expect(pose({ mods: ['sprigMag'], mag: 10, reload: 0.63 }).parts.mag!.position.distanceTo(seated)).toBeLessThan(1e-9);
  });
});
