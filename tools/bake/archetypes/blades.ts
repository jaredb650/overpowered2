/**
 * The two swordsmen's bodies under their armour (docs/notes/duelists.md): what a plate shot away uncovers. The Elites' own
 * insides: ribbed knit, bolted frame, rams, lines of dark blood, and a head that was a man's. The armour and the swords are
 * built in code (src/characters/blade).
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { cyborg } from './cyborg';
import type { Mat, Model } from '../model';
import { add, blend, capsule, cone, cut, cyl, ellipsoid, mix, rbox, sphere, torus, type V3 } from '../sdf';
import { humanHead } from '../parts/body';
import { headP } from '../parts/gear';
import { leather, steel } from '../parts/materials';
import { B, type Sk } from '../parts/skeleton';
import { bared, bloodLine, carbon, gunmetal, hitOn, knit, lensGlass, plateBox, port, redGlow, ruin, sides, stitches } from '../parts/elite';
import { clothedBody } from './soldiers';

function frame(m: Model, sk: Sk, mass: number, waist = 1): Record<string, Socket> {
  const { sockets } = clothedBody(m, sk, { suit: knit(0.12), mass, waist, folds: 0.4, glove: leather(0x0e0e11), bootMat: leather(0x0b0b0e), handsL: 'grip' });
  for (const s of sides) m.paint(ellipsoid(sk.p(sk.legBones(s).foot, 0, -0.015, 0.16), [0.09, 0.09, 0.08]), leather(0x0f0f12));
  const under = m.snapshot();
  const W = sk.pos[B.upperArmL]![0] / 0.2;
  cyborg(m, sk, {
    W,
    front: (y, x = 0) => hitOn(under, [x, y, 0.5], [0, 0, -1])[2],
    back: (y, x = 0) => hitOn(under, [x, y, -0.5], [0, 0, 1])[2],
  }, mass);
  // Shorts of gunmetal links over the hips, where the skirts hang from.
  for (const s of sides) {
    const { thigh, shin } = sk.legBones(s);
    m.add(torus(mix(sk.pos[thigh]!, sk.pos[shin]!, 0.12), [s * 0.1, 1, 0], 0.104 * Math.sqrt(mass), 0.012), gunmetal(0.2), thigh, { rigid: true });
  }
  return sockets;
}

const glowOf = (c: V3, strength: number): Mat => ({ albedo: c, rough: 0.35, emissive: strength, detail: 2 });

export function retainer(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const sockets = frame(m, sk, 0.98);
  // Shaved, seamed over the crown, one eye still his. The lower jaw went; a socket for the mask is bolted where it was.
  const P = headP(sk);
  humanHead(m, sk, ruin(0.55), { gaunt: 1, eyeMat: { albedo: [0.66, 0.62, 0.58], rough: 0.16 } });
  bared(m, ellipsoid(P(0, 0.018, 0.082), [0.05, 0.036, 0.034]), B.head, torus(P(0, 0.022, 0.092), [0, -0.1, 1], 0.045, 0.0062));
  m.add(blend(0.01, capsule(P(-0.048, 0.004, 0.066), P(0, -0.018, 0.098), 0.0135), capsule(P(0.048, 0.004, 0.066), P(0, -0.018, 0.098), 0.0135)), gunmetal(0.5), B.head, { rigid: true });
  for (const s of sides) {
    m.add(cyl(P(s * 0.07, 0.03, 0.03), P(s * 0.094, 0.03, 0.03), 0.021, 0.004), gunmetal(0.3), B.head, { rigid: true });
    port(m, P(s * 0.05, 0.152, 0.058), [s * 0.6, 0.6, 0.6], B.head, 0.0115, true);
    bloodLine(m, [P(s * 0.05, 0.154, 0.064), P(s * 0.088, 0.13, 0.02), P(s * 0.082, 0.05, -0.05), P(s * 0.05, -0.04, -0.06)], B.head, 0.0075);
  }
  // The left eye is a lens.
  m.add(cyl(P(0.036, 0.09, 0.08), P(0.036, 0.09, 0.108), 0.0195, 0.004), gunmetal(0.3), B.head, { rigid: true });
  m.add(ellipsoid(P(0.036, 0.09, 0.107), [0.0135, 0.0135, 0.0055]), redGlow(1), B.head, { rigid: true });
  stitches(m, P(0, 0.203, 0.03), P(0, 0.168, -0.09), [0, 1, 0], B.head, 7, 0.013);
  for (let i = 0; i < 3; i++) m.add(plateBox(P(0, 0.15 - i * 0.036, -0.104 + i * 0.004), [0.019, 0.013, 0.012], [0, 0, 0], 0.005), gunmetal(0.3), B.head, { rigid: true });
  return sockets;
}

export function incumbent(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const sockets = frame(m, sk, 1.12, 0.78);
  // Under the helm there is not much left to look at anybody: a steel brow with a bar of lamps let into it, a wired jaw.
  const P = headP(sk);
  humanHead(m, sk, ruin(0.4), { gaunt: 0.5, eyeMat: lensGlass });
  const cap = cut(ellipsoid(P(0, 0.112, -0.01), [0.09, 0.1, 0.106]), rbox(P(0, 0.05, 0.02), [0.2, 0.052, 0.3], 0.006), 0.008);
  m.add(cap, gunmetal(0.35), B.head, { rigid: true });
  m.add(plateBox(P(0, 0.094, 0.092), [0.07, 0.02, 0.022], [0.06, 0, 0], 0.009), carbon(0.2), B.head, { rigid: true });
  m.add(rbox(P(0, 0.094, 0.114), [0.056, 0.0062, 0.006], 0.003), glowOf([0.55, 0.85, 1], 1), B.head, { rigid: true });
  for (const s of sides) {
    m.add(cyl(P(s * 0.075, 0.075, 0), P(s * 0.106, 0.075, 0), 0.029, 0.005), gunmetal(0.3), B.head, { rigid: true });
    m.add(capsule(P(s * 0.062, 0.03, 0.05), P(s * 0.022, -0.012, 0.104), 0.0062), steel, B.head, { rigid: true });
    m.add(cone(P(s * 0.07, 0.05, 0.034), P(s * 0.062, 0.03, 0.05), 0.0105, 0.0075), gunmetal(0.3), B.head, { rigid: true });
    bloodLine(m, [P(s * 0.05, 0.02, 0.085), P(s * 0.08, -0.02, 0.05), P(s * 0.06, -0.08, 0.02)], B.head, 0.008);
  }
  bared(m, ellipsoid(P(0, 0.024, 0.098), [0.03, 0.014, 0.018]), B.head);
  m.add(sphere(P(0, -0.016, 0.104), 0.0105), steel, B.head, { rigid: true });
  stitches(m, P(-0.028, 0.026, 0.115), P(0.028, 0.026, 0.115), [0, 0, 1], B.head, 6, 0.012);
  void add;
  return sockets;
}
