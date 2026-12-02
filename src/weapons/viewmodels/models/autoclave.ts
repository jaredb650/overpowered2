/**
 * The Bellows (weapon id `autoclave`): a two-way pressure instrument. A heavy dark-steel and off-white enamel compressor
 * body with profiled cooling fins, copper pressure lines, an analog pressure gauge, a small reservoir tank under a carry
 * rail and an underslung power cell; and, at the front, what it is named for: a pleated rubber bellows boot between the
 * receiver and a flared horn, a dark driver cone seated in the horn's mouth, and a steel hoop standing off the mouth on
 * three struts. On a shockwave the horn is thrown forward (the boot stretches) and the cone punches out; while it carries
 * something the horn is drawn back (the boot gathers) and the cone trembles. The only light is warm and thin: a line round
 * the cone's lip, a line inside the hoop, and the vents, all dark at rest. Origin at the top of the rear grip.
 */
import * as THREE from 'three';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { curve, poly, rect, slotRow, type V2 } from '../kit/shapes';
import { clampBand, hexBolt, hexX, hose, rivet, screwX } from '../kit/details';
import { outCubic } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';

const BORE_Y = 0.056;
/** Industrial enamel: warm off-white contrasting dark steel and raw copper. */
const CERAMIC: Finish = { color: 0xd6d2c8, rough: 0.38, metal: 0.05, wear: 0.85 };
const CERAMIC_TRIM: Finish = { color: 0x30343a, rough: 0.48, metal: 0.25, wear: 0.55 };
/** The driver cone: a matte dark fibre, darker and rougher than the rubber round it. */
const CONE: Finish = { color: 0x14161a, rough: 0.82, metal: 0.02, wear: 0.25 };

/** Analog pressure dial leaned back toward the camera eye; needle rotates around that lean. */
const DIAL_TILT = -Math.PI / 2 + 0.42;
const DIAL_AXIS = new THREE.Vector3(0, -Math.sin(DIAL_TILT), Math.cos(DIAL_TILT));
const DIAL_POS: readonly [number, number, number] = [-0.022, 0.125, 0.048];
const DIAL_SWEEP = 3.8;

/** Where the receiver's collar ends and the boot begins, the boot's length at rest, and so where the horn's neck is. */
const BOOT_Z = -0.352;
const BOOT_LEN = 0.045;
const HORN_Z = BOOT_Z - BOOT_LEN;
/** The front of the hoop, from the horn's neck: the muzzle. */
const HOOP_Z = -0.178;
/** Seconds between two shockwaves (the weapon row's `interval`): the gauge climbs back over it. */
const RECHARGE = 0.55;

const GLOWS: Record<string, readonly [number, number]> = {
  coil: [0xff8a2a, 2.6],
  hoop: [0xffa040, 2.4],
  ventGlow: [0xff5014, 1.8],
  cellLed: [0xffa030, 2.2],
};

function chassis(m: Mesher): void {
  // Heavy dark-steel compressor spine: stepped industrial block tapering forward to the bellows collar.
  m.use(F.steelDark);
  m.side(
    poly([
      [0.19, 0.004], [0.195, 0.088, 0.008], [0.155, 0.114, 0.012],
      [0.01, 0.116, 0.014], [-0.21, 0.112, 0.012], [-0.285, 0.096, 0.008],
      [-0.31, 0.068, 0.006], [-0.31, 0.024, 0.006], [-0.275, 0.002, 0.008],
      [-0.04, -0.004, 0.008], [0.025, 0.004, 0.006],
    ], 0.003),
    0.068,
    { bevel: 0.0026, smooth: 34 },
  );

  // Off-white enamel side cowls with slotted vent cut-outs over a dark chamber that glows warm only while it works.
  const cowlProfile = poly([
    [0.155, 0.022], [0.155, 0.084, 0.008], [0.128, 0.104, 0.008],
    [-0.03, 0.105, 0.008], [-0.055, 0.088, 0.006], [-0.055, 0.022, 0.006],
  ], 0.003);
  const ventSlots = slotRow(0.0, 0.064, 0.092, 0.064, 5, 0.032, 0.0065, Math.PI / 2);
  m.use(CERAMIC);
  m.mirror(() => {
    m.at([0.0345, 0, 0], null, () => m.side(cowlProfile, 0.0042, { bevel: 0.0012, holes: ventSlots }));
    // Forward enamel nose saddle capping the front block.
    m.at([0.029, 0.098, -0.175], null, () =>
      m.side(poly([[-0.082, -0.012], [0.082, -0.012], [0.072, 0.016, 0.005], [-0.072, 0.016, 0.005]], 0.002), 0.014, { bevel: 0.0014 }),
    );
  });

  // Dark recess, and a warm glow seen only through the vent slots on a pulse or while it carries.
  m.use(F.black);
  m.mirror(() => m.at([0.0332, 0.064, 0.046], null, () => m.box(0.0014, 0.038, 0.108, 0)));
  m.glow('ventGlow', () => {
    m.mirror(() => m.at([0.0338, 0.064, 0.046], null, () => m.box(0.0012, 0.028, 0.094, 0)));
  });

  // Top pressure deck bridging the rear instrument bay and the forward block.
  m.use(CERAMIC);
  m.at([0, 0.116, -0.04], null, () =>
    m.front(poly([[-0.031, -0.004], [0.031, -0.004], [0.026, 0.006, 0.003], [-0.026, 0.006, 0.003]], 0.002), 0.25, { bevel: 0.0014 }),
  );
  // Industrial rivets & hex fasteners along both flanks.
  m.mirror(() => {
    hexX(m, 0.0368, 0.096, 0.132, 1, 0.0028, F.steel);
    hexX(m, 0.0368, 0.03, 0.132, 1, 0.0028, F.steel);
    screwX(m, 0.0368, 0.095, -0.036, 1, 0.0022);
    screwX(m, 0.0368, 0.03, -0.036, 1, 0.0022);
    screwX(m, 0.0352, 0.088, -0.255, 1, 0.0022);
    screwX(m, 0.0352, 0.024, -0.255, 1, 0.0022);
  });

  // Camera-facing industrial decals on the left ceramic cowl and forward steel cheek.
  m.at([-0.0372, 0.035, 0.056], [0, -Math.PI / 2, 0], () => m.decal('hv', 0.068, 0.011, 0xd8b246));
  m.at([-0.0372, 0.094, 0.052], [0, -Math.PI / 2, 0], () => m.decal('press', 0.07, 0.0105, 0x2c3036));
  m.at([-0.0372, 0.035, -0.018], [0, -Math.PI / 2, 0], () => m.decal('warn', 0.016, 0.016, 0xd8b246));
  m.at([-0.0352, 0.056, -0.278], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.034, 0.012, 0xd8b246));

  // Twin lateral cooling fin arrays along the compressor body (profiled bevelled fins, not plain boxes).
  const finShape: V2[] = poly([
    [0.032, 0.024], [0.052, 0.032, 0.003], [0.054, 0.078, 0.003], [0.044, 0.092, 0.003], [0.032, 0.092],
  ], 0.0018);
  for (let i = 0; i < 11; i++) {
    const z = -0.078 - i * 0.0155;
    m.use(i % 2 === 0 ? F.steelDark : CERAMIC_TRIM);
    m.mirror(() => m.at([0, 0, z], null, () => m.front(finShape, 0.0042, { bevel: 0.0009 })));
  }

  // Twin copper pressure lines threading through the cooling fins and looping into the bellows collar.
  m.mirror(() => {
    m.use(F.copper);
    m.tube(
      [
        [0.028, 0.088, -0.052],
        [0.046, 0.084, -0.085],
        [0.048, 0.084, -0.245],
        [0.044, 0.076, -0.295],
        [0.034, BORE_Y + 0.018, -0.335],
      ],
      0.0044,
      { seg: 10, samples: 26 },
    );
    m.tube(
      [
        [0.028, 0.036, -0.052],
        [0.045, 0.038, -0.085],
        [0.046, 0.038, -0.245],
        [0.039, 0.042, -0.295],
        [0.032, BORE_Y - 0.018, -0.335],
      ],
      0.0038,
      { seg: 10, samples: 26 },
    );
    // Brass hex compression unions anchoring the copper tubes at both ends.
    m.use(F.brass);
    for (const y of [0.084, 0.038]) {
      for (const z of [-0.072, -0.252]) {
        m.at([0.046, y, z], null, () =>
          m.lathe([[0.0044, 0.006, 0], [0.0074, 0.006], [0.0074, -0.006], [0.0044, -0.006, 0]], 6, { chamfer: 0.0007 }),
        );
      }
    }
  });

  // Top carry rails either side of the reservoir.
  m.use(F.steelDark);
  m.mirror(() => {
    m.tube(
      [[0.028, 0.116, -0.095], [0.03, 0.14, -0.115], [0.03, 0.14, -0.24], [0.026, 0.112, -0.268]],
      0.0034,
      { seg: 8, samples: 16 },
    );
  });

  // The reservoir: a small enamel pressure tank lying on the deck between the rails, domed at both ends, held down by two
  // steel straps, with a brass valve at its nose and a copper line down into the body.
  m.at([0, 0.1372, -0.178], null, () => {
    m.use(CERAMIC);
    m.lathe(
      [
        [0, 0.062, 0], [0.008, 0.06], [0.0128, 0.054], [0.0142, 0.046], [0.0142, -0.046], [0.0128, -0.054], [0.008, -0.06], [0, -0.062, 0],
      ],
      22,
      { chamfer: 0.0006, smooth: 40 },
    );
    for (const z of [-0.03, 0.03]) m.at([0, 0, z], null, () => clampBand(m, 0.0146, 0.007, F.steelDark));
    m.use(F.brass);
    m.lathe([[0, -0.06, 0], [0.0048, -0.06], [0.0048, -0.067], [0.0062, -0.067], [0.0062, -0.073], [0.003, -0.075], [0, -0.075, 0]], 6, { chamfer: 0.0005 });
    m.at([-0.0144, 0, 0.008], [0, -Math.PI / 2, 0], () => m.decal('press', 0.05, 0.0075, 0x2c3036));
  });
  m.use(F.copper);
  m.tube([[0, 0.1372, -0.252], [0, 0.134, -0.268], [0.004, 0.12, -0.282], [0.006, 0.106, -0.292]], 0.0026, { seg: 8, samples: 14 });
}

function instruments(m: Mesher): void {
  // 1) Analog pressure dial on the upper-left shoulder (tilted toward the player eye).
  m.use(F.steelDark);
  m.at([DIAL_POS[0], DIAL_POS[1] - 0.012, DIAL_POS[2] - 0.003], null, () =>
    m.lathe([[0, 0.01, 0], [0.015, 0.01], [0.018, -0.008], [0, -0.008, 0]], 16),
  );
  m.at([DIAL_POS[0], DIAL_POS[1], DIAL_POS[2]], [DIAL_TILT, 0, 0], () => {
    m.use(F.brass);
    m.lathe([[0.0185, 0.003, 0], [0.0218, 0.0022], [0.0218, -0.008], [0.0185, -0.008, 0]], 26);
    m.use(F.white);
    m.cyl(0.0184, 0.002, 24, 0);
    m.at([0, 0, 0.0012], null, () => m.decal('dial', 0.033, 0.033, 0x20242a));
    m.glass(() => m.at([0, 0, 0.0036], null, () => m.cyl(0.0184, 0.0004, 24, 0)));
  });

  // Live rotating needle part on the pressure dial.
  m.part('needle', [DIAL_POS[0], DIAL_POS[1] + 0.0012, DIAL_POS[2] - 0.0004], () => {
    m.at([0, 0, 0], [DIAL_TILT, 0, 0], () => {
      m.use(F.red);
      m.at([0, 0.0064, 0.0026], null, () => m.box(0.0011, 0.0145, 0.0005, 0));
      m.use(F.steelDark);
      m.at([0, 0, 0.0026], null, () => m.cyl(0.002, 0.001, 10, 0));
    });
  });

  // 2) Angled status readout screen on the rear deck.
  m.at([0.008, 0.118, 0.132], [-Math.PI / 2 + 0.34, 0, 0], () => {
    m.use(CERAMIC_TRIM);
    m.prism(rect(-0.029, -0.019, 0.029, 0.019, 0.003), 0.0042, { bevel: 0.001 });
    m.use(F.black);
    m.at([0, 0, 0.0016], null, () => m.prism(rect(-0.026, -0.016, 0.026, 0.016, 0.0014), 0.001, { bevel: 0 }));
    m.at([0, 0, 0.0026], null, () => m.screen('ammo', 0.05, 0.03));
  });
}

function emitter(m: Mesher): void {
  // Heavy bolted flange collar on the receiver, where the boot is clamped.
  m.at([0, BORE_Y, 0], null, () => {
    m.use(F.steelDark);
    m.lathe(
      [
        [0.024, -0.305, 0], [0.044, -0.305], [0.046, -0.312],
        [0.046, -0.326], [0.036, -0.33], [0.034, BOOT_Z], [0.026, BOOT_Z, 0],
      ],
      28,
      { chamfer: 0.0012 },
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      m.at([Math.cos(a) * 0.039, Math.sin(a) * 0.039, -0.327], [0, Math.PI, 0], () => hexBolt(m, 0.0026, F.steel));
    }
  });

  // The bellows boot: five rubber pleats between the collar and the horn's neck. Its pivot is its rear end, so the clip
  // stretches and gathers it along the bore with the horn's travel.
  m.part('boot', [0, BORE_Y, BOOT_Z], () => {
    const pleats = 5;
    const step = BOOT_LEN / pleats;
    const profile: [number, number, number?][] = [[0.028, 0, 0], [0.036, 0]];
    for (let i = 0; i < pleats; i++) {
      profile.push([0.0475, -(i + 0.5) * step]);
      profile.push([0.0365, -(i + 1) * step]);
    }
    profile.push([0.028, -BOOT_LEN, 0]);
    m.use(F.rubber);
    m.lathe(profile, 30, { chamfer: 0.0009, smooth: 24 });
  });

  // The horn, and everything that rides on it: its pivot is its neck, at the boot's front end.
  m.part('horn', [0, BORE_Y, HORN_Z], () => {
    // Neck clamp holding the boot's front lip.
    m.at([0, 0, -0.005], null, () => clampBand(m, 0.0362, 0.008, F.steel));

    // Flared shell in dark steel with a rolled heavy lip, open at the front.
    m.use(F.steelDark);
    m.lathe(
      [
        [0.026, 0, 0],
        [0.036, -0.003],
        [0.05, -0.027],
        [0.066, -0.061],
        [0.079, -0.1],
        [0.084, -0.124],
        [0.083, -0.136],
        [0.075, -0.136],
        [0.072, -0.122],
        [0.06, -0.087],
        [0.044, -0.046],
        [0.029, -0.015],
        [0.018, -0.003, 0],
      ],
      32,
      { chamfer: 0.0012, smooth: 36 },
    );

    // Off-white enamel jacket band clamped round the waist of the horn.
    m.use(CERAMIC);
    m.lathe(
      [
        [0.0485, -0.024, 0],
        [0.0535, -0.0265],
        [0.0685, -0.0645],
        [0.0635, -0.067, 0],
      ],
      32,
      { chamfer: 0.0009, smooth: 30 },
    );
    m.at([0, 0, -0.046], null, () => clampBand(m, 0.061, 0.0085, F.steel));

    // The driver: a dark cone seated deep in the mouth, a pleated surround at its edge, two copper stiffening rings on its
    // face and an enamel dust cap at its centre. It is its own part: the clip punches it out on a shockwave.
    m.part('cone', [0, 0, 0], () => {
      m.use(CONE);
      m.lathe(
        [
          [0.012, -0.02, 0], [0.024, -0.02], [0.0688, -0.114], [0.0688, -0.121], [0.064, -0.1225],
          [0.022, -0.03], [0.012, -0.03, 0],
        ],
        32,
        { chamfer: 0.0006, smooth: 40 },
      );
      // Rubber roll surround bedding the cone's edge into the horn.
      m.use(F.rubber);
      m.lathe(
        [[0.0655, -0.1175, 0], [0.0715, -0.1175], [0.073, -0.121], [0.0715, -0.1245], [0.0655, -0.1245], [0.064, -0.121], [0.0655, -0.1175, 0]],
        32,
        { chamfer: 0.0008, smooth: 30 },
      );
      // Copper stiffening rings lying on the cone's slope.
      m.use(F.copper);
      for (const [r, z] of [[0.036, -0.0605], [0.051, -0.0935]] as const) {
        m.lathe(
          [[r - 0.0014, z + 0.0026, 0], [r + 0.0014, z + 0.0004], [r + 0.0014, z - 0.0016], [r - 0.0014, z + 0.0006], [r - 0.0014, z + 0.0026, 0]],
          30,
          { chamfer: 0.0004, smooth: 30 },
        );
      }
      // Enamel dust cap.
      m.use(CERAMIC);
      m.lathe([[0, -0.027, 0], [0.0215, -0.027], [0.0195, -0.038], [0.0125, -0.046], [0, -0.049, 0]], 22, { chamfer: 0.0006, smooth: 40 });
      // The one warm line on it: a thin inset ring round the cone's lip, dark at rest.
      m.glow('coil', () => {
        m.lathe([[0.0618, -0.1218, 0], [0.0636, -0.1218], [0.0636, -0.1234], [0.0618, -0.1234, 0]], 32, { chamfer: 0 });
      });
    });

    // The hoop: a steel ring standing off the mouth on three struts, the last thing the pulse passes.
    m.use(F.steelDark);
    m.lathe(
      [
        [0.0705, HOOP_Z + 0.011, 0], [0.0805, HOOP_Z + 0.011], [0.083, HOOP_Z + 0.0055], [0.0805, HOOP_Z],
        [0.0705, HOOP_Z], [0.0685, HOOP_Z + 0.0055], [0.0705, HOOP_Z + 0.011, 0],
      ],
      36,
      { chamfer: 0.0009, smooth: 30 },
    );
    m.glow('hoop', () => {
      m.lathe([[0.0676, HOOP_Z + 0.0042, 0], [0.0687, HOOP_Z + 0.0042], [0.0687, HOOP_Z + 0.0068], [0.0676, HOOP_Z + 0.0068, 0]], 36, { chamfer: 0 });
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      m.at([0, 0, 0], [0, 0, a], () => {
        m.use(F.steelDark);
        m.tube(
          [[0.0805, 0, -0.118], [0.089, 0, -0.134], [0.089, 0, HOOP_Z + 0.02], [0.0805, 0, HOOP_Z + 0.0055]],
          0.0028,
          { seg: 8, samples: 14 },
        );
        // Brass collars where each strut meets the lip and the hoop.
        m.use(F.brass);
        m.at([0.0805, 0, -0.118], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.005, 10));
        m.at([0.0815, 0, HOOP_Z + 0.0055], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.005, 10));
      });
    }
  });
}

function powerCell(m: Mesher): void {
  // Heavy underslung cradle and braided power cables feeding the cell bay.
  m.use(F.steelDark);
  for (const z of [-0.072, -0.188]) {
    m.at([0, -0.008, z], null, () => {
      const saddle = poly([
        [-0.033, 0.016], [0.033, 0.016], [0.035, -0.014, 0.004],
        [0.022, -0.018, 0.003], [-0.022, -0.018, 0.003], [-0.035, -0.014, 0.004],
      ], 0.002);
      m.front(saddle, 0.016, { bevel: 0.0012 });
    });
  }
  // Twin corrugated power hoses running cleanly under the side cowl into the lower bus (clear of decals).
  m.mirror(() => {
    hose(
      m,
      [[0.028, -0.018, -0.078], [0.044, -0.012, -0.052], [0.044, 0.008, -0.028], [0.035, 0.018, -0.014]],
      0.0046,
      14,
      F.rubber,
    );
    m.use(F.brass);
    m.at([0.035, 0.018, -0.014], [0, Math.PI / 2, 0], () => m.cyl(0.0058, 0.007, 8));
  });

  // Underslung power cell pack. It is never changed in the field: the instrument takes no ammunition.
  m.at([0, -0.042, -0.13], null, () => {
    // Chamfered core housing.
    m.use(CERAMIC_TRIM);
    m.front(
      poly([
        [-0.025, 0.026], [0.025, 0.026], [0.03, 0.012, 0.004],
        [0.028, -0.022, 0.005], [0.019, -0.028, 0.004],
        [-0.019, -0.028, 0.004], [-0.028, -0.022, 0.005], [-0.03, 0.012, 0.004],
      ], 0.002),
      0.112,
      { bevel: 0.0018 },
    );

    // Twin cylindrical capacitor cells flanking the pack in off-white ceramic with copper end caps.
    m.mirror(() => {
      m.at([0.022, -0.003, 0], null, () => {
        m.use(CERAMIC);
        m.lathe(
          [[0, 0.049, 0], [0.0135, 0.049], [0.0135, -0.049], [0, -0.049, 0]],
          18,
          { chamfer: 0.001 },
        );
        m.use(F.copper);
        for (const z of [-0.044, 0.044]) {
          m.at([0, 0, z], null, () => m.lathe([[0.0128, 0.0065, 0], [0.0146, 0.0065], [0.0146, -0.0065], [0.0128, -0.0065, 0]], 16));
        }
        for (const z of [-0.02, 0.02]) {
          m.at([0, 0, z], null, () => clampBand(m, 0.0137, 0.0055, F.steelDark));
        }
      });
    });

    // Top copper bus terminals that mate into the cradle.
    m.use(F.copper);
    for (const z of [-0.028, 0.028]) {
      m.at([0, 0.029, z], null, () => m.box(0.028, 0.007, 0.012, 0.001));
    }

    // Ribbed rubber bottom bumper.
    m.use(F.rubber);
    for (let i = 0; i < 5; i++) {
      m.at([0, -0.0285, -0.038 + i * 0.019], null, () => m.box(0.034, 0.0048, 0.0085, 0.0012));
    }

    // Camera-facing amber charge indicator bar on the left side of the cell.
    m.use(F.black);
    m.at([-0.0355, 0.004, 0], null, () => m.box(0.002, 0.008, 0.05, 0));
    m.glow('cellLed', () => m.at([-0.0362, 0.004, 0], null, () => m.box(0.0014, 0.0048, 0.044, 0)));
  });

  // Left-side pressure relief valve forward on the flank.
  m.at([-0.037, 0.098, -0.092], null, () => {
    m.use(F.steelDark);
    m.at([-0.004, 0, 0], null, () => m.box(0.009, 0.011, 0.022, 0.0012));
    m.use(F.brass);
    m.at([-0.012, 0, 0], [0, Math.PI / 2, 0], () =>
      m.lathe([[0, 0.0062, 0], [0.007, 0.0062], [0.0056, 0.001], [0.007, -0.004], [0.007, -0.008], [0, -0.008, 0]], 14),
    );
  });
}

function gripsAndStock(m: Mesher): void {
  // Contoured ergonomic rear pistol grip.
  m.use(F.polymerStipple);
  const front = curve([[0.02, 0.008], [0.021, -0.02], [0.028, -0.052], [0.036, -0.08], [0.044, -0.108]], 4);
  const back = curve([[0.098, -0.108], [0.094, -0.078], [0.086, -0.042], [0.082, 0.008]], 4);
  m.side([...front, [0.046, -0.114], [0.096, -0.114], ...back], 0.033, { bevel: 0.0036, smooth: 50 });

  m.use(CERAMIC_TRIM);
  m.at([0, -0.1165, 0.071], null, () => m.box(0.034, 0.006, 0.058, 0.0014, 0.003));

  // Hollowed industrial trigger guard.
  m.use(F.steelDark);
  m.side(
    poly([
      [-0.036, 0.006], [-0.042, -0.018, 0.006], [-0.024, -0.034, 0.008],
      [0.03, -0.034, 0.008], [0.05, -0.006, 0.004], [0.05, 0.006],
    ], 0.002),
    0.013,
    {
      bevel: 0.0012,
      holes: [
        poly([
          [-0.031, 0.002], [-0.035, -0.016, 0.005], [-0.021, -0.0285, 0.005],
          [0.022, -0.0285, 0.005], [0.041, -0.0055, 0.003], [0.042, 0.002],
        ], 0.002),
      ],
    },
  );

  // Trigger part.
  m.part('trigger', [0, 0.003, -0.002], () => {
    m.use(F.steelDark);
    m.side(
      poly([
        [-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002],
        [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003],
      ], 0.001),
      0.0065,
      { bevel: 0.0007 },
    );
  });

  // Forward lower support cradle ahead of the cell pack for left-hand HANDS.support grip.
  m.use(F.polymerStipple);
  m.at([0, 0.004, -0.256], null, () => {
    const cradle = poly([
      [-0.026, 0.014], [0.026, 0.014], [0.028, -0.002, 0.004],
      [0.02, -0.014, 0.006], [-0.02, -0.014, 0.006], [-0.028, -0.002, 0.004],
    ], 0.003);
    m.front(cradle, 0.092, { bevel: 0.0026 });
  });
  // Ribbed ceramic heat-insulator strips on the support cradle.
  m.use(CERAMIC);
  for (let i = 0; i < 4; i++) {
    m.at([0, -0.01, -0.226 - i * 0.02], null, () => m.box(0.036, 0.004, 0.007, 0.001));
  }

  // Heavy industrial skeletonized buttstock frame + rubber shoulder pad.
  m.use(F.steelDark);
  m.side(
    poly([[0.185, 0.088], [0.34, 0.082, 0.008], [0.34, 0.018, 0.008], [0.185, 0.01]], 0.003),
    0.026,
    {
      bevel: 0.002,
      holes: [poly([[0.21, 0.072], [0.312, 0.068, 0.004], [0.312, 0.032, 0.004], [0.21, 0.026]], 0.003)],
    },
  );
  m.use(F.rubber);
  m.at([0, 0.048, 0.352], null, () => m.front(rect(-0.02, -0.056, 0.02, 0.056, 0.01), 0.022, { bevel: 0.003 }));
  m.at([0, 0.088, 0.25], [-Math.PI / 2, 0, 0], () => rivet(m, 0.002, F.steel));
  m.at([0, 0.086, 0.3], [-Math.PI / 2, 0, 0], () => rivet(m, 0.002, F.steel));
}

function buildAutoclave(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0014;
  chassis(m);
  instruments(m);
  emitter(m);
  powerCell(m);
  gripsAndStock(m);

  const model = new Model(m, kit.mats, {
    glows: GLOWS,
    screens: { ammo: [180, 104] },
  });
  model.socket('muzzle', [0, BORE_Y, HORN_Z + HOOP_Z - 0.006]);
  model.socket('eject', [0, BORE_Y, 0]);
  model.hand('gripR', [0.018, -0.046, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.004, -0.012, -0.256]);
  return model;
}

/** The readout: what the instrument is doing, in two words, and a pressure bar. Redrawn when the carry starts or ends. */
function drawScreen(a: Anim): void {
  const s = a.model?.screens.ammo;
  if (!s) return;
  const { g, canvas, texture } = s;
  const w = canvas.width;
  const h = canvas.height;
  const held = a.charge > 0.5;

  g.fillStyle = '#090705';
  g.fillRect(0, 0, w, h);

  g.fillStyle = held ? '#ff8b2b' : '#e6a838';
  g.font = '800 18px "Courier New", monospace';
  g.textBaseline = 'top';
  g.fillText(held ? 'INWARD STROKE' : 'OUTWARD STROKE', 8, 6);

  g.font = '800 34px "Courier New", monospace';
  g.fillStyle = '#ffd27a';
  g.fillText(held ? 'LOAD HELD' : 'READY', 8, 30);

  // Segmented pressure bar: full at rest, and every other cell out while it carries.
  const barX = 8;
  const barY = 74;
  const barW = w - 16;
  const barH = 18;
  g.fillStyle = '#241a10';
  g.fillRect(barX, barY, barW, barH);
  const segs = 12;
  const segW = (barW - (segs - 1) * 3) / segs;
  for (let i = 0; i < segs; i++) {
    g.fillStyle = !held || i % 2 === 0 ? '#f29f2e' : '#2e2115';
    g.fillRect(barX + i * (segW + 3), barY + 2, segW, barH - 4);
  }
  texture.needsUpdate = true;
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.09, 0.25);

  const t = a.sinceFire;
  /** 1 while it carries something (the weapon sets the rig's charge), and the pulse just fired, fading. */
  const held = a.charge;
  const flash = t < 0.6 ? Math.exp(-t * 9) : 0;
  const shiver = Math.sin(a.time * 41);

  // The horn is thrown forward by the pulse and comes home on the boot; carrying, it is drawn back and trembles.
  const thrown = t < 0.016 ? t / 0.016 : t < 0.7 ? Math.exp(-(t - 0.016) * 7.5) * Math.cos((t - 0.016) * 21) : 0;
  const travel = thrown * 0.022 - held * (0.011 + shiver * 0.0012);
  P.horn!.position.z -= travel;
  P.boot!.scale.z = (BOOT_LEN + travel) / BOOT_LEN;

  // The driver cone punches out with the pulse and rings; carrying, it is sucked in and flutters.
  const punch = t < 0.5 ? Math.exp(-t * 15) * Math.cos(t * 58) : 0;
  P.cone!.position.z += -punch * 0.013 + held * (0.007 + Math.sin(a.time * 67) * 0.0014);

  // The gauge: emptied by a pulse and back over the pause between two; pinned high and shivering while it carries.
  const pressure = held > 0.5 ? 0.94 + shiver * 0.02 : 0.12 + 0.72 * Math.min(1, t / RECHARGE);
  P.needle!.rotateOnAxis(DIAL_AXIS, (-0.45 + pressure * 0.9) * DIAL_SWEEP);

  // Light: dark at rest. A warm flash on the pulse, and a warm pulse while it carries.
  const beat = 0.8 + 0.2 * Math.sin(a.time * 23);
  a.glow('coil', flash * 1.3 + held * 0.8 * beat);
  a.glow('hoop', flash * 1.1 + held * 0.95 * beat);
  a.glow('ventGlow', flash * 0.9 + held * 0.4 * beat);
  a.glow('cellLed', 0.3 + 0.4 * Math.min(1, t / RECHARGE));

  // A hum in the hands while it carries: translation only, no roll and no twist.
  const hum = held * 0.0007 * (0.75 + 0.25 * Math.sin(a.time * 27));
  a.gunP.x += Math.sin(a.time * 97) * hum;
  a.gunP.y += Math.sin(a.time * 113 + 1.1) * hum;

  // Draw: a straight lift into position, no roll and no twist.
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.14;
    a.gunP.z += k * 0.06;
    a.gunR.x -= k * 0.14;
  }
}

export function autoclaveDef(kit: Kit): ViewDef {
  return {
    id: 'autoclave',
    model: buildAutoclave(kit),
    pos: [0.205, -0.178, -0.4],
    rot: [0.015, 0.082, 0],
    // A heavy shove straight back with a little lift: no yaw, no roll.
    recoil: { back: 0.034, lift: 0.006, pitch: 0.026, yaw: 0, roll: 0, omega: 21, zeta: 0.62 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    animate: clip,
    readout: drawScreen,
  };
}
