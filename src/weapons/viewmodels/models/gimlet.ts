/**
 * The Gimlet: a carbine on key 1 between the SMG and the Harrow. A flat-top upper on a lower with a curved thirty-round
 * magazine, a short skeleton handguard (see `handguard`) that bares the pencil barrel and its gas block, a collapsible stock on its buffer tube, an A2 birdcage. Black anodizing and
 * polymer, where the Harrow is parkerized and walnut. It is issued with an ACOG and a can (weapons/mods.ts), and can take a red dot
 * in the ACOG's place and an M203-style launcher under the handguard. Its flip-up irons show only with no optic on.
 * Origin at the top of the grip.
 */
import { Euler, Vector3 } from 'three';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { bakeAo } from '../kit/ao';
import { bakeModAo, pruned } from './modAo';
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect, slot, type P2, type V2 } from '../kit/shapes';
import { Solid } from '../kit/solid';
import { hexX, knurl, screwX, screwY } from '../kit/details';
import { clamp } from '../../../core/math';
import { animateLauncher, launcher, launcherSockets, leafSight } from './gimletLauncher';
import { bump, hold, inOut, inQuad, outCubic, seg } from '../curves';
import { fill, pullTrigger } from './common';
import type { Anim, ViewDef } from '../def';
import { moveMagazine } from './rifleSwap';
import { HANDS } from '../poses';
import { OPTIC_GLOWS, acog, acogShade, holoSight, redDot } from './optics';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, RIFLE_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { BORE, EJECT, GUARD_REAR, RAIL, gimletRail, gimletReceiver } from './gimletReceiver';

const RAIL_FRONT = -0.31;
const GUARD_FRONT = -0.322;
/** The low gas block on the bare barrel ahead of the handguard. */
const GAS = -0.352;
/** The front post's clamp, at the end of the rail. */
const POST = RAIL_FRONT + 0.009;
const HIDER = -0.528;
const MUZZLE = -0.578;
/** The short barrel's: its muzzle level with the launcher's, so the two still fit together. */
const HIDER_S = -0.446;
const MUZZLE_S = -0.482;
/** The long barrel & extended AR-15 free-float handguard (`gimletLong`): covers out to the launcher's mouth, longer heavy barrel ahead. */
const GUARD_FRONT_L = -0.472;
const RAIL_FRONT_L = -0.46;
const GAS_L = -0.495;
const HIDER_L = -0.63;
const MUZZLE_L = -0.69;
/** Perforated Heat Shield handguard front caps (short carbine, regular mid-length, long rifle) and mid-length gas block position. */
const HS_FRONT_S = -0.332;
const HS_FRONT_R = -0.392;
const GAS_M = -0.412;
const HS_FRONT_L = -0.475;
/** The flip-up irons' line, front post to rear aperture: level. */
const IRONS = 0.106;
/** Classic detachable carry handle + A2 front sight post sight line, rear aperture Z, and top-mounted optic lift. */
const CARRY_SIGHT_Y = 0.125;
const CARRY_REAR_Z = 0.07;
const FSP_POST_DZ = -0.018;
const CARRY_OPTIC_DY = 0.048;
const CARRY_OPTIC_DZ = -0.025;
/** Where an optic clamps on the rail, over the port. */
const OPTIC_AT = [0, RAIL, -0.01] as const;
/** Composite nylon/fiberglass finish for the perforated Heat Shield shroud. */
const SHROUD_POLY: Finish = { color: 0x303133, rough: 0.54, metal: 0.02, wear: 0 };
/** Low-wear matte parkerized steel for the stamped front handguard cap and folded M203 leaf sight. */
const SHROUD_CAP: Finish = { color: 0x292a2c, rough: 0.48, metal: 0.48, wear: 0.08 };
/** Matte dark-anodized forged aluminum for the Carry Handle and its rear sight housing. */
const CARRY_MATTE: Finish = { color: 0x2b2e34, rough: 0.48, metal: 0.28, wear: 0.32 };

/** Burnt-orange hard anodizing on the handguard's armour, against the black gun. */
const ACCENT: Finish = { color: 0xc4561c, rough: 0.38, metal: 0.5, wear: 0.6 };

/** Low-profile gas block on the barrel at `gasZ`, with its gas tube running back to the upper receiver. */
function gasBlockAt(m: Mesher, gasZ: number, name: string, heavy = false): void {
  m.part(name, [0, 0, 0], () => {
    const hw = heavy ? 0.0124 : 0.0118;
    const sw = heavy ? 0.0134 : 0.0128;
    const len = heavy ? 0.018 : 0.016;
    m.use(F.barrelBlack);
    m.at([0, 0, gasZ], null, () => m.front(poly([[-hw, BORE - 0.0128], [hw, BORE - 0.0128], [sw, BORE + 0.006], [0.0074, 0.067], [-0.0074, 0.067], [-sw, BORE + 0.006]], 0.002), len, { bevel: 0.0014 }));
    m.mirror(() => m.at([sw, BORE - 0.004, gasZ], [0, Math.PI / 2, 0], () => m.cyl(0.0022, 0.0016, 10)));
    m.use(heavy ? F.steel : F.steelDark);
    m.at([0, 0.0615, (gasZ + GUARD_REAR) / 2], null, () => m.cyl(0.0024, GUARD_REAR - gasZ, 10));
  });
}

/**
 * Classic M16A2 / M4A1 forged triangular front sight base (`gimletCarry`): twin barrel-clamping collars with open arch
 * between them, cross taper pins, stepped bayonet lug (clear of the M203 launcher tube at y = 0.0185), rear sling-swivel
 * boss, right-angled A-frame tower tapering smoothly in width from the barrel collars up to a slim sight shelf (no
 * overhanging T-bar), integral subtly-flared protective ears with rounded front crowns, and centered square post leveled
 * at `CARRY_SIGHT_Y`. Built at each fore-end's gas block Z so every barrel and Heat Shield lines up flush.
 */
function frontSightPost(m: Mesher, gasZ: number, name: string): void {
  m.part(name, [0, 0, 0], () => {
    const dzFrontC = -0.0212;
    const dzRearC = 0.0126;

    // Front and rear cylindrical barrel-clamping collars with open barrel span between them.
    m.use(F.barrelBlack);
    m.at([0, BORE, gasZ + dzFrontC], null, () => m.cyl(0.0132, 0.011, 20));
    m.at([0, BORE, gasZ + dzRearC], null, () => m.cyl(0.0132, 0.0104, 20));

    // Separate lower taper-pin bosses under each collar (open daylight under the barrel between them).
    m.at([0, 0.0328, gasZ + dzFrontC], null, () => m.box(0.0126, 0.0095, 0.0104, 0.0012));
    // Stepped bayonet lug jutting forward under the front collar (bottom y = 0.0218, strictly above M203 tube y = 0.0185).
    m.at([0, 0.0274, gasZ - 0.0227], null, () => m.box(0.0074, 0.0042, 0.011, 0.0007));
    m.at([0, 0.0237, gasZ - 0.0245], null, () => m.box(0.0102, 0.0038, 0.0126, 0.0008));
    // Rear lower taper-pin / sling-swivel lug with rounded lower ear.
    m.at([0, 0.0302, gasZ + dzRearC], null, () => m.side(poly([
      [0.0046, 0.007], [0.0046, -0.0045, 0.0022], [0.0022, -0.0074, 0.0022],
      [-0.0022, -0.0074, 0.0022], [-0.0046, -0.0045, 0.0022], [-0.0046, 0.007],
    ], 0.0012), 0.0108, { bevel: 0.0009 }));

    // Steel cross taper pins clamping the FSB to the barrel + dark sling-swivel rivet recess on the rear ear.
    m.use(F.steel);
    m.at([0, 0.0322, gasZ + dzFrontC], [0, Math.PI / 2, 0], () => m.cyl(0.0017, 0.014, 10));
    m.at([0, 0.0322, gasZ + dzRearC], [0, Math.PI / 2, 0], () => m.cyl(0.0017, 0.0124, 10));
    m.use(F.black);
    m.at([0, 0.026, gasZ + dzRearC], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.0112, 10, 0));

    // Asymmetric right-angled A-frame tower tapering continuously in width X from barrel collar (22.8 mm) to sight shelf (12.4 mm).
    const yBase = 0.0525;
    const yShelf = 0.1162;
    const hwBase = 0.0114;
    const hwShelf = 0.0062;
    const halfW = (y: number): number => hwBase + ((y - yBase) / (yShelf - yBase)) * (hwShelf - hwBase);
    const pt = (side: 1 | -1, p: readonly [number, number]): V3 => [side * halfW(p[1]), p[1], gasZ + p[0]];

    const O_bf: readonly [number, number] = [-0.0265, yBase];
    const O_af: readonly [number, number] = [-0.016, yBase];
    const O_af2: readonly [number, number] = [-0.0138, 0.057];
    const O_ar2: readonly [number, number] = [0.0062, 0.057];
    const O_ar: readonly [number, number] = [0.008, yBase];
    const O_br: readonly [number, number] = [0.0176, yBase];
    const O_mr: readonly [number, number] = [0.0176, 0.0655];
    const O_tr: readonly [number, number] = [-0.0098, yShelf];
    const O_tf: readonly [number, number] = [-0.0252, yShelf];
    const outer = [O_bf, O_af, O_af2, O_ar2, O_ar, O_br, O_mr, O_tr, O_tf];

    const I_bf: readonly [number, number] = [-0.0182, 0.0675];
    const I_br: readonly [number, number] = [0.0082, 0.0675];
    const I_tr: readonly [number, number] = [-0.0108, 0.105];
    const I_step: readonly [number, number] = [-0.0154, 0.105];
    const I_notch: readonly [number, number] = [-0.0154, 0.0975];
    const I_mid: readonly [number, number] = [-0.0182, 0.0935];
    const inner = [I_bf, I_br, I_tr, I_step, I_notch, I_mid];

    const tower = new Solid();
    const panels: readonly (readonly (readonly [number, number])[])[] = [
      [O_bf, O_af, O_af2, O_ar2, O_ar, O_br, O_mr, I_br, I_bf],
      [O_mr, O_tr, I_tr, I_br],
      [O_tr, O_tf, I_step, I_tr],
      [O_tf, O_bf, I_bf, I_mid, I_notch, I_step],
    ];
    for (const side of [1, -1] as const) {
      for (const panel of panels) tower.face(panel.map(p => pt(side, p)), [side, 0, 0]);
    }
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i]!;
      const b = outer[(i + 1) % outer.length]!;
      tower.face([pt(1, a), pt(1, b), pt(-1, b), pt(-1, a)], [0, -(b[0] - a[0]), b[1] - a[1]]);
    }
    for (let i = 0; i < inner.length; i++) {
      const a = inner[i]!;
      const b = inner[(i + 1) % inner.length]!;
      tower.face([pt(1, a), pt(-1, a), pt(-1, b), pt(1, b)], [0, b[0] - a[0], -(b[1] - a[1])]);
    }
    tower.build(m, F.barrelBlack, 0.0009);

    // Subtle gas-tube roll pin through the horizontal bridge above the barrel arch.
    m.use(F.steel);
    m.at([0, 0.0618, gasZ + 0.0035], [0, Math.PI / 2, 0], () => m.cyl(0.0012, halfW(0.0618) * 2 + 0.0008, 8, 0.0002));

    // Integral slim protective ears rising directly from the narrow sight shelf with gentle outward flare and rounded crowns.
    const earTiers: readonly (readonly [number, number, number, number, number])[] = [
      // [y, xIn, xOut, dzFront, dzRear]
      [yShelf - 0.0004, 0.0038, hwShelf, -0.0252, -0.0098],
      [0.1268, 0.0051, 0.007, -0.0246, -0.015],
      [0.1292, 0.0055, 0.0072, -0.0218, -0.0176],
    ];
    m.mirror(() => {
      const ear = new Solid();
      const ring = (t: readonly [number, number, number, number, number]): readonly [V3, V3, V3, V3] => [
        [t[1], t[0], gasZ + t[3]],
        [t[2], t[0], gasZ + t[3]],
        [t[2], t[0], gasZ + t[4]],
        [t[1], t[0], gasZ + t[4]],
      ];
      const rings = earTiers.map(ring);
      ear.face([rings[0]![0], rings[0]![3], rings[0]![2], rings[0]![1]], [0, -1, 0]);
      const top = rings[rings.length - 1]!;
      ear.face([top[0], top[1], top[2], top[3]], [0, 1, 0]);
      for (let k = 0; k < rings.length - 1; k++) {
        const a = rings[k]!;
        const b = rings[k + 1]!;
        ear.face([a[0], a[1], b[1], b[0]], [0, 0, -1]);
        ear.face([a[1], a[2], b[2], b[1]], [1, 0, 0]);
        ear.face([a[2], a[3], b[3], b[2]], [0, 0, 1]);
        ear.face([a[3], a[0], b[0], b[3]], [-1, 0, 0]);
      }
      ear.build(m, F.barrelBlack, 0.00045);
    });

    // Recessed elevation detent wheel, detent pin, and centered square front sight post leveled at CARRY_SIGHT_Y.
    const postZ = gasZ + FSP_POST_DZ;
    m.use(F.barrelBlack);
    m.at([0, yShelf + 0.0007, postZ], [Math.PI / 2, 0, 0], () => m.cyl(0.0031, 0.0015, 12, 0.0003));
    m.at([0, yShelf + 0.0006, postZ + 0.0038], [Math.PI / 2, 0, 0], () => m.cyl(0.0009, 0.0014, 8, 0.0002));
    const postH = CARRY_SIGHT_Y - (yShelf + 0.001);
    m.at([0, yShelf + 0.001 + postH / 2, postZ], null, () => m.box(0.0019, postH, 0.0019, 0.00025));
    // Machined satin-steel crown on the post tip: crisp in carry-handle irons and properly masked inside the ACOG eyepiece.
    m.use(F.steel);
    m.at([0, CARRY_SIGHT_Y - 0.0005, postZ + 0.0007], null, () => m.box(0.0013, 0.0011, 0.0007, 0));

    // Stainless gas tube running back into the upper receiver.
    m.use(F.steel);
    m.at([0, 0.0615, (gasZ + GUARD_REAR) / 2], null, () => m.cyl(0.0024, GUARD_REAR - gasZ, 10));
  });
}

/**
 * Compact Picatinny rail adapter nested into the Carry Handle's top U-channel, shown only while BOTH Carry Handle and an optic
 * are fitted so bare carry-handle iron sights keep an unobstructed open channel.
 */
function carryOpticRail(m: Mesher, name: string): void {
  m.part(name, [0, 0, 0], () => {
    const zBack = 0.024;
    const zFront = -0.102;
    const mid = (zBack + zFront) / 2;
    const half = (zBack - zFront) / 2;
    // Lower wedge nesting into the carry handle channel + Picatinny top rail deck at local y = CARRY_OPTIC_DY (0.048).
    m.use(CARRY_MATTE);
    m.at([0, CARRY_OPTIC_DY - 0.009, mid], null, () => m.box(0.0115, 0.011, half * 1.9, 0.001));
    m.at([0, CARRY_OPTIC_DY - 0.0065, mid], null, () => m.top(rect(-0.0105, -half, 0.0105, half, 0.0014), 0.0065, { bevel: 0.001 }));
    m.use(F.black);
    for (let z = zBack - 0.007; z > zFront + 0.005; z -= 0.01) {
      m.at([0, CARRY_OPTIC_DY + 0.0001, z], null, () => m.box(0.021, 0.0012, 0.0042, 0));
    }
    // Underside knurled thumb screw projecting subtly into the top of the carry handle window.
    m.use(F.steelDark);
    m.at([0, 0.0285, mid], [Math.PI / 2, 0, 0], () => m.cyl(0.0026, 0.01, 10));
    m.at([0, 0.0245, mid], [Math.PI / 2, 0, 0], () => knurl(m, 0.0068, 0.0042, F.steelDark, 16, 0.0004));
  });
}

/**
 * Classic detachable AR-15 / M16A2 Carry Handle (`gimletCarry`): clamps onto the upper receiver rail with twin oversized
 * knurled left-side thumb nuts, sculpted tapering arch with open finger slot and recessed top U-channel, slanted rear sight
 * tower with stacked elevation drum, windage knob, rounded protective ears, and peep aperture leveled at `CARRY_SIGHT_Y`.
 */
function carryHandle(m: Mesher): void {
  m.part('carryHandle', [0, RAIL, 0], () => {
    // Full-length rail clamp base + left clamping bar + twin oversized knurled thumb nuts & right hex cross-bolts.
    m.use(CARRY_MATTE);
    m.at([0, 0.0042, -0.022], null, () => m.box(0.0235, 0.0084, 0.234, 0.001));
    m.use(F.steelDark);
    m.at([-0.013, 0.0032, -0.036], null, () => m.box(0.0034, 0.0068, 0.194, 0.0007));
    for (const z of [0.042, -0.114]) {
      m.use(CARRY_MATTE);
      m.at([-0.0134, 0.0035, z], null, () => m.box(0.005, 0.0105, 0.024, 0.001));
      m.at([0.0128, 0.0035, z], null, () => m.box(0.0044, 0.0105, 0.024, 0.001));
      m.at([-0.0182, 0.004, z], [0, Math.PI / 2, 0], () => knurl(m, 0.0074, 0.0048, CARRY_MATTE, 18, 0.0005));
      m.use(F.steelDark);
      m.at([-0.0208, 0.004, z], [0, Math.PI / 2, 0], () => m.cyl(0.0032, 0.0014, 10));
      hexX(m, 0.0152, 0.004, z, 1, 0.0028);
    }

    // Twin arch walls forming the classic tapering carry handle with open finger window and top recessed U-channel.
    m.use(CARRY_MATTE);
    const archOut = poly([
      [-0.138, 0.006], [-0.138, 0.024, 0.0045], [-0.126, 0.0355, 0.006],
      [0.056, 0.0435, 0.002], [0.056, 0.006],
    ], 0.0016);
    const archWin = poly([
      [-0.118, 0.0085, 0.0035], [-0.118, 0.0255, 0.0055],
      [0.04, 0.0305, 0.0055], [0.04, 0.0085, 0.0035],
    ], 0.003);
    m.mirror(() => m.at([0.0082, 0, 0], null, () => m.side(archOut, 0.0052, { bevel: 0.0009, holes: [archWin] })));
    // Front vertical pillar, rear vertical pillar, and recessed top U-channel floor connecting left and right walls.
    m.side(poly([[-0.138, 0.006], [-0.138, 0.024, 0.004], [-0.126, 0.033, 0.004], [-0.118, 0.033], [-0.118, 0.006]], 0.0015), 0.016, { bevel: 0.0008 });
    m.side(poly([[0.04, 0.006], [0.04, 0.038], [0.056, 0.038], [0.056, 0.006]], 0.0015), 0.018, { bevel: 0.0008 });
    m.side(poly([[-0.124, 0.027], [-0.124, 0.033], [0.056, 0.038], [0.056, 0.031]], 0.001), 0.014, { bevel: 0.0006 });

    // Slanted rear sight tower (z = 0.056..0.096): compact angled buttress, double-disc elevation drum, ears, windage knob, peep.
    m.side(poly([[0.085, 0.001], [0.096, 0.001], [0.0875, 0.0255, 0.002], [0.082, 0.0255]], 0.0012), 0.0205, { bevel: 0.0008 });
    m.at([0, 0.029, 0.071], null, () => m.box(0.0225, 0.0096, 0.031, 0.0012));
    // Stacked circular elevation drum visible inside the open-sided lower rear sight bay.
    m.at([0, 0.012, 0.072], [Math.PI / 2, 0, 0], () => knurl(m, 0.0102, 0.0052, F.steelDark, 20, 0.0005));
    m.at([0, 0.0195, 0.072], [Math.PI / 2, 0, 0], () => knurl(m, 0.0098, 0.0048, CARRY_MATTE, 20, 0.0005));
    m.use(F.anodizedGrey);
    m.at([0, 0.0158, 0.072], [Math.PI / 2, 0, 0], () => m.cyl(0.009, 0.0022, 18));
    // Rounded protective rear sight ears flanking the peep aperture.
    m.use(CARRY_MATTE);
    const rearEar = poly([
      [0.085, 0.031], [0.083, 0.048, 0.0045], [0.072, 0.0515, 0.006], [0.058, 0.048, 0.0045], [0.056, 0.031],
    ], 0.0015);
    m.mirror(() => m.at([0.0095, 0, 0], null, () => m.side(rearEar, 0.0042, { bevel: 0.0007 })));
    // Right-side knurled windage drum dial.
    m.at([0.014, 0.0405, 0.071], [0, Math.PI / 2, 0], () => knurl(m, 0.0068, 0.0052, F.steelDark, 18, 0.0005));
    m.use(F.steel);
    m.at([0.017, 0.0405, 0.071], [0, Math.PI / 2, 0], () => m.cyl(0.0022, 0.0012, 10));
    // Peep aperture sight centered between the rear ears at local y = CARRY_SIGHT_Y - RAIL.
    const peepY = CARRY_SIGHT_Y - RAIL;
    m.use(F.barrelBlack);
    m.at([0, peepY - 0.007, CARRY_REAR_Z], null, () => m.box(0.0076, 0.0056, 0.0036, 0.0006));
    m.at([0, peepY, CARRY_REAR_Z], null, () => m.pipe(0.0058, 0.0036, 0.0032, 24));

    // Conditional carry-handle top optic rail adapters (each shows only when its optic is fitted alongside Carry Handle).
    carryOpticRail(m, 'carryMountAcog');
    carryOpticRail(m, 'carryMountDot');
    carryOpticRail(m, 'carryMountHolo');
  });
}

/** The full-width crease on the Heat Shield is also where the light and laser meet the model. */
const HS_EDGE_X = 0.027;
const HS_EDGE_Y = 0.041;
const HS_CROWN = 0.0105;

/** The raised, slotted pad is visible by itself on the flat-top. The retro build adds the folded leaf over it. */
function heatShieldTop(m: Mesher, name: string, front: number, len: number, pairs: number): void {
  const padEnd = front + len * 0.25;
  const span = len * 0.68 / pairs;
  const slots: V2[][] = [];
  const padSlots: V2[][] = [];
  for (const x of [-0.005, 0.005]) {
    const a = front + len * 0.07;
    const b = padEnd - len * 0.07;
    padSlots.push(slot(x, a, x, b, 0.002, 5));
    for (let i = 0; i < pairs; i++) {
      const z = padEnd + (i + 0.5) * span;
      slots.push(slot(x, z - span * 0.32, x, z + span * 0.32, 0.0019, 5));
    }
  }
  m.use(SHROUD_POLY);
  // A rolled shoulder catches the light between the flat row of slots and the sloping sides.
  const shoulder = poly([
    [0.0084, 0], [0.0096, -0.00008], [0.0105, -0.00045], [0.0112, -0.00115],
    [0.0121, -0.0038], [0.009, -0.0044], [0.0084, -0.0035],
  ], 0.0002);
  m.mirror(() => m.at([0, RAIL, front + len / 2], null, () => m.front(shoulder, len, { bevel: 0.0006, smooth: 50 })));
  m.at([0, RAIL - 0.002, 0], null, () => m.top(rect(-0.0091, front, 0.0091, front + len, 0.001), 0.004,
    { bevel: 0.00055, holes: [...slots, ...padSlots] }));
  m.at([0, RAIL + 0.0015, 0], null, () => m.top(rect(-0.0098, front, 0.0098, padEnd, 0.002), 0.0034,
    { bevel: 0.0008, holes: padSlots }));
  for (const z of [front + len * 0.045, padEnd - len * 0.045]) screwY(m, 0, RAIL + 0.0032, z, 0.0022, F.steelDark);
  const stud = padEnd + span;
  m.use(SHROUD_CAP);
  m.at([0, RAIL, stud], [Math.PI / 2, 0, 0], () => m.cyl(0.0055, 0.0011, 16, 0.0003));
  screwY(m, 0, RAIL + 0.0005, stud, 0.00155, F.steel);

  m.part(`${name}Leaf`, [0, RAIL + 0.0032, front], () => {
    const hinge = len * 0.315;
    const wing = poly([
      [0, 0.0015], [0, 0.009, 0.0035], [hinge - 0.014, 0.009],
      [hinge - 0.006, 0.014, 0.003], [hinge + 0.006, 0.014, 0.004], [hinge + 0.006, 0.0015],
    ], 0.001);
    m.use(SHROUD_CAP);
    m.at([0, 0.0008, hinge / 2], null, () => m.box(0.022, 0.002, hinge, 0.0005));
    m.mirror(() => m.at([0.0102, 0, 0], null, () => m.side(wing, 0.0023, { bevel: 0.0006 })));
    m.use(F.steelDark);
    m.at([0, 0.005, hinge / 2], null, () => m.top(rect(-0.0086, -hinge / 2, 0.0086, hinge / 2, 0.0018),
      0.0022, { bevel: 0.0005, holes: [rect(-0.0056, -hinge / 2 + 0.007, 0.0056, hinge / 2 - 0.008)] }));
    m.at([0, 0.0074, hinge], [0, Math.PI / 2, 0], () => m.cyl(0.0046, 0.025, 18, 0.0006));
    m.use(F.black);
    m.mirror(() => m.at([0.0125, 0.0074, hinge], null, () => m.box(0.0003, 0.00085, 0.0078, 0.0001)));
  });
}

/** A narrow crown, two broad perforated slopes and a shorter inward return, cut back at the nose. */
function heatShield(
  m: Mesher, frontZ: number, gasZ: number, name: string, gasName: string, fspName: string,
  pairs: number, topSlotPairs: number, heavyGas = false,
): void {
  m.part(name, [0, 0, 0], () => {
    const rear = GUARD_REAR - 0.014;
    const front = frontZ + 0.006;
    const len = rear - front;
    const step = front + len * 0.055;
    const footX = 0.016;
    const footY = 0.0205;
    const rise = RAIL - HS_EDGE_Y;
    const inset = HS_EDGE_X - HS_CROWN;
    const slope = Math.atan2(inset, rise);
    const height = Math.hypot(inset, rise);

    // Work in each inclined face's own plane so the openings and their bevels follow the shell.
    const vents: V2[][] = [];
    const pitch = len * 0.8 / (pairs - 0.5);
    const radius = Math.min(0.0071, pitch * 0.18, len * 0.034);
    for (let i = 0; i < pairs; i++) {
      const z = front + len * 0.07 + pitch * i;
      vents.push(circle(z, height * 0.64, radius, 18), circle(z + pitch / 2, height * 0.31, radius, 18));
    }
    const side = rect(front, 0.002, rear, height - 0.0032, 0.0013);
    m.mirror(() => m.at([HS_EDGE_X, HS_EDGE_Y, 0], [0, 0, slope], () => {
      m.use(SHROUD_POLY);
      m.at([-0.0014, 0, 0], null, () => m.side(side, 0.0028, { bevel: 0.00055, holes: vents }));
      m.use(F.steel);
      for (const y of [height * 0.39, height * 0.72]) {
        m.at([0, y, front + 0.0038], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.001, 12, 0.0004));
      }
    }));

    // The lower faces stop short of the front band. Each carries a single shallow, tapered molded rib.
    const lower = poly([
      [HS_EDGE_X - 0.001, HS_EDGE_Y + 0.0026, 0], [HS_EDGE_X, HS_EDGE_Y], [HS_EDGE_X, 0.035, 0.005],
      [0.022, 0.025, 0.005], [footX, footY], [footX - 0.002, footY + 0.002],
      [0.0195, 0.027], [0.024, 0.036], [0.024, 0.043],
    ], 0.0015);
    const rib = poly([
      [front + len * 0.275, 0.001], [front + len * 0.29, 0.0045], [front + len * 0.52, 0.0045],
      [front + len * 0.54, 0.001], [front + len * 0.46, -0.0045], [front + len * 0.31, -0.0045],
    ], 0.0025);
    m.use(SHROUD_POLY);
    m.mirror(() => {
      m.at([0, 0, (step + rear) / 2], null, () => m.front(lower, rear - step, { bevel: 0.0012, smooth: 52 }));
      m.at([HS_EDGE_X + 0.0004, 0.036, 0], [0, 0, -0.08], () => m.side(rib, 0.0058, { bevel: 0.0024 }));
    });
    heatShieldTop(m, name, front, len, topSlotPairs);

    // Match the end silhouettes to the shell. Only the rear end extends below the crease.
    const shoulders: P2[] = [
      [HS_EDGE_X, HS_EDGE_Y], [HS_CROWN, RAIL, 0.0035], [-HS_CROWN, RAIL, 0.0035], [-HS_EDGE_X, HS_EDGE_Y],
    ];
    const back = poly([...shoulders, [-HS_EDGE_X, 0.035], [-0.022, 0.025], [-footX, footY],
      [footX, footY], [0.022, 0.025], [HS_EDGE_X, 0.035]], 0.002);
    const nose = poly([...shoulders, [-0.014, BORE - 0.0135], [0.014, BORE - 0.0135]], 0.003);
    const hole = circle(0, BORE, 0.0105, 20);
    m.use(SHROUD_POLY);
    m.at([0, 0, rear + 0.0015], null, () => m.front(back, 0.003, { bevel: 0.0009, holes: [hole] }));
    m.use(SHROUD_CAP);
    m.at([0, 0, front - 0.0035], null, () => m.front(nose, 0.007, { bevel: 0.001, holes: [hole] }));
    m.use(CARRY_MATTE);
    m.at([0, BORE, 0], null, () => m.lathe([
      [0.024, GUARD_REAR + 0.001, 0], [0.024, GUARD_REAR - 0.005],
      [0.022, GUARD_REAR - 0.011], [0.021, rear, 0],
    ], 28));
    m.use(F.steelDark);
    m.at([0, BORE, GUARD_REAR + 0.0005], null, () => m.cyl(0.0243, 0.0018, 28));

    gasBlockAt(m, gasZ, gasName, heavyGas);
    frontSightPost(m, gasZ, fspName);
  });
}

/**
 * A short skeleton handguard that stops well back of the muzzle, so the pencil barrel and its gas block show. Two side plates
 * in burnt-orange anodizing, with a raked nose and big forward-leaning cuts the barrel shows through, under a black faceted spine
 * and the rail. Asymmetric: the left (the side you see) carries a black armour plate and a cyan line inset the length of the
 * guard; the right a heat sink. Wrapped in `stdHandguard` so `gimletHeatShield` hides it cleanly along with its forward rail.
 */
function handguard(m: Mesher): void {
  m.part('stdHandguard', [0, 0, 0], () => {
    const R = GUARD_REAR;
    const N = GUARD_FRONT;
    gimletRail(m, RAIL_FRONT, R);

    // Side profile (z, y): flat under the launcher's clamp, then raked up into a chisel nose.
    const plate = poly([[R, 0.06], [N + 0.02, 0.06, 0.003], [N, 0.05, 0.002], [N, 0.038, 0.002], [N + 0.03, 0.024, 0.004], [R, 0.024]], 0.0015);
    const lean = (z: number, len: number, y0 = 0.03, y1 = 0.053): P2[] => [[z, y0], [z - len, y0], [z - len - 0.008, y1], [z - 0.008, y1]];
    const cuts = [lean(-0.198, 0.03), lean(-0.238, 0.03), lean(-0.278, 0.012, 0.034)].map(c => poly(c, 0.0022));
    m.use(ACCENT);
    m.mirror(() => m.at([0.0215, 0, 0], null, () => m.side(plate, 0.004, { bevel: 0.0009, holes: cuts })));
    // The faceted spine under the rail, and the floor.
    m.use(F.anodized);
    const spine = poly([[-0.0125, 0.0745], [0.0125, 0.0745], [0.0236, 0.065], [0.0236, 0.0575], [-0.0236, 0.0575], [-0.0236, 0.065]], 0.0012);
    m.at([0, 0, (R + RAIL_FRONT) / 2], null, () => m.front(spine, R - RAIL_FRONT + 0.002, { bevel: 0.0018 }));
    m.at([0, 0.0255, 0], null, () => m.top(rect(-0.0196, N + 0.03, 0.0196, R, 0.002), 0.003, { bevel: 0.0008 }));

    // The nose: a faceted collar capping the plates round the barrel, bolted through them.
    const collar = poly([[-0.012, 0.033], [0.012, 0.033], [0.0228, 0.041], [0.0228, 0.053], [0.013, 0.061], [-0.013, 0.061], [-0.0228, 0.053], [-0.0228, 0.041]], 0.0015);
    m.use(F.anodized);
    m.at([0, 0, N - 0.001], null, () => m.front(collar, 0.008, { bevel: 0.0014, holes: [poly([[-0.0075, BORE - 0.0105], [0.0075, BORE - 0.0105], [0.0112, BORE], [0.0075, BORE + 0.0105], [-0.0075, BORE + 0.0105], [-0.0112, BORE]], 0.002)] }));
    m.mirror(() => hexX(m, 0.0235, 0.045, N + 0.012, 1, 0.0026));

    // Left: a black armour plate, its front raked like the cuts, held by four exposed screws.
    m.use(F.anodized);
    m.at([-0.0252, 0, 0], null, () => m.side(poly([[R - 0.003, 0.0275], [R - 0.003, 0.0535], [-0.198, 0.0535, 0.004], [-0.19, 0.0275, 0.003]], 0.002), 0.0034, { bevel: 0.0011 }));
    m.use(F.black);
    m.at([-0.0268, 0.0405, -0.174], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.026, 0.0034, 0x8f949a));
    for (const [y, z] of [[0.031, -0.157], [0.05, -0.157], [0.031, -0.188], [0.05, -0.198]] as const) screwX(m, -0.0269, y, z, -1, 0.0017);
    // The line: a cyan strip in a black channel along the top of the plate, stepping down with the nose.
    const strip = (h: number): P2[] => [[R - 0.008, 0.0566 + h], [N + 0.026 - h, 0.0566 + h], [N + 0.012 - h, 0.0496 + h], [N + 0.012 + h, 0.0496 - h], [N + 0.026 + h, 0.0566 - h], [R - 0.008, 0.0566 - h]];
    m.use(F.black);
    m.at([-0.0236, 0, 0], null, () => m.side(poly(strip(0.0017), 0.0006), 0.0008, { bevel: 0.0002 }));
    m.glow('guard', () => m.at([-0.0241, 0, 0], null, () => m.side(poly(strip(0.0008), 0.0003), 0.0006, { bevel: 0 })));

    // Right: a heat sink of fins over a black pocket.
    m.use(F.black);
    m.at([0.0238, 0.0405, -0.174], null, () => m.box(0.0012, 0.024, 0.038, 0.0004));
    m.use(F.anodizedGrey);
    for (let i = 0; i < 7; i++) m.at([0.0252, 0.0405, -0.157 - i * 0.0055], null, () => m.box(0.0034, 0.022, 0.0018, 0.0005));

    // Standard low-profile gas block (replaced by `fspStd` when Carry Handle is fitted).
    gasBlockAt(m, GAS, 'gasBlockStd');
    frontSightPost(m, GAS, 'fspStd');
  });
}

function barrelBreech(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(F.barrel);
    // Breech to the gas block, which every barrel length shares; the rest is each barrel part's own.
    m.lathe([[0.0102, GUARD_REAR, 0], [0.0102, GAS + 0.004], [0.0092, GAS], [0.0092, GAS - 0.01, 0]], 20);
  });
}

function barrel(m: Mesher): void {
  m.part('barrel', [0, BORE, 0], () => {
    m.use(F.barrel);
    m.lathe([[0.0092, GAS - 0.006, 0], [0.0092, HIDER, 0]], 20);
    // The A2 birdcage: a sleeve with slots on the top and sides and a closed bottom, so the muzzle does not kick up dust.
    m.use(F.barrelBlack);
    m.lathe([[0.0092, HIDER + 0.002, 0], [0.0112, HIDER], [0.0112, MUZZLE + 0.004], [0.0098, MUZZLE], [0.0058, MUZZLE, 0]], 20);
    m.use(F.black);
    for (const a of [-1.1, -0.4, 0.4, 1.1]) {
      m.at([Math.sin(a) * 0.011, Math.cos(a) * 0.011, (HIDER + MUZZLE) / 2], [0, 0, -a], () => m.box(0.0028, 0.0012, 0.03, 0));
    }
    m.lathe([[0.0058, MUZZLE + 0.0005, 0], [0.0052, MUZZLE + 0.03, 0], [0, MUZZLE + 0.031, 0]], 14);
    // Regular mid-length Heat Shield nested inside `barrel` so it shows only on regular barrel + Heat Shield.
    m.at([0, -BORE, 0], null, () => heatShield(m, HS_FRONT_R, GAS_M, 'hsRegular', 'gasBlockHsReg', 'fspHsReg', 6, 4));
  });
}

/**
 * The shop's short barrel (`gimletShort`): cut back to the launcher's mouth, so a hand's width less pencil barrel shows ahead
 * of the gas block. A burnt-orange jam nut, the handguard's colour, then a stubby four-prong hider the can threads over.
 */
function shortBarrel(m: Mesher): void {
  m.part('shortBarrel', [0, BORE, 0], () => {
    m.use(F.barrel);
    m.lathe([[0.0092, GAS - 0.006, 0], [0.0092, HIDER_S, 0]], 20);
    m.use(ACCENT);
    m.lathe([[0.0092, HIDER_S + 0.008, 0], [0.0118, HIDER_S + 0.0075], [0.0122, HIDER_S + 0.004], [0.0122, HIDER_S + 0.001], [0.0092, HIDER_S, 0]], 6);
    m.use(F.barrelBlack);
    m.lathe([[0.0092, HIDER_S + 0.001, 0], [0.0108, HIDER_S], [0.0108, MUZZLE_S + 0.016], [0.0102, MUZZLE_S + 0.012]], 20);
    // Four prongs, the slots between them open to the muzzle.
    for (let i = 0; i < 4; i++) {
      m.at([0, 0, MUZZLE_S + 0.006], [0, 0, (i / 4) * Math.PI * 2 + Math.PI / 4], () => {
        const p: V2[] = [];
        const sweep = 0.55;
        for (let k = 0; k <= 6; k++) { const t = -sweep + (k / 6) * sweep * 2; p.push([Math.cos(t) * 0.0102, Math.sin(t) * 0.0102]); }
        for (let k = 6; k >= 0; k--) { const t = -sweep + (k / 6) * sweep * 2; p.push([Math.cos(t) * 0.0064, Math.sin(t) * 0.0064]); }
        m.prism(p, 0.012, { bevel: 0.0007, smooth: 30 });
      });
    }
    m.use(F.black);
    m.lathe([[0.0064, MUZZLE_S + 0.012, 0], [0.0052, MUZZLE_S + 0.03, 0], [0, MUZZLE_S + 0.031, 0]], 14);
    // Compact carbine Heat Shield nested inside `shortBarrel` so it shows only on short barrel + Heat Shield.
    m.at([0, -BORE, 0], null, () => heatShield(m, HS_FRONT_S, GAS, 'hsShort', 'gasBlockHsShort', 'fspHsShort', 4, 3));
  });
}

/**
 * The shop's long barrel (`gimletLong`): a full-length AR-15 free-float rail handguard (reaching out over the launcher's mouth,
 * keeping its floor clear of the sliding 40 mm tube), an extended low gas block, and a longer heavy fluted marksman barrel with
 * a slotted DMR flash hider that the suppressor still threads over.
 */
function longBarrel(m: Mesher): void {
  m.part('longBarrel', [0, 0, 0], () => {
    m.part('longHandguard', [0, 0, 0], () => {
      const R = GUARD_REAR;
      const N = GUARD_FRONT_L;
      // Extended AR-15 side plates in burnt-orange anodizing, flat floor clear of the GL clamp and sliding tube, raked chisel nose.
      const plate = poly([[R, 0.06], [N + 0.024, 0.06, 0.003], [N, 0.05, 0.002], [N, 0.038, 0.002], [N + 0.028, 0.025, 0.004], [R, 0.025]], 0.0015);
      const lean = (z: number, len: number, y0 = 0.03, y1 = 0.053): P2[] => [[z, y0], [z - len, y0], [z - len - 0.008, y1], [z - 0.008, y1]];
      const cuts = [
        lean(-0.198, 0.03), lean(-0.244, 0.03), lean(-0.292, 0.03),
        lean(-0.34, 0.03), lean(-0.388, 0.03), lean(-0.432, 0.016, 0.034),
      ].map(c => poly(c, 0.0022));
      m.use(ACCENT);
      m.mirror(() => m.at([0.0215, 0, 0], null, () => m.side(plate, 0.004, { bevel: 0.0009, holes: cuts })));

      // Faceted top spine running the full extended handguard length, plus the full forward Picatinny rail from GUARD_REAR to RAIL_FRONT_L.
      m.use(F.anodized);
      const spine = poly([[-0.0125, 0.0745], [0.0125, 0.0745], [0.0236, 0.065], [0.0236, 0.0575], [-0.0236, 0.0575], [-0.0236, 0.065]], 0.0012);
      m.at([0, 0, (R + RAIL_FRONT_L) / 2], null, () => m.front(spine, R - RAIL_FRONT_L + 0.002, { bevel: 0.0018 }));
      gimletRail(m, RAIL_FRONT_L, R);

      // Slotted floor plate at y = 0.026 (strictly above the GL clamp & sliding 40 mm barrel top at y = 0.0185).
      m.use(F.anodized);
      m.at([0, 0.026, 0], null, () => m.top(rect(-0.0196, N + 0.03, 0.0196, R, 0.002), 0.003, {
        bevel: 0.0008,
        holes: [rect(-0.008, -0.43, 0.008, -0.37, 0.002), rect(-0.008, -0.35, 0.008, -0.295, 0.002)],
      }));

      // Mid reinforcement bridge collar and chamfered forward nose collar, bolted into the side plates.
      const collar = poly([[-0.012, 0.032], [0.012, 0.032], [0.0234, 0.041], [0.0234, 0.054], [0.013, 0.062], [-0.013, 0.062], [-0.0234, 0.054], [-0.0234, 0.041]], 0.0015);
      const boreHole = poly([[-0.0088, BORE - 0.0115], [0.0088, BORE - 0.0115], [0.0125, BORE], [0.0088, BORE + 0.0115], [-0.0088, BORE + 0.0115], [-0.0125, BORE]], 0.002);
      m.use(F.anodizedGrey);
      m.at([0, 0, -0.322], null, () => m.front(collar, 0.008, { bevel: 0.0012, holes: [boreHole] }));
      m.use(F.anodized);
      m.at([0, 0, N - 0.001], null, () => m.front(collar, 0.01, { bevel: 0.0014, holes: [boreHole] }));
      m.mirror(() => {
        hexX(m, 0.0238, 0.046, -0.322, 1, 0.0024);
        hexX(m, 0.0238, 0.045, N + 0.012, 1, 0.0026);
      });

      // Left: rear black armour plate + serial + extended cyan accent line stepping down into the long chisel nose.
      m.use(F.anodized);
      m.at([-0.0252, 0, 0], null, () => m.side(poly([[R - 0.003, 0.0275], [R - 0.003, 0.0535], [-0.198, 0.0535, 0.004], [-0.19, 0.0275, 0.003]], 0.002), 0.0034, { bevel: 0.0011 }));
      m.use(F.black);
      m.at([-0.0268, 0.0405, -0.174], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.026, 0.0034, 0x8f949a));
      for (const [y, z] of [[0.031, -0.157], [0.05, -0.157], [0.031, -0.188], [0.05, -0.198]] as const) screwX(m, -0.0269, y, z, -1, 0.0017);
      const strip = (h: number): P2[] => [
        [R - 0.008, 0.0566 + h], [N + 0.028 - h, 0.0566 + h], [N + 0.012 - h, 0.0496 + h],
        [N + 0.012 + h, 0.0496 - h], [N + 0.028 + h, 0.0566 - h], [R - 0.008, 0.0566 - h],
      ];
      m.use(F.black);
      m.at([-0.0236, 0, 0], null, () => m.side(poly(strip(0.0017), 0.0006), 0.0008, { bevel: 0.0002 }));
      m.glow('guard', () => m.at([-0.0241, 0, 0], null, () => m.side(poly(strip(0.0008), 0.0003), 0.0006, { bevel: 0 })));

      // Right: extended heat-sink fin array and forward QD sling cup.
      m.use(F.black);
      m.at([0.0238, 0, 0], null, () => m.side(rect(-0.193, 0.0285, -0.155, 0.0525, 0.001), 0.0012, { bevel: 0.0003 }));
      m.use(F.anodizedGrey);
      for (let i = 0; i < 7; i++) m.at([0.0252, 0.0405, -0.157 - i * 0.0055], null, () => m.front(rect(-0.0017, -0.011, 0.0017, 0.011, 0.0005), 0.0018, { bevel: 0.0004 }));
      m.use(F.steelDark);
      m.at([0.0238, 0.042, N + 0.028], [0, Math.PI / 2, 0], () => m.cyl(0.0054, 0.003, 14));
      m.use(F.black);
      m.at([0.0249, 0.042, N + 0.028], [0, Math.PI / 2, 0], () => m.cyl(0.003, 0.0012, 12));

      // Extended rifle-length gas block (replaced by `fspLong` when Carry Handle is fitted).
      gasBlockAt(m, GAS_L, 'gasBlockLong', true);
      frontSightPost(m, GAS_L, 'fspLong');
    });

    // Rifle-length Heat Shield nested inside `longBarrel` so it shows only on long barrel + Heat Shield.
    heatShield(m, HS_FRONT_L, GAS_L, 'hsLong', 'gasBlockHsLong', 'fspHsLong', 6, 4, true);

    // Heavy stepped & fluted marksman barrel extending cleanly past the handguard and gas block.
    m.at([0, BORE, 0], null, () => {
      m.use(F.barrel);
      m.lathe([[0.0106, GAS - 0.006, 0], [0.0106, GAS_L + 0.01], [0.01, GAS_L - 0.012], [0.01, HIDER_L + 0.008], [0.0094, HIDER_L, 0]], 22);
      // Six longitudinal barrel flutes along the exposed heavy section.
      m.use(F.barrelBlack);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        m.at([Math.cos(a) * 0.0098, Math.sin(a) * 0.0098, (GAS_L - 0.018 + HIDER_L + 0.014) / 2], [0, 0, a], () => {
          m.front(rect(-0.0012, -0.0016, 0.0012, 0.0016, 0.0004), (GAS_L - 0.018) - (HIDER_L + 0.014), { bevel: 0.0004 });
        });
      }
      // Burnt-orange machined jam nut + elongated 3-chamber DMR muzzle device.
      m.use(ACCENT);
      m.lathe([[0.0094, HIDER_L + 0.009, 0], [0.0122, HIDER_L + 0.008], [0.0126, HIDER_L + 0.004], [0.0126, HIDER_L + 0.001], [0.0094, HIDER_L, 0]], 6);
      m.use(F.barrelBlack);
      m.lathe([[0.0094, HIDER_L + 0.001, 0], [0.0118, HIDER_L], [0.0118, MUZZLE_L + 0.016], [0.0108, MUZZLE_L + 0.006], [0.0102, MUZZLE_L], [0.006, MUZZLE_L, 0]], 22);
      // Four machined side/top recoil slots + recessed dark bore.
      m.use(F.black);
      for (const a of [-1.25, -0.5, 0.5, 1.25]) {
        m.at([Math.sin(a) * 0.0114, Math.cos(a) * 0.0114, (HIDER_L + MUZZLE_L) / 2 - 0.002], [0, 0, -a], () => {
          m.front(rect(-0.0016, -0.0008, 0.0016, 0.0008, 0.0002), 0.036, { bevel: 0 });
        });
      }
      m.lathe([[0.006, MUZZLE_L + 0.0005, 0], [0.0052, MUZZLE_L + 0.034, 0], [0, MUZZLE_L + 0.035, 0]], 14);
    });
  });
}

/**
 * The shop's flared magwell (`gimletMagwell`): a machined billet-grey bevelled competition funnel bolted round the bottom of
 * the lower's magazine well, staying clear of the trigger guard behind it and framing the curved magazine cleanly.
 */
function magwell(m: Mesher): void {
  m.part('magwell', [0, -0.03, -0.086], () => {
    const throat = rect(-0.0126, -0.036, 0.0126, 0.035, 0.0025);
    // Upper collar hugging the lower receiver's magwell lip in contrasting machined grey anodizing.
    m.use(F.anodizedGrey);
    m.at([0, 0.002, -0.001], null, () => m.top(rect(-0.0195, -0.048, 0.0195, 0.043, 0.003), 0.007, { bevel: 0.0012, holes: [throat] }));
    // Mid chamfered transition shoulder.
    m.at([0, -0.0045, -0.002], null, () => m.top(poly([
      [-0.022, 0.043], [0.022, 0.043], [0.0235, -0.046], [0.016, -0.052], [-0.016, -0.052], [-0.0235, -0.046],
    ], 0.003), 0.0065, { bevel: 0.0014, holes: [rect(-0.0145, -0.04, 0.0145, 0.036, 0.003)] }));
    // Wide flared competition funnel skirt at the mouth.
    m.at([0, -0.0115, -0.003], null, () => m.top(poly([
      [-0.0255, 0.043], [0.0255, 0.043], [0.0275, -0.046], [0.019, -0.055], [-0.019, -0.055], [-0.0275, -0.046],
    ], 0.0035), 0.0075, { bevel: 0.0016, holes: [rect(-0.0175, -0.045, 0.0175, 0.037, 0.0035)] }));
    // Burnt-orange chamfered accent collar + dark steel side clamp bosses and recessed hex screws.
    m.use(ACCENT);
    m.at([0, 0.0055, -0.001], null, () => m.top(rect(-0.0185, -0.046, 0.0185, 0.042, 0.0025), 0.0022, { bevel: 0.0005, holes: [throat] }));
    m.use(F.steelDark);
    m.mirror(() => {
      m.at([0.0215, -0.004, -0.004], null, () => m.side(poly([[0.028, 0.005], [-0.034, 0.005], [-0.038, -0.007], [0.026, -0.007]], 0.002), 0.0032, { bevel: 0.0008 }));
      screwX(m, 0.0232, -0.001, 0.012, 1, 0.0018);
      screwX(m, 0.0232, -0.001, -0.022, 1, 0.0018);
    });
  });
}

/** Flip-up irons on the rail, up: shown only with no optic fitted (`clip`). */
function irons(m: Mesher): void {
  m.part('irons', [0, RAIL, 0], () => {
    m.use(F.anodized);
    // Front: a hooded post on a clamp at the end of the rail.
    m.at([0, 0.004, POST], null, () => {
      m.box(0.02, 0.008, 0.016, 0.0012);
      m.mirror(() => m.at([0.0075, 0.012, 0], null, () => m.box(0.0028, 0.018, 0.01, 0.0008)));
      m.at([0, 0.0175, 0], null, () => m.box(0.0018, 0.008, 0.0016, 0.0004));
    });
    // Split ears support the aperture and its windage drum, leaving the original sight line clear.
    m.at([0, 0, 0.088], null, () => {
      m.use(CARRY_MATTE);
      m.at([0, 0.003, 0], null, () => m.box(0.026, 0.007, 0.024, 0.0014));
      m.mirror(() => m.at([0.01, 0, 0], null, () => {
        m.side(poly([[-0.012, 0.005], [-0.004, 0.022], [0.005, 0.026],
          [0.009, 0.023], [0.009, 0.005]], 0.002), 0.0045, { bevel: 0.0008 });
      }));
      m.at([0, 0.013, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0034, 0.027, 14));
      m.at([0.014, 0.013, 0], [0, Math.PI / 2, 0], () => {
        m.cyl(0.0055, 0.005, 16);
        knurl(m, 0.0058, 0.004, F.steelDark, 14, 0.0004);
      });
      m.use(CARRY_MATTE);
      m.front(poly([[-0.007, 0.006], [0.007, 0.006], [0.007, 0.014],
        [0.003, 0.02], [-0.003, 0.02], [-0.007, 0.014]], 0.001), 0.005, { bevel: 0.0007 });
      m.at([0, IRONS - RAIL, 0], null, () => m.pipe(0.0062, 0.0026, 0.0055, 20));
    });
  });
}

/** The shop's suppressor: a long can over the birdcage, its mouth the muzzle while it is on. */
const CAN_END = -0.71;
const CAN_AT = HIDER + 0.012;

function suppressor(m: Mesher): void {
  m.part('can', [0, BORE, CAN_AT], () => {
    // Nested shift carrier so `gimletShort` moves `can` back and `gimletLong` moves `canShift` forward without colliding in `dressModel`.
    m.part('canShift', [0, 0, 0], () => {
      m.use(F.anodized);
      m.lathe([[0.0118, 0.004, 0], [0.0152, 0.004], [0.0152, -0.012], [0.0192, -0.019], [0.0195, -0.182], [0.0172, -0.19], [0.0064, -0.194, 0]], 26);
      m.at([0, 0, -0.004], null, () => knurl(m, 0.0155, 0.014, F.steelDark, 22, 0.0005));
      m.use(F.steelDark);
      for (const z of [-0.035, -0.11, -0.175]) m.at([0, 0, z], null, () => m.cyl(0.0198, 0.003, 26));
      m.use(F.black);
      m.lathe([[0.0064, -0.1935, 0], [0.005, -0.198, 0], [0, -0.1985, 0]], 14);
      m.at([-0.0195, 0, -0.1], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.05, 0.0055, 0x8f949a));
    });
  });
}

const MAG_ALLOY: Finish = { color: 0x595b5c, rough: 0.54, metal: 0.55, wear: 0.12 };

/** The straight upper section and the curved lower share one profile for the edges and pressed channels. */
function magazineShell(m: Mesher): void {
  const floor = -0.162;
  const bend = -0.089;
  const sweep = 0.013;
  const rake = 0.24;
  // Hold both walls parallel for half the exposed length. Only the lower run bends forward.
  const profile = (z: number, top: number, inset: number) => {
    const edge: V2[] = [[z, top], [z, bend]];
    const travel = sweep * (1 - inset / (bend - floor)) ** 2;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      edge.push([z - travel * t * t, bend + (floor - z * rake + inset - bend) * t]);
    }
    return edge;
  };
  const strip = (z: number, half: number, top: number, inset: number) => [
    ...profile(z + half, top, inset), ...profile(z - half, top, inset).reverse(),
  ];
  // Shallow stampings in one continuous sheet, with rounded ends just above the folded base.
  const stamp = (z: number, half: number) => poly(strip(z, half, -0.002, 0.007), 0.003, 2);
  const channels = [stamp(-0.022, 0.0026), stamp(-0.006, 0.004), stamp(0.017, 0.004)];
  m.use(MAG_ALLOY);
  m.side(strip(0, 0.032, 0.024, 0), 0.0236, { bevel: 0.0013, holes: channels, smooth: 48 });
  m.use({ ...MAG_ALLOY, color: 0x4b4d4e });
  m.side(strip(0, 0.029, 0.021, 0.003), 0.0204, { bevel: 0 });
  // Feed lips, and the small rectangular catch opening exposed when the magazine drops.
  m.use(MAG_ALLOY);
  m.mirror(() => m.at([0.008, 0.025, 0.011], null, () => m.box(0.006, 0.008, 0.038, 0.0015)));
  m.use(F.black);
  m.at([-0.0118, 0.01, 0.018], null, () => m.box(0.0006, 0.006, 0.012, 0.0002));
  m.at([0, floor, -sweep], [Math.atan(rake), 0, 0], () => {
    m.use(F.steelDark);
    m.box(0.0246, 0.003, 0.069, 0.0007, 0.001);
    m.use(MAG_ALLOY);
    for (const z of [-0.023, 0.023]) m.at([0, -0.0004, z], null, () => m.box(0.0253, 0.004, 0.008, 0.0006));
  });
}

function magazine(m: Mesher): void {
  m.part('mag', [0, -0.012, -0.086], () => {
    magazineShell(m);
    // The top round.
    m.part('magRound', [0, 0, 0], () => {
      m.use(F.brass);
      m.at([0, 0.0285, 0.004], null, () => m.cyl(0.0048, 0.044, 12));
      m.use(F.copper);
      m.at([0, 0.0285, -0.024], null, () => m.lathe([[0.0029, 0.003, 0], [0.0025, -0.006], [0.001, -0.013], [0, -0.0145, 0]], 12, { chamfer: 0 }));
    });
    // Clear the curved rear wall even at the bottom of the follower's travel.
    m.part('follower', [0, 0.0225, 0], () => {
      m.use(F.polymerGrey);
      m.box(0.018, 0.004, 0.05, 0.0008);
    });
  });
}

interface Built { model: Model; mods: ViewDef['mods'] }

function buildGimlet(kit: Kit): Built {
  const m = kit.mesher();
  m.bevel = 0.0014;
  gimletReceiver(m);
  barrelBreech(m);
  // Standard fore-end (short handguard + its gas block/FSP, standard barrel + regular Heat Shield) wrapped so `gimletLong`
  // swaps the whole front cleanly while `gimletShort` hides only `barrel` inside it, avoiding any `hides` clash in `dressModel`.
  m.part('stdFront', [0, 0, 0], () => {
    handguard(m);
    barrel(m);
  });
  shortBarrel(m);
  longBarrel(m);
  magwell(m);
  irons(m);
  carryHandle(m);
  magazine(m);
  suppressor(m);
  launcher(m);
  const dot = redDot(m, OPTIC_AT);
  const holo = holoSight(m, OPTIC_AT);
  const scope = acog(m, OPTIC_AT);

  // The shop's weapon light and laser sight (weapons/mods.ts), hidden until fitted. Opposite flanks at the handguard's front, clear of the launcher.
  weaponLight(m, [-0.0385, 0.034, -0.2815], -Math.PI / 2);
  weaponLam(m, [0.0385, 0.034, -0.2815], Math.PI / 2);
  // Bake the alternate stock, funnel and heat shields separately so hidden parts do not shade the bare gun.
  bakeAo(pruned(m.tree, name => !name.startsWith('hs') && name !== 'gl' && name !== 'stockPoly' && name !== 'magwell'));
  bakeModAo(m.tree, [{ on: [], shade: [
    ['stockPoly'], ['magwell'],
    ['gl', 'glTube', 'glLatch', 'glTrigger'], ['glShoe', 'glLeaf'], ['glRound'], ['glSpent'],
    ['hsRegular', 'hsRegularLeaf', 'gasBlockHsReg', 'fspHsReg'],
    ['hsShort', 'hsShortLeaf', 'gasBlockHsShort', 'fspHsShort'],
    ['hsLong', 'hsLongLeaf', 'gasBlockHsLong', 'fspHsLong'],
  ] }], 0.0025, 0.8);
  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { leaf: [0xff3828, 2.2], sight: [0x7dff5a, 6], guard: [0x2ff0d0, 4], torch: TORCH, laser: LASER_GLOW, ...OPTIC_GLOWS },
  });
  // Share the baked geometry, but give the falling copy its own transform. Clone before
  // adding sockets so magHold always follows the incoming copy.
  const loose = model.parts.fallingMag = model.parts.mag!.clone();
  loose.name = 'fallingMag';
  loose.visible = false;
  const round = model.parts.fallingRound = loose.getObjectByName('magRound') as typeof loose;
  round.name = 'fallingRound';
  loose.getObjectByName('follower')!.name = 'fallingFollower';
  model.root.add(loose);
  acogShade(model);
  lamSocket(model);
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  // On `canShift` inside `can`, so it follows the suppressor onto both the short barrel and the long barrel.
  model.socket('muzzleCan', [0, 0, CAN_END - CAN_AT], [0, 0, 0], 'canShift');
  model.socket('muzzleShort', [0, BORE, MUZZLE_S - 0.004]);
  model.socket('muzzleLong', [0, BORE, MUZZLE_L - 0.004]);
  launcherSockets(model);
  model.socket('eject', EJECT);
  model.hand('gripR', [0.018, -0.054, 0.072], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.001, 0.016, -0.25]);
  model.hand('magHold', [-0.02, -0.07, -0.004], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  model.hand('chargeHold', [-0.02, 0.0, 0.006], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'charge');
  model.hand('boltReleaseHold', [-0.032, 0.018, -0.044], [-0.25, 0.35, -0.9], [0.92, -0.15, -0.35]);
  return {
    model,
    mods: {
      // Optics come before `gimletCarry` so a fitted optic takes the sight picture (lifted onto the carry-handle top rail via
      // `gimletCarry.alsoMoves` and `movedSight`), while bare Carry Handle falls back to its peep aperture + A2 front sight post.
      gimletAcog: { ...scope, also: 'carryMountAcog' },
      gimletDot: { ...dot, also: 'carryMountDot' },
      gimletHolo: { ...holo, also: 'carryMountHolo' },
      gimletCarry: {
        part: 'carryHandle',
        also: ['fspStd', 'fspLong', 'fspHsReg', 'fspHsShort', 'fspHsLong', 'hsRegularLeaf', 'hsShortLeaf', 'hsLongLeaf'],
        hides: ['gasBlockStd', 'gasBlockLong', 'gasBlockHsReg', 'gasBlockHsShort', 'gasBlockHsLong'],
        alsoMoves: [
          { part: 'acog', y: CARRY_OPTIC_DY, z: CARRY_OPTIC_DZ },
          { part: 'reddot', y: CARRY_OPTIC_DY, z: CARRY_OPTIC_DZ },
          { part: 'holo', y: CARRY_OPTIC_DY, z: CARRY_OPTIC_DZ },
        ],
        sight: [0, CARRY_SIGHT_Y, GAS + FSP_POST_DZ],
        rear: [0, CARRY_SIGHT_Y, CARRY_REAR_Z],
        relief: 0.63 - FSP_POST_DZ,
      },
      gimletHeatShield: {
        part: 'hsRegular',
        also: ['hsShort', 'hsLong', 'glShoe'],
        hides: ['stdHandguard', 'longHandguard'],
        alsoMoves: [
          { part: 'light', x: -0.0015, y: HS_EDGE_Y - 0.034 },
          { part: 'lam', x: 0.0015, y: HS_EDGE_Y - 0.034 },
        ],
      },
      gimletStock: { part: 'stockPoly', hides: 'stockStd' },
      gimletCan: { part: 'can', muzzle: 'muzzleCan' },
      gimletGl: { part: 'gl', hides: ['hsRegularLeaf', 'hsShortLeaf', 'hsLongLeaf'] },
      gimletLight: { part: 'light' },
      gimletLam: { part: 'lam', laser: 'lam', laserRange: RIFLE_LAM_RANGE },
      gimletMagwell: { part: 'magwell' },
      // After the can, so with both on the flash leaves the can's mouth, and the can shifts onto the short or long barrel.
      gimletShort: { part: 'shortBarrel', hides: 'barrel', muzzle: 'muzzleShort', moves: { part: 'can', z: HIDER_S - HIDER } },
      gimletLong: { part: 'longBarrel', hides: 'stdFront', muzzle: 'muzzleLong', moves: { part: 'canShift', z: HIDER_L - HIDER } },
    },
  };
}

const BOLT_TRAVEL = 0.05;
const REST_ROT = [0.022, 0.08, 0] as const;
const stockRotation = new Euler(...REST_ROT);
const stockPoint = new Vector3();
const stockStd = new Vector3(0, 0.035, 0.358);
const stockPoly = new Vector3(0, 0.021, 0.365);
const restStd = stockStd.clone().applyEuler(stockRotation);
const restPoly = stockPoly.clone().applyEuler(stockRotation);

function clip(a: Anim, raised: number): void {
  const P = a.parts;
  const mods = a.mods;
  const gl = mods?.has('gimletGl') === true;
  animateLauncher(a, raised);
  P.fallingMag!.visible = false;
  P.fallingMag!.position.copy(P.mag!.position);
  P.fallingMag!.rotation.set(0, 0, 0);

  const p = a.reload;
  if (!a.alt) {
    const cycle = 0.06;
    const c = a.sinceFire < cycle ? a.sinceFire / cycle : 1;
    let boltBack = Math.sin(c * Math.PI);
    // Lock bolt open on an empty magazine until the bolt release paddle drops it during reload.
    if (a.mag <= 0 && p < 0) boltBack = 1;
    if (p < 0) P.bolt!.position.z += boltBack * BOLT_TRAVEL;
    pullTrigger(a, 0.06, 0.3);
  }
  P.magRound!.visible = a.mag > 0;
  P.follower!.position.y -= fill(a) * 0.12;
  a.glow('sight', 1);

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.06;
    a.gunR.x -= k * 0.5;
    a.gunR.z -= k * 0.2;
  }

  if (p < 0 || a.alt) return;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const h = a.left;
  h.fingerRate = 46;
  const out = fromEmpty ? 0.092 : 0.115;
  const seat = fromEmpty ? 0.51 : 0.63;
  const rise = fromEmpty ? 0.16 : 0.20;
  h.to('pouchL', inQuad(seg(p, 0.008, rise * 0.92)));
  h.to('magHold', inOut(seg(p, rise * 0.79, rise)));
  h.shape(HANDS.open, hold(p, 0, 0.055, 0.105, rise));
  h.shape(HANDS.cup, hold(p, rise * 0.73, rise, seat + 0.02, seat + 0.09));

  // Tuck the stock back under the arm before the front finishes rising.
  const release = fromEmpty ? 0.778 : 0.665;
  const draw = hold(p, 0, rise * 0.94, release, 0.935);
  const turn = hold(p, 0.035, rise + 0.085, fromEmpty ? 0.72 : release, 0.945);
  const lift = hold(p, 0.045, rise + 0.125, release + 0.012, 1);

  // Take the weight in one hand, then absorb the seat in one short stroke.
  // Keep the small follow-through on the same side of rest throughout.
  const load = inOut(seg(p, rise + 0.125, seat));
  const press = hold(p, seat, seat + 0.042, seat + 0.042, seat + 0.18);
  const pitch = (0.245 - 0.024 * load + 0.019 * press) * lift;
  const yaw = 0.055 * turn;
  const roll = -0.47 * turn;
  a.gunR.x += pitch;
  a.gunR.y += yaw;
  a.gunR.z += roll;

  // Pivot around the pad, including the rig's resting angles. Only the tuck
  // moves the pad itself, even when the rest of the model reacts to contact.
  const fixed = mods?.has('gimletStock');
  stockRotation.set(REST_ROT[0] + pitch, REST_ROT[1] + yaw, roll);
  stockPoint.copy(fixed ? stockPoly : stockStd).applyEuler(stockRotation);
  a.gunP.add(fixed ? restPoly : restStd).sub(stockPoint);
  a.gunP.y -= 0.032 * lift;
  a.gunP.z += 0.032 * draw;

  if (p >= out) {
    // The two meshes overlap in time. Cancel the wrist roll on the fall so gravity
    // still points down the screen while the rifle turns above it.
    const loose = P.fallingMag!;
    // Use clip time so faster reload modifiers keep the same overlap.
    const t = 0.42 * (p - out) / (seat - out);
    const fall = t * (0.12 + 4.905 * t);
    const free = inOut(seg(fall, 0.02, 0.105));
    const roll = a.gunR.z * free;
    loose.visible = fall < 0.45;
    loose.position.x -= fall * Math.sin(roll) + 0.27 * t * free;
    loose.position.y -= fall * Math.cos(roll);
    loose.rotation.set(-1.35 * t * free, 1.7 * t * free, -roll * 0.6);
    P.fallingRound!.visible = !fromEmpty;

    P.mag!.visible = p >= rise;
    P.magRound!.visible = true;
    moveMagazine(a, rise, seat, 0.108);
  }

  if (fromEmpty) {
    P.bolt!.position.z += (1 - outCubic(seg(p, 0.76, 0.81))) * BOLT_TRAVEL;
    P.boltCatch!.position.x += bump(p, 0.735, 0.795) * 0.0026;
    h.to('boltReleaseHold', inOut(seg(p, 0.57, 0.757)));
    h.shape(HANDS.open, hold(p, 0.56, 0.68, 0.773, 0.86));
    h.nudge.x -= 0.038 * hold(p, 0.56, 0.687, 0.695, 0.757);
  } else {
    h.shape(HANDS.open, hold(p, 0.665, 0.739, 0.746, 0.86));
  }
  const reach = inOut(seg(p, release, 0.945));
  h.to(gl ? 'glHold' : 'gripL', reach);
  // The higher empty-reload pose already clears the magazine on the way forward.
  const arc = 4 * reach * (1 - reach);
  h.nudge.x -= (fromEmpty ? 0.032 : 0.047) * arc;
  h.nudge.y -= (fromEmpty ? 0.018 : 0.035) * arc;
}

// Lift the index through the guard and curl the other three fingers around the raked front strap.
const firingGrip = HANDS.grip.slice();
firingGrip.set([0.33, 0.74, 0.55, -0.41], 4);
firingGrip.set([1.11, 1.4, 0.75, 0], 8);
firingGrip.set([1.12, 1.39, 0.74, 0], 12);
firingGrip.set([1.1, 1.06, 0.82, -0.03], 16);

export function gimletDef(kit: Kit): ViewDef {
  const { model, mods } = buildGimlet(kit);
  let raise = 0;
  return {
    id: 'gimlet',
    model,
    pos: [0.135, -0.13, -0.42],
    rot: REST_ROT,
    // ADS with no optic: the post through the aperture, level. An optic brings its own (`mods`).
    sight: [0, IRONS, POST], rear: [0, IRONS, 0.088], relief: 0.6,
    recoil: { back: 0.028, lift: 0.002, pitch: 0.011, yaw: 0.006, roll: 0.009, omega: 46, zeta: 0.58 },
    right: { socket: 'gripR', pose: firingGrip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.01,
    mods,
    irons: 'irons',
    launcherSight: leafSight,
    animate(a) {
      // Studio clones are dressed at rest and must leave the in-hand transition alone.
      if (a.dt > 0) raise = clamp(raise + (a.alt ? 1 : -1) * a.dt / 0.22);
      clip(a, a.mods ? inOut(raise) : 0);
    },
  };
}
