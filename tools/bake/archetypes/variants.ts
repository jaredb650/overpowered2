/**
 * The regular troops' subtypes (docs/notes/troop-variants.md): the two light bodies, the headgear and everything worn on a bone.
 *
 * Colour is the family (blue troopers, brown and amber shotgunners, dark red Brutes, green rocketeers) and one big shape is the
 * subtype. Worn pieces are built on the body they are for and then moved so their bone is the origin, one model a bone: a
 * piece can be shot off, and it leaves with a severed limb. The guns are in `../variantProps.ts`.
 *
 * The paint is the garrison's, not the Foreclosure militia's (`soldiers.ts`).
 */
import { archetypeById, unitRigFor, type ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { DETAIL_CLOTH, Model, type Edit, type Mat } from '../model';
import type { PropDef } from '../props';
import {
  add, at, blend, capsule, cone, cut, cyl, ellipsoid, fbm, frameE, frameY, frameZ, frustum, mix, norm, rbox, rows, scale, sphere, spline, sub, torus, tube,
  type Shape, type V3,
} from '../sdf';
import {
  belt, bracer, conform, cuirass, elbowPad, groove, handsAndHead, headP, helmet, hood, hosePath, kneePad, lineH, lineV, padOn, pauldron, plate, pouch, respirator, rivets,
  shinGuard, stencil, suit, surfaceHit, visorSlit,
} from '../parts/gear';
import { cbox, ngon, prism } from '../parts/elite';
import { cloth, darkSteel, glow, hexc, leather, paintedMetal, rubber, steel } from '../parts/materials';
import { B, Sk, type Side } from '../parts/skeleton';
import { clothedBody } from './soldiers';

const BOTH: readonly Side[] = [1, -1];
const accentOf = (def: ArchetypeDef, s = 1) => glow([def.accent[0], def.accent[1], def.accent[2]], s);

/** The garrison's paint: what the soldiers wear everywhere but in Foreclosure. */
export const PAINT = {
  trooper: () => paintedMetal(0x3c4a5c, 0.5, 1),
  trooperDark: () => paintedMetal(0x27313f, 0.5, 1),
  trooperCloth: () => cloth(0x2a3442, 0.6),
  web: () => cloth(0x14171c, 0.2),
  /** A shade lighter than the webbing, so a veteran's pouches show against it without shouting. */
  pouch: () => cloth(0x39424c, 0.35),
  gunner: () => paintedMetal(0x2e2a26, 0.55, 1),
  gunnerCoat: () => cloth(0x3a3026, 0.8),
  gunnerHide: () => leather(0x2a2018),
  brute: () => paintedMetal(0x4a2420, 0.5, 1),
  bruteIron: () => paintedMetal(0x24262a, 0.55, 1),
  rocketeer: () => paintedMetal(0x394a42, 0.5, 1),
  rocketeerWeb: () => cloth(0x2a3128, 0.3),
};
const brass: Mat = { albedo: [0.62, 0.45, 0.17], rough: 0.36, metal: 0.95, detail: 2, wear: 0.4 };

/** The bare trooper under his plate. Same mask, same visor, nothing on the shoulders, arms or shins: conscripts and Runners. */
export function troopLight(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const web = PAINT.web();
  const { body, sockets } = clothedBody(m, sk, { suit: PAINT.trooperCloth(), mass: 0.95, folds: 1.25 });
  const torso = m.snapshot();
  // A plain cloth vest where the plate would be, open at the sides, with a flat front pocket.
  const vest = cloth(0x343d4a, 0.5);
  m.add(conform(torso, 0.011, 0.016, rbox([0, 1.33, 0.08], [0.15, 0.15, 0.14], 0.03), 0.005), vest, B.chest);
  m.add(conform(torso, 0.011, 0.016, rbox([0, 1.33, -0.1], [0.15, 0.15, 0.14], 0.03), 0.005), vest, B.chest);
  const front = m.snapshot();
  groove(m, front, lineV(0, 1.18, 1.47, 0.1));
  for (const s of BOTH) {
    const hit = surfaceHit(front, [s * 0.075, 1.29, 0.3], [0, 0, -1]);
    m.add(rbox(add(hit, [0, 0, 0.002]), [0.044, 0.04, 0.009], 0.007), vest, B.chest, { rigid: true });
    m.add(rbox(add(hit, [0, 0.03, 0.006]), [0.046, 0.014, 0.009], 0.005), vest, B.chest, { rigid: true });
  }
  belt(m, sk, torso, 1.03, web, steel);
  for (const s of BOTH) {
    pouch(m, surfaceHit(torso, [s * 0.1, 1.085, 0.3], [0, 0, -1]), web, { bone: B.spine, size: [0.036, 0.044, 0.02] });
    // Rolled cuffs, and a thin stripe in the family's blue where the shoulder plate's would be.
    const { upper, fore, hand } = sk.armBones(s);
    const cuff = sk.on(fore, hand, 0.34);
    m.add(padOn(body, 0.013, at(frameY(cuff, sub(sk.pos[hand]!, sk.pos[fore]!)), rbox([0, 0, 0], [0.09, 0.022, 0.09], 0.01)), 0.006), PAINT.trooperCloth(), fore);
    const mark = sk.on(upper, fore, 0.3);
    m.paint(at(frameY(mark, sub(sk.pos[fore]!, sk.pos[upper]!)), rbox([0, 0, 0], [0.1, 0.009, 0.1], 0.001)), { albedo: [def.accent[0] * 0.5, def.accent[1] * 0.5, def.accent[2] * 0.5], rough: 0.8, detail: DETAIL_CLOTH }, 0.0015);
    // One soft knee patch, no plate.
    const { shin } = sk.legBones(s);
    m.add(padOn(body, 0.014, ellipsoid(sk.p(shin, 0, 0.005, 0.05), [0.056, 0.07, 0.06]), 0.006), web, shin);
  }
  m.add(rbox(sk.on(B.thighR, B.shinR, 0.34, -0.086, 0, 0.012), [0.016, 0.075, 0.032], 0.012), web, B.thighR, { rigid: true });
  trooperMask(m, sk, def);
  return sockets;
}

function trooperMask(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  hood(m, sk, rubber);
  visorSlit(m, sk, accentOf(def));
  m.add(blend(0.016, ellipsoid(P(0, 0.028, 0.09), [0.066, 0.046, 0.044]), cone(P(0, 0.018, 0.1), P(0, 0.006, 0.136), 0.032, 0.024)), darkSteel, B.head, { rigid: true });
  for (const s of BOTH) m.add(cyl(P(s * 0.046, 0.012, 0.098), P(s * 0.074, 0.0, 0.112), 0.02, 0.004), rubber, B.head, { rigid: true });
}

/** The shotgunner without his coat: shirt sleeves, braces, a shell belt and bare forearms. The Double-Barrel. */
export function shotLight(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const hide = PAINT.gunnerHide();
  const shirt = cloth(0x4a4034, 0.75);
  const { body, sockets } = clothedBody(m, sk, { suit: cloth(0x2b2722, 0.6), mass: 1.02, folds: 1.2 });
  const legsOff = rbox([0, 0.5, 0], [0.8, 0.52, 0.6], 0.01);
  suit(m, body, shirt, { off: 0.012, folds: 1.3, seed: 5, exclude: [...handsAndHead(sk), legsOff] });
  const layer = m.snapshot();
  // Leather waistcoat, short, worn open over the shirt.
  const waist = leather(0x33261b);
  for (const s of BOTH) m.add(conform(layer, 0.008, 0.013, rbox([s * 0.105, 1.32, 0.08], [0.062, 0.175, 0.14], 0.02), 0.005), waist, B.chest);
  m.add(conform(layer, 0.008, 0.013, rbox([0, 1.32, -0.1], [0.165, 0.175, 0.14], 0.03), 0.005), waist, B.chest);
  const vest = m.snapshot();
  // Cartridge loops across both breasts: the reload he is always reaching for.
  for (const s of BOTH) {
    for (let i = 0; i < 4; i++) {
      const h = surfaceHit(vest, [s * (0.07 + i * 0.023), 1.37, 0.3], [0, 0, -1]);
      m.add(cyl(add(h, [0, -0.03, 0.007]), add(h, [0, 0.026, 0.007]), 0.0098, 0.003), paintedMetal(0x7a2a16, 0.6, 0.4), B.chest, { rigid: true });
      m.add(cyl(add(h, [0, -0.034, 0.007]), add(h, [0, -0.024, 0.007]), 0.0108, 0.002), brass, B.chest, { rigid: true });
    }
    const loop = surfaceHit(vest, [s * 0.105, 1.37, 0.3], [0, 0, -1]);
    m.add(rbox(add(loop, [0, -0.004, 0.011]), [0.05, 0.009, 0.01], 0.004), hide, B.chest, { rigid: true });
  }
  belt(m, sk, layer, 1.03, hide, steel, { width: 0.03, off: 0.018 });
  for (const s of BOTH) {
    kneePad(m, body, sk, s, PAINT.gunner());
    pouch(m, surfaceHit(layer, [s * 0.14, 1.01, 0.3], [0, 0, -1]), hide, { bone: B.hips, size: [0.046, 0.046, 0.028] });
    const { fore, hand } = sk.armBones(s);
    // Wrist wraps.
    for (let i = 0; i < 3; i++) {
      const c = sk.on(fore, hand, 0.62 + i * 0.1);
      m.add(padOn(body, 0.01, at(frameY(c, sub(sk.pos[hand]!, sk.pos[fore]!)), rbox([0, 0, 0], [0.08, 0.011, 0.08], 0.005)), 0.004), hide, fore);
    }
  }
  // One small iron shoulder cap, on the gun side only.
  pauldron(m, sk, -1, PAINT.gunner(), { size: 0.96, tiers: 1 });
  hood(m, sk, rubber);
  // Under the bucket he has two round amber goggles, so a bare head still has eyes.
  const P = headP(sk);
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.034, 0.09, 0.07), P(s * 0.036, 0.09, 0.106), 0.027, 0.004), darkSteel, B.head, { rigid: true });
    m.add(ellipsoid(P(s * 0.036, 0.09, 0.105), [0.02, 0.02, 0.006]), accentOf(def, 0.8), B.head, { rigid: true });
  }
  return sockets;
}

// ---------------------------------------------------------------------------------------------------------------------
// Headgear
// ---------------------------------------------------------------------------------------------------------------------

/** Stretches a shape along Z about `z0`: a head is longer than it is wide. */
function longer(s: Shape, z0: number, k: number): Shape {
  return { f: (x, y, z) => s.f(x, y, z0 + (z - z0) / k), lo: [s.lo[0], s.lo[1], z0 + (s.lo[2] - z0) * k], hi: [s.hi[0], s.hi[1], z0 + (s.hi[2] - z0) * k] };
}

/** The flat-topped field cap: low and level, soft at the top edge, with a short curved peak. Never a tall crown: that is a bellhop. */
export function patrolCap(m: Model, sk: Sk): void {
  const P = headP(sk);
  const drill = cloth(0x36424f, 0.45), dark = cloth(0x2b3540, 0.4);
  const O = P(0, 0, -0.008);
  // Everything is measured round the head's own oval: `r` is 1 on the mask at the brow, so cloth is a few millimetres past it.
  const oval = (x: number, z: number): number => Math.hypot(x - O[0], (z - O[2]) / 1.13);
  const box = (y0: number, y1: number, reach = 0.13): Pick<Shape, 'lo' | 'hi'> => ({ lo: [O[0] - 0.12, O[1] + y0, O[2] - 0.13], hi: [O[0] + 0.12, O[1] + y1, O[2] + reach] });
  const skull = longer(ellipsoid(P(0, 0.108, -0.008), [0.0885, 0.1, 0.092]), O[2], 1.13);
  // Crown: straight for a finger's width, then drawing in to a soft flat top that is a little lower at the back.
  const crown: Shape = {
    ...box(0.12, 0.225),
    f: (x, y, z) => {
      const h = y - O[1], back = (z - O[2]) * 0.07;
      const top = 0.2145 + back;
      const wall = 0.1 - Math.max(0, h - 0.15) * 0.24;
      const side = oval(x, z) - wall, lid = h - top, under = 0.128 - h;
      // A 14 mm round where the wall turns into the lid.
      const r = 0.014, u = Math.max(side + r, 0), v = Math.max(lid + r, 0);
      return Math.max(Math.min(Math.max(side, lid), 0) || Math.max(side, lid), Math.hypot(u, v) - r, under);
    },
  };
  m.add(cut(crown, skull), drill, B.head, { rigid: true });
  const band: Shape = { ...box(0.115, 0.155), f: (x, y, z) => Math.max(Math.abs(oval(x, z) - 0.0965) - 0.0065, Math.abs(y - O[1] - 0.136) - 0.0125) };
  m.add(band, dark, B.head, { rigid: true });
  for (const s of BOTH) m.cut(capsule(P(s * 0.034, 0.156, 0.106), P(s * 0.03, 0.204, 0.09), 0.0022), { detail: true });
  // Peak: a stiff tongue that starts under the band, runs forward over the visor and curls down at its sides.
  const peak: Shape = {
    ...box(0.07, 0.15, 0.2),
    f: (x, y, z) => {
      const dx = x - O[0], dz = z - O[2];
      const sheet = Math.abs(y - (O[1] + 0.131 - (dz - 0.1) * 0.2 - dx * dx * 3.4)) - 0.0052;
      const outline = (Math.hypot(dx / 0.083, (dz - 0.082) / 0.094) - 1) * 0.08;
      return Math.max(sheet * 0.85, outline, 0.094 - oval(x, z), 0.055 - dz);
    },
  };
  m.add(peak, dark, B.head, { rigid: true });
}

/** The beret: a leather band, the crown pulled down over his right ear, a small dull badge over the left eye. */
export function vetBeret(m: Model, sk: Sk): void {
  const P = headP(sk);
  const felt = cloth(0x2c3a36, 0.25);
  const z0 = P(0, 0, -0.008)[2];
  const inside = longer(ellipsoid(P(0, 0.104, -0.008), [0.091, 0.1, 0.095]), z0, 1.12);
  m.add(longer(cut(cyl(P(0, 0.134, -0.008), P(0, 0.158, -0.008), 0.1, 0.005), cyl(P(0, 0.05, -0.008), P(0, 0.2, -0.008), 0.088, 0.003)), z0, 1.13), leather(0x17181b), B.head, { rigid: true });
  const pull = blend(0.03,
    at(frameE(P(-0.012, 0.187, -0.014), -0.05, 0, 0.2), ellipsoid([0, 0, 0], [0.12, 0.036, 0.128])),
    at(frameE(P(-0.088, 0.158, -0.012), 0, 0, 0.72), ellipsoid([0, 0, 0], [0.052, 0.024, 0.084])));
  m.add(cut(pull, inside), felt, B.head, { rigid: true, k: 0.004 });
  // Folds where the felt gathers toward the ear.
  for (let i = -1; i <= 1; i++) m.cut(capsule(P(-0.05, 0.222, i * 0.034), P(-0.124, 0.172, i * 0.046), 0.003), { detail: true, k: 0.003 });
  m.add(cyl(P(0.04, 0.18, 0.07), P(0.045, 0.181, 0.1), 0.0125, 0.003), darkSteel, B.head, { rigid: true });
  m.add(ellipsoid(P(0.045, 0.181, 0.1), [0.008, 0.009, 0.004]), brass, B.head, { rigid: true });
}

/** The Heavy Rifleman's: the trooper's shell with a stepped brow, cheek plates and no fin. */
export function heavyHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const mat = PAINT.trooper(), dark = PAINT.trooperDark();
  helmet(m, sk, { mat, size: 1.08, ears: true, neckGuard: true });
  const over = ellipsoid(P(0, 0.115, -0.006), [0.125, 0.122, 0.141]);
  const under = ellipsoid(P(0, 0.115, -0.006), [0.113, 0.11, 0.13]);
  m.add(cut(cut(cut(over, under), rbox(P(0, 0.06, 0), [0.2, 0.066, 0.3], 0.004)), rbox(P(0, 0.17, -0.12), [0.2, 0.2, 0.12], 0.004)), dark, B.head, { rigid: true });
  for (const s of BOTH) {
    m.add(at(frameE(P(s * 0.088, 0.03, 0.062), 0, s * 0.5, s * -0.08), rbox([0, 0, 0], [0.011, 0.05, 0.036], 0.009)), mat, B.head, { rigid: true });
    m.add(cyl(P(s * 0.094, 0.052, 0.062), P(s * 0.108, 0.052, 0.066), 0.009, 0.002), steel, B.head, { rigid: true });
  }
  m.paint(rbox(P(0, 0.148, 0.12), [0.034, 0.0055, 0.05], 0.001), accentOf(def, 0.8), 0.001);
}

/** The Drum Gunner's bucket: the shotgunner's, a size up, with a second plate riveted over the face. */
export function drumHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const iron = PAINT.gunner();
  const bucket = cut(rbox(P(0, 0.1, 0.004), [0.112, 0.122, 0.124], 0.03), rbox(P(0, 0.09, 0.14), [0.07, 0.011, 0.05], 0.003));
  m.add(bucket, iron, B.head, { rigid: true });
  const face = cut(blend(0.012, rbox(P(0, 0.146, 0.124), [0.094, 0.04, 0.014], 0.009), rbox(P(0, 0.034, 0.126), [0.074, 0.044, 0.014], 0.009)), rbox(P(0, 0.09, 0.14), [0.07, 0.013, 0.05], 0.003));
  m.add(face, paintedMetal(0x3b352e, 0.5, 1), B.head, { rigid: true });
  m.add(rbox(P(0, 0.09, 0.108), [0.066, 0.0085, 0.012], 0.003), accentOf(def), B.head, { rigid: true });
  rivets(m, m.snapshot(), [[-0.08, 0.166, 0], [0.08, 0.166, 0], [-0.08, 0.126, 0], [0.08, 0.126, 0], [-0.06, 0.0, 0], [0.06, 0.0, 0]].map(([x, y]) => P(x!, y!, 0.16)), [0, 0, -1], steel, B.head, 0.0062);
  m.add(rbox(P(0, 0.228, -0.004), [0.052, 0.013, 0.094], 0.01), darkSteel, B.head, { rigid: true });
}

/** The Double-Barrel's: the front wall of a bucket and nothing else, strapped on. The family's square face and slit, light. */
export function facePlate(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const iron = PAINT.gunner();
  const curve = cut(rbox(P(0, 0.094, 0.05), [0.099, 0.104, 0.086], 0.028), rbox(P(0, 0.094, 0.02), [0.089, 0.13, 0.1], 0.02));
  const face = cut(cut(curve, rbox(P(0, 0.09, 0.14), [0.07, 0.0115, 0.05], 0.003)), rbox(P(0, 0.09, -0.05), [0.2, 0.2, 0.06], 0.004));
  m.add(face, iron, B.head, { rigid: true });
  m.add(rbox(P(0, 0.09, 0.121), [0.066, 0.0085, 0.008], 0.003), accentOf(def), B.head, { rigid: true });
  // Breathing holes punched by hand under the slit, and a weld up one corner.
  for (let r = 0; r < 2; r++) for (let i = -1; i <= 1; i++) m.cut(cyl(P(i * 0.024 + r * 0.012, 0.036 - r * 0.022, 0.12), P(i * 0.024 + r * 0.012, 0.036 - r * 0.022, 0.16), 0.0055, 0.001), { mat: rubber });
  for (const s of BOTH) m.add(cyl(P(s * 0.094, 0.104, 0.03), P(s * 0.108, 0.104, 0.03), 0.013, 0.003), steel, B.head, { rigid: true });
  const z0 = P(0, 0, -0.008)[2];
  for (const y of [0.104, 0.16]) m.add(longer(cut(cyl(P(0, y - 0.011, -0.008), P(0, y + 0.011, -0.008), 0.1, 0.003), cyl(P(0, y - 0.05, -0.008), P(0, y + 0.05, -0.008), 0.09 - (y > 0.12 ? 0.008 : 0), 0.002)), z0, 1.1), PAINT.gunnerHide(), B.head, { rigid: true });
}

/** The Heavy Grenadier's: the rocketeer's shell set in a tall blast collar, one wide plate of green glass. */
export function blastHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const mat = PAINT.rocketeer();
  helmet(m, sk, { mat, size: 1.14, neckGuard: true });
  const visor = cut(ellipsoid(P(0, 0.074, 0.034), [0.106, 0.092, 0.108]), rbox(P(0, 0.08, -0.1), [0.22, 0.22, 0.142], 0.003));
  m.add(visor, { albedo: [0.02, 0.055, 0.042], rough: 0.1, metal: 0.6, detail: 2 }, B.head, { rigid: true });
  m.add(capsule(P(-0.106, 0.13, 0.026), P(0.106, 0.13, 0.026), 0.013), mat, B.head, { rigid: true });
  m.add(cut(ellipsoid(P(0, 0.09, 0.046), [0.082, 0.0095, 0.1]), rbox(P(0, 0.09, 0), [0.2, 0.05, 0.09], 0.001)), accentOf(def, 0.75), B.head, { rigid: true });
}

/** The Flasher's: a welder's shade flipped down over the rocketeer's shell. He is dressed for his own grenades. */
export function flashHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  helmet(m, sk, { mat: PAINT.rocketeer(), ears: true });
  const shade = cut(cut(ellipsoid(P(0, 0.07, 0.04), [0.108, 0.108, 0.118]), ellipsoid(P(0, 0.07, 0.03), [0.097, 0.1, 0.108])), rbox(P(0, 0.08, -0.08), [0.22, 0.22, 0.13], 0.003));
  const pale = paintedMetal(0x8f9a92, 0.5, 0.9);
  m.add(shade, pale, B.head, { rigid: true });
  m.add(rbox(P(0, 0.09, 0.146), [0.056, 0.024, 0.016], 0.006), darkSteel, B.head, { rigid: true });
  m.add(rbox(P(0, 0.09, 0.158), [0.046, 0.0145, 0.008], 0.003), accentOf(def, 0.85), B.head, { rigid: true });
  for (const s of BOTH) m.add(cyl(P(s * 0.1, 0.12, 0.012), P(s * 0.122, 0.12, 0.012), 0.02, 0.004), steel, B.head, { rigid: true });
}

/** The Smoke Man's: a soft hood drawn over the respirator, twin side filters. */
export function smokeHood(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  // One even colour: the usual cloth's stains came out as camouflage on something this round.
  const canvas: Mat = { albedo: hexc(0x33403a), rough: 0.92, detail: DETAIL_CLOTH };
  hood(m, sk, canvas, { size: 1.07, folds: 0.7 });
  // The seam over the crown and a drawstring round the face, so it is sewn and not poured.
  m.add(cut(torus(P(0, 0.104, -0.008), [1, 0, 0], 0.113, 0.0045), rbox(P(0, 0.0, 0.02), [0.05, 0.11, 0.2], 0.002)), canvas, B.head, { rigid: true });
  m.cut(ellipsoid(P(0, 0.066, 0.13), [0.064, 0.066, 0.075]), { k: 0.012 });
  m.add(torus(P(0, 0.066, 0.092), [0, 0.12, 1], 0.062, 0.0065), PAINT.rocketeerWeb(), B.head, { rigid: true });
  respirator(m, sk, darkSteel, { filter: PAINT.rocketeer(), side: true });
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.036, 0.092, 0.07), P(s * 0.038, 0.092, 0.107), 0.026, 0.004), darkSteel, B.head, { rigid: true });
    m.add(ellipsoid(P(s * 0.038, 0.092, 0.106), [0.019, 0.019, 0.006]), accentOf(def, 0.7), B.head, { rigid: true });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Worn on the body
// ---------------------------------------------------------------------------------------------------------------------

interface Fit { m: Model; sk: Sk; def: ArchetypeDef; body: Shape }

/** Moves edits so `bone` is the origin, as `toHead` does for the head. */
function toBone(edits: readonly Edit[], at0: V3, m: Model): void {
  const [hx, hy, hz] = at0;
  const back = (v: V3): V3 => [v[0] - hx, v[1] - hy, v[2] - hz];
  for (const e of edits) {
    const { f, lo, hi } = e.shape;
    const paint = e.mat?.paint;
    m.edits.push({
      ...e, bone: 0,
      shape: { f: (x, y, z) => f(x + hx, y + hy, z + hz), lo: back(lo), hi: back(hi) },
      mat: e.mat && paint ? { ...e.mat, paint: (x, y, z, o) => paint(x + hx, y + hy, z + hz, o) } : e.mat,
      lo: back(e.lo), hi: back(e.hi),
    });
  }
}

type BodyBuilder = (m: Model, sk: Sk, def: ArchetypeDef) => unknown;

/** A piece worn on one bone of `archetype`, built against that body so it lies on it. */
export function wornOn(archetype: string, body: BodyBuilder, bone: number, build: (f: Fit) => void, o: Partial<PropDef> = {}): PropDef {
  return {
    tris: 1800, atlas: 256, voxelScale: 0.8, ...o,
    build(m) {
      const def = archetypeById(archetype);
      const sk = new Sk(unitRigFor(def));
      const whole = new Model();
      body(whole, sk, def);
      const on = new Model();
      build({ m: on, sk, def, body: whole.snapshot() });
      toBone(on.edits, sk.pos[bone]!, m);
      return {};
    },
  };
}

/**
 * The first point of the body along `dir`. A body's field reads a flat 1 outside its own box, so a free march jumps clean
 * through him: the step is capped, then the crossing is halved down.
 */
function touch(base: Shape, from: V3, dir: V3, reach: number): V3 {
  let last = 0;
  for (let t = 0; t <= reach;) {
    const v = base.f(from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t);
    if (v <= 0.0006) {
      let lo = last, hi = t;
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2;
        if (base.f(from[0] + dir[0] * mid, from[1] + dir[1] * mid, from[2] + dir[2] * mid) <= 0) hi = mid;
        else lo = mid;
      }
      return add(from, [dir[0] * hi, dir[1] * hi, dir[2] * hi]);
    }
    last = t;
    t += Math.min(0.01, Math.max(0.0015, v * 0.6));
  }
  throw new Error(`nothing to stand on at ${from.map(v => v.toFixed(2)).join(', ')}`);
}

const front = (f: Fit, x: number, y: number, out = 0): V3 => add(touch(f.body, [x, y, 0.42], [0, 0, -1], 0.6), [0, 0, out]);
const rear = (f: Fit, x: number, y: number, out = 0): V3 => add(touch(f.body, [x, y, -0.46], [0, 0, 1], 0.6), [0, 0, -out]);
/** From just outside the hip: any further out and the ray meets the hand hanging beside it. */
const flank = (f: Fit, s: Side, y: number, z: number, out = 0): V3 => add(touch(f.body, [s * 0.225, y, z], [-s, 0, 0], 0.22), [s * out, 0, 0]);

/** A rifle magazine pouch: tall, a flap with a tab, and the top of the magazine showing under it. */
function magPouch(m: Model, c: V3, mat: Mat, bone: number, w = 0.026, h = 0.056, d = 0.02): void {
  m.add(rbox(c, [w, h, d], 0.008), mat, bone, { rigid: true });
  m.add(rbox(add(c, [0, h * 0.62, 0.003]), [w * 1.07, h * 0.42, d * 1.12], 0.008), mat, bone, { rigid: true, k: 0.002 });
  m.add(rbox(add(c, [0, h * 0.1, d * 1.16]), [w * 0.28, h * 0.3, 0.003], 0.0025), PAINT.web(), bone, { rigid: true });
  m.add(cyl(add(c, [0, -h * 0.06, d * 1.1]), add(c, [0, -h * 0.06, d * 1.34]), 0.005), steel, bone, { rigid: true });
}

/** The veteran's chest: three magazines low on the plate and a small one on the strap. Quiet, but his front is busy. */
export function vetChest(f: Fit): void {
  const mat = PAINT.pouch();
  for (const x of [-0.066, 0, 0.066]) magPouch(f.m, front(f, x, 1.215, 0.016), mat, B.chest);
  const strapAt = front(f, 0.108, 1.405, 0.014);
  f.m.add(rbox(strapAt, [0.024, 0.036, 0.016], 0.008), mat, B.chest, { rigid: true });
  f.m.add(rbox(add(strapAt, [0, 0.024, 0.003]), [0.026, 0.014, 0.017], 0.006), mat, B.chest, { rigid: true });
  // A field dressing taped to the other strap.
  f.m.add(capsule(front(f, -0.13, 1.4, 0.012), front(f, -0.085, 1.408, 0.012), 0.015), cloth(0x6b6a5c, 0.5), B.chest, { rigid: true });
}

/** The veteran's belt: a pair of magazines on one hip, an open dump bag on the other. */
export function vetHips(f: Fit): void {
  const { m } = f;
  const mat = PAINT.pouch();
  for (const z of [-0.03, 0.036]) {
    const c = flank(f, -1, 0.985, z + 0.02, 0.016);
    m.add(rbox(c, [0.02, 0.054, 0.027], 0.008), mat, B.hips, { rigid: true });
    m.add(rbox(add(c, [-0.002, 0.034, 0]), [0.022, 0.022, 0.029], 0.007), mat, B.hips, { rigid: true });
  }
  const bag = flank(f, 1, 0.945, -0.03, 0.02);
  m.add(cut(blend(0.02, ellipsoid(bag, [0.036, 0.074, 0.062]), rbox(add(bag, [0, 0.034, 0]), [0.028, 0.04, 0.054], 0.014)), ellipsoid(add(bag, [0.002, 0.084, 0]), [0.022, 0.034, 0.045])), mat, B.hips, { rigid: true });
  m.add(torus(add(bag, [0, 0.07, 0]), [0, 1, 0], 0.036, 0.005), PAINT.web(), B.hips, { rigid: true });
}

// The Heavy Rifleman's plates, one model each so each one can be knocked off.
const heavyMat = () => PAINT.trooper();

export function heavyChest(f: Fit): void {
  const { m, sk, body, def } = f;
  const mat = heavyMat(), dark = PAINT.trooperDark();
  const face = plate(m, body, 0.022, 0.024, rbox([0, 1.33, 0.1], [0.172, 0.142, 0.15], 0.03), mat, B.chest, { bevel: 0.007 });
  groove(m, face, lineV(0, 1.19, 1.42, 0.16, 0.003, 0.2));
  // The upper breast in two raised leaves, a stiff collar standing off the neck.
  for (const s of BOTH) {
    plate(m, body, 0.043, 0.02, at(frameE([s * 0.082, 1.375, 0.1], 0, 0, s * -0.16), rbox([0, 0, 0], [0.068, 0.062, 0.14], 0.016)), dark, B.chest, { bevel: 0.007 });
    rivets(m, m.snapshot(), [[s * 0.13, 1.34, 0], [s * 0.045, 1.24, 0]], [0, 0, -1], steel, B.chest, 0.006);
  }
  const N = sk.pos[B.neck]!;
  const collar = cut(cut(frustum(add(N, [0, -0.045, -0.012]), add(N, [0, 0.074, -0.018]), 0.142, 0.128, 0.008), cyl(add(N, [0, -0.1, -0.012]), add(N, [0, 0.2, -0.018]), 0.106, 0.004)), rbox(add(N, [0, 0.07, 0.15]), [0.07, 0.05, 0.1], 0.02), 0.01);
  m.add(collar, mat, B.chest, { rigid: true });
  m.add(cut(torus(add(N, [0, 0.07, -0.018]), [0, 1, 0], 0.125, 0.0075), rbox(add(N, [0, 0.07, 0.15]), [0.076, 0.05, 0.1], 0.02)), darkSteel, B.chest, { rigid: true });
  m.paint(rbox([0.095, 1.29, 0.24], [0.034, 0.006, 0.08], 0.001), accentOf(def, 0.9), 0.001);
  stencil(m, [-0.085, 1.28, 0.24], 0.075, 0.026, 21);
}

export function heavyShoulder(s: Side) {
  return (f: Fit): void => {
    const { m, sk, def } = f;
    pauldron(m, sk, s, heavyMat(), { size: 1.28, tiers: 2 });
    const U = sk.pos[sk.armBones(s).upper]!;
    m.paint(rbox(add(U, [s * 0.09, -0.004, 0]), [0.14, 0.008, 0.2], 0.001), { albedo: [def.accent[0] * 0.62, def.accent[1] * 0.62, def.accent[2] * 0.62], rough: 0.5, metal: 0.1, detail: 2, wear: 0.9 }, 0.0012);
  };
}

export function heavyForearm(s: Side) {
  return (f: Fit): void => {
    const { m, sk, body } = f;
    const { fore, hand } = sk.armBones(s);
    const F = sk.pos[fore]!, H = sk.pos[hand]!;
    const axis = sub(H, F);
    // A closed sleeve in two lames with a ridge down the outside, wider at the elbow.
    m.add(padOn(body, 0.021, at(frameY(mix(F, H, 0.38), axis), rbox([0, 0, 0], [0.12, 0.066, 0.12], 0.008)), 0.007), heavyMat(), fore, { rigid: true });
    m.add(padOn(body, 0.015, at(frameY(mix(F, H, 0.72), axis), rbox([0, 0, 0], [0.12, 0.058, 0.12], 0.008)), 0.006), PAINT.trooperDark(), fore, { rigid: true });
    m.add(capsule(add(mix(F, H, 0.16), [s * 0.058, 0, 0]), add(mix(F, H, 0.62), [s * 0.05, 0, 0]), 0.013), heavyMat(), fore, { rigid: true, k: 0.008 });
    for (const t of [0.24, 0.56]) m.add(cyl(add(mix(F, H, t), [s * 0.06, 0, 0]), add(mix(F, H, t), [s * 0.077, 0, 0]), 0.0075, 0.002), steel, fore, { rigid: true });
  };
}

export function heavyThigh(s: Side, main: () => Mat = heavyMat, second: () => Mat = PAINT.trooperDark) {
  return (f: Fit): void => {
    const { m, sk, body } = f;
    const { thigh, shin } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!;
    const face = plate(m, body, 0.018, 0.018, at(frameY(add(mix(T, K, 0.44), [s * 0.03, 0, 0.045]), sub(T, K)), rbox([0, 0, 0], [0.078, 0.128, 0.09], 0.028)), main(), thigh, { bevel: 0.007 });
    plate(m, body, 0.034, 0.014, at(frameY(add(mix(T, K, 0.3), [s * 0.03, 0, 0.05]), sub(T, K)), rbox([0, 0, 0], [0.056, 0.05, 0.09], 0.018)), second(), thigh, { bevel: 0.006 });
    groove(m, face, at(frameY(mix(T, K, 0.6), sub(T, K)), rbox([0, 0, 0], [0.2, 0.0024, 0.2], 0.0006)));
  };
}

export function heavyShin(s: Side, main: () => Mat = heavyMat, second: () => Mat = PAINT.trooperDark) {
  return (f: Fit): void => {
    const { m, sk, body } = f;
    const { shin, foot } = sk.legBones(s);
    const K = sk.pos[shin]!, A = sk.pos[foot]!;
    const c = add(mix(K, A, 0.46), [0, 0, 0.05]);
    const face = plate(m, body, 0.02, 0.018, at(frameY(c, sub(K, A)), rbox([0, 0, 0], [0.066, 0.142, 0.075], 0.026)), main(), shin, { bevel: 0.007 });
    groove(m, face, at(frameY(c, sub(K, A)), rbox([0, 0, 0], [0.0024, 0.12, 0.2], 0.0006)));
    // Knee cop: a dished shell with a rim.
    const knee = sk.p(shin, 0, 0.012, 0.055);
    m.add(cut(ellipsoid(knee, [0.078, 0.086, 0.058]), ellipsoid(add(knee, [0, 0, -0.024]), [0.066, 0.076, 0.056])), second(), shin, { rigid: true });
    m.add(cyl(add(knee, [0, 0, 0.048]), add(knee, [0, 0, 0.064]), 0.016, 0.004), steel, shin, { rigid: true });
  };
}

/** The Machine Gunner: linked rounds wound over the left shoulder and round to the right hip. His outline is the belt. */
export function beltsWorn(f: Fit): void {
  const { m } = f;
  const path = spline([
    rear(f, -0.12, 1.2, 0.014), rear(f, -0.02, 1.36, 0.016), rear(f, 0.075, 1.5, 0.014), [0.112, 1.592, -0.02],
    front(f, 0.085, 1.5, 0.018), front(f, 0.02, 1.36, 0.02), front(f, -0.07, 1.22, 0.02), front(f, -0.135, 1.12, 0.016),
  ], 46);
  const hull = paintedMetal(0x4a3a20, 0.5, 0.7);
  for (let i = 1; i < path.length - 1; i++) {
    const p = path[i]!, run = sub(path[i + 1]!, path[i - 1]!);
    // Each round lies across the belt, in the plane of the chest.
    const l = Math.hypot(run[0], run[1], run[2]) || 1;
    const u: V3 = [run[0] / l, run[1] / l, run[2] / l];
    const n: V3 = Math.abs(u[2]) > 0.75 ? [0, 1, 0] : [0, 0, p[2] < -0.02 ? -1 : 1];
    const x: V3 = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
    const along = (t: number): V3 => add(p, [x[0] * t, x[1] * t, x[2] * t]);
    m.add(cyl(along(-0.031), along(0.014), 0.0088, 0.002), brass, B.chest, { rigid: true });
    m.add(cone(along(0.014), along(0.036), 0.007, 0.002), hull, B.chest, { rigid: true });
    m.add(cyl(along(-0.016), along(-0.006), 0.0108, 0.001), darkSteel, B.chest, { rigid: true });
  }
}

/** The Machine Gunner's spare box, square and heavy on the left hip, and its strap. */
export function beltBox(f: Fit): void {
  const { m, def } = f;
  const c = flank(f, 1, 0.95, 0.0, 0.058);
  const paint = PAINT.trooperDark();
  m.add(rbox(c, [0.05, 0.088, 0.094], 0.014), paint, B.hips, { rigid: true });
  m.add(rbox(add(c, [0, 0.086, 0]), [0.054, 0.014, 0.099], 0.007), PAINT.trooper(), B.hips, { rigid: true });
  for (const z of [-0.05, 0.05]) m.cut(rbox(add(c, [0.05, -0.006, z]), [0.006, 0.066, 0.005], 0.002), { detail: true });
  m.add(at(frameE(add(c, [0, 0.112, 0])), cut(torus([0, 0, 0], [1, 0, 0], 0.036, 0.007), rbox([0, -0.04, 0], [0.05, 0.034, 0.06], 0.002))), darkSteel, B.hips, { rigid: true });
  m.add(rbox(add(c, [0.052, 0.058, 0]), [0.007, 0.022, 0.014], 0.004), steel, B.hips, { rigid: true });
  m.paint(rbox(add(c, [0.05, -0.052, 0]), [0.014, 0.0065, 0.05], 0.001), accentOf(def, 0.7), 0.001);
}

/** One fat 40 mm round: a short drawn case, a coloured driving band and a long blunt nose. `up` is the nose. */
function shell40(m: Model, c: V3, up: V3, nose: Mat, bone: number, r = 0.021, tip: Mat = paintedMetal(0x43462f, 0.6, 0.7)): void {
  const pt = (t: number): V3 => add(c, [up[0] * t, up[1] * t, up[2] * t]);
  m.add(cyl(pt(-0.048), pt(-0.004), r, 0.002), brass, bone, { rigid: true });
  m.add(cyl(pt(-0.05), pt(-0.044), r * 1.12, 0.0015), brass, bone, { rigid: true });
  m.add(cyl(pt(-0.006), pt(0.004), r * 1.05, 0.0015), nose, bone, { rigid: true });
  m.add(blend(0.01, cyl(pt(0.002), pt(0.026), r * 0.97, 0.003), cone(pt(0.026), pt(0.047), r * 0.9, r * 0.45)), tip, bone, { rigid: true });
}

/** Everything that is not the trunk: a sash built on the whole body would also lie on the arms hanging beside it. */
const OFF_ARMS: Shape = (() => {
  const trunk = rbox([0, 1.35, 0], [0.172, 0.235, 0.36], 0.01);
  return { f: (x, y, z) => -trunk.f(x, y, z), lo: [-1, 0, -1], hi: [1, 2.4, 1] };
})();

/**
 * Fat shells slung across the chest: the Light Grenadier wears one row, the Heavy two that cross. The sash is a slanted slab cut
 * out of a layer over the body, so it lies flat front and back and goes over the shoulder by itself. `proud` clears a vest.
 */
export function shellBelt(rowsOf: number, nose: () => Mat, hide: () => Mat, proud = 0) {
  return (f: Fit): void => {
    const { m, body } = f;
    const n = nose(), h = hide();
    for (let r = 0; r < rowsOf; r++) {
      const s = r === 0 ? -1 : 1;
      const lean = 0.546;
      const mid: V3 = [s * 0.002, 1.337, 0];
      const lift = proud + r * 0.007;
      m.add(conform(body, 0.012 + lift, 0.011, cut(at(frameE(mid, 0, 0, s * -lean), rbox([0, 0, 0], [0.029, 0.255, 0.34], 0.004)), OFF_ARMS), 0.004), h, B.chest, { rigid: true });
      const u: V3 = [s * Math.sin(lean), Math.cos(lean), 0];
      const count = rowsOf > 1 ? 6 : 5;
      for (let i = 0; i < count; i++) {
        // Across the sash, nose to the outside and up, a little gap between neighbours.
        const t = (i - (count - 1) / 2) * 0.055;
        if (r === 1 && Math.abs(t) < 0.03) continue;
        const x = mid[0] + u[0] * t, y = mid[1] + u[1] * t;
        const c = front(f, x, y, 0.034 + lift);
        const across: V3 = [s * Math.cos(lean), -Math.sin(lean), 0];
        const up: V3 = [-across[0], -across[1], 0];
        shell40(m, add(c, [across[0] * 0.012, across[1] * 0.012, 0]), up, n, B.chest);
        m.add(at(frameY(c, up), cut(cyl([0, -0.034, 0], [0, -0.016, 0], 0.0258, 0.003), cyl([0, -0.06, 0], [0, 0.03, 0], 0.0212, 0.001))), h, B.chest, { rigid: true });
      }
    }
  };
}

/** The Heavy Grenadier's padded blast vest: a quilted bib with a thigh-length tongue and a deep collar. */
export function blastVest(f: Fit): void {
  const { m, sk, body } = f;
  const quilt = cloth(0x37443a, 0.5);
  m.add(conform(body, 0.022, 0.032, rbox([0, 1.31, 0.1], [0.19, 0.2, 0.15], 0.05), 0.012), quilt, B.chest, { rigid: true });
  const face = m.snapshot();
  for (let i = 0; i < 5; i++) groove(m, face, lineH(1.17 + i * 0.066, -0.18, 0.18, 0.14, 0.0042, 0.2), 0.008);
  const N = sk.pos[B.neck]!;
  const ring = cut(frustum(add(N, [0, -0.06, -0.008]), add(N, [0, 0.088, -0.014]), 0.168, 0.15, 0.018), cyl(add(N, [0, -0.12, -0.01]), add(N, [0, 0.2, -0.014]), 0.112, 0.006));
  m.add(cut(ring, rbox(add(N, [0, 0.092, 0.16]), [0.066, 0.05, 0.1], 0.02), 0.012), quilt, B.chest, { rigid: true });
  m.add(cut(torus(add(N, [0, 0.082, -0.014]), [0, 1, 0], 0.142, 0.013), rbox(add(N, [0, 0.092, 0.16]), [0.074, 0.05, 0.1], 0.02), 0.008), PAINT.rocketeer(), B.chest, { rigid: true });
}

/** The front of a chest as one smooth barrel. Plate built on the coat itself copies every strap and cartridge under it. */
const BARREL = { c: [0, 1.3, 0.0] as V3, r: [0.232, 0.33, 0.212] as V3 };
const barrelZ = (x: number, y: number): number => {
  const u = (x - BARREL.c[0]) / BARREL.r[0], v = (y - BARREL.c[1]) / BARREL.r[1];
  return BARREL.c[2] + BARREL.r[2] * Math.sqrt(Math.max(0, 1 - u * u - v * v));
};
function barrelPlate(off: number, thick: number, mask: Shape): Shape {
  const [rx, ry, rz] = BARREL.r;
  const out = ellipsoid(BARREL.c, [rx + off, ry + off, rz + off]), inn = ellipsoid(BARREL.c, [rx + off - thick, ry + off - thick, rz + off - thick]);
  return { f: (x, y, z) => Math.max(out.f(x, y, z), -inn.f(x, y, z), mask.f(x, y, z)), lo: mask.lo, hi: mask.hi };
}
const scaleIron = () => paintedMetal(0x4a4238, 0.5, 1);

/** One iron scale, hung from its rivet a little off true. */
function scaleAt(m: Model, c: V3, rx: number, ry: number, tilt: number, bone: number, w = 0.031, h = 0.046): void {
  m.add(at(frameE(c, rx, ry, tilt), rbox([0, 0, 0], [w, h, 0.0085], 0.008)), scaleIron(), bone, { rigid: true });
  m.add(at(frameE(c, rx, ry, tilt), sphere([0, h * 0.58, 0.009], 0.006)), steel, bone, { rigid: true });
}

/** The Slug Gunner's apron: iron scales on a hide backing, chest to knee, in four pieces so it bends with him. */
export function apronChest(f: Fit): void {
  const { m } = f;
  const mask = rbox([0, 1.3, 0.2], [0.168, 0.175, 0.17], 0.02);
  m.add(barrelPlate(0.0, 0.016, mask), PAINT.gunnerHide(), B.chest, { rigid: true });
  for (let r = 0; r < 4; r++) {
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.066, y = 1.42 - r * 0.079;
      scaleAt(m, [x, y, barrelZ(x, y) + 0.007], (1.3 - y) * 0.9 + 0.06, Math.asin(x / 0.25) * 0.95, Math.sin(i * 5.1 + r * 2.7) * 0.05, B.chest);
    }
  }
  for (const s of BOTH) m.add(conform(f.body, 0.012, 0.012, at(frameE([s * 0.105, 1.5, 0], 0, 0, s * 0.1), rbox([0, 0, 0], [0.021, 0.12, 0.3], 0.004)), 0.004), PAINT.gunnerHide(), B.chest, { rigid: true });
}

/** Short enough that a lifted thigh clears it: any longer and his leg comes through, and a flap on the thigh stuck out like a board. */
export function apronHips(f: Fit): void {
  const { m } = f;
  m.add(at(frameE([0, 0.9, 0.2], -0.1), rbox([0, 0, 0], [0.178, 0.135, 0.0085], 0.008)), PAINT.gunnerHide(), B.hips, { rigid: true });
  for (let r = 0; r < 3; r++) for (let i = -2; i <= 2; i++) scaleAt(m, [i * 0.07, 0.982 - r * 0.079, 0.205 + r * 0.0078], 0.05, i * 0.06, Math.sin(i * 4.3 + r * 3.1) * 0.05, B.hips, 0.033, 0.047);
}

/** The Drum Gunner's iron: a deep breastplate over the coat in three bands, and shoulders like coal scuttles. */
export function drumChest(f: Fit): void {
  const { m, sk } = f;
  const iron = paintedMetal(0x3b352e, 0.5, 1), pale = paintedMetal(0x4c453b, 0.5, 1);
  for (let i = 0; i < 3; i++) {
    const y = 1.425 - i * 0.112;
    m.add(barrelPlate(0.013 - i * 0.0035, 0.02, cut(rbox([0, y, 0.2], [0.186 - i * 0.012, 0.061, 0.19], 0.014), rbox([0, 1.52, 0.2], [0.066, 0.035, 0.2], 0.02))), i === 1 ? pale : iron, B.chest, { rigid: true });
    for (const x of [-0.145, -0.05, 0.05, 0.145]) if (i > 0 || Math.abs(x) > 0.1) m.add(sphere([x, y - 0.036, barrelZ(x, y - 0.036) + 0.0125 - i * 0.0035], 0.0085), steel, B.chest, { rigid: true });
  }
  m.paint(rbox([0, 1.33, 0.24], [0.05, 0.0105, 0.1], 0.001), { albedo: hexc(0xb97a18), rough: 0.6, metal: 0.1, detail: 2, wear: 1 }, 0.0015);
  for (const s of BOTH) m.add(conform(f.body, 0.012, 0.014, at(frameE([s * 0.12, 1.5, 0], 0, 0, s * 0.12), rbox([0, 0, 0], [0.024, 0.12, 0.3], 0.004)), 0.004), PAINT.gunnerHide(), B.chest, { rigid: true });
  const N = sk.pos[B.neck]!;
  m.add(cut(cut(frustum(add(N, [0, -0.07, -0.006]), add(N, [0, 0.08, -0.012]), 0.176, 0.162, 0.01), cyl(add(N, [0, -0.2, 0]), add(N, [0, 0.2, 0]), 0.142, 0.004)), rbox(add(N, [0, 0.1, 0.17]), [0.085, 0.07, 0.1], 0.02), 0.01), iron, B.chest, { rigid: true });
}

export function drumShoulder(s: Side) {
  return (f: Fit): void => pauldron(f.m, f.sk, s, paintedMetal(0x3b352e, 0.5, 1), { size: 1.44, tiers: 2 });
}

/** The Cannon Brute's back: four big shells standing nose up in a rack that clears his shoulders. */
export function shellRack(f: Fit): void {
  const { m } = f;
  const iron = PAINT.bruteIron(), red = PAINT.brute();
  const z = -0.36;
  m.add(rbox([0, 1.3, z], [0.2, 0.034, 0.07], 0.012), iron, B.chest, { rigid: true });
  m.add(rbox([0, 1.5, z], [0.205, 0.02, 0.066], 0.01), iron, B.chest, { rigid: true });
  for (const s of BOTH) {
    m.add(capsule([s * 0.205, 1.24, z], [s * 0.205, 1.56, z], 0.016), darkSteel, B.chest, { rigid: true });
    hosePath(m, [[s * 0.2, 1.52, z + 0.03], [s * 0.19, 1.57, -0.2], [s * 0.15, 1.56, -0.08]], B.chest, { r: 0.012, mat: steel });
  }
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.098, up = i % 2 ? 0.03 : 0;
    m.add(cyl([x, 1.31, z], [x, 1.6 + up, z], 0.041, 0.004), brass, B.chest, { rigid: true });
    m.add(cyl([x, 1.6 + up, z], [x, 1.617 + up, z], 0.044, 0.002), darkSteel, B.chest, { rigid: true });
    m.add(blend(0.01, cone([x, 1.614 + up, z], [x, 1.71 + up, z], 0.039, 0.018), sphere([x, 1.712 + up, z], 0.017)), red, B.chest, { rigid: true });
    m.add(cyl([x, 1.722 + up, z], [x, 1.742 + up, z], 0.0105, 0.003), steel, B.chest, { rigid: true });
  }
}

/** Six smoke pots in a wooden-handled frame on the Smoke Man's back: short, grey, capped, side by side. */
export function smokeRack(f: Fit): void {
  const { m } = f;
  const frame = PAINT.rocketeer(), pot = paintedMetal(0x7c8478, 0.65, 0.8);
  const z = -0.235;
  m.add(rbox([0, 1.33, z + 0.05], [0.15, 0.2, 0.012], 0.01), frame, B.chest, { rigid: true });
  for (const y of [1.22, 1.44]) {
    for (let i = -1; i <= 1; i++) {
      const c: V3 = [i * 0.096, y, z];
      m.add(cyl(add(c, [0, -0.082, 0]), add(c, [0, 0.07, 0]), 0.042, 0.007), pot, B.chest, { rigid: true });
      m.add(cyl(add(c, [0, 0.066, 0]), add(c, [0, 0.088, 0]), 0.03, 0.004), darkSteel, B.chest, { rigid: true });
      m.add(cyl(add(c, [0, -0.012, 0]), add(c, [0, 0.016, 0]), 0.0435, 0.001), cloth(0xd6d2c2, 0.3), B.chest, { rigid: true });
      m.add(torus(add(c, [0.02, 0.094, 0]), [0, 0.4, 1], 0.012, 0.0035), steel, B.chest, { rigid: true });
    }
    m.add(rbox([0, y - 0.05, z - 0.03], [0.152, 0.0095, 0.02], 0.004), PAINT.rocketeerWeb(), B.chest, { rigid: true });
  }
}

/** The Flasher's chest: six white-capped flash rounds in two short rows. The only pale thing on him, so it reads. */
export function flashRig(f: Fit): void {
  const { m, body } = f;
  const web = PAINT.rocketeerWeb();
  m.add(conform(body, 0.012, 0.014, rbox([0, 1.3, 0.12], [0.15, 0.12, 0.15], 0.02), 0.005), web, B.chest, { rigid: true });
  const pale: Mat = { albedo: [0.78, 0.8, 0.76], rough: 0.5, metal: 0.1, detail: 2, wear: 0.7 };
  for (const y of [1.25, 1.37]) {
    for (const x of [-0.088, 0, 0.088]) {
      const c = front(f, x, y, 0.028);
      shell40(m, c, [0, 1, 0], pale, B.chest, 0.023, pale);
      m.add(rbox(add(c, [0, -0.016, 0.008]), [0.032, 0.011, 0.02], 0.006), web, B.chest, { rigid: true });
    }
  }
}

/** A slightly different trooper shell: bare crown, no fin or aerial, a cloth band. Two shells in a squad stop them being clones. */
export function plainHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  helmet(m, sk, { mat: PAINT.trooper(), size: 1.02, ears: false, brim: true });
  const band = cut(ellipsoid(P(0, 0.115, -0.006), [0.1135, 0.111, 0.13]), blend(0, rbox(P(0, 0.03, 0), [0.2, 0.09, 0.3], 0.001), rbox(P(0, 0.27, 0), [0.2, 0.13, 0.3], 0.001)));
  m.add(cut(band, ellipsoid(P(0, 0.115, -0.006), [0.104, 0.101, 0.12])), PAINT.web(), B.head, { rigid: true });
  m.add(rbox(P(-0.1, 0.13, -0.03), [0.012, 0.016, 0.026], 0.005), PAINT.pouch(), B.head, { rigid: true });
  m.paint(rbox(P(0.05, 0.19, 0.08), [0.012, 0.005, 0.08], 0.001), accentOf(def, 0.5), 0.001);
}

/** A plus sign lying in XY and `t` deep along Z, `r` from its middle to an arm's end. The medics' mark: mint on white, nobody's real emblem. */
const plus = (r: number, t: number): Shape => {
  const w = r * 0.36;
  const across = rbox([0, 0, 0], [r, w, t], 0.0015), up = rbox([0, 0, 0], [w, r, t], 0.0015);
  return { f: (x, y, z) => Math.min(across.f(x, y, z), up.f(x, y, z)), lo: [-r, -r, -t], hi: [r, r, t] };
};
const medicWhite: Mat = { albedo: [0.6, 0.62, 0.61], rough: 0.68, metal: 0.05, detail: 2, wear: 0.75 };
const medicCloth = cloth(0xb9bcb4, 0.4);
const medicMint = paintedMetal(0x1fae86, 0.5, 0.35);

/** The Combat Medic's: the plain trooper shell painted off-white, a mint plus on the brow and over each ear. */
export function medicHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  helmet(m, sk, { mat: medicWhite, size: 1.03, ears: true, brim: true });
  m.add(at(frameE(P(0, 0.176, 0.114), -0.46), plus(0.027, 0.012)), medicMint, B.head, { rigid: true });
  for (const s of BOTH) m.add(at(frameE(P(s * 0.106, 0.142, -0.02), 0, s * Math.PI / 2, s * 0.2), plus(0.025, 0.012)), medicMint, B.head, { rigid: true });
  // The strap round it, with a spare dressing tucked under at the back.
  m.add(cut(torus(P(0, 0.116, -0.006), [0, 1, 0], 0.118, 0.0055), rbox(P(0, 0.05, 0), [0.2, 0.05, 0.3], 0.001)), PAINT.web(), B.head, { rigid: true });
  m.add(capsule(P(-0.034, 0.122, -0.132), P(0.034, 0.122, -0.132), 0.0155), medicCloth, B.head, { rigid: true });
  m.paint(rbox(P(0, 0.146, 0.12), [0.04, 0.004, 0.05], 0.001), accentOf(def, 0.7), 0.001);
}

/**
 * The team lead's, bare headed: an officer's peaked cap. A stiff crown wider than the head and raked up at the front, a braid round
 * the band, a glossy peak, and the one-eared headset he runs the squad on. The wide flat top is what tells it from a field cap.
 */
export function leadCap(m: Model, sk: Sk): void {
  const P = headP(sk);
  const wool = cloth(0x1f2a38, 0.3), band = cloth(0x141a22, 0.25);
  const gloss: Mat = { albedo: [0.018, 0.02, 0.024], rough: 0.16, metal: 0.3, detail: 2, wear: 0.4 };
  const O = P(0, 0, -0.008);
  const oval = (x: number, z: number): number => Math.hypot(x - O[0], (z - O[2]) / 1.13);
  const box = (y0: number, y1: number, r = 0.16): Pick<Shape, 'lo' | 'hi'> => ({ lo: [O[0] - r, O[1] + y0, O[2] - r - 0.01], hi: [O[0] + r, O[1] + y1, O[2] + r + 0.03] });
  const skull = longer(ellipsoid(P(0, 0.108, -0.008), [0.0885, 0.1, 0.092]), O[2], 1.13);
  // The crown: out of the band, flaring to its widest, then a flat lid. The whole of it is raked, high at the badge.
  const crown: Shape = {
    ...box(0.12, 0.27),
    f: (x, y, z) => {
      const h = y - O[1] - (z - O[2]) * 0.26;
      const t = Math.min(1, Math.max(0, (h - 0.15) / 0.05));
      const wall = 0.097 + 0.037 * t * t * (3 - 2 * t);
      const side = oval(x, z) - wall, lid = h - 0.212, under = 0.142 - h;
      const r = 0.011, u = Math.max(side + r, 0), v = Math.max(lid + r, 0);
      return Math.max(Math.min(Math.max(side, lid), 0) || Math.max(side, lid), Math.hypot(u, v) - r, under) * 0.8;
    },
  };
  m.add(cut(crown, skull), wool, B.head, { rigid: true });
  const ring = (y: number, h: number, out: number): Shape => ({ ...box(0.1, 0.18), f: (x, yy, z) => Math.max(Math.abs(oval(x, z) - out) - 0.006, Math.abs(yy - O[1] - y) - h) });
  m.add(ring(0.14, 0.017, 0.0968), band, B.head, { rigid: true });
  m.add(ring(0.153, 0.0032, 0.0992), brass, B.head, { rigid: true });
  m.add(ring(0.129, 0.0026, 0.0992), brass, B.head, { rigid: true });
  // The piping round the widest edge.
  m.add({ ...box(0.12, 0.29), f: (x, y, z) => Math.hypot(oval(x, z) - 0.1325, y - O[1] - (z - O[2]) * 0.26 - 0.2035) - 0.0036 }, brass, B.head, { rigid: true });
  const peak: Shape = {
    ...box(0.04, 0.16, 0.19),
    f: (x, y, z) => {
      const dx = x - O[0], dz = z - O[2];
      const sheet = Math.abs(y - (O[1] + 0.13 - (dz - 0.1) * 0.42 - dx * dx * 3)) - 0.0046;
      const outline = (Math.hypot(dx / 0.088, (dz - 0.082) / 0.086) - 1) * 0.08;
      return Math.max(sheet * 0.85, outline, 0.094 - oval(x, z), 0.05 - dz);
    },
  };
  m.add(peak, gloss, B.head, { rigid: true });
  // The badge: a plain shield with a bar across it.
  m.add(at(frameE(P(0, 0.19, 0.135), -0.2), blend(0.004, rbox([0, 0.004, 0], [0.0125, 0.0115, 0.006], 0.003), ellipsoid([0, -0.009, 0], [0.0105, 0.012, 0.006]))), brass, B.head, { rigid: true });
  // The headset over his right ear, its boom coming round to the mouth.
  m.add(cyl(P(-0.09, 0.076, -0.004), P(-0.113, 0.076, -0.004), 0.031, 0.007), darkSteel, B.head, { rigid: true });
  m.add(cyl(P(-0.112, 0.076, -0.004), P(-0.117, 0.076, -0.004), 0.017, 0.003), steel, B.head, { rigid: true });
  m.add(tube(spline([P(-0.108, 0.066, 0.016), P(-0.106, 0.026, 0.07), P(-0.07, 0.008, 0.112), P(-0.036, 0.01, 0.126)], 14), 0.0036), darkSteel, B.head, { rigid: true });
  m.add(ellipsoid(P(-0.032, 0.011, 0.127), [0.011, 0.008, 0.008]), rubber, B.head, { rigid: true });
}

/** The team lead's helmet: the trooper's shell under a brass-edged crest that runs from ear to ear, and two bars on the brow. */
export function leadHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const mat = PAINT.trooper(), dark = PAINT.trooperDark();
  helmet(m, sk, { mat, size: 1.05, ears: true, neckGuard: true });
  const C = P(0, 0.112, 0);
  // Standing across the head, so it shows from the front and from behind.
  const slice = (z: number, t: number): Shape => rbox([C[0], C[1] + 0.17, C[2] + z], [0.2, 0.17, t], 0.001);
  const arc = (r0: number, r1: number, z: number, t: number): Shape => {
    const s = slice(z, t);
    return { f: (x, y, zz) => { const r = Math.hypot(x - C[0], (y - C[1]) * 0.97); return Math.max(r - r1, r0 - r, s.f(x, y, zz)); }, lo: s.lo, hi: s.hi };
  };
  m.add(arc(0.1, 0.156, 0.004, 0.0085), dark, B.head, { rigid: true, k: 0.004 });
  m.add(arc(0.153, 0.1625, 0.004, 0.0115), brass, B.head, { rigid: true });
  m.add(arc(0.1, 0.128, 0.004, 0.02), mat, B.head, { rigid: true, k: 0.006 });
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.36;
    m.cut(capsule([C[0] + Math.sin(a) * 0.134, C[1] + Math.cos(a) * 0.134, C[2] - 0.03], [C[0] + Math.sin(a) * 0.134, C[1] + Math.cos(a) * 0.134, C[2] + 0.04], 0.0052), { detail: true });
  }
  for (const y of [0.158, 0.174]) m.add(at(frameE(P(0, y, 0.117 - (y - 0.158) * 0.7), -0.42), rbox([0, 0, 0], [0.027, 0.0048, 0.009], 0.002)), brass, B.head, { rigid: true });
  m.paint(rbox(P(0, 0.14, 0.12), [0.05, 0.0045, 0.05], 0.001), accentOf(def, 0.9), 0.001);
}

/** The Combat Medic's pack: a square canvas bag with a white lid, a plus as wide as a hand, and a stretcher rolled on its poles over the top. */
export function medicPack(f: Fit): void {
  const { m } = f;
  const canvas = PAINT.pouch(), web = PAINT.web();
  const z = -0.232;
  m.add(rbox([0, 1.3, z], [0.142, 0.182, 0.076], 0.028), canvas, B.chest, { rigid: true });
  // The lid comes over the top and half way down.
  m.add(rbox([0, 1.4, z - 0.008], [0.15, 0.092, 0.08], 0.026), medicCloth, B.chest, { rigid: true });
  m.add(at(frameE([0, 1.395, z - 0.088], 0), plus(0.062, 0.006)), medicMint, B.chest, { rigid: true });
  for (const s of BOTH) {
    m.add(rbox([s * 0.092, 1.3, z - 0.004], [0.0125, 0.188, 0.0835], 0.006), web, B.chest, { rigid: true });
    m.add(rbox([s * 0.092, 1.28, z - 0.088], [0.017, 0.012, 0.007], 0.003), darkSteel, B.chest, { rigid: true });
    // A round pouch on each side: fluid one side, a splint and rolled gauze the other.
    m.add(cyl([s * 0.166, 1.17, z + 0.012], [s * 0.166, 1.33, z + 0.012], 0.04, 0.012), canvas, B.chest, { rigid: true });
    m.add(cyl([s * 0.166, 1.322, z + 0.012], [s * 0.166, 1.352, z + 0.012], 0.034, 0.006), s > 0 ? medicWhite : darkSteel, B.chest, { rigid: true });
  }
  // The stretcher: canvas wound round two poles, strapped across the top, its ends past his shoulders.
  const y = 1.533, zz = z + 0.004;
  m.add(cyl([-0.222, y, zz], [0.222, y, zz], 0.049, 0.008), medicCloth, B.chest, { rigid: true });
  m.cut(tube(spline([[-0.23, y + 0.034, zz - 0.036], [0, y + 0.03, zz - 0.041], [0.23, y + 0.034, zz - 0.036]], 10), 0.0045), { detail: true });
  for (const o of [-0.017, 0.017]) m.add(cyl([-0.292, y + o, zz], [0.292, y + o, zz], 0.0115, 0.003), darkSteel, B.chest, { rigid: true });
  for (const s of BOTH) {
    for (const o of [-0.017, 0.017]) m.add(cyl([s * 0.262, y + o, zz], [s * 0.3, y + o, zz], 0.0145, 0.004), rubber, B.chest, { rigid: true });
    m.add(cyl([s * 0.118 - 0.012, y, zz], [s * 0.118 + 0.012, y, zz], 0.0525, 0.003), web, B.chest, { rigid: true });
  }
}

/** A white band round the upper arm with the plus facing out. */
export const medicArm = (s: Side) => (f: Fit): void => {
  const { m, sk } = f;
  const { upper: a, fore } = sk.armBones(s);
  const A = sk.pos[a]!, C = sk.pos[fore]!;
  const mid = add(A, scale(sub(C, A), 0.6)), d = norm(sub(C, A));
  m.add(conform(f.body, 0.007, 0.0075, cyl(add(mid, scale(d, -0.044)), add(mid, scale(d, 0.044)), 0.125, 0.002), 0.003), medicCloth, a);
  const out: V3 = norm([s, 0.12, 0]);
  const skin = touch(f.body, add(mid, scale(out, 0.16)), scale(out, -1), 0.16);
  m.add(at(frameZ(add(skin, scale(out, 0.013)), out), plus(0.029, 0.007)), medicMint, a, { rigid: true });
};

/** On his belt: two rolls of gauze, shears in a sheath and three tourniquets on a loop. */
export function medicHips(f: Fit): void {
  const { m } = f;
  const web = PAINT.web();
  for (const z of [-0.05, 0.022]) {
    const c = flank(f, 1, 0.965, z, 0.03);
    m.add(cyl(add(c, [0, -0.034, 0]), add(c, [0, 0.034, 0]), 0.034, 0.005), medicCloth, B.hips, { rigid: true });
    m.cut(cyl(add(c, [0, 0.02, 0]), add(c, [0, 0.05, 0]), 0.009, 0.001), { mat: web });
    m.add(rbox(add(c, [0, 0, 0]), [0.0365, 0.008, 0.0365], 0.004), web, B.hips, { rigid: true });
  }
  const c = flank(f, -1, 0.93, 0.02, 0.014);
  m.add(rbox(c, [0.012, 0.068, 0.024], 0.007), PAINT.pouch(), B.hips, { rigid: true });
  for (const z of [-0.013, 0.013]) m.add(torus(add(c, [0, 0.086, z]), [1, 0, 0], 0.0145, 0.004), medicMint, B.hips, { rigid: true });
  for (let i = 0; i < 3; i++) {
    const t = flank(f, -1, 0.94 - i * 0.004, -0.045 - i * 0.02, 0.016);
    m.add(rbox(t, [0.008, 0.052, 0.0095], 0.004), web, B.hips, { rigid: true });
    m.add(cyl(add(t, [-0.01, -0.016, 0]), add(t, [-0.01, 0.026, 0]), 0.0042, 0.001), medicWhite, B.hips, { rigid: true });
  }
}

/** Cloth over a trooper helmet, with scrim that breaks its outline. */
export function coveredHelmet(m: Model, sk: Sk): void {
  const P = headP(sk);
  const cover = cloth(0x3b4753, 0.75);
  const lumps = (s: Shape): Shape => ({ ...s, f: (x, y, z) => s.f(x, y, z) - fbm(x * 26, y * 26, z * 26, 2) * 0.004 });
  const dome = cut(ellipsoid(P(0, 0.115, -0.006), [0.112, 0.108, 0.128]), rbox(P(0, 0.05, -0.02), [0.2, 0.054, 0.3], 0.002), 0.008);
  m.add(lumps(cut(dome, rbox(P(0, 0.07, 0.12), [0.07, 0.03, 0.06], 0.01), 0.008)), cover, B.head, { rigid: true });
  m.add(cut(torus(P(0, 0.118, -0.006), [0, 1, 0], 0.119, 0.006), rbox(P(0, 0.05, 0), [0.2, 0.05, 0.3], 0.001)), PAINT.web(), B.head, { rigid: true });
  for (const s of BOTH) m.add(cyl(P(s * 0.09, 0.086, 0), P(s * 0.114, 0.086, 0), 0.04, 0.008), darkSteel, B.head, { rigid: true });
}

/** The Runner's head: his bare mask, a strap, and a pair of dust goggles shoved up on the brow. No time for a helmet. */
export function runnerGoggles(m: Model, sk: Sk): void {
  const P = headP(sk);
  const z0 = P(0, 0, -0.008)[2];
  m.add(longer(cut(cyl(P(0, 0.146, -0.008), P(0, 0.17, -0.008), 0.0965, 0.004), cyl(P(0, 0.05, -0.008), P(0, 0.24, -0.008), 0.078, 0.003)), z0, 1.13), cloth(0x55606a, 0.5), B.head, { rigid: true });
  const face = frameE(P(0, 0.163, 0.088), -0.42);
  m.add(at(face, blend(0.012, ellipsoid([-0.034, 0, 0], [0.036, 0.026, 0.024]), ellipsoid([0.034, 0, 0], [0.036, 0.026, 0.024]), rbox([0, 0.002, 0], [0.024, 0.012, 0.016], 0.008))), rubber, B.head, { rigid: true });
  for (const s of BOTH) m.add(at(face, ellipsoid([s * 0.034, 0, 0.014], [0.027, 0.0185, 0.0135])), { albedo: [0.05, 0.13, 0.16], rough: 0.08, metal: 0.6, detail: 2 }, B.head, { rigid: true });
  for (const s of BOTH) m.add(at(face, cyl([s * 0.066, 0, -0.012], [s * 0.078, 0, -0.018], 0.011, 0.003)), steel, B.head, { rigid: true });
}

// ---------------------------------------------------------------------------------------------------------------------
// The Warden (his own archetype, not a subtype): a shield technician. Foreclosure's militia keeps its priest (creatures.ts).
// ---------------------------------------------------------------------------------------------------------------------

const wardGrey = () => paintedMetal(0x77756c, 0.55, 0.9);
const wardDark = () => paintedMetal(0x2b2c2e, 0.5, 1);

/**
 * Pale grey plate over a sealed dark suit, a field generator on his back and two hexagonal emitters standing over his shoulders on
 * struts: that pair of panels is his outline. Four stacked lenses for a face, a console on his chest and a screen on his forearm.
 */
export function fieldWarden(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);
  const accent = accentOf(def), dim = accentOf(def, 0.6);
  const grey = wardGrey(), dark = wardDark(), web = PAINT.web();
  const seal: Mat = { albedo: [0.05, 0.05, 0.053], rough: 0.7, metal: 0.05, detail: DETAIL_CLOTH, wear: 0.3 };
  const { body, sockets } = clothedBody(m, sk, { suit: seal, mass: 1.02, folds: 0.8, glove: rubber });
  const torso = m.snapshot();
  const face = cuirass(m, body, sk, grey, { off: 0.026, top: 1.485, bottom: 1.2, width: 0.17 });
  groove(m, face, lineV(0, 1.2, 1.3, 0.16, 0.003, 0.2));
  belt(m, sk, torso, 1.03, web, darkSteel);
  for (const s of BOTH) {
    pauldron(m, sk, s, grey, { size: 1.04, tiers: 2 });
    kneePad(m, body, sk, s, dark);
    elbowPad(m, body, sk, s, dark);
    shinGuard(m, body, sk, s, grey);
    // A flat tool case strapped to each thigh.
    const [T0, S0] = [sk.pos[s > 0 ? B.thighL : B.thighR]!, sk.pos[s > 0 ? B.shinL : B.shinR]!];
    const leg = s > 0 ? B.thighL : B.thighR, tm = add(T0, scale(sub(S0, T0), 0.46)), td = norm(sub(S0, T0)), to: V3 = norm([s, 0, 0.35]);
    const ts = touch(body, add(tm, scale(to, 0.17)), scale(to, -1), 0.17);
    m.add(at(frameZ(add(ts, scale(to, 0.012)), to, td), cbox([0, 0, 0], [0.042, 0.082, 0.02], 0.008)), grey, leg, { rigid: true });
    m.add(at(frameZ(add(ts, scale(to, 0.033)), to, td), cbox([0, 0.01, 0], [0.03, 0.05, 0.004], 0.003)), dark, leg, { rigid: true });
    for (const o of [-0.05, 0.05]) m.add(conform(body, 0.005, 0.007, cyl(add(tm, scale(td, o - 0.011)), add(tm, scale(td, o + 0.011)), 0.14, 0.002), 0.002), web, leg);
    pouch(m, surfaceHit(torso, [s * 0.17, 0.95, 0.03], [-s, 0, 0]), web, { bone: B.hips, size: [0.032, 0.06, 0.045] });
    pouch(m, surfaceHit(torso, [s * 0.085, 1.09, 0.3], [0, 0, -1]), web, { bone: B.spine, size: [0.034, 0.042, 0.024] });
    const U = sk.pos[sk.armBones(s).upper]!;
    // The mark of the trade on both shoulders: an empty hexagon.
    const cap = touch(m.snapshot(), add(U, [s * 0.24, -0.002, 0.006]), [-s, 0, 0], 0.24);
    m.add(at(frameZ(add(cap, [s * 0.002, 0, 0]), [s, 0.16, 0]), cut(prism(ngon(6, 0.034), 0.012, 0.002), prism(ngon(6, 0.024), 0.04, 0.001))), dim, sk.armBones(s).upper, { rigid: true });
  }
  bracer(m, body, sk, -1, dark);

  // The console: a tilted slab under the breastplate with a lit screen, a row of keys and a guarded switch.
  const con = frameE(add(front({ m, sk, def, body: m.snapshot() }, 0, 1.225, 0.012), [0, 0, 0]), -0.38);
  m.add(at(con, rbox([0, 0, 0], [0.078, 0.05, 0.017], 0.007)), dark, B.chest, { rigid: true });
  m.add(at(con, rbox([-0.022, 0.012, 0.018], [0.043, 0.024, 0.003], 0.002)), { albedo: [0.012, 0.014, 0.016], rough: 0.12, metal: 0.4, detail: 2 }, B.chest, { rigid: true });
  for (let i = 0; i < 4; i++) m.add(at(con, rbox([-0.05 + i * 0.013, 0.004 + (i % 3) * 0.004, 0.0212], [0.0042, 0.006 + (i % 3) * 0.004, 0.0012], 0.0006)), accent, B.chest, { rigid: true });
  for (let i = 0; i < 5; i++) m.add(at(con, rbox([-0.056 + i * 0.0185, -0.028, 0.018], [0.0066, 0.0066, 0.004], 0.0018)), i === 4 ? brass : steel, B.chest, { rigid: true });
  m.add(at(con, cyl([0.052, 0.012, 0.012], [0.052, 0.012, 0.027], 0.015, 0.003)), steel, B.chest, { rigid: true });
  m.add(at(con, capsule([0.052, 0.012, 0.026], [0.056, 0.03, 0.04], 0.0045)), brass, B.chest, { rigid: true });

  // The generator: a finned block with two coils standing in it and a hot slot between them.
  const z = -0.235;
  m.add(cbox([0, 1.335, z], [0.146, 0.2, 0.068], 0.02), grey, B.chest, { rigid: true });
  m.add(cbox([0, 1.335, z - 0.058], [0.05, 0.166, 0.03], 0.01), dark, B.chest, { rigid: true });
  m.cut(rows(cbox([0, 1.335, z - 0.09], [0.034, 0.0052, 0.014], 0.002), 1, 0.026, 11), { detail: true, mat: dim });
  for (const s of BOTH) {
    const x = s * 0.098, zz = z - 0.062;
    m.add(cyl([x, 1.17, zz], [x, 1.5, zz], 0.041, 0.006), darkSteel, B.chest, { rigid: true });
    for (let i = 0; i < 9; i++) m.add(torus([x, 1.2 + i * 0.0335, zz], [0, 1, 0], 0.0415, 0.0085), i % 4 === 2 ? brass : dark, B.chest, { rigid: true });
    for (const y of [1.155, 1.515]) m.add(cyl([x, y - 0.018, zz], [x, y + 0.018, zz], 0.052, 0.006), grey, B.chest, { rigid: true });
    // The strut and its emitter panel.
    const foot: V3 = [s * 0.122, 1.52, z + 0.01], knee: V3 = [s * 0.205, 1.69, z - 0.008], hub: V3 = [s * 0.262, 1.835, z + 0.05];
    m.add(cyl(foot, knee, 0.0145, 0.003), darkSteel, B.chest, { rigid: true });
    m.add(cyl(add(foot, [s * -0.028, 0, 0]), add(knee, [s * -0.018, -0.02, 0]), 0.007, 0.002), steel, B.chest, { rigid: true });
    m.add(sphere(knee, 0.024), dark, B.chest, { rigid: true });
    m.add(cyl(knee, hub, 0.0125, 0.003), darkSteel, B.chest, { rigid: true });
    const out = norm([s * 0.62, 0.05, 1]);
    const fr = frameZ(hub, out);
    m.add(at(fr, prism(ngon(6, 0.104), 0.02, 0.006)), dark, B.chest, { rigid: true });
    m.add(at(fr, cut(prism(ngon(6, 0.112), 0.032, 0.005), prism(ngon(6, 0.094), 0.08, 0.002))), grey, B.chest, { rigid: true });
    m.add(at(frameZ(add(hub, scale(out, 0.0105)), out), cut(prism(ngon(6, 0.079), 0.006, 0.0015), prism(ngon(6, 0.067), 0.03, 0.001))), accent, B.chest, { rigid: true });
    m.add(at(frameZ(add(hub, scale(out, 0.0105)), out), cut(prism(ngon(6, 0.046), 0.006, 0.0015), prism(ngon(6, 0.036), 0.03, 0.001))), dim, B.chest, { rigid: true });
    m.add(at(frameZ(add(hub, scale(out, 0.012)), out), cyl([0, 0, -0.01], [0, 0, 0.012], 0.014, 0.003)), steel, B.chest, { rigid: true });
    // Its feed, off the coil and up behind the strut.
    hosePath(m, [[x, 1.53, zz], [s * 0.12, 1.62, z - 0.075], [s * 0.2, 1.74, z - 0.05], add(hub, scale(out, -0.012))], B.chest, { r: 0.0085 });
  }
  hosePath(m, [[-0.1, 1.17, z - 0.02], [-0.2, 1.13, -0.1], [-0.19, 1.14, 0.06], [-0.075, 1.19, 0.16]], B.chest, { r: 0.0095 });

  // His left forearm is a control box: a slab the length of the bone with a lit face and an aerial stub.
  const L = sk.armBones(1), E = sk.pos[L.fore]!, H = sk.pos[L.hand]!;
  const along = norm(sub(H, E)), mid = add(E, scale(sub(H, E), 0.5));
  const outL: V3 = norm([1, 0.1, 0.25]);
  const skin = touch(body, add(mid, scale(outL, 0.14)), scale(outL, -1), 0.14);
  const fr = frameZ(add(skin, scale(outL, 0.012)), outL, along);
  m.add(conform(body, 0.008, 0.012, cyl(add(mid, scale(along, -0.09)), add(mid, scale(along, 0.09)), 0.1, 0.003), 0.004), dark, L.fore);
  m.add(at(fr, cbox([0, 0, 0], [0.036, 0.086, 0.022], 0.007)), grey, L.fore, { rigid: true });
  m.add(at(fr, cbox([0, 0.02, 0.021], [0.026, 0.05, 0.004], 0.003)), { albedo: [0.012, 0.014, 0.016], rough: 0.12, metal: 0.4, detail: 2 }, L.fore, { rigid: true });
  for (let i = 0; i < 3; i++) m.add(at(fr, rbox([-0.012 + i * 0.012, 0.02 + (i - 1) * 0.009, 0.0255], [0.0036, 0.02, 0.0012], 0.0006)), accent, L.fore, { rigid: true });
  for (let i = 0; i < 2; i++) m.add(at(fr, cyl([-0.012 + i * 0.024, -0.055, 0.02], [-0.012 + i * 0.024, -0.055, 0.031], 0.0085, 0.002)), i ? brass : steel, L.fore, { rigid: true });

  // Head: a sealed shell with a heavy brow, and four short tubes side by side where a face would be.
  hood(m, sk, seal, { size: 0.99 });
  helmet(m, sk, { mat: grey, size: 1.06, ears: true, neckGuard: true });
  m.add(cut(ellipsoid(P(0, 0.066, 0.03), [0.093, 0.1, 0.092]), rbox(P(0, 0.07, -0.09), [0.22, 0.22, 0.12], 0.003)), dark, B.head, { rigid: true });
  m.add(cbox(P(0, 0.146, 0.098), [0.05, 0.015, 0.026], 0.005), darkSteel, B.head, { rigid: true });
  for (const [x, a, r] of [[-0.066, -0.42, 0.0195], [-0.0235, -0.06, 0.0235], [0.0235, 0.06, 0.0235], [0.066, 0.42, 0.0195]] as const) {
    const o = P(x, 0.096, 0.088 - Math.abs(a) * 0.035), d: V3 = [Math.sin(a), 0, Math.cos(a)];
    m.add(cyl(o, add(o, scale(d, 0.058)), r, 0.003), darkSteel, B.head, { rigid: true });
    m.add(cyl(add(o, scale(d, 0.046)), add(o, scale(d, 0.063)), r + 0.0032, 0.002), dark, B.head, { rigid: true });
    m.add(cyl(add(o, scale(d, 0.056)), add(o, scale(d, 0.0645)), r - 0.0035, 0.001), accent, B.head, { rigid: true });
  }
  respirator(m, sk, darkSteel, { filter: dark, side: true });
  // A flat fin aerial on each ear block.
  for (const s of BOTH) m.add(at(frameE(P(s * 0.119, 0.17, -0.02), 0.1, 0, s * -0.1), cbox([0, 0.03, 0], [0.004, 0.062, 0.02], 0.002)), dark, B.head, { rigid: true });
  m.paint(rbox(P(0, 0.2, 0.05), [0.008, 0.05, 0.12], 0.001), { albedo: [0.55, 0.42, 0.13], rough: 0.55, metal: 0.1, detail: 2, wear: 0.9 }, 0.0012);
  // A coil of cable on one hip, a meter on the other.
  const coil = flank({ m, sk, def, body: torso }, -1, 0.93, -0.03, 0.03);
  for (let i = 0; i < 3; i++) m.add(torus(add(coil, [i * -0.012, 0, 0]), [1, 0, 0], 0.056 - (i % 2) * 0.004, 0.0085), i === 1 ? brass : rubber, B.hips, { rigid: true });
  return sockets;
}

// ---------------------------------------------------------------------------------------------------------------------
// The Ultra Heavy Grenadier: a bomb disposal suit, a body of its own under the rocketeer's colour
// ---------------------------------------------------------------------------------------------------------------------

const quilt = (color: number): Mat => ({ albedo: hexc(color), rough: 0.94, metal: 0, detail: DETAIL_CLOTH, wear: 0.35 });

/**
 * A bomb technician's suit in the green troops' colour: padded rolls down the arms and legs, a slab over the chest and another hanging
 * over the groin, a collar that stands to his nose and a helmet like a diving bell with one thick curved window. All of it is his
 * body: none of it is a plate, and none of it comes off.
 */
export function bombSuit(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);
  const cloth0 = quilt(0x2c392f), pad = quilt(0x3a493e), dark = quilt(0x1c241f), web = PAINT.rocketeerWeb();
  const { body, sockets } = clothedBody(m, sk, { suit: cloth0, mass: 1.2, folds: 0.7, glove: leather(0x1c211d), bootMat: rubber });
  // Rolls round each limb, each one a separate stuffed ring, so he creases where he bends.
  const rolls = (a: V3, b: V3, bone: number, from: number, till: number, n: number, off: number, mat: Mat): void => {
    const d = norm(sub(b, a)), L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const step = ((till - from) * L) / n;
    for (let i = 0; i < n; i++) {
      const c = add(a, scale(d, from * L + step * (i + 0.5)));
      m.add(conform(body, off * 0.62, off, cyl(add(c, scale(d, -step * 0.47)), add(c, scale(d, step * 0.47)), 0.17, 0.004), 0.012), i % 2 ? pad : cloth0, bone);
    }
    // What shows in the creases is more suit, and not a hole.
    m.add(conform(body, off * 0.3, off * 0.62, cyl(add(a, scale(d, from * L)), add(a, scale(d, till * L)), 0.17, 0.004), 0.004), dark, bone);
  };
  for (const s of BOTH) {
    const A = sk.armBones(s);
    const leg = s > 0 ? [B.thighL, B.shinL, B.footL] : [B.thighR, B.shinR, B.footR];
    rolls(sk.pos[A.upper]!, sk.pos[A.fore]!, A.upper, 0.2, 0.92, 3, 0.03, pad);
    rolls(sk.pos[A.fore]!, sk.pos[A.hand]!, A.fore, 0.1, 0.82, 3, 0.022, pad);
    rolls(sk.pos[leg[0]!]!, sk.pos[leg[1]!]!, leg[0]!, 0.2, 0.9, 3, 0.036, pad);
    rolls(sk.pos[leg[1]!]!, sk.pos[leg[2]!]!, leg[1]!, 0.1, 0.78, 3, 0.028, pad);
    m.add(ellipsoid(add(sk.pos[A.upper]!, [s * 0.022, 0.012, 0]), [0.1, 0.092, 0.105]), pad, A.upper, { k: 0.02 });
    // A hard cap sewn on each knee.
    const K = sk.pos[leg[1]!]!;
    m.add(ellipsoid(add(K, [0, 0.01, 0.088]), [0.062, 0.075, 0.036]), dark, leg[1]!, { rigid: true, k: 0.008 });
  }
  // The trunk: one stuffed barrel in four rolls, a slab over the breast, and the apron over the groin in two pieces.
  m.add(conform(body, 0.012, 0.03, rbox([0, 1.19, 0], [0.25, 0.27, 0.3], 0.02), 0.006), dark, -1);
  for (const [i, y] of [1.42, 1.31, 1.2, 1.09].entries()) {
    m.add(conform(body, 0.026, 0.05, rbox([0, y, 0], [0.25, 0.052, 0.3], 0.02), 0.02), i % 2 ? pad : cloth0, i < 3 ? B.chest : B.spine);
  }
  m.add(conform(body, 0.02, 0.042, rbox([0, 0.95, 0], [0.26, 0.062, 0.3], 0.02), 0.018), cloth0, B.hips);
  const breast = conform(body, 0.066, 0.034, rbox([0, 1.32, 0.16], [0.165, 0.15, 0.16], 0.03), 0.012);
  m.add(breast, pad, B.chest);
  for (const x of [-0.075, 0.075]) m.cut(capsule([x, 1.19, 0.36], [x, 1.45, 0.36], 0.0055), { detail: true, k: 0.004 });
  belt(m, sk, m.snapshot(), 1.01, web, darkSteel, { width: 0.032, off: 0.012 });
  m.add(at(frameE([0, 0.86, 0.176], 0.1), rbox([0, 0, 0], [0.108, 0.125, 0.026], 0.022)), pad, B.hips, { rigid: true });
  m.add(at(frameE([0, 0.71, 0.196], 0.1), rbox([0, 0, 0], [0.088, 0.05, 0.022], 0.018)), cloth0, B.hips, { rigid: true });
  for (const s of BOTH) m.add(at(frameE([s * 0.192, 0.89, 0.02], 0, 0, s * 0.1), rbox([0, 0, 0], [0.024, 0.115, 0.1], 0.02)), pad, B.hips, { rigid: true });
  // The spine: overlapping scutes down his back, and the blower that keeps him breathing.
  for (let i = 0; i < 5; i++) m.add(at(frameE([0, 1.44 - i * 0.078, -0.196 - (i < 2 ? 0 : 0.004)], -0.14), rbox([0, 0, 0], [0.085, 0.05, 0.016], 0.013)), i % 2 ? dark : pad, B.chest, { rigid: true });
  m.add(cbox([0.115, 1.2, -0.215], [0.05, 0.07, 0.036], 0.012), darkSteel, B.chest, { rigid: true });
  m.cut(rows(cbox([0.115, 1.2, -0.255], [0.036, 0.0045, 0.012], 0.002), 1, 0.017, 6), { detail: true, mat: rubber });
  hosePath(m, [[0.115, 1.27, -0.215], [0.15, 1.42, -0.2], [0.115, 1.56, -0.15], P(0.075, 0.1, -0.12)], B.chest, { r: 0.0135 });

  // The collar: a funnel of the same padding, open only as far as he needs to see.
  const N = sk.pos[B.neck]!;
  const funnel = cut(cut(frustum(add(N, [0, -0.07, 0.004]), add(N, [0, 0.13, 0.014]), 0.19, 0.206, 0.02), cyl(add(N, [0, -0.1, 0.004]), add(N, [0, 0.24, 0.014]), 0.153, 0.01)), rbox(add(N, [0, 0.165, 0.18]), [0.12, 0.075, 0.12], 0.03), 0.02);
  m.add(funnel, pad, B.chest, { rigid: true });
  m.add(cut(torus(add(N, [0, 0.13, 0.014]), [0, 1, 0], 0.181, 0.03), rbox(add(N, [0, 0.165, 0.18]), [0.13, 0.08, 0.12], 0.03), 0.01), cloth0, B.chest, { rigid: true });

  // The helmet: a bell of padded steel, its window as wide as his face and as thick as a hand, a lamp each side.
  hood(m, sk, dark, { size: 0.94 });
  const bell = blend(0.03, ellipsoid(P(0, 0.106, -0.004), [0.136, 0.14, 0.15]), cyl(P(0, 0.0, -0.002), P(0, 0.09, -0.002), 0.132, 0.02));
  const face = rbox(P(0, 0.08, 0.16), [0.088, 0.062, 0.08], 0.03);
  m.add(cut(bell, face, 0.008), PAINT.rocketeer(), B.head, { rigid: true });
  m.add(cut(at(frameE(P(0, 0.08, 0.02), 0), cut(cyl([0, -0.074, 0], [0, 0.074, 0], 0.142, 0.01), cyl([0, -0.1, 0], [0, 0.1, 0], 0.118, 0.004))), rbox(P(0, 0.08, -0.1), [0.3, 0.3, 0.17], 0.004)), { albedo: [0.02, 0.06, 0.045], rough: 0.08, metal: 0.55, detail: 2 }, B.head, { rigid: true });
  const frame = cut(rbox(P(0, 0.08, 0.112), [0.106, 0.079, 0.052], 0.028), rbox(P(0, 0.08, 0.12), [0.088, 0.061, 0.12], 0.022));
  m.add(frame, darkSteel, B.head, { rigid: true });
  m.add(rbox(P(0, 0.076, 0.15), [0.062, 0.0065, 0.01], 0.003), accentOf(def, 0.85), B.head, { rigid: true });
  m.add(capsule(P(0, 0.226, -0.08), P(0, 0.244, 0.05), 0.021), pad, B.head, { rigid: true, k: 0.014 });
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.124, 0.158, 0.03), P(s * 0.128, 0.158, 0.092), 0.022, 0.004), darkSteel, B.head, { rigid: true });
    m.add(cyl(P(s * 0.128, 0.158, 0.088), P(s * 0.1283, 0.158, 0.096), 0.0185, 0.002), accentOf(def, 0.55), B.head, { rigid: true });
  }
  return sockets;
}

/** The plates he straps over it, each one bolted steel that can be shot off: a breast slab, two shoulder boards, two thigh boards. */
export function bombPlate(f: Fit): void {
  const { m, body, def } = f;
  const steelGreen = PAINT.rocketeer();
  const face = plate(m, body, 0.016, 0.024, rbox([0, 1.315, 0.2], [0.14, 0.125, 0.2], 0.02), steelGreen, B.chest, { bevel: 0.008 });
  groove(m, face, lineH(1.315, -0.14, 0.14, 0.3, 0.004, 0.2));
  rivets(m, m.snapshot(), [[-0.115, 1.42, 0], [0.115, 1.42, 0], [-0.115, 1.21, 0], [0.115, 1.21, 0]], [0, 0, -1], steel, B.chest, 0.0085);
  m.paint(rbox([0.07, 1.375, 0.4], [0.032, 0.0062, 0.2], 0.001), accentOf(def, 0.8), 0.001);
  stencil(m, [-0.062, 1.265, 0.36], 0.09, 0.03, 33);
}
export const bombShoulder = (s: Side) => (f: Fit): void => {
  pauldron(f.m, f.sk, s, PAINT.rocketeer(), { size: 1.5, tiers: 2 });
};
export const bombThigh = (s: Side) => (f: Fit): void => {
  const { m, sk, body } = f;
  const [thigh, shin] = s > 0 ? [B.thighL, B.shinL] : [B.thighR, B.shinR];
  const c = add(sk.pos[thigh]!, scale(sub(sk.pos[shin]!, sk.pos[thigh]!), 0.52));
  const face = plate(m, body, 0.014, 0.022, rbox(add(c, [s * 0.012, 0, 0.12]), [0.075, 0.135, 0.12], 0.018), PAINT.rocketeer(), thigh, { bevel: 0.008 });
  groove(m, face, lineH(c[1], c[0] - 0.08, c[0] + 0.08, 0.2, 0.004, 0.2));
};

// ---------------------------------------------------------------------------------------------------------------------
// The Spotter: a sniper's bodyguard, in the sniper's drab and not the troopers' blue
// ---------------------------------------------------------------------------------------------------------------------

export const SPOT = {
  plate: () => paintedMetal(0x5e5a40, 0.6, 0.9),
  dark: () => paintedMetal(0x3b3a2c, 0.6, 0.9),
  cloth: () => cloth(0x4d4833, 0.6),
  mat: () => cloth(0x6d6648, 0.5),
};

/** Under the plate: heavy drab cloth, a hood with one violet slit, taped cuffs. */
export function spotterBody(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const { body, sockets } = clothedBody(m, sk, { suit: SPOT.cloth(), mass: 1.05, folds: 1.2 });
  const torso = m.snapshot();
  const web = PAINT.web();
  belt(m, sk, torso, 1.03, web, web, { width: 0.026 });
  for (const s of BOTH) {
    pouch(m, surfaceHit(torso, [s * 0.1, 1.08, 0.3], [0, 0, -1]), SPOT.dark(), { bone: B.spine, size: [0.04, 0.05, 0.024] });
    elbowPad(m, body, sk, s, SPOT.dark());
    bracer(m, body, sk, s, SPOT.plate());
  }
  hood(m, sk, rubber);
  visorSlit(m, sk, accentOf(def));
  const P = headP(sk);
  m.add(blend(0.016, ellipsoid(P(0, 0.028, 0.09), [0.066, 0.046, 0.044]), cone(P(0, 0.018, 0.1), P(0, 0.006, 0.134), 0.034, 0.026)), darkSteel, B.head, { rigid: true });
  return sockets;
}

/** A deep shell with a pair of long field glasses pushed up on the brow. They are what tells his head from any other. */
export function spotterHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  helmet(m, sk, { mat: SPOT.plate(), size: 1.09, ears: true, neckGuard: true });
  // The mount, bolted over the brow, and its hinge.
  m.add(at(frameE(P(0, 0.182, 0.112), -0.5), rbox([0, 0, 0], [0.036, 0.022, 0.012], 0.005)), darkSteel, B.head, { rigid: true });
  m.add(cyl(P(-0.05, 0.196, 0.124), P(0.05, 0.196, 0.124), 0.01, 0.002), steel, B.head, { rigid: true });
  for (const s of BOTH) {
    const back = P(s * 0.035, 0.212, 0.076), mid = P(s * 0.037, 0.224, 0.142), nose = P(s * 0.04, 0.236, 0.2);
    m.add(cyl(back, mid, 0.021, 0.004), SPOT.dark(), B.head, { rigid: true });
    m.add(cone(mid, nose, 0.022, 0.031), SPOT.dark(), B.head, { rigid: true });
    m.add(cyl(sub(back, scale(norm(sub(nose, back)), 0.012)), back, 0.024, 0.004), rubber, B.head, { rigid: true });
    m.add(torus(nose, sub(nose, back), 0.031, 0.0042), steel, B.head, { rigid: true });
    m.add(cyl(mix(back, nose, 0.96), mix(back, nose, 0.99), 0.0275, 0.001), accentOf(def, 0.55), B.head, { rigid: true });
  }
  m.add(rbox(P(0, 0.222, 0.125), [0.022, 0.009, 0.03], 0.004), darkSteel, B.head, { rigid: true });
  m.paint(rbox(P(0, 0.146, 0.12), [0.034, 0.005, 0.05], 0.001), accentOf(def, 0.8), 0.001);
}

/** One broad plate with a high collar: he is meant to be what the round meets. */
export function spotterChest(f: Fit): void {
  const { m, sk, body, def } = f;
  const mat = SPOT.plate(), dark = SPOT.dark();
  const face = plate(m, body, 0.024, 0.026, rbox([0, 1.33, 0.1], [0.178, 0.15, 0.15], 0.034), mat, B.chest, { bevel: 0.008 });
  groove(m, face, lineH(1.405, -0.17, 0.17, 0.16, 0.003, 0.2));
  groove(m, face, lineH(1.265, -0.17, 0.17, 0.16, 0.003, 0.2));
  plate(m, body, 0.047, 0.016, rbox([0, 1.335, 0.1], [0.082, 0.056, 0.15], 0.018), dark, B.chest, { bevel: 0.006 });
  rivets(m, m.snapshot(), [[-0.145, 1.44, 0], [0.145, 1.44, 0], [-0.145, 1.225, 0], [0.145, 1.225, 0]], [0, 0, -1], steel, B.chest, 0.0066);
  const N = sk.pos[B.neck]!;
  const collar = cut(cut(frustum(add(N, [0, -0.05, -0.012]), add(N, [0, 0.084, -0.018]), 0.15, 0.137, 0.009), cyl(add(N, [0, -0.1, -0.012]), add(N, [0, 0.2, -0.018]), 0.112, 0.004)), rbox(add(N, [0, 0.085, 0.15]), [0.074, 0.05, 0.1], 0.02), 0.01);
  m.add(collar, mat, B.chest, { rigid: true });
  m.add(cut(torus(add(N, [0, 0.08, -0.018]), [0, 1, 0], 0.133, 0.0075), rbox(add(N, [0, 0.085, 0.15]), [0.08, 0.05, 0.1], 0.02)), darkSteel, B.chest, { rigid: true });
  m.paint(rbox([0, 1.352, 0.26], [0.046, 0.0055, 0.08], 0.001), accentOf(def, 0.9), 0.001);
  stencil(m, [0, 1.315, 0.26], 0.08, 0.024, 33);
  for (const s of BOTH) magPouch(m, front(f, s * 0.118, 1.2, 0.05), dark, B.chest, 0.03, 0.05, 0.02);
}

/**
 * On his back: the big spotting scope standing in its bracket behind the left shoulder, well over his head, its tripod folded beside
 * it, and the sniper's shooting mat rolled across the bottom. Nothing hangs from it.
 */
export function spotterPack(f: Fit): void {
  const { m, def } = f;
  const z = -0.225;
  m.add(rbox([0, 1.31, z + 0.03], [0.135, 0.17, 0.045], 0.022), SPOT.cloth(), B.chest, { rigid: true });
  m.add(rbox([0, 1.31, z - 0.018], [0.1, 0.13, 0.02], 0.014), SPOT.dark(), B.chest, { rigid: true });
  // The scope: eyepiece down, a fat hooded objective up.
  const lo: V3 = [0.082, 1.24, z - 0.05], hi: V3 = [0.116, 1.8, z - 0.03];
  const on = (t: number): V3 => mix(lo, hi, t);
  m.add(cyl(on(0), on(0.7), 0.034, 0.006), SPOT.dark(), B.chest, { rigid: true });
  m.add(cone(on(0.66), on(0.84), 0.034, 0.052), SPOT.dark(), B.chest, { rigid: true });
  m.add(cut(cyl(on(0.82), on(1), 0.053, 0.006), cyl(on(0.95), on(1.1), 0.045, 0.002)), SPOT.plate(), B.chest, { rigid: true });
  m.add(cyl(on(0.93), on(0.95), 0.045, 0.002), accentOf(def, 0.6), B.chest, { rigid: true });
  for (const t of [0.12, 0.44, 0.62]) m.add(torus(on(t), sub(hi, lo), 0.0345, 0.006), darkSteel, B.chest, { rigid: true });
  m.add(cyl(on(-0.05), on(0.02), 0.026, 0.005), rubber, B.chest, { rigid: true });
  for (const t of [0.12, 0.44]) m.add(rbox(add(on(t), [-0.012, 0, 0.034]), [0.03, 0.014, 0.022], 0.005), steel, B.chest, { rigid: true });
  // The tripod: three legs shut together, their feet up.
  for (const [x, dz] of [[-0.075, 0], [-0.105, 0.012], [-0.09, -0.022]] as const) {
    m.add(cyl([x, 1.17, z - 0.045 + dz], [x + 0.004, 1.52, z - 0.045 + dz], 0.0115, 0.002), darkSteel, B.chest, { rigid: true });
    m.add(cyl([x + 0.004, 1.5, z - 0.045 + dz], [x + 0.005, 1.6, z - 0.045 + dz], 0.008, 0.002), steel, B.chest, { rigid: true });
    m.add(sphere([x + 0.005, 1.602, z - 0.045 + dz], 0.0115), rubber, B.chest, { rigid: true });
  }
  m.add(rbox([-0.09, 1.19, z - 0.048], [0.036, 0.026, 0.034], 0.008), SPOT.dark(), B.chest, { rigid: true });
  for (const y of [1.27, 1.43]) m.add(rbox([-0.09, y, z - 0.046], [0.034, 0.009, 0.032], 0.004), PAINT.web(), B.chest, { rigid: true });
  // The mat.
  m.add(cyl([-0.19, 1.115, z + 0.005], [0.19, 1.115, z + 0.005], 0.052, 0.014), SPOT.mat(), B.chest, { rigid: true });
  for (const s of BOTH) {
    m.cut(torus([s * 0.19, 1.115, z + 0.005], [1, 0, 0], 0.03, 0.0036), { detail: true });
    m.add(cyl([s * 0.11 - 0.012, 1.115, z + 0.005], [s * 0.11 + 0.012, 1.115, z + 0.005], 0.0555, 0.003), PAINT.web(), B.chest, { rigid: true });
  }
}

export function spotterShoulder(s: Side) {
  return (f: Fit): void => {
    const { m, sk, def } = f;
    pauldron(m, sk, s, SPOT.plate(), { size: 1.3, tiers: 2 });
    const U = sk.pos[sk.armBones(s).upper]!;
    m.paint(rbox(add(U, [s * 0.09, -0.004, 0]), [0.14, 0.008, 0.2], 0.001), { albedo: [def.accent[0] * 0.6, def.accent[1] * 0.6, def.accent[2] * 0.6], rough: 0.55, metal: 0.1, detail: 2, wear: 0.9 }, 0.0012);
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The two snipers of the round modes. Violet glass, and no rags on either
// ---------------------------------------------------------------------------------------------------------------------

export const SLATE = {
  plate: () => paintedMetal(0x43414c, 0.55, 0.9),
  dark: () => paintedMetal(0x26252c, 0.55, 0.9),
  cloth: () => cloth(0x33313b, 0.5),
  jacket: () => cloth(0x2c2933, 0.45),
  trousers: () => cloth(0x3a3a34, 0.6),
};

/**
 * The Deadeye: a long lean man in a dark jacket with a deep cowl up. Inside it a flat mask, a slit for one eye and a long lens for
 * the other. Five rounds across his chest and a range card on his wrist; nothing else on him.
 */
export function deadeyeBody(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);
  const accent = accentOf(def), web = PAINT.web();
  const { body, sockets } = clothedBody(m, sk, { suit: SLATE.trousers(), mass: 0.92, folds: 1.1 });
  const legsOff = rbox([0, 0.44, 0], [0.8, 0.52, 0.6], 0.01);
  suit(m, body, SLATE.jacket(), { off: 0.013, folds: 1.1, seed: 9, exclude: [...handsAndHead(sk), legsOff] });
  const layer = m.snapshot();
  const quilt = cloth(0x3f3b49, 0.4);
  // A short shooter's vest, quilted where the stock sits, and its zip.
  for (const s of BOTH) m.add(conform(layer, 0.006, 0.012, rbox([s * 0.088, 1.34, 0.08], [0.078, 0.15, 0.14], 0.024), 0.005), quilt, B.chest);
  m.add(conform(layer, 0.006, 0.012, rbox([0, 1.34, -0.1], [0.166, 0.15, 0.14], 0.03), 0.005), quilt, B.chest);
  const vest = m.snapshot();
  for (let i = 0; i < 4; i++) groove(m, vest, lineH(1.36 + i * 0.03, -0.16, -0.03, 0.1, 0.0022, 0.2), 0.004);
  // Five long rounds in loops, slanting down across the left breast.
  for (let i = 0; i < 5; i++) {
    const x = 0.036 + i * 0.026, y = 1.335 - i * 0.004;
    const c = add(touch(vest, [x, y, 0.42], [0, 0, -1], 0.6), [0, 0, 0.008]);
    m.add(cyl(add(c, [0, -0.04, 0]), add(c, [0, 0.022, 0]), 0.0092, 0.002), brass, B.chest, { rigid: true });
    m.add(cone(add(c, [0, 0.022, 0]), add(c, [0, 0.056, 0]), 0.0072, 0.002), steel, B.chest, { rigid: true });
    m.add(rbox(add(c, [0, -0.012, 0.004]), [0.0125, 0.012, 0.009], 0.004), web, B.chest, { rigid: true });
  }
  belt(m, sk, layer, 1.03, web, web, { width: 0.024 });
  for (const s of BOTH) {
    kneePad(m, body, sk, s, SLATE.dark());
    const { fore, hand } = sk.armBones(s);
    m.add(padOn(layer, 0.008, at(frameY(sk.on(fore, hand, 0.82), sub(sk.pos[hand]!, sk.pos[fore]!)), rbox([0, 0, 0], [0.08, 0.02, 0.08], 0.006)), 0.005), SLATE.dark(), fore);
    const { upper } = sk.armBones(s);
    m.paint(at(frameY(sk.on(upper, fore, 0.34), sub(sk.pos[fore]!, sk.pos[upper]!)), rbox([0, 0, 0], [0.12, 0.008, 0.12], 0.001)), { albedo: [def.accent[0] * 0.55, def.accent[1] * 0.55, def.accent[2] * 0.55], rough: 0.8, detail: DETAIL_CLOTH }, 0.0015);
  }
  pouch(m, surfaceHit(layer, [0.17, 0.96, 0.02], [-1, 0, 0]), SLATE.dark(), { bone: B.hips, size: [0.028, 0.06, 0.046] });
  // The mask: a smooth shell, drawn back at the cheeks.
  hood(m, sk, rubber, { folds: 0.4 });
  m.add(blend(0.02, ellipsoid(P(0, 0.074, 0.03), [0.083, 0.088, 0.09]), ellipsoid(P(0, 0.012, 0.06), [0.05, 0.05, 0.058])), SLATE.dark(), B.head, { rigid: true });
  m.add(rbox(P(0.036, 0.094, 0.112), [0.024, 0.0065, 0.012], 0.004), accent, B.head, { rigid: true });
  const eye = P(-0.034, 0.094, 0.1), nose = P(-0.036, 0.096, 0.182);
  m.add(cyl(eye, mix(eye, nose, 0.7), 0.026, 0.004), darkSteel, B.head, { rigid: true });
  m.add(cone(mix(eye, nose, 0.62), nose, 0.026, 0.034), SLATE.plate(), B.head, { rigid: true });
  m.add(torus(nose, [0, 0, 1], 0.033, 0.0042), steel, B.head, { rigid: true });
  m.add(ellipsoid(P(-0.036, 0.096, 0.18), [0.029, 0.029, 0.009]), accent, B.head, { rigid: true });
  // The cowl: a hood with its own point, open in front, sitting down on the shoulders.
  const out = blend(0.05, ellipsoid(P(0, 0.112, -0.022), [0.128, 0.134, 0.142]), ellipsoid(P(0, 0.2, 0.03), [0.062, 0.05, 0.1]), cone(P(0, 0.03, -0.03), P(0, -0.1, -0.034), 0.118, 0.14));
  const inn = blend(0.05, ellipsoid(P(0, 0.106, -0.012), [0.114, 0.122, 0.132]), ellipsoid(P(0, 0.19, 0.03), [0.048, 0.04, 0.09]), cone(P(0, 0.03, -0.024), P(0, -0.13, -0.03), 0.104, 0.127));
  const face = blend(0.03, ellipsoid(P(0, 0.09, 0.17), [0.084, 0.108, 0.13]), ellipsoid(P(0, -0.02, 0.17), [0.06, 0.08, 0.1]));
  m.add(cut(cut(out, inn), face, 0.008), SLATE.jacket(), B.head, { rigid: true, k: 0.004 });
  // A stitched edge round the opening.
  m.cut(cut(ellipsoid(P(0, 0.09, 0.17), [0.093, 0.117, 0.14]), ellipsoid(P(0, 0.09, 0.17), [0.0895, 0.1135, 0.136])), { detail: true });
  return sockets;
}

/** Under the Heavy Sniper's plate: thick slate cloth, hooded, big knees for a man who works off them. */
export function heavySniperBody(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const { body, sockets } = clothedBody(m, sk, { suit: SLATE.cloth(), mass: 1.08, folds: 1 });
  const torso = m.snapshot(), web = PAINT.web();
  belt(m, sk, torso, 1.03, web, web, { width: 0.03 });
  for (const s of BOTH) {
    kneePad(m, body, sk, s, SLATE.plate(), 1.22);
    shinGuard(m, body, sk, s, SLATE.dark());
    elbowPad(m, body, sk, s, SLATE.plate());
    bracer(m, body, sk, s, SLATE.dark());
    pouch(m, surfaceHit(torso, [s * 0.1, 1.09, 0.3], [0, 0, -1]), SLATE.dark(), { bone: B.spine, size: [0.044, 0.05, 0.026] });
  }
  // His left shoulder has a light cap; the right one is `recoilShoulder`.
  pauldron(m, sk, 1, SLATE.dark(), { size: 1.02, tiers: 1 });
  hood(m, sk, rubber);
  visorSlit(m, sk, accentOf(def));
  return sockets;
}

/** One eye: a closed shell with a turret of three lenses where a face would be, the biggest lit. */
export function cyclopsHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const mat = SLATE.plate(), dark = SLATE.dark();
  helmet(m, sk, { mat, size: 1.1, neckGuard: true });
  // A blank faceplate, split down to the chin by a keel.
  const plateOut = cut(ellipsoid(P(0, 0.074, 0.03), [0.112, 0.112, 0.112]), rbox(P(0, 0.08, -0.09), [0.22, 0.24, 0.12], 0.004));
  m.add(cut(plateOut, rbox(P(0, 0.2, 0.1), [0.2, 0.05, 0.2], 0.01)), dark, B.head, { rigid: true });
  m.add(capsule(P(0, 0.034, 0.138), P(0, -0.03, 0.1), 0.012), mat, B.head, { rigid: true, k: 0.008 });
  for (const s of BOTH) for (let i = 0; i < 3; i++) m.cut(capsule(P(s * 0.05, 0.02 - i * 0.015, 0.09), P(s * 0.092, 0.028 - i * 0.015, 0.05), 0.0034), { detail: true, mat: rubber });
  // The turret.
  const c = P(-0.012, 0.1, 0.118);
  m.add(cyl(c, add(c, [0, 0, 0.03]), 0.063, 0.007), darkSteel, B.head, { rigid: true });
  for (const [x, y, r, l, lit] of [[-0.008, 0.014, 0.036, 0.062, 1], [0.034, -0.02, 0.018, 0.04, 0.45], [-0.02, -0.038, 0.016, 0.036, 0.45]] as const) {
    const a = add(c, [x, y, 0.024]), b = add(c, [x, y, 0.024 + l]);
    m.add(cut(cyl(a, b, r, 0.004), cyl(add(b, [0, 0, -0.012]), add(b, [0, 0, 0.02]), r * 0.84, 0.001)), dark, B.head, { rigid: true });
    m.add(torus(b, [0, 0, 1], r * 0.94, 0.0034), steel, B.head, { rigid: true });
    m.add(ellipsoid(add(b, [0, 0, -0.012]), [r * 0.84, r * 0.84, 0.007]), accentOf(def, lit), B.head, { rigid: true });
  }
  // A counterweight at the back, and the lead to it over the crown.
  m.add(rbox(P(0, 0.1, -0.142), [0.046, 0.034, 0.02], 0.009), dark, B.head, { rigid: true });
  m.add(tube(spline([P(-0.05, 0.15, 0.12), P(-0.052, 0.21, 0.06), P(-0.04, 0.226, -0.03), P(-0.022, 0.16, -0.132)], 18), 0.0062), rubber, B.head, { rigid: true });
}

/** A breastplate cut away at the right, where the stock goes, with a thick ribbed pad there instead. */
export function recoilPlate(f: Fit): void {
  const { m, sk, body, def } = f;
  const mat = SLATE.plate();
  const notch = rbox([-0.15, 1.46, 0.2], [0.07, 0.07, 0.2], 0.03);
  const face = plate(m, body, 0.024, 0.024, cut(rbox([0, 1.33, 0.1], [0.174, 0.148, 0.15], 0.032), notch, 0.01), mat, B.chest, { bevel: 0.008 });
  groove(m, face, lineH(1.28, -0.17, 0.17, 0.16, 0.003, 0.2));
  groove(m, face, lineV(0.03, 1.19, 1.28, 0.16, 0.003, 0.2));
  m.add(conform(body, 0.018, 0.03, rbox([-0.142, 1.452, 0.1], [0.052, 0.056, 0.15], 0.02), 0.008), rubber, B.chest, { rigid: true });
  for (let i = 0; i < 4; i++) m.cut(rbox([-0.142, 1.415 + i * 0.024, 0.22], [0.06, 0.0036, 0.05], 0.001), { detail: true });
  const N = sk.pos[B.neck]!;
  m.add(cut(cut(frustum(add(N, [0, -0.05, -0.012]), add(N, [0, 0.07, -0.018]), 0.146, 0.132, 0.009), cyl(add(N, [0, -0.1, -0.012]), add(N, [0, 0.2, -0.018]), 0.108, 0.004)), rbox(add(N, [0, 0.07, 0.15]), [0.076, 0.05, 0.1], 0.02), 0.01), SLATE.dark(), B.chest, { rigid: true });
  m.paint(rbox([0.095, 1.37, 0.24], [0.036, 0.006, 0.08], 0.001), accentOf(def, 0.9), 0.001);
  stencil(m, [0.08, 1.33, 0.24], 0.07, 0.024, 12);
  rivets(m, m.snapshot(), [[0.145, 1.445, 0], [0.145, 1.225, 0], [-0.145, 1.225, 0]], [0, 0, -1], steel, B.chest, 0.0062);
}

/** The gun side is twice the other: a great square-shouldered guard that takes the kick. */
export function recoilShoulder(f: Fit): void {
  const { m, sk, def } = f;
  pauldron(m, sk, -1, SLATE.plate(), { size: 1.5, tiers: 2 });
  const U = sk.pos[B.upperArmR]!;
  m.add(at(frameE(add(U, [-0.13, 0.06, 0]), 0, 0, 0.5), rbox([0, 0, 0], [0.014, 0.062, 0.088], 0.01)), SLATE.dark(), B.upperArmR, { rigid: true });
  for (const z of [-0.055, 0.055]) m.add(sphere(add(U, [-0.142, 0.086, z]), 0.0085), steel, B.upperArmR, { rigid: true });
  m.paint(rbox(add(U, [-0.1, -0.01, 0]), [0.16, 0.009, 0.22], 0.001), { albedo: [def.accent[0] * 0.6, def.accent[1] * 0.6, def.accent[2] * 0.6], rough: 0.55, metal: 0.1, detail: 2, wear: 0.9 }, 0.0012);
}

/** His rounds: five of them, as long as a forearm, standing in a steel quiver on his back. */
export function bigRounds(f: Fit): void {
  const { m } = f;
  const z = -0.215;
  m.add(rbox([0, 1.27, z + 0.02], [0.128, 0.12, 0.04], 0.02), SLATE.cloth(), B.chest, { rigid: true });
  m.add(at(frameE([0, 1.27, z - 0.03], 0, 0, 0.32), rbox([0, 0, 0], [0.128, 0.115, 0.034], 0.012)), SLATE.dark(), B.chest, { rigid: true });
  const fr = frameE([0, 1.27, z - 0.03], 0, 0, 0.32);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.049;
    m.add(at(fr, cyl([x, 0.06, 0], [x, 0.25, 0], 0.0205, 0.003)), brass, B.chest, { rigid: true });
    m.add(at(fr, cone([x, 0.25, 0], [x, 0.275, 0], 0.0205, 0.0145)), brass, B.chest, { rigid: true });
    m.add(at(fr, cone([x, 0.274, 0], [x, 0.36, 0], 0.0142, 0.0035)), i % 2 ? steel : darkSteel, B.chest, { rigid: true });
  }
  for (const y of [-0.03, 0.05]) m.add(at(fr, rbox([0, y, -0.004], [0.133, 0.012, 0.04], 0.005)), steel, B.chest, { rigid: true });
}
