/** What goes on the Ultramag's muzzle and under its dust cover: the suppressor, the compensator (either upper's) and the laser module. */
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { circle, ngon, poly, slotRow, type P2 } from '../kit/shapes';
import { screwX } from '../kit/details';
import { hyperCompBody } from './ultramagHyper';
import {
  BARREL, BORE, CAN_BOT, CAN_LEN, CAN_SHROUD, CAN_TITANIUM, CAN_TOP, CAN_W, COMP_LEN, COMP_NITRIDE, FRAME, FW, GUNMETAL, HYPER_CAN_GAP, HYPER_DARK,
  HYPER_MUZZLE, HYPER_NOSE, MUZZLE, STEEL, STEEL_DARK, SW, SY0, SY1, YB, flute, frameRing,
} from './ultramagParts';

/**
 * An oversized brutalist offset-monolith suppressor on a heavy barrel stub: eccentric chamfered carbon-weave body hanging deep
 * below the bore so its top stays under the sight line, machined dark-titanium QD locking collar and mid-body structural clamp,
 * vented armor flanks with fluted belly ribs over a recessed red inset line, anti-glare top sight channel, and recessed muzzle crown.
 */
export function suppressor(m: Mesher): void {
  m.part('can', [0, BORE, MUZZLE], () => {
    const section = (w: number, top: number, bot: number, cTop: number, cBot: number) => poly([
      [-w + cBot, -bot], [w - cBot, -bot],
      [w, -bot + cBot], [w, top - cTop],
      [w - cTop, top], [-w + cTop, top],
      [-w, top - cTop], [-w, -bot + cBot],
    ], 0.0018, 2);

    // Heavy threaded barrel adapter stub & stainless indexing shoulder emerging from the Ultramag muzzle.
    m.use(BARREL);
    m.at([0, 0, -0.005], null, () => m.cyl(0.0114, 0.014, 18, 0.0004));
    m.use(STEEL);
    m.at([0, 0, -0.0055], null, () => m.cyl(0.014, 0.0036, 18, 0.0004));

    // Rear quick-detach machined dark-titanium locking collar: stepped transition mating tightly to the Ultramag front face.
    m.use(CAN_TITANIUM);
    m.at([0, 0, -0.01], null, () => m.front(section(CAN_W - 0.0052, CAN_TOP - 0.0028, CAN_BOT - 0.018, 0.0075, 0.007), 0.009, { bevel: 0.0016 }));
    m.at([0, 0, -0.0265], null, () => m.front(section(CAN_W - 0.0016, CAN_TOP - 0.0014, CAN_BOT - 0.0065, 0.009, 0.0085), 0.026, { bevel: 0.0016 }));
    // Deep radial grip grooves milled around the locking collar flanks + stainless QD latch tab.
    m.use(F.black);
    m.mirror(() => {
      for (let i = 0; i < 5; i++) {
        m.at([CAN_W - 0.0015, -0.018, -0.018 - i * 0.0042], null, () => m.box(0.0008, CAN_TOP + CAN_BOT - 0.028, 0.0016, 0));
      }
    });
    m.use(STEEL);
    m.mirror(() => m.at([CAN_W - 0.001, -0.036, -0.0265], null, () => m.box(0.0018, 0.0085, 0.014, 0.0006)));
    m.mirror(() => screwX(m, CAN_W - 0.0014, -0.003, -0.0265, 1, 0.0022, STEEL_DARK));

    // Continuous dark recessed pressure-vessel core spanning both baffle modules.
    const zStart = -0.039;
    const zEnd = -CAN_LEN + 0.038; // -0.312
    const zMidA = -0.172;
    const zMidB = -0.199;
    m.use(FRAME);
    m.at([0, 0, (zStart + zEnd) / 2], null, () => m.front(section(CAN_W - 0.0034, CAN_TOP - 0.0024, CAN_BOT - 0.0024, 0.0092, 0.009), zStart - zEnd + 0.002, { bevel: 0.0014 }));

    // Twin chamfered matte carbon/anodized outer shroud modules (rear expansion chamber & forward baffle housing).
    const moduleBody = (za: number, zb: number, vents: number) => {
      const len = za - zb;
      const zc = (za + zb) / 2;
      m.use(CAN_SHROUD);
      m.at([0, 0, zc], null, () => m.front(section(CAN_W - 0.0012, CAN_TOP - 0.0016, CAN_BOT - 0.0008, 0.0096, 0.0095), len, { bevel: 0.0018 }));
      // Sculpted titanium flank armor plates with slanted cooling vents over a dark recessed chamber.
      m.use(F.black);
      m.mirror(() => m.at([CAN_W - 0.0022, -0.007, zc], null, () => m.box(0.0008, 0.026, len - 0.012, 0)));
      m.use(CAN_TITANIUM);
      m.mirror(() => m.at([CAN_W - 0.0008, 0, 0], null, () => m.side(poly([
        [za - 0.004, -0.022], [za - 0.004, 0.0075], [zb + 0.004, 0.0075], [zb + 0.004, -0.022],
      ], 0.0018, 2), 0.0026, { bevel: 0.0007, holes: slotRow(za - 0.018, -0.007, zb + 0.018, -0.007, vents, 0.0175, 0.0046, 1.22) })));
      // Deep lower expansion-belly flute channel with twin machined cooling ribs and a thin glowing red accent line.
      m.use(F.black);
      m.mirror(() => m.at([CAN_W - 0.0014, -0.0375, zc], null, () => m.box(0.0008, 0.019, len - 0.01, 0)));
      m.glow('accent', () => m.mirror(() => m.at([CAN_W - 0.001, -0.0375, zc], null, () => m.box(0.0004, 0.0012, len - 0.016, 0))));
      m.use(CAN_TITANIUM);
      m.mirror(() => {
        for (const ry of [-0.0312, -0.0438]) {
          m.at([CAN_W - 0.0004, ry, zc], null, () => m.box(0.0022, 0.0042, len - 0.01, 0.0007));
        }
      });
      // Top spine twin chamfered side rails framing a dark anti-glare sight trough with milled anti-mirage cross-ribs.
      m.use(CAN_TITANIUM);
      m.mirror(() => m.at([0.0118, CAN_TOP - 0.001, zc], null, () => m.box(0.0068, 0.002, len - 0.004, 0.0006)));
      m.use(F.black);
      m.at([0, CAN_TOP - 0.0021, zc], null, () => m.box(0.0148, 0.0008, len - 0.004, 0));
      m.use(CAN_SHROUD);
      for (let i = 0; i < 4; i++) {
        const rz = za - 0.016 - (i / 3) * (len - 0.032);
        m.at([0, CAN_TOP - 0.0015, rz], null, () => m.box(0.0132, 0.0012, 0.0036, 0.0003));
      }
      // Heavy machined ventral keel skid bar with transverse cooling slots along the underside.
      m.use(CAN_TITANIUM);
      m.at([0, -CAN_BOT + 0.0002, zc], null, () => m.box(0.025, 0.0026, len - 0.006, 0.0008));
      m.use(F.black);
      for (let i = 0; i < 4; i++) {
        const kz = za - 0.018 - (i / 3) * (len - 0.036);
        m.at([0, -CAN_BOT - 0.0009, kz], null, () => m.box(0.022, 0.0008, 0.0036, 0));
      }
    };

    moduleBody(zStart - 0.002, zMidA, 6);
    moduleBody(zMidB, zEnd, 5);

    // Mid-body machined dark-titanium structural clamp collar joining the two baffle modules.
    const zMid = (zMidA + zMidB) / 2;
    m.use(CAN_TITANIUM);
    m.at([0, 0, zMid], null, () => m.front(section(CAN_W + 0.0004, CAN_TOP - 0.0004, CAN_BOT + 0.0006, 0.01, 0.0095), zMidA - zMidB + 0.004, { bevel: 0.0018 }));
    m.use(F.black);
    m.mirror(() => m.at([CAN_W + 0.0005, -0.023, zMid], null, () => m.box(0.0006, 0.022, 0.016, 0)));
    m.mirror(() => {
      screwX(m, CAN_W + 0.0005, -0.004, zMid, 1, 0.0022, STEEL_DARK);
      screwX(m, CAN_W + 0.0005, -0.042, zMid, 1, 0.0022, STEEL_DARK);
    });

    // Heavy stepped front end-cap, angled nose shroud, lower baffle plug detail, and recessed circular muzzle crown.
    const zCap0 = zEnd; // -0.312
    const zCap1 = -CAN_LEN + 0.015; // -0.335
    const zNose = -CAN_LEN + 0.0055; // -0.3445
    m.use(CAN_TITANIUM);
    m.at([0, 0, (zCap0 + zCap1) / 2], null, () => m.front(section(CAN_W, CAN_TOP - 0.0004, CAN_BOT, 0.01, 0.0095), zCap0 - zCap1, { bevel: 0.0018, holes: [circle(0, 0, 0.0098, 20)] }));
    m.mirror(() => {
      screwX(m, CAN_W + 0.0001, -0.004, (zCap0 + zCap1) / 2, 1, 0.0022, STEEL_DARK);
      screwX(m, CAN_W + 0.0001, -0.04, (zCap0 + zCap1) / 2, 1, 0.0022, STEEL_DARK);
    });
    m.use(CAN_SHROUD);
    m.at([0, 0, (zCap1 + zNose) / 2 + 0.001], null, () => m.front(section(CAN_W - 0.0024, CAN_TOP - 0.002, CAN_BOT - 0.005, 0.0094, 0.009), zCap1 - zNose + 0.002, { bevel: 0.002, holes: [circle(0, 0, 0.0098, 20)] }));
    // Lower front baffle-chamber plug detail on the deep monolith nose face.
    m.use(F.black);
    m.at([0, -0.033, zNose - 0.0002], null, () => m.box(0.025, 0.019, 0.001, 0));
    m.use(CAN_TITANIUM);
    m.at([0, -0.033, zNose - 0.0009], null, () => m.box(0.02, 0.014, 0.0018, 0.0006));
    m.use(STEEL_DARK);
    m.at([0, -0.033, zNose - 0.0018], null, () => m.cyl(0.0042, 0.0014, 6, 0.0003));
    // Machined circular muzzle aperture crown protruding cleanly to -CAN_LEN, with stainless inner chamfer and deep dark bore.
    m.use(CAN_TITANIUM);
    m.lathe([
      [0.0136, zCap1 + 0.001, 0],
      [0.0136, zNose - 0.0005, 0.0008],
      [0.0118, -CAN_LEN + 0.0005, 0.0007],
      [0.0094, -CAN_LEN + 0.0005, 0.0004],
      [0.0094, zNose + 0.001, 0],
    ], 22);
    m.use(STEEL);
    m.lathe([
      [0.0094, -CAN_LEN + 0.0018, 0],
      [0.0094, -CAN_LEN, 0.0004],
      [0.0076, -CAN_LEN, 0.0004],
      [0.0076, -CAN_LEN + 0.0025, 0],
    ], 20);
    m.use(F.black);
    m.lathe([
      [0.0076, -CAN_LEN + 0.0022, 0],
      [0.0074, zCap0 + 0.004, 0],
      [0, zCap0 + 0.005, 0],
    ], 16);
    // Four spanner-wrench relief notches around the muzzle crown face.
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      m.at([Math.cos(a) * 0.0112, Math.sin(a) * 0.0112, -CAN_LEN + 0.0007], [0, 0, a], () => m.box(0.0028, 0.0016, 0.0018, 0));
    }
    // On the Twin Tail the can butts against the jaw's nose, ahead of the muzzle: the barrel runs out over the jaw's step to it.
    m.part('canHyper', [0, 0, 0], () => {
      m.use(HYPER_DARK);
      const reach = HYPER_MUZZLE - HYPER_NOSE - HYPER_CAN_GAP;
      m.at([0, 0, reach / 2 + 0.001], null, () => m.front(ngon(0, 0, 0.0112, 8, Math.PI / 8), reach + 0.002, { bevel: 0.0006, smooth: 2 }));
    });
  });
}

/**
 * A ramjet compensator on the same barrel stub as the can, carrying the gun's own lines forward: over the bore it is the slide's
 * section (its flats, facets and corners) in a darker nitride, under it the frame's width and flute in the frame's black, its foot
 * raked back with a lightening window cut through. Three deep ports cut down through the top, each deeper than the last toward
 * the muzzle, their chambers dark, the rails beside them (the slide's facets) cut down with them so the steps show from the side.
 * A steel crown round the bore.
 */
export function compensator(m: Mesher): void {
  m.part('comp', [0, BORE, MUZZLE], () => {
    m.use(BARREL);
    m.at([0, 0, -0.004], null, () => m.cyl(0.0106, 0.01, 18, 0.0004));
    // Two bodies on the one stub: the stock gun's, and the Hyper Mag's own, shown in its place while that is fitted.
    m.at([0, -BORE, 0], null, () => {
      m.part('compStd', [0, 0, 0], () => compBody(m));
      m.part('compHyper', [0, 0, 0], () => hyperCompBody(m));
    });
  });
}

/** The compensator in the slide's frame (y from the frame's origin, z from the muzzle face). */
function compBody(m: Mesher): void {
  const z0 = -0.0008;
  const z1 = -COMP_LEN;
  const span = (a: number, b: number, fn: () => void) => m.at([0, 0, (a + b) / 2], null, fn);
  /** The ports' half width, where their walls meet the facets, and each port's span and floor: deeper toward the muzzle. */
  const pw = 0.0125;
  const rim = 0.0651;
  /** Each port's span, its floor, and how far down it cuts the rails beside it: all deeper toward the muzzle. */
  const ports: [number, number, number, number][] = [
    [-0.012, -0.028, BORE - 0.009, 0.0585], [-0.034, -0.051, BORE - 0.0135, 0.0555], [-0.057, -0.072, BORE - 0.018, 0.0525],
  ];
  const floor = Math.min(...ports.map(p => p[2]));
  m.use(COMP_NITRIDE);
  // Under the ports, the slide's section to the deepest floor, in one piece.
  span(z0, z1, () => m.front(poly([[-SW + 0.0016, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.005], [SW, floor, 0], [-SW, floor, 0], [-SW, SY0 + 0.005]], 0.0016), z0 - z1, { bevel: 0.0018 }));
  // Over it a rail each side, the slide's flank and facet; beside each port cut down, so the steps show in the side view.
  const rail = poly([[pw, floor, 0], [SW, floor, 0], [SW, 0.053], [SW - 0.0042, 0.0635, 0.003], [pw, rim, 0.0006]], 0.0016);
  const cutRail = (y: number) => poly([[pw, floor, 0], [SW, floor, 0], [SW, y, 0.0014], [pw, y, 0.0006]], 0.0016);
  // Between the rails: the solid bars round the bore, and a floor under each port up to its depth.
  const middle = (top: number) => poly([[-pw, floor, 0], [pw, floor, 0], [pw, rim, 0], [SW - 0.0085, SY1, 0.004], [-SW + 0.0085, SY1, 0.004], [-pw, rim, 0]].map(p => [p[0], Math.min(p[1], top), p[2]] as P2), 0.0016);
  const bars: [number, number][] = [[z0, ports[0]![0]], [ports[0]![1], ports[1]![0]], [ports[1]![1], ports[2]![0]], [ports[2]![1], z1]];
  for (const [a, b] of bars) {
    span(a, b, () => {
      m.front(middle(SY1 + 1), a - b, { bevel: 0.0016, holes: [circle(0, BORE, 0.0072, 20)] });
      m.mirror(() => m.front(rail, a - b, { bevel: 0.0016 }));
    });
  }
  for (const [a, b, y, cut] of ports) {
    span(a, b, () => {
      if (y > floor + 0.0005) m.front(poly([[-pw, floor, 0], [pw, floor, 0], [pw, y, 0], [-pw, y, 0]], 0.001), a - b, { bevel: 0.0006 });
      m.mirror(() => m.front(cutRail(cut), a - b, { bevel: 0.0012 }));
    });
  }
  // The chambers' walls and floors in black, a rim's width down from the top so the chamfered edges stay bright.
  m.use(F.black);
  for (const [a, b, y, cut] of ports) {
    const len = a - b - 0.0036;
    const h = rim - y - 0.0035;
    const side = cut - y - 0.0028;
    m.mirror(() => m.at([pw - 0.0003, y + side / 2, (a + b) / 2], null, () => m.box(0.0006, side, len, 0.0001)));
    for (const z of [a - 0.0003, b + 0.0003]) m.at([0, y + h / 2, z], null, () => m.box(pw * 2 - 0.0036, h, 0.0006, 0.0001));
    m.at([0, y + 0.0003, (a + b) / 2], null, () => m.box(pw * 2 - 0.001, 0.0006, len, 0.0001));
  }
  // The crown: a bright steel ring set into the front face round the bore.
  m.use(STEEL);
  m.at([0, BORE, z1 - 0.0002], null, () => m.lathe([[0.0072, 0.0016, 0], [0.0094, 0.0012], [0.0098, -0.0006], [0.0072, -0.0006, 0]], 22));
  // Under the slide: the frame's own section carried on, flutes and all, its nose rolled under.
  m.use(FRAME);
  const zs = [z0, z0 - 0.0008, -0.030, z1 + 0.018, z1 + 0.012, z1 + 0.007, z1 + 0.003, z1 + 0.0008, z1];
  m.loft(zs.map(z => {
    const d = Math.max(0, 1 - (z - z1) / 0.018);
    const up = 0.0200 * (1 - Math.sqrt(1 - d * d));
    return frameRing(z, YB + up, 0.0125 - up * 0.3, y => FW - flute(z, y, 1), SY0 + 0.0002, z > z0 - 0.0004 ? -0.0006 : z < z1 + 0.0004 ? -0.0012 : 0);
  }).reverse(), { capStart: true, capEnd: true });
  m.mirror(() => {
    screwX(m, FW - 0.0002, -0.0200, -0.0090, 1, 0.0024, STEEL_DARK);
    screwX(m, FW - 0.0002, 0.0170, -0.0090, 1, 0.0019, STEEL_DARK);
  });
}

/** A laser module under the dust cover: a squared housing on a clamp, the lens and its pinpoint, two pressure pads. */
export function laser(m: Mesher): void {
  m.part('lam', [0, YB, -0.236], () => m.scaled(1.25, () => {
    m.use(FRAME);
    m.at([0, -0.003, 0], null, () => m.box(0.03, 0.006, 0.062, 0.0012, 0.002));
    m.side(poly([[0.032, -0.005], [0.032, -0.02, 0.004], [-0.026, -0.022, 0.004], [-0.034, -0.012, 0.004], [-0.034, -0.005]], 0.0015), 0.028, { bevel: 0.0018 });
    m.use(GUNMETAL);
    m.mirror(() => m.at([0.0142, 0, 0], null, () => m.side(poly([[0.026, -0.008], [0.026, -0.018], [-0.022, -0.019], [-0.026, -0.012], [-0.026, -0.008]], 0.0012), 0.0016, { bevel: 0.0005 })));
    m.use(STEEL);
    m.mirror(() => m.at([0.0148, -0.0135, 0.02], null, () => m.box(0.0016, 0.006, 0.008, 0.0005)));
    // The lens in a black bezel on the front face, and beside it the dark eye of the second emitter.
    m.use(F.black);
    m.at([-0.006, -0.0135, -0.0345], null, () => m.cyl(0.0058, 0.003, 18, 0.0005));
    m.at([0.0075, -0.0135, -0.0345], null, () => m.cyl(0.0034, 0.003, 14, 0.0004));
    m.glass(() => m.at([-0.006, -0.0135, -0.0362], null, () => m.cyl(0.0046, 0.0006, 18, 0)));
    m.glow('laser', () => m.at([-0.006, -0.0135, -0.0366], null, () => m.cyl(0.0011, 0.0003, 10, 0)));
  }));
}
