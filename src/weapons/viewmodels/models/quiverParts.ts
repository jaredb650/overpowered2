/**
 * Mod geometry for the Quiver missile launcher: the first 16 mods (quiverParts2.ts has the second batch) across its slots (3 pods including all 3 six-tube layouts,
 * 4 warheads, MIRV bus, 2 sights, 3 motors, overcharge trigger, and 2 helix muzzle assemblies).
 *
 * Every piece is built from bevelled 2D profiles, turned solids and fasteners with 2–3 contrasting finishes, never bare
 * primitives. Pod-tailored attachments sit inside their launcher parent (`boxUnit`, `sixUnit`, `microUnit`, `samUnit`) so
 * every multi-slot combination stacks cleanly with zero clipping or floating.
 */
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { circle, curve, ngon, poly, rect, type V2 } from '../kit/shapes';
import { hexX, hose, knurl, rail, rivet, screw, screwY } from '../kit/details';
import {
  AXIS, BELLY, DECK, FACE, HALF, MICRO_CELLS, MICRO_GROUPS, MOUNT, REAR, RING_Y, ROUND_Z,
  SAM, SIX_TUBES, TOP, type SixKind, type Tube,
} from './quiverSpec';
import {
  MICRO_LOOK, NEW_WARHEADS, buildFeed, buildNewDeck, buildNewOrd, buildNewSights, kickerVent, lineLadder, newNoseGeo, ramBreech, ringCrown,
  scorchVent, type NewWarhead,
} from './quiverParts2';

// Blue-grey ceramic armour on black woven pressure vessels. Vermilion marks releases.
export const SHELL = { ...F.anodizedGrey, color: 0x879ba6, rough: 0.4 };
export const SLATE = { ...F.anodized, color: 0x364d5c };
const TAB = { ...F.anodized, color: 0xe34a27 };

/** Splayed vents cut right through a cheek plate. The backing is the pod itself. */
export function vanes(m: Mesher, x: number, y: number, z: number, finish: Finish = SHELL): void {
  m.at([x, y, z], null, () => {
    m.use(finish);
    m.side(poly([[-0.115, -0.017], [0.104, -0.017], [0.117, 0.006], [0.093, 0.019],
      [-0.086, 0.019], [-0.115, 0.002]], 0.004, 1), 0.007, {
      bevel: 0.001, holes: [-0.086, -0.05, -0.014, 0.022, 0.058].map(a =>
        poly([[a, -0.011], [a + 0.019, -0.011], [a + 0.034, 0.012], [a + 0.015, 0.012]], 0.002, 1)),
    });
  });
}

/** Guarded targeting display, shared by the shoulder pod and the interceptor's IFF unit. */
export function consoleFace(m: Mesher, sam = false): void {
  m.use(sam ? TAB : SHELL);
  m.front(poly([[-0.03, -0.02], [-0.021, -0.031], [0.021, -0.031], [0.03, -0.02],
    [0.03, 0.028], [0.023, 0.035], [-0.023, 0.035], [-0.03, 0.028]], 0.004, 1), 0.026, { bevel: 0.002 });
  m.use(F.rubber);
  m.at([0, 0.002, 0.014], null, () => m.front(rect(-0.027, -0.029, 0.027, 0.029, 0.007, 2), 0.008, { bevel: 0.0014 }));
  m.at([0, -0.003, 0.0182], null, () => m.screen('locks', 0.046, 0.036));
  for (let i = 0; i < 4; i++) {
    m.glow(`lamp${i}`, () => m.at([(i - 1.5) * 0.011, 0.023, 0.0184], null, () => m.box(0.008, 0.0025, 0.001, 0)));
  }
  m.use(F.carbon);
  m.at([0, 0.034, 0.003], null, () => m.top(poly([
    [-0.032, -0.009], [-0.019, -0.04], [0.019, -0.04], [0.032, -0.009], [0.032, 0.025], [-0.032, 0.025],
  ], 0.003, 1), 0.005, { bevel: 0.001 }));
}

export type WarheadKind = 'cluster' | 'tandem' | 'fuse' | 'flechette' | NewWarhead;
export const WARHEADS: readonly WarheadKind[] = ['cluster', 'tandem', 'fuse', 'flechette', ...NEW_WARHEADS];

/** Draws a decal when present in the kit's atlas (skipped cleanly in headless unit tests with mock materials). */
export function optDecal(m: Mesher, name: string, w: number, h: number, color: number): void {
  if (m.decals[name]) m.decal(name, w, h, color);
}

/** Capitalises a warhead id for part names (`cluster` -> `Cluster`). */
function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Right/left flank offsets of `ordMount` so the flank ordnance unit hugs each pod cleanly. */
export const ORD_MOUNT_SHIFT: Readonly<Record<SixKind | 'micro' | 'sam', { x: number; y: number }>> = {
  twin: { x: -0.043, y: -0.022 },
  comb: { x: -0.041, y: 0 },
  ring: { x: -0.025, y: 0.024 },
  micro: { x: -0.003, y: 0 },
  sam: { x: -0.004, y: 0.004 },
};

// -------------------------------------------------------------------------------------------------
// Warhead nose geometry (placed directly on rounds so tips move with reload & hide when spent)
// -------------------------------------------------------------------------------------------------

/**
 * Adds a distinct warhead nose cap around a missile's nose (`z` is the tip base, `scale` scales radial & axial size:
 * 1.0 for 66 mm box rounds, 0.84 for six-tube rounds, 1.85 for the heavy SAM missile).
 */
export function warheadNoseGeo(m: Mesher, kind: WarheadKind, zBase: number, scale: number): void {
  const s = scale;
  const seg = s > 1.2 ? 14 : 8;
  m.at([0, 0, zBase], null, () => {
    if ((NEW_WARHEADS as readonly string[]).includes(kind)) {
      newNoseGeo(m, kind as NewWarhead, s);
      return;
    }
    if (kind === 'cluster') {
      // Perforated scatter-head collar with safety-yellow band and radial submunition dimples.
      m.use(F.yellow);
      m.lathe([[0.0218 * s, 0.012 * s, 0], [0.0224 * s, 0.004 * s], [0.0214 * s, -0.014 * s], [0.017 * s, -0.032 * s, 0]], seg, { chamfer: 0, smooth: 40 });
      m.use(F.steelDark);
      m.lathe([[0.0172 * s, -0.030 * s, 0], [0.014 * s, -0.046 * s], [0.007 * s, -0.056 * s], [0, -0.058 * s, 0]], seg, { chamfer: 0, smooth: 40 });
      m.use(F.brass);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        m.at([Math.cos(a) * 0.0165 * s, Math.sin(a) * 0.0165 * s, -0.024 * s], [0, 0, a], () => {
          m.box(0.0032 * s, 0.0042 * s, 0.018 * s, 0);
        });
      }
      return;
    }
    if (kind === 'tandem') {
      // Long stepped copper/brass tandem precursor probe extending cleanly past the tube mouth.
      m.use(F.copper);
      m.lathe([
        [0.0218 * s, 0.006 * s, 0], [0.0222 * s, -0.006 * s], [0.0165 * s, -0.026 * s],
        [0.012 * s, -0.030 * s], [0.012 * s, -0.044 * s], [0.0068 * s, -0.048 * s],
      ], seg, { chamfer: 0, smooth: 36 });
      m.use(F.brass);
      m.lathe([
        [0.007 * s, -0.047 * s, 0], [0.007 * s, -0.072 * s], [0.0095 * s, -0.076 * s],
        [0.0095 * s, -0.084 * s], [0.0045 * s, -0.095 * s], [0.0012 * s, -0.098 * s, 0],
      ], Math.max(8, seg - 2), { chamfer: 0, smooth: 36 });
      m.use(F.steelDark);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        m.at([Math.cos(a) * 0.013 * s, Math.sin(a) * 0.013 * s, -0.036 * s], [0, 0, a], () => {
          m.box(0.003 * s, 0.0024 * s, 0.02 * s, 0);
        });
      }
      return;
    }
    if (kind === 'fuse') {
      // Heavy blunted hardened-steel bunker-buster penetrator cap with crimson delay-fuse ring & brass timer band.
      m.use(F.red);
      m.lathe([[0.0218 * s, 0.010 * s, 0], [0.0226 * s, 0.002 * s], [0.0226 * s, -0.014 * s], [0.0205 * s, -0.018 * s, 0]], seg, { chamfer: 0, smooth: 36 });
      m.use(F.brass);
      m.lathe([[0.0208 * s, -0.017 * s, 0], [0.0212 * s, -0.026 * s], [0.0192 * s, -0.030 * s, 0]], seg, { chamfer: 0, smooth: 36 });
      m.use(F.blued);
      m.lathe([
        [0.0195 * s, -0.029 * s, 0], [0.0175 * s, -0.048 * s], [0.0135 * s, -0.062 * s],
        [0.0115 * s, -0.066 * s], [0, -0.067 * s, 0],
      ], seg, { chamfer: 0, smooth: 40 });
      return;
    }
    // Flechette: ribbed dark-gunmetal dart-canister crown with brushed-steel dart-slit vents & crimson band.
    m.use(F.red);
    m.lathe([[0.0216 * s, 0.008 * s, 0], [0.0224 * s, -0.004 * s], [0.0212 * s, -0.010 * s, 0]], seg, { chamfer: 0, smooth: 36 });
    m.use(F.parkerized);
    m.lathe([
      [0.0212 * s, -0.010 * s, 0], [0.0202 * s, -0.038 * s], [0.0175 * s, -0.056 * s],
      [0.0135 * s, -0.060 * s], [0.011 * s, -0.055 * s, 0],
    ], seg, { chamfer: 0, smooth: 36 });
    m.use(F.steel);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      m.at([Math.cos(a) * 0.0188 * s, Math.sin(a) * 0.0188 * s, -0.036 * s], [0, 0, a], () => {
        m.box(0.0036 * s, 0.0022 * s, 0.036 * s, 0);
      });
    }
    // Cluster of bright steel dart tips visible inside the canister crown.
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const r = k === 0 ? 0 : 0.0068 * s;
      m.at([Math.cos(a) * r, Math.sin(a) * r, -0.058 * s], null, () => {
        m.lathe([[0.002 * s, 0.008 * s, 0], [0.0018 * s, -0.004 * s], [0.0003 * s, -0.014 * s, 0]], 6, { chamfer: 0 });
      });
    }
  });
}

/** Attaches the ten warhead nose parts directly onto the currently open round part (`round0..3`, `sixRound0..5`, `samRound`). */
export function attachRoundWarheads(m: Mesher, prefix: string, zBase: number, scale: number): void {
  for (const kind of WARHEADS) {
    m.part(`nose${cap(kind)}${prefix}`, [0, 0, 0], () => warheadNoseGeo(m, kind, zBase, scale));
  }
}

/** Returns every `also` part name for a given warhead across all 4 pods. */
export function warheadAlso(kind: WarheadKind): string[] {
  const c = cap(kind);
  const out: string[] = [];
  for (let i = 0; i < 4; i++) out.push(`nose${c}Box${i}`);
  for (let i = 0; i < 6; i++) out.push(`nose${c}Six${i}`);
  out.push(`nose${c}Micro`, `nose${c}Sam`);
  return out;
}

// -------------------------------------------------------------------------------------------------
// Pod-specific collar / thruster / muzzle-device helpers
// -------------------------------------------------------------------------------------------------

/** Four diagonal dispersion petals on a bolted collar frame for `quiverMirv`. */
function mirvPetals(m: Mesher, pts: readonly (readonly [number, number, number])[], z: number, scale = 1): void {
  for (const [x, y, ang] of pts) {
    m.at([x, y, z], [0, 0, ang], () => {
      // Machined dark-steel hinge knuckle & splayed bronze dispersion petal.
      m.use(F.steelDark);
      m.box(0.014 * scale, 0.011 * scale, 0.022 * scale, 0.001);
      m.at([0.008 * scale, 0, -0.018 * scale], [0, -0.22, 0], () => {
        m.use(F.copper);
        m.side(poly([
          [0.018 * scale, -0.004 * scale], [0.018 * scale, 0.004 * scale],
          [-0.024 * scale, 0.0055 * scale], [-0.045 * scale, 0.001 * scale], [-0.026 * scale, -0.0055 * scale],
        ], 0.001, 1), 0.006 * scale, { bevel: 0.0006 });
      });
      m.use(F.parkerized);
      m.at([0.002 * scale, 0.0058 * scale, 0], [-Math.PI / 2, 0, 0], () => m.cyl(0.0022 * scale, 0.001, 6, 0));
    });
  }
}

/** Twin-vented titanium/steel rear thruster shroud with angled cooling fins & brass igniter manifolds (`quiverSprint`). */
function sprintBlock(m: Mesher, hw: number, hh: number, yCenter: number, zRear: number): void {
  m.at([0, yCenter, zRear + 0.026], null, () => {
    // Chamfered outer brushed-steel shroud ring framing the rear exhaust face.
    m.use(F.steel);
    m.front(rect(-hw - 0.008, -hh - 0.008, hw + 0.008, hh + 0.008, 0.014, 1), 0.052, {
      bevel: 0.002, holes: [rect(-hw + 0.004, -hh + 0.004, hw - 0.004, hh - 0.004, 0.01, 1)],
    });
    // Dark heat-shield liner band inside the shroud.
    m.use(F.steelDark);
    m.front(rect(-hw - 0.0105, -hh - 0.0105, hw + 0.0105, hh + 0.0105, 0.015, 1), 0.014, {
      bevel: 0, holes: [rect(-hw + 0.001, -hh + 0.001, hw - 0.001, hh - 0.001, 0.01, 1)],
    });
    // Angled side heat-dissipation fins on both flanks (super readable in FP & studio!).
    m.mirror(() => {
      for (let i = 0; i < 4; i++) {
        const y = (-1.5 + i) * (hh * 0.48);
        m.at([hw + 0.013, y, 0.004], [0, 0, 0.22], () => {
          m.use(i % 2 ? F.copper : F.steel);
          m.top(poly([[-0.007, -0.027], [0.011, -0.009], [0.011, 0.034], [-0.007, 0.023]], 0.001, 1), 0.005, { bevel: 0 });
        });
      }
      // Machined brass booster-igniter fuel manifold & pressure fitting on each lower flank.
      m.at([hw + 0.011, -hh * 0.55, -0.018], null, () => {
        m.use(F.brass);
        m.cyl(0.0065, 0.044, 10, 0.0007);
        m.at([0, 0, 0.024], null, () => m.cyl(0.0074, 0.009, 10, 0.0005));
        m.use(F.steelDark);
        hexX(m, 0.0068, 0, -0.012, 1, 0.0024);
      });
    });
    // Upper exhaust vent spoiler fins.
    for (const x of [-hw * 0.52, 0, hw * 0.52]) {
      m.at([x, hh + 0.011, 0.006], null, () => {
        m.use(F.parkerized);
        m.box(0.011, 0.011, 0.044, 0);
      });
    }
  });
}

/** Heavy fluted gunmetal/brass helical vortex-synchronizer collar projecting ahead of the face (`quiverBraid`). */
function braidFrame(m: Mesher, hw: number, hh: number, yCenter: number, zFace: number): void {
  m.at([0, yCenter, zFace - 0.028], null, () => {
    // Burnished copper inlet and black crown.
    m.use(F.copper);
    m.at([0, 0, 0.016], null, () => m.front(rect(-hw - 0.007, -hh - 0.007, hw + 0.007, hh + 0.007, 0.014, 1), 0.016, {
      bevel: 0.0016, holes: [rect(-hw + 0.004, -hh + 0.004, hw - 0.004, hh - 0.004, 0.009, 1)],
    }));
    m.use(F.steelDark);
    m.at([0, 0, -0.020], null, () => m.front(rect(-hw - 0.005, -hh - 0.005, hw + 0.005, hh + 0.005, 0.013, 1), 0.012, {
      bevel: 0.0014, holes: [rect(-hw + 0.003, -hh + 0.003, hw - 0.003, hh - 0.003, 0.009, 1)],
    }));
    // Angled twisted brass/steel helical vortex guide vanes bridging rear flange to front crown!
    const vanes: readonly [number, number, number][] = [
      [-hw - 0.004, hh * 0.55, 0.35], [-hw - 0.004, -hh * 0.55, 0.35],
      [hw + 0.004, hh * 0.55, -0.35], [hw + 0.004, -hh * 0.55, -0.35],
      [-hw * 0.52, hh + 0.004, 0.32], [hw * 0.52, hh + 0.004, 0.32],
      [-hw * 0.52, -hh - 0.004, -0.32], [hw * 0.52, -hh - 0.004, -0.32],
    ];
    for (const [vx, vy, twist] of vanes) {
      const horiz = Math.abs(vy) > hh;
      m.at([vx, vy, -0.002], horiz ? [0, twist, 0] : [twist, 0, 0], () => {
        m.use(F.brass);
        m.box(horiz ? 0.006 : 0.0085, horiz ? 0.0085 : 0.006, 0.044, 0);
        m.use(F.steel);
        m.at([0, 0, -0.012], null, () => m.box(horiz ? 0.0072 : 0.01, horiz ? 0.01 : 0.0072, 0.006, 0));
      });
    }
    // Corner hex clamp bolts.
    m.mirror(() => {
      hexX(m, hw + 0.007, hh * 0.72, 0.016, 1, 0.0026);
      hexX(m, hw + 0.007, -hh * 0.72, 0.016, 1, 0.0026);
    });
  });
}

/** Electronic proximity-fuse programmer arch with twin optical rangefinder eyes & copper induction coils (`quiverAirburst`). */
function airburstArch(m: Mesher, hw: number, yTop: number, zFace: number): void {
  m.at([0, yTop, zFace - 0.024], null, () => {
    // Bright ceramic rangefinder bridge.
    m.use(F.white);
    m.front(poly([
      [-hw - 0.009, -0.028], [-hw - 0.009, 0.004, 0.004], [-hw * 0.78, 0.022, 0.005],
      [hw * 0.78, 0.022, 0.005], [hw + 0.009, 0.004, 0.004], [hw + 0.009, -0.028],
      [hw + 0.001, -0.028], [hw + 0.001, 0.004, 0.003], [hw * 0.68, 0.009, 0.003],
      [-hw * 0.68, 0.009, 0.003], [-hw - 0.001, 0.004, 0.003], [-hw - 0.001, -0.028],
    ], 0.002, 1), 0.036, { bevel: 0.0016 });
    // Twin forward-facing optical rangefinder eyes on the crown.
    m.mirror(() => {
      m.at([hw * 0.42, 0.016, -0.014], null, () => {
        m.use(F.steelDark);
        m.pipe(0.0082, 0.0055, 0.016, 10);
        m.glass(() => m.at([0, 0, -0.004], null, () => m.cyl(0.0054, 0.001, 8, 0)));
      });
      // Wrapped copper induction coil cylinder tucked on each upper corner.
      m.at([hw + 0.009, -0.006, 0.002], null, () => {
        m.use(F.copperCoil);
        m.lathe([
          [0.0055, 0.015, 0], [0.0085, 0.014], [0.0085, 0.005], [0.0072, 0.002],
          [0.0072, -0.002], [0.0085, -0.005], [0.0085, -0.014], [0.0055, -0.015, 0],
        ], 10, { chamfer: 0.0004 });
        m.use(F.parkerized);
        hexX(m, 0.008, -0.014, 0.002, 1, 0.0022);
      });
    });
    // Tiny inset programmer-ready LED on the rear-left corner facing the shooter.
    m.use(F.black);
    m.at([-hw * 0.55, 0.015, 0.0185], null, () => m.box(0.011, 0.0045, 0.0015, 0));
    m.glow('abLed', () => m.at([-hw * 0.55, 0.015, 0.0192], null, () => m.box(0.007, 0.002, 0.001, 0)));
  });
}

/**
 * The second batch's muzzle, breech and vent assemblies on one pod, named for it (`ringBox`, `lineSix`...). `hw`, `hh`: the pod's
 * half size at `y`; `top`: its deck; `round`: the SAM's tube.
 */
function pod2(m: Mesher, pod: 'Box' | 'Six' | 'Micro' | 'Sam', hw: number, hh: number, y: number, top: number, face: number, rear: number, round = false): void {
  m.part(`ring${pod}`, [0, 0, 0], () => ringCrown(m, hw, hh, y, face, round));
  m.part(`line${pod}`, [0, 0, 0], () => lineLadder(m, hw, top, face));
  m.part(`ram${pod}`, [0, 0, 0], () => ramBreech(m, hw, hh, y, rear, round));
  m.part(`scorch${pod}`, [0, 0, 0], () => scorchVent(m, hw, hh, y, rear, round));
  m.part(`kicker${pod}`, [0, 0, 0], () => kickerVent(m, hw, hh, y, rear, round));
}
export const POD2 = ['ring', 'line', 'ram', 'scorch', 'kicker'] as const;

/** Builds the 4 box-pod specific attachments inside `boxUnit` (`mirvCollarBox`, `sprintBox`, `braidBox`, `airburstBox`). */
export function buildBoxPodAttachments(m: Mesher): void {
  m.part('mirvCollarBox', [0, 0, 0], () => {
    m.at([0, AXIS, FACE + 0.036], null, () => {
      m.use(F.parkerized);
      m.front(rect(-HALF - 0.005, -HALF - 0.005, HALF + 0.005, HALF + 0.005, 0.014, 1), 0.022, {
        bevel: 0.0015, holes: [rect(-HALF + 0.002, -HALF + 0.002, HALF - 0.002, HALF - 0.002, 0.01, 1)],
      });
    });
    mirvPetals(m, [
      [-HALF - 0.005, AXIS + HALF - 0.005, Math.PI * 0.75],
      [HALF + 0.005, AXIS + HALF - 0.005, Math.PI * 0.25],
      [-HALF - 0.005, AXIS - HALF + 0.005, -Math.PI * 0.75],
      [HALF + 0.005, AXIS - HALF + 0.005, -Math.PI * 0.25],
    ], FACE + 0.030);
  });
  m.part('sprintBox', [0, 0, 0], () => sprintBlock(m, HALF, HALF, AXIS, REAR));
  m.part('braidBox', [0, 0, 0], () => braidFrame(m, HALF, HALF, AXIS, FACE));
  m.part('airburstBox', [0, 0, 0], () => airburstArch(m, HALF, TOP, FACE));
  pod2(m, 'Box', HALF, HALF, AXIS, TOP, FACE, REAR);
}

// -------------------------------------------------------------------------------------------------
// 1. Six-Tube Pod (`quiverSix`): twin | comb | ring
// -------------------------------------------------------------------------------------------------

/** One scaled 6-tube seeker round, along its tube. */
function sixRoundGeo(m: Mesher): void {
  const s = 0.84;
  m.use(F.anodizedGrey);
  m.lathe([[0.019 * s, 0.2, 0], [0.0215 * s, 0.196], [0.0215 * s, -0.1, 0]], 12);
  m.use(F.steelDark);
  for (let k = 0; k < 4; k++) {
    m.at([0, 0, 0.17], [0, 0, (k / 4) * Math.PI * 2 + Math.PI / 4], () => {
      m.at([0.017, 0, 0], null, () => m.box(0.006, 0.0018, 0.048, 0));
    });
  }
  m.use(F.yellow);
  m.lathe([[0.0215 * s, -0.1, 0], [0.0218 * s, -0.112], [0.0215 * s, -0.118, 0]], 12, { chamfer: 0 });
  m.use({ ...F.olive, color: 0x657480 });
  const nose: [number, number, number?][] = [[0.0215 * s, -0.118, 0]];
  for (let k = 1; k <= 5; k++) {
    const t = k / 5;
    nose.push([0.0215 * s * (1 - t ** 1.6) + 0.0026, -0.118 - t * 0.058, 0]);
  }
  m.lathe(nose, 12, { chamfer: 0, smooth: 40 });
  m.glass(() => m.at([0, 0, -0.177], null, () => m.cyl(0.003, 0.0018, 8, 0)));
}

/** Adds bores, dark-steel muzzle collars, and flared rear venturis for a set of tubes. */
function sixTubeBoresAndVenturis(m: Mesher, tubes: readonly Tube[], bore: number): void {
  for (const [x, y] of tubes) {
    m.at([x, y, FACE - 0.006], null, () => {
      m.use(F.black);
      m.at([0, 0, 0.2], null, () => m.lathe([[bore - 0.0005, -0.2, 0], [bore, 0.2, 0]], 12));
      m.use(F.steelDark);
      m.at([0, 0, -0.006], null, () => m.lathe([
        [bore + 0.0032, 0.002, 0], [bore + 0.0032, -0.004], [bore, -0.004, 0], [bore, 0.002, 0],
      ], 12, { chamfer: 0.0006 }));
    });
    m.at([x, y, REAR + 0.004], null, () => {
      m.use(F.steelDark);
      m.lathe([[bore + 0.0036, 0.024, 0], [bore + 0.002, 0.018], [bore - 0.0036, 0, 0]], 12, { chamfer: 0.0006 });
      m.use(F.black);
      m.at([0, 0, 0.01], null, () => m.cyl(bore - 0.0052, 0.004, 10, 0));
    });
  }
}

export function buildSixPod(m: Mesher, kind: SixKind): void {
  const tubes = SIX_TUBES[kind];
  const bore = 0.020;
  const len = REAR - FACE;
  const zMid = (REAR + FACE) / 2;

  m.part('sixUnit', [0, 0, 0], () => {
    if (kind === 'twin') {
      // Central dark structural spine carrying the top deck (`TOP = 0.159`, width `±DECK = ±0.04`).
      m.use(F.parkerized);
      m.at([0, 0, zMid], null, () => {
        m.front(poly([
          [-0.036, BELLY], [0.036, BELLY], [0.042, 0.056, 0.006], [0.042, 0.146, 0.006],
          [0.038, TOP, 0.004], [-0.038, TOP, 0.004], [-0.042, 0.146, 0.006], [-0.042, 0.056, 0.006],
        ], 0.003, 1), len, { bevel: 0.0024 });
      });
      // Reinforced spine ribs & top carry bails.
      m.use(F.steelDark);
      for (const z of [-0.40, -0.22, -0.04, 0.13]) {
        m.at([0, 0.104, z], null, () => m.box(0.088, 0.116, 0.014, 0.0016, 0.006));
      }
      for (const z of [-0.34, 0.1]) m.at([0, TOP + 0.006, z], null, () => m.box(0.028, 0.01, 0.012, 0.0018));
      // The three-round wings float outboard of the spine on two red trunnions.
      const podOutline = poly([
        [0.012, 0.048, 0.012], [0.078, 0.022, 0.016], [0.104, 0.036, 0.014],
        [0.104, 0.116, 0.014], [0.078, 0.130, 0.016], [0.012, 0.104, 0.012],
      ], 0.008, 2);
      m.mirror(() => {
        m.use(F.carbon);
        m.at([0, 0, zMid], null, () => m.front(podOutline, len, { bevel: 0.003 }));
        vanes(m, 0.106, 0.091, 0.048);
        m.use(SHELL);
        m.at([0.071, 0.126, -0.144], [0, 0, 0.38], () =>
          m.top(poly([[-0.023, -0.307], [0.023, -0.223], [0.023, 0.244], [-0.023, 0.32]], 0.009), 0.008, {
            bevel: 0.0015, holes: [-0.198, -0.057, 0.084].map(z => rect(-0.014, z, 0.014, z + 0.112, 0.006, 1)),
          }));
        // Pressed dark-olive reinforcement bands around each pod.
        m.use(SLATE);
        const rib = poly([
          [0.014, 0.046, 0.012], [0.078, 0.019, 0.016], [0.107, 0.035, 0.014],
          [0.107, 0.117, 0.014], [0.078, 0.133, 0.016], [0.014, 0.106, 0.012],
        ], 0.008, 1);
        for (const z of [-0.38, -0.20, -0.072, 0.17]) {
          m.use(z === -0.38 || z === 0.17 ? TAB : SLATE);
          m.at([0, 0, z], null, () => m.front(rib, 0.016, { bevel: 0.0016 }));
        }
        // Hex bolts clamping the pods to the central spine.
        for (const z of [-0.40, -0.22, -0.04, 0.13]) hexX(m, 0.104, 0.076, z, 1, 0.0024);
      });
      // Front face & rear bulkhead perforated with the 6 tube bores.
      m.use(SLATE);
      const leftHoles = tubes.filter(([x]) => x < 0).map(([x, y]) => circle(x, y, bore, 12));
      const rightHoles = tubes.filter(([x]) => x > 0).map(([x, y]) => circle(x, y, bore, 12));
      const leftPod = podOutline.map(([x, y]): V2 => [-x, y]).reverse();
      m.at([0, 0, FACE - 0.006], null, () => {
        m.front(podOutline, 0.012, { bevel: 0.0018, holes: rightHoles });
        m.front(leftPod, 0.012, { bevel: 0.0018, holes: leftHoles });
      });
      m.at([0, 0, REAR + 0.004], null, () => {
        m.front(podOutline, 0.008, { bevel: 0.0016, holes: rightHoles });
        m.front(leftPod, 0.008, { bevel: 0.0016, holes: leftHoles });
      });
      // Stencils & hazard strip on left pod and spine top.
      m.at([-0.1052, 0.088, -0.15], [0, -Math.PI / 2, 0], () => optDecal(m, 'quiver', 0.13, 0.025, 0xd8c35a));
      m.at([-0.1052, 0.056, -0.08], [0, -Math.PI / 2, 0], () => optDecal(m, 'serial', 0.095, 0.010, 0xb0ad90));
      m.at([0, TOP + 0.0012, -0.40], [-Math.PI / 2, 0, 0], () => optDecal(m, 'hazard', 0.076, 0.020, 0xc9a227));
      m.at([0, TOP + 0.0012, 0.12], [-Math.PI / 2, 0, 0], () => optDecal(m, 'warn', 0.024, 0.024, 0xd8c35a));
      // Mount bracket bridging the raised painter onto the spine's left shoulder.
      m.use(F.anodized);
      m.at([-0.048, 0.148, -0.12], null, () => m.box(0.022, 0.014, 0.084, 0.0016));

      // Twin-tailored attachments (`mirvCollarSix`, `sprintSix`, `braidSix`, `airburstSix`).
      m.part('mirvCollarSix', [0, 0, 0], () => {
        m.use(F.parkerized);
        m.at([0, 0, FACE + 0.036], null, () => {
          m.front(rect(-0.109, 0.020, 0.109, 0.136, 0.014, 1), 0.020, {
            bevel: 0.0015, holes: [rect(-0.098, 0.030, 0.098, 0.126, 0.01, 1)],
          });
        });
        mirvPetals(m, [
          [-0.108, 0.118, Math.PI * 0.78], [0.108, 0.118, Math.PI * 0.22],
          [-0.108, 0.038, -Math.PI * 0.78], [0.108, 0.038, -Math.PI * 0.22],
        ], FACE + 0.030, 0.95);
      });
      m.part('sprintSix', [0, 0, 0], () => sprintBlock(m, 0.104, 0.056, 0.078, REAR));
      m.part('braidSix', [0, 0, 0], () => braidFrame(m, 0.104, 0.056, 0.078, FACE));
      m.part('airburstSix', [0, 0, 0], () => airburstArch(m, 0.096, TOP, FACE));
      pod2(m, 'Six', 0.104, 0.056, 0.078, TOP, FACE, REAR);
    } else if (kind === 'comb') {
      // Staggered 2x3 wide honeycomb block (`x = ±0.102`, `y = BELLY..TOP`).
      const combProf = poly([
        [-0.102, BELLY + 0.008, 0.010], [-0.088, BELLY, 0.010], [0.084, BELLY, 0.012],
        [0.102, BELLY + 0.026, 0.012], [0.102, TOP - 0.008, 0.010], [0.088, TOP, 0.010],
        [-0.084, TOP, 0.012], [-0.102, TOP - 0.026, 0.012],
      ], 0.008, 2);
      m.use(SHELL);
      m.at([0, 0, zMid], null, () => m.front(combProf, len, { bevel: 0.003 }));
      m.use(SLATE);
      const ribProf = poly([
        [-0.105, BELLY + 0.006, 0.010], [-0.090, BELLY - 0.003, 0.010], [0.086, BELLY - 0.003, 0.012],
        [0.105, BELLY + 0.025, 0.012], [0.105, TOP - 0.006, 0.010], [0.090, TOP + 0.003, 0.010],
        [-0.086, TOP + 0.003, 0.012], [-0.105, TOP - 0.025, 0.012],
      ], 0.008, 1);
      for (const z of [-0.38, -0.20, -0.02, 0.12]) m.at([0, 0, z], null, () => m.front(ribProf, 0.016, { bevel: 0.0016 }));
      const holes = tubes.map(([x, y]) => circle(x, y, bore, 12));
      m.at([0, 0, FACE - 0.006], null, () => m.front(combProf, 0.012, { bevel: 0.0018, holes }));
      m.at([0, 0, REAR + 0.004], null, () => m.front(combProf, 0.008, { bevel: 0.0016, holes }));
      m.use(F.steelDark);
      for (const z of [-0.34, 0.1]) m.at([0, TOP + 0.006, z], null, () => m.box(0.03, 0.01, 0.012, 0.0018));
      for (let i = 0; i < 6; i++) {
        const z = -0.42 + i * 0.12;
        m.at([-0.1025, TOP - 0.026, z], [0, -Math.PI / 2, 0], () => rivet(m, 0.002));
        m.at([-0.1025, BELLY + 0.014, z], [0, -Math.PI / 2, 0], () => rivet(m, 0.002));
      }
      m.at([-0.1032, AXIS + 0.008, -0.16], [0, -Math.PI / 2, 0], () => optDecal(m, 'quiver', 0.14, 0.026, 0xd8c35a));
      m.at([-0.1032, AXIS - 0.024, 0.02], [0, -Math.PI / 2, 0], () => optDecal(m, 'serial', 0.1, 0.011, 0xb0ad90));
      m.at([0, TOP + 0.0012, -0.40], [-Math.PI / 2, 0, 0], () => optDecal(m, 'hazard', 0.16, 0.022, 0xc9a227));
      m.at([0, TOP + 0.0012, 0.12], [-Math.PI / 2, 0, 0], () => optDecal(m, 'warn', 0.026, 0.026, 0xd8c35a));

      m.part('mirvCollarSix', [0, 0, 0], () => {
        m.use(F.parkerized);
        m.at([0, 0, FACE + 0.036], null, () => m.front(rect(-0.107, BELLY - 0.004, 0.107, TOP + 0.004, 0.014, 1), 0.020, {
          bevel: 0.0015, holes: [rect(-0.097, BELLY + 0.005, 0.097, TOP - 0.005, 0.01, 1)],
        }));
        mirvPetals(m, [
          [-0.106, TOP - 0.010, Math.PI * 0.75], [0.106, TOP - 0.010, Math.PI * 0.25],
          [-0.106, BELLY + 0.010, -Math.PI * 0.75], [0.106, BELLY + 0.010, -Math.PI * 0.25],
        ], FACE + 0.030);
      });
      m.part('sprintSix', [0, 0, 0], () => sprintBlock(m, 0.102, HALF, AXIS, REAR));
      m.part('braidSix', [0, 0, 0], () => braidFrame(m, 0.102, HALF, AXIS, FACE));
      m.part('airburstSix', [0, 0, 0], () => airburstArch(m, 0.096, TOP, FACE));
      pod2(m, 'Six', 0.102, HALF, AXIS, TOP, FACE, REAR);
    } else {
      // Ring: cylindrical 6-tube rotary cluster around a central hub spindle (`RING_Y = 0.122`, `RING_R = 0.056`).
      const drumR = 0.086;
      // Central steel hub spindle & front cap.
      m.use(F.steelDark);
      m.at([0, RING_Y, zMid], null, () => m.cyl(0.028, len + 0.024, 14, 0.0016));
      m.use(F.steel);
      m.at([0, RING_Y, FACE - 0.018], null, () => m.lathe([[0.024, 0.012, 0], [0.024, 0.002], [0.014, -0.010], [0, -0.012, 0]], 12, { chamfer: 0.0008 }));
      // Six individual ribbed olive barrels around the hub.
      for (const [x, y] of tubes) {
        m.use(SHELL);
        m.at([x, y, zMid], null, () => m.pipe(0.026, bore, len, 12));
      }
      // Three machined dark-olive/parkerized outer drum binding collars with cooling flutes & bolts.
      for (const [z, w, fin] of [[-0.44, 0.052, F.oliveDark], [-0.14, 0.11, F.olive], [0.14, 0.068, F.oliveDark]] as const) {
        m.use(fin);
        m.at([0, RING_Y, z], null, () => {
          m.front(ngon(0, 0, drumR, 12, Math.PI / 12), w, {
            bevel: 0.002, holes: tubes.map(([x, y]) => circle(x, y - RING_Y, bore + 0.004, 10)),
          });
        });
      }
      // Front & rear drum bulkheads.
      m.use(SLATE);
      const ringHoles = tubes.map(([x, y]) => circle(x, y - RING_Y, bore, 12));
      m.at([0, RING_Y, FACE - 0.006], null, () => m.front(circle(0, 0, drumR - 0.001, 20), 0.012, { bevel: 0.0018, holes: ringHoles }));
      m.at([0, RING_Y, REAR + 0.004], null, () => m.front(circle(0, 0, drumR - 0.002, 20), 0.008, { bevel: 0.0016, holes: ringHoles }));
      // Bottom mounting saddle to the fire-control box & top mounting bridge at `TOP + MOUNT.ring.top` (`0.209`).
      m.use(F.parkerized);
      m.at([0, BELLY + 0.006, -0.08], null, () => m.box(0.064, 0.016, 0.48, 0.0018));
      m.at([0, TOP + MOUNT.ring.top - 0.006, -0.10], null, () => m.box(DECK * 2, 0.014, 0.56, 0.0018, 0.004));
      m.at([-drumR - 0.001, RING_Y, -0.14], [0, -Math.PI / 2, 0], () => optDecal(m, 'quiver', 0.10, 0.022, 0xd8c35a));
      m.at([0, TOP + MOUNT.ring.top + 0.0015, -0.34], [-Math.PI / 2, 0, 0], () => optDecal(m, 'hazard', 0.076, 0.018, 0xc9a227));

      m.part('mirvCollarSix', [0, 0, 0], () => {
        m.use(F.parkerized);
        m.at([0, RING_Y, FACE + 0.036], null, () => m.pipe(drumR + 0.005, drumR - 0.002, 0.022, 20));
        mirvPetals(m, [
          [-drumR * 0.72, RING_Y + drumR * 0.72, Math.PI * 0.75],
          [drumR * 0.72, RING_Y + drumR * 0.72, Math.PI * 0.25],
          [-drumR * 0.72, RING_Y - drumR * 0.72, -Math.PI * 0.75],
          [drumR * 0.72, RING_Y - drumR * 0.72, -Math.PI * 0.25],
        ], FACE + 0.030);
      });
      m.part('sprintSix', [0, 0, 0], () => sprintBlock(m, drumR - 0.004, drumR - 0.004, RING_Y, REAR));
      m.part('braidSix', [0, 0, 0], () => braidFrame(m, drumR - 0.004, drumR - 0.004, RING_Y, FACE));
      m.part('airburstSix', [0, 0, 0], () => airburstArch(m, 0.072, TOP + MOUNT.ring.top, FACE));
      pod2(m, 'Six', drumR - 0.004, drumR - 0.004, RING_Y, TOP + MOUNT.ring.top, FACE, REAR);
    }

    // Bores, collars & rear venturis common to all 3 layouts.
    sixTubeBoresAndVenturis(m, tubes, bore);

    // Six reloadable rounds (`sixRound0..5`), each carrying its 4 warhead nose parts.
    tubes.forEach(([x, y], i) => {
      m.part(`sixRound${i}`, [x, y, ROUND_Z], () => {
        sixRoundGeo(m);
        attachRoundWarheads(m, `Six${i}`, -0.118, 0.84);
      });
    });
  });
}

// -------------------------------------------------------------------------------------------------
// 2. Micro-Missile Pod (`quiverMicro`): outer pod + removable 24-cell cassette
// -------------------------------------------------------------------------------------------------

export function buildMicroPod(m: Mesher): void {
  const hw = HALF + 0.003;
  const len = REAR - FACE;
  const zMid = (REAR + FACE) / 2;
  const cassZ = FACE + 0.14;

  m.part('microUnit', [0, 0, 0], () => {
    // Sliding cassette rails and a hollow receiver.
    m.at([0, AXIS, zMid + 0.015], null, () => {
      m.use(SLATE);
      m.front(poly([
        [-hw, -HALF + 0.012], [-hw + 0.012, -HALF], [hw - 0.012, -HALF], [hw, -HALF + 0.012],
        [hw, HALF - 0.012], [hw - 0.012, HALF], [-hw + 0.012, HALF], [-hw, HALF - 0.012],
      ], 0.006, 1), len - 0.03, { bevel: 0.001, holes: [rect(-0.059, -0.054, 0.059, 0.054, 0.009, 1)] });
      m.mirror(() => {
        vanes(m, hw + 0.006, 0.007, 0.189);
        m.use(F.yellow);
        m.at([0.047, HALF, 0], null, () => m.top(rect(-0.006, -0.28, 0.006, 0.303, 0.005, 1), 0.008, { bevel: 0.001 }));
        m.use(SHELL);
        for (const z of [-0.264, -0.109, 0.05, 0.209]) {
          m.at([0.056, HALF - 0.009, z], [0, 0, -0.78], () =>
            m.top(poly([[-0.013, -0.047], [0.014, -0.031], [0.014, 0.056], [-0.013, 0.043]], 0.004, 1), 0.009, { bevel: 0.001 }));
        }
      });
      // Dark polymer side guide rails & recessed latch tracks.
      m.use(F.polymer);
      m.mirror(() => {
        m.at([hw + 0.001, 0, -0.06], null, () => m.box(0.005, 0.044, 0.44, 0.0012));
        for (const y of [-0.044, 0.044]) m.at([hw + 0.0015, y, 0.02], null, () => m.box(0.004, 0.012, 0.56, 0.001));
      });
    });
    // Front reinforced polymer cassette mouth collar & twin steel cassette release latch levers.
    m.at([0, AXIS, FACE + 0.008], null, () => {
      m.use(F.anodized);
      m.front(rect(-hw - 0.003, -HALF - 0.003, hw + 0.003, HALF + 0.003, 0.012, 1), 0.026, {
        bevel: 0.002, holes: [rect(-0.0595, -0.0545, 0.0595, 0.0545, 0.008, 1)],
      });
      m.mirror(() => {
        // Pivoting cassette retention latch lever on each front flank.
        m.at([hw + 0.006, 0, 0.028], null, () => {
          m.use(F.steelDark);
          m.side(poly([[-0.028, -0.008], [0.026, -0.008], [0.032, 0.006], [0.016, 0.014], [-0.024, 0.010]], 0.002, 1), 0.008, { bevel: 0.0008 });
          m.use(F.yellow);
          m.at([0.024, 0.005, 0], null, () => m.box(0.010, 0.008, 0.008, 0.0006));
          hexX(m, 0.0045, 0, -0.012, 1, 0.0024);
        });
      });
    });
    // Rear multi-port louvered exhaust grille block.
    m.at([0, AXIS, REAR + 0.010], null, () => {
      m.use(F.parkerized);
      m.front(rect(-hw, -HALF, hw, HALF, 0.012, 1), 0.022, {
        bevel: 0.0018, holes: [rect(-hw + 0.010, -HALF + 0.010, hw - 0.010, HALF - 0.010, 0.006, 1)],
      });
      m.use(F.black);
      m.at([0, 0, -0.002], null, () => m.box(hw * 2 - 0.018, HALF * 2 - 0.018, 0.006, 0));
      m.use(F.steelDark);
      for (let i = -3; i <= 3; i++) {
        m.at([0, i * 0.013, 0.006], [0.35, 0, 0], () => m.box(hw * 2 - 0.020, 0.0032, 0.014, 0));
      }
    });
    // Top carry bails, rivets & stencils.
    m.use(F.steelDark);
    for (const z of [-0.34, 0.1]) m.at([0, TOP + 0.006, z], null, () => m.box(0.03, 0.01, 0.012, 0.0018));
    m.at([-hw - 0.0014, AXIS + 0.032, -0.15], [0, -Math.PI / 2, 0], () => optDecal(m, 'quiver', 0.13, 0.024, 0xd8c35a));
    m.at([-hw - 0.0014, AXIS - 0.034, 0.04], [0, -Math.PI / 2, 0], () => optDecal(m, 'serial', 0.095, 0.010, 0xb0ad90));
    m.at([0, TOP + 0.0012, -0.40], [-Math.PI / 2, 0, 0], () => optDecal(m, 'hazard', hw * 2, 0.022, 0xc9a227));
    m.at([0, TOP + 0.0012, 0.12], [-Math.PI / 2, 0, 0], () => optDecal(m, 'warn', 0.026, 0.026, 0xd8c35a));

    // Removable 24-cell cassette (`microCassette`), animated cleanly during reload!
    m.part('microCassette', [0, AXIS, cassZ], () => {
      const fz = FACE - cassZ;
      // Cassette body sleeve sliding inside the pod bay.
      m.use(SLATE);
      m.at([0, 0, 0.01], null, () => m.box(0.114, 0.104, 0.28, 0.0028, 0.008));
      // Front perforated 24-cell bezel plate!
      m.use(F.polymerGrey);
      m.at([0, 0, fz - 0.006], null, () => {
        m.front(rect(-0.058, -0.053, 0.058, 0.053, 0.008, 1), 0.016, {
          bevel: 0.0004, holes: MICRO_CELLS.map(([x, y]) => circle(x, y, 0.00835, 8)),
        });
      });
      // Deep black interior backing behind all 24 cells + crisp steel micro cell rings.
      m.use(F.black);
      m.at([0, 0, fz + 0.018], null, () => m.box(0.106, 0.096, 0.004, 0));
      m.use(F.steelDark);
      for (const [cx, cy] of MICRO_CELLS) {
        m.at([cx, cy, fz - 0.014], null, () => m.lathe([[0.009, 0.002], [0.009, -0.002], [0.0082, -0.002], [0.0082, 0.002]], 8, { chamfer: 0 }));
      }
      // Yellow side grab bars & front index tabs so the cassette reads unmistakably in studio & during swap!
      m.mirror(() => {
        m.use(F.yellow);
        m.at([0.0585, 0, fz + 0.008], null, () => m.box(0.0045, 0.036, 0.014, 0.0006));
      });
      // 24 packed micro-missile seeker noses partitioned into 6 groups (`microGrp0..microGrp5`) centre-out.
      for (let g = 0; g < MICRO_GROUPS; g++) {
        m.part(`microGrp${g}`, [0, 0, 0], () => {
          for (let idx = g * 4; idx < (g + 1) * 4; idx++) {
            const [cx, cy] = MICRO_CELLS[idx]!;
            m.at([cx, cy, fz - 0.006], null, () => {
              m.use(F.yellow);
              m.lathe([[0.0080, 0.012, 0], [0.0080, 0.003], [0.0076, 0, 0]], 8, { chamfer: 0 });
              m.use({ ...F.olive, color: 0x657480 });
              m.lathe([[0.0076, 0, 0], [0.0060, -0.008], [0.0028, -0.016], [0.0012, -0.019, 0]], 8, { chamfer: 0, smooth: 40 });
              m.glass(() => m.at([0, 0, -0.0195], null, () => m.cyl(0.0014, 0.001, 6, 0)));
            });
          }
        });
      }
      // Micro cassette warhead tips (`noseClusterMicro`, `noseTandemMicro`...).
      for (const kind of WARHEADS) {
        m.part(`nose${cap(kind)}Micro`, [0, 0, 0], () => {
          const look = MICRO_LOOK[kind as NewWarhead] as (typeof MICRO_LOOK)[NewWarhead] | undefined;
          const finish = look ? look.band : kind === 'cluster' ? F.yellow : kind === 'tandem' ? F.copper : kind === 'fuse' ? F.red : F.steel;
          const tipFin = look ? look.tip : kind === 'cluster' ? F.steelDark : kind === 'tandem' ? F.brass : kind === 'fuse' ? F.blued : F.red;
          // Colour-coded front ordnance band framing the cassette + distinct protruding tips on the inner 7 cells!
          m.use(finish);
          m.at([0, 0, fz - 0.012], null, () => m.front(rect(-0.059, -0.054, 0.059, 0.054, 0.008, 1), 0.005, {
            bevel: 0.0007, holes: [rect(-0.053, -0.048, 0.053, 0.048, 0.006, 1)],
          }));
          for (let idx = 0; idx < 7; idx++) {
            const [cx, cy] = MICRO_CELLS[idx]!;
            m.at([cx, cy, fz - 0.022], null, () => {
              m.use(tipFin);
              if (kind === 'tandem' || look?.shape === 'spike') m.lathe([[0.0036, 0.006, 0], [0.0022, -0.012], [0.0006, -0.022, 0]], 8, { chamfer: 0 });
              else if (kind === 'flechette') m.lathe([[0.005, 0.006, 0], [0.0046, -0.006], [0.001, -0.014, 0]], 8, { chamfer: 0 });
              else if (look?.shape === 'dome') m.lathe([[0.0058, 0.005, 0], [0.0054, -0.003], [0.0036, -0.0075], [0, -0.0092, 0]], 8, { chamfer: 0, smooth: 50 });
              else m.lathe([[0.0056, 0.005, 0], [0.0052, -0.005], [0.002, -0.009, 0]], 8, { chamfer: 0 });
            });
          }
        });
      }
    });

    // Micro pod tailored attachments.
    m.part('mirvCollarMicro', [0, 0, 0], () => {
      m.use(F.parkerized);
      m.at([0, AXIS, FACE + 0.036], null, () => m.front(rect(-hw - 0.005, -HALF - 0.005, hw + 0.005, HALF + 0.005, 0.014, 1), 0.020, {
        bevel: 0.0015, holes: [rect(-hw + 0.002, -HALF + 0.002, hw - 0.002, HALF - 0.002, 0.01, 1)],
      }));
      mirvPetals(m, [
        [-hw - 0.005, AXIS + HALF - 0.005, Math.PI * 0.75],
        [hw + 0.005, AXIS + HALF - 0.005, Math.PI * 0.25],
        [-hw - 0.005, AXIS - HALF + 0.005, -Math.PI * 0.75],
        [hw + 0.005, AXIS - HALF + 0.005, -Math.PI * 0.25],
      ], FACE + 0.030);
    });
    m.part('sprintMicro', [0, 0, 0], () => sprintBlock(m, hw, HALF, AXIS, REAR));
    m.part('braidMicro', [0, 0, 0], () => braidFrame(m, hw, HALF, AXIS, FACE));
    m.part('airburstMicro', [0, 0, 0], () => airburstArch(m, hw, TOP, FACE));
    pod2(m, 'Micro', hw, HALF, AXIS, TOP, FACE, REAR);
  });
}

// -------------------------------------------------------------------------------------------------
// 3. SAM Conversion (`quiverSam`): TOTAL MODEL SWAP (Stinger/Igla MANPADS anti-air silhouette)
// -------------------------------------------------------------------------------------------------

function samForeGrip(): V2[] {
  const f = curve([[-0.017, 0], [-0.021, -0.03], [-0.024, -0.062], [-0.020, -0.096]], 4);
  const b = curve([[0.019, -0.096], [0.022, -0.062], [0.021, -0.03], [0.017, 0]], 4);
  return [...f, ...b];
}

export function buildSamLauncher(m: Mesher): void {
  const R = SAM.r; // 0.065
  const Y = SAM.y; // 0.102
  const deckY = TOP + MOUNT.sam.top; // 0.172

  m.part('samUnit', [0, 0, 0], () => {
    // Long cylindrical composite MANPADS launch tube (`SAM.face = -0.60` to `SAM.rear = 0.36`).
    m.at([0, Y, 0], null, () => {
      m.use(F.carbon);
      m.lathe([
        [R - 0.004, SAM.rear, 0], [R, SAM.rear - 0.004], [R, 0.22],
        [R + 0.004, 0.214], [R + 0.004, 0.184], [R, 0.178],
        [R, -0.24], [R + 0.0035, -0.246], [R + 0.0035, -0.278], [R, -0.284],
        [R, -0.52], [R - 0.004, -0.535, 0],
      ], 24, { chamfer: 0.0014, smooth: 24 });

      // Interceptor. Split ceramic sleeves over the pressure tube with exposed red seals.
      for (const [rear, front] of [[0.312, 0.229], [0.167, 0.023], [-0.083, -0.226], [-0.301, -0.48]] as const) {
        m.use(SHELL);
        m.lathe([[R, rear, 0], [0.071, rear - 0.009], [0.071, front + 0.009], [R, front, 0]], 12, { chamfer: 0.001 });
        m.use(TAB);
        m.lathe([[R, front + 0.008, 0], [0.0716, front + 0.012], [0.0716, front + 0.026], [R, front + 0.03, 0]], 12, { chamfer: 0 });
      }
      m.mirror(() => {
        m.at([0.055, 0.043, 0], [0, 0, 0.64], () => vanes(m, 0, 0, 0.049, SLATE));
        m.use(F.anodized);
        m.at([0.047, 0.053, -0.363], [0, 0, -0.76], () =>
          m.side(poly([[-0.165, -0.008], [0.155, -0.008], [0.091, 0.014], [-0.1, 0.014]], 0.006), 0.022, {
            bevel: 0.001, holes: [rect(-0.093, -0.002, 0.066, 0.009, 0.004, 1)],
          }));
      });
      m.use(F.parkerized);
      for (const z of [0.12, -0.06, -0.34, -0.49]) {
        m.at([0, 0, z], null, () => {
          m.pipe(R + 0.0032, R - 0.001, 0.018, 22);
          m.mirror(() => hexX(m, R + 0.0035, 0, 0, 1, 0.0024));
        });
      }
      // Bold flared front blast cone & shock-absorbing ribbed rubber bumper collar (`z = -0.525..-0.612`).
      m.use(SLATE);
      m.lathe([
        [R - 0.002, -0.515, 0], [R + 0.008, -0.525], [R + 0.013, -0.562], [R + 0.014, -0.578, 0],
      ], 24, { chamfer: 0.0014 });
      m.use(F.rubber);
      m.lathe([
        [R + 0.013, -0.568, 0], [R + 0.0175, -0.574], [R + 0.0175, -0.584], [R + 0.0145, -0.587],
        [R + 0.0175, -0.592], [R + 0.0175, -0.606], [R + 0.011, SAM.face - 0.012],
        [R - 0.008, SAM.face - 0.012], [R - 0.009, -0.56, 0],
      ], 24, { chamfer: 0.001, smooth: 20 });
      // Recessed steel launch-mouth lip & deep black tube bore.
      m.use(F.steelDark);
      m.at([0, 0, SAM.face - 0.004], null, () => m.pipe(R - 0.004, R - 0.010, 0.012, 22));
      m.use(F.black);
      m.lathe([[R - 0.010, SAM.face + 0.006, 0], [R - 0.011, -0.18, 0]], 20);

      // Flared rear venturi blast bell (`z = 0.34..0.425`).
      m.use(SLATE);
      m.lathe([
        [R - 0.004, 0.34, 0], [R + 0.005, 0.35], [R + 0.014, 0.388], [R + 0.017, 0.415],
        [R + 0.011, 0.422], [R - 0.006, 0.418], [R - 0.010, 0.37, 0],
      ], 24, { chamfer: 0.0012, smooth: 22 });
      m.use(F.steelDark);
      m.at([0, 0, 0.416], null, () => m.pipe(R + 0.015, R + 0.005, 0.008, 22));
      m.use(F.black);
      m.lathe([[R - 0.008, 0.414, 0], [0, 0.34, 0]], 16);

      // Stencils along the left side of the launch tube.
      const onLeft = (a: number, z: number, fn: () => void) =>
        m.at([-Math.cos(a) * (R + 0.0063), Math.sin(a) * (R + 0.0063), z], [0, -Math.PI / 2, 0], () => m.at([0, 0, 0], [a, 0, 0], fn));
      onLeft(0.32, -0.42, () => optDecal(m, 'arrow', 0.036, 0.022, 0xd8d0a0));
      onLeft(0.45, -0.20, () => optDecal(m, 'quiver', 0.14, 0.026, 0xd8c35a));
      onLeft(0.18, 0.06, () => optDecal(m, 'serial', 0.10, 0.011, 0xb0ad90));
      onLeft(0.45, 0.25, () => optDecal(m, 'warn', 0.026, 0.026, 0xd8c35a));
      m.at([0, R + 0.0024, -0.45], [-Math.PI / 2, 0, 0], () => optDecal(m, 'hazard', 0.088, 0.020, 0xc9a227));
    });

    // Top electronics rail spine rising smoothly to `deckY = TOP + MOUNT.sam.top` so deck mods bolt straight on!
    m.use(F.parkerized);
    m.at([0, deckY - 0.008, -0.10], null, () => m.box(DECK * 1.9, 0.016, 0.64, 0.0018, 0.004));
    m.at([0, deckY - 0.001, 0], null, () => rail(m, -0.24, -0.02, 0.024, F.anodized));

    // Contoured rubber shoulder rest pad under the rear of the SAM tube.
    m.use(F.rubber);
    m.at([0, BELLY - 0.008, 0.16], null, () => {
      m.side(poly([
        [0.086, 0.008], [0.086, -0.010, 0.006], [0.068, -0.026, 0.008],
        [-0.068, -0.026, 0.008], [-0.086, -0.010, 0.006], [-0.086, 0.008],
      ], 0.002, 1), 0.056, { bevel: 0.0028 });
    });

    // Angled MANPADS folding foregrip under the mid-front tube (`z = -0.25`, matches `samGripL`!).
    m.use(F.parkerized);
    m.at([0, BELLY - 0.006, -0.25], null, () => m.box(0.036, 0.018, 0.046, 0.0018, 0.004));
    m.use(F.polymerStipple);
    m.at([0, BELLY - 0.014, -0.25], null, () => m.side(samForeGrip(), 0.031, { bevel: 0.0032, smooth: 50 }));
    m.use(F.steelDark);
    m.mirror(() => hexX(m, 0.0185, BELLY - 0.006, -0.25, 1, 0.0026));

    // BCU (Battery-Coolant Unit) cylinder angled beneath the front tube (`z = -0.44..-0.31`).
    m.at([0.014, BELLY - 0.026, -0.37], [0.34, 0, 0], () => {
      m.use(F.anodized);
      m.cyl(0.021, 0.115, 14, 0.0016);
      m.use(F.brass);
      m.at([0, 0, 0.044], null, () => m.cyl(0.023, 0.018, 14, 0.001));
      m.use(F.rubber);
      m.at([0, 0, -0.020], null, () => m.cyl(0.0222, 0.048, 14, 0.001));
      m.use(F.steelDark);
      m.at([0, 0, -0.062], null, () => knurl(m, 0.017, 0.012, F.steelDark, 12, 0.0005));
    });
    // Braided argon-coolant conduit running from BCU into the forward tube collar.
    hose(m, [[0.014, BELLY - 0.004, -0.33], [0.032, BELLY + 0.014, -0.34], [0.042, BELLY + 0.036, -0.38]], 0.0045, 8, F.rubber);

    // Bespoke left-flank MANPADS IFF / Optical Acquisition Pod (same envelope as bare painter so `quiverWide`/`quiverSpotter` fit!).
    m.at([-HALF - 0.032, AXIS + 0.02, -0.12], null, () => {
      // Heavy parkerized mounting saddle clamping onto the SAM tube's left flank.
      m.use(F.parkerized);
      m.at([0.024, -0.010, 0], null, () => m.box(0.024, 0.022, 0.11, 0.0018));
      // Armoured IFF pod housing.
      m.use(SLATE);
      m.side(poly([
        [0.106, -0.024], [0.106, 0.020, 0.005], [0.090, 0.032, 0.006],
        [-0.098, 0.032, 0.006], [-0.106, 0.018, 0.005], [-0.106, -0.024, 0.005],
      ], 0.003, 1), 0.044, { bevel: 0.0022 });
      m.use(F.anodized);
      m.at([0, 0.004, -0.104], null, () => m.box(0.038, 0.040, 0.010, 0.0016));
      // Flush dual optical seeker window (no protruding hood so `quiverWide` fits seamlessly over it).
      m.glass(() => m.at([0, 0.004, -0.1095], null, () => m.cyl(0.015, 0.001, 14, 0)));
      // Compact folded IFF interrogation dipole bar on the outer-lower cheek (clear of `quiverSpotter` above!).
      m.use(F.steelDark);
      m.at([-0.026, -0.012, -0.02], null, () => {
        m.box(0.006, 0.010, 0.13, 0.001);
        for (const z of [-0.052, 0, 0.052]) m.at([-0.003, 0, z], null, () => m.box(0.004, 0.018, 0.006, 0));
      });
      m.at([0, 0.004, 0.106], null, () => consoleFace(m, true));
    });

    // ONE big finned SAM missile (`samRound`), visible inside the flared front mouth & animated during reload!
    m.part('samRound', [0, Y, -0.36], () => {
      // Main white/anodizedGrey cylindrical missile airframe (`r = 0.042`).
      m.use(F.white);
      m.lathe([[0.036, 0.24, 0], [0.042, 0.232], [0.042, -0.11, 0]], 18, { chamfer: 0.001 });
      // Yellow high-explosive warhead ring & dark olive forward guidance collar.
      m.use(F.yellow);
      m.lathe([[0.042, -0.11, 0], [0.0426, -0.128], [0.042, -0.136, 0]], 18, { chamfer: 0 });
      m.use({ ...F.olive, color: 0x384454 });
      const nose: [number, number, number?][] = [[0.042, -0.136, 0]];
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        nose.push([0.031 * (1 - t ** 1.55) + 0.011, -0.136 - t * 0.108, 0]);
      }
      m.lathe(nose, 18, { chamfer: 0, smooth: 42 });
      // Big gleaming hemispherical glass IR seeker dome in the nose!
      m.use(F.steelDark);
      m.at([0, 0, -0.242], null, () => m.pipe(0.014, 0.0105, 0.006, 14));
      m.glass(() => m.at([0, 0, -0.248], null, () => m.lathe([
        [0.011, 0.004, 0], [0.010, -0.003], [0.006, -0.009], [0, -0.011, 0],
      ], 14, { chamfer: 0, smooth: 50 })));
      // Four swept cruciform steering canards near the nose & four tail stabilizing fins.
      m.use(F.steelDark);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        m.at([0, 0, -0.165], [0, 0, a], () => {
          m.at([0.036, 0, 0], null, () => m.box(0.018, 0.0024, 0.042, 0));
        });
        m.at([0, 0, 0.19], [0, 0, a], () => {
          m.at([0.040, 0, 0], null, () => m.box(0.014, 0.0028, 0.072, 0));
        });
      }
      // Big SAM warhead tips (attached to `samRound` so they move cleanly during reload!).
      attachRoundWarheads(m, 'Sam', -0.136, 1.85);
    });

    // SAM-tailored attachments (`mirvCollarSam`, `sprintSam`, `braidSam`, `airburstSam`).
    m.part('mirvCollarSam', [0, 0, 0], () => {
      m.use(F.parkerized);
      m.at([0, Y, -0.525], null, () => m.pipe(R + 0.010, R + 0.002, 0.024, 20));
      mirvPetals(m, [
        [-(R + 0.008) * 0.72, Y + (R + 0.008) * 0.72, Math.PI * 0.75],
        [(R + 0.008) * 0.72, Y + (R + 0.008) * 0.72, Math.PI * 0.25],
        [-(R + 0.008) * 0.72, Y - (R + 0.008) * 0.72, -Math.PI * 0.75],
        [(R + 0.008) * 0.72, Y - (R + 0.008) * 0.72, -Math.PI * 0.25],
      ], -0.532);
    });
    m.part('sprintSam', [0, 0, 0], () => {
      // Cylindrical titanium/steel booster shroud & cooling fins around the SAM rear venturi (`z = 0.37..0.44`).
      m.at([0, Y, 0.395], null, () => {
        m.use(F.steel);
        m.pipe(R + 0.025, R + 0.017, 0.056, 20);
        m.use(F.steelDark);
        m.at([0, 0, -0.020], null, () => m.pipe(R + 0.027, R + 0.019, 0.012, 20));
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          m.at([0, 0, 0], [0, 0, a], () => {
            m.at([R + 0.029, 0, 0.004], null, () => {
              m.use(F.copper);
              m.box(0.014, 0.0045, 0.048, 0.0006);
            });
          });
        }
        m.mirror(() => {
          m.at([R + 0.022, -0.032, -0.022], null, () => {
            m.use(F.brass);
            m.cyl(0.007, 0.048, 10, 0.0007);
            m.at([0, 0, 0.026], null, () => m.cyl(0.008, 0.009, 10, 0.0005));
          });
        });
      });
    });
    m.part('braidSam', [0, 0, 0], () => {
      m.at([0, Y, SAM.face - 0.032], null, () => {
        m.use(F.copper);
        m.at([0, 0, 0.016], null, () => m.pipe(R + 0.022, R + 0.012, 0.016, 20));
        m.use(F.steelDark);
        m.at([0, 0, -0.020], null, () => m.pipe(R + 0.020, R + 0.010, 0.012, 20));
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          m.at([0, 0, -0.002], [0, 0, a], () => {
            m.at([R + 0.017, 0, 0], [0.35, 0, 0], () => {
              m.use(F.brass);
              m.box(0.0085, 0.006, 0.044, 0);
            });
          });
        }
      });
    });
    m.part('airburstSam', [0, 0, 0], () => airburstArch(m, R + 0.014, deckY, SAM.face - 0.006));
    pod2(m, 'Sam', R + 0.012, R + 0.012, Y, deckY, SAM.face - 0.004, SAM.rear + 0.008, true);
  });
}

// -------------------------------------------------------------------------------------------------
// 4. Shared Top-Deck Mods (`deckMount`): Overcharge, Loiter, Top-Attack, MIRV Bus
// -------------------------------------------------------------------------------------------------

export function buildDeckMods(m: Mesher): void {
  m.part('deckMount', [0, 0, 0], () => {
    buildNewDeck(m);
    // --- `quiverOvercharge`: rear-top HV capacitor bank (`z = +0.01..+0.155`, `x = ±0.037`) ---
    m.part('modOvercharge', [0, TOP, 0.082], () => {
      // Chamfered parkerized mounting cradle bolted to the deck.
      m.use(F.parkerized);
      m.front(poly([
        [-0.037, 0], [0.037, 0], [0.037, 0.009, 0.002], [0.031, 0.018, 0.003],
        [-0.031, 0.018, 0.003], [-0.037, 0.009, 0.002],
      ], 0.002, 1), 0.142, { bevel: 0.0014 });
      // Twin ribbed cylindrical dark-anodized HV capacitor cans with brushed copper induction bands.
      m.mirror(() => {
        m.at([0.0165, 0.020, -0.004], null, () => {
          m.use(F.white);
          m.lathe([
            [0, 0.064, 0], [0.0115, 0.064], [0.0125, 0.056], [0.0125, -0.056],
            [0.0115, -0.064], [0, -0.064, 0],
          ], 14, { chamfer: 0.0008 });
          m.use(F.copperCoil);
          for (const z of [-0.047, -0.024, 0, 0.024, 0.047]) {
            m.at([0, 0, z], null, () => m.cyl(0.0132, 0.011, 14, 0.0006));
          }
          // Rear brass HV terminal stud & ceramic insulator collar.
          m.use(F.brass);
          m.at([0, 0, 0.068], null, () => m.cyl(0.0048, 0.009, 10, 0.0005));
        });
        // Cradle hex clamp bolts.
        screwY(m, 0.032, 0.009, 0.054, 0.002);
        screwY(m, 0.032, 0.009, -0.054, 0.002);
      });
      // Center HV busbar bridge & thin recessed 5-segment amber charge strip (`oc0..oc4`) angled toward the shooter!
      m.use(F.steelDark);
      m.at([0, 0.026, -0.004], null, () => m.box(0.012, 0.014, 0.118, 0.0012));
      m.use(F.copper);
      m.at([0, 0.018, 0.068], null, () => m.box(0.038, 0.004, 0.005, 0));
      // Angled left-top/rear charge readout bar housing so it is crystal clear in FP AND studio!
      m.at([-0.028, 0.024, 0.002], [0, 0, 0.42], () => {
        m.use(F.black);
        m.box(0.004, 0.011, 0.098, 0);
        for (let i = 0; i < 5; i++) {
          const z = 0.036 - i * 0.018;
          m.glow(`oc${i}`, () => m.at([-0.0022, 0, z], null, () => m.box(0.0014, 0.0042, 0.0125, 0)));
        }
      });
      // Rear-facing mini 5-segment echo bar right above the terminals for direct FP sightline!
      m.at([0, 0.031, 0.069], null, () => {
        m.use(F.black);
        m.box(0.038, 0.007, 0.002, 0);
        for (let i = 0; i < 5; i++) {
          m.glow(`oc${i}`, () => m.at([-0.014 + i * 0.007, 0, 0.0012], null, () => m.box(0.0048, 0.0032, 0.001, 0)));
        }
      });
    });

    // --- `quiverLoiter`: mid-top datalink telemetry box + folding fiberglass whip antenna (`z = -0.18..-0.03`) ---
    m.part('modLoiter', [0, TOP, -0.105], () => {
      // Compact angled tactical drone-link telemetry housing.
      m.use(F.anodized);
      m.side(poly([
        [0.068, 0], [0.068, 0.018, 0.003], [0.052, 0.025, 0.004],
        [-0.054, 0.025, 0.004], [-0.070, 0.014, 0.003], [-0.070, 0],
      ], 0.002, 1), 0.068, { bevel: 0.0018 });
      // Olive armoured top plate with cooling grooves & fasteners.
      m.use(SLATE);
      m.at([-0.004, 0.025, -0.002], null, () => {
        m.use(SHELL);
        m.top(rect(-0.024, -0.048, 0.024, 0.048, 0.006, 1), 0.006, { bevel: 0.001,
          holes: [-0.032, -0.014, 0.004, 0.022].map(z => rect(-0.017, z, 0.017, z + 0.009, 0.003, 1)) });
      });
      m.use(F.steelDark);
      for (const z of [-0.036, -0.012, 0.012, 0.036]) {
        m.at([-0.035, 0.013, z], null, () => m.box(0.004, 0.011, 0.006, 0));
      }
      screwY(m, -0.026, 0.025, -0.042, 0.0018);
      screwY(m, -0.026, 0.025, 0.042, 0.0018);
      // Tiny recessed telemetry link status strip on the rear-left corner.
      m.use(F.black);
      m.at([-0.018, 0.015, 0.0685], null, () => m.box(0.018, 0.005, 0.0012, 0));
      m.glow('loiterLed', () => m.at([-0.018, 0.015, 0.0692], null, () => m.box(0.012, 0.0022, 0.001, 0)));
      // Folding black fiberglass blade/whip datalink antenna rising off the RIGHT-REAR corner (100% clear of crosshair!).
      m.at([0.026, 0.024, 0.032], null, () => {
        m.use(F.parkerized);
        m.cyl(0.0085, 0.014, 12, 0.0008);
        m.use(F.brass);
        m.at([0, 0.010, 0], [-Math.PI / 2, 0, 0], () => knurl(m, 0.0072, 0.008, F.brass, 10, 0.0004));
        // Whip/blade mast tilted gently outward-right and backward.
        m.at([0, 0.014, 0], [0.22, 0, -0.20], () => {
          m.use(F.carbon);
          m.side(poly([
            [-0.006, 0], [0.006, 0], [0.02, 0.052], [0.005, 0.144], [-0.005, 0.144],
          ], 0.001, 1), 0.0036, { bevel: 0.0005 });
          m.use(TAB);
          m.at([0, 0.148, 0], [-Math.PI / 2, 0, 0], () => m.cyl(0.0032, 0.010, 8, 0.0006));
        });
      });
    });

    // --- `quiverTop`: mid-top twin-post ballistic elevation rangefinder / trajectory bridge (`z = -0.18..-0.03`) ---
    m.part('modTop', [0, TOP, -0.105], () => {
      // Chamfered parkerized base rail plate.
      m.use(F.parkerized);
      m.box(0.068, 0.010, 0.138, 0.0016, 0.003);
      // Twin raked structural stanchion posts supporting the low-profile optical bridge (38 mm total height -> clear of crosshair!).
      m.mirror(() => {
        m.at([0.025, 0.019, 0], null, () => {
          m.use(F.anodized);
          m.side(poly([
            [0.056, -0.014], [0.044, 0.014], [-0.044, 0.014], [-0.058, -0.014],
          ], 0.002, 1), 0.010, { bevel: 0.001, holes: [poly([[0.032, -0.008], [0.024, 0.006], [-0.024, 0.006], [-0.034, -0.008]], 0.002, 1)] });
        });
        hexX(m, 0.0345, 0.005, -0.048, 1, 0.002);
        hexX(m, 0.0345, 0.005, 0.048, 1, 0.002);
      });
      // Faceted trajectory computer optical bridge crowning the twin posts.
      m.at([0, 0.034, -0.004], null, () => {
        m.use(SHELL);
        m.front(poly([
          [-0.034, -0.008], [0.034, -0.008], [0.036, 0.004, 0.003], [0.026, 0.012, 0.004],
          [-0.026, 0.012, 0.004], [-0.036, 0.004, 0.003],
        ], 0.002, 1), 0.092, { bevel: 0.0014 });
        // Dual forward-facing recessed rangefinder micro-optics.
        m.mirror(() => {
          m.at([0.016, 0.002, -0.047], null, () => {
            m.use(F.steelDark);
            m.pipe(0.0075, 0.0052, 0.010, 12);
            m.glass(() => m.at([0, 0, -0.002], null, () => m.cyl(0.005, 0.001, 10, 0)));
          });
        });
        // Prominent knurled brass ballistic elevation drum on the shooter-facing left cheek!
        m.at([-0.038, 0.001, 0.004], [0, Math.PI / 2, 0], () => {
          m.use(F.brass);
          m.cyl(0.0105, 0.010, 12, 0.0007);
          knurl(m, 0.0112, 0.007, F.brass, 12, 0.0004);
          m.use(F.steelDark);
          m.at([0, 0, -0.0055], null, () => m.cyl(0.0042, 0.002, 10, 0));
        });
        m.at([0, 0.0126, 0], [-Math.PI / 2, 0, 0], () => optDecal(m, 'ticks', 0.046, 0.008, 0xd8c35a));
      });
    });

    // --- `quiverMirv`: top-front bus telemetry controller module (`z = -0.37..-0.25`, `x = ±0.036`) ---
    m.part('mirvBus', [0, TOP, -0.31], () => {
      m.use(F.steelDark);
      m.side(poly([
        [0.056, 0], [0.056, 0.015, 0.003], [0.042, 0.022, 0.004],
        [-0.044, 0.022, 0.004], [-0.058, 0.013, 0.003], [-0.058, 0],
      ], 0.002, 1), 0.064, { bevel: 0.0016 });
      // Twin chamfered radiator ribs & brass telemetry bus plugs.
      m.use(F.copper);
      for (const z of [-0.028, -0.010, 0.008, 0.026]) {
        m.at([0, 0.022, z], null, () => m.front(poly([[-0.027, -0.003], [0.027, -0.003],
          [0.019, 0.009], [0, 0.003], [-0.019, 0.009]], 0.001, 1), 0.008, { bevel: 0.0006 }));
      }
      m.mirror(() => {
        m.use(F.brass);
        m.at([0.024, 0.010, -0.058], null, () => m.cyl(0.0046, 0.012, 10, 0.0004));
        hexX(m, 0.0325, 0.009, 0.032, 1, 0.002);
        hexX(m, 0.0325, 0.009, -0.032, 1, 0.002);
      });
      // Thin inset amber bus-sync indicator slit facing back toward the shooter.
      m.use(F.black);
      m.at([0, 0.013, 0.0565], null, () => m.box(0.024, 0.0045, 0.0014, 0));
      m.glow('mirvLed', () => m.at([0, 0.013, 0.0572], null, () => m.box(0.018, 0.0018, 0.001, 0)));
    });
  });
}

// -------------------------------------------------------------------------------------------------
// 5. Shared Sight Mods (`sightMount`): Wide Phased-Array Seeker & Twin-Barrel Spotter Designator
// -------------------------------------------------------------------------------------------------

export function buildSightMods(m: Mesher): void {
  const px = -HALF - 0.032; // -0.093
  const py = AXIS + 0.02;   // 0.118
  const pz = -0.12;

  m.part('sightMount', [0, 0, 0], () => {
    buildNewSights(m, px, py, pz);
    // --- `quiverWide`: wider chamfered dual-aperture phased-array seeker head at the front of the painter ---
    m.part('modWide', [px, py + 0.004, pz - 0.116], () => {
      // Extending slightly left (`x = -0.012` center) so it widens boldly outward without touching the launcher body!
      m.at([-0.012, 0, -0.016], null, () => {
        m.use(SHELL);
        m.front(poly([
          [-0.038, -0.024], [0.034, -0.024], [0.038, -0.014, 0.004], [0.038, 0.016, 0.004],
          [0.030, 0.026, 0.005], [-0.030, 0.026, 0.005], [-0.038, 0.016, 0.004], [-0.038, -0.014, 0.004],
        ], 0.003, 1), 0.044, { bevel: 0.002 });
        // Matte polymer front sensor bezel bar & side cooling ribs.
        m.use(F.polymer);
        m.at([0, 0, -0.023], null, () => m.front(rect(-0.034, -0.019, 0.034, 0.019, 0.005, 1), 0.008, { bevel: 0.0012 }));
        m.use(F.steelDark);
        for (const y of [-0.010, 0, 0.010]) m.at([-0.0385, y, 0.002], null, () => m.box(0.003, 0.0035, 0.028, 0));
        // Dual recessed optical/radar phased-array apertures with dark glass lenses.
        for (const sx of [-0.016, 0.015]) {
          m.at([sx, 0.001, -0.0275], null, () => {
            m.use(F.steelDark);
            m.pipe(0.013, 0.0105, 0.008, 14);
            m.glass(() => m.at([0, 0, -0.001], null, () => m.cyl(0.0102, 0.001, 12, 0)));
          });
        }
        // Subtle recessed micro-sensor pips on the side/rear bevels.
        m.use(F.black);
        m.at([-0.030, 0.018, 0.0225], null, () => m.box(0.010, 0.005, 0.0015, 0));
        m.glow('wideLed', () => m.at([-0.030, 0.018, 0.0232], null, () => m.box(0.006, 0.0022, 0.001, 0)));
        // Four corner socket-head fasteners on the front bezel.
        for (const [fx, fy] of [[-0.029, 0.014], [0.029, 0.014], [-0.029, -0.014], [0.029, -0.014]] as const) {
          m.at([fx, fy, -0.027], [Math.PI, 0, 0], () => screw(m, 0.0016));
        }
      });
    });

    // --- `quiverSpotter`: twin-barrel laser designator pod bolted onto the painter's top/outer cheek ---
    m.part('modSpotter', [px - 0.006, py + 0.038, pz - 0.006], () => {
      // Chamfered parkerized clamp saddle hugging the painter's top shoulder.
      m.use(F.parkerized);
      m.front(poly([
        [-0.022, -0.016], [0.024, -0.016], [0.024, -0.004], [0.018, 0.002],
        [-0.018, 0.002], [-0.024, -0.004],
      ], 0.002, 1), 0.145, { bevel: 0.0012 });
      // Sculpted dark-anodized twin-barrel laser designator body.
      m.use(SLATE);
      m.front(poly([
        [-0.022, -0.004], [0.020, -0.004], [0.022, 0.010, 0.004], [0.014, 0.024, 0.005],
        [-0.014, 0.024, 0.005], [-0.022, 0.010, 0.004],
      ], 0.002, 1), 0.162, { bevel: 0.0016 });
      // Twin stepped forward emitter barrels (main gold-ringed laser designator + coaxial rangefinder).
      m.at([-0.008, 0.011, -0.094], null, () => {
        m.use(F.steelDark);
        m.pipe(0.0092, 0.0068, 0.030, 14);
        m.use(F.brass);
        m.at([0, 0, -0.013], null, () => m.pipe(0.0098, 0.0072, 0.006, 14));
        m.glass(() => m.at([0, 0, -0.010], null, () => m.cyl(0.0066, 0.001, 12, 0)));
      });
      m.at([0.010, 0.009, -0.090], null, () => {
        m.use(F.steelDark);
        m.pipe(0.0064, 0.0044, 0.024, 12);
        m.glass(() => m.at([0, 0, -0.008], null, () => m.cyl(0.0042, 0.001, 10, 0)));
      });
      // Outer-left knurled brass elevation/windage dial & mounting hex bolts.
      m.at([-0.025, 0.010, 0.008], [0, Math.PI / 2, 0], () => {
        m.use(F.brass);
        m.cyl(0.0088, 0.008, 12, 0.0006);
        knurl(m, 0.0094, 0.0055, F.brass, 12, 0.0004);
      });
      hexX(m, -0.0235, -0.008, -0.044, -1, 0.002);
      hexX(m, -0.0235, -0.008, 0.044, -1, 0.002);
      // Rear designation-active indicator LED facing the shooter!
      m.use(F.black);
      m.at([-0.006, 0.011, 0.0815], null, () => m.box(0.014, 0.006, 0.0015, 0));
      m.glow('spotLed', () => m.at([-0.006, 0.011, 0.0822], null, () => m.box(0.008, 0.0026, 0.001, 0)));
    });
  });
}

// -------------------------------------------------------------------------------------------------
// 6. Shared Left-Forward Flank Ordnance Modules (`ordMount`) — readable in BOTH FP & studio!
// -------------------------------------------------------------------------------------------------

export function buildOrdMods(m: Mesher): void {
  const ox = -HALF;       // -0.061 (flush with left flank of box; shifted by `ORD_MOUNT_SHIFT` on other pods)
  const oy = AXIS;        // 0.098
  const oz = -0.35;       // z = -0.40..-0.30 (cleanly ahead of painter & wide seeker, behind MIRV collar!)

  buildFeed(m);
  m.part('ordMount', [0, 0, 0], () => {
    buildNewOrd(m, ox, oy, oz);
    // --- `quiverCluster`: submunition dispersion programmer with yellow hazard ribs & brass air-burst dial ---
    m.part('ordCluster', [ox, oy, oz], () => {
      m.use(SLATE);
      m.side(poly([
        [0.048, -0.024], [0.048, 0.020, 0.004], [0.036, 0.028, 0.005],
        [-0.038, 0.028, 0.005], [-0.048, 0.018, 0.004], [-0.048, -0.024, 0.004],
      ], 0.002, 1), 0.016, { bevel: 0.0014 });
      // Safety-yellow submunition band ribs along the outer cheek.
      m.use(F.yellow);
      for (const z of [-0.030, -0.014, 0.002]) {
        m.at([-0.009, 0.002, z], null, () => m.box(0.004, 0.038, 0.008, 0));
      }
      // Brass air-burst scatter dial on the rear-left face.
      m.at([-0.010, 0.004, 0.026], [0, Math.PI / 2, 0], () => {
        m.use(F.brass);
        m.cyl(0.010, 0.007, 12, 0.0005);
        knurl(m, 0.0106, 0.0045, F.brass, 12, 0.0004);
      });
      hexX(m, -0.0085, -0.018, 0.038, -1, 0.0018);
      hexX(m, -0.0085, -0.018, -0.038, -1, 0.0018);
    });

    // --- `quiverTandem`: angled copper-banded piezo standoff charge module with twin copper busbars ---
    m.part('ordTandem', [ox, oy, oz], () => {
      m.use(TAB);
      m.side(poly([
        [0.048, -0.022], [0.048, 0.018, 0.004], [0.030, 0.028, 0.005],
        [-0.044, 0.024, 0.005], [-0.052, 0.010, 0.004], [-0.046, -0.022, 0.004],
      ], 0.002, 1), 0.016, { bevel: 0.0014 });
      // Twin machined copper busbar tubes & brass piezo standoff cap.
      for (const y of [-0.008, 0.010]) {
        m.at([-0.010, y, -0.004], null, () => {
          m.use(F.copper);
          m.cyl(0.0048, 0.076, 10, 0.0005);
          m.use(F.brass);
          m.at([0, 0, -0.040], null, () => m.cyl(0.006, 0.008, 10, 0.0005));
        });
      }
      hexX(m, -0.0085, 0.020, 0.032, -1, 0.002);
      hexX(m, -0.0085, -0.016, 0.032, -1, 0.002);
    });

    // --- `quiverFuse`: parkerized delayed-fuze setter block with crimson rotary delay dial & brass knob ---
    m.part('ordFuse', [ox, oy, oz], () => {
      m.use(F.steelDark);
      m.side(poly([
        [0.046, -0.024], [0.046, 0.022, 0.004], [0.034, 0.028, 0.004],
        [-0.036, 0.028, 0.004], [-0.046, 0.020, 0.004], [-0.046, -0.024, 0.004],
      ], 0.002, 1), 0.016, { bevel: 0.0014 });
      // Crimson machined delay-setter bezel & prominent knurled brass timing drum.
      m.at([-0.009, 0.002, 0], [0, Math.PI / 2, 0], () => {
        m.use(F.red);
        m.cyl(0.019, 0.006, 14, 0.0006);
        m.use(F.brass);
        m.at([0, 0, -0.005], null, () => {
          m.cyl(0.012, 0.008, 12, 0.0006);
          knurl(m, 0.0126, 0.0055, F.brass, 12, 0.0004);
        });
        m.use(F.blued);
        m.at([0, 0, -0.0095], null, () => m.box(0.016, 0.0032, 0.003, 0));
      });
      hexX(m, -0.0085, 0.020, -0.034, -1, 0.0018);
      hexX(m, -0.0085, -0.018, -0.034, -1, 0.0018);
    });

    // --- `quiverFlechette`: louvered stainless/anodized flechette dispersion rail pack with crimson stripe ---
    m.part('ordFlechette', [ox, oy, oz], () => {
      m.use(F.anodized);
      m.side(poly([
        [0.050, -0.024], [0.050, 0.020, 0.004], [0.038, 0.028, 0.004],
        [-0.040, 0.028, 0.004], [-0.050, 0.018, 0.004], [-0.050, -0.024, 0.004],
      ], 0.002, 1), 0.016, { bevel: 0.0014 });
      // Brushed-steel angled flechette canister louver fins & crimson ordnance stripe.
      m.use(F.steel);
      for (let i = 0; i < 5; i++) {
        const z = -0.032 + i * 0.016;
        m.at([-0.0095, 0.004, z], [0.28, 0, 0], () => m.box(0.0045, 0.032, 0.0055, 0));
      }
      m.use(F.red);
      m.at([-0.009, -0.016, 0], null, () => m.box(0.0038, 0.006, 0.084, 0));
      hexX(m, -0.0085, 0.021, 0.038, -1, 0.0018);
      hexX(m, -0.0085, 0.021, -0.038, -1, 0.0018);
    });
  });
}

// -------------------------------------------------------------------------------------------------
// AO Pass Builder for `bakeModAo` (keeps bare Quiver shading untouched & shades every mod cleanly)
// -------------------------------------------------------------------------------------------------

export function quiverAoPasses(): { on: readonly string[]; shade: readonly (readonly string[])[] }[] {
  const boxRounds = ['round0', 'round1', 'round2', 'round3'];
  const sixRounds = ['sixRound0', 'sixRound1', 'sixRound2', 'sixRound3', 'sixRound4', 'sixRound5'];
  const microGrps = Array.from({ length: MICRO_GROUPS }, (_, i) => `microGrp${i}`);

  const boxWarheads = WARHEADS.map(w => [
    `ord${cap(w)}`, ...[0, 1, 2, 3].map(i => `nose${cap(w)}Box${i}`),
  ]);
  const sixWarheads = WARHEADS.map(w => [0, 1, 2, 3, 4, 5].map(i => `nose${cap(w)}Six${i}`));
  const microWarheads = WARHEADS.map(w => [`nose${cap(w)}Micro`]);
  const samWarheads = WARHEADS.map(w => [`nose${cap(w)}Sam`]);

  return [
    // Pass 1: Bare 4-tube Quiver (exact original AO!) + each standalone box/deck/sight/flank mod shaded cleanly on top.
    {
      on: ['boxFore', 'boxUnit', 'painter', 'painterLens', 'trigger', 'lever', ...boxRounds],
      shade: [
        [''],
        ['boxFore', 'boxUnit', 'painter', 'painterLens', 'trigger', 'lever'],
        ...boxRounds.map(r => [r]),
        ...boxWarheads,
        ['mirvBus', 'mirvCollarBox'],
        ['modWide'],
        ['modSpotter'],
        ['modWire'],
        ['modRadar'],
        ['modSkim'],
        ['modVolley'],
        ['chainBus'],
        ['modFeed'],
        ...POD2.map(k => [`${k}Box`]),
        ['sprintBox'],
        ['modLoiter'],
        ['modTop'],
        ['modOvercharge'],
        ['braidBox'],
        ['airburstBox'],
      ],
    },
    // Pass 2: Six-tube pod (`twin` | `comb` | `ring`) + its rounds & attachments.
    {
      on: ['boxFore', 'sixUnit', 'trigger', 'lever', ...sixRounds],
      shade: [
        ['sixUnit'],
        ...sixRounds.map(r => [r]),
        ...sixWarheads,
        ['mirvCollarSix'],
        ['sprintSix'],
        ['braidSix'],
        ['airburstSix'],
        ...POD2.map(k => [`${k}Six`]),
      ],
    },
    // Pass 3: Micro-missile pod + removable 24-cell cassette + attachments.
    {
      on: ['boxFore', 'microUnit', 'microCassette', ...microGrps, 'trigger', 'lever'],
      shade: [
        ['microUnit', 'microCassette', ...microGrps],
        ...microWarheads,
        ['mirvCollarMicro'],
        ['sprintMicro'],
        ['braidMicro'],
        ['airburstMicro'],
        ...POD2.map(k => [`${k}Micro`]),
      ],
    },
    // Pass 4: SAM MANPADS total model conversion + big finned missile + attachments.
    {
      on: ['samUnit', 'samRound', 'trigger', 'lever'],
      shade: [
        ['samUnit', 'samRound'],
        ...samWarheads,
        ['mirvCollarSam'],
        ['sprintSam'],
        ['braidSam'],
        ['airburstSam'],
        ...POD2.map(k => [`${k}Sam`]),
      ],
    },
  ];
}
