/**
 * The SPRIG: the plain polymer service pistol, a faithful copy of the Glock 17 (third generation frame) by the owner's order
 * (docs/proposals/sprig.md, section 6). Shape only: no logo, no maker's name, no markings, no glow lines. Its outline is traced
 * from a side photograph in millimetres (`mm`), built 1.18 times real size as the Rivet is. Origin at the top of the grip under
 * the slide; forward is -Z.
 *
 * A squared slide in black nitride with seven wide rear grooves cut into each flank, the ejection port on the right with the
 * barrel's steel hood in it, a one-piece polymer frame (rail with one cross slot, squared trigger guard, finger grooves, thumb
 * rests, stipple panels), a trigger with its safety blade, the slide stop, the takedown tabs and the magazine release.
 *
 * Every shot runs the slide its whole travel and home inside 40 ms; the barrel stays on the frame, tips and shows bare. An empty
 * magazine locks the slide open. The empty reload ends with the left hand pinching the slide's tail from behind, tugging it and
 * letting it fly (never the slide stop: owner). With the Auto Sear in full auto (`Anim.frenzy`) the gun and both hands thrash: shoves, pitch and yaw, never roll.
 *
 * Mods (weapons/mods.ts): 33-round magazine, suppressor, compensator (both on the barrel, so they stay still while the slide
 * runs), reflex sight, rail laser, weapon light, flared magwell, the riot shield, the three ammunition bands, and the Auto Sear:
 * a bare steel block in place of the slide's rear cover plate.
 */
import { packPose } from '../arms';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { circle, poly, rect, type P2, type V2 } from '../kit/shapes';
import { screwX } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { round } from './common';
import { TORCH, weaponLight } from './light';
import { OPTIC_GLOWS, openReflex } from './optics';
import { animateRiotShield, attachRiotShieldHand, buildRiotShield } from './shield';

/** Model metres per real millimetre: 1.18 times life size, the Rivet's scale. */
const K = 0.00118;
/** The slide's rear face, its front face, its top and its underside (the top of the frame). */
const REAR = 0.088;
const FRONT = REAR - 186 * K;
const TOP = 0.0445;
const RAIL = 0.02;
/** Half widths: the slide, the frame over the trigger, the grip. */
const HW = 0.015;
const FW = 0.0158;
const GW = 0.018;
const BORE = 0.0318;
const MUZZLE = FRONT - 0.0035;
/** The chamfer along the slide's top edges, and how deep the grooves and the flank plates stand off the slide's core. */
const CH = 0.003;
const T = 0.001;
const W = HW - T;
/** The ejection port: its front and rear along the slide, how far down the right flank it is cut, how far across the top. */
const PORT_F = -0.0352;
const PORT_R = -0.0016;
const PORT_Y = 0.0322;
const PORT_X = -0.0086;
/** The rear grooves: seven of them between these two lines. */
const SERR_0 = 0.0379;
const SERR_1 = 0.0771;
const GROOVE = 0.0029;
const RIB = 0.00315;
/** Sights: the tops of both, the white dot's height, the front post's rear face, the rear blade's rear face. */
const SIGHT_TOP = TOP + 0.0046;
const DOT_Y = TOP + 0.0028;
const POST_Z = -0.115;
const NOTCH_Z = 0.0818;
/** The dust cover: where it starts behind the slide's nose, where the wider frame begins, its underside. */
const DUST_F = FRONT + 0.0006;
const DUST_R = -0.07;
const DUST_BOT = 0.0006;
/** The magazine follows the grip's rake: 0.4 back for every 1 down (21.8 degrees). */
const RAKE = 0.4;
const RAKE_Y = -0.9285;
const RAKE_Z = 0.3714;
const MAG_PIVOT = [0, -0.05, 0.045] as const;
/** The 17-round floor plate's underside, and the 33-round stick magazine's exposed shaft length along the rake. */
const FLOOR = -0.1136;
const EXT_LEN = 0.129;
const EXT_PLATE_H = 0.0064;
const COMP_LEN = 0.036;
const CAN_LEN = 0.16;
const RMR_Z = 0.052;
const BARREL_PIVOT = [0, BORE, -0.095] as const;

/** Slide travel, where it locks, and the timing of one stroke, seconds after the shot (docs/proposals/sprig.md, section 6). */
export const SPRIG_VIEW = {
  travel: 0.052,
  lock: 0.047,
  /** Full travel by `back`, held to `hang`, home by `home`; in full auto the return runs to `homeAuto` and stops `floor` short. */
  back: 0.01,
  hang: 0.014,
  home: 0.04,
  homeAuto: 0.048,
  floor: 0.15,
  /** Full auto: the slide closes this long after the last round. */
  rest: 0.06,
  /** The seconds between rounds in full auto, for the wrists' lag behind the gun. */
  interval: 0.05,
} as const;

/**
 * The reload from empty, as fractions of it, timed to the owner's recordings (docs/proposals/sprig.md, section 2.6): the release
 * click at 0.03, the magazine meets the well at 0.40 and seats at 0.50, the left hand closes on the rear grooves at 0.69, pulls
 * from 0.74, has the slide on its stop at 0.764 and lets go, and the slide runs forward from 0.776 and slams home at 0.80.
 */
const EMPTY = {
  press: 0.03, drop0: 0.07, drop1: 0.22, bring0: 0.22, bring1: 0.4, seat: 0.5,
  reach0: 0.55, grab: 0.69, pull0: 0.74, stop: 0.764, release: 0.765, run0: 0.776, home: 0.8,
} as const;
/** The reload with a round in the chamber: the magazine swap alone. Sounds: release 0.035, out 0.08, insert 0.50, seated 0.63. */
const SWAP = { press: 0.035, drop0: 0.08, drop1: 0.26, bring0: 0.27, bring1: 0.5, seat: 0.63 } as const;

/**
 * Where the gun is held for the rack, added to its rest: up in front of the chest, close, the muzzle high and turned to the
 * left, so the eye looks down the slide's top and left flank and the whole of its run is in view above the hand at its tail.
 * Pitch and yaw only.
 */
const RACK = { pitch: 0.16, yaw: 0.62, x: -0.105, y: 0.062, z: 0.07 } as const;
/** The way the gun points in that pose, as the eye sees it: across, up, away. The tug and the slam run along it. */
const RACK_AIM = (() => {
  const pitch = 0.02 + RACK.pitch;
  const yaw = 0.06 + RACK.yaw;
  return [-Math.sin(yaw), Math.cos(yaw) * Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)] as const;
})();
/** The left hand on its way to the slide's tail: thumb wide, the first finger out, the rest loose. */
const REACH = packPose({
  thumb: [0.05, -0.12, 0.1, 0.1], index: [0.12, 0.35, 0.25, 0.04], middle: [0.5, 0.7, 0.45, 0], ring: [0.7, 0.9, 0.55, -0.02], pinky: [0.8, 0.95, 0.6, -0.04],
});
/** The pinch: the first finger laid along the left grooves and hooked, the thumb shut on the right ones, the rest a fist. */
const PINCH = packPose({
  thumb: [-0.18, 0, 0.05, 0.5], index: [0.1, 0.9, 0.6, 0], middle: [1.05, 1.3, 0.85, 0], ring: [1.2, 1.4, 0.9, 0], pinky: [1.25, 1.4, 0.9, -0.02],
});
/** Let go: every finger thrown open. */
const SPRUNG = packPose({
  thumb: [0, -0.3, 0, 0], index: [-0.05, 0.08, 0.05, 0.1], middle: [0.02, 0.12, 0.08, 0.02], ring: [0.08, 0.16, 0.1, -0.06], pinky: [0.14, 0.2, 0.12, -0.14],
});

/** Left-hand grip wrapped around the 33-round stick magazine's lower shaft during reload. */
const EXT_MAG_GRIP = packPose({
  thumb: [0.65, 0.35, 0.28, 0.22], index: [0.82, 1.05, 0.62, 0.02], middle: [0.88, 1.12, 0.66, 0], ring: [0.92, 1.15, 0.68, -0.02], pinky: [0.96, 1.15, 0.7, -0.04],
});

/** Three finishes that read apart: matte polymer, a near-black satin nitride with a cold sheen, and plain steel. */
const POLYMER: Finish = { color: 0x1b1c1f, rough: 0.74, metal: 0.02, wear: 0 };
/** Smoother, slightly satin dark charcoal polymer for the factory 33-round stick magazine tube. */
const MAG_POLYMER: Finish = { color: 0x22252a, rough: 0.42, metal: 0.06, wear: 0.02 };
const POLYMER_TEXTURE: Finish = { color: 0x17181a, rough: 0.92, metal: 0, wear: 0, kind: Kind.stipple };
const NITRIDE: Finish = { color: 0x23262b, rough: 0.33, metal: 0.86, wear: 0.03, kind: Kind.satin };
const STEEL: Finish = { color: 0x9ea4ac, rough: 0.3, metal: 1, wear: 0.05, kind: Kind.brushed };
const BARREL: Finish = { color: 0x3a3d43, rough: 0.28, metal: 1, wear: 0.08, kind: Kind.brushed };
const CONTROL: Finish = { color: 0x2c2f34, rough: 0.42, metal: 0.8, wear: 0.12 };
const CAN: Finish = { color: 0x141518, rough: 0.56, metal: 0.55, wear: 0.06 };
const COMP_BLOCK: Finish = { color: 0x30343a, rough: 0.36, metal: 0.88, wear: 0.12, kind: Kind.satin };
const WELL: Finish = { color: 0x4a4e55, rough: 0.38, metal: 0.9, wear: 0.15, kind: Kind.brushed };
const AMMO_AP: Finish = { color: 0x4b93bf, rough: 0.28, metal: 0.92, wear: 0.1 };
const AMMO_HP: Finish = { color: 0xc2462d, rough: 0.3, metal: 0.85, wear: 0.12 };
const AMMO_PLUSP: Finish = { color: 0xcfaa46, rough: 0.24, metal: 0.96, wear: 0.08 };

/** A point of the side view in real millimetres: back from the slide's rear face, down from its top. `r` rounds the corner. */
const mm = (back: number, down: number, r?: number): P2 => [REAR + back * K, TOP - down * K, r === undefined ? undefined : r * K];
/** The front strap's line: where it is, in millimetres back, at `down`. */
const strap = (down: number): number => -62.2 + (down - 68) * RAKE;
/** The back strap, millimetres back at each height, read off the photograph. */
const BACK_STRAP: readonly (readonly [number, number])[] = [
  [-10.6, 38.5], [-12.6, 45.4], [-11.5, 52.2], [-9.4, 59.1], [-6.9, 66], [-3.3, 72.9], [0.7, 79.8], [5.2, 86.7],
  [9.4, 93.6], [13.1, 100.5], [16, 107.4], [18.2, 114.2],
];
/** Where the back strap is, millimetres back, at `down`. */
function backStrap(down: number): number {
  for (let i = 1; i < BACK_STRAP.length; i++) {
    const a = BACK_STRAP[i - 1]!;
    const b = BACK_STRAP[i]!;
    if (down <= b[1]) return a[0] + ((b[0] - a[0]) * (down - a[1])) / (b[1] - a[1]);
  }
  return 18.4;
}

/** The slide's section seen from behind, its flanks shaved by `T` (the flank plates and the ribs between the grooves fill them). */
function core(inset = 0): V2[] {
  const w = W - inset;
  const top = TOP - inset;
  const low = RAIL + inset;
  return [
    [-w + 0.0008, low], [w - 0.0008, low], [w, low + 0.0008], [w, TOP - CH + T], [HW - CH - inset, top],
    [-(HW - CH - inset), top], [-w, TOP - CH + T], [-w, low + 0.0008],
  ];
}

function slide(m: Mesher): ModLook {
  let dotLook!: ModLook;
  m.part('slide', [0, 0, 0], () => {
    const bore = circle(0, BORE, 0.0089, 20);
    m.use(NITRIDE);
    // The nose, from the muzzle face to the port. Open at the port's end, where a plate just inside it is the port's front wall,
    // so the top runs on into the next section with no seam.
    m.at([0, 0, (FRONT + PORT_F) / 2], null, () => m.front(core(), PORT_F - FRONT, { bevel: 0.0012, holes: [bore], capFront: false }));
    m.at([0, 0, PORT_F - 0.0004], null, () => m.front(core(0.0002), 0.0006, { bevel: 0, holes: [bore] }));
    // The spring housing under the nose, which rides in the dust cover's channel, and the guide rod's end in it.
    m.at([0, 0, FRONT + 0.0046], null, () => m.front(rect(-0.0113, 0.0072, 0.0113, RAIL + 0.0006, 0.0014), 0.009, {
      bevel: 0.0008, holes: [circle(0, 0.0128, 0.0034, 12)],
    }));
    m.use(CONTROL);
    m.at([0, 0.0128, FRONT + 0.0012], null, () => m.cyl(0.0032, 0.002, 12, 0.0004));

    // The port: the roof cut away from the hood's left edge to the right flank, and the right flank down to the bore line.
    m.use(NITRIDE);
    const wall = 0.003;
    m.at([0, 0, (PORT_F + PORT_R) / 2], null, () => {
      m.front([
        [-W + 0.0008, RAIL], [-W + wall, RAIL], [-W + wall, TOP - 0.0034], [PORT_X, TOP - 0.0034], [PORT_X, TOP],
        [-(HW - CH), TOP], [-W, TOP - CH + T], [-W, RAIL + 0.0008],
      ], PORT_R - PORT_F, { bevel: 0 });
      m.front([[W - wall, RAIL], [W - 0.0008, RAIL], [W, RAIL + 0.0008], [W, PORT_Y], [W - wall, PORT_Y]], PORT_R - PORT_F, { bevel: 0 });
    });

    // Behind the port, to the rear face. Open at the breech, where the breech face is its own plate.
    m.at([0, 0, (PORT_R + REAR) / 2], null, () => m.front(core(), REAR - PORT_R, { bevel: 0.0009, capBack: false }));
    m.use(CONTROL);
    m.at([0, 0, PORT_R + 0.0004], null, () => m.front(core(0.0002), 0.0006, { bevel: 0 }));
    m.use(F.black);
    m.at([0, BORE, PORT_R - 0.0001], null, () => m.cyl(0.0011, 0.0004, 8, 0));

    // The flanks: a plate each side from the nose to the grooves and one behind them, standing `T` proud of the core with its
    // top edge bevelled into the slide's chamfer. The right plate is cut for the port. Between them the ribs that are left
    // between the seven grooves: the grooves are real, their floor the core.
    const d = 0.0026;
    const y0 = RAIL + 0.0034;
    const y1 = TOP - CH + T;
    const x = HW - d / 2;
    m.use(NITRIDE);
    m.at([x, 0, 0], null, () => m.side(poly([
      [FRONT + 0.0003, y0, 0], [SERR_0, y0, 0], [SERR_0, y1, 0], [PORT_R, y1, 0], [PORT_R, PORT_Y, 0.0018],
      [PORT_F, PORT_Y, 0.0018], [PORT_F, y1, 0], [FRONT + 0.0003, y1, 0],
    ], 0), d, { bevel: T, capBack: false }));
    m.reflected(() => m.at([x, 0, 0], null, () => m.side(rect(FRONT + 0.0003, y0, SERR_0, y1, 0), d, { bevel: T, capBack: false })));
    m.mirror(() => {
      m.at([x, 0, 0], null, () => m.side(rect(SERR_1, y0, REAR - 0.0003, y1, 0), d, { bevel: T, capBack: false }));
      for (let i = 0; i < 6; i++) {
        const z = SERR_0 + GROOVE + i * (GROOVE + RIB);
        m.at([x, 0, 0], null, () => m.side(rect(z, y0, z + RIB, y1 - 0.0005, 0), d, { bevel: 0.0005, capBack: false }));
      }
    });

    // The extractor: a bar let into the right flank behind the port, its claw at the port's edge.
    m.use(CONTROL);
    m.at([HW + 0.0001, 0.0336, PORT_R + 0.0105], null, () => m.box(0.0012, 0.0034, 0.021, 0.0004));
    m.use(F.black);
    m.at([HW + 0.0002, 0.0336, PORT_R + 0.0212], null, () => m.box(0.0012, 0.0036, 0.0006, 0));

    // Front sight: a low ramped post, a white dot on its rear face.
    m.use(POLYMER);
    m.side(poly([
      [POST_Z, TOP - 0.0005, 0], [POST_Z, SIGHT_TOP, 0.0003], [POST_Z - 0.0034, SIGHT_TOP, 0.0005],
      [POST_Z - 0.0118, TOP + 0.0006, 0.0005], [POST_Z - 0.0118, TOP - 0.0005, 0],
    ], 0), 0.0046, { bevel: 0.0004 });
    m.glow('sights', () => m.at([0, DOT_Y, POST_Z + 0.0001], null, () => m.cyl(0.0013, 0.0004, 12, 0)));

    // Rear sight: a wide blade with a square notch outlined in white.
    m.use(POLYMER);
    m.at([0, 0, NOTCH_Z - 0.005], null, () => m.front(poly([
      [-0.0105, TOP - 0.0005, 0], [0.0105, TOP - 0.0005, 0], [0.0105, TOP + 0.003, 0.0006], [0.0091, SIGHT_TOP, 0.0005],
      [0.0023, SIGHT_TOP, 0.0002], [0.0023, TOP + 0.0012, 0.0002], [-0.0023, TOP + 0.0012, 0.0002], [-0.0023, SIGHT_TOP, 0.0002],
      [-0.0091, SIGHT_TOP, 0.0005], [-0.0105, TOP + 0.003, 0.0006],
    ], 0), 0.01, { bevel: 0.0005 }));
    m.glow('sights', () => {
      m.mirror(() => m.at([0.003, TOP + 0.0025, NOTCH_Z + 0.0001], null, () => m.box(0.0006, 0.0034, 0.0003, 0)));
      m.at([0, TOP + 0.0008, NOTCH_Z + 0.0001], null, () => m.box(0.0066, 0.0006, 0.0003, 0));
    });

    // The rear cover plate, a flat polymer plate over the lower two thirds of the rear face. The Auto Sear takes its place.
    m.part('coverPlate', [0, 0, REAR], () => {
      m.use(POLYMER);
      m.at([0, 0, 0.0002], null, () => m.front(poly([
        [-0.0078, RAIL + 0.001, 0.0008], [0.0078, RAIL + 0.001, 0.0008], [0.0078, RAIL + 0.0172, 0.0022], [-0.0078, RAIL + 0.0172, 0.0022],
      ], 0), 0.0012, { bevel: 0.0005 }));
    });

    // The Auto Sear (`sprigSear`): a machined steel block standing 12 mm proud of the rear face, a selector pin across it with a
    // slotted knob on the left. Bare steel against the black slide.
    m.part('sear', [0, 0, REAR], () => {
      m.use(STEEL);
      m.at([0, 0, 0.006], null, () => m.front(poly([
        [-0.0088, RAIL + 0.0008, 0.0012], [0.0088, RAIL + 0.0008, 0.0012], [0.0088, RAIL + 0.0142, 0.001],
        [0.0066, RAIL + 0.0182, 0.0012], [-0.0066, RAIL + 0.0182, 0.0012], [-0.0088, RAIL + 0.0142, 0.001],
      ], 0), 0.012, { bevel: 0.0011 }));
      m.at([0, RAIL + 0.0098, 0.0066], [0, Math.PI / 2, 0], () => m.cyl(0.0023, 0.0212, 12, 0.0004));
      m.at([-0.0108, RAIL + 0.0098, 0.0066], [0, Math.PI / 2, 0], () => m.cyl(0.0039, 0.0024, 14, 0.0006));
      m.use(F.black);
      m.at([-0.0121, RAIL + 0.0098, 0.0066], [0.5, 0, 0], () => m.box(0.0006, 0.0011, 0.0064, 0));
      m.at([0, RAIL + 0.0046, 0.0121], null, () => m.cyl(0.0014, 0.0005, 8, 0));
    });

    // The reflex sight (`sprigDot`), let into the slide ahead of the rear sight: it rides the slide.
    dotLook = openReflex(m, [0, TOP - 0.0003, RMR_Z], { name: 'dot', scale: 0.9, relief: 0.17, finish: POLYMER, accent: NITRIDE });
  });
  return dotLook;
}

function barrel(m: Mesher): void {
  m.part('barrel', BARREL_PIVOT, () => m.at([0, -BORE, -BARREL_PIVOT[2]], null, () => {
    m.at([0, BORE, 0], null, () => {
      m.use(BARREL);
      m.lathe([[0.0086, -0.036, 0], [0.0086, MUZZLE + 0.0012], [0.0077, MUZZLE], [0.0054, MUZZLE, 0]], 20);
      m.use(F.black);
      m.lathe([[0.0054, MUZZLE + 0.0003, 0], [0.005, MUZZLE + 0.02, 0], [0, MUZZLE + 0.021, 0]], 12);
    });
    // The chamber: a squared block under the slide's roof, and on it the hood that fills the port, in plain steel.
    m.use(BARREL);
    m.at([0, 0, (-0.04 + PORT_R - 0.0003) / 2], null, () => m.front(rect(-0.0098, RAIL + 0.0036, 0.0098, TOP - 0.0038, 0.002), 0.04 + PORT_R - 0.0003, { bevel: 0.0008 }));
    m.use(STEEL);
    m.at([0, 0, (PORT_F - 0.0012 + PORT_R - 0.0003) / 2], null, () => m.front(rect(-0.0082, BORE + 0.003, 0.0082, TOP - 0.0003, 0.0012), PORT_R - PORT_F + 0.0009, { bevel: 0.0006 }));
    // The witness cut at the back of the hood.
    m.use(F.black);
    m.at([0, TOP - 0.0003, PORT_R - 0.0016], null, () => m.box(0.0028, 0.0008, 0.0026, 0));
    compensator(m);
    suppressor(m);
  }));
}

/**
 * The compensator (`sprigComp`): a ported block of the slide's own section on the barrel's end, two ports through its top. It is
 * the barrel's, so it stays still while the slide runs behind it.
 */
function compensator(m: Mesher): void {
  m.part('comp', [0, BORE, FRONT - 0.0008], () => m.at([0, -BORE, 0], null, () => {
    const full: V2[] = [
      [-HW + 0.0012, RAIL], [HW - 0.0012, RAIL], [HW, RAIL + 0.0012], [HW, TOP - CH], [HW - CH, TOP], [-(HW - CH), TOP], [-HW, TOP - CH], [-HW, RAIL + 0.0012],
    ];
    const cradle: V2[] = [
      [-HW + 0.0012, RAIL], [HW - 0.0012, RAIL], [HW, RAIL + 0.0012], [HW, TOP - 0.0085], [HW - 0.0024, TOP - 0.0085], [HW - 0.0024, RAIL + 0.004],
      [-HW + 0.0024, RAIL + 0.004], [-HW + 0.0024, TOP - 0.0085], [-HW, TOP - 0.0085], [-HW, RAIL + 0.0012],
    ];
    const hole = circle(0, BORE, 0.0079, 16);
    m.use(COMP_BLOCK);
    let z = 0;
    for (const [len, solid] of [[0.006, true], [0.01, false], [0.004, true], [0.01, false], [0.006, true]] as const) {
      const at = z - len / 2;
      m.at([0, 0, at], null, () => m.front(solid ? full : cradle, len + (solid ? 0 : 0.0004), solid ? { bevel: 0.0009, holes: [hole] } : { bevel: 0 }));
      z -= len;
    }
    // The barrel run on through it, dark in the ports, and a plain crown at its face.
    m.use(BARREL);
    m.at([0, BORE, 0], null, () => m.lathe([[0.0074, 0.001, 0], [0.0074, -COMP_LEN + 0.0006], [0.0068, -COMP_LEN - 0.0006], [0.0054, -COMP_LEN - 0.0006, 0]], 16));
    m.use(F.black);
    m.at([0, BORE, 0], null, () => m.lathe([[0.0054, -COMP_LEN - 0.0003, 0], [0.005, -COMP_LEN + 0.02, 0], [0, -COMP_LEN + 0.021, 0]], 10));
    m.mirror(() => {
      for (const zc of [-0.011, -0.025]) m.at([HW + 0.0001, RAIL + 0.0125, zc], null, () => m.box(0.0006, 0.0052, 0.0064, 0));
    });
  }));
}

/** The suppressor (`sprigCan`): a plain black tube on a threaded stub of barrel, its top under the sight line. */
function suppressor(m: Mesher): void {
  m.part('can', [0, BORE, MUZZLE], () => {
    const r = 0.0158;
    m.use(BARREL);
    m.lathe([[0.0077, 0.001, 0], [0.0077, -0.011, 0]], 16);
    m.use(CAN);
    m.lathe([
      [0.0077, -0.0062, 0], [0.0118, -0.0062], [0.0118, -0.0105], [r, -0.0135], [r, -CAN_LEN + 0.0018], [r - 0.0018, -CAN_LEN],
      [0.0056, -CAN_LEN, 0],
    ], 26);
    m.use(F.black);
    m.lathe([[0.0056, -CAN_LEN + 0.0003, 0], [0.0052, -CAN_LEN + 0.024, 0], [0, -CAN_LEN + 0.025, 0]], 12);
    // Two fine lines round the tube where its ends screw on: all the detail a plain tube has.
    for (const z of [-0.031, -CAN_LEN + 0.016]) m.at([0, 0, z], null, () => m.lathe([[r + 0.0001, 0.0004, 0], [r + 0.0001, -0.0004, 0]], 26));
  });
}

/** The dust cover's section, seen from behind: a channel open at the top for the spring housing, a rail groove down each flank. */
function dustSection(bottom: number): V2[] {
  const h = HW;
  const top = RAIL - 0.0003;
  const half: [number, number][] = [
    [h - 0.002, bottom], [h, bottom + 0.002], [h, 0.0058], [h - 0.0012, 0.0064], [h - 0.0012, 0.0084], [h, 0.009],
    [h, top - 0.0008], [h - 0.0008, top], [0.012, top], [0.012, 0.0046],
  ];
  return [...half, ...half.map(([px, py]) => [-px, py] as [number, number]).reverse()];
}

/** The whole frame's outline in side view (millimetres): dust cover's end, beavertail, back strap, heel, toe, front strap. */
function frameOutline(): V2[] {
  return poly([
    mm(-134, 20.95, 1), mm(1.4, 20.95, 1.4), mm(3.9, 24.6, 2), mm(3.5, 29.6, 2), mm(-5, 33.6, 6),
    mm(-10.6, 38.5, 9), mm(-12.6, 45.4, 22), mm(-11.5, 52.2, 30), mm(-9.4, 59.1, 30), mm(-6.9, 66, 30), mm(-3.3, 72.9, 30),
    mm(0.7, 79.8, 30), mm(5.2, 86.7, 30), mm(9.4, 93.6, 30), mm(13.1, 100.5, 30), mm(16, 107.4, 30), mm(18.2, 114.2, 14),
    mm(18.4, 121, 9), mm(14.2, 126.6, 6), mm(-37.6, 126.6, 2.4), mm(-40.2, 123, 3),
    // The front strap: three finger grooves, a rounded ridge between each pair.
    mm(strap(115.5), 115.5, 6), mm(strap(107.5), 107.5, 4), mm(strap(103) - 2.2, 103, 2.6), mm(strap(98.5), 98.5, 4), mm(strap(91), 91, 4),
    mm(strap(86) - 2.2, 86, 2.6), mm(strap(81.5), 81.5, 4), mm(strap(73), 73, 6), mm(strap(68), 68, 3),
    // Up behind the trigger, forward along the underside, out to the dust cover.
    mm(-66.4, 63, 4), mm(-68.4, 46, 3), mm(-72.5, 41.4, 4), mm(-108, 41.3, 3), mm(-119.5, 39.4, 5), mm(-134, 38.8, 2),
  ], 0.0012, 3);
}

function frame(m: Mesher): void {
  m.use(POLYMER);
  // The dust cover: three lengths of the channel, the middle one shallower, which is the rail's cross slot.
  const slot0 = FRONT + 0.027;
  const slot1 = FRONT + 0.0335;
  const lip = DUST_F + 0.004;
  m.at([0, 0, (DUST_F + lip) / 2], null, () => m.front(dustSection(DUST_BOT), lip - DUST_F, { bevel: 0.0007, capFront: false }));
  for (const [a, b, bottom] of [[lip, slot0, DUST_BOT], [slot0, slot1, DUST_BOT + 0.0022], [slot1, DUST_R + 0.001, DUST_BOT]] as const) {
    m.at([0, 0, (a + b) / 2], null, () => m.front(dustSection(bottom), b - a, { bevel: 0, capFront: bottom === DUST_BOT, capBack: bottom === DUST_BOT }));
  }
  // Inside the channel under the barrel: the recoil spring on its guide rod, seen from above when the slide is back.
  m.use(F.black);
  m.at([0, 0.0048, (DUST_F + DUST_R) / 2], null, () => m.box(0.0238, 0.0006, DUST_R - DUST_F, 0));
  m.use(CONTROL);
  m.at([0, 0.0128, -0.085], null, () => m.cyl(0.0024, 0.09, 8, 0.0003));
  m.use(STEEL);
  for (let i = 0; i < 12; i++) m.at([0, 0.0128, -0.047 - i * 0.0068], null, () => m.cyl(0.0033, 0.0016, 10, 0.0004));

  // The frame behind the dust cover, one piece with the grip, and the grip's own thicker body from the thumb rests down.
  m.use(POLYMER);
  const lanyard = circle(REAR + 9.6 * K, TOP - 119.6 * K, 2 * K, 12);
  m.side(frameOutline(), FW * 2, { bevel: 0.0018, smooth: 50, holes: [lanyard] });
  m.side(poly([
    // The thumb rest's lower rim, front to back, then the back strap, heel, toe and front strap of the frame's own outline.
    mm(strap(68), 67, 3), mm(-52, 62.6, 16), mm(-34, 60.8, 30), mm(-8.6, 62.4, 4),
    mm(-6.9, 66, 30), mm(-3.3, 72.9, 30), mm(0.7, 79.8, 30), mm(5.2, 86.7, 30), mm(9.4, 93.6, 30), mm(13.1, 100.5, 30),
    mm(16, 107.4, 30), mm(18.2, 114.2, 14), mm(18.4, 121, 9), mm(14.2, 126.6, 6), mm(-37.6, 126.6, 2.4), mm(-40.2, 123, 3),
    mm(strap(115.5), 115.5, 6), mm(strap(107.5), 107.5, 4), mm(strap(103) - 2.2, 103, 2.6), mm(strap(98.5), 98.5, 4), mm(strap(91), 91, 4),
    mm(strap(86) - 2.2, 86, 2.6), mm(strap(81.5), 81.5, 4), mm(strap(73), 73, 6),
  ], 0.0012, 3), GW * 2, { bevel: 0.0036, smooth: 50, holes: [lanyard] });

  // Stipple panels on both sides of the grip.
  m.use(POLYMER_TEXTURE);
  const panel = poly([
    mm(strap(72) + 6.5, 72, 3), mm(-9, 68.5, 3), mm(backStrap(114) - 7.5, 114, 4), mm(backStrap(121) - 9, 121.5, 3),
    mm(strap(121.5) + 7, 121.5, 3),
  ], 0.002, 3);
  m.mirror(() => m.at([GW + 0.0001, 0, 0], null, () => m.side(panel, 0.0012, { bevel: 0.0005, capBack: false })));
  // Ribs across the back strap and in each finger groove of the front strap.
  const ribAt = (back: number, down: number, lean: number, wide: number) =>
    m.at([0, TOP - down * K, REAR + back * K], [lean, 0, 0], () => m.box(wide, 0.0013, 0.0016, 0.0004));
  for (let down = 70; down <= 112; down += 4.2) ribAt(backStrap(down) - 0.35, down, 0.5, 0.0215);
  for (const down of [75, 78.2, 81.4, 92.2, 95.4, 98.6, 109, 112.2, 115.4, 118.6]) ribAt(strap(down) + 0.3, down, -0.38, 0.0225);

  // The trigger guard: squared, flat underneath, a slight hook at its front foot, ribs across its front face.
  m.use(POLYMER);
  m.side(poly([
    mm(-117.8, 36, 0), mm(-117.8, 58, 12), mm(-119.9, 66.4, 1.6), mm(-117.4, 70, 2.2), mm(-84, 70.2, 14), mm(-71, 67.2, 10),
    mm(-60, 67, 0), mm(-60, 36, 0),
  ], 0), 0.0195, {
    bevel: 0.0022, smooth: 50,
    holes: [poly([mm(-113.3, 40.4, 7.5), mm(-68, 40.4, 0), mm(-67.2, 61, 4), mm(-77, 64, 8), mm(-110.6, 63.9, 5)], 0, 4)],
  });
  for (let i = 0; i < 5; i++) m.at([0, TOP - (47 + i * 2.7) * K, REAR - 117.9 * K], null, () => m.box(0.0142, 0.0011, 0.0012, 0.0003));

  // The lower rim of the thumb rests, a thin raised line each side over the grip.
  m.mirror(() => m.at([FW + 0.0002, 0, 0], null, () => m.side(poly([
    mm(-53, 60.2, 0.6), mm(-34, 58.6, 30), mm(-11, 60.4, 0.6), mm(-11, 62.3, 0.6), mm(-34, 60.5, 30), mm(-53, 62.1, 0.6),
  ], 0), 0.0022, { bevel: 0.0007, capBack: false })));
  // The moulded ledge under the slide stop.
  m.at([-FW - 0.0002, 0, 0], null, () => m.side(poly([mm(-66, 31.4, 1), mm(-43.4, 30.6, 1.4), mm(-42.8, 34.6, 1.6), mm(-66, 35.2, 1)], 0), 0.0026, { bevel: 0.0009 }));

  // Pins through the frame: the trigger pin, the locking block pin over it, and the trigger housing pin in the grip.
  m.mirror(() => {
    for (const [back, down, r] of [[-83, 32.8, 1.7], [-82.4, 26.6, 1.3], [-17.8, 50, 1.5]] as const) {
      m.use(CONTROL);
      m.at([FW + 0.0001, TOP - down * K, REAR + back * K], [0, Math.PI / 2, 0], () => m.cyl(r * K, 0.0006, 10, 0.0002));
    }
  });

  // What the open port shows when the slide is back: the dark mouth of the magazine well and a glimpse of the trigger bar.
  m.use(F.black);
  m.at([0, RAIL - 0.0001, 0.0215], null, () => m.box(0.0212, 0.0006, 0.05, 0));
  m.use(STEEL);
  m.at([0.0118, RAIL + 0.0003, 0.03], null, () => m.box(0.0018, 0.0008, 0.034, 0.0002));
  // The round waiting at the top of the magazine, seen through the port while the slide is back.
  m.part('feedRound', [0, RAIL + 0.0046, 0.0345], () => round(m, 0.0054, 0.0224, 0.0125));
}

function controls(m: Mesher): void {
  // The slide stop: a small flat steel lever on the left above the grip, three grooves across it.
  m.part('slideStop', [-FW - 0.0009, TOP - 26.4 * K, REAR - 53 * K], () => m.at([FW + 0.0009, -(TOP - 26.4 * K), -(REAR - 53 * K)], null, () => {
    m.use(CONTROL);
    m.at([-FW - 0.0008, 0, 0], null, () => m.side(poly([mm(-62.4, 22.9, 0.8), mm(-47.4, 22.7, 2.6), mm(-45.4, 26.4, 2.4), mm(-46.2, 29.9, 1), mm(-62.4, 30.2, 0.8)], 0), 0.002, { bevel: 0.0006 }));
    m.use(F.black);
    for (const down of [24.6, 26.4, 28.2]) m.at([-FW - 0.0018, TOP - down * K, REAR - 54.6 * K], null, () => m.box(0.0004, 0.0005, 0.0125, 0));
  }));

  // The takedown tabs: a small slanted bar each side over the trigger, in a dark slot.
  m.part('takedown', [0, TOP - 28.8 * K, REAR - 100.4 * K], () => {
    m.mirror(() => m.at([FW, 0, 0], [-0.46, 0, 0], () => {
      m.use(F.black);
      m.at([0.0001, 0, 0], null, () => m.box(0.0006, 0.0128, 0.0046, 0));
      m.use(POLYMER);
      m.at([0.0006, 0.0008, 0], null, () => m.box(0.0016, 0.0086, 0.003, 0.0005));
      m.use(F.black);
      for (const y of [-0.0012, 0.0008, 0.0028]) m.at([0.0015, y, 0], null, () => m.box(0.0003, 0.0005, 0.0026, 0));
    }));
  });

  // The magazine release: a ribbed rectangular button behind the guard on the left.
  m.part('magRelease', [-FW - 0.0008, TOP - 59.2 * K, REAR - 59.3 * K], () => m.at([0, 0, 0], [-0.38, 0, 0], () => {
    m.use(POLYMER);
    m.box(0.0024, 0.0106, 0.0078, 0.0006);
    m.use(F.black);
    for (const z of [-0.0024, -0.0008, 0.0008, 0.0024]) m.at([-0.0012, 0, z], null, () => m.box(0.0004, 0.0092, 0.0005, 0));
  }));

  // The trigger: a wide curved blade. Its safety blade stands proud in the middle and presses flush as the trigger comes back.
  const pivot = [0, TOP - 41 * K, REAR - 73 * K] as const;
  m.part('trigger', pivot, () => m.at([0, -pivot[1], -pivot[2]], null, () => {
    m.use(POLYMER);
    m.side(poly([
      mm(-80.6, 38, 1), mm(-70, 38, 1), mm(-70.1, 47.3, 5), mm(-73.6, 56, 9), mm(-76.3, 62.2, 1.2), mm(-80.4, 63.1, 1.4),
      mm(-79.2, 55.5, 12), mm(-79.8, 48.5, 12), mm(-81.6, 43.2, 5),
    ], 0, 4), 0.0094, { bevel: 0.0013, smooth: 50 });
    const blade = [0, TOP - 46 * K, REAR - 81.4 * K] as const;
    m.part('triggerBlade', blade, () => m.at([0, -blade[1], -blade[2]], null, () => {
      m.use(CONTROL);
      m.side(poly([mm(-83, 46.2, 0.5), mm(-80.8, 53.5, 8), mm(-81.6, 62, 0.6), mm(-79.6, 62, 0), mm(-78.9, 53.5, 0), mm(-80.6, 46.2, 0)], 0), 0.0028, { bevel: 0.0005 });
    }));
  }));
}

/** Where the magazine's front wall is, in the gun's frame, at height `y`: parallel to the front strap, 4 mm inside it. */
const magFront = (y: number): number => 0.0043 - RAKE * y;
const MAG_DEPTH = 0.0405;

function floorPlate(m: Mesher, drop: number): void {
  const y = FLOOR - drop;
  const z = RAKE * drop;
  m.use(POLYMER);
  m.side(poly([
    [0.0405 + z, y + 0.0086, 0.0012], [0.0935 + z, y + 0.0086, 0.0012], [0.0946 + z, y + 0.0032, 0.002], [0.0915 + z, y, 0.0022],
    [0.0425 + z, y, 0.0022], [0.0394 + z, y + 0.0036, 0.002],
  ], 0), 0.03, { bevel: 0.0013 });
  m.use(F.black);
  m.mirror(() => m.at([0.0151, y + 0.0052, 0.067 + z], null, () => m.box(0.0003, 0.0005, 0.046, 0)));
}

function magazine(m: Mesher): void {
  m.part('mag', MAG_PIVOT, () => m.at([0, -MAG_PIVOT[1], -MAG_PIVOT[2]], null, () => {
    const top = 0.0168;
    const foot = FLOOR + 0.0084;
    // The body: a raked box, black polymer, hidden in the grip until the magazine is out.
    m.use(POLYMER);
    m.side([
      [magFront(top), top], [magFront(top + 0.0026) + MAG_DEPTH - 0.006, top + 0.0026], [magFront(top - 0.003) + MAG_DEPTH, top - 0.003],
      [magFront(foot) + MAG_DEPTH, foot], [magFront(foot), foot],
    ], 0.0262, { bevel: 0.0011 });
    // Witness holes up its back, two columns.
    m.use(F.black);
    m.mirror(() => {
      for (let i = 0; i < 5; i++) {
        const y = -0.02 - i * 0.0155;
        m.at([0.0052, y, magFront(y) + MAG_DEPTH + 0.0001], [Math.atan(RAKE), 0, 0], () => m.cyl(0.0011, 0.0005, 8, 0));
      }
    });
    // The steel feed lips, and the top round between them.
    m.use(STEEL);
    m.mirror(() => m.at([0.0066, top + 0.0022, magFront(top) + MAG_DEPTH - 0.0125], [0.07, 0, 0], () => m.box(0.0026, 0.0022, 0.019, 0.0005)));
    m.part('magRound', [0, top + 0.0032, magFront(top) + MAG_DEPTH - 0.0048], () => m.at([0, 0, 0], [0.07, 0, 0], () => round(m, 0.0054, 0.0224, 0.0125)));

    m.part('magStd', [0, 0, 0], () => floorPlate(m, 0));
    // The 33-round stick magazine (`sprigMag`): long, sleek satin-polymer tube extending ~115 mm along the grip's rake
    // with twin-column witness holes down its rear spine and a compact rectangular floorplate square to the tube.
    m.part('magExt', [0, 0, 0], () => {
      const tilt = Math.atan(RAKE);
      const tubeD = MAG_DEPTH * Math.cos(tilt);
      const halfW = 0.0131;
      const halfD = tubeD / 2;
      const startZ = magFront(foot) + MAG_DEPTH / 2;
      const overlap = 0.012;
      const len = EXT_LEN + overlap;
      m.at([0, foot, startZ], [-tilt, 0, 0], () => {
        // Smooth rounded-rectangle stick tube running straight down from inside the grip.
        m.use(MAG_POLYMER);
        m.at([0, overlap - len / 2, 0], null, () => m.top(rect(-halfW, -halfD, halfW, halfD, 0.0022, 2), len, { bevel: 0.0008 }));
        // Subtle twin-column witness holes along the rear spine.
        m.use(F.black);
        m.mirror(() => {
          for (let i = 0; i < 10; i++) {
            const y = -0.012 - i * 0.0112;
            m.at([0.0048, y, halfD + 0.0001], null, () => m.cyl(0.001, 0.0005, 6, 0));
          }
        });
        // Dark rail seam where the baseplate locks onto the tube's bottom lips.
        m.at([0, -EXT_LEN - 0.0003, 0], null, () => m.box(halfW * 2 + 0.0006, 0.0008, tubeD + 0.0006, 0));
        // Compact rectangular floorplate, square to the stick tube with a crisp lip around its edges and retention dimple below.
        const plateW = halfW + 0.0021;
        const plateF = -halfD - 0.0026;
        const plateR = halfD + 0.0018;
        m.use(POLYMER);
        m.at([0, -EXT_LEN - EXT_PLATE_H / 2, 0], null, () =>
          m.top(rect(-plateW, plateF, plateW, plateR, 0.0022, 2), EXT_PLATE_H, { bevel: 0.0013 }),
        );
        m.use(F.black);
        m.at([0, -EXT_LEN - EXT_PLATE_H + 0.0002, 0.001], [Math.PI / 2, 0, 0], () => m.cyl(0.0028, 0.0006, 8, 0));
      });
    });
    // A thin band round the floor plate's waist for each ammunition mod.
    const band = (name: string, fin: Finish) => m.part(name, [0, 0, 0], () => {
      m.use(fin);
      m.at([0, FLOOR + 0.0052, 0.067], null, () => m.box(0.0306, 0.0014, 0.0535, 0.0004));
    });
    band('ammoAp', AMMO_AP);
    band('ammoHp', AMMO_HP);
    band('ammoPlusP', AMMO_PLUSP);
  }));
}

/** The flared magwell (`sprigMagwell`): a funnel collar round the foot of the grip. */
function magwell(m: Mesher): void {
  m.part('magwell', [0, FLOOR + 0.0105, 0.072], () => {
    m.use(WELL);
    m.top(poly([[-0.0212, -0.036], [0.0212, -0.036], [0.0212, 0.0375], [-0.0212, 0.0375]], 0.007, 4), 0.0105, {
      bevel: 0.0032, holes: [poly([[-0.0158, -0.0322], [0.0158, -0.0322], [0.0158, 0.0232], [-0.0158, 0.0232]], 0.003, 3)],
    });
    m.mirror(() => screwX(m, 0.0213, 0.0006, 0.022, 1, 0.0016, F.steelDark));
  });
}

const LAM_PIVOT = [0, 0, -0.105] as const;
const LAM_EMIT = [0, -0.0092, -0.0252] as const;

/** The laser module (`sprigLam`): a small body hung under the rail, clamped into its grooves, a red emitter in its face. */
function laser(m: Mesher): void {
  m.part('lam', LAM_PIVOT, () => {
    m.use(POLYMER);
    m.side(poly([[0.021, DUST_BOT - 0.0002], [0.021, -0.0142, 0.003], [-0.0185, -0.0165, 0.003], [-0.0245, -0.0105, 0.003], [-0.0245, DUST_BOT - 0.0002]], 0.0012), 0.0236, { bevel: 0.0016 });
    // The clamp: a jaw up each side into the rail's groove, one cross bolt.
    m.use(CONTROL);
    m.mirror(() => m.at([HW + 0.0007, 0, 0], null, () => m.side(poly([[0.014, -0.003], [0.014, 0.0086, 0.0012], [-0.014, 0.0086, 0.0012], [-0.014, -0.003]], 0.0006), 0.0018, { bevel: 0.0005 })));
    m.mirror(() => screwX(m, HW + 0.0016, 0.004, 0, 1, 0.0018, STEEL));
    m.use(F.black);
    m.at([LAM_EMIT[0], LAM_EMIT[1], LAM_EMIT[2] + 0.0012], null, () => m.cyl(0.0046, 0.0024, 14, 0.0004));
    m.glass(() => m.at([LAM_EMIT[0], LAM_EMIT[1], LAM_EMIT[2] + 0.0001], null, () => m.cyl(0.0036, 0.0004, 14, 0)));
    m.glow('laser', () => m.at([LAM_EMIT[0], LAM_EMIT[1], LAM_EMIT[2] - 0.0001], null, () => m.cyl(0.0009, 0.00025, 10, 0)));
  });
}

function buildSprig(kit: Kit): { model: Model; dotLook: ModLook; shieldLook: ModLook } {
  const m = kit.mesher();
  m.bevel = 0.001;
  frame(m);
  controls(m);
  barrel(m);
  const dotLook = slide(m);
  magazine(m);
  magwell(m);
  laser(m);
  // On the dust cover's left flank, so the laser module has the rail's underside.
  weaponLight(m, [-HW - 0.0118, 0.0098, -0.103], -Math.PI / 2, 0.76);
  const shieldLook = buildRiotShield(m);
  const model = new Model(m, kit.mats, {
    // The only light on the gun: the sights' white paint, the reflex sight's dot, the laser and the lamp.
    glows: { sights: [0xe9edf2, 1.5], laser: [0xff3020, 7], dot: OPTIC_GLOWS.dot, torch: TORCH },
  });
  // The muzzle sockets are the barrel's: it tips while the slide is back.
  model.socket('muzzle', [0, 0, MUZZLE - 0.004 - BARREL_PIVOT[2]], [0, 0, 0], 'barrel');
  model.socket('muzzleComp', [0, 0, -COMP_LEN - 0.004], [0, 0, 0], 'comp');
  model.socket('muzzleCan', [0, 0, -CAN_LEN - 0.004], [0, 0, 0], 'can');
  model.socket('laser', LAM_EMIT, [0, 0, 0], 'lam');
  model.socket('eject', [HW + 0.005, TOP - 0.005, (PORT_F + PORT_R) / 2]);
  // High on the back strap under the beavertail, the side axis down the grip's rake.
  model.hand('gripR', [0.0191, -0.064, 0.064], [0, -0.927, 0.375], [-0.3, -0.25, -0.92]);
  model.pistolSupport('gripL', [-0.0295, -0.058, 0.058]);
  model.hand('magHold', [-0.014, -0.05, 0.02], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  // Extended 33-round stick magazine grip: left palm on the left flank of the lower stick shaft, fingers wrapped forward
  // perpendicular to the rake, thumb high toward the magwell.
  model.grasp('magHoldExt', [-0.0155, -0.098, 0.039], [0.96, 0.22, 0.14], [0.22, -0.35, -0.91], 'mag');
  // The slingshot pinch on the slide's tail, from behind: the back of the hand up and to the left, the first finger along the
  // left grooves, the thumb round the rear face on to the right ones. Nothing of the hand lies over the slide's top. Worked out
  // from where the slide's rear top edge sits in the hand: between that finger and the thumb, just ahead of the knuckle.
  const pinch = (name: string, back: number, part?: string) => {
    const roll = 0.35;
    const turn = -0.1;
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    // The hand's own axes in the gun's frame (thumb side, back of the hand, wrist), rolled and then turned about the upright.
    const spin = (x: number, y: number, z: number): [number, number, number] => [x * ct + z * st, y, -x * st + z * ct];
    const side = spin(c, s, 0);
    const up = spin(-s, c, 0);
    const wrist = spin(0, 0, 1);
    // The palm's middle, measured from the slide's rear top edge in the hand's axes.
    const h = [-0.0575, -0.027, 0.038] as const;
    const at = (i: 0 | 1 | 2) => h[0] * side[i] + h[1] * up[i] + h[2] * wrist[i];
    model.grasp(name, [at(0), TOP + at(1), REAR + back + at(2)], [-up[0], -up[1], -up[2]], [-wrist[0], -wrist[1], -wrist[2]], part);
  };
  pinch('slideRackHold', 0, 'slide');
  // The same place on the frame with the slide on its rear stop: where the hand is as it lets go.
  pinch('slideRackLet', SPRIG_VIEW.travel);
  attachRiotShieldHand(model);
  return { model, dotLook, shieldLook };
}

/** A number from 0 up to 1 for round `n`, the same every time: `k` picks which. Never `Math.random`, so a clip repeats. */
function hash(n: number, k: number): number {
  let x = Math.imul((n | 0) * 16 + k + 1, 0x9e3779b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** One stroke, 0 home to 1 at full travel, `t` seconds after the shot. */
function stroke(t: number, home: number): number {
  const v = SPRIG_VIEW;
  if (t < 0 || t >= home) return 0;
  if (t < v.back) return outQuad(t / v.back);
  if (t < v.hang) return 1;
  return 1 - inOut((t - v.hang) / (home - v.hang));
}

/** How far back the slide is, metres: a function of the clip's state alone. */
export function sprigSlide(a: Anim): number {
  const v = SPRIG_VIEW;
  const t = a.sinceFire;
  const p = a.reload;
  if (p >= 0) {
    // A round in the chamber: the slide stays shut. Empty: locked open until the left hand pulls it the last of the way and lets go.
    if (!(a.reloadFromEmpty || a.mag <= 0)) return 0;
    if (p < EMPTY.pull0) return v.lock;
    if (p < EMPTY.stop) return v.lock + (v.travel - v.lock) * inOut(seg(p, EMPTY.pull0, EMPTY.stop));
    return v.travel * (1 - inQuad(seg(p, EMPTY.run0, EMPTY.home)));
  }
  const fired = a.shots > 0;
  if (a.mag <= 0) {
    if (!fired || t >= 0.03) return v.lock;
    return t < v.back ? v.travel * outQuad(t / v.back) : v.travel + (v.lock - v.travel) * inOut(seg(t, v.hang, 0.03));
  }
  if (!fired) return 0;
  if (a.frenzy > 0) {
    // Full auto: each round's stroke a little different, and the slide never quite shut between rounds, so it reads as a blur
    // that will not sit still and not as a strobe that looks frozen.
    const reach = 0.9 + 0.1 * hash(a.shots, a.right.base === null ? 40 : 0);
    const open = v.floor * (1 - inOut(seg(t, v.rest, v.rest + 0.02)));
    return v.travel * Math.max(open, stroke(t, v.homeAuto) * reach);
  }
  return v.travel * stroke(t, v.home);
}

/** The full-auto spasm's shove on the gun for round `n`, `t` seconds after it: metres across, up and back into `_jolt`. */
const _jolt = new Float32Array(5);
const _lag = new Float32Array(5);
function jolt(n: number, t: number, salt: number, out: Float32Array): void {
  const k = outCubic(seg(t, 0, 0.022));
  const env = 1 - inOut(seg(t, 0.06, 0.12));
  for (let i = 0; i < 5; i++) {
    const from = hash(n - 1, salt + i + 1);
    out[i] = (from + (hash(n, salt + i + 1) - from) * k) * env;
  }
}

function spasm(a: Anim, t: number): void {
  const f = a.frenzy;
  const twin = a.right.base === null;
  const salt = twin ? 40 : 0;
  // Aimed, all of it is halved.
  const calm = 1 - 0.5 * a.aim;
  const amp = (0.4 + 0.6 * f) * calm;
  jolt(a.shots, t, salt, _jolt);
  const x = (_jolt[0]! * 2 - 1) * 0.006 * amp;
  const y = (_jolt[1]! * 2 - 1) * 0.005 * amp;
  const z = (0.004 + _jolt[2]! * 0.006) * amp;
  const env = 1 - inOut(seg(t, 0.06, 0.12));
  a.gunP.x += x * env;
  a.gunP.y += y * env;
  a.gunP.z += z * env;
  // Pitch and yaw only. Never roll.
  a.gunR.x += (0.02 * env + _jolt[3]! * 0.05) * f * calm;
  a.gunR.y += (_jolt[4]! * 2 - 1) * 0.035 * f * calm;

  // The wrists lag the gun by a frame: each hand sits part of the way back toward where the gun was a sixtieth ago.
  const before = t - 1 / 60;
  if (before >= 0) jolt(a.shots, before, salt, _lag);
  else jolt(a.shots - 1, before + SPRIG_VIEW.interval, salt, _lag);
  const lx = ((_lag[0]! * 2 - 1) * 0.006 * amp - x) * 0.4;
  const ly = ((_lag[1]! * 2 - 1) * 0.005 * amp - y) * 0.4;
  const lz = ((0.004 + _lag[2]! * 0.006) * amp - z) * 0.4;
  // The support hand slips back a few millimetres on the round and takes its grip again before the next.
  const slip = 0.004 * f * hash(a.shots, salt + 9) * bump(t, 0, 0.045);
  const clamp = env * f;
  if (!twin) {
    a.right.nudge.x += lx;
    a.right.nudge.y += ly;
    a.right.nudge.z += lz;
    a.right.fingerRate = 60;
    a.right.shape(HANDS.foregrip, clamp * 0.4);
  }
  a.left.nudge.x += lx;
  a.left.nudge.y += ly - slip * 0.4;
  a.left.nudge.z += lz + slip;
  a.left.fingerRate = 60;
  a.left.shape(HANDS.foregrip, clamp * (twin ? 0.4 : 0.3));
}

/** The magazine `s` metres down the well, along the grip's rake. */
function lowerMag(a: Anim, s: number, lean: number): void {
  const mag = a.parts.mag!;
  mag.position.y += s * RAKE_Y;
  mag.position.z += s * RAKE_Z;
  mag.rotation.x += lean;
}

/**
 * Where the gun is held for a reload. For the magazine: up and in toward the middle with the muzzle high, so the well shows.
 * For the rack (`RACK`): it stays up there, comes closer and turns its muzzle to the left, so the slide's top and left flank
 * face the eye. `swap` and `rack` are how much of each, 0 to 1. Shoves, pitch and yaw: never roll.
 */
function present(a: Anim, swap: number, rack: number, ext = false): void {
  a.gunR.x += swap * (ext ? 0.42 : 0.3) + rack * RACK.pitch;
  a.gunR.y += swap * (ext ? 0.34 : 0) + rack * RACK.yaw;
  a.gunP.x += rack * RACK.x - swap * (ext ? 0.092 : 0.072);
  a.gunP.y += swap * (ext ? 0.165 : 0.1) + rack * RACK.y;
  a.gunP.z += swap * (ext ? 0.025 : 0) + rack * RACK.z;
}

function reloadEmpty(a: Anim, p: number, oneHanded: boolean, ext: boolean): void {
  const P = a.parts;
  const h = a.left;
  h.fingerRate = 44;
  const e = EMPTY;
  // The magazine's pose hands over to the rack's while the left hand is on its way round; the gun waits a beat after the slam,
  // so the shut slide is seen, and goes home.
  const over = inOut(seg(p, 0.53, 0.67));
  const out = inOut(seg(p, 0.845, 0.995));
  present(a, inOut(seg(p, 0, 0.1)) * (1 - over), over * (1 - out), ext);
  const seat = p >= e.seat ? thud(seg(p, e.seat, e.seat + 0.11)) : 0;
  a.gunR.x += seat * (ext ? 0.06 : 0.05);
  a.gunP.y += seat * (ext ? 0.014 : 0.012);
  // The rack, along the line the gun points. The right hand braces the gun forward into the pinch; the tug hauls gun and hand
  // back toward the eye and lifts the muzzle; let go, the gun starts forward again and the slide's slam throws it on past where
  // it was, nose down, to ring twice and settle (a tenth of a second a swing, so each swing is several frames).
  const brace = inOut(seg(p, e.grab - 0.03, e.pull0)) * (1 - inOut(seg(p, e.pull0, e.stop)));
  const tug = outCubic(seg(p, e.pull0, e.stop)) * (1 - inOut(seg(p, e.release, e.home)));
  const since = p - e.home;
  const slam = since < 0
    ? inQuad(seg(p, e.home - 0.012, e.home))
    : Math.exp(-since / 0.043) * Math.cos((2 * Math.PI * since) / 0.096) * (1 - seg(since, 0.05, 0.17));
  const shove = brace * 0.006 - tug * 0.026 + slam * 0.012;
  a.gunP.x += shove * RACK_AIM[0];
  a.gunP.y += shove * RACK_AIM[1];
  a.gunP.z += shove * RACK_AIM[2];
  a.gunR.x += tug * 0.06 - slam * 0.07;

  // The right thumb presses the release; the empty magazine drops clear and falls out of view.
  P.magRelease!.position.x += bump(p, e.press - 0.012, e.press + 0.05) * 0.0013;
  if (p < e.drop1) {
    const fall = inQuad(seg(p, e.drop0, e.drop1));
    lowerMag(a, fall * (ext ? 0.38 : 0.32), -fall * 0.35);
    P.magRound!.visible = false;
  } else {
    // The left hand brings a full one up from below, lines it up and drives it home.
    // With the 33-round stick magazine, the tip enters the well further out and slides all the way up the grip.
    const near = outCubic(seg(p, e.bring0, e.bring1));
    const slideIn = ext ? 0.072 : 0.034;
    const approach = ext ? 0.17 : 0.25;
    lowerMag(a, slideIn * (1 - inQuad(seg(p, e.bring1, e.seat))) + approach * (1 - near), (1 - near) * (ext ? 0.26 : 0.22));
  }
  P.feedRound!.visible = p >= e.seat;

  if (!oneHanded) h.to('pouchL', inOut(seg(p, 0.02, 0.16)));
  h.to(ext ? 'magHoldExt' : 'magHold', inOut(seg(p, e.bring0 + 0.01, e.bring0 + 0.07)));
  // Off the magazine, out to the left and back round the gun's heel, up behind the slide's tail: shut on it at `grab`.
  h.to('slideRackHold', inOut(seg(p, e.reach0, e.grab - 0.012)));
  const arc = bump(p, e.reach0, e.grab - 0.012);
  // Let go at `release`: from there the hand is on the frame's twin of the hold, so the slide runs out from between its fingers.
  if (p >= e.release) h.to('slideRackLet', 1);
  const home = inOut(seg(p, 0.83, 0.995));
  h.to(oneHanded ? 'pouchL' : 'gripL', home);
  // The hand carries on back along the pull, falls away under the gun's heel and comes forward to the grip.
  const flung = outCubic(seg(p, e.release, e.release + 0.06)) * (1 - home);
  const fall = inOut(seg(p, e.home - 0.01, 0.88)) * (1 - home);
  h.nudge.x += -arc * (ext ? 0.065 : 0.05) - flung * 0.05 * RACK_AIM[0] - fall * 0.015;
  h.nudge.y += -arc * 0.02 - flung * 0.05 * RACK_AIM[1] - fall * 0.035;
  h.nudge.z += arc * 0.045 - flung * 0.05 * RACK_AIM[2];
  h.shape(ext ? EXT_MAG_GRIP : HANDS.cup, hold(p, 0.2, 0.28, e.seat + 0.03, e.seat + 0.09));
  h.shape(REACH, hold(p, e.seat + 0.04, e.seat + 0.1, e.grab - 0.035, e.grab - 0.005));
  h.shape(PINCH, hold(p, e.grab - 0.035, e.grab - 0.005, e.release, e.release + 0.012));
  // Thrown open as the slide goes, then loose until the grip takes its own shape back.
  h.shape(SPRUNG, hold(p, e.release, e.release + 0.012, e.home + 0.01, e.home + 0.06));
  h.shape(HANDS.relaxed, hold(p, e.home + 0.01, e.home + 0.06, 0.9, 0.97));
  if (p >= e.grab - 0.035 && p < e.home + 0.03) h.fingerRate = 90;
}

function reloadSwap(a: Anim, p: number, oneHanded: boolean, ext: boolean): void {
  const P = a.parts;
  const h = a.left;
  h.fingerRate = 44;
  const s = SWAP;
  present(a, hold(p, 0, 0.12, 0.76, 0.95), 0, ext);
  const seat = p >= s.seat ? thud(seg(p, s.seat, s.seat + 0.13)) : 0;
  a.gunR.x += seat * (ext ? 0.06 : 0.05);
  a.gunP.y += seat * (ext ? 0.014 : 0.012);
  P.magRelease!.position.x += bump(p, s.press - 0.014, s.press + 0.05) * 0.0013;
  if (p < s.drop1) {
    const fall = inQuad(seg(p, s.drop0, s.drop1));
    lowerMag(a, fall * (ext ? 0.38 : 0.32), -fall * 0.35);
  } else {
    const near = outCubic(seg(p, s.bring0, s.bring1));
    const slideIn = ext ? 0.072 : 0.034;
    const approach = ext ? 0.17 : 0.25;
    lowerMag(a, slideIn * (1 - inQuad(seg(p, s.bring1, s.seat))) + approach * (1 - near), (1 - near) * (ext ? 0.26 : 0.22));
  }
  if (!oneHanded) h.to('pouchL', inOut(seg(p, 0.02, 0.18)));
  h.to(ext ? 'magHoldExt' : 'magHold', inOut(seg(p, s.bring0 + 0.01, s.bring0 + 0.08)));
  h.to(oneHanded ? 'pouchL' : 'gripL', inOut(seg(p, s.seat + 0.07, 0.95)));
  if (ext && !oneHanded) {
    // Swing slightly out to the left while letting go of the lower stick shaft on the way up to gripL.
    h.nudge.x -= bump(p, s.seat + 0.05, 0.92) * 0.035;
  }
  h.shape(ext ? EXT_MAG_GRIP : HANDS.cup, hold(p, 0.22, 0.32, s.seat + 0.04, s.seat + 0.11));
}

/** Auto Sear gangsta cant: 45 degrees inward, held one-handed. */
const GANGSTA_ROLL = Math.PI / 4;

function clip(a: Anim, dotY: number): void {
  const P = a.parts;
  const v = SPRIG_VIEW;
  const t = a.sinceFire;
  const p = a.reload;
  const f = a.frenzy;
  const fired = a.shots > 0;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;

  // The trigger and its safety blade press with the shot and reset. Held down in full auto: the next round comes before the reset.
  const pull = fired && p < 0 ? 1 - inOut(seg(t, 0.055, 0.095)) : 0;
  P.trigger!.rotation.x -= pull * 0.3;
  P.triggerBlade!.position.z += Math.min(1, pull * 4) * 0.0015;
  a.right.trigger = pull;
  // The white paint dims under a fitted reflex sight, so its dot is the one thing in the window.
  a.glow('sights', a.mods?.has('sprigDot') ? 0.3 : 1);

  // The slide. The barrel stays on the frame: as the slide leaves it, it comes back a few millimetres, its rear drops out of
  // the port and its muzzle tips up.
  const back = sprigSlide(a);
  P.slide!.position.z += back;
  const un = inOut(Math.min(1, back / 0.01));
  P.barrel!.position.z += un * 0.004;
  P.barrel!.rotation.x += un * 0.035;
  const locked = p >= 0 ? fromEmpty && p < EMPTY.pull0 + 0.01 : a.mag <= 0 && (!fired || t >= v.hang);
  if (locked) P.slideStop!.position.y += 0.0018;
  P.feedRound!.visible = a.mag > 0;
  P.magRound!.visible = a.mag > 0 || p >= 0;

  if (fired && p < 0 && t < 0.14) {
    // Straight up and back, home by 0.14 s. In full auto the rounds before this one are still in it, so it does not start from
    // level each time.
    const comp = a.mods?.has('sprigComp') ? 0.65 : 1;
    const tail = Math.exp(-(t - 0.018) / 0.035);
    const flip = ((t < 0.018 ? outQuad(t / 0.018) : tail) + (f > 0 ? 0.315 * tail : 0)) * (1 - inQuad(seg(t, 0.1, 0.14))) * (1 - a.aim * 0.45) * comp;
    a.gunR.x += flip * 0.06;
    a.gunP.z += flip * 0.008;
  }
  if (f > 0) {
    // The whole gun rides up the screen over a burst and drops back as the cone closes.
    a.gunP.y += 0.02 * inOut(f) * (1 - 0.5 * a.aim);
    if (fired && p < 0 && t < 0.12) spasm(a, t);
  }

  if (a.draw < 1) {
    // Up from low on the right, held in close, then punched out straight: the muzzle comes level last.
    const k = 1 - outCubic(a.draw);
    const close = 1 - inOut(seg(a.draw, 0.3, 1));
    a.gunP.x += k * 0.035;
    a.gunP.y -= k * 0.05;
    a.gunP.z += close * 0.1;
    a.gunR.x += k * 0.5;
  } else if (a.sinceDraw < 0.1) {
    a.gunP.z -= bump(a.sinceDraw, 0, 0.1) * 0.006;
  }

  // With the Auto Sear fitted (and no riot shield), hold the pistol one-handed at a 45-degree gangsta cant.
  // Smoothly un-cants during reloads so the magazine swap and slingshot rack run level, and keeps the sight
  // centered on the eye line when aiming down sights.
  const gangsta = !!a.mods?.has('sprigSear') && !a.mods?.has('sprigShield');
  if (gangsta) {
    const twin = a.right.base === null;
    const dir = twin ? -1 : 1;
    const w = p < 0 ? 1 : 1 - (fromEmpty ? hold(p, 0, 0.1, 0.845, 0.995) : hold(p, 0, 0.12, 0.76, 0.95));
    const rz = dir * GANGSTA_ROLL * w;
    a.gunR.z += rz;
    const hip = (1 - a.aim) * w;
    a.gunP.x -= dir * 0.012 * hip;
    a.gunP.y += 0.014 * hip;
    a.gunP.z -= 0.015 * hip;
    if (a.aim > 0) {
      const sightY = a.mods?.has('sprigDot') ? dotY : DOT_Y;
      a.gunP.x += sightY * Math.sin(rz) * a.aim;
      a.gunP.y += sightY * (1 - Math.cos(rz)) * a.aim;
    }
    if (!twin) a.left.base = p >= 0 ? 'pouchL' : null;
  }

  if (p >= 0) {
    const ext = !!a.mods?.has('sprigMag');
    if (fromEmpty) reloadEmpty(a, p, gangsta, ext);
    else reloadSwap(a, p, gangsta, ext);
  }
  animateRiotShield(a, 'sprigShield');
}

export function sprigDef(kit: Kit): ViewDef {
  const { model, dotLook, shieldLook } = buildSprig(kit);
  return {
    id: 'sprig',
    model,
    pos: [0.128, -0.126, -0.4],
    rot: [0.02, 0.06, 0],
    // Aimed: the front post's white dot in the rear notch, on the eye line.
    sight: [0, DOT_Y, POST_Z], rear: [0, DOT_Y, NOTCH_Z], relief: 0.3,
    recoil: { back: 0.022, lift: 0.008, pitch: 0.11, yaw: 0.012, roll: 0, omega: 40, zeta: 0.55 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.pistolSupport },
    mods: {
      // The shield first, so its stance wins over the reflex sight's.
      sprigShield: shieldLook,
      sprigMag: { part: 'magExt', hides: 'magStd' },
      sprigCan: { part: 'can', muzzle: 'muzzleCan' },
      sprigComp: { part: 'comp', muzzle: 'muzzleComp', flip: 0.65 },
      sprigDot: dotLook,
      sprigLam: { part: 'lam', laser: 'laser' },
      sprigLight: { part: 'light' },
      sprigMagwell: { part: 'magwell' },
      sprigSear: { part: 'sear', hides: 'coverPlate' },
      sprigAp: { part: 'ammoAp' },
      sprigHp: { part: 'ammoHp' },
      sprigPlusP: { part: 'ammoPlusP' },
    },
    animate: a => clip(a, dotLook.sight![1]),
  };
}
