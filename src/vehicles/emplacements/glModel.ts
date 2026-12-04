/**
 * Procedural Belt-Fed 40 mm Automatic Grenade Launcher Mount model (original design).
 *
 * Dimensions & features (all within spec ±15 %):
 * - Low heavy tripod with receiver centered at 1.00 m off the ground (`GL_PIVOT_Y = 1.00`),
 *   three splayed chamfered steel legs with spade feet & traverse-and-elevation bar.
 * - Heavy bevelled 40 mm receiver with top hinged feed cover (`parts.feedCover`, flips open on 4 s reload!),
 *   recoiling fluted barrel + bolt group (`parts.recoil`), side cocking handle & bottom ejection chute.
 * - Rear twin spade grips with matte black rubber vertical handles (`handL`, `handR`) and central brass thumb trigger.
 * - Flip-up graduated ladder sight on top of the feed cover with thin cyan inset reference tick.
 * - Left-side removable olive steel ammo can (`parts.ammoCan`) feeding a visible articulated curving belt
 *   (`parts.belt`) of 40 mm brass-cased gold-nose grenades into the left feedway!
 *
 * Convention: `root` sits on the floor (`y = 0`), downrange at `yaw = 0` is `-Z`, right `+X`, up `+Y`.
 */
import * as THREE from 'three';
import { Kit } from '../../weapons/viewmodels/kit/kit';
import { Model } from '../../weapons/viewmodels/kit/model';
import { poly, rect } from '../../weapons/viewmodels/kit/shapes';
import { disposeGroupGeometries, EMP_F, EMP_GLOW_CYAN, strutBetween } from './kit';
import type { EmplacementModelRig } from './types';

/** Receiver centerline height above the ground (~1.0 m as specified). */
export const GL_PIVOT_Y = 1.0;

export function buildGlModel(kit: Kit): EmplacementModelRig {
  const m = kit.mesher();

  // ---- Static base: low heavy 3-legged tripod supporting the receiver at ~1.0 m ----------------
  m.part('base', [0, 0, 0], () => {
    const hubY = 0.62;
    // Central pintle hub collar & elevation pedestal post.
    m.use(EMP_F.steelDark);
    m.at([0, hubY, 0], [-Math.PI / 2, 0, 0], () => {
      m.lathe([
        [0, -0.07, 0],
        [0.092, -0.06, 0.008],
        [0.105, 0.0, 0.008],
        [0.088, 0.08, 0.006],
        [0.056, 0.12, 0.005],
        [0.056, 0.24, 0.005],
        [0, 0.24, 0],
      ], 18);
    });

    // Three splayed tubular tripod legs: one forward (-Z) and two rear-angled legs leaving clear gunner stance.
    const feet: readonly (readonly [number, number, number])[] = [
      [0, 0.022, -0.78],
      [-0.64, 0.022, 0.64],
      [0.64, 0.022, 0.64],
    ];
    for (let i = 0; i < feet.length; i++) {
      const f = feet[i]!;
      const top: readonly [number, number, number] = [f[0] * 0.12, hubY, f[2] * 0.12];
      m.use(EMP_F.olive);
      strutBetween(m, top, f, 0.032, 0.026, 12);
      // Lower locking sleeve collar.
      m.use(EMP_F.steelDark);
      strutBetween(m, [
        top[0] * 0.48 + f[0] * 0.52,
        top[1] * 0.48 + f[1] * 0.52,
        top[2] * 0.48 + f[2] * 0.52,
      ], [
        top[0] * 0.30 + f[0] * 0.70,
        top[1] * 0.30 + f[1] * 0.70,
        top[2] * 0.30 + f[2] * 0.70,
      ], 0.036, 0.034, 12);
      // Bevelled steel spade foot pad.
      const fyaw = Math.atan2(f[0], f[2]);
      m.at([f[0], 0.016, f[2]], [0, fyaw, 0], () => {
        m.top(poly([
          [-0.068, -0.075],
          [0.068, -0.075],
          [0.056, 0.088],
          [-0.056, 0.088],
        ], 0.008), 0.028, { bevel: 0.004 });
      });
    }

    // Rear traverse-and-elevation (T&E) cross-bar between the two rear legs.
    m.use(EMP_F.steelBright);
    strutBetween(m, [-0.40, 0.28, 0.40], [0.40, 0.28, 0.40], 0.015, 0.015, 10);
    // Clamping collar on T&E bar.
    m.use(EMP_F.gunmetal);
    m.at([0, 0.28, 0.40], [0, Math.PI / 2, 0], () => {
      m.cyl(0.028, 0.09, 10, 0.004);
    });
  });

  // ---- Traversing turret yoke (rotates on Y with GL yaw) ---------------------------------------
  m.part('turret', [0, 0, 0], () => {
    // Pintle cradle yoke rising from pedestal top (y = 0.84) to receiver trunnion (GL_PIVOT_Y = 1.00).
    m.use(EMP_F.gunmetal);
    m.at([0, 0.86, 0], [-Math.PI / 2, 0, 0], () => {
      m.cyl(0.058, 0.085, 14, 0.006);
    });
    // Twin yoke arms hugging the receiver cradle.
    m.use(EMP_F.steelDark);
    for (const sx of [-0.115, 0.115]) {
      m.at([sx, 0.94, 0], null, () => {
        m.side(poly([
          [-0.068, -0.08],
          [0.068, -0.08],
          [0.048, 0.08],
          [-0.048, 0.08],
        ], 0.008), 0.028, { bevel: 0.004 });
      });
    }
    m.at([0, 0.88, 0], null, () => {
      m.box(0.24, 0.036, 0.13, 0.005);
    });

    // ---- Elevating 40 mm GL assembly (pivots at [0, GL_PIVOT_Y, 0]) ----
    m.part('elevation', [0, GL_PIVOT_Y, 0], () => {
      // Heavy bevelled main receiver housing (gunmetal + olive side armor panels).
      m.use(EMP_F.gunmetal);
      m.at([0, 0.01, 0.04], null, () => {
        m.side(poly([
          [-0.36, -0.088],
          [0.36, -0.088],
          [0.39, -0.022],
          [0.34, 0.082],
          [-0.30, 0.088],
          [-0.38, 0.042],
        ], 0.010), 0.185, { bevel: 0.007 });
      });

      // Olive side receiver stiffening plates & feed tray apron.
      m.use(EMP_F.olive);
      for (const sx of [-0.098, 0.098]) {
        m.at([sx, 0.0, 0.06], null, () => {
          m.side(rect(-0.23, -0.055, 0.23, 0.055, 0.008), 0.016, { bevel: 0.003 });
        });
      }
      // Left-side steel feed throat guide + ammo can hanger bracket.
      m.use(EMP_F.steelDark);
      m.at([-0.145, -0.02, -0.04], null, () => {
        m.box(0.11, 0.065, 0.18, 0.005);
      });
      // Right-side charging handle & lower casing ejection chute.
      m.use(EMP_F.steelBright);
      m.at([0.135, 0.02, 0.12], [0, Math.PI / 2, 0], () => {
        m.cyl(0.013, 0.075, 8, 0.002);
      });
      m.use(EMP_F.rubber);
      m.at([0.175, 0.02, 0.12], [-Math.PI / 2, 0, 0], () => {
        m.cyl(0.018, 0.062, 10, 0.004);
      });
      m.use(EMP_F.steelDark);
      m.at([0.0, -0.10, -0.02], [0.22, 0, 0], () => {
        m.box(0.11, 0.055, 0.16, 0.004);
      });

      // ---- Recoiling 40 mm heavy barrel & muzzle shroud (`parts.recoil`) ----
      m.part('recoil', [0, 0.015, -0.32], () => {
        // Perforated barrel jacket + stepped heavy 40 mm barrel + flared flash hider.
        m.use(EMP_F.gunmetal);
        m.lathe([
          [0, 0.0, 0],
          [0.058, 0.0, 0.005],
          [0.058, -0.18, 0.005],
          [0.044, -0.20, 0.004],
          [0.044, -0.24, 0.002],
          [0.049, -0.26, 0.002],
          [0.042, -0.28, 0.002],
          [0.048, -0.30, 0.002],
          [0.040, -0.33, 0.004],
          [0.036, -0.52, 0.004],
          [0.045, -0.55, 0.004],
          [0.045, -0.61, 0.004],
          [0.026, -0.61, 0.003],
          [0.024, -0.44, 0],
          [0, -0.44, 0],
        ], 20);
        // Deep dark 40 mm bore cavity.
        m.use(EMP_F.bore);
        m.at([0, 0, -0.46], null, () => {
          m.cyl(0.023, 0.02, 14);
        });
        // Front sight post bracket near muzzle.
        m.use(EMP_F.steelDark);
        m.at([0, 0.068, -0.48], null, () => {
          m.front(poly([
            [-0.028, -0.025],
            [0.028, -0.025],
            [0.022, 0.042],
            [0.012, 0.042],
            [0.010, -0.005],
            [-0.010, -0.005],
            [-0.012, 0.042],
            [-0.022, 0.042],
          ], 0.002), 0.028, { bevel: 0.002 });
        });
      });

      // ---- Hinged top feed cover + flip-up ladder sight (`parts.feedCover`) ----
      // Pivots at front hinge [0, 0.095, -0.24] so positive X rotation flips the cover open upward on reload!
      m.part('feedCover', [0, 0.095, -0.24], () => {
        m.use(EMP_F.oliveDark);
        m.at([0, 0.015, 0.24], null, () => {
          m.side(poly([
            [-0.24, -0.015],
            [0.24, -0.015],
            [0.22, 0.024],
            [-0.20, 0.024],
          ], 0.005), 0.175, { bevel: 0.004 });
        });
        // Steel hinge knuckles at front and rear latch tab.
        m.use(EMP_F.steelDark);
        m.at([0, 0.0, 0.0], [0, Math.PI / 2, 0], () => {
          m.cyl(0.016, 0.18, 10, 0.003);
        });
        m.use(EMP_F.steelBright);
        m.at([0, 0.032, 0.45], null, () => {
          m.box(0.056, 0.018, 0.034, 0.003);
        });

        // ---- Graduated flip-up ladder sight mounted on top of the feed cover ----
        m.at([0, 0.036, 0.34], null, () => {
          // Sight base ears.
          m.use(EMP_F.steelDark);
          m.box(0.072, 0.024, 0.054, 0.003);
          // Twin vertical ladder rails (height 0.145 m).
          m.use(EMP_F.gunmetal);
          for (const sx of [-0.028, 0.028]) {
            m.at([sx, 0.082, 0], null, () => {
              m.box(0.009, 0.15, 0.012, 0.002);
            });
          }
          // Top bridge & 4 graduated range rungs (50 / 100 / 150 / 200 m).
          m.at([0, 0.154, 0], null, () => {
            m.box(0.065, 0.010, 0.012, 0.002);
          });
          m.use(EMP_F.steelBright);
          for (let r = 0; r < 4; r++) {
            const ry = 0.042 + r * 0.028;
            m.at([0, ry, 0], null, () => {
              m.box(0.048, 0.0045, 0.006, 0.001);
            });
          }
          // Thin inset cold-cyan optical notch reference tick on the sliding aperture bar.
          m.glow('cyan', () => {
            m.at([0, 0.098, 0.004], null, () => {
              m.box(0.022, 0.0035, 0.003);
            });
          });
        });
      });

      // ---- Rear twin spade grips + central brass thumb trigger ----
      m.use(EMP_F.steelDark);
      // Heavy rear backplate & horizontal cross-bars connecting the two spade grips.
      m.at([0, 0.0, 0.42], null, () => {
        m.box(0.26, 0.032, 0.036, 0.005);
      });
      m.at([0, 0.078, 0.45], null, () => {
        m.box(0.26, 0.018, 0.032, 0.004);
      });
      m.at([0, -0.078, 0.45], null, () => {
        m.box(0.26, 0.018, 0.032, 0.004);
      });
      // Matte black rubber vertical spade grip handles (x = ±0.115, y = 0.0, z = +0.465).
      for (const sx of [-0.115, 0.115]) {
        m.use(EMP_F.rubber);
        m.at([sx, 0.0, 0.465], [-Math.PI / 2, 0, 0], () => {
          m.cyl(0.020, 0.152, 12, 0.005);
        });
      }
      // Central brass butterfly / thumb trigger bar right between the two spade grips!
      m.use(EMP_F.brass);
      m.at([0, 0.022, 0.455], null, () => {
        m.front(poly([
          [-0.042, -0.024],
          [0.042, -0.024],
          [0.034, 0.026],
          [-0.034, 0.026],
        ], 0.005), 0.022, { bevel: 0.003 });
      });

      // ---- Removable left-side 48-round olive ammo can (`parts.ammoCan`) ----
      m.part('ammoCan', [-0.25, -0.10, -0.04], () => {
        // Bevelled steel 40 mm ammo box with vertical ribs, lid latch & wire carry handle.
        m.use(EMP_F.olive);
        m.box(0.16, 0.25, 0.34, 0.008);
        // Lid rim collar on top of ammo can.
        m.use(EMP_F.oliveDark);
        m.at([0, 0.125, 0], null, () => {
          m.box(0.172, 0.034, 0.352, 0.005);
        });
        // Three stamped structural stiffening ribs on outer face.
        for (const rz of [-0.09, 0, 0.09]) {
          m.at([-0.083, -0.01, rz], null, () => {
            m.box(0.012, 0.17, 0.022, 0.002);
          });
        }
        // Steel latch clamp & front carry handle.
        m.use(EMP_F.steelDark);
        m.at([0, 0.09, 0.176], null, () => {
          m.box(0.044, 0.068, 0.018, 0.003);
        });
        m.use(EMP_F.brass);
        // Stencil accent bar on outer can face (no logos, just ordnance band).
        m.at([-0.084, 0.068, 0], null, () => {
          m.box(0.004, 0.018, 0.24, 0.001);
        });
      });

      // ---- Visible curving belt of 40 mm grenades (`parts.belt`) feeding from can into receiver ----
      m.part('belt', [0, 0, -0.04], () => {
        const rounds = 7;
        for (let i = 0; i < rounds; i++) {
          const t = i / (rounds - 1);
          // Smooth catenary curve from top of ammo can (-0.23, 0.02) up into left feedway (-0.10, 0.045).
          const bx = -0.23 + t * 0.135;
          const by = 0.015 + Math.sin(t * Math.PI * 0.82) * 0.055 + t * 0.018;
          const roll = -0.68 + t * 0.62;
          m.at([bx, by, 0], [0, 0, roll], () => {
            // Steel disintegrating belt link collar.
            m.use(EMP_F.steelDark);
            m.at([0, 0, 0.015], null, () => {
              m.box(0.044, 0.022, 0.042, 0.002);
            });
            // 40 mm brass cartridge casing.
            m.use(EMP_F.brass);
            m.at([0, 0, 0.045], null, () => {
              m.cyl(0.018, 0.058, 10, 0.003);
            });
            // Olive skirt + gold-anodized HE grenade dome nose pointing downrange (-Z).
            m.use(EMP_F.fuze);
            m.at([0, 0, -0.022], null, () => {
              m.lathe([
                [0, 0.0, 0],
                [0.018, 0.0, 0.002],
                [0.017, -0.022, 0.008],
                [0.009, -0.038, 0.005],
                [0, -0.041, 0],
              ], 10);
            });
          });
        }
      });
    });
  });

  const model = new Model(m, kit.mats, { glows: { cyan: EMP_GLOW_CYAN } });

  // Muzzle socket at the 40 mm barrel exit.
  model.socket('muzzle', [0, 0, -0.63], [0, 0, 0], 'recoil');

  // Hand sockets authored via `Model.grasp`:
  // Left & right hands wrap around the rear spade grips (`elevation` space), thumbs facing up toward the brass thumb trigger!
  model.grasp('handL', [-0.115, 0.0, 0.465], [1, 0, 0], [0, 0, -1], 'elevation');
  model.grasp('handR', [0.115, 0.0, 0.465], [-1, 0, 0], [0, 0, -1], 'elevation');
  // Alternate left-hand socket on the ammo can outer side/top during the 4 s reload can swap!
  model.grasp('handLCan', [-0.08, 0.08, 0.06], [1, -0.35, 0], [0, 0.2, -0.95], 'ammoCan');

  // ---- Charred wreck silhouette ----
  const wm = kit.mesher();
  wm.use(EMP_F.charred);
  wm.at([0, 0.24, 0], [0.4, 0.25, 0.3], () => {
    wm.cyl(0.08, 0.14, 10, 0.005);
  });
  strutBetween(wm, [0, 0.22, 0], [0.05, 0.04, -0.68], 0.026, 0.022, 8);
  strutBetween(wm, [0, 0.22, 0], [-0.56, 0.04, 0.54], 0.026, 0.022, 8);
  strutBetween(wm, [0, 0.22, 0], [0.58, 0.04, 0.50], 0.026, 0.022, 8);
  wm.use(EMP_F.scorch);
  // Scorched GL receiver & crumpled ammo box beside tripod.
  wm.at([-0.14, 0.12, -0.24], [0.22, 0.55, 0.35], () => {
    wm.box(0.20, 0.18, 0.62, 0.01);
  });
  wm.at([-0.46, 0.08, 0.08], [0.15, -0.6, 0.8], () => {
    wm.box(0.16, 0.24, 0.32, 0.01);
  });
  const wreckModel = new Model(wm, kit.mats);
  wreckModel.root.name = 'gl-wreck';
  wreckModel.root.visible = false;

  const root = new THREE.Group();
  root.name = 'emplacement-gl';
  root.add(model.root, wreckModel.root);

  return {
    kind: 'gl',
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
