/**
 * Procedural 81 mm Infantry Mortar emplacement model (original design).
 *
 * Dimensions (all within spec ±15 %):
 * - Smooth-bore barrel tube: 1.20 m long (outer OD 0.110 m, 81 mm dark bore), cooling rings near breech.
 * - Round heavy ribbed baseplate: 0.62 m diameter (radius 0.31 m) with radial spade ribs & ball socket.
 * - Two-legged tubular bipod with cross-brace, shock-absorber recoil yoke, traversing leadscrew,
 *   side optical collimator sight block (with thin cyan glow level vial) and spoked elevation handwheel.
 * - Articulated `recoil` group (tube + breech compresses along bore axis), `wheel` group (spins with range),
 *   and `shell` group (finned 81 mm bomb visible dropping into the muzzle on each shot).
 *
 * Convention: `root` sits on the floor (`y = 0`), downrange at `yaw = 0` is `-Z`, right `+X`, up `+Y`.
 */
import * as THREE from 'three';
import { Kit } from '../../weapons/viewmodels/kit/kit';
import { Model } from '../../weapons/viewmodels/kit/model';
import { poly, rect } from '../../weapons/viewmodels/kit/shapes';
import { disposeGroupGeometries, EMP_F, EMP_GLOW_CYAN, strutBetween } from './kit';
import type { EmplacementModelRig } from './types';

export const MORTAR_TUBE_LEN = 1.2;
export const MORTAR_BASEPLATE_DIAM = 0.62;
/** Pivot height of the breech ball joint inside the baseplate cup. */
export const MORTAR_PIVOT_Y = 0.12;
/** Neutral bipod elevation angle above horizon (radians, ~62 deg). */
export const MORTAR_DEFAULT_ELEV = 1.08;

export function buildMortarModel(kit: Kit): EmplacementModelRig {
  const m = kit.mesher();

  // ---- Static base: round ribbed 0.62 m baseplate anchored on the ground -------------------------
  m.part('base', [0, 0, 0], () => {
    const r = MORTAR_BASEPLATE_DIAM * 0.5;
    // Main round dished baseplate (lathe along +Z rotated to stand upright along +Y).
    m.use(EMP_F.olive);
    m.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
      m.lathe([
        [0, 0.0, 0],
        [r, 0.0, 0.008],
        [r, 0.042, 0.006],
        [r * 0.86, 0.064, 0.008],
        [r * 0.56, 0.072, 0.008],
        [0.115, 0.092, 0.008],
        [0.095, 0.092, 0.005],
        [0.082, 0.042, 0.004],
        [0, 0.042, 0],
      ], 28);
    });

    // Eight radial structural stiffening gussets & ground spade lugs around the baseplate.
    m.use(EMP_F.oliveDark);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      m.at([0, 0, 0], [0, ang, 0], () => {
        // Tapered radial rib from central collar out to rim.
        m.at([0, 0.045, -r * 0.58], null, () => {
          m.side(poly([
            [-0.105, -0.025],
            [0.085, -0.025],
            [0.095, 0.036],
            [-0.085, 0.014],
          ], 0.004), 0.022, { bevel: 0.003 });
        });
        // Bolt lug on perimeter rim.
        m.use(EMP_F.steelDark);
        m.at([0, 0.052, -(r - 0.036)], [-Math.PI / 2, 0, 0], () => {
          m.cyl(0.012, 0.018, 6, 0.002);
        });
        m.use(EMP_F.oliveDark);
      });
    }

    // Steel socket ring + carry handle on rear of baseplate.
    m.use(EMP_F.steelDark);
    m.at([0, 0.068, 0], [-Math.PI / 2, 0, 0], () => {
      m.pipe(0.112, 0.078, 0.048, 20);
    });
    m.use(EMP_F.gunmetal);
    m.tube([
      [-0.075, 0.065, r - 0.04],
      [-0.065, 0.098, r + 0.025],
      [0.065, 0.098, r + 0.025],
      [0.075, 0.065, r - 0.04],
    ], 0.011, { seg: 8, caps: true });
  });

  // ---- Traversing turret (rotates on Y with mortar yaw) ----------------------------------------
  m.part('turret', [0, 0, 0], () => {
    // Two-legged forward bipod resting on the ground ahead of the baseplate (z ≈ -0.66).
    const legTop: readonly [number, number, number] = [0, 0.72, -0.44];
    const footL: readonly [number, number, number] = [-0.36, 0.024, -0.70];
    const footR: readonly [number, number, number] = [0.36, 0.024, -0.70];

    m.use(EMP_F.gunmetal);
    strutBetween(m, [legTop[0] - 0.045, legTop[1], legTop[2]], footL, 0.022, 0.019, 12);
    strutBetween(m, [legTop[0] + 0.045, legTop[1], legTop[2]], footR, 0.022, 0.019, 12);

    // Lower telescoping collars & shock sleeves on each bipod leg.
    m.use(EMP_F.olive);
    strutBetween(m, [
      (legTop[0] - 0.045) * 0.58 + footL[0] * 0.42,
      legTop[1] * 0.58 + footL[1] * 0.42,
      legTop[2] * 0.58 + footL[2] * 0.42,
    ], [
      (legTop[0] - 0.045) * 0.34 + footL[0] * 0.66,
      legTop[1] * 0.34 + footL[1] * 0.66,
      legTop[2] * 0.34 + footL[2] * 0.66,
    ], 0.028, 0.026, 12);
    strutBetween(m, [
      (legTop[0] + 0.045) * 0.58 + footR[0] * 0.42,
      legTop[1] * 0.58 + footR[1] * 0.42,
      legTop[2] * 0.58 + footR[2] * 0.42,
    ], [
      (legTop[0] + 0.045) * 0.34 + footR[0] * 0.66,
      legTop[1] * 0.34 + footR[1] * 0.66,
      legTop[2] * 0.34 + footR[2] * 0.66,
    ], 0.028, 0.026, 12);

    // Cross-brace chain/strut connecting the two bipod legs.
    m.use(EMP_F.steelBright);
    strutBetween(m, [-0.21, 0.36, -0.58], [0.21, 0.36, -0.58], 0.011, 0.011, 10);
    // Fine-leveling screw sleeve on left leg.
    m.use(EMP_F.steelDark);
    strutBetween(m, [-0.21, 0.36, -0.58], [-0.07, 0.58, -0.49], 0.012, 0.012, 8);

    // Beveled bipod spade feet.
    m.use(EMP_F.steelDark);
    for (const fx of [-0.36, 0.36]) {
      m.at([fx, 0.016, -0.70], null, () => {
        m.top(poly([
          [-0.055, -0.06],
          [0.055, -0.06],
          [0.044, 0.065],
          [-0.044, 0.065],
        ], 0.008), 0.026, { bevel: 0.004 });
      });
      // Rubber foot pad inset.
      m.use(EMP_F.rubber);
      m.at([fx, 0.004, -0.70], null, () => {
        m.box(0.088, 0.01, 0.098, 0.002);
      });
      m.use(EMP_F.steelDark);
    }

    // Bipod head gearbox housing + vertical elevating screw column.
    m.use(EMP_F.olive);
    m.at([0, 0.72, -0.44], null, () => {
      m.side(poly([
        [-0.065, -0.055],
        [0.065, -0.055],
        [0.055, 0.062],
        [-0.055, 0.062],
      ], 0.008), 0.13, { bevel: 0.006 });
    });
    // Vertical elevating screw rod rising from gearbox to yoke.
    m.use(EMP_F.steelBright);
    m.at([0, 0.84, -0.42], [-Math.PI / 2, 0, 0], () => {
      m.cyl(0.018, 0.24, 12, 0.003);
    });
    // Horizontal traverse gear tube + left-side optical sight mount arm.
    m.use(EMP_F.gunmetal);
    m.at([0, 0.90, -0.40], [0, Math.PI / 2, 0], () => {
      m.cyl(0.024, 0.24, 12, 0.004);
    });
    // Traverse crank knob on the right of the traverse tube.
    m.use(EMP_F.rubber);
    m.at([0.145, 0.90, -0.40], [0, Math.PI / 2, 0], () => {
      m.cyl(0.020, 0.045, 10, 0.004);
    });

    // ---- Optical sight block (mounted on left side of bipod head) ----
    m.at([-0.145, 0.94, -0.37], null, () => {
      // Dovetail bracket arm.
      m.use(EMP_F.steelDark);
      m.at([0.045, -0.02, -0.02], null, () => {
        m.box(0.095, 0.028, 0.042, 0.003);
      });
      // Main collimator sight block housing (bevelled profile).
      m.use(EMP_F.polymer);
      m.side(poly([
        [-0.055, -0.045],
        [0.052, -0.045],
        [0.062, 0.032],
        [0.018, 0.068],
        [-0.052, 0.055],
      ], 0.006), 0.064, { bevel: 0.004 });
      // Brass range drum dial on left face of sight block.
      m.use(EMP_F.brass);
      m.at([-0.038, 0.008, 0.006], [0, -Math.PI / 2, 0], () => {
        m.cyl(0.026, 0.018, 16, 0.003);
      });
      // Rubber eyepiece hood facing back toward gunner.
      m.use(EMP_F.rubber);
      m.at([0, 0.026, 0.068], null, () => {
        m.pipe(0.022, 0.016, 0.044, 14);
      });
      // Thin inset cold-cyan glow level vial & azimuth tick on top/rear of sight block.
      m.glow('cyan', () => {
        m.at([0, 0.064, 0.012], null, () => {
          m.box(0.034, 0.004, 0.007);
        });
        m.at([0, 0.026, 0.052], null, () => {
          m.box(0.016, 0.003, 0.003);
        });
      });
    });

    // ---- Spoked elevation handwheel (spins as range adjusts 40..350 m) ----
    m.part('wheel', [-0.125, 0.72, -0.37], () => {
      // Axle stub into bipod gearbox.
      m.use(EMP_F.steelBright);
      m.at([0.04, 0, 0], [0, Math.PI / 2, 0], () => {
        m.cyl(0.014, 0.08, 10, 0.002);
      });
      // Outer rubber-rimmed handwheel ring (radius 0.095 m, 12-segment torus via tube).
      m.use(EMP_F.rubber);
      const rimPts: [number, number, number][] = [];
      const rimR = 0.092;
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        rimPts.push([0, Math.cos(a) * rimR, Math.sin(a) * rimR]);
      }
      m.tube(rimPts, 0.013, { seg: 8, closed: true });
      // Three chamfered steel spokes + central hub.
      m.use(EMP_F.gunmetal);
      m.at([0, 0, 0], [0, Math.PI / 2, 0], () => {
        m.cyl(0.024, 0.026, 12, 0.004);
      });
      for (let s = 0; s < 3; s++) {
        const a = (s / 3) * Math.PI * 2;
        strutBetween(m, [0, 0, 0], [0, Math.cos(a) * rimR, Math.sin(a) * rimR], 0.009, 0.008, 8);
      }
      // Folding crank handle knob on the rim (gripped by left hand!).
      m.use(EMP_F.rubber);
      m.at([-0.042, 0.084, 0], [0, Math.PI / 2, 0], () => {
        m.cyl(0.015, 0.072, 10, 0.004);
      });
    });

    // ---- Elevating barrel assembly (pivots at breech ball joint [0, MORTAR_PIVOT_Y, 0]) ----
    // Local convention: when `elevation.rotation.x = 0`, the tube points straight UP (+Y);
    // negative X rotation tilts the muzzle forward downrange (-Z): `rotation.x = -(Math.PI / 2 - elevRad)`.
    m.part('elevation', [0, MORTAR_PIVOT_Y, 0], () => {
      // Recoil sub-group slides down -Y along the bore axis on firing.
      m.part('recoil', [0, 0, 0], () => {
        // Breech ball joint + heavy machined breech cap.
        m.use(EMP_F.steelDark);
        m.at([0, -0.02, 0], [-Math.PI / 2, 0, 0], () => {
          m.lathe([
            [0, -0.045, 0],
            [0.056, -0.032, 0.014],
            [0.068, 0.018, 0.012],
            [0.072, 0.095, 0.008],
            [0.062, 0.125, 0.006],
            [0, 0.125, 0],
          ], 20);
        });

        // Main smooth-bore 1.20 m mortar tube (lathed profile with cooling fins, collar & recessed dark bore!).
        m.use(EMP_F.gunmetal);
        const boreR = 0.042;
        const tubeR = 0.055;
        m.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
          m.lathe([
            [0, 0.10, 0],
            [0.064, 0.10, 0.004],
            [0.066, 0.14, 0.003],
            // Cooling fins along lower breech third (y = 0.16..0.38).
            [0.058, 0.15, 0.002],
            [0.068, 0.17, 0.002],
            [0.058, 0.19, 0.002],
            [0.068, 0.21, 0.002],
            [0.058, 0.23, 0.002],
            [0.068, 0.25, 0.002],
            [0.058, 0.27, 0.002],
            [0.068, 0.29, 0.002],
            [0.058, 0.31, 0.002],
            // Smooth upper barrel tube up to muzzle collar (y = 1.20 m).
            [tubeR, 0.34, 0.004],
            [tubeR, 1.11, 0.004],
            [0.064, 1.13, 0.005],
            [0.064, 1.185, 0.005],
            [0.058, MORTAR_TUBE_LEN, 0.004],
            [boreR, MORTAR_TUBE_LEN, 0.003],
            [boreR, 0.82, 0],
            [0, 0.82, 0],
          ], 24);
        });

        // Deep dark smooth-bore cavity plug so muzzle reads as hollow.
        m.use(EMP_F.bore);
        m.at([0, 0.84, 0], [-Math.PI / 2, 0, 0], () => {
          m.cyl(boreR - 0.001, 0.02, 16);
        });

        // Olive painted recoil cradle clamp & twin hydraulic buffer cylinders gripping the mid-tube.
        m.use(EMP_F.olive);
        m.at([0, 0.78, 0], [-Math.PI / 2, 0, 0], () => {
          m.pipe(0.072, 0.056, 0.13, 20);
        });
        // Twin shock-absorber buffer cylinders flanking the clamp.
        m.use(EMP_F.steelDark);
        for (const sx of [-0.076, 0.076]) {
          m.at([sx, 0.76, 0.025], [-Math.PI / 2, 0, 0], () => {
            m.cyl(0.019, 0.22, 12, 0.004);
          });
          m.use(EMP_F.steelBright);
          m.at([sx, 0.61, 0.025], [-Math.PI / 2, 0, 0], () => {
            m.cyl(0.011, 0.10, 10, 0.002);
          });
          m.use(EMP_F.steelDark);
        }

        // Rubber-wrapped right-side steady grip bar mounted to the cradle clamp for gunner's right hand.
        m.use(EMP_F.steelDark);
        m.at([0.10, 0.80, 0.04], null, () => {
          m.box(0.05, 0.024, 0.06, 0.003);
        });
        m.use(EMP_F.rubber);
        m.at([0.13, 0.80, 0.065], [-Math.PI / 2, 0, 0], () => {
          m.cyl(0.020, 0.13, 12, 0.005);
        });

        // White/amber alignment stripe collar near muzzle for quick visual read.
        m.use(EMP_F.brass);
        m.at([0, 1.158, 0], [-Math.PI / 2, 0, 0], () => {
          m.pipe(0.066, 0.063, 0.014, 20);
        });
      });

      // ---- Visible drop-in 81 mm mortar shell (animated down the bore on fire!) ----
      m.part('shell', [0, MORTAR_TUBE_LEN + 0.16, 0], () => {
        // Teardrop olive warhead body + brass nose fuze + steel finned tail boom.
        m.use(EMP_F.olive);
        m.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
          m.lathe([
            [0, -0.14, 0],
            [0.011, -0.14, 0.002],
            [0.012, -0.05, 0.003],
            [0.036, 0.02, 0.012],
            [0.039, 0.085, 0.014],
            [0.024, 0.155, 0.008],
            [0, 0.16, 0],
          ], 16);
        });
        // Brass nose fuze cap.
        m.use(EMP_F.fuze);
        m.at([0, 0.15, 0], [-Math.PI / 2, 0, 0], () => {
          m.lathe([
            [0, 0.0, 0],
            [0.022, 0.0, 0.003],
            [0.012, 0.044, 0.004],
            [0, 0.048, 0],
          ], 14);
        });
        // Six radial tail stabilizer fins.
        m.use(EMP_F.steelBright);
        for (let f = 0; f < 6; f++) {
          const ang = (f / 6) * Math.PI * 2;
          m.at([0, -0.10, 0], [0, ang, 0], () => {
            m.at([0, 0, 0.022], null, () => {
              m.side(rect(-0.013, -0.032, 0.013, 0.032, 0.002), 0.004, { bevel: 0.001 });
            });
          });
        }
      });
    });
  });

  const model = new Model(m, kit.mats, { glows: { cyan: EMP_GLOW_CYAN } });

  // Muzzle socket at exact bore exit of the recoiling tube.
  model.socket('muzzle', [0, MORTAR_TUBE_LEN + 0.03, 0], [-Math.PI / 2, 0, 0], 'recoil');

  // Hand sockets authored via `Model.grasp`:
  // Left hand grips the elevation wheel rim/handle on the left side (`turret` space).
  model.grasp('handL', [-0.15, 0.78, -0.35], [1, 0.15, 0], [0.1, 0.25, -0.95], 'turret');
  // Right hand steadies the rubberized clamp grip on the right of the cradle (`recoil` space).
  model.grasp('handR', [0.135, 0.80, 0.065], [-1, 0.0, -0.15], [-0.15, 0.2, -0.95], 'recoil');
  // Alternate right-hand socket at the muzzle lip for visibly dropping the mortar bomb down the tube!
  model.grasp('handRDrop', [0.045, MORTAR_TUBE_LEN + 0.16, 0.01], [-1, -0.1, 0], [0, 0.35, -0.92], 'elevation');

  // Hide the drop-in shell until firing triggers the drop sequence.
  const shellPart = model.parts.shell!;
  shellPart.visible = false;

  // ---- Charred wreck silhouette ----
  const wm = kit.mesher();
  wm.use(EMP_F.charred);
  wm.at([0, 0.02, 0], [-Math.PI / 2, 0, 0], () => {
    wm.cyl(0.28, 0.045, 16, 0.006);
  });
  wm.use(EMP_F.scorch);
  // Bent snapped mortar tube lying across the scorched baseplate.
  wm.at([0.12, 0.10, -0.22], [Math.PI / 2 - 0.15, 0.55, 0.18], () => {
    wm.pipe(0.054, 0.040, 0.92, 12);
  });
  wm.use(EMP_F.charred);
  strutBetween(wm, [-0.18, 0.14, -0.35], [-0.42, 0.03, -0.68], 0.02, 0.018, 8);
  strutBetween(wm, [0.12, 0.10, -0.38], [0.46, 0.03, -0.58], 0.02, 0.018, 8);
  const wreckModel = new Model(wm, kit.mats);
  wreckModel.root.name = 'mortar-wreck';
  wreckModel.root.visible = false;

  const root = new THREE.Group();
  root.name = 'emplacement-mortar';
  root.add(model.root, wreckModel.root);

  return {
    kind: 'mortar',
    root,
    base: model.parts.base!,
    turret: model.parts.turret!,
    elevation: model.parts.elevation!,
    wreck: wreckModel.root,
    sockets: model.sockets,
    parts: model.parts,
    draws: model.draws,
    dispose() {
      disposeGroupGeometries(root);
    },
  };
}
