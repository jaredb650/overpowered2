/** The Ultramag's magazine, its extended one, the rounds in it and the competition magwell. Stations and finishes: ultramagParts.ts. */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { poly } from '../kit/shapes';
import { round } from './common';
import { screwX } from '../kit/details';
import { collar, gripAt } from './ultramagFrame';
import {
  BLACK, BULLET, CASE, FEED_Y, FEED_Z, FRAME, GUNMETAL, LEVER, MAG_Y, MAG_Z, OXBLOOD, ROUND_R, STEEL, STEEL_DARK, rounded, steps,
} from './ultramagParts';

/** The body leans with the grip. */
const LEAN = -0.26;

/** The base pad under the grip, its lower face `t` down the grip's own line. */
function pad(m: Mesher, t: number): void {
  m.use(FRAME);
  collar(m, [[t, 0.0036], [t + 0.006, 0.0056], [t + 0.014, 0.0062], [t + 0.050, 0.0066], [t + 0.062, 0.0054], [t + 0.068, 0.0030]]);
  m.use(OXBLOOD);
  collar(m, [[t + 0.022, 0.0060], [t + 0.023, 0.0068], [t + 0.031, 0.0069], [t + 0.032, 0.0060]], false);
  // A lip at the toe for the hand that strips it out.
  m.use(STEEL_DARK);
  const p = gripAt(t + 0.066, 0, 0.0040);
  m.at([0, p[1] + 0.0020, p[2] + 0.0010], [0.25, 0, 0], () => m.box(0.0200, 0.0032, 0.0042, 0.0010));
}

export function magazine(m: Mesher): void {
  m.part('mag', [0, MAG_Y, MAG_Z], () => {
    m.at([0, 0, 0], [LEAN, 0, 0], () => {
      // A folded steel box: rounded back and front, drawn in at the lips, a rib pressed down each side.
      m.use(STEEL_DARK);
      const cutAt = (y: number, w: number, l: number): V3[] => rounded([[w * 0.72, -l, 0.004], [w, -l + 0.006, 0.004], [w, l - 0.006, 0.004], [w * 0.72, l, 0.004]]).map(([x, z]): V3 => [x, y, z]);
      m.loft([cutAt(-0.166, 0.0122, 0.0282), cutAt(-0.012, 0.0122, 0.0282), cutAt(-0.004, 0.0112, 0.0276), cutAt(0.0010, 0.0094, 0.0270)], { capStart: true, capEnd: true, flip: true });
      m.mirror(() => {
        m.use(GUNMETAL);
        m.at([0.0122, -0.080, 0.0130], null, () => m.box(0.0012, 0.142, 0.0050, 0.0005));
        // Witness holes with the cases behind them.
        for (let i = 0; i < 6; i++) {
          m.at([0.0122, -0.034 - i * 0.0190, -0.0085], [0, Math.PI / 2, 0], () => {
            m.use(BLACK);
            m.cyl(0.0034, 0.0006, 14, 0);
            m.use(F.brass);
            m.cyl(0.0024, 0.0010, 12, 0.0004);
          });
        }
        // The feed lips, rolled in over the top round.
        m.use(STEEL);
        m.at([0.0092, 0.0022, 0.0060], [0, 0, 0.45], () => m.box(0.0020, 0.0062, 0.0380, 0.0007));
      });
    });
    m.at([0, -MAG_Y, -MAG_Z], null, () => pad(m, 1.012));
    // The extended magazine (four more rounds): a sleeve that carries the grip's own shape on down past the stock pad, slotted so the
    // stack shows, and a second pad under it. Built on to the stock one, so the shop's studio, which poses the gun without its clip,
    // shows it right.
    m.part('magExt', [0, 0, 0], () => m.at([0, -MAG_Y, -MAG_Z], null, () => {
      m.use(FRAME);
      collar(m, [[1.070, 0.0020], [1.076, 0.0032], ...steps(1.10, 1.38, 7).map((t): [number, number] => [t, 0.0032]), [1.400, 0.0032]]);
      m.mirror(() => {
        for (let i = 0; i < 3; i++) {
          const p = gripAt(1.145 + i * 0.085, 1.50, 0.0032);
          m.at([p[0] - 0.0002, p[1], p[2]], [LEAN + 0.02, 0, 0], () => {
            m.use(BLACK);
            m.side(poly([[-0.0170, -0.0034], [0.0170, -0.0034], [0.0170, 0.0034], [-0.0170, 0.0034]], 0.0033, 5), 0.0012, { bevel: 0 });
            m.use(F.brass);
            m.at([-0.0007, 0, 0.0030], null, () => m.cyl(0.0026, 0.0200, 12, 0.0004));
            m.use(F.copper);
            m.at([-0.0007, 0, -0.0102], null, () => m.lathe([[0.0024, 0.0035, 0], [0.0021, -0.0010, 0], [0.0006, -0.0040, 0], [0, -0.0042, 0]], 12));
          });
        }
      });
      pad(m, 1.402);
    }));
    // The rest of the stack under the top round, so the well is never empty when the top one climbs out.
    m.part('stack', [0, FEED_Y - MAG_Y - 0.0144, FEED_Z - MAG_Z + 0.004], () => round(m, ROUND_R, CASE, BULLET));
    m.part('feedRound', [0, FEED_Y - MAG_Y, FEED_Z - MAG_Z], () => round(m, ROUND_R, CASE, BULLET));
  });
}

/** The competition magwell (`ultramagMagwell`): a funnel that grows out of the grip's own lines round the magazine's foot, its mouth dark. */
export function magwell(m: Mesher): void {
  m.part('magwell', [0, 0, 0], () => {
    m.use(LEVER);
    collar(m, [[0.880, 0.0048], [0.886, 0.0066], [0.905, 0.0070], [0.945, 0.0086], [0.990, 0.0122], [1.030, 0.0158], [1.040, 0.0156], [1.043, 0.0140], [1.036, 0.0124], [1.000, 0.0092], [0.985, 0.0060]], false);
    m.use(GUNMETAL);
    collar(m, [[0.866, 0.0046], [0.869, 0.0064], [0.880, 0.0064], [0.883, 0.0046]], false);
    m.mirror(() => {
      const p = gripAt(0.925, 1.75, 0.0074);
      screwX(m, p[0], p[1], p[2], 1, 0.0026, STEEL_DARK);
    });
  });
}
