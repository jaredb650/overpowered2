import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { BAYONET } from '../../bayonetData';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import {
  BAYONET_BLADE_END,
  BAYONET_BLADE_START,
  BORE,
  boltPose,
  furrowDef,
} from './furrow';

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
  def = furrowDef(new Kit(mats));
});

/** Computes the world-space bounding box of ONLY visible meshes under `root`. */
function visibleBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const visit = (node: THREE.Object3D) => {
    if (!node.visible) return;
    if (node instanceof THREE.Mesh && node.geometry) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      if (node.geometry.boundingBox) {
        tmp.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
        box.union(tmp);
      }
    }
    for (const c of node.children) visit(c);
  };
  visit(root);
  return box;
}

/** Counts triangles of ONLY visible meshes under `root`. */
function visibleTriangles(root: THREE.Object3D): number {
  let tris = 0;
  const visit = (node: THREE.Object3D) => {
    if (!node.visible) return;
    if (node instanceof THREE.Mesh && node.geometry) {
      const idx = node.geometry.index;
      const pos = node.geometry.attributes.position;
      tris += (idx ? idx.count : pos ? pos.count : 0) / 3;
    }
    for (const c of node.children) visit(c);
  };
  visit(root);
  return Math.round(tris);
}

/** Builds a dressed clone for a given mod set (matching the shop studio and dropped rifle). */
function dressed(mods: ModId[] = []): THREE.Object3D {
  const clone = def.model.root.clone();
  dressModel(clone, def, new Set<ModId>(mods));
  clone.updateMatrixWorld(true);
  return clone;
}

/** Steps `def.animate` with a fresh `Anim` initialized by `setup`. */
function stepAnim(setup: (a: Anim) => void): Anim {
  const anim = new Anim();
  anim.model = def.model;
  anim.parts = def.model.parts;
  anim.sinceFire = 99;
  anim.left.begin(def.left);
  anim.right.begin(def.right);
  setup(anim);
  def.model.resetParts();
  def.animate(anim);
  // As the rig does every frame: the def's own dressing runs on the live model after the clip.
  def.dress?.(def.model.root, anim.mods);
  return anim;
}

/** Returns true if a hand is effectively off its rifle base socket (blend > 0.05 toward a non-grip socket). */
function handOffRifle(hand: Anim['left'], base: string): boolean {
  for (let i = 0; i < hand.steps; i++) {
    const name = hand.names[i];
    const w = hand.weights[i] ?? 0;
    if (name !== base && w > 0.05) return true;
  }
  return false;
}

describe('Furrow viewmodel', () => {
  it('stays within the triangle and draw-call budgets and carries zero glow', () => {
    const built = def.model.triangles;
    const draws = def.model.draws;
    const issued = visibleTriangles(dressed([]));

    expect(built).toBeGreaterThan(2000);
    expect(built).toBeLessThanOrEqual(60000);
    expect(issued).toBeLessThanOrEqual(30000);
    expect(draws).toBeLessThanOrEqual(20);

    // No glow anywhere on the gun (the scope reticle uses a pure black unlit material so uScope mask keeps it visible).
    for (const mat of Object.values(def.model.glows)) {
      expect(mat.color.r + mat.color.g + mat.color.b).toBe(0);
    }
  });

  it('meets every specification length within +/- 10 mm from visible bounding boxes', () => {
    const plainBox = visibleBox(dressed([]));
    const plainLen = plainBox.max.z - plainBox.min.z;
    expect(plainLen).toBeGreaterThanOrEqual(1.10);
    expect(plainLen).toBeLessThanOrEqual(1.12);

    const longBox = visibleBox(dressed(['furrowLong']));
    const longLen = longBox.max.z - longBox.min.z;
    expect(longLen).toBeGreaterThanOrEqual(1.26);
    expect(longLen).toBeLessThanOrEqual(1.28);

    const sawnBox = visibleBox(dressed(['furrowSawn']));
    const sawnLen = sawnBox.max.z - sawnBox.min.z;
    expect(sawnLen).toBeGreaterThanOrEqual(0.46);
    expect(sawnLen).toBeLessThanOrEqual(0.48);

    // Bayonet fitted: overall ~1,505 mm; blade length from crossguard front (-0.775) to blade tip (-1.175) = 400 mm.
    const bayoClone = dressed(['furrowBayonet']);
    const bayoFullBox = visibleBox(bayoClone);
    const bayoPartBox = visibleBox(bayoClone.getObjectByName('bayonet')!);
    const bladeLen = BAYONET_BLADE_START - bayoPartBox.min.z;
    expect(bladeLen).toBeGreaterThanOrEqual(0.39);
    expect(bladeLen).toBeLessThanOrEqual(0.41);
    expect(BAYONET_BLADE_START - BAYONET_BLADE_END).toBeCloseTo(0.40, 4);
    expect(bayoFullBox.max.z - bayoFullBox.min.z).toBeGreaterThanOrEqual(1.495);
    expect(bayoFullBox.max.z - bayoFullBox.min.z).toBeLessThanOrEqual(1.515);

    // Long barrel + bayonet moves the bayonet -160 mm forward so the ring & pommel stay on the extended lug/muzzle.
    const longBayo = dressed(['furrowLong', 'furrowBayonet']);
    const longBayoPartBox = visibleBox(longBayo.getObjectByName('bayonet')!);
    expect(bayoPartBox.min.z - longBayoPartBox.min.z).toBeCloseTo(0.16, 3);
  });

  it('wires every mod part, studio parity, left-side scope precedence, and scope clearance over the strip', () => {
    for (const name of [
      'foreStd', 'buttStd', 'barrelStd', 'barrelTip', 'bolt', 'trigger',
      'strip', 'rounds', 'round', 'bayonet', 'longBarrel', 'sawn', 'scope', 'scopeFront',
    ]) {
      expect(def.model.parts[name]).toBeDefined();
    }
    expect(def.model.sockets.boltHold!.parent).toBe(def.model.parts.bolt);
    expect(def.model.parts.rounds!.parent).toBe(def.model.parts.strip);

    // At rest (and in the shop studio), strip, five rounds and single round are hidden.
    const rest = dressed([]);
    expect(rest.getObjectByName('strip')!.visible).toBe(false);
    expect(rest.getObjectByName('rounds')!.visible).toBe(false);
    expect(rest.getObjectByName('round')!.visible).toBe(false);

    // Scope is listed before barrel mods so `look(def, 'sight')` always picks the scope when combined with long or sawn.
    const keys = Object.keys(def.mods!);
    expect(keys.indexOf('furrowScope')).toBeLessThan(keys.indexOf('furrowLong'));
    expect(keys.indexOf('furrowScope')).toBeLessThan(keys.indexOf('furrowSawn'));
    expect(def.mods!.furrowScope!.eye!.socket).toBe('scopeEye');
    expect(def.mods!.furrowScope!.rear).toBeNull();
    // Irons stay on the rifle even when the scope is fitted.
    expect(def.irons).toBeUndefined();

    // Scope tube sits cleanly to the left of the seated strip and clip guide (strip half-width 7.5 mm, tube right edge <= -14 mm).
    const scoped = dressed(['furrowScope']);
    const stripNode = scoped.getObjectByName('strip')!;
    stripNode.visible = true;
    const stripBox = visibleBox(stripNode);
    const scopeFrontBox = visibleBox(scoped.getObjectByName('scopeFront')!);
    expect(scopeFrontBox.max.x).toBeLessThan(stripBox.min.x - 0.004);
    expect(def.mods!.furrowScope!.sight![0]).toBeCloseTo(-0.024, 3);
    expect(def.mods!.furrowScope!.sight![1]).toBeCloseTo(BORE + 0.052, 3);
  });

  it('lands bolt cycle, strip reload and bayonet stab clocks within 16 ms of specification', () => {
    // Bolt cycle (0.80 s): lift 0.085–0.20, pull 0.20–0.34, push 0.47–0.62, lock 0.66–0.76.
    expect(boltPose(0.08).lift).toBeCloseTo(0, 5);
    expect(boltPose(0.20).lift).toBeCloseTo(1, 5);
    expect(boltPose(0.20).back).toBeCloseTo(0, 5);
    expect(boltPose(0.34).back).toBeCloseTo(1, 5);
    expect(boltPose(0.47).back).toBeCloseTo(1, 5);
    expect(boltPose(0.62).back).toBeCloseTo(0, 5);
    expect(boltPose(0.66).lift).toBeCloseTo(1, 5);
    expect(boltPose(0.76).lift).toBeCloseTo(0, 5);

    def.model.resetParts();
    const boltRestZ = def.model.parts.bolt!.position.z;

    stepAnim(a => { a.sinceFire = 0.34; });
    expect(def.model.parts.bolt!.rotation.z).toBeCloseTo(1.05, 3);
    expect(def.model.parts.bolt!.position.z - boltRestZ).toBeCloseTo(0.108, 3);

    // Strip reload (1.9 s): strip seats at 0.39, rounds sink 50 mm by 0.60, bolt shuts at 0.79, strip flies & hides by 0.90.
    stepAnim(a => { a.reload = 0.39; a.reloadFromEmpty = true; a.reloadShells = 0; });
    expect(def.model.parts.strip!.visible).toBe(true);
    expect(def.model.parts.strip!.position.x).toBeCloseTo(0, 4);
    expect(def.model.parts.rounds!.visible).toBe(true);
    const roundsYBefore = def.model.parts.rounds!.position.y;

    stepAnim(a => { a.reload = 0.60; a.reloadFromEmpty = true; a.reloadShells = 0; });
    expect(roundsYBefore - def.model.parts.rounds!.position.y).toBeCloseTo(0.050, 3);

    stepAnim(a => { a.reload = 0.79; a.reloadFromEmpty = true; a.reloadShells = 0; });
    expect(def.model.parts.bolt!.position.z - boltRestZ).toBeCloseTo(0, 3);

    stepAnim(a => { a.reload = 0.89; a.reloadFromEmpty = true; a.reloadShells = 0; });
    expect(def.model.parts.strip!.visible).toBe(true);
    expect(Math.hypot(def.model.parts.strip!.position.x, def.model.parts.strip!.position.y)).toBeGreaterThan(0.12);

    stepAnim(a => { a.reload = 0.91; a.reloadFromEmpty = true; a.reloadShells = 0; });
    expect(def.model.parts.strip!.visible).toBe(false);

    // Stab forward peak lands at `BAYONET.stab.impactAt` (0.06 s of 0.34 s).
    const peakP = BAYONET.stab.impactAt / BAYONET.stab.seconds;
    const stabPeak = stepAnim(a => {
      a.mods = new Set<ModId>(['furrowBayonet']);
      a.bayonet = 1;
      a.swing = 'stab';
      a.swingP = peakP;
      a.swingSeconds = BAYONET.stab.seconds;
    });
    expect(stabPeak.gunP.z).toBeCloseTo(-0.12, 3);

    // Without `furrowBayonet`, bayonet moves are ignored.
    const noBayo = stepAnim(a => {
      a.mods = new Set<ModId>();
      a.charge = 1;
      a.swing = 'heavy';
      a.swingP = 0.2;
      a.swingSeconds = 0.42;
    });
    expect(noBayo.gunP.z).toBe(0);
    expect(noBayo.gunR.x).toBe(0);

    // The full wind-up draws back by up to 16 cm before the 16 cm forward extension.
    let fwdMin = 0;
    let backMax = 0;
    for (let i = 0; i <= 100; i++) {
      const a = stepAnim(anim => {
        anim.mods = new Set<ModId>(['furrowBayonet']);
        anim.bayonet = 1;
        anim.swing = 'heavy';
        anim.heavyCharge = 1;
        anim.swingP = i / 100;
        anim.swingSeconds = BAYONET.lunge.clip;
      });
      fwdMin = Math.min(fwdMin, a.gunP.z);
      backMax = Math.max(backMax, a.gunP.z);
    }
    expect(fwdMin).toBeCloseTo(-0.16, 2);
    expect(backMax).toBeLessThanOrEqual(0.16);
  });

  it('puts the blade at the reticle on each live frame and clears it again at rest', () => {
    // Camera-space projection with the rig's idle sway and player motion removed.
    function tip(swing: Anim['swing'], progress: number, long: boolean) {
      const a = stepAnim(anim => {
        anim.mods = new Set<ModId>(long ? ['furrowBayonet', 'furrowLong'] : ['furrowBayonet']);
        anim.bayonet = 1;
        anim.swing = swing;
        anim.swingP = progress;
        anim.heavyCharge = swing === 'heavy' ? 1 : 0;
      });
      const rotation = new THREE.Euler(def.rot[0] + a.gunR.x, def.rot[1] + a.gunR.y, def.rot[2] + a.gunR.z);
      return new THREE.Vector3(0, BORE - 0.028, BAYONET_BLADE_END - (long ? BAYONET.longReach : 0))
        .applyEuler(rotation).add(new THREE.Vector3(...def.pos)).add(a.gunP);
    }
    const { stab, stab2, hook, heavyHook, drive } = BAYONET;
    for (const long of [false, true]) {
      const rest = tip(null, 0, long);
      expect(rest.x).toBeGreaterThan(0.06);
      expect(rest.y).toBeGreaterThan(0.08);
      for (const [move, p] of [
        ['stab', stab.impactAt / stab.seconds], ['stab2', stab2.impactAt / stab2.seconds],
        ['heavyLeft', heavyHook.impactAt / heavyHook.seconds], ['heavyRight', heavyHook.impactAt / heavyHook.seconds],
        ['light1', hook.impactAt / hook.seconds], ['light2', hook.impactAt / hook.seconds],
        ['heavyThrust', drive.impactAt / drive.seconds], ['heavy', 0.3],
      ] as const) {
        const point = tip(move, p, long);
        expect(Math.hypot(point.x, point.y) / -point.z, move).toBeLessThan(0.025);
        expect(tip(move, 1, long).distanceTo(rest), move).toBeLessThan(1e-5);
      }
    }
  });

  it('leads with the edge, carries speed through contact and lets the tip outlast the grip', () => {
    function sample(move: 'light1' | 'light2' | 'heavyLeft' | 'heavyRight' | 'cleave', progress: number) {
      const a = stepAnim(anim => {
        anim.mods = new Set<ModId>(['furrowBayonet']);
        anim.bayonet = 1;
        anim.swing = move;
        anim.swingP = progress;
      });
      const r = new THREE.Euler(def.rot[0] + a.gunR.x, def.rot[1] + a.gunR.y, def.rot[2] + a.gunR.z);
      return {
        grip: a.gunP,
        tip: new THREE.Vector3(0, BORE - 0.028, BAYONET_BLADE_END).applyEuler(r).add(a.gunP),
        axis: new THREE.Vector3(0, 0, -1).applyEuler(r),
        edge: new THREE.Vector3(0, -1, 0).applyEuler(r),
      };
    }
    for (const [move, timing, brake, end] of [
      ['light1', BAYONET.hook, 0.49, 0.62],
      ['light2', BAYONET.hook, 0.49, 0.62],
      ['heavyLeft', BAYONET.heavyHook, 0.51, 0.68],
      ['heavyRight', BAYONET.heavyHook, 0.51, 0.68],
      ['cleave', BAYONET.floor, 0.42, BAYONET.pull.floor[0]],
    ] as const) {
      const hit = timing.impactAt / timing.seconds;
      const before = sample(move, hit - 0.001).tip;
      const crossing = sample(move, hit).tip;
      const after = sample(move, hit + 0.001).tip;
      const ratio = after.distanceTo(crossing) / crossing.distanceTo(before);
      expect(Math.abs(1 - ratio), move).toBeLessThan(0.05);
      const braking = sample(move, brake), finish = sample(move, end);
      expect(braking.grip.distanceTo(finish.grip), move).toBeLessThan(1e-5);
      expect(braking.tip.distanceTo(finish.tip), move).toBeGreaterThan(0.02);
      const delta = finish.tip.sub(sample(move, 0.15).tip);
      expect(move === 'cleave' ? -delta.y : move === 'light1' || move === 'heavyLeft' ? delta.x : -delta.x).toBeGreaterThan(0.85);
      for (let p = 0.16; p < end - 0.005; p += 0.01) {
        const { axis, edge } = sample(move, p);
        const motion = sample(move, p + 0.001).tip.sub(sample(move, p - 0.001).tip);
        // Ignore sliding along the blade. Across it the edge must lead, even past the reticle.
        expect(motion.projectOnPlane(axis).normalize().dot(edge), `${move} at ${p}`).toBeGreaterThan(0.999);
      }
    }
  });

  it('carries the chosen side into release and starts a fully loaded cut immediately', () => {
    for (const side of ['left', 'right'] as const) {
      const pose = (p: number) => stepAnim(a => {
        a.mods = new Set<ModId>(['furrowBayonet']);
        a.bayonet = 1;
        if (p < 0) {
          a.swing = 'load';
          a.load = side;
          a.charge = 1;
        } else {
          a.swing = side === 'left' ? 'heavyLeft' : 'heavyRight';
          a.heavyCharge = 1;
          a.swingP = p;
        }
      });
      const loaded = pose(-1), released = pose(0);
      expect(loaded.gunP.distanceTo(released.gunP)).toBeLessThan(1e-6);
      expect(loaded.gunR.distanceTo(released.gunR)).toBeLessThan(1e-6);
      expect(pose(0.08).gunP.distanceTo(released.gunP)).toBeGreaterThan(0.01);
    }
  });

  it('shows the load on a short tap and carries speed up to the gameplay contact frame', () => {
    const jab = (ms: number) => stepAnim(a => {
      a.mods = new Set<ModId>(['furrowBayonet']);
      a.bayonet = 1;
      if (ms < 0) a.charge = (60 + ms) / (BAYONET.armAt * 1000);
      else {
        a.swing = 'stab';
        a.heavyCharge = 0.06 / BAYONET.armAt;
        a.swingP = ms / (BAYONET.stab.seconds * 1000);
      }
    }).gunP;
    const load = jab(0);
    expect(load.z - jab(-60).z).toBeGreaterThan(0.025);
    expect(load.distanceTo(jab(-0.01))).toBeLessThan(0.0001);
    const hit = 1000 * BAYONET.stab.impactAt;
    expect(jab(hit).distanceTo(jab(hit - 16))).toBeGreaterThan(jab(16).distanceTo(load) * 2);
  });

  it('coasts on a miss, stops on a block and holds a body hit before clearing the pose', () => {
    const z = (p: number, contact: Anim['contactKind'], depth: boolean, elapsed = 0.09) => stepAnim(a => {
      a.mods = new Set<ModId>(['furrowBayonet']);
      a.bayonet = 1;
      a.swing = 'stab';
      a.swingP = p;
      a.stabDepth = depth;
      a.contact = depth ? elapsed : -1;
      a.contactKind = contact;
    }).gunP.z;
    const miss = z(0.5, 'flesh', false);
    const coast = z(0.26, 'flesh', false);
    expect(z(0.26, 'hard', true, 0)).toBeCloseTo(coast, 6);
    expect(z(0.26, 'hard', true, 0.04)).toBeGreaterThan(coast + 0.05);
    expect(z(0.5, 'hard', true)).toBeGreaterThan(miss + 0.01);
    expect(z(0.5, 'hard', true, 0.14)).toBeCloseTo(miss, 6);
    expect(z(0.5, 'flesh', true)).toBeLessThan(miss - 0.08);
    expect(z(1, 'kill', true)).toBeCloseTo(z(1, 'flesh', false), 6);
  });

  it('keeps both grips through melee and reserves extra yaw and roll for cuts', () => {
    const check = (label: string, setup: (t: number, a: Anim) => void, steps = 60, mods: ModId[] = []) => {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = stepAnim(anim => {
          anim.mods = new Set<ModId>(mods);
          anim.bayonet = mods.includes('furrowBayonet') ? 1 : 0;
          setup(t, anim);
        });
        if (!['light1', 'light2', 'heavyLeft', 'heavyRight', 'cleave'].includes(a.swing ?? '')) {
          expect(a.gunR.y, `${label} t=${t.toFixed(3)} gunR.y`).toBe(0);
          expect(a.gunR.z, `${label} t=${t.toFixed(3)} gunR.z`).toBe(0);
        }
        const sawn = mods.includes('furrowSawn');
        const rightOff = handOffRifle(a.right, sawn ? 'gripRSawn' : 'gripR');
        const leftOff = handOffRifle(a.left, a.bayonet ? 'gripLBlade' : sawn ? 'gripLSawn' : 'gripL');
        if (a.bayonet) {
          expect(a.left.base).toBe('gripLBlade');
          expect(a.right.base).toBe('gripR');
          expect(rightOff || leftOff).toBe(false);
        }
        expect(rightOff && leftOff, `${label} t=${t.toFixed(3)} both hands off rifle`).toBe(false);
      }
    };

    check('bolt cycle', (t, a) => { a.sinceFire = t * 0.85; });
    check('bolt cycle (scoped)', (t, a) => { a.sinceFire = t * 0.85; }, 60, ['furrowScope']);
    check('bolt cycle (sawn)', (t, a) => { a.sinceFire = t * 0.85; }, 60, ['furrowSawn']);
    check('strip reload', (t, a) => { a.reload = t; a.reloadFromEmpty = true; a.reloadShells = 0; }, 100);
    check('strip reload (scoped)', (t, a) => { a.reload = t; a.reloadFromEmpty = true; a.reloadShells = 0; }, 100, ['furrowScope']);
    check('single rounds (3)', (t, a) => {
      a.reload = t;
      a.reloadShells = 3;
      a.reloadStart = 0.4 / 1.88;
      a.reloadStep = 0.36 / 1.88;
    }, 100);
    check('single rounds (from empty, 3)', (t, a) => {
      a.reload = t;
      a.reloadFromEmpty = true;
      a.reloadShells = 3;
      a.reloadStart = 0.4 / 1.88;
      a.reloadStep = 0.36 / 1.88;
    }, 100);
    check('draw', (t, a) => { a.draw = t; });
    for (const move of ['light1', 'light2', 'heavyLeft', 'heavyRight', 'stab2', 'heavyThrust', 'parryWhiff'] as const) {
      check(move, (t, a) => { a.swing = move; a.swingP = t; }, 80, ['furrowBayonet', 'furrowScope', 'furrowLong']);
    }
    check('bayonet wind-up', (t, a) => { a.charge = t; }, 40, ['furrowBayonet']);
    check('bayonet stab', (t, a) => {
      a.charge = 0.3;
      a.bayonet = 1;
      a.swing = 'stab';
      a.swingP = t;
      a.swingSeconds = BAYONET.stab.seconds;
    }, 60, ['furrowBayonet']);
    check('bayonet lunge', (t, a) => {
      a.charge = 1;
      a.swing = 'heavy';
      a.swingP = t;
      a.swingSeconds = BAYONET.lunge.clip;
    }, 60, ['furrowBayonet']);
    check('bayonet downward stab', (t, a) => {
      a.swing = 'cleave';
      a.swingP = t;
      a.swingSeconds = BAYONET.floor.seconds;
    }, 60, ['furrowBayonet']);

    // Recoil spring also never rolls or twists the rifle.
    expect(def.recoil.yaw).toBe(0);
    expect(def.recoil.roll).toBe(0);
  });
});
