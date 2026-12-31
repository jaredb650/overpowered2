/** The Sabot's body: the straight upper, the trigger housing and grip, the open butt, and the bolt that runs in both flanks. */
import type { Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, slot } from '../kit/shapes';
import { hexX, knurl, rail, screwX } from '../kit/details';
import { F } from '../kit/finishes';
import {
  BLACK, BOLT, COAT, COAT_DARK, DECK, FOOT, HALF, OXIDE, OXIDE_DEEP, POLY, STEEL_RAW, STIPPLE, UPPER_BACK, UPPER_FRONT, upperCut,
} from './sabotParts';

/** One long straight box from the butt to the shroud, its flanks milled and layered. */
export function upper(m: Mesher): void {
  const len = UPPER_BACK - UPPER_FRONT, mid = (UPPER_BACK + UPPER_FRONT) / 2;
  m.use(OXIDE);
  m.at([0, 0, mid], null, () => m.front(upperCut(), len, { bevel: 0.0016, smooth: 40 }));
  // A heavier collar at each end of the action, where the pins go through.
  for (const [z, w] of [[UPPER_FRONT + 0.0110, 0.0220], [0.1660, 0.0150]] as const) m.at([0, 0, z], null, () => m.front(upperCut(0.0016), w, { bevel: 0.0012, smooth: 40 }));
  m.mirror(() => {
    // The bolt's window: dark, with a rim round it.
    m.at([HALF, 0, 0], null, () => {
      m.use(OXIDE_DEEP);
      m.side(slot(BOLT.z0, BOLT.y, BOLT.z1, BOLT.y, 0.0088, 8), 0.0030, { bevel: 0.0008, holes: [slot(BOLT.z0, BOLT.y, BOLT.z1, BOLT.y, 0.0066, 8)] });
      m.use(BLACK);
      m.side(slot(BOLT.z0, BOLT.y, BOLT.z1, BOLT.y, 0.0068, 8), 0.0008, { bevel: 0 });
    });
    // The back half in the coat: a long cheek plate with a raked front and lightening cuts.
    m.use(COAT);
    m.at([HALF + 0.0006, 0, 0], null, () => m.side(poly([
      [0.1800, 0.0345, 0.002], [0.1900, 0.0640, 0.003], [0.3120, 0.0640, 0.004], [0.3160, 0.0560, 0.003], [0.3160, 0.0345, 0.004],
    ], 0.002, 4), 0.0026, { bevel: 0.0009, holes: [0, 1, 2].map(i => poly([[0.2120 + i * 0.0300, 0.0415], [0.2190 + i * 0.0300, 0.0565], [0.2320 + i * 0.0300, 0.0565], [0.2250 + i * 0.0300, 0.0415]], 0.002, 3)) }));
    m.use(BLACK);
    m.at([HALF + 0.0002, 0.0490, 0.2520], null, () => m.box(0.0008, 0.0190, 0.0900, 0));
    // A panel and a rib under the window, a long scribed groove above the foot.
    m.use(OXIDE_DEEP);
    m.at([HALF + 0.0004, 0, 0], null, () => m.side(poly([[0.1420, 0.0345, 0.001], [0.1480, 0.0435, 0.002], [-0.0300, 0.0435, 0.002], [-0.0360, 0.0345, 0.001]], 0.001, 3), 0.0016, { bevel: 0.0006 }));
    m.use(OXIDE);
    for (let i = 0; i < 6; i++) m.at([HALF + 0.0012, 0.0390, 0.0960 + i * 0.0070], [0.35, 0, 0], () => m.box(0.0014, 0.0070, 0.0026, 0.0005));
    for (const [y, z] of [[0.0390, 0.1660], [0.0620, 0.1660], [0.0390, UPPER_FRONT + 0.0110], [0.0620, UPPER_FRONT + 0.0110]] as const) hexX(m, HALF + 0.0020, y, z, 1, 0.0030);
    for (const z of [0.1970, 0.3060]) screwX(m, HALF + 0.0019, 0.0390, z, 1, 0.0022);
  });
  m.at([HALF + 0.0013, 0.0390, 0.0300], [0, Math.PI / 2, 0], () => m.decal('serial', 0.0500, 0.0062, 0x9a968c));
  m.at([-HALF - 0.0013, 0.0390, 0.0420], [0, -Math.PI / 2, 0], () => m.decal('op2', 0.0300, 0.0066, 0x9a968c));
  // The right flank is bare of the clip: the port the cases leave by, its hinged cover hanging open under it, a raked plate ahead of it.
  m.at([HALF, 0, 0], null, () => {
    m.use(OXIDE_DEEP);
    m.side(poly([[-0.0340, 0.0440, 0.002], [-0.0260, 0.0660, 0.003], [-0.1120, 0.0660, 0.003], [-0.1200, 0.0440, 0.002]], 0.002, 4), 0.0030, { bevel: 0.0009, holes: [poly([[-0.0420, 0.0475, 0.002], [-0.0360, 0.0630, 0.002], [-0.1040, 0.0630, 0.002], [-0.1100, 0.0475, 0.002]], 0.002, 4)] });
    m.use(BLACK);
    m.at([0.0002, 0.0552, -0.0730], null, () => m.box(0.0008, 0.0160, 0.0700, 0));
    m.use(STEEL_RAW);
    m.at([0.0004, 0.0545, -0.0600], null, () => m.box(0.0012, 0.0100, 0.0420, 0.0004));
    m.use(OXIDE);
    m.at([0.0030, 0.0415, -0.0770], [0, 0, 0.35], () => m.box(0.0018, 0.0110, 0.0700, 0.0006));
    m.at([0.0022, 0.0440, -0.0770], null, () => m.cyl(0.0015, 0.0800, 10, 0.0003));
    m.use(COAT);
    m.at([0.0006, 0, 0], null, () => m.side(poly([[-0.1290, 0.0350, 0.002], [-0.1230, 0.0640, 0.003], [-0.2010, 0.0640, 0.003], [-0.2070, 0.0350, 0.002]], 0.002, 4), 0.0024, { bevel: 0.0009, holes: [0, 1, 2, 3].map(i => poly([[-0.1420 - i * 0.0145, 0.0420], [-0.1378 - i * 0.0145, 0.0570], [-0.1450 - i * 0.0145, 0.0570], [-0.1492 - i * 0.0145, 0.0420]], 0.0015, 3)) }));
    m.use(BLACK);
    m.at([0.0002, 0.0495, -0.1660], null, () => m.box(0.0008, 0.0180, 0.0600, 0));
  });
  m.at([0, DECK - 0.0002, 0], null, () => rail(m, 0.1300, UPPER_FRONT + 0.0060, 0.0205, OXIDE));
  // The cheek rest on its two posts.
  m.use(STEEL_RAW);
  for (const z of [0.2080, 0.2720]) m.at([0, DECK + 0.0060, z], [Math.PI / 2, 0, 0], () => m.cyl(0.0040, 0.0160, 12));
  m.use(POLY);
  m.at([0, DECK + 0.0165, 0.2400], null, () => m.front(poly([[-0.0165, -0.0060, 0.003], [0.0165, -0.0060, 0.003], [0.0120, 0.0060, 0.005], [-0.0120, 0.0060, 0.005]], 0.002, 4), 0.1120, { bevel: 0.0030, smooth: 50 }));
}

/** The housing under the action, the guard and the grip. It thins to nothing ahead of the trigger, so the gun stays skinny. */
export function lower(m: Mesher): void {
  m.use(COAT);
  m.side(poly([
    [0.1500, FOOT + 0.0040, 0.001], [0.1460, -0.0060, 0.006], [0.1060, -0.0190, 0.005], [-0.0500, -0.0190, 0.006], [-0.0760, -0.0020, 0.010],
    [-0.2020, 0.0120, 0.004], [-0.2080, FOOT + 0.0040, 0.001],
  ], 0.003, 5), 0.0340, { bevel: 0.0024, smooth: 45 });
  m.mirror(() => {
    m.use(COAT_DARK);
    m.at([0.0170, 0, 0], null, () => m.side(poly([[0.1300, 0.0130, 0.002], [0.1240, -0.0030, 0.003], [0.1000, -0.0120, 0.003], [-0.0440, -0.0120, 0.003], [-0.0620, 0.0010, 0.004], [-0.0560, 0.0130, 0.002]], 0.002, 4), 0.0016, { bevel: 0.0007 }));
    for (const [y, z] of [[0.0040, 0.1080], [0.0040, -0.0400]] as const) hexX(m, 0.0178, y, z, 1, 0.0032);
    // The selector and its stop.
    m.use(OXIDE);
    m.at([0.0180, 0.0010, 0.0560], [0, Math.PI / 2, 0], () => m.cyl(0.0060, 0.0030, 18, 0.0008));
    m.at([0.0200, 0.0024, 0.0470], [0.22, 0, 0], () => m.box(0.0026, 0.0050, 0.0200, 0.0010));
  });
  // Raked grip, round in the hand: a stippled core and a smooth backstrap.
  const front = curve([[0.0190, -0.0160], [0.0205, -0.0400], [0.0280, -0.0620], [0.0360, -0.0840], [0.0440, -0.1160]], 5);
  const back = curve([[0.1000, -0.1160], [0.0950, -0.0820], [0.0880, -0.0480], [0.0840, -0.0160]], 5);
  m.use(STIPPLE);
  m.side([...front, [0.0460, -0.1210], [0.0980, -0.1210], ...back], 0.0310, { bevel: 0.0072, smooth: 60 });
  m.use(POLY);
  m.at([0, -0.1230, 0.0725], null, () => m.box(0.0320, 0.0060, 0.0580, 0.0018, 0.0040));
  m.side(poly([[0.0860, -0.0170], [0.1080, -0.0170, 0.006], [0.0960, -0.0380, 0.010], [0.0900, -0.0460, 0.004]], 0.002, 4), 0.0220, { bevel: 0.0030, smooth: 50 });
  // The guard: a flat steel strap, squared off for a glove.
  m.use(OXIDE);
  m.side(poly([[-0.0440, -0.0170], [-0.0490, -0.0360, 0.006], [-0.0310, -0.0520, 0.009], [0.0260, -0.0520, 0.010], [0.0480, -0.0230, 0.004], [0.0480, -0.0170]], 0.002, 5), 0.0120, {
    bevel: 0.0014, holes: [poly([[-0.0400, -0.0190], [-0.0425, -0.0340, 0.005], [-0.0280, -0.0470, 0.007], [0.0210, -0.0470, 0.008], [0.0400, -0.0225, 0.003], [0.0410, -0.0190]], 0.002, 5)],
  });
  m.part('trigger', [0, -0.0180, -0.0020], () => {
    m.use(STEEL_RAW);
    m.side(poly([[-0.0036, 0.0020], [0.0036, 0.0020], [0.0020, -0.0090, 0.002], [0.0040, -0.0210, 0.0015], [0.0005, -0.0222, 0.001], [-0.0036, -0.0096, 0.003]], 0.001), 0.0066, { bevel: 0.0008 });
  });
  // The two-way trigger (mod `sabotBinary`): a flat red-black shoe with a second face, and its timer block behind the guard.
  m.part('triggerTwo', [0, -0.0180, -0.0020], () => {
    m.use(F.bureauRed);
    m.side(poly([[-0.0052, 0.0010], [-0.0024, 0.0010], [-0.0024, -0.0232, 0.001], [-0.0062, -0.0232, 0.001]], 0.0008), 0.0088, { bevel: 0.0009 });
    m.use(STEEL_RAW);
    for (let i = 0; i < 4; i++) m.at([0, -0.0060 - i * 0.0040, -0.0062], null, () => m.box(0.0080, 0.0012, 0.0010, 0.0002));
  });
  m.part('timer', [0, 0, 0], () => m.mirror(() => {
    m.use(OXIDE_DEEP);
    m.at([0.0186, -0.0040, 0.0080], null, () => m.side(poly([[-0.0200, -0.0070], [0.0180, -0.0070], [0.0220, 0.0060], [-0.0160, 0.0060]], 0.002, 3), 0.0060, { bevel: 0.0012 }));
    m.use(STEEL_RAW);
    for (const z of [-0.0040, 0.0060, 0.0160]) m.at([0.0218, -0.0044, z], [0, Math.PI / 2, 0], () => m.cyl(0.0026, 0.0012, 12, 0.0004));
  }));
}

/** The open butt: a bare bent frame under the upper, two buffer rods behind it, a ribbed pad. */
export function butt(m: Mesher): void {
  m.use(COAT);
  m.side(poly([
    [0.1560, FOOT + 0.0030, 0.002], [0.3230, FOOT + 0.0030, 0.002], [0.3290, -0.0660, 0.006], [0.3080, -0.0780, 0.008], [0.2860, -0.0600, 0.012], [0.2300, -0.0020, 0.016], [0.1660, 0.0080, 0.006],
  ], 0.003, 6), 0.0200, {
    bevel: 0.0022, smooth: 45,
    holes: [poly([[0.2280, 0.0110, 0.004], [0.3090, 0.0110, 0.005], [0.3120, -0.0560, 0.004], [0.3040, -0.0590, 0.005], [0.2900, -0.0420, 0.012], [0.2460, 0.0040, 0.012]], 0.004, 5)],
  });
  m.use(STEEL_RAW);
  m.mirror(() => m.at([0.0115, 0.0520, UPPER_BACK + 0.0090], null, () => m.cyl(0.0046, 0.0260, 14)));
  m.use(OXIDE);
  m.at([0, 0.0060, UPPER_BACK + 0.0165], null, () => m.front(rect(-0.0175, -0.0880, 0.0175, 0.0820, 0.0080, 5), 0.0080, { bevel: 0.0018 }));
  m.use(F.rubber);
  m.at([0, 0.0060, UPPER_BACK + 0.0280], null, () => m.front(rect(-0.0190, -0.0900, 0.0190, 0.0840, 0.0100, 5), 0.0160, { bevel: 0.0050, smooth: 50 }));
  for (let i = 0; i < 9; i++) m.at([0, -0.0660 + i * 0.0180, UPPER_BACK + 0.0362], null, () => m.box(0.0300, 0.0050, 0.0020, 0.0008));
  // The spike under the toe, folded.
  m.use(OXIDE);
  m.at([0, -0.0620, 0.3020], [0.9, 0, 0], () => { m.cyl(0.0060, 0.0360, 14); m.at([0, 0, 0.0080], null, () => knurl(m, 0.0078, 0.0140, OXIDE_DEEP, 16, 0.0007)); });
}

/** The bolt carrier, seen through both windows, and its handle on the player's side. It slams the length of the window on a shot. */
export function bolt(m: Mesher): void {
  m.part('bolt', [0, BOLT.y, 0], () => {
    m.mirror(() => m.at([HALF + 0.0006, 0, 0], null, () => {
      m.use(STEEL_RAW);
      m.side(slot(BOLT.z0 + 0.0010, 0, 0.0460, 0, 0.0056, 8), 0.0016, { bevel: 0.0004 });
      m.use(OXIDE_DEEP);
      for (let i = 0; i < 5; i++) m.at([0.0010, 0, 0.0100 + i * 0.0068], null, () => m.box(0.0008, 0.0090, 0.0022, 0.0002));
    }));
    // The handle: a stalk, a bent arm and a turned knob a gloved hand can find.
    m.at([-HALF - 0.0010, 0, 0.0380], null, () => {
      m.use(OXIDE);
      m.at([-0.0070, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.0160, 14));
      m.use(STEEL_RAW);
      m.at([-0.0200, 0, 0], [0, -Math.PI / 2, 0], () => m.lathe([[0.0044, -0.0070, 0], [0.0082, -0.0060], [0.0092, 0.0000], [0.0080, 0.0070], [0.0040, 0.0094], [0, 0.0096, 0]].reverse() as [number, number, number?][], 20, { chamfer: 0.0008 }));
      m.at([-0.0190, 0, 0], [0, Math.PI / 2, 0], () => knurl(m, 0.0094, 0.0050, OXIDE_DEEP, 18, 0.0007));
    });
  });
  void circle;
}
