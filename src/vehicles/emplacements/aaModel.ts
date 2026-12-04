/**
 * Procedural Twin-Barrel 30 mm Anti-Aircraft Cannon emplacement model (original design).
 *
 * Features:
 * - Heavy circular bolted turntable pedestal (1.16 m diameter) with geared azimuth ring & ground outriggers.
 * - Traversing turret carriage with contoured rubber-cushioned gunner seat, backrest, footrests,
 *   angled side armored cheek plates, and dual ammo hoppers.
 * - Elevating twin-breech receiver with two independently recoiling finned/fluted barrels (`barrelL`, `barrelR`)
 *   1.70 m long with perforated muzzle brakes.
 * - Large concentric spider-web ring sight mounted directly in the gunner's sightline (thin cyan glow center ring).
 * - Dual ergonomic vertical/angled hand cranks & grips (`handL`, `handR`) positioned for clear first-person and close-up grips.
 *
 * Convention: `root` sits on the floor (`y = 0`), downrange at `yaw = 0` is `-Z`, right `+X`, up `+Y`.
 */
import * as THREE from 'three';
import { Kit } from '../../weapons/viewmodels/kit/kit';
import { Model } from '../../weapons/viewmodels/kit/model';
import { poly, rect } from '../../weapons/viewmodels/kit/shapes';
import { disposeGroupGeometries, EMP_F, EMP_GLOW_CYAN, strutBetween } from './kit';
import type { EmplacementModelRig } from './types';

/** Trunnion height of the AA twin cannon above the ground. */
export const AA_PIVOT_Y = 1.18;
/** Lateral offset of each barrel from centerline. */
export const AA_BARREL_X = 0.165;
/** Barrel length forward of the trunnion pivot. */
export const AA_BARREL_LEN = 1.72;

export function buildAaModel(kit: Kit): EmplacementModelRig {
  const m = kit.mesher();

  // ---- Static base: circular bolted turntable ring + 4 heavy stabilizing outrigger feet ---------
  m.part('base', [0, 0, 0], () => {
    // Stepped circular mounting ring (1.16 m diameter outer flange).
    m.use(EMP_F.oliveDark);
    m.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
      m.lathe([
        [0, 0.07, 0],
        [0.34, 0.07, 0],
        [0.34, 0.19, 0.006],
        [0.42, 0.19, 0.006],
        [0.46, 0.16, 0.008],
        [0.50, 0.095, 0.010],
        [0.58, 0.055, 0.008],
        [0.58, 0.0, 0.012],
        [0, 0.0, 0],
      ], 28);
    });

    // Geared steel azimuth slewing ring inside the rim.
    m.use(EMP_F.steelBright);
    m.at([0, 0.165, 0], [-Math.PI / 2, 0, 0], () => {
      m.pipe(0.435, 0.37, 0.032, 24);
    });

    // Four cruciform ground outrigger arms with beveled spade pads & leveling jacks.
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      m.at([0, 0, 0], [0, ang, 0], () => {
        m.use(EMP_F.olive);
        m.at([0, 0.075, -0.66], null, () => {
          m.side(poly([
            [-0.22, -0.055],
            [0.24, -0.055],
            [0.20, 0.068],
            [-0.18, 0.032],
          ], 0.008), 0.12, { bevel: 0.006 });
        });
        // Outrigger foot pad + jack screw.
        m.use(EMP_F.steelDark);
        m.at([0, 0.016, -0.84], [-Math.PI / 2, 0, 0], () => {
          m.cyl(0.11, 0.032, 12, 0.005);
        });
        m.use(EMP_F.steelBright);
        m.at([0, 0.08, -0.84], [-Math.PI / 2, 0, 0], () => {
          m.cyl(0.024, 0.13, 10, 0.003);
        });
      });
    }

    // Perimeter anchor bolts around base ring.
    m.use(EMP_F.steelDark);
    for (let b = 0; b < 12; b++) {
      const a = (b / 12) * Math.PI * 2;
      m.at([Math.cos(a) * 0.53, 0.062, Math.sin(a) * 0.53], [-Math.PI / 2, 0, 0], () => {
        m.cyl(0.015, 0.022, 6, 0.003);
      });
    }
  });

  // ---- Traversing turret carriage (rotates on Y with AA yaw) ------------------------------------
  m.part('turret', [0, 0, 0], () => {
    // Rotating turntable deck plate.
    m.use(EMP_F.olive);
    m.at([0, 0.195, 0], [-Math.PI / 2, 0, 0], () => {
      m.cyl(0.45, 0.048, 24, 0.008);
    });

    // Twin heavy bevelled trunnion cheek cheeks rising from turntable up to AA_PIVOT_Y (1.18 m).
    for (const sx of [-1, 1]) {
      m.use(EMP_F.olive);
      m.at([sx * 0.255, 0.68, -0.02], null, () => {
        m.side(poly([
          [-0.24, -0.46],
          [0.34, -0.46],
          [0.24, 0.08],
          [0.14, 0.54],
          [-0.14, 0.54],
          [-0.22, 0.08],
        ], 0.018), 0.058, { bevel: 0.007 });
      });
      // Structural lightening cut-out recess plate & steel trunnion bearing cap at top.
      m.use(EMP_F.oliveDark);
      m.at([sx * 0.285, 0.64, 0.0], null, () => {
        m.side(poly([
          [-0.10, -0.22],
          [0.16, -0.22],
          [0.09, 0.22],
          [-0.08, 0.22],
        ], 0.012), 0.014, { bevel: 0.003 });
      });
      m.use(EMP_F.steelDark);
      m.at([sx * 0.27, AA_PIVOT_Y, 0], [0, Math.PI / 2, 0], () => {
        m.cyl(0.072, 0.084, 16, 0.008);
      });
      // Forward angled side splash-shield wings protecting the turret cradle.
      m.use(EMP_F.oliveDark);
      m.at([sx * 0.34, 0.88, -0.20], [0, sx * 0.22, 0], () => {
        m.box(0.032, 0.52, 0.26, 0.006);
      });
    }

    // Cross-beam tie plate linking the two trunnion cheeks.
    m.use(EMP_F.gunmetal);
    m.at([0, 0.56, -0.06], null, () => {
      m.box(0.46, 0.14, 0.24, 0.008);
    });

    // ---- Gunner's contoured seat, support post, backrest & footrests (behind carriage, z ≈ +0.58) ----
    m.use(EMP_F.gunmetal);
    // Swept rear seat boom arm from turntable deck back to seat pan.
    strutBetween(m, [0, 0.24, 0.16], [0, 0.54, 0.56], 0.042, 0.036, 12);
    strutBetween(m, [-0.14, 0.24, 0.18], [-0.12, 0.54, 0.52], 0.022, 0.020, 8);
    strutBetween(m, [0.14, 0.24, 0.18], [0.12, 0.54, 0.52], 0.022, 0.020, 8);
    // Seat pan frame (steel shell).
    m.use(EMP_F.oliveDark);
    m.at([0, 0.56, 0.58], null, () => {
      m.top(poly([
        [-0.21, -0.17],
        [0.21, -0.17],
        [0.23, 0.15],
        [0.14, 0.20],
        [-0.14, 0.20],
        [-0.23, 0.15],
      ], 0.024), 0.042, { bevel: 0.008 });
    });
    // Matte rubber seat cushion & lumbar backrest.
    m.use(EMP_F.rubber);
    m.at([0, 0.595, 0.57], null, () => {
      m.box(0.38, 0.042, 0.32, 0.012);
    });
    // Backrest support stalks + contoured padded backrest.
    m.use(EMP_F.gunmetal);
    for (const sx of [-0.11, 0.11]) {
      strutBetween(m, [sx, 0.58, 0.74], [sx, 0.90, 0.80], 0.015, 0.014, 8);
    }
    m.use(EMP_F.rubber);
    m.at([0, 0.88, 0.78], [-0.16, 0, 0], () => {
      m.box(0.36, 0.24, 0.052, 0.014);
    });
    // Left & right footrest stirrups ahead of the seat.
    m.use(EMP_F.steelDark);
    for (const sx of [-1, 1]) {
      strutBetween(m, [sx * 0.22, 0.30, 0.24], [sx * 0.29, 0.25, 0.36], 0.016, 0.016, 8);
      m.at([sx * 0.30, 0.24, 0.37], [0.2, 0, 0], () => {
        m.box(0.11, 0.022, 0.16, 0.004);
      });
    }

    // Traverse gearbox & elevation gear sector arc.
    m.use(EMP_F.steelBright);
    m.at([0.21, 0.96, 0.08], [0, Math.PI / 2, 0], () => {
      m.cyl(0.045, 0.04, 16, 0.004);
    });

    // ---- Elevating twin-cannon assembly (pivots at [0, AA_PIVOT_Y, 0]) ----
    m.part('elevation', [0, AA_PIVOT_Y, 0], () => {
      // Heavy bevelled twin-breech main cradle housing.
      m.use(EMP_F.gunmetal);
      m.at([0, 0, -0.02], null, () => {
        m.side(poly([
          [-0.32, -0.14],
          [0.36, -0.14],
          [0.38, 0.06],
          [0.24, 0.145],
          [-0.24, 0.145],
          [-0.36, 0.05],
        ], 0.014), 0.44, { bevel: 0.009 });
      });

      // Top armored breech dust covers & shell ejection chutes on underside.
      m.use(EMP_F.olive);
      for (const sx of [-AA_BARREL_X, AA_BARREL_X]) {
        m.at([sx, 0.15, 0.0], null, () => {
          m.box(0.11, 0.036, 0.48, 0.006);
        });
        // Heavy recoil buffer spring sleeve around each barrel root.
        m.use(EMP_F.steelDark);
        m.at([sx, 0.02, -0.44], null, () => {
          m.cyl(0.056, 0.34, 16, 0.008);
        });
        // Outer olive side ammo feed hoppers (holding 30 mm clips, cleared below 1P sightline).
        m.use(EMP_F.olive);
        m.at([sx * 2.30, 0.04, -0.04], [0, 0, sx > 0 ? -0.26 : 0.26], () => {
          m.front(poly([
            [-0.075, -0.13],
            [0.075, -0.13],
            [0.095, 0.13],
            [-0.095, 0.13],
          ], 0.010), 0.24, { bevel: 0.006 });
        });
        // Brass 30 mm shell clips visible inside top of each ammo hopper!
        m.use(EMP_F.brass);
        for (let c = 0; c < 4; c++) {
          m.at([sx * 2.26, 0.16, -0.11 + c * 0.046], [0, 0, sx > 0 ? -0.26 : 0.26], () => {
            m.cyl(0.015, 0.036, 8, 0.002);
          });
        }
        m.use(EMP_F.olive);
      }

      // ---- Left & right independently recoiling 30 mm barrels ----
      const buildBarrel = (name: 'barrelL' | 'barrelR', sx: number) => {
        m.part(name, [sx, 0.02, -0.32], () => {
          // Heavy stepped fluted barrel tube (1.40 m ahead of collar -> total muzzle at z = -1.72 m).
          m.use(EMP_F.gunmetal);
          m.lathe([
            [0, 0.0, 0],
            [0.048, 0.0, 0.004],
            [0.048, -0.26, 0.004],
            // Cooling fins near breech.
            [0.041, -0.28, 0.002],
            [0.047, -0.31, 0.002],
            [0.040, -0.34, 0.002],
            [0.046, -0.37, 0.002],
            [0.039, -0.40, 0.002],
            [0.045, -0.43, 0.002],
            [0.036, -0.46, 0.004],
            // Tapered barrel profile out to muzzle flash hider.
            [0.030, -1.24, 0.004],
            // Conical flared AA flash suppressor / muzzle brake.
            [0.038, -1.27, 0.004],
            [0.046, -1.40, 0.004],
            [0.024, -1.40, 0.003],
            [0.020, -1.25, 0],
            [0, -1.25, 0],
          ], 18);

          // Dark bore recess.
          m.use(EMP_F.bore);
          m.at([0, 0, -1.26], null, () => {
            m.cyl(0.019, 0.02, 12);
          });

          // Machined steel recoil rod underneath barrel.
          m.use(EMP_F.steelBright);
          m.at([0, -0.056, -0.22], null, () => {
            m.cyl(0.013, 0.44, 10, 0.002);
          });
        });
      };
      buildBarrel('barrelL', -AA_BARREL_X);
      buildBarrel('barrelR', AA_BARREL_X);

      // ---- Large spider-web concentric ring sight (centered in gunner's sightline!) ----
      m.at([0, 0.28, -0.22], null, () => {
        // Sight stalk & elevation clamp from top of receiver.
        m.use(EMP_F.steelDark);
        strutBetween(m, [0, -0.14, 0.04], [0, -0.02, 0], 0.014, 0.012, 8);
        // Outer spider-web ring (diameter 0.24 m) + inner lead ring (diameter 0.12 m).
        const addRing = (radius: number, thick: number) => {
          const pts: [number, number, number][] = [];
          for (let i = 0; i <= 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            pts.push([Math.cos(a) * radius, Math.sin(a) * radius, 0]);
          }
          m.tube(pts, thick, { seg: 8, closed: true });
        };
        m.use(EMP_F.gunmetal);
        addRing(0.118, 0.0065);
        addRing(0.062, 0.0042);
        // Four radial spider-web cross-wires.
        m.use(EMP_F.steelBright);
        strutBetween(m, [-0.118, 0, 0], [-0.016, 0, 0], 0.0025, 0.0025, 6);
        strutBetween(m, [0.016, 0, 0], [0.118, 0, 0], 0.0025, 0.0025, 6);
        strutBetween(m, [0, -0.118, 0], [0, -0.016, 0], 0.0025, 0.0025, 6);
        strutBetween(m, [0, 0.016, 0], [0, 0.118, 0], 0.0025, 0.0025, 6);
        // Thin inset cold-cyan optical aiming ring & center pip.
        m.glow('cyan', () => {
          addRing(0.024, 0.0028);
        });
      });

      // ---- Dual control yokes & ergonomic rubberized firing grips (at rear of cradle) ----
      // Positioned at x = ±0.22, y = -0.02, z = +0.44: right in front of the seated gunner!
      m.use(EMP_F.steelDark);
      m.at([0, -0.04, 0.38], null, () => {
        m.box(0.48, 0.036, 0.042, 0.006);
      });
      for (const sx of [-1, 1]) {
        // Horizontal support yoke arm back from breech to grip bar.
        m.use(EMP_F.gunmetal);
        strutBetween(m, [sx * 0.18, -0.04, 0.24], [sx * 0.22, -0.04, 0.42], 0.018, 0.016, 8);
        // Guard hoop around each grip.
        m.use(EMP_F.steelDark);
        m.at([sx * 0.22, 0.085, 0.43], null, () => {
          m.box(0.036, 0.014, 0.052, 0.003);
        });
        m.at([sx * 0.22, -0.105, 0.43], null, () => {
          m.box(0.036, 0.014, 0.052, 0.003);
        });
        // Matte black rubber vertical grip cylinder (gripped by left & right hands).
        m.use(EMP_F.rubber);
        m.at([sx * 0.22, -0.01, 0.44], [-Math.PI / 2, 0, 0], () => {
          m.cyl(0.021, 0.165, 12, 0.006);
        });
        // Brass thumb/trigger paddle at top inner side of grip.
        m.use(EMP_F.brass);
        m.at([sx * 0.195, 0.048, 0.425], null, () => {
          m.box(0.022, 0.028, 0.018, 0.003);
        });
      }
    });
  });

  const model = new Model(m, kit.mats, { glows: { cyan: EMP_GLOW_CYAN } });

  // Alternating muzzle sockets on the recoiling left and right barrels.
  model.socket('muzzleL', [0, 0, -1.42], [0, 0, 0], 'barrelL');
  model.socket('muzzleR', [0, 0, -1.42], [0, 0, 0], 'barrelR');

  // Hand sockets authored via `Model.grasp` directly on the left & right vertical rubber grips (`elevation` space).
  model.grasp('handL', [-0.22, -0.01, 0.44], [1, 0, 0], [0, 0, -1], 'elevation');
  model.grasp('handR', [0.22, -0.01, 0.44], [-1, 0, 0], [0, 0, -1], 'elevation');

  // ---- Charred wreck silhouette ----
  const wm = kit.mesher();
  wm.use(EMP_F.charred);
  wm.at([0, 0.04, 0], [-Math.PI / 2, 0, 0], () => {
    wm.cyl(0.50, 0.11, 16, 0.01);
  });
  wm.use(EMP_F.scorch);
  // Twisted carriage stub + broken twin barrels slumped onto the turntable.
  wm.at([0.05, 0.36, 0.08], [0.35, 0.25, -0.4], () => {
    wm.box(0.42, 0.32, 0.48, 0.01);
  });
  wm.use(EMP_F.charred);
  wm.at([-0.18, 0.14, -0.58], [0.22, 0.38, 0.12], () => {
    wm.cyl(0.034, 1.15, 10, 0.004);
  });
  wm.at([0.24, 0.12, -0.52], [-0.14, -0.42, -0.18], () => {
    wm.cyl(0.034, 0.98, 10, 0.004);
  });
  const wreckModel = new Model(wm, kit.mats);
  wreckModel.root.name = 'aa-wreck';
  wreckModel.root.visible = false;

  const root = new THREE.Group();
  root.name = 'emplacement-aa';
  root.add(model.root, wreckModel.root);

  return {
    kind: 'aa',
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
