/** The AUGER's body: the receiver and its plates, the leather, the trigger frame and grip, the butt, the screw post, the crank and the bolt. */
import type { Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, slot, type V2 } from '../kit/shapes';
import { coil, hexX, knurl, screwX, screwY } from '../kit/details';
import { F } from '../kit/finishes';
import {
  ARM, ARM_GEARED, AX_DOWN, AX_LEFT, AX_RIGHT, AX_UP, BACK, BAKELITE, BAKELITE_DARK, BLACK, BORE, BRASS, BRASS_OLD, COAT, COAT_DARK, DECK, FRONT, GEAR_R, HALF, HUB_Y,
  HUB_Z, LEATHER, LEATHER_DARK, MAG_X, MAG_Y, MAG_Z, OXIDE, OXIDE_DEEP, STEEL_RAW, THREAD, bodyCut, rounded,
} from './augerParts';

/** The bolt's window in the right flank, and the slot its toothed rack runs back in to the crank's wheel. */
const WIN = { z0: -0.1080, z1: 0.0800, y0: 0.0360, y1: 0.0700 } as const;
const RACK_Y = HUB_Y + GEAR_R + 0.0030;

export function receiver(m: Mesher): void {
  const len = BACK - FRONT, mid = (BACK + FRONT) / 2;
  m.use(OXIDE);
  m.at([0, 0, mid], null, () => m.front(bodyCut(), len, { bevel: 0.0018, smooth: 40 }));
  // Forged bands where the halves are pinned.
  for (const [z, w] of [[FRONT + 0.0130, 0.0260], [0.1060, 0.0170], [BACK - 0.0090, 0.0180]] as const) {
    m.use(OXIDE);
    m.at([0, 0, z], null, () => m.front(bodyCut(0.0040), w, { bevel: 0.0016, smooth: 40 }));
    m.mirror(() => { for (const y of [0.0190, 0.0770]) hexX(m, HALF + 0.0042, y, z, 1, 0.0040, STEEL_RAW); });
  }
  rightFlank(m);
  leftFlank(m);
  deck(m);
  leather(m);
}

function rightFlank(m: Mesher): void {
  m.at([HALF, 0, 0], null, () => {
    // The window: a black mouth, a painted plate cut open round it, a raised steel rim, the dust cover hanging open under it.
    m.use(BLACK);
    m.at([0.0003, (WIN.y0 + WIN.y1) / 2, (WIN.z0 + WIN.z1) / 2], null, () => m.box(0.0010, WIN.y1 - WIN.y0, WIN.z1 - WIN.z0, 0));
    m.use(COAT);
    m.at([0.0016, 0, 0], null, () => m.side(poly([[-0.1300, 0.0150, 0.003], [-0.1300, 0.0820, 0.004], [0.0930, 0.0820, 0.004], [0.0930, 0.0150, 0.003]], 0.002, 4), 0.0034, {
      bevel: 0.0011, holes: [rect(WIN.z0, WIN.y0, WIN.z1, WIN.y1, 0.0050, 4)],
    }));
    m.use(OXIDE_DEEP);
    m.at([0.0036, 0, 0], null, () => m.side(rect(WIN.z0 - 0.0050, WIN.y0 - 0.0050, WIN.z1 + 0.0050, WIN.y1 + 0.0050, 0.0080, 4), 0.0024, {
      bevel: 0.0008, holes: [rect(WIN.z0, WIN.y0, WIN.z1, WIN.y1, 0.0050, 4)],
    }));
    m.at([0.0100, 0.0240, -0.0140], [0, 0, 0.42], () => m.box(0.0020, 0.0200, 0.1700, 0.0008, 0.0020));
    m.use(STEEL_RAW);
    m.at([0.0058, 0.0330, -0.0140], null, () => m.cyl(0.0021, 0.1840, 10, 0.0005));
    // The rack's slot and the plate over the wheel.
    m.use(BLACK);
    m.at([0.0004, RACK_Y + 0.0010, 0.2240], null, () => m.box(0.0012, 0.0150, 0.2300, 0));
    m.use(COAT);
    m.at([0.0014, 0, 0], null, () => m.side(poly([[0.1200, 0.0660, 0.002], [0.1200, 0.0840, 0.003], [0.3380, 0.0840, 0.003], [0.3380, 0.0660, 0.002]], 0.002, 3), 0.0030, { bevel: 0.0010 }));
    m.at([0.0014, 0, 0], null, () => m.side(poly([[0.1200, 0.0140, 0.002], [0.1200, 0.0470, 0.002], [0.2660, 0.0470, 0.003], [0.2660, 0.0140, 0.010]], 0.002, 4), 0.0030, { bevel: 0.0010 }));
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 5; i++) m.at([0.0030, 0.0305, 0.1420 + i * 0.0110], [0.4, 0, 0], () => m.box(0.0018, 0.0240, 0.0044, 0.0008));
    // The pawl that clicks on the wheel, and its spring.
    m.use(STEEL_RAW);
    m.at([0.0066, 0, 0], null, () => m.side(poly([[0.3320, 0.0760, 0.003], [0.3420, 0.0720, 0.003], [0.3280, 0.0510, 0.002], [0.3200, 0.0490, 0.001]], 0.0015, 3), 0.0050, { bevel: 0.0010 }));
    m.at([0.0070, 0.0725, 0.3370], AX_RIGHT, () => m.cyl(0.0030, 0.0080, 12, 0.0006));
    m.at([0.0060, 0.0715, 0.3180], null, () => coil(m, 0.0024, 0.0006, 0.0260, 9, STEEL_RAW));
  });
  m.mirror(() => {
    for (const [y, z] of [[0.0750, 0.1300], [0.0210, 0.1300], [0.0210, 0.2520]] as const) screwX(m, HALF + 0.0030, y, z, 1, 0.0025);
  });
}

/** The player's side: the magazine's well, then long layered plates back to the butt. */
function leftFlank(m: Mesher): void {
  // The well: a steel tower off the flank with a deep lipped mouth the tray slides into.
  const z0 = MAG_Z - 0.1160, z1 = MAG_Z + 0.1140, y0 = MAG_Y - 0.0380, y1 = MAG_Y + 0.0360;
  m.use(OXIDE);
  m.at([-HALF - 0.0060, 0, 0], null, () => m.side(poly([[z0, y0 + 0.0080, 0.004], [z0 + 0.0100, y0, 0.004], [z1 - 0.0080, y0, 0.004], [z1, y0 + 0.0100, 0.004], [z1, y1, 0.005], [z0, y1, 0.005]], 0.003, 4), 0.0160, { bevel: 0.0022 }));
  m.use(COAT);
  m.at([MAG_X - 0.0010, 0, 0], null, () => m.side(rect(z0 + 0.0030, y0 + 0.0030, z1 - 0.0030, y1 - 0.0010, 0.0060, 4), 0.0130, {
    bevel: 0.0018, holes: [rect(MAG_Z - 0.1025, MAG_Y - 0.0300, MAG_Z + 0.1025, MAG_Y + 0.0285, 0.0030, 3)],
  }));
  m.use(BLACK);
  m.at([-HALF - 0.0141, MAG_Y - 0.0008, MAG_Z], null, () => m.box(0.0006, 0.0585, 0.2050, 0));
  m.use(STEEL_RAW);
  for (const z of [z0 + 0.0090, z1 - 0.0090]) for (const y of [y0 + 0.0140, y1 - 0.0110]) m.at([MAG_X - 0.0076, y, z], AX_LEFT, () => m.cyl(0.0030, 0.0020, 12, 0.0006));
  // The catch behind it: a long steel paddle on a pin, its spring standing up out of it.
  m.at([-HALF - 0.0080, 0, 0], null, () => m.side(poly([[0.0760, 0.0600, 0.003], [0.0880, 0.0600, 0.004], [0.0940, 0.0260, 0.004], [0.0900, 0.0080, 0.004], [0.0810, 0.0080, 0.004], [0.0800, 0.0300, 0.003]], 0.002, 3), 0.0070, { bevel: 0.0014 }));
  m.use(OXIDE_DEEP);
  for (let i = 0; i < 4; i++) m.at([-HALF - 0.0118, 0.0120 + i * 0.0040, 0.0868], null, () => m.box(0.0014, 0.0016, 0.0080, 0.0004));
  m.at([-HALF - 0.0080, 0.0800, 0.0830], AX_UP, () => coil(m, 0.0034, 0.0008, 0.0260, 8, STEEL_RAW));

  m.at([-HALF, 0, 0], null, () => {
    // Behind the band: a painted plate with raked windows, a rail of steel under it.
    m.use(BLACK);
    m.at([-0.0003, 0.0500, 0.2280], null, () => m.box(0.0010, 0.0400, 0.2000, 0));
    m.use(COAT);
    m.at([-0.0018, 0, 0], null, () => m.side(poly([[0.1180, 0.0270, 0.003], [0.1180, 0.0800, 0.004], [0.3380, 0.0800, 0.004], [0.3380, 0.0360, 0.004], [0.3260, 0.0270, 0.004]], 0.002, 4), 0.0040, {
      bevel: 0.0012, holes: [0, 1, 2, 3].map(i => poly([[0.2060 + i * 0.0300, 0.0390], [0.2160 + i * 0.0300, 0.0670], [0.2310 + i * 0.0300, 0.0670], [0.2210 + i * 0.0300, 0.0390]], 0.0035, 4)),
    }));
    m.use(OXIDE_DEEP);
    m.at([-0.0014, 0.0185, 0.2280], null, () => m.box(0.0040, 0.0110, 0.2160, 0.0012, 0.0020));
    m.use(STEEL_RAW);
    for (let i = 0; i < 9; i++) m.at([-0.0036, 0.0185, 0.1300 + i * 0.0245], AX_LEFT, () => m.lathe([[0, 0.0016, 0], [0.0020, 0.0013, 0], [0.0030, 0, 0]], 10, { chamfer: 0 }));
    // A brass plate, riveted on, and an oiler's cap beside it.
    m.use(BRASS_OLD);
    m.at([-0.0042, 0.0535, 0.1590], null, () => m.box(0.0012, 0.0300, 0.0580, 0.0004, 0.0020));
    m.use(OXIDE_DEEP);
    for (const y of [0.0425, 0.0645]) for (const z of [0.1340, 0.1840]) m.at([-0.0049, y, z], AX_LEFT, () => m.cyl(0.0014, 0.0010, 8, 0.0003));
    m.at([-0.0050, 0.0590, 0.1590], AX_LEFT, () => m.decal('op2', 0.0300, 0.0072, 0x1c1710));
    m.at([-0.0050, 0.0475, 0.1590], AX_LEFT, () => m.decal('serial', 0.0420, 0.0050, 0x1c1710));
  });
}

/** The deck: a dovetailed bed for the sights, cut across, and a steel cover behind it. */
function deck(m: Mesher): void {
  const y = DECK;
  m.use(OXIDE_DEEP);
  m.at([0, y + 0.0022, -0.0200], null, () => m.front(poly([[-0.0110, -0.0030], [0.0110, -0.0030], [0.0110, 0.0006], [0.0140, 0.0034, 0.001], [0.0120, 0.0056, 0.001], [-0.0120, 0.0056, 0.001], [-0.0140, 0.0034, 0.001], [-0.0110, 0.0006]], 0.0005, 2), 0.2300, { bevel: 0.0010 }));
  m.use(BLACK);
  for (let i = 0; i < 15; i++) m.at([0, y + 0.0076, -0.1240 + i * 0.0150], null, () => m.box(0.0226, 0.0008, 0.0050, 0));
  m.use(OXIDE);
  m.at([0, y + 0.0030, 0.1220], null, () => m.top(poly([[-0.0130, -0.0200, 0.003], [0.0130, -0.0200, 0.003], [0.0130, 0.0200, 0.003], [-0.0130, 0.0200, 0.003]], 0.002, 3), 0.0060, { bevel: 0.0016 }));
  m.mirror(() => screwY(m, 0.0080, y + 0.0058, 0.1220, 0.0026));
}

/** The cheek rest: a saddle of hide laced over the back of the receiver, held by two buckled straps. */
function leather(m: Mesher): void {
  const z0 = 0.1580, z1 = 0.3380;
  const cut = (g: number, foot: number): V2[] => rounded([[HALF - 0.004, foot, 0.0005], [HALF + g, foot, 0.0010], [HALF + g + 0.0010, 0.0865, 0.010], [0.0180, DECK + g + 0.0040, 0.012]]);
  m.use(LEATHER);
  m.at([0, 0, (z0 + z1) / 2], null, () => m.front(cut(0.0044, 0.0760), z1 - z0, { bevel: 0.0024, smooth: 60 }));
  // The padded crown under it, and the rolled welts at both ends.
  m.at([0, DECK + 0.0060, (z0 + z1) / 2], null, () => m.front(rounded([[0.0150, -0.0050, 0.004], [0.0165, 0.0010, 0.004], [0.0080, 0.0052, 0.004]]), z1 - z0 - 0.0300, { bevel: 0.0060, smooth: 60 }));
  m.use(LEATHER_DARK);
  for (const z of [z0 + 0.0070, z1 - 0.0070]) m.at([0, 0, z], null, () => m.front(cut(0.0056, 0.0745), 0.0056, { bevel: 0.0009, smooth: 60 }));
  m.use(THREAD);
  m.mirror(() => {
    for (let i = 0; i < 19; i++) m.at([HALF + 0.0046, 0.0792, z0 + 0.0180 + i * 0.0080], null, () => m.box(0.0010, 0.0010, 0.0044, 0));
  });
  for (const z of [0.1960, 0.3000]) {
    m.use(LEATHER_DARK);
    m.at([0, 0, z], null, () => m.front(cut(0.0062, 0.0560), 0.0130, { bevel: 0.0009, smooth: 60 }));
    m.at([-HALF - 0.0050, 0.0460, z], null, () => m.box(0.0022, 0.0260, 0.0110, 0.0008, 0.0020));
    m.use(BRASS);
    m.at([-HALF - 0.0072, 0.0640, z], AX_LEFT, () => m.front(rect(-0.0098, -0.0068, 0.0098, 0.0068, 0.0020, 3), 0.0022, { bevel: 0.0006, holes: [rect(-0.0074, -0.0044, 0.0074, 0.0044, 0.0010, 2)] }));
    m.at([-HALF - 0.0078, 0.0650, z], null, () => m.box(0.0014, 0.0140, 0.0016, 0.0004));
  }
}

/** The frame ahead of the grip, a deep wedge as on the real one, and the guard. */
export function frame(m: Mesher): void {
  m.use(COAT);
  m.side(poly([[0.1120, 0.0060], [0.1080, -0.0060, 0.005], [-0.0440, -0.0060, 0.003], [-0.0560, -0.0520, 0.006], [-0.0660, -0.0600, 0.006], [-0.1480, -0.0500, 0.010], [-0.1700, 0.0060]], 0.003, 5), 0.0400, { bevel: 0.0026, smooth: 40 });
  m.mirror(() => {
    m.use(COAT_DARK);
    m.at([0.0200, 0, 0], null, () => m.side(poly([[-0.0580, -0.0060, 0.003], [-0.0680, -0.0480, 0.004], [-0.1380, -0.0400, 0.006], [-0.1520, -0.0060, 0.003]], 0.003, 4), 0.0020, { bevel: 0.0008 }));
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 4; i++) m.at([0.0212, -0.0240, -0.0840 - i * 0.0130], [0.22, 0, 0], () => m.box(0.0020, 0.0230, 0.0050, 0.0008));
    for (const [y, z] of [[-0.0130, -0.0660], [-0.0130, -0.1440]] as const) hexX(m, 0.0210, y, z, 1, 0.0034, STEEL_RAW);
    // The selector: a drum and a finger lever.
    m.use(OXIDE);
    m.at([0.0205, -0.0010, 0.0560], AX_RIGHT, () => m.cyl(0.0070, 0.0050, 16, 0.0010));
    m.use(STEEL_RAW);
    m.at([0.0236, 0.0010, 0.0460], [0.18, 0, 0], () => m.box(0.0028, 0.0052, 0.0240, 0.0011, 0.0020));
  });
  m.use(OXIDE);
  m.side(poly([[-0.0420, -0.0030], [-0.0440, -0.0360, 0.006], [-0.0330, -0.0580, 0.010], [-0.0080, -0.0650, 0.009], [0.0170, -0.0620, 0.008], [0.0360, -0.0440, 0.004], [0.0320, -0.0030]], 0.002, 4), 0.0150, {
    bevel: 0.0016, holes: [poly([[-0.0370, -0.0050], [-0.0385, -0.0350, 0.005], [-0.0290, -0.0535, 0.008], [-0.0080, -0.0600, 0.007], [0.0145, -0.0575, 0.007], [0.0310, -0.0420, 0.003], [0.0275, -0.0050]], 0.002, 4)],
  });
  m.part('trigger', [0, -0.0050, -0.0040], () => {
    m.use(STEEL_RAW);
    m.side(poly([[-0.0036, 0.0040], [0.0036, 0.0040], [0.0028, -0.0120, 0.003], [0.0060, -0.0310, 0.002], [0.0020, -0.0335, 0.0012], [-0.0046, -0.0150, 0.004]], 0.001, 3), 0.0084, { bevel: 0.0014 });
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 4; i++) m.at([0, -0.0120 - i * 0.0042, -0.0024 + i * 0.0007], null, () => m.box(0.0070, 0.0012, 0.0016, 0.0003));
  });
}

/** The grip: oxblood composition, swelled for the palm, finger ribs across its front, a brass medallion each side. */
export function grip(m: Mesher): void {
  const front = curve([[0.0215, 0.0020], [0.0290, -0.0220], [0.0330, -0.0440], [0.0400, -0.0700], [0.0480, -0.1040]], 6);
  const back = curve([[0.1100, -0.1040], [0.1030, -0.0760], [0.0985, -0.0480], [0.0880, -0.0200], [0.0840, 0.0020]], 6);
  m.use(BAKELITE);
  m.side([...front, [0.0500, -0.1090], [0.1080, -0.1090], ...back], 0.0320, { bevel: 0.0078, smooth: 60 });
  m.use(BAKELITE_DARK);
  for (let i = 0; i < 9; i++) {
    const y = -0.0220 - i * 0.0088, z = 0.0640 - y * 0.16;
    m.mirror(() => m.at([0.0157, y, z], [0.18, 0, 0], () => m.box(0.0016, 0.0032, 0.0380, 0.0007, 0.0010)));
  }
  m.use(OXIDE);
  m.at([0, -0.1110, 0.0790], null, () => m.box(0.0300, 0.0070, 0.0600, 0.0020, 0.0050));
  m.mirror(() => m.at([0.0166, -0.0980, 0.0800], AX_RIGHT, () => { m.use(BRASS); m.cyl(0.0052, 0.0016, 16, 0.0006); }));
}

/** The pad's side view: a hook back and up over the shoulder, hollow down its back. */
function pad(): V2[] {
  const back = curve([[0.4500, 0.1240], [0.4470, 0.1120], [0.4360, 0.0960], [0.4210, 0.0760], [0.4060, 0.0480], [0.4000, 0.0160], [0.4030, -0.0150], [0.4090, -0.0460], [0.4160, -0.0760]], 5);
  return [...back, [0.4120, -0.0850], [0.3940, -0.0860], [0.3860, -0.0600], [0.3790, -0.0300], [0.3740, 0.0100], [0.3730, 0.0800], [0.3770, 0.1180], [0.3880, 0.1270], [0.4080, 0.1350], [0.4300, 0.1400], [0.4430, 0.1395], [0.4490, 0.1340]];
}

export function butt(m: Mesher): void {
  // Two buffer springs between the receiver and the plate: daylight, and steel in it.
  m.mirror(() => {
    m.at([0.0150, 0.0700, BACK + 0.0060], null, () => { m.use(STEEL_RAW); m.cyl(0.0056, 0.0220, 14); coil(m, 0.0086, 0.0014, 0.0120, 3, STEEL_RAW); });
    m.at([0.0150, 0.0250, BACK + 0.0060], null, () => { m.use(STEEL_RAW); m.cyl(0.0056, 0.0220, 14); coil(m, 0.0086, 0.0014, 0.0120, 3, STEEL_RAW); });
  });
  m.use(OXIDE);
  m.side(poly([[0.3680, 0.1060, 0.003], [0.3760, 0.1240, 0.004], [0.3840, 0.1240, 0.003], [0.3800, 0.0100], [0.3850, -0.0300], [0.3990, -0.0820, 0.003], [0.3870, -0.0860, 0.003], [0.3680, -0.0060]], 0.002, 3), 0.0520, { bevel: 0.0020 });
  // The heel's drilled cheeks, a brace from the receiver's foot to the toe of the pad.
  const heel = poly([[0.3240, 0.0060], [0.3720, 0.0060], [0.3890, -0.0780, 0.004], [0.3780, -0.0860, 0.005], [0.3500, -0.0680, 0.016]], 0.004, 5);
  m.use(COAT);
  m.mirror(() => m.at([0.0190, 0, 0], null, () => m.side(heel, 0.0050, { bevel: 0.0014, holes: [circle(0.3560, -0.0130, 0.0090, 16), circle(0.3660, -0.0400, 0.0075, 14), circle(0.3730, -0.0620, 0.0055, 16)] })));
  m.use(STEEL_RAW);
  for (const [z, y] of [[0.3440, -0.0390], [0.3790, -0.0770]] as const) m.at([0, y, z], AX_RIGHT, () => m.cyl(0.0038, 0.0460, 14, 0.0008));
  m.use(F.rubber);
  m.side(pad(), 0.0580, { bevel: 0.0075, smooth: 60 });
  m.use(LEATHER_DARK);
  for (let i = 0; i < 8; i++) {
    const y = -0.0640 + i * 0.0190;
    const z = 0.3985 + 0.0085 * Math.abs(y - 0.0120) / 0.06 + Math.max(0, y - 0.0450) * 0.42;
    m.at([0, y, z], null, () => m.box(0.0480, 0.0060, 0.0050, 0.0014));
  }
}

/** The screw post under the butt: a clevis, a knurled brass sleeve that winds it up and down, a dished foot. */
export function monopod(m: Mesher): void {
  const hang = (pts: readonly (readonly [number, number, number?])[]) => [...pts].reverse();
  m.part('monopod', [0, 0, 0.2900], () => {
    m.use(OXIDE);
    m.side(poly([[-0.0260, 0.0040], [0.0260, 0.0040], [0.0240, -0.0180, 0.006], [0.0120, -0.0340, 0.008], [-0.0120, -0.0340, 0.008], [-0.0240, -0.0180, 0.006]], 0.003, 3), 0.0360, { bevel: 0.0022 });
    m.mirror(() => hexX(m, 0.0182, -0.0180, 0, 1, 0.0052, STEEL_RAW));
    m.at([0, 0, 0], AX_DOWN, () => {
      m.use(STEEL_RAW);
      m.lathe(hang([[0.0088, 0.0300, 0], ...Array.from({ length: 11 }, (_, i): [number, number, number] => [i % 2 ? 0.0088 : 0.0102, 0.0360 + i * 0.0036, 0]), [0.0088, 0.0780, 0]]), 16, { chamfer: 0 });
      m.use(OXIDE);
      m.lathe(hang([[0.0100, 0.0760, 0], [0.0196, 0.0780], [0.0206, 0.0800], [0.0206, 0.1340], [0.0196, 0.1360], [0.0100, 0.1380, 0]]), 18, { chamfer: 0.0010 });
      m.at([0, 0, 0.1070], null, () => knurl(m, 0.0212, 0.0420, OXIDE_DEEP, 20, 0.0011));
      m.use(BRASS_OLD);
      for (const z of [0.0820, 0.1320]) m.at([0, 0, z], null, () => m.cyl(0.0213, 0.0042, 20, 0.0008));
      m.use(OXIDE);
      m.lathe(hang([[0.0105, 0.1380, 0], [0.0105, 0.1470], [0.0400, 0.1540], [0.0424, 0.1556], [0.0424, 0.1580], [0.0350, 0.1630], [0.0140, 0.1660], [0, 0.1665, 0]]), 20, { chamfer: 0.0008, smooth: 50 });
    });
  });
}

/** A flat arm in side view from the hub to the knob, waisted, with a lightening slot. */
const armOutline = (l: number): V2[] => poly([[0.0100, -0.0125, 0.006], [0.0100, 0.0125, 0.006], [-0.0300, 0.0100, 0.010], [-l, 0.0135, 0.010], [-l - 0.0130, 0.0030, 0.010], [-l, -0.0075, 0.010], [-0.0300, -0.0070, 0.010]], 0.003, 4);

/** The crank: hub, arm, and a turned knob. It turns on the hub (rotation.x: up and back). */
export function crank(m: Mesher): void {
  const flank = HALF + 0.0110;
  // The toothed wheel under it: the bolt's rack drives it, on the crank and on a shot alike.
  m.part('gear', [HALF + 0.0060, HUB_Y, HUB_Z], () => {
    const n = 22;
    const teeth: V2[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, w = Math.PI / n;
      for (const [k, r] of [[-0.62, GEAR_R - 0.0020], [-0.28, GEAR_R + 0.0022], [0.28, GEAR_R + 0.0022], [0.62, GEAR_R - 0.0020]] as const) teeth.push([Math.cos(a + k * w) * r, Math.sin(a + k * w) * r]);
    }
    m.use(STEEL_RAW);
    m.at([0, 0, 0], AX_RIGHT, () => m.prism(teeth, 0.0074, { bevel: 0.0007, holes: Array.from({ length: 5 }, (_, i) => circle(Math.cos((i / 5) * Math.PI * 2) * 0.0130, Math.sin((i / 5) * Math.PI * 2) * 0.0130, 0.0036, 12)) }));
  });
  m.part('crank', [flank, HUB_Y, HUB_Z], () => {
    m.part('crankStd', [0, 0, 0], () => {
      m.use(OXIDE);
      m.at([0, 0, 0], AX_RIGHT, () => m.lathe([[0.0060, 0.0100, 0], [0.0070, 0.0125], [0.0140, 0.0125], [0.0165, 0.0100], [0.0165, 0, 0]], 20, { chamfer: 0.0010 }));
      m.use(STEEL_RAW);
      m.at([0.0125, 0, 0], AX_RIGHT, () => m.lathe([[0, 0.0014, 0], [0.0040, 0.0014], [0.0062, 0, 0]], 6, { chamfer: 0.0004 }));
      m.at([0.0062, 0, 0], null, () => m.side(armOutline(ARM), 0.0066, { bevel: 0.0016, holes: [slot(-0.0440, 0.0016, -0.0920, 0.0028, 0.0034, 6)] }));
      knob(m, ARM, 0.0100);
    });
    // The geared crank (mod `augerCrank`): a drum of planet wheels over the hub, a longer cranked arm, a big ball.
    m.part('crankGeared', [0, 0, 0], () => {
      m.at([0, 0, 0], AX_RIGHT, () => {
        m.use(BRASS);
        m.lathe([[0.0080, 0.0150, 0], [0.0250, 0.0150], [0.0282, 0.0120], [0.0282, 0.0030], [0.0250, 0.0010, 0]], 24, { chamfer: 0.0012 });
        m.at([0, 0, 0.0076], null, () => knurl(m, 0.0288, 0.0060, BRASS_OLD, 24, 0.0010));
        m.use(OXIDE_DEEP);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.at([Math.cos(a) * 0.0195, Math.sin(a) * 0.0195, 0.0152], null, () => m.cyl(0.0038, 0.0018, 6, 0.0006)); }
        m.use(OXIDE);
        m.lathe([[0, 0.0300, 0], [0.0090, 0.0300], [0.0110, 0.0280], [0.0110, 0.0150, 0]], 18, { chamfer: 0.0010 });
      });
      m.use(STEEL_RAW);
      m.at([0.0230, 0, 0], null, () => m.side(armOutline(ARM_GEARED), 0.0070, { bevel: 0.0017, holes: [slot(-0.0440, 0.0016, -0.0780, 0.0022, 0.0034, 6), slot(-0.0920, 0.0024, -0.1240, 0.0030, 0.0034, 6)] }));
      knob(m, ARM_GEARED, 0.0270);
    });
    m.part('crankGrip', [0.0350, 0.0030, -ARM], () => { /* the knob's frame: a hand socket only */ });
  });
}

/** The knob on a crank arm of length `l`, standing out from `x`: a steel spindle, a brass collar, oxblood turned like a door knob. */
function knob(m: Mesher, l: number, x: number): void {
  m.at([x, 0.0030, -l], AX_RIGHT, () => {
    m.use(STEEL_RAW);
    m.lathe([[0, 0.0200, 0], [0.0052, 0.0200], [0.0052, -0.0070, 0]], 16, { chamfer: 0.0006 });
    m.use(BRASS);
    m.lathe([[0.0052, 0.0180, 0], [0.0090, 0.0176], [0.0090, 0.0136], [0.0052, 0.0132, 0]], 16, { chamfer: 0.0005 });
    m.use(BAKELITE);
    m.lathe([[0, 0.0425, 0], [0.0080, 0.0420], [0.0170, 0.0395], [0.0222, 0.0340], [0.0232, 0.0285], [0.0208, 0.0230], [0.0130, 0.0195], [0.0090, 0.0178, 0]], 20, { chamfer: 0, smooth: 60 });
    m.use(BRASS);
    m.lathe([[0, 0.0432, 0], [0.0044, 0.0432], [0.0044, 0.0418, 0]], 14, { chamfer: 0.0003 });
  });
}

/** The bolt in its window, and the toothed rack behind it that reaches back to the crank's wheel. */
export function bolt(m: Mesher): void {
  m.part('bolt', [HALF, BORE + 0.0025, 0], () => {
    m.use(STEEL_RAW);
    m.at([0.0014, 0, 0], null, () => m.side(poly([[-0.1040, -0.0110, 0.002], [-0.1040, 0.0120, 0.002], [-0.0360, 0.0120, 0.003], [-0.0360, -0.0110, 0.003]], 0.002, 3), 0.0036, { bevel: 0.0009 }));
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 6; i++) m.at([0.0034, 0.0005, -0.0560 - i * 0.0074], [0.3, 0, 0], () => m.box(0.0010, 0.0160, 0.0026, 0.0004));
    m.use(BRASS);
    m.at([0.0026, 0.0005, -0.0420], AX_RIGHT, () => m.cyl(0.0034, 0.0024, 14, 0.0006));
    // The rack: from the bolt's tail back over the wheel.
    const y = RACK_Y - BORE - 0.0025;
    m.use(STEEL_RAW);
    m.at([0.0028, 0, 0], null, () => m.side([
      [0.2340, y + 0.0060], [-0.0380, y + 0.0060], [-0.0380, y],
      ...Array.from({ length: 41 }, (_, i): V2[] => { const z = -0.0360 + i * 0.0065; return [[z, y - 0.0002], [z + 0.0015, y - 0.0032], [z + 0.0035, y - 0.0032], [z + 0.0050, y - 0.0002]]; }).flat(), [0.2340, y],
    ], 0.0042, { bevel: 0.0004 }));
  });
  void F;
}

/** The motor drive (mod `augerMotor`): a finned electric motor strapped along the left of the receiver, its gearbox behind it, a cable forward. */
export function motor(m: Mesher): void {
  m.part('motor', [-HALF - 0.0230, 0.0470, 0], () => {
    m.at([0, 0, 0.1720], null, () => {
      m.use(OXIDE);
      m.cyl(0.0170, 0.0860, 26, 0.0020);
      m.use(OXIDE_DEEP);
      for (let i = 0; i < 9; i++) m.at([0, 0, -0.0320 + i * 0.0080], null, () => m.cyl(0.0196, 0.0030, 26, 0.0006));
      m.use(BRASS);
      m.at([0, 0, -0.0450], null, () => m.cyl(0.0120, 0.0060, 22, 0.0014));
      m.use(STEEL_RAW);
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; m.at([Math.cos(a) * 0.0135, Math.sin(a) * 0.0135, -0.0440], null, () => m.cyl(0.0022, 0.0040, 6, 0.0005)); }
    });
    for (const z of [0.1420, 0.2020]) {
      m.use(STEEL_RAW);
      m.at([0, 0, z], null, () => m.pipe(0.0206, 0.0170, 0.0060, 26));
      m.at([0.0150, 0, z], null, () => m.box(0.0180, 0.0120, 0.0070, 0.0010));
    }
    m.use(COAT);
    m.at([0.0010, -0.0010, 0.2400], null, () => m.side(poly([[-0.0230, -0.0190, 0.005], [-0.0230, 0.0190, 0.005], [0.0200, 0.0220, 0.006], [0.0260, -0.0040, 0.008], [0.0140, -0.0220, 0.006]], 0.003, 4), 0.0320, { bevel: 0.0026 }));
    m.use(STEEL_RAW);
    for (const [y, z] of [[0.0130, 0.2240], [0.0130, 0.2540], [-0.0130, 0.2240]] as const) m.at([-0.0152, y, z], AX_LEFT, () => m.cyl(0.0028, 0.0030, 6, 0.0007));
    m.use(F.rubber);
    m.tube([[-0.0010, -0.0100, 0.1260], [-0.0060, -0.0180, 0.1080], [0.0020, -0.0300, 0.0960], [0.0140, -0.0360, 0.0880]], 0.0040, { seg: 8 });
    // The drive wheel on the outside of the box: it turns with the action.
    m.part('motorGear', [-0.0180, 0.0000, 0.2400], () => {
      const teeth: V2[] = [];
      for (let i = 0; i < 14; i++) for (const [k, q] of [[-0.6, 0.0092], [-0.25, 0.0118], [0.25, 0.0118], [0.6, 0.0092]] as const) { const a = ((i + k * 0.5) / 14) * Math.PI * 2; teeth.push([Math.cos(a) * q, Math.sin(a) * q]); }
      m.use(BRASS);
      m.at([0, 0, 0], AX_LEFT, () => m.prism(teeth, 0.0050, { bevel: 0.0005, holes: [0, 1, 2].map(i => circle(Math.cos(i * 2.1) * 0.0056, Math.sin(i * 2.1) * 0.0056, 0.0018, 8)) }));
      m.use(STEEL_RAW);
      m.at([-0.0030, 0, 0], AX_LEFT, () => m.cyl(0.0030, 0.0040, 6, 0.0007));
    });
  });
}
