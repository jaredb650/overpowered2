/**
 * Procedural Twin-Barrel 30 mm Anti-Aircraft Cannon emplacement model (original design).
 *
 * Features:
 * - Heavy circular bolted turntable pedestal (1.16 m diameter) with geared azimuth ring & ground outriggers.
 * - Traversing turret carriage: trunnion cheeks with lightening cut-outs, bent splash-shield wings, two spoked
 *   handwheels, a tubular seat frame with cushioned pan and backrest under the gunner's eye, and footrests.
 * - Low chamfered twin-breech cradle with cut-out side armour and two slanted box magazines.
 * - Elevating twin-breech receiver with two independently recoiling finned/fluted barrels (`barrelL`, `barrelR`)
 *   1.70 m long with perforated muzzle brakes.
 * - Open-centre ring sight on the gunner's eye line, so it frames the aim point (thin cyan lead ring, clear middle).
 * - Handlebar with two ribbed vertical grips (`handL`, `handR`).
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
/** Ring sight centre above the trunnion: on the gunner's eye line (`MOUNT_VIEW.aa.eye[1]`), so it frames the aim. */
const AA_SIGHT_Y = 0.25;
const AA_SIGHT_R = 0.1;
/** Grips: half spacing, height and distance behind the trunnion. */
const AA_GRIP_X = 0.24;
const AA_GRIP_Y = -0.04;
const AA_GRIP_Z = 0.36;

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
    // Rotating turntable deck plate with a raised rim.
    m.use(EMP_F.olive);
    m.at([0, 0.195, 0], [-Math.PI / 2, 0, 0], () => {
      m.lathe([
        [0, 0.03, 0],
        [0.4, 0.03, 0.006],
        [0.45, 0.012, 0.006],
        [0.45, -0.024, 0.006],
        [0, -0.024, 0],
      ], 28);
    });

    // Twin trunnion cheeks rising from the deck to the trunnions, each with two lightening cut-outs.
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
        ], 0.018), 0.05, {
          bevel: 0.007,
          holes: [
            poly([[-0.12, -0.34], [0.2, -0.34], [0.08, -0.06], [-0.08, -0.06]], 0.025),
            poly([[-0.07, 0.1], [0.07, 0.1], [0.05, 0.3], [-0.05, 0.3]], 0.02),
          ],
        });
      });
      // Steel edge doubler along the cheek's rear edge.
      m.use(EMP_F.steelDark);
      strutBetween(m, [sx * 0.285, 0.24, 0.3], [sx * 0.285, 0.76, 0.2], 0.016, 0.014, 8);
      // Trunnion bearing cap with a bolt circle.
      m.at([sx * 0.27, AA_PIVOT_Y, 0], [0, Math.PI / 2, 0], () => {
        m.cyl(0.072, 0.084, 16, 0.008);
      });
      m.use(EMP_F.steelBright);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2;
        m.at([sx * 0.316, AA_PIVOT_Y + Math.sin(ang) * 0.05, Math.cos(ang) * 0.05], [0, Math.PI / 2, 0], () => {
          m.cyl(0.009, 0.012, 6, 0.002);
        });
      }

      // Bent splash-shield wing outboard of each cheek: a rear plate square to the side and a front plate angled in,
      // both with a bevelled profile, a sighting slot and a stiffening lip.
      m.at([sx * 0.44, 0.66, -0.06], [0, sx * 0.1, 0], () => {
        m.use(EMP_F.oliveDark);
        m.side(poly([
          [-0.02, -0.25],
          [0.26, -0.25],
          [0.26, 0.2],
          [0.16, 0.3],
          [-0.02, 0.3],
        ], 0.012), 0.024, { bevel: 0.006, holes: [rect(0.05, 0.08, 0.2, 0.13, 0.02)] });
        m.at([0, 0, -0.02], [0, sx * 0.42, 0], () => {
          m.side(poly([
            [-0.24, -0.22],
            [0.0, -0.25],
            [0.0, 0.3],
            [-0.12, 0.3],
            [-0.24, 0.16],
          ], 0.012), 0.024, { bevel: 0.006 });
        });
        m.use(EMP_F.steelDark);
        strutBetween(m, [0, 0.31, 0.25], [0, 0.31, -0.01], 0.01, 0.01, 6);
      });
      // Mounting arms from the cheek to the wing.
      m.use(EMP_F.gunmetal);
      strutBetween(m, [sx * 0.28, 0.5, -0.02], [sx * 0.43, 0.56, 0.02], 0.016, 0.014, 8);
      strutBetween(m, [sx * 0.28, 0.82, 0.04], [sx * 0.43, 0.86, 0.06], 0.016, 0.014, 8);

      // Spoked handwheel on the outside of each cheek: elevation on the left, traverse on the right.
      m.at([sx * 0.33, 0.9, 0.2], [0, sx * Math.PI / 2, 0], () => {
        m.use(EMP_F.steelDark);
        m.pipe(0.085, 0.07, 0.018, 20);
        m.cyl(0.022, 0.04, 10, 0.004);
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + 0.4;
          strutBetween(m, [0, 0, 0], [Math.cos(ang) * 0.075, Math.sin(ang) * 0.075, 0], 0.007, 0.006, 6);
        }
        m.use(EMP_F.rubber);
        m.at([Math.cos(0.4) * 0.078, Math.sin(0.4) * 0.078, 0.035], null, () => {
          m.cyl(0.012, 0.055, 10, 0.004);
        });
      });
    }

    // Front tie plate linking the cheeks: a bevelled web with a cut-out, below the barrels' lowest line.
    m.use(EMP_F.gunmetal);
    m.at([0, 0.56, -0.12], null, () => {
      m.front(poly([
        [-0.25, -0.12],
        [0.25, -0.12],
        [0.25, 0.06],
        [0.18, 0.11],
        [-0.18, 0.11],
        [-0.25, 0.06],
      ], 0.01), 0.05, { bevel: 0.007, holes: [poly([[-0.12, -0.06], [0.12, -0.06], [0.08, 0.05], [-0.08, 0.05]], 0.015)] });
    });
    m.at([0, 0.33, 0.05], null, () => {
      m.box(0.5, 0.06, 0.3, 0.008);
    });

    // ---- Gunner's seat: tubular frame from the deck back to the pan, backrest and footrests ----
    m.use(EMP_F.gunmetal);
    for (const sx of [-1, 1]) {
      // Two bent side rails: up off the deck, then back to the seat pan.
      strutBetween(m, [sx * 0.15, 0.24, 0.22], [sx * 0.15, 0.48, 0.5], 0.02, 0.019, 10);
      strutBetween(m, [sx * 0.15, 0.48, 0.5], [sx * 0.15, 0.56, 0.84], 0.019, 0.018, 10);
      // Backrest stanchions.
      strutBetween(m, [sx * 0.13, 0.56, 0.96], [sx * 0.13, 0.98, 1.04], 0.015, 0.014, 8);
    }
    // Cross tubes under the pan.
    m.use(EMP_F.steelDark);
    strutBetween(m, [-0.15, 0.48, 0.5], [0.15, 0.48, 0.5], 0.014, 0.014, 8);
    strutBetween(m, [-0.15, 0.55, 0.8], [0.15, 0.55, 0.8], 0.014, 0.014, 8);
    // Seat pan shell.
    m.use(EMP_F.oliveDark);
    m.at([0, 0.575, 0.86], null, () => {
      m.top(poly([
        [-0.2, -0.15],
        [0.2, -0.15],
        [0.22, 0.12],
        [0.14, 0.17],
        [-0.14, 0.17],
        [-0.22, 0.12],
      ], 0.024), 0.036, { bevel: 0.008 });
    });
    // Rubber seat cushion and contoured backrest pad.
    m.use(EMP_F.rubber);
    m.at([0, 0.605, 0.86], null, () => {
      m.top(poly([
        [-0.18, -0.13],
        [0.18, -0.13],
        [0.2, 0.1],
        [0.12, 0.15],
        [-0.12, 0.15],
        [-0.2, 0.1],
      ], 0.03), 0.035, { bevel: 0.012 });
    });
    m.at([0, 0.86, 1.03], [-0.18, 0, 0], () => {
      m.front(poly([
        [-0.17, -0.1],
        [0.17, -0.1],
        [0.19, 0.06],
        [0.12, 0.12],
        [-0.12, 0.12],
        [-0.19, 0.06],
      ], 0.025), 0.05, { bevel: 0.014 });
    });
    // Footrest stirrups ahead of the seat.
    m.use(EMP_F.steelDark);
    for (const sx of [-1, 1]) {
      strutBetween(m, [sx * 0.2, 0.3, 0.26], [sx * 0.27, 0.25, 0.42], 0.016, 0.016, 8);
      m.at([sx * 0.28, 0.24, 0.43], [0.2, 0, 0], () => {
        m.box(0.11, 0.022, 0.16, 0.004);
      });
    }

    // ---- Elevating twin-cannon assembly (pivots at [0, AA_PIVOT_Y, 0]) ----
    m.part('elevation', [0, AA_PIVOT_Y, 0], () => {
      // Low, chamfered twin-breech cradle: the gunner sees both barrels over it.
      m.use(EMP_F.gunmetal);
      m.at([0, 0, -0.02], null, () => {
        m.side(poly([
          [-0.36, -0.05],
          [-0.3, -0.12],
          [0.26, -0.12],
          [0.32, -0.05],
          [0.3, 0.05],
          [0.22, 0.085],
          [-0.26, 0.085],
          [-0.36, 0.03],
        ], 0.012), 0.4, { bevel: 0.009 });
      });
      // Olive side armour plates on the cradle with two cut-outs each.
      m.use(EMP_F.olive);
      for (const sx of [-1, 1]) {
        m.at([sx * 0.207, -0.01, -0.03], null, () => {
          m.side(poly([
            [-0.3, -0.08],
            [0.24, -0.08],
            [0.26, 0.04],
            [0.2, 0.07],
            [-0.26, 0.07],
            [-0.32, 0.0],
          ], 0.01), 0.014, {
            bevel: 0.003,
            holes: [rect(-0.22, -0.04, -0.06, 0.035, 0.012), rect(0.0, -0.04, 0.16, 0.035, 0.012)],
          });
        });
      }

      for (const sx of [-AA_BARREL_X, AA_BARREL_X]) {
        // Flat breech dust cover over each breech.
        m.use(EMP_F.oliveDark);
        m.at([sx, 0.092, 0.0], null, () => {
          m.box(0.12, 0.018, 0.44, 0.005);
        });
        // Heavy recoil buffer spring sleeve around each barrel root.
        m.use(EMP_F.steelDark);
        m.at([sx, 0.0, -0.44], null, () => {
          m.cyl(0.056, 0.34, 16, 0.008);
        });
        // Curved box magazine on the outside of each breech, slanted out, brass rounds showing at its lips.
        const out = sx > 0 ? 1 : -1;
        m.at([out * 0.29, 0.0, -0.36], [0, 0, -out * 0.22], () => {
          m.use(EMP_F.olive);
          m.front(poly([
            [-0.05, -0.1],
            [0.05, -0.1],
            [0.06, 0.06],
            [0.035, 0.085],
            [-0.035, 0.085],
            [-0.06, 0.06],
          ], 0.01), 0.2, { bevel: 0.005 });
          m.use(EMP_F.oliveDark);
          for (const rz of [-0.06, 0.0, 0.06]) {
            m.at([out * 0.062, -0.01, rz], null, () => {
              m.box(0.008, 0.14, 0.016, 0.002);
            });
          }
          m.use(EMP_F.brass);
          for (let c = 0; c < 4; c++) {
            m.at([0, 0.09, -0.075 + c * 0.05], null, () => {
              m.cyl(0.015, 0.04, 8, 0.002);
            });
          }
        });
      }

      // ---- Left & right independently recoiling 30 mm barrels ----
      const buildBarrel = (name: 'barrelL' | 'barrelR', sx: number) => {
        m.part(name, [sx, 0.0, -0.32], () => {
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

      // ---- Ring sight round the aim point: open centre, on a short stalk below the ring ----
      m.at([0, AA_SIGHT_Y, -0.3], null, () => {
        m.use(EMP_F.steelDark);
        // Stalk from the cradle top up to the bottom of the ring.
        strutBetween(m, [0, 0.09 - AA_SIGHT_Y, 0.03], [0, -AA_SIGHT_R, 0], 0.012, 0.01, 8);
        const addRing = (radius: number, thick: number) => {
          const pts: [number, number, number][] = [];
          for (let i = 0; i <= 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            pts.push([Math.cos(a) * radius, Math.sin(a) * radius, 0]);
          }
          m.tube(pts, thick, { seg: 8, closed: true });
        };
        m.use(EMP_F.gunmetal);
        addRing(AA_SIGHT_R, 0.0055);
        // Four short spokes from the outer ring to the lead ring; the middle stays clear.
        m.use(EMP_F.steelBright);
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
          strutBetween(
            m,
            [Math.cos(a) * AA_SIGHT_R, Math.sin(a) * AA_SIGHT_R, 0],
            [Math.cos(a) * AA_SIGHT_R * 0.5, Math.sin(a) * AA_SIGHT_R * 0.5, 0],
            0.0022,
            0.0022,
            6,
          );
        }
        // Thin inset cold-cyan lead ring.
        m.glow('cyan', () => {
          addRing(AA_SIGHT_R * 0.5, 0.0024);
        });
      });

      // ---- Handlebar: two vertical rubber grips on a bent bar behind the cradle ----
      m.use(EMP_F.steelDark);
      for (const sx of [-1, 1]) {
        // Arm from the cradle's rear corner out and back to the grip.
        strutBetween(m, [sx * 0.17, -0.06, 0.26], [sx * AA_GRIP_X, AA_GRIP_Y - 0.1, AA_GRIP_Z], 0.016, 0.015, 10);
        strutBetween(m, [sx * 0.17, 0.04, 0.26], [sx * AA_GRIP_X, AA_GRIP_Y + 0.1, AA_GRIP_Z], 0.013, 0.012, 10);
        // Grip ferrules.
        m.use(EMP_F.steelBright);
        for (const gy of [-1, 1]) {
          m.at([sx * AA_GRIP_X, AA_GRIP_Y + gy * 0.095, AA_GRIP_Z], [-Math.PI / 2, 0, 0], () => {
            m.cyl(0.03, 0.016, 14, 0.003);
          });
        }
        // Ribbed rubber grip.
        m.use(EMP_F.rubber);
        m.at([sx * AA_GRIP_X, AA_GRIP_Y, AA_GRIP_Z], [-Math.PI / 2, 0, 0], () => {
          m.lathe([
            [0, 0.088, 0],
            [0.022, 0.088, 0.004],
            [0.025, 0.07, 0.003],
            [0.021, 0.045, 0.003],
            [0.025, 0.02, 0.003],
            [0.021, -0.005, 0.003],
            [0.025, -0.03, 0.003],
            [0.021, -0.055, 0.003],
            [0.026, -0.075, 0.003],
            [0.022, -0.088, 0.004],
            [0, -0.088, 0],
          ], 16);
        });
        // Brass thumb trigger on the inside top of each grip.
        m.use(EMP_F.brass);
        m.at([sx * (AA_GRIP_X - 0.03), AA_GRIP_Y + 0.07, AA_GRIP_Z - 0.01], null, () => {
          m.box(0.022, 0.024, 0.018, 0.003);
        });
        m.use(EMP_F.steelDark);
      }
      // Cross bar tying the two grips below the hands.
      strutBetween(m, [-AA_GRIP_X, AA_GRIP_Y - 0.1, AA_GRIP_Z], [AA_GRIP_X, AA_GRIP_Y - 0.1, AA_GRIP_Z], 0.013, 0.013, 10);
    });
  });

  const model = new Model(m, kit.mats, { glows: { cyan: EMP_GLOW_CYAN } });

  // Alternating muzzle sockets on the recoiling left and right barrels.
  model.socket('muzzleL', [0, 0, -1.42], [0, 0, 0], 'barrelL');
  model.socket('muzzleR', [0, 0, -1.42], [0, 0, 0], 'barrelR');

  // Hand sockets authored via `Model.grasp` directly on the left & right vertical rubber grips (`elevation` space).
  model.grasp('handL', [-AA_GRIP_X, AA_GRIP_Y, AA_GRIP_Z], [1, 0, 0], [0, 0, -1], 'elevation');
  model.grasp('handR', [AA_GRIP_X, AA_GRIP_Y, AA_GRIP_Z], [-1, 0, 0], [0, 0, -1], 'elevation');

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
