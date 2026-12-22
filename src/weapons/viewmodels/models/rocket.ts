/** The Mule. A carbon launch bed under a lifting armoured hood. The twin uses a single wider
 * hood, hinged along its outboard edge. Both rounds have the same clear path into the bed. */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, type V2 } from '../kit/shapes';
import { clampBand, hexX, knurl, rail, screwX } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { TUNING } from '../../data';
import { bakeModAo } from './modAo';
import { pullTrigger } from './common';

const AXIS = 0.082;
const R = 0.05;
const REAR = 0;
const FRONT = -0.55;
const HINGE = 0.057;
const TUBE_LONG_END = -0.96;
const TWIN_X = 0.132;
const TWIN_Y = AXIS;
const RAM = 0.282;
const SEATED = -0.3;
const ARMOUR = { ...F.anodized, color: 0x958664, rough: 0.52 };
const OXIDE = { ...F.anodized, color: 0xc45121 };
const AMMO = {
  wp: F.white, thermo: F.yellow, tandem: F.bureauRed, bunker: OXIDE, tripwire: F.steel,
} as const;

function arcShell(m: Mesher, r: number, z0: number, z1: number, a0: number, a1: number, thick: number): void {
  // A curved plate with a real thickness. Lathe arcs have no end caps, so the two cut faces are added by hand.
  const zc = (z0 + z1) / 2;
  const n = 18;
  const pts: V2[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  for (let i = n; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / n; pts.push([Math.cos(a) * (r - thick), Math.sin(a) * (r - thick)]); }
  m.at([0, 0, zc], null, () => m.prism(pts, Math.abs(z1 - z0), { bevel: 0.0014, smooth: 30 }));
}

/** The grip, hinge feet and bridges stay outside the 46 mm clear radius. */
function bed(m: Mesher, twin: boolean): void {
  m.at([0, AXIS, 0], null, () => {
    m.use(F.carbon);
    arcShell(m, 0.054, REAR, FRONT, Math.PI, 2 * Math.PI, 0.007);
    m.use(F.steelDark);
    for (const z of [-0.045, -0.256, -0.506]) {
      arcShell(m, 0.058, z + 0.013, z - 0.013, Math.PI, 2 * Math.PI, 0.0045);
    }
    m.mirror(() => {
      m.use(F.steel);
      m.at([0.051, -0.004, -0.275], null, () => m.front(rect(-0.004, -0.005, 0.004, 0.004, 0.001), 0.548, { bevel: 0.0007 }));
      m.use(F.anodized);
      m.at([0.047, -0.029, 0], null, () => m.side(poly([
        [-0.546, 0.016], [-0.003, 0.016], [-0.015, -0.003], [-0.09, -0.014], [-0.455, -0.014], [-0.528, -0.006],
      ], 0.004), 0.012, { bevel: 0.0015, holes: [-0.445, -0.32, -0.195].map(z => rect(z, -0.006, z + 0.095, 0.009, 0.005)) }));
    });
    // Exhaust cone and forward trunnion. Only the latter receives the sliding nose.
    m.use(F.barrel);
    m.lathe([[0.044, 0.35, 0], [0.064, 0.35], [0.064, 0.321], [0.05, 0.24], [0.05, 0.015],
      [0.055, 0.012], [0.055, REAR], [0.046, REAR], [0.046, 0.32, 0]], 28, { chamfer: 0.0014 });
    m.use(F.polymerGrey);
    m.lathe([[0.05, 0.219, 0], [0.054, 0.211], [0.054, 0.027], [0.05, 0.022, 0]], 24);
    for (const z of [0.034, 0.084, 0.199]) m.at([0, 0, z], null, () => clampBand(m, 0.054, 0.013, z === 0.034 ? OXIDE : F.barrelBlack));
    m.at([-0.033, 0.043, 0.141], [0, 0, 0.66], () => {
      m.use(F.carbon);
      m.top(rect(-0.022, -0.046, 0.022, 0.046, 0.006), 0.006, { bevel: 0.001 });
      m.at([0, 0.0032, 0], [-Math.PI / 2, 0, -Math.PI / 2], () => m.decal('crucible', 0.077, 0.014, 0xe1d6bb));
    });
    m.use(F.barrelBlack);
    m.lathe([[0.046, FRONT, 0], [0.052, FRONT], [0.052, -0.654], [0.046, -0.654], [0.046, FRONT, 0]], 28);
    m.at([0, 0, -0.565], null, () => clampBand(m, 0.052, 0.022, ARMOUR));
    m.part(twin ? 'muzzleStd2' : 'muzzleStd', [0, 0, 0], () => muzzle(m));
  });
}

function muzzle(m: Mesher): void {
  m.use(F.barrel);
  m.lathe([[0.051, -0.65, 0], [0.057, -0.656], [0.057, -0.666], [0.061, -0.672],
    [0.061, -0.687], [0.056, -0.693], [0.046, -0.693], [0.046, -0.65, 0]], 28, { chamfer: 0.001 });
  m.use(OXIDE);
  m.lathe([[0.057, -0.658, 0], [0.058, -0.659], [0.058, -0.664], [0.057, -0.665, 0]], 28);
}

/**
 * Extended launch tube mod (`rocketTube`): carbon sleeve with longitudinal ribs
 * and reinforcing flange, and a slotted forward warhead blast shroud extending to TUBE_LONG_END (-0.96 m).
 */
function tubeLong(m: Mesher, twin = false): void {
  m.part(twin ? 'tubeLong2' : 'tubeLong', [0, AXIS, 0], () => {
    m.use(F.carbon);
    m.lathe([[0.05, -0.65, 0], [0.054, -0.656], [0.054, -0.855], [0.046, -0.86, 0]], 28);
    for (const z of [-0.664, -0.846]) m.at([0, 0, z], null, () => clampBand(m, 0.054, 0.019, ARMOUR));
    for (let i = 0; i < 6; i++) {
      m.use(i % 3 === 0 ? OXIDE : F.steelDark);
      m.at([0, 0, -0.751], [0, 0, i * Math.PI / 3], () => m.at([0, 0.055, 0], null, () =>
        m.side(poly([[-0.079, -0.004], [-0.062, 0.006], [0.05, 0.006], [0.079, -0.004]], 0.002), 0.01, { bevel: 0.001 })));
    }

    // Slotted forward warhead blast shroud & heavy flared muzzle crown (z = -0.855..-0.96).
    m.use(F.parkerized);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      m.at([0, 0, -0.902], [0, 0, a], () => {
        m.at([R + 0.004, 0, 0], null, () => m.box(0.01, 0.014, 0.1, 0.0014));
      });
    }
    m.use(F.rubber);
    m.lathe([
      [R + 0.003, -0.935, 0], [R + 0.011, -0.94], [R + 0.011, TUBE_LONG_END + 0.004],
      [R + 0.007, TUBE_LONG_END], [R - 0.0045, TUBE_LONG_END], [R - 0.0045, -0.935, 0],
    ], 36, { chamfer: 0.001, smooth: 20 });
    m.use(F.black);
    m.lathe([[R - 0.0045, TUBE_LONG_END + 0.005, 0], [R - 0.0055, -0.58, 0]], 28);

    // Extension stencil.
    m.at([-(R + 0.0042), 0.005, -0.73], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.085, 0.015, 0xc9a227));
  });
}

/**
 * White Phosphorus rockets visual cue (`rocketWp`): matte-white chemical dispersion canister & hazard selector collar
 * clamped to the upper-left forward tube (clearly readable in FP and shop turntable, even with `rocketTube` fitted).
 */
function wpKit(m: Mesher): void {
  m.part('wpKit', [0, AXIS, -0.238], () => {
    // Clamping saddle band wrapping the forward olive tube ahead of the optic.
    m.at([0, 0, -0.375], null, () => clampBand(m, R + 0.002, 0.022, F.steelDark));
    // Compact matte-white chemical agent pressure canister + hazard collar perched on the upper-left flank.
    m.at([-(R + 0.012), 0.036, -0.375], [0, 0, 0.42], () => {
      m.use(F.white);
      m.lathe([
        [0, 0.064, 0], [0.012, 0.062], [0.0155, 0.052], [0.0155, -0.052], [0.012, -0.062], [0, -0.064, 0],
      ], 20, { chamfer: 0.0012, smooth: 24 });
      // Crisp red & steel chemical hazard bands wrapping the white canister.
      m.use(F.red);
      for (const z of [-0.026, 0.026]) {
        m.at([0, 0, z], null, () => m.cyl(0.0162, 0.01, 20, 0.0005));
      }
      m.use(F.steelDark);
      m.at([0, 0, 0], null, () => m.cyl(0.0166, 0.016, 20, 0.0008));
      m.at([0, 0, -0.068], null, () => m.cyl(0.007, 0.01, 14, 0.0008));
      // Glowing white-amber armed WP selector indicator facing the shooter.
      m.use(F.black);
      m.at([-0.014, 0.006, 0.044], null, () => m.box(0.004, 0.009, 0.02, 0.0006));
      m.glow('wpLed', () => m.at([-0.0162, 0.006, 0.044], null, () => m.box(0.0014, 0.0055, 0.015, 0)));
    });
    // Hazard stencil strip along the left shoulder of the forward tube.
    m.at([-(R + 0.0028), 0.01, -0.375], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.072, 0.013, 0xe8ecee));
  });
}

/**
 * Thermobaric rockets on the launcher itself (`rocketThermo`), where the white phosphorus canister sits when that is
 * fitted (the two share the ammo slot): an amber warhead band round the forward tube between two clamps, and a fuze
 * setter on top of the tube, a wedge housing with a windowed side plate, a knurled range dial and a thin lit slit
 * facing the shooter. Read from the first-person seat and on the shop turntable, with `rocketTube` fitted as well.
 */
function thermoKit(m: Mesher): void {
  m.part('thermoKit', [0, AXIS, -0.238], () => {
    for (const z of [-0.343, -0.407]) m.at([0, 0, z], null, () => clampBand(m, R + 0.002, 0.011, F.steelDark));
    // The round's colour, right round the tube, with a black stripe either side of the middle.
    m.use(F.yellow);
    m.lathe([[R + 0.0012, -0.3535, 0], [R + 0.0034, -0.355], [R + 0.0034, -0.395], [R + 0.0012, -0.3965, 0]], 36, { chamfer: 0.0007 });
    m.use(F.black);
    for (const z of [-0.3655, -0.3845]) {
      m.lathe([[R + 0.0032, z + 0.0028, 0], [R + 0.004, z + 0.0022], [R + 0.004, z - 0.0022], [R + 0.0032, z - 0.0028, 0]], 36, { chamfer: 0 });
    }
    // Fuze setter, on top of the tube a little to the left: ahead of the carrying handle and clear of the optic, where
    // the shooter looks down on it.
    m.at([-0.0205, 0.0564, -0.375], [0, 0, 0.35], () => {
      m.use(F.anodized);
      // Wedge housing: low at the front so it does not catch, square at the back where the slit is.
      m.side(poly([[0.046, -0.011], [0.046, 0.0095, 0.003], [0.016, 0.0125, 0.004], [-0.034, 0.0085, 0.004], [-0.047, -0.001, 0.004], [-0.047, -0.011]], 0.0016), 0.027, { bevel: 0.0015 });
      // Windowed side plate on the camera's side, over a dark well.
      m.use(F.steelDark);
      m.at([-0.0141, 0, 0], null, () => m.side(poly([[0.04, -0.008], [0.04, 0.0065, 0.002], [0.014, 0.009, 0.003], [-0.03, 0.0055, 0.003], [-0.038, -0.001, 0.003], [-0.038, -0.008]], 0.0012), 0.0016, {
        bevel: 0.0005,
        holes: [rect(-0.026, -0.0045, -0.004, 0.003, 0.0012), rect(0.002, -0.0045, 0.03, 0.004, 0.0012)],
      }));
      m.use(F.black);
      m.at([-0.0134, -0.0005, 0], null, () => m.box(0.0008, 0.0105, 0.064, 0));
      m.mirror(() => {
        screwX(m, 0.0143, 0.0065, 0.034, 1, 0.0015);
        screwX(m, 0.0143, -0.0055, -0.032, 1, 0.0015);
      });
      // Range dial on top, with a steel cap.
      m.at([0, 0.0135, 0.004], [Math.PI / 2, 0, 0], () => {
        knurl(m, 0.0088, 0.006, F.steelDark, 22, 0.0005);
        m.use(F.steel);
        m.at([0, 0, -0.0036], null, () => m.cyl(0.0064, 0.0014, 18, 0.0004));
      });
      // The lit slit, let into the rear face where the shooter reads it.
      m.use(F.black);
      m.at([0, 0.001, 0.0462], null, () => m.box(0.017, 0.0058, 0.0012, 0.0004));
      m.glow('thermoLed', () => m.at([0, 0.001, 0.047], null, () => m.box(0.0128, 0.0014, 0.0006, 0)));
    });
    // Its lead down to the fire control, strapped to the tube.
    m.use(F.rubber);
    m.tube([[-0.034, R + 0.004, -0.33], [-(R + 0.001), 0.03, -0.312], [-(R + 0.003), 0.008, -0.29], [-(R + 0.003), -0.004, -0.262], [-(R + 0.002), -0.01, -0.248]], 0.0021, { seg: 7, samples: 20 });
    // Hazard stencil along the left shoulder of the forward tube.
    m.at([-(R + 0.0028), 0.008, -0.512], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.05, 0.012, 0xd89a1e));
  });
}

/**
 * Tandem warhead kit (`rocketTandem`): twin-stage piezo capacitor pod & heavy machined clamping saddle on the forward
 * tube (ammo slot, same mount zone as WP/Thermobaric), plus dual brass discharge terminals and a thin inset amber slit.
 */
function tandemKit(m: Mesher): void {
  m.part('tandemKit', [0, AXIS, -0.238], () => {
    for (const z of [-0.342, -0.408]) m.at([0, 0, z], null, () => clampBand(m, R + 0.002, 0.012, F.parkerized));
    // Twin armour-piercing red-amber band wrap around the forward tube.
    m.use(F.steelDark);
    m.lathe([[R + 0.0012, -0.354, 0], [R + 0.0038, -0.356], [R + 0.0038, -0.394], [R + 0.0012, -0.396, 0]], 36, { chamfer: 0.0008 });
    m.use(F.red);
    for (const z of [-0.365, -0.385]) {
      m.lathe([[R + 0.0036, z + 0.0036, 0], [R + 0.0046, z + 0.0028], [R + 0.0046, z - 0.0028], [R + 0.0036, z - 0.0036, 0]], 36, { chamfer: 0 });
    }
    // Dual-stage precursor timing capacitor pod perched on the upper-left flank.
    m.at([-0.022, 0.056, -0.375], [0, 0, 0.36], () => {
      m.use(F.parkerized);
      m.side(poly([
        [0.048, -0.012], [0.048, 0.008, 0.003], [0.022, 0.014, 0.004],
        [-0.028, 0.014, 0.004], [-0.048, 0.004, 0.003], [-0.048, -0.012],
      ], 0.0015), 0.028, { bevel: 0.0016 });
      // Twin cylindrical high-voltage piezo charge barrels nestled along the top ridge.
      m.use(F.anodizedGrey);
      for (const x of [-0.0072, 0.0072]) {
        m.at([x, 0.0145, -0.004], null, () => m.lathe([
          [0, 0.032, 0], [0.0056, 0.03], [0.0062, 0.024], [0.0062, -0.026], [0.0048, -0.031], [0, -0.032, 0],
        ], 16, { chamfer: 0.0006 }));
        m.use(F.brass);
        m.at([x, 0.0145, -0.034], null, () => m.cyl(0.0036, 0.006, 12, 0.0004));
        m.use(F.anodizedGrey);
      }
      m.mirror(() => {
        hexX(m, 0.0146, 0.003, 0.032, 1, 0.002);
        hexX(m, 0.0146, 0.003, -0.032, 1, 0.002);
      });
      // Thin inset amber arming slit facing the shooter.
      m.use(F.black);
      m.at([0, -0.0005, 0.0482], null, () => m.box(0.018, 0.0052, 0.0012, 0.0004));
      m.glow('tandemLed', () => m.at([0, -0.0005, 0.049], null, () => m.box(0.014, 0.0013, 0.0006, 0)));
    });
    // Shielded ignition lead back to the breech.
    m.use(F.rubber);
    m.tube([[-0.035, R + 0.003, -0.328], [-(R + 0.002), 0.024, -0.305], [-(R + 0.003), 0.002, -0.272], [-(R + 0.002), -0.01, -0.246]], 0.0022, { seg: 8, samples: 18 });
  });
}

/**
 * Bunker buster kit (`rocketBunker`): reinforced dark-steel breach collar & inertial delay housing clamped ahead of the
 * breech, signalling hardened concrete-piercing demolition ordnance.
 */
function bunkerKit(m: Mesher): void {
  m.part('bunkerKit', [0, AXIS, -0.238], () => {
    // Heavy machined steel breach-delay sleeve with radial reinforcing ribs.
    m.use(F.steelDark);
    m.lathe([
      [R + 0.0015, -0.336, 0], [R + 0.0062, -0.34], [R + 0.0062, -0.41], [R + 0.0015, -0.414, 0],
    ], 36, { chamfer: 0.0012 });
    m.use(F.parkerized);
    for (const z of [-0.352, -0.375, -0.398]) {
      m.at([0, 0, z], null, () => m.lathe([
        [R + 0.0058, 0.005, 0], [R + 0.0086, 0.0042], [R + 0.0086, -0.0042], [R + 0.0058, -0.005, 0],
      ], 36, { chamfer: 0.0008 }));
    }
    // Chamfered steel inertial delay-fuze block on the upper-left flank.
    m.at([-0.024, 0.0565, -0.375], [0, 0, 0.38], () => {
      m.use(F.steelDark);
      m.side(poly([
        [0.042, -0.011], [0.042, 0.011, 0.0025], [-0.036, 0.011, 0.0025], [-0.046, 0.002, 0.003], [-0.046, -0.011],
      ], 0.0014), 0.03, { bevel: 0.0018 });
      // Knurled hardened-steel delay dial cap on top.
      m.at([0, 0.0125, -0.004], [Math.PI / 2, 0, 0], () => {
        knurl(m, 0.0096, 0.007, F.parkerized, 18, 0.0006);
        m.use(F.steel);
        m.at([0, 0, -0.0042], null, () => m.cyl(0.0065, 0.0016, 16, 0.0004));
      });
      m.mirror(() => {
        hexX(m, 0.0156, 0.004, 0.028, 1, 0.0022);
        hexX(m, 0.0156, -0.004, -0.028, 1, 0.0022);
      });
      // Thin inset amber delay slit facing rear.
      m.use(F.black);
      m.at([0, 0.001, 0.0422], null, () => m.box(0.018, 0.005, 0.0012, 0.0004));
      m.glow('bunkerLed', () => m.at([0, 0.001, 0.043], null, () => m.box(0.013, 0.0013, 0.0006, 0)));
    });
    m.at([-(R + 0.0068), 0.008, -0.375], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.062, 0.012, 0xd87a24));
  });
}

/**
 * Tripwire rockets kit (`rocketTripwire`): side-saddle optical trip-beam programmer & magnetic anchor calibration pod
 * on the forward tube's left shoulder, with a recessed red-amber arming slit facing the shooter.
 */
function tripwireKit(m: Mesher): void {
  m.part('tripwireKit', [0, AXIS, -0.238], () => {
    for (const z of [-0.346, -0.404]) m.at([0, 0, z], null, () => clampBand(m, R + 0.002, 0.011, F.anodized));
    m.at([-(R + 0.013), 0.032, -0.375], [0, 0, 0.44], () => {
      m.use(F.anodized);
      // Tapered bevelled optical programmer pod.
      m.side(poly([
        [0.046, -0.011], [0.046, 0.009, 0.003], [0.01, 0.013, 0.003],
        [-0.038, 0.011, 0.003], [-0.046, 0.003, 0.003], [-0.046, -0.011],
      ], 0.0014), 0.024, { bevel: 0.0015 });
      // Forward calibration lens well.
      m.use(F.steelDark);
      m.at([0, 0.001, -0.047], null, () => m.cyl(0.0074, 0.008, 16, 0.0006));
      m.glass(() => m.at([0, 0.001, -0.0512], null, () => m.cyl(0.0054, 0.0006, 16, 0)));
      // Twin magnetic anchor retention clips on the outer flank.
      m.use(F.steel);
      for (const z of [-0.022, 0.018]) {
        m.at([-0.013, 0.001, z], null, () => m.box(0.0035, 0.014, 0.009, 0.0008));
      }
      // Thin inset red-amber laser arming slit facing the shooter.
      m.use(F.black);
      m.at([0, 0.001, 0.0462], null, () => m.box(0.016, 0.005, 0.0012, 0.0004));
      m.glow('tripLed', () => m.at([0, 0.001, 0.047], null, () => m.box(0.012, 0.0013, 0.0006, 0)));
    });
    m.use(F.rubber);
    m.tube([[-(R + 0.008), 0.026, -0.328], [-(R + 0.004), 0.016, -0.29], [-(R + 0.003), -0.004, -0.25]], 0.0019, { seg: 7, samples: 16 });
  });
}

/**
 * Airburst fuze programmer (`rocketAirburst`, trigger slot): mounted on the rear-top picatinny rail ahead of the
 * venturi, with a bevelled ballistic telemetry housing, knurled side range drum that rotates while dialing, thin inset
 * amber telemetry bar facing the shooter, and a shielded sync cable forward to the optic.
 */
function airburstKit(m: Mesher): void {
  m.part('airburstKit', [0, AXIS, 0], () => {
    // Rail clamp saddle gripping the rear-top rail (z = 0.09..0.19).
    m.use(F.steelDark);
    m.at([0, R + 0.009, 0.138], null, () => m.box(0.028, 0.01, 0.088, 0.0015));
    m.mirror(() => {
      hexX(m, 0.0148, R + 0.009, 0.168, 1, 0.002);
      hexX(m, 0.0148, R + 0.009, 0.108, 1, 0.002);
    });
    // Canted ballistic fuze-setter body perched slightly left so it reads clearly in first-person & studio.
    m.at([-0.012, R + 0.024, 0.136], [0, 0, 0.16], () => {
      m.use(F.anodized);
      m.side(poly([
        [0.044, -0.013], [0.044, 0.011, 0.003], [0.014, 0.016, 0.004],
        [-0.032, 0.013, 0.004], [-0.046, 0.002, 0.003], [-0.046, -0.013],
      ], 0.0016), 0.032, { bevel: 0.0016 });
      // Protective machined roll-bar hood over the upper edge.
      m.use(F.parkerized);
      m.at([0, 0.0165, -0.006], null, () => m.box(0.035, 0.0035, 0.058, 0.0009));
      // Recessed rear telemetry window with thin warm amber slit.
      m.use(F.black);
      m.at([0, 0.001, 0.0442], null, () => m.box(0.022, 0.0065, 0.0014, 0.0004));
      m.glow('airburstLed', () => m.at([0, 0.001, 0.045], null, () => m.box(0.0175, 0.0015, 0.0006, 0)));
      // Knurled range-setting drum on the shooter's left flank (animated as range is dialed).
      m.part('airburstDial', [-0.0185, 0.002, -0.004], () => {
        m.at([0, 0, 0], [0, Math.PI / 2, 0], () => {
          knurl(m, 0.0105, 0.0085, F.steelDark, 24, 0.0006);
          m.use(F.steel);
          m.at([0, 0, -0.0048], null, () => m.cyl(0.0072, 0.0016, 18, 0.0004));
          m.use(F.yellow);
          m.at([0, 0.0075, -0.0052], null, () => m.box(0.0018, 0.0045, 0.001, 0.0002));
        });
      });
    });
    // Armoured data cable running down the fixed rear collar.
    m.use(F.rubber);
    m.tube([
      [-0.026, R + 0.014, 0.092], [-0.044, 0.041, 0.064], [-0.053, 0.021, 0.043], [-0.053, 0.003, 0.026],
    ], 0.0022, { seg: 8, samples: 22 });
  });
}

/**
 * Recoilless booster thruster (`rocketBooster`, grip/rear slot): heavy machined flared vectoring nozzle bell over the
 * rear venturi with six radial thruster vanes, heat-shield shroud, thin inset glowing amber igniter ring, AND a
 * forward-visible left-flank gas-bypass pressure manifold so the mod reads clearly in first-person view too.
 */
function boosterVent(m: Mesher): void {
  m.part('boosterVent', [0, AXIS, 0], () => {
    // Heavy machined flared titanium/steel thruster bell wrapping the rear venturi (z = 0.21..0.445).
    m.use(F.parkerized);
    m.lathe([
      [R + 0.003, 0.21, 0], [R + 0.009, 0.218], [0.064, 0.265], [0.078, 0.34],
      [0.084, 0.415], [0.084, 0.442], [0.076, 0.446], [0.071, 0.436],
      [0.063, 0.37], [0.052, 0.33, 0],
    ], 36, { chamfer: 0.0014, smooth: 24 });
    // Dark scorched inner nozzle throat.
    m.use(F.black);
    m.lathe([[0.071, 0.436, 0], [0.056, 0.355], [0.046, 0.31, 0]], 28);
    // Thin inset warm amber igniter ring inside the thruster bell lip.
    m.glow('boosterLed', () => m.lathe([
      [0.0735, 0.431, 0], [0.0735, 0.427], [0.0715, 0.427], [0.0715, 0.431, 0],
    ], 32, { chamfer: 0 }));
    // Six machined radial vectoring vanes & cooling fins around the thruster bell.
    m.use(F.steelDark);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      m.at([0, 0, 0.335], [0, 0, a], () => {
        m.at([0.074, 0, 0], null, () => m.side(poly([
          [0.095, -0.005], [0.095, 0.011, 0.002], [0.045, 0.015, 0.003],
          [-0.065, 0.006, 0.002], [-0.085, -0.006],
        ], 0.0012), 0.0055, { bevel: 0.0009 }));
      });
    }
    // Reinforced clamping heat-collar with bolts around z = 0.23.
    m.at([0, 0, 0.23], null, () => clampBand(m, R + 0.0085, 0.02, F.steelDark));
    // Forward-visible left-flank gas-bypass pressure manifold (below the optic, visible from the FP shoulder view).
    m.at([-(R + 0.013), -0.018, 0.077], [0, 0, -0.24], () => {
      m.use(F.parkerized);
      m.side(poly([
        [0.068, -0.01], [0.068, 0.008, 0.003], [0.025, 0.012, 0.003],
        [-0.048, 0.01, 0.003], [-0.068, 0.001, 0.003], [-0.068, -0.01],
      ], 0.0014), 0.02, { bevel: 0.0014 });
      // Knurled bleed valve & hex fasteners.
      m.at([-0.011, 0.001, -0.028], [0, Math.PI / 2, 0], () => knurl(m, 0.0068, 0.005, F.steelDark, 16, 0.0005));
      // Thin inset amber boost-pressure indicator slit facing the shooter.
      m.use(F.black);
      m.at([-0.0104, 0.001, 0.024], null, () => m.box(0.0012, 0.0052, 0.032, 0.0003));
      m.glow('boosterGauge', () => m.at([-0.0111, 0.001, 0.024], null, () => m.box(0.0006, 0.0014, 0.025, 0)));
    });
    // High-pressure braided bypass pipe connecting the manifold back to the rear booster bell.
    m.use(F.steel);
    m.tube([
      [-(R + 0.012), -0.018, 0.143], [-(R + 0.015), -0.016, 0.175], [-(R + 0.013), -0.01, 0.235],
    ], 0.0034, { seg: 10, samples: 16 });
  });
}

function twinRack(m: Mesher): void {
  m.part('twinRack', [TWIN_X, 0, 0], () => {
    bed(m, true);
    tubeLong(m, true);
    // Bridge the two fixed collars, clear of the opening.
    for (const z of [0.061, -0.566]) {
      m.use(F.anodizedGrey);
      m.at([-TWIN_X / 2, AXIS, z], null, () => m.front(poly([
        [-0.027, -0.03], [0.027, -0.03], [0.019, 0], [0.027, 0.03], [-0.027, 0.03], [-0.019, 0],
      ], 0.004), 0.03, { bevel: 0.002, holes: [rect(-0.009, -0.021, 0.009, 0.021, 0.006)] }));
    }
    round(m, '2');
  });
}

function optic(m: Mesher): void {
  m.at([-0.087, AXIS + 0.05, -0.2], null, () => {
    // Bracket reaching out from the tube.
    m.use(F.anodized);
    m.at([0.032, -0.026, 0.0], null, () => m.side(poly([[0.05, 0], [-0.05, 0], [-0.04, 0.02, 0.006], [0.04, 0.02, 0.006]], 0.002), 0.03, { bevel: 0.0014 }));
    m.at([0.032, -0.026, 0.0], null, () => { m.use(F.steelDark); m.box(0.024, 0.008, 0.1, 0.0012); });
    // Body: hollow along the bore, so the eye sees through it when aimed (ADS).
    m.use(F.polymer);
    m.front(poly([[-0.026, -0.018], [0.026, -0.018], [0.026, 0.018], [0.014, 0.032], [-0.014, 0.032], [-0.026, 0.018]], 0.004), 0.15, { bevel: 0.0015, holes: [circle(0, 0.006, 0.016, 24)] });
    m.use(F.polymerGrey);
    m.mirror(() => m.at([0.0268, 0, 0], null, () => m.side(rect(-0.06, -0.012, 0.06, 0.022, 0.003), 0.0024, { bevel: 0.0008, holes: [rect(-0.05, -0.006, -0.012, 0.016, 0.0018), rect(0.0, -0.006, 0.05, 0.016, 0.0018)] })));
    m.mirror(() => {
      screwX(m, 0.0278, 0.018, 0.056, 1, 0.0018);
      screwX(m, 0.0278, -0.008, -0.056, 1, 0.0018);
    });
    // Objective forward, big rubber eyecup at the back.
    m.at([0, 0.006, -0.075], null, () => {
      m.use(F.rubber);
      m.lathe([[0.021, 0.004, 0], [0.024, 0.0], [0.0245, -0.018], [0.0225, -0.03], [0.0195, -0.031], [0.0185, -0.02, 0]], 26);
      m.sightGlass(() => m.at([0, 0, -0.0125], null, () => m.cyl(0.0184, 0.0006, 20, 0)));
    });
    // Integrated guided-laser emitter pod under the optic housing (aligned with `lam` socket).
    m.at([0, -0.022, -0.048], null, () => {
      m.use(F.anodized);
      m.box(0.024, 0.016, 0.078, 0.0016);
      m.use(F.black);
      m.at([0, 0, -0.041], null, () => m.cyl(0.0056, 0.005, 16, 0.0005));
      m.glass(() => m.at([0, 0, -0.0438], null, () => m.cyl(0.0044, 0.0006, 16, 0)));
      m.glow('laser', () => m.at([0, 0, -0.0442], null, () => m.cyl(0.0014, 0.0003, 10, 0)));
    });
    m.at([0, 0.006, 0.075], null, () => {
      m.use(F.rubber);
      m.lathe([[0.0185, 0.03, 0], [0.0225, 0.03], [0.0235, 0.012], [0.0205, 0.0], [0.0175, 0.0, 0]], 24);
      // A lit reticle in the eyepiece reads from the shooter's seat.
      m.glow('reticle', () => m.at([0, 0, 0.0052], null, () => {
        m.prism(rect(-0.0075, -0.00035, 0.0075, 0.00035, 0), 0.0002, { bevel: 0 });
        m.prism(rect(-0.00035, -0.0075, 0.00035, 0.0075, 0), 0.0002, { bevel: 0 });
      }));
    });
    // Recessed repeater below the eyepiece, square to the shooter.
    m.at([0, -0.035, 0.072], null, () => {
      m.use(ARMOUR);
      m.front(rect(-0.03, -0.016, 0.03, 0.018, 0.005), 0.027, { bevel: 0.002 });
      m.use(F.black);
      m.at([0, 0, 0.0136], null, () => m.front(rect(-0.027, -0.013, 0.027, 0.013, 0.002), 0.001, { bevel: 0 }));
      m.at([0, 0, 0.0142], null, () => m.screen('lock', 0.049, 0.022));
    });
    m.at([0, 0.03, -0.01], [Math.PI / 2, 0, 0], () => { knurl(m, 0.0095, 0.01, F.steelDark, 20, 0.0005); m.use(F.steelDark); m.at([0, 0, -0.0052], null, () => m.cyl(0.0098, 0.0014, 18)); });
  });
}

function grips(m: Mesher): void {
  // Rear grip and fire-control box under the tube.
  m.use(F.parkerized);
  m.side(poly([[0.1, 0.03], [0.1, 0.0, 0.006], [0.088, -0.012, 0.006], [-0.075, -0.012, 0.006], [-0.1, 0.03]], 0.003), 0.044, { bevel: 0.002 });
  m.use(F.polymerStipple);
  const front = curve([[0.02, -0.01], [0.021, -0.036], [0.028, -0.06], [0.036, -0.082], [0.044, -0.112]], 4);
  const back = curve([[0.098, -0.112], [0.094, -0.08], [0.086, -0.045], [0.08, -0.01]], 4);
  m.side([...front, [0.046, -0.118], [0.096, -0.118], ...back], 0.032, { bevel: 0.0036, smooth: 50 });
  m.use(F.anodized);
  m.at([0, -0.1205, 0.071], null, () => m.box(0.032, 0.006, 0.056, 0.0014, 0.003));
  m.use(F.polymer);
  m.side(poly([[-0.036, -0.012], [-0.04, -0.03, 0.006], [-0.024, -0.042, 0.008], [0.03, -0.042, 0.008], [0.05, -0.016, 0.004], [0.05, -0.012]], 0.002), 0.0125, {
    bevel: 0.0013,
    holes: [poly([[-0.031, -0.014], [-0.033, -0.028, 0.005], [-0.021, -0.0365, 0.005], [0.022, -0.0365, 0.005], [0.041, -0.0155, 0.003], [0.042, -0.014]], 0.002)],
  });
  m.at([0.0, 0.03, 0.0], null, () => { m.use(F.steelDark); m.box(0.05, 0.012, 0.21, 0.0014); });
  m.mirror(() => {
    screwX(m, 0.0225, 0.01, 0.075, 1, 0.0022);
    screwX(m, 0.0225, 0.01, -0.055, 1, 0.0022);
  });
  // Arming lever on the left.
  m.part('lever', [-0.0235, 0.012, 0.01], () => {
    m.use(F.red);
    m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.0032, 14));
    m.at([-0.0018, 0, -0.012], null, () => m.box(0.0028, 0.0052, 0.024, 0.0009));
  });

  m.use(F.parkerized);
  m.at([0, AXIS - R - 0.012, -0.3], null, () => m.side(rect(-0.038, -0.009, 0.038, 0.009, 0.005), 0.036, { bevel: 0.002 }));
  m.use(F.polymerStipple);
  m.at([0, AXIS - R - 0.02, -0.3], null, () => {
    m.side(curveGrip(), 0.03, { bevel: 0.0036, smooth: 50 });
  });
  m.use(F.anodized);
  m.at([0, AXIS - R - 0.126, -0.292], null, () => m.box(0.033, 0.006, 0.046, 0.0014, 0.003));

  // Shoulder rest on the rear tube.
  m.use(F.rubber);
  m.at([0.0, AXIS - R - 0.008, 0.125], null, () => m.side(poly([[0.09, 0.006], [0.09, -0.008, 0.006], [0.075, -0.022, 0.008], [-0.075, -0.022, 0.008], [-0.09, -0.008, 0.006], [-0.09, 0.006]], 0.002), 0.05, { bevel: 0.003 }));
}

function curveGrip(): V2[] {
  const f = curve([[-0.018, 0], [-0.021, -0.03], [-0.022, -0.06], [-0.018, -0.1]], 4);
  const b = curve([[0.022, -0.1], [0.024, -0.06], [0.022, -0.03], [0.018, 0]], 4);
  return [...f, ...b];
}

/** Full-length upper shell with a recessed, vented heat shield and a skeleton lifting rib. */
function hood(m: Mesher, twin: boolean): void {
  m.use(F.carbon);
  arcShell(m, 0.053, -0.003, FRONT + 0.003, 0, Math.PI, 0.006);
  m.use(ARMOUR);
  for (const [back, front] of [[-0.007, -0.158], [-0.165, -0.321], [-0.328, -0.539]] as const) {
    arcShell(m, 0.057, back, front, 0.12, Math.PI - 0.12, 0.0045);
  }
  m.at([-0.046, 0.034, -0.416], [0, 0, 0.94], () => {
    m.use(F.carbon);
    m.top(rect(-0.019, -0.092, 0.019, 0.092, 0.006), 0.005, { bevel: 0.001 });
    m.at([0, 0.0028, 0], [-Math.PI / 2, 0, -Math.PI / 2], () => m.decal('crucible', 0.126, 0.018, 0xe7d9b5));
  });
  m.use(F.anodized);
  m.at([0, 0.055, 0], null, () => m.side(poly([
    [-0.491, -0.003], [-0.43, 0.022], [-0.275, 0.022], [-0.236, -0.003],
  ], 0.005), 0.028, { bevel: 0.002, holes: [rect(-0.417, 0.003, -0.288, 0.015, 0.005)] }));
  m.mirror(() => {
    m.at([0.031, 0.047, -0.101], [0, 0, -0.58], () => {
      m.use(F.barrelBlack);
      m.at([0, 0, 0], null, () => m.top(rect(-0.016, -0.048, 0.016, 0.073, 0.005), 0.004, { bevel: 0.001 }));
      m.use(twin ? OXIDE : F.anodizedGrey);
      m.at([0, 0.0034, 0], null, () => m.top(rect(-0.017, -0.049, 0.017, 0.074, 0.005), 0.004, {
        bevel: 0.001, holes: [-0.035, -0.014, 0.007, 0.028, 0.049].map(z => rect(-0.012, z, 0.012, z + 0.011, 0.003)),
      }));
    });
  });
  m.at([0, 0.0574, -0.084], [-Math.PI / 2, 0, -Math.PI / 2], () => m.decal('hazard', 0.106, 0.013, 0x292824));
  for (const z of [-0.047, -0.275, -0.506]) {
    m.use(F.steelDark);
    m.at([HINGE, 0, z], null, () => m.cyl(0.007, 0.064, 12, 0.001));
  }
}

/** Each jacket keys to the same pad under the lifting rib. */
function payloadModule(m: Mesher, id: string): void {
  m.at([-0.05, 0.037, -0.416], [0, 0, 0.94], () => {
    if (id === 'wp') {
      m.use(F.white);
      m.lathe([[0, 0.088, 0], [0.015, 0.076], [0.015, -0.076], [0, -0.088, 0]], 16);
      m.use(F.bureauRed);
      for (const z of [-0.052, 0.052]) m.at([0, 0, z], null, () => m.cyl(0.0155, 0.009, 16, 0));
    } else if (id === 'thermo') {
      m.use(F.yellow);
      for (let i = 0; i < 5; i++) m.at([0, 0.005, i * 0.031 - 0.062], [0.25, 0, 0], () =>
        m.front(poly([[-0.019, -0.009], [0.019, -0.009], [0.012, 0.01], [-0.012, 0.01]], 0.003), 0.013, { bevel: 0.001 }));
      m.use(F.copper);
      m.at([0, 0.01, 0], null, () => m.cyl(0.005, 0.166, 12));
    } else if (id === 'tandem') {
      m.use(F.bureauRed);
      for (const x of [-0.01, 0.01]) m.at([x, 0.004, 0], null, () => m.cyl(0.009, 0.153, 14, 0.002));
      m.use(F.steel);
      for (const z of [-0.066, 0.066]) m.at([0, 0.004, z], null, () =>
        m.front(rect(-0.022, -0.011, 0.022, 0.011, 0.006), 0.01, { bevel: 0.001 }));
    } else if (id === 'bunker') {
      m.use(F.steelDark);
      m.side(poly([[-0.09, -0.004], [0.088, -0.004], [0.073, 0.015], [-0.051, 0.015]], 0.003), 0.038, {
        bevel: 0.002, holes: [-0.047, -0.014, 0.019].map(z => rect(z, 0, z + 0.024, 0.01, 0.003)),
      });
      m.at([0, 0.0152, 0.01], [-Math.PI / 2, 0, -Math.PI / 2], () => m.decal('hazard', 0.098, 0.026, 0xf98a35));
    } else {
      m.use(F.anodizedGrey);
      for (const z of [-0.045, 0.045]) m.at([0, 0, z], [-Math.PI / 2, 0, 0], () => {
        m.cyl(0.019, 0.018, 18);
        m.use(F.blued);
        m.at([0, 0, 0.01], null, () => m.cyl(0.014, 0.004, 18));
        m.use(F.anodizedGrey);
      });
      m.use(F.copper);
      for (const x of [-0.016, 0.016]) m.at([x, 0.005, 0], null, () => m.cyl(0.0025, 0.093, 10));
    }
  });
}

function breech(m: Mesher): void {
  m.part('breech', [HINGE, AXIS, 0], () => {
    m.at([-HINGE, 0, 0], null, () => {
      hood(m, false);
      m.part('twinHood', [TWIN_X, 0, 0], () => {
        hood(m, true);
        m.use(F.steelDark);
        for (const z of [-0.047, -0.506]) m.at([-TWIN_X / 2, 0.018, z], null, () =>
          m.front(rect(-0.02, -0.01, 0.02, 0.01, 0.004), 0.035, { bevel: 0.002 }));
      });
      m.at([0, -AXIS, 0], null, () => optic(m));
      m.use(OXIDE);
      m.at([-0.056, 0.011, -0.057], null, () => m.side(rect(-0.033, -0.01, 0.033, 0.01, 0.005), 0.019, { bevel: 0.002 }));
      // Keyed ammunition jackets: visible even when the extended muzzle encloses the warhead.
      for (const [id, finish] of Object.entries(AMMO)) {
        m.part(id + 'Jacket', [0, 0, 0], () => {
          payloadModule(m, id);
          m.use(finish);
          arcShell(m, 0.061, -0.182, -0.228, 0.36, Math.PI - 0.36, 0.0045);
          m.use(F.black);
          m.at([0, 0.0612, -0.205], [-Math.PI / 2, 0, 0], () => m.decal('warn', 0.023, 0.023, 0x25211d));
        });
      }
    });
  });
  m.at([0, AXIS + 0.054, 0.14], null, () => rail(m, 0.05, -0.05, 0.0212, F.anodized));
}

function round(m: Mesher, suffix: '' | '2'): void {
  m.part(suffix ? 'twinRocket' : 'rocket', [0, AXIS, SEATED], () => {
    m.use(F.barrel);
    m.lathe([[0, -0.034, 0], [0.024, 0], [0.039, 0], [0.042, -0.008], [0.042, -0.021],
      [0.034, -0.029], [0.034, -0.11], [0.04, -0.12], [0.04, -0.24, 0]], 24, { chamfer: 0.001 });
    m.use(F.steel);
    for (let i = 0; i < 6; i++) m.at([0, 0, -0.068], [0, 0, i * Math.PI / 3], () =>
      m.at([0, 0.037, 0], null, () => m.side(poly([[-0.047, -0.004], [0.047, -0.004], [0.037, 0.006], [-0.024, 0.006]], 0.002), 0.004, { bevel: 0.0008 })));
    m.use(F.white);
    m.lathe([[0.04, -0.12, 0], [0.041, -0.127], [0.041, -0.221], [0.037, -0.242, 0]], 24);
    m.use(OXIDE);
    for (const z of [-0.136, -0.207]) m.at([0, 0, z], null, () => m.cyl(0.0415, 0.011, 24, 0.0006));
    m.at([0, 0.0413, -0.172], [-Math.PI / 2, 0, Math.PI / 2], () => m.decal('serial', 0.052, 0.012, 0x181a20));
    m.at([0, 0, 0.36], null, () => warheadNoses(m, suffix));
  });
}

function warheadNoses(m: Mesher, suffix: '' | '2'): void {
  // Standard HE ogive: only the last hand's width shows past the muzzle.
  m.part(`heNose${suffix}`, [0, 0, 0], () => {
    m.use({ ...F.olive, color: 0x6a6b47 });
    const nose: [number, number, number?][] = [[0.0345, -0.6, 0]];
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      nose.push([0.0345 * (1 - t ** 1.7) + 0.0034, -0.6 - t * 0.19, 0]);
    }
    m.lathe(nose, 26, { chamfer: 0, smooth: 40 });
    m.use(F.yellow);
    m.lathe([[0.0348, -0.66, 0], [0.0312, -0.665], [0.0291, -0.685], [0.0288, -0.685, 0]], 26, { chamfer: 0 });
    m.use(F.steelDark);
    m.lathe([[0.0034, -0.79, 0], [0.0034, -0.822], [0.0022, -0.825], [0, -0.825, 0]], 10);
  });
  // Thermobaric warhead (`rocketThermo`): blunt charcoal fuel canister, two amber bands, lit arming ring & standoff probe.
  m.part(`thermoNose${suffix}`, [0, 0, 0], () => {
    m.use(F.anodized);
    m.lathe([
      [0.0345, -0.6, 0], [0.0402, -0.607], [0.0402, -0.722], [0.0362, -0.7325], [0.0305, -0.7365], [0.0262, -0.7365, 0],
    ], 30, { chamfer: 0.0009, smooth: 24 });
    m.use(F.steelDark);
    m.lathe([[0.0262, -0.7365, 0], [0.0262, -0.7335], [0.0118, -0.7335], [0.0098, -0.7375, 0]], 30, { chamfer: 0.0006 });
    m.use(F.yellow);
    for (const z of [-0.672, -0.698]) {
      m.lathe([[0.04, z + 0.0055, 0], [0.0409, z + 0.0045], [0.0409, z - 0.0045], [0.04, z - 0.0055, 0]], 30, { chamfer: 0 });
    }
    m.use(F.black);
    m.lathe([[0.04, -0.6825, 0], [0.0407, -0.6835], [0.0407, -0.6865], [0.04, -0.6875, 0]], 30, { chamfer: 0 });
    m.glow('thermoArm', () => m.lathe([[0.0198, -0.7337, 0], [0.0198, -0.7343], [0.0182, -0.7343], [0.0182, -0.7337, 0]], 30, { chamfer: 0 }));
    m.use(F.steel);
    m.lathe([[0.0098, -0.7375, 0], [0.0098, -0.7445], [0.0072, -0.7475], [0.0046, -0.7475, 0]], 18, { chamfer: 0.0005 });
    m.lathe([[0.0046, -0.7475, 0], [0.0042, -0.806, 0]], 12, { chamfer: 0 });
    m.use(F.steelDark);
    m.lathe([[0.0042, -0.806, 0], [0.0078, -0.8075], [0.0078, -0.8135], [0.0058, -0.8165], [0, -0.8165, 0]], 16, { chamfer: 0.0005 });
  });
  // White Phosphorus warhead ogive sleeve (`rocketWp`): matte-white chemical nose & red/white hazard bands.
  m.part(`wpNose${suffix}`, [0, 0, 0], () => {
    m.use(F.white);
    const wp: [number, number, number?][] = [[0.0352, -0.602, 0]];
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      wp.push([0.0352 * (1 - t ** 1.7) + 0.004, -0.602 - t * 0.188, 0]);
    }
    m.lathe(wp, 26, { chamfer: 0, smooth: 40 });
    m.use(F.red);
    m.lathe([[0.0342, -0.648, 0], [0.0326, -0.652], [0.0302, -0.676], [0.0295, -0.678, 0]], 26, { chamfer: 0 });
    m.use(F.yellow);
    m.lathe([[0.0246, -0.708, 0], [0.0235, -0.711], [0.0212, -0.725], [0.0205, -0.726, 0]], 24, { chamfer: 0 });
    m.use(F.steel);
    m.lathe([[0.0044, -0.788, 0], [0.0048, -0.824], [0.0028, -0.832], [0, -0.832, 0]], 12);
  });
  // Tandem warhead (`rocketTandem`): stepped two-stage shaped charge with steel standoff collar, forward precursor charge, and piezo probe.
  m.part(`tandemNose${suffix}`, [0, 0, 0], () => {
    // Primary main shaped-charge cone.
    m.use(F.parkerized);
    m.lathe([
      [0.0345, -0.6, 0], [0.038, -0.612], [0.038, -0.695], [0.025, -0.735], [0.014, -0.742, 0],
    ], 28, { chamfer: 0.0008, smooth: 24 });
    m.use(F.red);
    m.lathe([[0.0382, -0.655, 0], [0.039, -0.657], [0.039, -0.671], [0.0382, -0.673, 0]], 28, { chamfer: 0 });
    // Standoff spacer neck.
    m.use(F.steel);
    m.lathe([[0.014, -0.742, 0], [0.0135, -0.774, 0]], 20);
    // Forward precursor charge canister.
    m.use(F.steelDark);
    m.lathe([
      [0.0135, -0.774, 0], [0.0215, -0.778], [0.0215, -0.82], [0.013, -0.832], [0.005, -0.834, 0],
    ], 24, { chamfer: 0.0007 });
    m.use(F.yellow);
    m.lathe([[0.0216, -0.793, 0], [0.0222, -0.795], [0.0222, -0.805], [0.0216, -0.807, 0]], 24, { chamfer: 0 });
    // Brass piezo contact probe tip.
    m.use(F.brass);
    m.lathe([[0.005, -0.834, 0], [0.0046, -0.865], [0.0022, -0.872], [0, -0.872, 0]], 12);
  });
  // Bunker buster (`rocketBunker`): heavy hardened-steel penetrator ogive with machined flutes & tungsten tip cap.
  m.part(`bunkerNose${suffix}`, [0, 0, 0], () => {
    m.use(F.steelDark);
    m.lathe([
      [0.0345, -0.6, 0], [0.039, -0.608], [0.039, -0.715], [0.032, -0.768], [0.018, -0.805], [0.011, -0.812, 0],
    ], 28, { chamfer: 0.001, smooth: 20 });
    // Four longitudinal penetrator impact ribs.
    m.use(F.parkerized);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      m.at([0, 0, -0.695], [0, 0, a], () => m.at([0.038, 0, 0], null, () => m.box(0.005, 0.005, 0.088, 0.001)));
    }
    // Demolition orange-amber stripe.
    m.use(F.yellow);
    m.lathe([[0.0391, -0.642, 0], [0.0398, -0.644], [0.0398, -0.656], [0.0391, -0.658, 0]], 28, { chamfer: 0 });
    // Hardened tungsten penetrator tip cap.
    m.use(F.steel);
    m.lathe([[0.012, -0.808, 0], [0.0115, -0.822], [0.0055, -0.844], [0, -0.846, 0]], 20, { chamfer: 0.0005 });
  });
  // Tripwire rocket (`rocketTripwire`): flat magnetic anchor head with 4 splayed steel clamping prongs & recessed laser lens.
  m.part(`tripwireNose${suffix}`, [0, 0, 0], () => {
    m.use(F.anodized);
    m.lathe([
      [0.0345, -0.6, 0], [0.0385, -0.608], [0.0385, -0.735], [0.032, -0.748], [0.02, -0.748, 0],
    ], 28, { chamfer: 0.001 });
    // Recessed optical laser emitter well & glass lens on the nose face.
    m.use(F.black);
    m.lathe([[0.02, -0.748, 0], [0.02, -0.741], [0.008, -0.741], [0.008, -0.746, 0]], 24);
    m.glass(() => m.at([0, 0, -0.744], null, () => m.cyl(0.011, 0.0008, 18, 0)));
    // Thin inset glowing red-amber armed perimeter ring.
    m.glow('tripRing', () => m.lathe([[0.027, -0.7465, 0], [0.027, -0.7482], [0.0245, -0.7482], [0.0245, -0.7465, 0]], 28, { chamfer: 0 }));
    // Four splayed machined steel magnetic anchor prongs.
    m.use(F.steel);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      m.at([0, 0, -0.738], [0, 0, a], () => {
        m.at([0.035, 0, -0.014], [0, 0.24, 0], () => m.box(0.006, 0.0085, 0.056, 0.0012));
      });
    }
  });
}

/** Reach of the siege warhead off the bore line, and where the standard muzzle leaves it: the longer tube carries it forward. */
const HEAD = 0.134;
/** The noses are drawn for a 106 mm drum and grown to fit, from their base. */
const NOSE = HEAD / 0.106;
const LONG_SHIFT = TUBE_LONG_END + 0.692;

/**
 * Siege rocket (`rocketSiege`): what the launcher needs to hold one. Recoil buffers under the bed and a counterweight at the
 * shoulder stay with the gun; the cradle, three sprung claws on a locking collar, sits at whichever muzzle is fitted.
 */
function siegeKit(m: Mesher): void {
  m.part('siegeKit', [0, AXIS, 0], () => {
    m.mirror(() => {
      // Recoil buffers, slung low so the hood and the forward grip keep their room.
      m.at([0.054, -0.052, -0.47], null, () => {
        m.use(F.steelDark);
        m.lathe([[0, 0.1, 0], [0.0115, 0.1], [0.0135, 0.094], [0.0135, -0.06], [0.0105, -0.066], [0, -0.066, 0]], 20, { chamfer: 0.001 });
        m.use(F.chrome);
        m.at([0, 0, -0.115], null, () => m.cyl(0.0068, 0.1, 16));
        m.use(OXIDE);
        m.at([0, 0, 0.066], null, () => m.cyl(0.0141, 0.009, 20, 0.0005));
        m.use(ARMOUR);
        for (const z of [-0.036, 0.034]) m.at([-0.008, 0.012, z], null, () =>
          m.front(poly([[-0.016, -0.004], [0.007, -0.016], [0.015, -0.007], [0.004, 0.018], [-0.012, 0.016]], 0.003), 0.017, { bevel: 0.0014 }));
      });
      // Counterweight cheeks on the fixed rear tube.
      m.at([0.0635, -0.004, 0.128], null, () => {
        m.use(ARMOUR);
        m.side(poly([[-0.062, -0.03], [-0.074, 0.004], [-0.052, 0.027], [0.058, 0.027], [0.074, 0.008], [0.06, -0.03]], 0.006), 0.017, {
          bevel: 0.002, holes: [-0.04, -0.008, 0.024].map(z => rect(z, -0.016, z + 0.02, 0.014, 0.004)),
        });
        m.use(F.barrelBlack);
        m.at([-0.004, 0, 0], null, () => m.box(0.007, 0.036, 0.11, 0.001));
        hexX(m, 0.009, 0.0195, 0.052, 1, 0.003);
        hexX(m, 0.009, 0.0195, -0.045, 1, 0.003);
      });
    });
  });
  m.part('siegeCradle', [0, AXIS, 0], () => {
    // Fixed collar behind the lock ring.
    m.use(F.parkerized);
    m.lathe([[0.0525, -0.578, 0], [0.066, -0.584], [0.07, -0.594], [0.07, -0.618], [0.0525, -0.622, 0]], 36, { chamfer: 0.0014 });
    m.use(ARMOUR);
    m.lathe([[0.069, -0.599, 0], [0.0725, -0.601], [0.0725, -0.611], [0.069, -0.613, 0]], 36, { chamfer: 0.0006 });
    // The ring the left hand turns to lock the round in: knurled, with three lugs.
    m.part('siegeLock', [0, 0, -0.638], () => {
      m.use(F.steel);
      m.lathe([[0.0585, 0.014, 0], [0.074, 0.013], [0.0765, 0.009], [0.0765, -0.009], [0.074, -0.013], [0.0585, -0.014, 0]], 40, { chamfer: 0.001 });
      m.use(OXIDE);
      for (let i = 0; i < 3; i++) m.at([0, 0, 0], [0, 0, i * Math.PI * 2 / 3 + 2.62], () => m.at([0, 0.079, 0], null, () =>
        m.front(poly([[-0.016, -0.004], [0.016, -0.004], [0.011, 0.009], [-0.011, 0.009]], 0.003), 0.023, { bevel: 0.0014 })));
      m.use(F.steelDark);
      for (let i = 0; i < 24; i++) if (i % 8 > 1) m.at([0, 0, 0], [0, 0, i * Math.PI / 12 + 2.62], () =>
        m.at([0, 0.0768, 0], null, () => m.box(0.0045, 0.0022, 0.02, 0.0005)));
    });
    // Three claws, opening forward to the shoulder of the warhead: one below, two high on the flanks.
    for (let i = 0; i < 3; i++) m.at([0, 0, 0], [0, 0, i * Math.PI * 2 / 3 + Math.PI], () => {
      m.part(`siegeClaw${i}`, [0, 0.068, -0.665], () => {
        m.use(F.anodizedGrey);
        m.side(poly([
          [0.012, -0.012], [0.012, 0.009], [-0.034, 0.03], [-0.092, 0.083], [-0.18, 0.085], [-0.2, 0.076],
          [-0.18, 0.071], [-0.1, 0.069], [-0.046, 0.012], [-0.016, -0.012],
        ], 0.005), 0.021, { bevel: 0.0022, holes: [poly([[-0.036, 0.012], [-0.032, 0.02], [-0.08, 0.064], [-0.086, 0.06]], 0.002)] });
        m.use(F.rubber);
        m.at([0, 0.0695, -0.14], null, () => m.box(0.024, 0.005, 0.064, 0.0014));
        m.use(OXIDE);
        m.at([0, 0.086, -0.142], null, () => m.side(poly([[-0.03, -0.003], [0.03, -0.003], [0.024, 0.0035], [-0.024, 0.0035]], 0.001), 0.011, { bevel: 0.0008 }));
        m.mirror(() => hexX(m, 0.0108, 0, 0, 1, 0.0052));
      });
    });
    // The guidance laser, moved out past the warhead's shoulder.
    m.at([-0.149, 0.052, -0.66], null, () => {
      m.use(F.anodized);
      m.side(poly([[0.036, -0.012], [0.036, 0.009], [0.018, 0.014], [-0.03, 0.014], [-0.04, 0.006], [-0.04, -0.012]], 0.003), 0.023, { bevel: 0.0016 });
      m.at([0.043, -0.017, 0.012], [0, 0, -0.42], () => m.box(0.084, 0.008, 0.022, 0.0014));
      m.use(F.black);
      m.at([0, 0.001, -0.0405], null, () => m.cyl(0.0072, 0.006, 16, 0.0006));
      m.glow('siegeLaser', () => m.at([0, 0.001, -0.0438], null, () => m.cyl(0.0032, 0.0008, 12, 0)));
      m.use(F.black);
      m.at([0, 0.001, 0.0362], null, () => m.box(0.017, 0.007, 0.0012, 0.0004));
      m.glow('siegeLed', () => m.at([0, 0.001, 0.037], null, () => m.box(0.0125, 0.0018, 0.0006, 0)));
    });
  });
  m.part('siegeLoad', [0, 0, 0], () => siegeRound(m));
}

/** The round itself: a motor the size of a whole plain rocket, and a warhead twice as wide that never goes in the tube. */
function siegeRound(m: Mesher): void {
  const lathe = (pts: readonly (readonly [number, number, number?])[], seg = 40, chamfer = 0): void => m.lathe(pts, seg, { chamfer, smooth: 34 });
  m.part('siegeRound', [0, AXIS, 0], () => {
    // Motor, with the folded fins lying along it. Not a barrel finish: a fresh round must not glow with the tube's heat.
    m.use(F.steelDark);
    m.lathe([[0, -0.36, 0], [0.024, -0.325], [0.04, -0.325], [0.0435, -0.334], [0.0435, -0.352], [0.036, -0.362], [0.036, -0.52], [0.0435, -0.53], [0.0435, -0.716, 0]], 28, { chamfer: 0.001 });
    m.use(F.steel);
    for (let i = 0; i < 6; i++) m.at([0, 0, -0.44], [0, 0, i * Math.PI / 3], () => m.at([0, 0.0385, 0], null, () =>
      m.side(poly([[-0.074, -0.004], [0.074, -0.004], [0.06, 0.006], [-0.05, 0.006]], 0.002), 0.005, { bevel: 0.0008 })));
    m.use(OXIDE);
    for (const z of [-0.55, -0.69]) m.at([0, 0, z], null, () => m.cyl(0.0447, 0.012, 28, 0.0006));
    // Boat-tail, body, shoulder and nose.
    // The tail cone is what the shooter sees of it: painted, ribbed, and ringed in the warhead's colour.
    m.use({ ...F.olive, color: 0x676b45 });
    lathe([[0.0435, -0.71, 0], [0.057, -0.716], [HEAD - 0.012, -0.784], [HEAD - 0.012, -0.79, 0]], 44, 0.001);
    m.use(F.steelDark);
    for (let i = 0; i < 12; i++) m.at([0, 0, 0], [0, 0, i * Math.PI / 6 + 0.26], () =>
      m.side(poly([[-0.719, 0.058], [-0.722, 0.066], [-0.779, HEAD - 0.005], [-0.784, HEAD - 0.012]], 0.001), 0.005, { bevel: 0.0006 }));
    m.use({ ...F.olive, color: 0x676b45 });
    lathe([[HEAD - 0.012, -0.785, 0], [HEAD, -0.795], [HEAD, -0.974], [HEAD - 0.006, -0.984, 0]], 48, 0.0014);
    m.use(F.barrelBlack);
    for (const z of [-0.8, -0.968]) lathe([[HEAD - 0.001, z + 0.007, 0], [HEAD + 0.0032, z + 0.005], [HEAD + 0.0032, z - 0.005], [HEAD - 0.001, z - 0.007, 0]], 44, 0.0006);
    // Lifting lugs and seams, so the drum reads as built and not turned.
    m.use(F.steelDark);
    for (let i = 0; i < 6; i++) m.at([0, 0, -0.884], [0, 0, i * Math.PI / 3 + 0.52], () => m.at([0, HEAD + 0.001, 0], null, () =>
      m.side(poly([[-0.066, -0.004], [0.066, -0.004], [0.056, 0.0035], [-0.056, 0.0035]], 0.002), 0.008, { bevel: 0.0008 })));
    m.at([-(HEAD + 0.0012), 0.01, -0.884], [0, -Math.PI / 2, 0], () => m.decal('warn', 0.044, 0.044, 0xe8d9a8));
    m.at([0, HEAD + 0.0018, -0.884], [-Math.PI / 2, 0, -Math.PI / 2], () => m.decal('hazard', 0.1, 0.02, 0xe0a92a));
    m.at([HEAD + 0.0012, 0.01, -0.884], [0, Math.PI / 2, 0], () => m.decal('serial', 0.09, 0.024, 0xe8e2cc));

    const ogive = (r0: number, r1: number, z0: number, z1: number, pow: number): [number, number, number?][] => {
      const pts: [number, number, number?][] = [[r0, z0, 0]];
      for (let i = 1; i <= 16; i++) {
        const t = i / 16;
        pts.push([r1 + (r0 - r1) * (1 - t ** pow), z0 + (z1 - z0) * t, i === 16 ? 0 : undefined]);
      }
      return pts;
    };
    const band = (z: number, r: number, w: number): void => lathe([[r - 0.001, z + w, 0], [r + 0.0022, z + w * 0.8], [r + 0.0022, z - w * 0.8], [r - 0.001, z - w, 0]], 44);
    /** A warhead's nose, and its colour ringed on the tail cone where the shooter can read it. */
    const nose = (name: string, colour: Finish, draw: () => void): void => m.part(name, [0, 0, 0], () => {
      m.at([0, 0, -0.982 * (1 - NOSE)], null, () => m.scaled(NOSE, draw));
      m.use(colour);
      lathe([[HEAD - 0.026, -0.7625, 0], [HEAD - 0.0205, -0.7615], [HEAD - 0.0115, -0.7745], [HEAD - 0.0165, -0.778, 0]], 48);
    });
    // One nose a warhead, so the round says what it is from the front as well as from the cradle.
    nose('siegeHe', F.yellow, () => {
      m.use({ ...F.olive, color: 0x676b45 });
      lathe(ogive(0.1, 0.02, -0.982, -1.17, 1.9), 44);
      m.use(F.yellow);
      band(-0.99, 0.0995, 0.008);
      m.use(F.steel);
      lathe([[0.021, -1.165, 0], [0.023, -1.17], [0.021, -1.186], [0.0095, -1.196], [0.0095, -1.226], [0.005, -1.232], [0, -1.232, 0]], 20, 0.0008);
    });
    nose('siegeWp', F.white, () => {
      m.use(F.white);
      lathe(ogive(0.1, 0.024, -0.982, -1.17, 1.9), 44);
      m.use(F.bureauRed);
      band(-0.99, 0.0995, 0.009);
      lathe([[0.0835, -1.079, 0], [0.0845, -1.081], [0.0755, -1.103], [0.0745, -1.104, 0]], 44);
      m.use(F.steelDark);
      lathe([[0.025, -1.164, 0], [0.027, -1.17], [0.027, -1.19], [0.012, -1.2], [0, -1.2, 0]], 20, 0.0008);
    });
    nose('siegeThermo', F.yellow, () => {
      m.use(F.anodized);
      lathe([[0.1, -0.982, 0], [0.106, -0.992], [0.106, -1.09], [0.096, -1.112], [0.074, -1.122], [0.06, -1.122, 0]], 44, 0.0014);
      m.use(F.yellow);
      for (const z of [-1.022, -1.064]) band(z, 0.106, 0.009);
      m.glow('siegeArm', () => lathe([[0.056, -1.1222, 0], [0.056, -1.1234], [0.051, -1.1234], [0.051, -1.1222, 0]], 40));
      m.use(F.steelDark);
      lathe([[0.06, -1.122, 0], [0.06, -1.115], [0.022, -1.115], [0.016, -1.13], [0.0085, -1.134], [0.0085, -1.23], [0.017, -1.234], [0.017, -1.246], [0, -1.25, 0]], 28, 0.0008);
    });
    nose('siegeTandem', F.bureauRed, () => {
      m.use(F.parkerized);
      lathe([[0.1, -0.982, 0], [0.1, -1.0], [0.052, -1.092], [0.031, -1.1, 0]], 44, 0.0012);
      m.use(F.bureauRed);
      band(-0.991, 0.0995, 0.008);
      m.use(F.steel);
      m.at([0, 0, -1.12], null, () => m.cyl(0.0285, 0.05, 24, 0.001));
      m.use(F.steelDark);
      lathe([[0.029, -1.138, 0], [0.053, -1.144], [0.053, -1.202], [0.03, -1.226], [0.011, -1.23, 0]], 36, 0.0012);
      m.use(F.yellow);
      band(-1.172, 0.053, 0.007);
      m.use(F.brass);
      lathe([[0.011, -1.228, 0], [0.0095, -1.268], [0.004, -1.276], [0, -1.276, 0]], 16);
    });
    nose('siegeBunker', OXIDE, () => {
      m.use(F.steelDark);
      lathe(ogive(0.102, 0.03, -0.98, -1.2, 1.45), 44);
      m.use(F.parkerized);
      for (let i = 0; i < 6; i++) m.at([0, 0, -1.04], [0, 0, i * Math.PI / 3], () => m.at([0, 0.097, 0], null, () =>
        m.side(poly([[0.05, -0.012], [0.05, 0.007], [-0.052, -0.006], [-0.066, -0.022]], 0.002), 0.012, { bevel: 0.0014 })));
      m.use(OXIDE);
      band(-0.989, 0.1015, 0.008);
      m.use(F.steel);
      lathe([[0.034, -1.186, 0], [0.032, -1.204], [0.014, -1.246], [0, -1.25, 0]], 24, 0.0008);
    });
    nose('siegeTripwire', F.steel, () => {
      m.use(F.anodizedGrey);
      lathe([[0.1, -0.982, 0], [0.104, -0.99], [0.104, -1.09], [0.088, -1.106], [0.05, -1.106, 0]], 44, 0.0014);
      m.use(F.black);
      lathe([[0.05, -1.106, 0], [0.05, -1.09], [0.026, -1.09], [0.026, -1.1], [0, -1.1, 0]], 32);
      m.glow('siegeRing', () => lathe([[0.076, -1.1055, 0], [0.076, -1.1072], [0.07, -1.1072], [0.07, -1.1055, 0]], 40));
      m.use(F.steel);
      for (let i = 0; i < 4; i++) m.at([0, 0, -1.09], [0, 0, i * Math.PI / 2 + Math.PI / 4], () => m.at([0, 0.096, 0], null, () =>
        m.side(poly([[0.06, -0.006], [0.06, 0.012], [-0.05, 0.03], [-0.072, 0.02], [-0.03, -0.004]], 0.003), 0.015, { bevel: 0.0016 })));
    });
  });
}

function buildRocket(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0016;
  bed(m, false);
  tubeLong(m);
  wpKit(m);
  thermoKit(m);
  tandemKit(m);
  bunkerKit(m);
  tripwireKit(m);
  airburstKit(m);
  boosterVent(m);
  twinRack(m);
  siegeKit(m);
  grips(m);
  breech(m);
  m.part('plainLoad', [0, 0, 0], () => round(m, ''));
  // The glove brings a full pair up on a removable loading clip.
  m.part('carrier', [0, AXIS, 0], () => {
    m.use(OXIDE);
    m.front(poly([[-0.025, 0], [0.157, 0], [0.145, 0.016], [0.015, 0.016]], 0.003), 0.033, {
      bevel: 0.001, holes: [rect(0.022, 0.004, 0.11, 0.012, 0.003)],
    });
    m.use(F.barrel);
    for (const x of [0, TWIN_X]) m.at([x, -0.004, 0], null, () => m.front(rect(-0.016, -0.006, 0.016, 0.006, 0.003), 0.025, { bevel: 0.001 }));
  });
  m.part('trigger', [0, -0.0125, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0065, { bevel: 0.0007 });
  });
  const base = ['', 'breech', 'trigger', 'lever'];
  const loads = ['he', ...Object.keys(AMMO)];
  bakeModAo(m.tree, [{
    on: base,
    shade: [base, ['carrier'], ['rocket'], ['muzzleStd', 'muzzleStd2'], ['tubeLong', 'tubeLong2'], ['twinRack', 'twinHood', 'twinRocket'],
      ['airburstKit', 'airburstDial'], ['boosterVent'], ['siegeKit'], ['siegeCradle', 'siegeLock', 'siegeClaw0', 'siegeClaw1', 'siegeClaw2'],
      ['siegeRound', 'siegeHe'], ...['Wp', 'Thermo', 'Tandem', 'Bunker', 'Tripwire'].map(k => ['siege' + k]),
      ...loads.map(k => [k + 'Kit', k + 'Jacket', k + 'Nose', k + 'Nose2'])],
  }], 0.005);
  const model = new Model(m, kit.mats, {
    ao: false,
    glows: {
      reticle: [0xff3a22, 2.6],
      laser: [0xff3020, 6],
      wpLed: [0xfff2cc, 5.5],
      thermoLed: [0xffa028, 5.5],
      thermoArm: [0xffa028, 4.5],
      tandemLed: [0xff8828, 5.5],
      bunkerLed: [0xff7820, 5.5],
      tripLed: [0xff3a22, 5.8],
      tripRing: [0xff3a22, 4.8],
      airburstLed: [0xffaa2c, 5.5],
      boosterLed: [0xff8a24, 5.0],
      boosterGauge: [0xffa028, 5.5],
      siegeLaser: [0xff3020, 6],
      siegeLed: [0xffa028, 5.5],
      siegeArm: [0xffa028, 4.5],
      siegeRing: [0xff3a22, 4.8],
    },
    screens: { lock: [168, 76] },
  });
  model.socket('muzzle', [0, AXIS, -0.71]);
  model.socket('muzzleLong', [0, AXIS, TUBE_LONG_END - 0.02]);
  model.socket('muzzle1', [TWIN_X, TWIN_Y, -0.71]);
  model.socket('muzzleLong1', [TWIN_X, TWIN_Y, TUBE_LONG_END - 0.02]);
  // Guided laser emitter sockets aligned with the optic's lower laser designator pod (hip) and objective axis (ADS).
  model.socket('lam', [-0.087, AXIS + 0.028, -0.296]);
  model.socket('lamAim', [-0.087, AXIS + 0.056, -0.296]);
  // The siege cradle carries the emitter out past the warhead, wherever its muzzle is.
  model.socket('lamSiege', [-0.149, 0.053, -0.71], [0, 0, 0], 'siegeCradle');
  model.socket('eject', [0, AXIS + 0.05, 0.2]);
  model.hand('gripR', [0.018, -0.052, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.foregrip('gripL', [-0.018, AXIS - R - 0.075, -0.3]);
  model.hand('latch', [-0.08, AXIS, -0.059], [0, 0, -1], [1, 0, 0]);
  model.hand('rocketHold', [-0.04, 0.041, -0.091], [0, 0, -1], [0.72, -0.68, 0], 'rocket');
  model.grasp('carrierHold', [0.046, 0.016, 0], [0, -1, 0], [0.55, 0, -0.84], 'carrier');
  model.hand('clear', [-0.132, AXIS + 0.10, -0.23], [0, 0, -1], [0.8, -0.6, 0]);
  // Under the drum's near flank to carry it, flat behind its base to push it home, and on the ring to lock it.
  model.hand('siegeHold', [-0.098, -0.092, -0.85], [0.1, 0.1, -1], [0.7, -0.72, 0], 'siegeRound');
  model.hand('siegeLockHold', [-0.074, 0.022, 0], [0, 0.25, -1], [0.45, 0.89, 0], 'siegeLock');
  model.hand('siegeClear', [-0.27, AXIS - 0.03, -0.72], [0, 0, -1], [0.8, 0.3, 0]);
  model.hand('leverHold', [-0.034, 0.014, 0.0], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'lever');
  return model;
}

function readout(a: Anim): void {
  const s = a.model!.screens.lock;
  if (!s) return;
  const { g, canvas, texture } = s;
  const w = canvas.width;
  const h = canvas.height;
  const ready = a.mag > 0;
  const dialing = a.mods?.has('rocketAirburst') && a.charge > 0.001;
  g.fillStyle = '#100604';
  g.fillRect(0, 0, w, h);
  g.fillStyle = dialing ? '#ffaa30' : ready ? '#ff5a2a' : '#6a2a1c';
  g.font = '800 32px "Courier New", monospace';
  g.textBaseline = 'top';
  if (dialing) {
    const ab = TUNING.rocketAirburst;
    const range = Math.round(ab.minRange + a.charge * (ab.maxRange - ab.minRange));
    g.fillText(`AB ${String(range).padStart(2, '0')}M`, 8, 6);
  } else if (a.mods?.has('rocketSiege')) {
    g.fillText(ready ? 'SIEGE' : 'EMPTY', 8, 6);
  } else if (a.mods?.has('rocketTwin')) {
    g.fillText(ready ? `DU ${a.mag}/2` : 'EMPTY', 8, 6);
  } else {
    g.fillText(ready ? 'ARMED' : 'EMPTY', 8, 6);
  }
  if (ready && !dialing) {
    const code = a.mods?.has('rocketThermo') ? 'TB' : a.mods?.has('rocketWp') ? 'WP'
      : a.mods?.has('rocketTripwire') ? 'TW' : a.mods?.has('rocketTandem') ? 'AP' : a.mods?.has('rocketBunker') ? 'BB' : 'HE';
    g.fillStyle = '#ffc266';
    g.font = '800 23px "Courier New", monospace';
    g.fillText(code, 125, 10);
  }
  g.font = '700 16px "Courier New", monospace';
  g.fillText(`RES ${String(a.reserve).padStart(2, '0')}`, 8, 48);
  for (let i = 0; i < 5; i++) {
    g.globalAlpha = dialing ? (i / 5 <= a.charge ? 1 : 0.2) : ready ? 1 - i * 0.16 : 0.2;
    g.fillRect(96 + i * 13, 50, 9, 16);
  }
  g.globalAlpha = 1;
  texture.needsUpdate = true;
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.09);
  const p = a.reload;
  // A launcher with nothing in it should look empty the moment the rocket leaves.
  const loaded = a.mag > 0;
  P.carrier!.visible = false;
  const isTwin = a.mods?.has('rocketTwin') === true;
  if (a.mods?.has('rocketSiege')) {
    P.rocket!.visible = P.twinRocket!.visible = false;
    P.siegeRound!.visible = loaded;
    a.glow('siegeLaser', 0.85);
    a.glow('siegeLed', loaded ? 0.85 + 0.15 * Math.sin(a.time * 3.6) : 0.25);
    a.glow('siegeArm', 0.85);
    a.glow('siegeRing', 0.7 + 0.3 * Math.sin(a.time * 7.5));
  } else if (a.mods === null) {
    // Resting studio clone: keep both warheads visible (dressModel hides twinRack unless rocketTwin is fitted).
    P.rocket!.visible = loaded;
    P.twinRocket!.visible = true;
  } else if (isTwin) {
    // Barrel 0 (main tube) fires first (`mag` 2 -> 1), Barrel 1 (twin tube) fires second (`mag` 1 -> 0).
    P.rocket!.visible = a.mag >= 2;
    P.twinRocket!.visible = a.mag >= 1;
  } else {
    P.rocket!.visible = loaded;
    P.twinRocket!.visible = false;
  }
  a.glow('reticle', loaded ? 0.95 + 0.05 * Math.sin(a.time * 11) : 0.25);
  a.glow('laser', 0.85);
  if (a.mods?.has('rocketWp')) {
    a.glow('wpLed', 0.7 + 0.3 * Math.sin(a.time * 5.2));
  }
  if (a.mods?.has('rocketThermo')) {
    // Steady while a round is in the tube, dim while it is empty.
    a.glow('thermoLed', loaded ? 0.85 + 0.15 * Math.sin(a.time * 3.4) : 0.3);
    a.glow('thermoArm', 0.8);
  }
  if (a.mods?.has('rocketTandem')) {
    a.glow('tandemLed', loaded ? 0.85 + 0.15 * Math.sin(a.time * 6.0) : 0.25);
  }
  if (a.mods?.has('rocketBunker')) {
    a.glow('bunkerLed', loaded ? 0.8 + 0.2 * Math.sin(a.time * 3.0) : 0.25);
  }
  if (a.mods?.has('rocketTripwire')) {
    const pulse = 0.65 + 0.35 * Math.sin(a.time * 7.5);
    a.glow('tripLed', loaded ? pulse : 0.25);
    a.glow('tripRing', loaded ? pulse : 0.2);
  }
  if (a.mods?.has('rocketAirburst')) {
    const dialing = a.charge > 0.001;
    a.glow('airburstLed', dialing ? 0.9 + 0.4 * a.charge : loaded ? 0.55 : 0.2);
    if (P.airburstDial) P.airburstDial.rotation.x = a.charge * Math.PI * 1.6;
  }
  if (a.mods?.has('rocketBooster')) {
    const hot = a.sinceFire < 0.7 ? 1 - a.sinceFire / 0.7 : 0;
    a.glow('boosterLed', 0.45 + hot * 0.95);
    a.glow('boosterGauge', loaded ? 0.75 + hot * 0.6 : 0.3 + hot * 0.5);
  }

  const rock = bump(a.sinceFire, 0.02, 0.36);
  a.gunR.x += rock * 0.035;
  a.gunP.y -= rock * 0.012 + (1 - outCubic(a.draw)) * 0.08;
  if (a.mods?.has('rocketSiege')) {
    siegeClip(a, loaded, p);
    return;
  }
  if (p < 0) return;

  const open = outCubic(seg(p, 0.06, 0.22)) * (1 - inQuad(seg(p, 0.697, 0.78)));
  const angle = -1.84 * open;
  const lid = P.breech!;
  lid.rotation.z = angle;
  // Rotate both halves rigidly about the outside pin of the fitted rack.
  if (isTwin) {
    lid.position.x += TWIN_X * (1 - Math.cos(angle));
    lid.position.y -= TWIN_X * Math.sin(angle);
  }

  // A partial twin reload leaves the far round in place. With one spare and two empty
  // tubes the next shot uses the far barrel, exactly as it does at mag == 1.
  const pair = isTwin && !loaded && a.reserve > 1;
  const farOnly = isTwin && !loaded && !pair;
  const rise = inOut(seg(p, 0.18, 0.343));
  const across = inOut(seg(p, 0.321, 0.436));
  const drop = inOut(seg(p, 0.436, 0.51));
  // Present the side of the round on the lift. Its longest tip stays left of the bed
  // until the tail clears the rail. Both angles reach zero before the drop starts.
  const carry = 1 - across;
  const offsetX = -(0.436 + (pair || farOnly ? TWIN_X : 0)) * carry;
  const offsetY = -0.54 * (1 - rise) + 0.115 * (1 - drop);
  const shove = inQuad(seg(p, 0.51, pair ? 0.604 : 0.648));
  const rk = P.rocket!;
  rk.visible = !farOnly && p >= 0.18;
  // The glove tracks the carried round even when only the far channel is being replenished.
  rk.rotation.set(0.29 * carry, -0.59 * carry, 0);
  rk.position.x += offsetX + (farOnly ? TWIN_X : 0);
  rk.position.y += offsetY;
  rk.position.z += (1 - shove) * RAM;
  if (isTwin && !loaded) {
    const second = P.twinRocket!;
    second.visible = p >= 0.18;
    second.rotation.copy(rk.rotation);
    second.position.x += offsetX;
    second.position.y += offsetY;
    second.position.z += (1 - (pair ? inQuad(seg(p, 0.575, 0.665)) : shove)) * RAM;
  }

  if (pair) {
    const clip = P.carrier!;
    clip.visible = p >= 0.18 && p < 0.7;
    const lift = inOut(seg(p, 0.51, 0.563));
    const strip = inOut(seg(p, 0.541, 0.645));
    const discard = inQuad(seg(p, 0.605, 0.7));
    // Bridge the two rounds at their motor collars. The pair stays parallel as it turns.
    const pitch = rk.rotation.x;
    const yaw = rk.rotation.y;
    const z = -0.085 * Math.cos(yaw);
    clip.position.set(offsetX - 0.085 * Math.sin(yaw) - strip * 0.38,
      AXIS + offsetY - z * Math.sin(pitch) + 0.047 + lift * 0.069 - discard * 0.53,
      SEATED + RAM + z * Math.cos(pitch));
  }

  const present = hold(p, 0, 0.18, 0.796, 0.984);
  const seat = pair ? 0.604 : 0.648;
  const ram = p >= seat ? thud(seg(p, seat, seat + 0.07)) : 0;
  const slam = p >= 0.78 ? thud(seg(p, 0.78, 0.91)) : 0;
  a.gunR.x -= present * 0.105 + slam * 0.024;
  a.gunP.x -= present * (isTwin ? 0.133 : 0.078);
  a.gunP.y -= present * 0.024 + slam * 0.012;
  a.gunP.z -= present * 0.048 + ram * 0.013;

  P.lever!.rotation.x -= bump(p, 0.824, 0.935);
  const h = a.left;
  h.fingerRate = 38;
  h.to('latch', inOut(seg(p, 0, 0.06)));
  h.to('pouchL', inOut(seg(p, 0.065, 0.166)));
  h.to(pair ? 'carrierHold' : 'rocketHold', inOut(seg(p, 0.165, 0.225)));
  if (!pair) h.to('clear', inOut(seg(p, seat, 0.696)));
  else h.to('pouchL', inOut(seg(p, 0.637, 0.69)));
  h.to('latch', inOut(seg(p, 0.705, 0.78)));
  h.to('leverHold', inOut(seg(p, 0.793, 0.847)));
  h.to('gripL', inOut(seg(p, 0.91, 1)));
  h.shape(HANDS.cup, hold(p, 0.13, 0.2, seat, 0.72));
  h.shape(HANDS.foregrip, hold(p, 0.73, 0.786, 0.91, 1));
}

/**
 * The siege round goes in from the front. The gun comes back off the shoulder and lifts its muzzle, the left hand brings the
 * round up from below with the drum in its palm, lines the motor up, pushes it home, and turns the locking ring a third.
 */
function siegeClip(a: Anim, loaded: boolean, p: number): void {
  const P = a.parts;
  // The claws are sprung: they stand open on an empty cradle, and snap out as the round leaves.
  const reloading = p >= 0;
  const gripped = reloading ? seg(p, 0.6, 0.67) : loaded ? 1 : 0;
  const spring = loaded || reloading ? 0 : bump(a.sinceFire, 0, 0.2) * 0.12;
  const spread = (1 - gripped) * 0.17 + spring;
  for (let i = 0; i < 3; i++) P[`siegeClaw${i}`]!.rotation.x = spread;
  const lock = P.siegeLock!;
  const turned = reloading ? inOut(seg(p, 0.7, 0.785)) : loaded ? 1 : 0;
  lock.rotation.z = (1 - turned) * 0.62;
  if (!reloading) return;

  const long = a.mods?.has('rocketTube') === true;
  const present = hold(p, 0, 0.17, 0.82, 0.985);
  const seat = 0.655;
  const ram = p >= seat ? thud(seg(p, seat, seat + 0.09)) : 0;
  const snap = p >= 0.785 ? thud(seg(p, 0.785, 0.88)) : 0;
  // Back towards the chest and nose up, so the muzzle comes to the hand: further with the longer tube.
  a.gunP.z += present * (long ? 0.86 : 0.62) + ram * 0.02;
  // Low and to the right: the last rocket is still flying to the crosshair, and the shooter is looking past this.
  a.gunP.x += present * 0.045;
  a.gunP.y -= present * (long ? 0.235 : 0.205) + snap * 0.007;
  // Up again to lock it: by then that rocket has usually landed.
  a.gunP.y += hold(p, 0.62, 0.7, 0.8, 0.92) * 0.075;
  a.gunR.x += present * 0.15 - ram * 0.03 + snap * 0.012;
  a.gunR.y += present * 0.13;

  const rk = P.siegeRound!;
  const rise = outCubic(seg(p, 0.17, 0.4));
  const line = inOut(seg(p, 0.34, 0.5));
  const shove = inQuad(seg(p, 0.52, seat));
  const carry = 1 - line;
  rk.visible = p >= 0.17;
  // It comes up on the left of the gun, nose out, and swings in behind its own motor.
  rk.rotation.set(0.1 * carry, 0.36 * carry, 0);
  rk.position.x -= 0.07 * carry;
  rk.position.y -= 0.58 * (1 - rise) + 0.13 * carry;
  // The motor is 0.37 m long in the tube: it waits just clear of the claws and goes straight in.
  rk.position.z -= (1 - shove) * 0.47;

  const h = a.left;
  h.fingerRate = 30;
  h.to('pouchL', inOut(seg(p, 0.02, 0.15)));
  h.to('siegeHold', inOut(seg(p, 0.15, 0.21)));
  h.to('siegeLockHold', inOut(seg(p, 0.665, 0.715)));
  h.to('gripL', inOut(seg(p, 0.82, 0.95)));
  h.shape(HANDS.cup, hold(p, 0.12, 0.2, 0.67, 0.71));
  h.shape(HANDS.foregrip, hold(p, 0.69, 0.725, 0.94, 1));
}

export function rocketDef(kit: Kit): ViewDef {
  return {
    id: 'rocket',
    model: buildRocket(kit),
    pos: [0.255, -0.215, -0.36],
    rot: [0.012, 0.075, 0],
    // ADS: through the optic, its reticle on the eye line and the eyecup close.
    sight: [-0.087, 0.138, -0.1198], relief: 0.1,
    recoil: { back: 0.085, lift: 0.018, pitch: 0.075, yaw: 0, roll: 0, omega: 22, zeta: 0.56 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    heatPerShot: 0.4,
    mods: {
      rocketTube: {
        part: 'tubeLong', also: 'tubeLong2', hides: ['muzzleStd', 'muzzleStd2'], muzzle: 'muzzleLong',
        alsoMoves: [{ part: 'siegeLoad', z: LONG_SHIFT }, { part: 'siegeCradle', z: LONG_SHIFT }],
      },
      rocketWp: { part: 'wpKit', also: ['wpJacket', 'wpNose', 'wpNose2', 'siegeWp'], hides: ['heNose', 'heNose2', 'siegeHe'] },
      rocketThermo: { part: 'thermoKit', also: ['thermoJacket', 'thermoNose', 'thermoNose2', 'siegeThermo'], hides: ['heNose', 'heNose2', 'siegeHe'] },
      rocketTandem: { part: 'tandemKit', also: ['tandemJacket', 'tandemNose', 'tandemNose2', 'siegeTandem'], hides: ['heNose', 'heNose2', 'siegeHe'] },
      rocketBunker: { part: 'bunkerKit', also: ['bunkerJacket', 'bunkerNose', 'bunkerNose2', 'siegeBunker'], hides: ['heNose', 'heNose2', 'siegeHe'] },
      rocketTripwire: { part: 'tripwireKit', also: ['tripwireJacket', 'tripwireNose', 'tripwireNose2', 'siegeTripwire'], hides: ['heNose', 'heNose2', 'siegeHe'] },
      rocketAirburst: { part: 'airburstKit' },
      rocketTwin: { part: 'twinRack', also: 'twinHood' },
      rocketSiege: { part: 'siegeKit', also: ['siegeCradle', 'siegeLoad'], hides: ['plainLoad'] },
      rocketBooster: { part: 'boosterVent' },
    },
    animate: clip,
    readout,
  };
}

