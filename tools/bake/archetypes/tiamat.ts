/**
 * TIAMAT — Council Annihilation Engine (`tools/bake/archetypes/tiamat.ts`).
 *
 * A Council Warlord chassis of his own, about a head taller than a Juggernaut (scale 1.94, bulk 1.52, reach 1.12:
 * head top about 3.5 m). What sets his outline apart from the Juggernaut's wall of ram plates and stacks:
 *   - canted, crimson-edged obsidian war-pauldrons fixed to the chest: two tiers and a horn on the right, a flat gun deck
 *     on the left that carries the 105 mm howitzer;
 *   - a high dorsal collar behind the head with a fan of crest blades;
 *   - a furnace pack with twin swept-back exhaust stacks and an armoured 30 mm ammo drum on the right rear;
 *   - a cinched waist with layered war-tassets, tapered cuisses and articulated greaves with knee spurs;
 *   - **no right forearm**: the right arm ends past the armoured elbow in a rotary-weapon coupling cuff that runs straight
 *     down the forearm bone, and the 30 mm rotary cannon is fitted to it at run time (`src/allies/tiamat/model.ts`).
 * The small horned ogre-robot helmet, tusks, molten collar vents and crimson war-paint are the portrait's.
 *
 * Fitted at run time, on bones: the howitzer and the belt's drum port on `chest`, the rotary cannon on `foreArmR`, the
 * three-talon siege claw on `handL`. `TIAMAT_MOUNTS` below is where the sculpt expects them; keep the two files in step.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import type { Mat, Model } from '../model';
import {
  add, at, cone, cut, cyl, ellipsoid, frameE, frameY, frameZ, frustum, inter, mix, norm, offset, rbox, scale, shell, sphere,
  spline, sub, torus, tube, type Frame, type Shape, type V3,
} from '../sdf';
import {
  belt, boot, bracer, cuirass, headP, hood, hosePath, kneePad, padOn, panelLine, pauldron, plate, rivets, shinGuard, thighPlate,
} from '../parts/gear';
import { bone, cloth, darkSteel, glow, leather, paintedMetal, rubber, rust, steel } from '../parts/materials';
import { B, type Side, type Sk } from '../parts/skeleton';
import { clothedBody } from './soldiers';

const BOTH: readonly Side[] = [1, -1];

/**
 * Where the run-time gear meets the sculpt, at modelling scale (multiply by the archetype's scale for metres).
 * `cuffEnd` is how far down the right forearm bone (-Y from the elbow) the coupling flange ends; `drumPort` is the mouth
 * of the feed throat on the ammo drum, where the belt goes in; `howitzerDeck` is the top of the turret ring on the left
 * pauldron. `HOWITZER_DECK` and `DRUM_PORT` in the rig are these two, in metres from the chest bone.
 */
export const TIAMAT_MOUNTS = {
  cuffEnd: 0.150,
  drumPort: [-0.375, 1.04, -0.215] as V3,
  howitzerDeck: [0.44, 1.64, -0.05] as V3,
} as const;

/**
 * A box whose X and Z half-sizes change along Y: `(1 + tx)` of `h` at the top, `(1 - tx)` at the bottom. Armour that
 * tapers like a limb does, where a plain box reads as a crate. Authored round the origin; place it with `at`.
 */
function taperBox(h: V3, tx: number, tz: number, r = 0.012): Shape {
  const [hx, hy, hz] = h;
  const mx = hx * (1 + Math.abs(tx)), mz = hz * (1 + Math.abs(tz));
  const by = hy - r;
  return {
    f: (x, y, z) => {
      const t = y / hy;
      const tc = t < -1 ? -1 : t > 1 ? 1 : t;
      const qx = Math.abs(x) - (hx * (1 + tx * tc) - r), qy = Math.abs(y) - by, qz = Math.abs(z) - (hz * (1 + tz * tc) - r);
      const ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, oz = qz > 0 ? qz : 0;
      const mm = qx > qy ? (qx > qz ? qx : qz) : qy > qz ? qy : qz;
      // The sloped faces shorten the true distance a little; 0.9 keeps the field from overshooting.
      return (Math.sqrt(ox * ox + oy * oy + oz * oz) + (mm < 0 ? mm : 0) - r) * 0.9;
    },
    lo: [-mx, -hy, -mz],
    hi: [mx, hy, mz],
  };
}

/** A flat blade: a cone from `a` to `b` squeezed between two faces `thick` apart, broad side facing `face`. */
function blade(a: V3, b: V3, r1: number, r2: number, face: V3, thick: number): Shape {
  const mid = mix(a, b, 0.5);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const slab = at(frameZ(mid, face, sub(b, a)), rbox([0, 0, 0], [Math.max(r1, r2) + 0.02, L / 2 + 0.03, thick / 2], thick * 0.3));
  return inter(cone(a, b, r1, r2), slab, 0.004);
}

export function tiamat(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);

  // Portrait-faithful Council warlord materials: weathered gunmetal steel, slate armor trim, crimson war-paint,
  // dark alien-olive bio-chimera musculature under-suit, forged titanium tusks/spikes, and molten furnace optics.
  const gunmetal = paintedMetal(0x343d44, 0.44, 1.0);
  const slate = paintedMetal(0x4b565e, 0.40, 0.92);
  const iron = paintedMetal(0x23292f, 0.50, 1.0);
  const obsidian = paintedMetal(0x171b21, 0.34, 0.85);
  const crimson = paintedMetal(0xb82218, 0.42, 0.72);
  const bioSuit = cloth(0x212824, 0.52);
  const hornMat: Mat = { ...bone, albedo: [0.48, 0.42, 0.35], rough: 0.46, metal: 0.16, wear: 0.65 };
  const hornTip: Mat = { ...bone, albedo: [0.72, 0.65, 0.56], rough: 0.38, metal: 0.24 };
  const tuskSteel: Mat = { ...steel, albedo: [0.84, 0.88, 0.92], rough: 0.22, metal: 0.94 };
  const brass: Mat = { ...steel, albedo: [0.66, 0.50, 0.22], rough: 0.34, metal: 0.95 };
  const eyeGlow = glow([1.0, 0.28, 0.08], 1.0);
  const ventAmber = glow([1.0, 0.44, 0.12], 0.82);
  const ventHot = glow([1.0, 0.74, 0.34], 0.92);
  const collarGlow = glow([1.0, 0.30, 0.09], 0.85);

  // ---- 1. Bio-chimera body: heavy through the chest, cinched at the waist, and no right forearm ------------------
  const { body, sockets } = clothedBody(m, sk, {
    suit: bioSuit,
    mass: 1.5,
    folds: 0.42,
    hands: 'fist',
    bootMat: iron,
  });
  // The waist is carved in at the flanks: shoulders to waist is a V, where a Juggernaut is a slab.
  for (const s of BOTH) m.cut(ellipsoid([s * 0.322, 1.07, 0.0], [0.108, 0.17, 0.26]), { k: 0.05, mat: bioSuit });

  // The right forearm and fist come off a hand's width past the elbow. What is left is the coupling the cannon bolts to.
  const armR = sk.armBones(-1);
  const elR = sk.pos[armR.fore]!;
  const wrR = sk.pos[armR.hand]!;
  const fR = norm(sub(wrR, elR));
  m.cut(cyl(add(elR, scale(fR, 0.05)), add(wrR, scale(fR, 0.3)), 0.18, 0.004), { mat: iron });

  // ---- 2. War-cuirass, molten collar vents and a narrow segmented abdomen ----------------------------------------
  // The cuirass is a shell standing 4 cm off the body. Left hollow, the under-suit beneath it is baked too, and the texture
  // unwrap can fold that hidden layer into the breastplate's own island and paint the plate in suit cloth (it did). So the
  // gap is packed solid first, under exactly the cuirass's footprint: nothing is left underneath to be mistaken for it.
  const CUIRASS = { off: 0.046, top: 1.56, bottom: 1.15, width: 0.305 };
  for (const z of [0.08, -0.1]) {
    const footprint = rbox([0, (CUIRASS.top + CUIRASS.bottom) / 2, z], [CUIRASS.width, (CUIRASS.top - CUIRASS.bottom) / 2, 0.14], 0.03);
    m.add(padOn(body, CUIRASS.off, footprint, 0.003), iron, B.chest, { rigid: true });
  }
  const front = cuirass(m, body, sk, gunmetal, CUIRASS);

  // Upper slate pectoral cowling & crimson Council sternum chevron
  plate(m, body, 0.054, 0.022, rbox([0, 1.44, 0.15], [0.225, 0.085, 0.125], 0.016), slate, B.chest);
  plate(m, body, 0.056, 0.016, cone([0, 1.17, 0.18], [0, 1.32, 0.19], 0.018, 0.068), crimson, B.chest);
  // Raked rib plates under each pectoral: they turn the chest's lower edge into a V that points at the belt.
  for (const s of BOTH) {
    plate(m, body, 0.05, 0.016, at(frameE([s * 0.17, 1.235, 0.13], 0, 0, s * 0.5), rbox([0, 0, 0], [0.085, 0.03, 0.13], 0.012)), slate, B.chest);
  }

  // Recessed molten reactor collar vents (portrait lines 440-444) set behind dark iron louver ribs
  m.cut(rbox([0, 1.445, 0.215], [0.092, 0.028, 0.045], 0.008), { k: 0.003, mat: ventAmber });
  m.add(rbox([0, 1.445, 0.185], [0.024, 0.022, 0.012], 0.003), ventHot, B.chest, { rigid: true });
  for (const x of [-0.042, 0.042]) {
    m.add(rbox([x, 1.445, 0.205], [0.009, 0.032, 0.016], 0.002), iron, B.chest, { rigid: true });
  }
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    m.add(rbox([i * 0.028, 1.445, 0.21], [0.0045, 0.028, 0.01], 0.0015), darkSteel, B.chest, { rigid: true });
  }

  // Deep armored panel seams & heavy steel chest bolts
  panelLine(m, [-0.25, 1.36, 0.26], [0.25, 1.36, 0.26], 0.003);
  rivets(
    m,
    front,
    [-0.24, -0.165, 0.165, 0.24].flatMap(x => [[x, 1.50, 0], [x, 1.38, 0], [x, 1.26, 0], [x, 1.18, 0]] as V3[]),
    [0, 0, -1],
    steel,
    B.chest,
    0.0095,
  );

  // Four narrowing abdominal lames, a war-belt, and a long crimson fauld
  for (let i = 0; i < 4; i++) {
    // Solid lames (`padOn`), for the same reason the cuirass is packed: no hidden suit under them.
    m.add(
      padOn(body, 0.05, rbox([0, 1.118 - i * 0.05, 0.11], [0.172 - i * 0.014, 0.03, 0.16], 0.012)),
      i % 2 === 1 ? gunmetal : iron,
      i < 2 ? B.spine : B.hips,
      { rigid: true },
    );
  }
  belt(m, sk, m.snapshot(), 0.94, leather(0x161414), steel, { width: 0.042, off: 0.036 });
  m.add(rbox([0, 0.94, 0.19], [0.075, 0.036, 0.022], 0.008), gunmetal, B.hips, { rigid: true });
  m.add(at(frameE([0, 0.94, 0.208], 0, 0, Math.PI / 4), rbox([0, 0, 0], [0.022, 0.022, 0.008], 0.003)), crimson, B.hips, { rigid: true });
  // The fauld: a tongue of crimson plate over the groin, steel-tipped, in two overlapping lengths.
  m.add(at(frameE([0, 0.845, 0.182], -0.1, 0, 0), taperBox([0.062, 0.075, 0.016], 0.3, 0, 0.008)), crimson, B.hips, { rigid: true });
  m.add(at(frameE([0, 0.775, 0.196], -0.14, 0, 0), taperBox([0.044, 0.06, 0.013], 0.42, 0, 0.007)), gunmetal, B.hips, { rigid: true });
  m.add(cone([0, 0.73, 0.202], [0, 0.69, 0.212], 0.02, 0.004), tuskSteel, B.hips, { rigid: true });
  // Rear skirt plate, short enough that a back-swinging thigh clears it.
  m.add(at(frameE([0, 0.865, -0.172], 0.14, 0, 0), taperBox([0.135, 0.07, 0.017], 0.18, 0, 0.009)), obsidian, B.hips, { rigid: true });
  m.add(at(frameE([0, 0.805, -0.184], 0.14, 0, 0), rbox([0, 0, 0], [0.108, 0.011, 0.019], 0.006)), crimson, B.hips, { rigid: true });

  // ---- 3. Arms: shoulder caps, tapered sleeves, the left gauntlet and the right coupling cuff ---------------------
  for (const s of BOTH) {
    // The round cap and two lames ride the arm; the canted wings above them are fixed to the chest (section 4).
    pauldron(m, sk, s, obsidian, { size: 1.5, tiers: 2, flare: 0.3 });
    const { upper, fore, hand } = sk.armBones(s);
    const sh = sk.pos[upper]!;
    const el = sk.pos[fore]!;
    const w = sk.pos[hand]!;
    const uDir = norm(sub(el, sh));
    const fDir = norm(sub(w, el));

    // Crimson war-stripe on the shoulder cap
    m.add(at(frameE(add(sh, [s * 0.128, 0.0, 0.02]), 0, 0, -s * 0.35), rbox([0, 0, 0], [0.02, 0.085, 0.07], 0.008)), crimson, upper, { rigid: true });

    // Upper-arm sleeve: thick at the shoulder, drawn in toward the elbow.
    const uMid = mix(sh, el, 0.56);
    m.add(at(frameY(uMid, uDir), ellipsoid([0, 0, 0], [0.09, 0.165, 0.088])), bioSuit, upper, { k: 0.02 });
    m.add(at(frameY(add(uMid, [s * 0.02, 0.01, 0.01]), uDir), taperBox([0.086, 0.122, 0.094], -0.14, -0.1, 0.028)), gunmetal, upper, { rigid: true });
    m.add(at(frameY(add(uMid, [s * 0.034, 0.012, 0.0]), uDir), taperBox([0.07, 0.078, 0.102], -0.12, -0.08, 0.02)), iron, upper, { rigid: true });
    m.add(at(frameY(add(uMid, [s * 0.088, 0.012, 0.0]), uDir), rbox([0, 0, 0], [0.014, 0.07, 0.03], 0.006)), crimson, upper, { rigid: true });

    if (s === 1) {
      // LEFT: armoured elbow, a gauntlet that widens to the wrist, and the socket hub the siege claw's talons close round.
      m.add(at(frameY(add(el, [s * 0.015, 0, -0.02]), fDir), ellipsoid([0, 0, 0], [0.08, 0.086, 0.083])), slate, fore, { rigid: true });
      m.add(cone(add(el, [0, 0.0, -0.07]), add(el, [s * 0.012, 0.035, -0.15]), 0.03, 0.005), tuskSteel, fore, { rigid: true });
      bracer(m, body, sk, s, gunmetal);
      m.add(at(frameY(sk.on(fore, hand, 0.54), fDir), taperBox([0.09, 0.17, 0.088], 0.14, 0.12, 0.026)), gunmetal, fore, { rigid: true });
      m.add(at(frameY(sk.on(fore, hand, 0.6, s * 0.018, 0, 0.012), fDir), taperBox([0.074, 0.105, 0.096], 0.12, 0.1, 0.018)), iron, fore, { rigid: true });
      m.add(at(frameY(sk.on(fore, hand, 0.6, s * 0.094, 0, 0.0), fDir), rbox([0, 0, 0], [0.012, 0.09, 0.034], 0.006)), crimson, fore, { rigid: true });
      m.add(cyl(sk.on(fore, hand, 0.10, -s * 0.09, 0, 0), sk.on(fore, hand, 0.86, -s * 0.09, 0, 0), 0.016, 0.003), steel, fore, { rigid: true });
      // The fist block, and a ringed hub on its end for the claw.
      const fist = add(w, scale(fDir, 0.092));
      m.add(at(frameY(fist, fDir), rbox([0, 0, 0], [0.094, 0.1, 0.096], 0.03)), slate, hand, { rigid: true });
      m.add(cyl(add(fist, scale(fDir, 0.085)), add(fist, scale(fDir, 0.125)), 0.078, 0.008), iron, hand, { rigid: true });
      m.add(torus(add(fist, scale(fDir, 0.105)), fDir, 0.08, 0.009), steel, hand, { rigid: true });
      m.add(cyl(add(fist, scale(fDir, 0.12)), add(fist, scale(fDir, 0.135)), 0.04, 0.004), collarGlow, hand, { rigid: true });
    } else {
      // RIGHT: an elbow knuckle on a trunnion pin, then the coupling cuff straight down the forearm bone (-Y). There is no
      // forearm: the cannon's receiver starts at the flange, on the same axis.
      const dn = (d: number, x = 0, z = 0): V3 => [el[0] + x, el[1] - d, el[2] + z];
      m.add(sphere(el, 0.09), slate, fore, { rigid: true });
      m.add(cyl(dn(0, -0.106), dn(0, 0.106), 0.05, 0.008), steel, fore, { rigid: true });
      for (const x of [-0.108, 0.108]) m.add(cyl(dn(0, x - 0.012), dn(0, x + 0.012), 0.064, 0.006), darkSteel, fore, { rigid: true });
      m.add(frustum(dn(0.03), dn(0.118), 0.08, 0.094, 0.006), gunmetal, fore, { rigid: true });
      m.add(cyl(dn(0.062), dn(0.086), 0.0925, 0.004), crimson, fore, { rigid: true });
      // Locking flange with a recessed socket and a ring of eight bolts.
      const end = TIAMAT_MOUNTS.cuffEnd;
      m.add(cut(cyl(dn(end - 0.036), dn(end), 0.106, 0.006), cyl(dn(end - 0.012), dn(end + 0.02), 0.07, 0.003)), iron, fore, { rigid: true });
      m.add(cyl(dn(end - 0.016), dn(end - 0.008), 0.068, 0.002), darkSteel, fore, { rigid: true });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        m.add(cyl(dn(end - 0.044, Math.cos(a) * 0.09, Math.sin(a) * 0.09), dn(end - 0.03, Math.cos(a) * 0.09, Math.sin(a) * 0.09), 0.013, 0.003), steel, fore, { rigid: true });
      }
      // Three short recoil dampers between the knuckle and the flange.
      for (const a of [Math.PI * 0.5, Math.PI * 1.17, Math.PI * 1.83]) {
        const x = Math.cos(a) * 0.098, z = Math.sin(a) * 0.098;
        m.add(cyl(dn(0.02, x * 0.86, z * 0.86), dn(end - 0.03, x, z), 0.014, 0.003), steel, fore, { rigid: true });
        m.add(cyl(dn(0.024, x * 0.86, z * 0.86), dn(0.066, x * 0.92, z * 0.92), 0.02, 0.004), darkSteel, fore, { rigid: true });
      }
    }

    // ---- Legs: tapered cuisses, tassets that ride the thigh, spurred knees and articulated greaves ----------------
    const { thigh, shin, foot } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
    const up = sub(T, K);
    const tc = mix(T, K, 0.52);
    const sc = mix(K, A, 0.44);

    thighPlate(m, body, sk, s, gunmetal);
    m.add(at(frameY(tc, up), taperBox([0.112, 0.185, 0.122], 0.13, 0.1, 0.034)), gunmetal, thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.022, 0, 0]), up), taperBox([0.098, 0.125, 0.134], 0.12, 0.08, 0.022)), iron, thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.118, 0.0, 0.01]), up), rbox([0, 0, 0], [0.014, 0.11, 0.05], 0.006)), crimson, thigh, { rigid: true });

    // Hip tassets: three lames down the outside of the thigh, each flaring further out, each hemmed in crimson.
    for (let i = 0; i < 3; i++) {
      const fr = frameE([T[0] + s * (0.126 + i * 0.016), T[1] + 0.03 - i * 0.084, 0.008], 0, 0, s * (0.15 + i * 0.075));
      m.add(at(fr, taperBox([0.019, 0.062, 0.108 - i * 0.008], 0, -0.14, 0.011)), i === 1 ? slate : obsidian, thigh, { rigid: true });
      m.add(at(fr, rbox([s * 0.003, -0.052, 0], [0.02, 0.011, 0.098 - i * 0.008], 0.006)), crimson, thigh, { rigid: true });
    }
    // Front tassets: two tongues over the top of each thigh.
    for (let i = 0; i < 2; i++) {
      const fr = frameE([T[0] + s * 0.012, T[1] - 0.045 - i * 0.092, 0.132 + i * 0.012], -(0.1 + i * 0.07), 0, 0);
      m.add(at(fr, taperBox([0.082 - i * 0.012, 0.062, 0.016], 0.2, 0, 0.009)), i === 0 ? obsidian : gunmetal, thigh, { rigid: true });
      if (i === 0) m.add(at(fr, rbox([0, -0.05, 0.003], [0.06, 0.008, 0.017], 0.004)), crimson, thigh, { rigid: true });
    }

    // Knee: a prow plate with a spur that rises past the joint, and a fan plate above it.
    kneePad(m, body, sk, s, slate, 1.45);
    m.add(at(frameE(sk.p(shin, 0, 0.012, 0.088), 0.2, 0, 0), taperBox([0.068, 0.07, 0.03], 0.16, 0, 0.014)), slate, shin, { rigid: true });
    m.add(blade(sk.p(shin, 0, 0.04, 0.1), sk.p(shin, 0, 0.215, 0.162), 0.046, 0.005, [s, 0, 0], 0.03), tuskSteel, shin, { rigid: true });
    m.add(at(frameE(sk.p(shin, 0, 0.03, 0.122), 0.32, 0, 0), rbox([0, 0, 0], [0.012, 0.045, 0.008], 0.004)), crimson, shin, { rigid: true });

    // Greave: a tapered shell, a calf plate behind it, and three overlapping lames down the front.
    shinGuard(m, body, sk, s, gunmetal);
    m.add(at(frameY(sc, sub(K, A)), taperBox([0.09, 0.18, 0.098], 0.2, 0.14, 0.03)), gunmetal, shin, { rigid: true });
    m.add(at(frameY(add(mix(K, A, 0.34), [0, 0, -0.045]), sub(K, A)), ellipsoid([0, 0, 0], [0.086, 0.15, 0.078])), iron, shin, { rigid: true });
    for (let j = 0; j < 3; j++) {
      const c = add(mix(K, A, 0.2 + j * 0.25), [0, 0, 0.094 - j * 0.008]);
      m.add(at(frameE(c, -0.07, 0, 0), taperBox([0.074 - j * 0.009, 0.064, 0.02], 0.14, 0, 0.009)), j === 1 ? slate : obsidian, shin, { rigid: true });
      if (j === 0) m.add(at(frameE(add(c, [0, -0.052, 0.004]), -0.07, 0, 0), rbox([0, 0, 0], [0.054, 0.007, 0.02], 0.004)), crimson, shin, { rigid: true });
    }
    m.add(cyl(add(tc, [s * 0.1, -0.06, -0.06]), add(sc, [s * 0.084, 0.1, -0.066]), 0.015, 0.003), steel, shin, { rigid: true });
    m.add(cyl(sk.p(foot, 0, 0.085, -0.004), sk.p(foot, 0, 0.125, -0.004), 0.084, 0.01), iron, shin, { rigid: true });

    // Plated boots: an armoured toe prow, and a spur at the heel.
    boot(m, sk, s, iron, { plated: gunmetal, height: 0.36 });
    // (the frame's +Y runs forward here, so the plates narrow and thin toward the toe)
    m.add(at(frameE(sk.p(foot, 0, -0.006, 0.05), Math.PI / 2 - 0.06, 0, 0), taperBox([0.092, 0.19, 0.05], -0.2, -0.24, 0.026)), gunmetal, foot, { rigid: true });
    m.add(at(frameE(sk.p(foot, 0, 0.024, 0.15), Math.PI / 2 - 0.2, 0, 0), taperBox([0.066, 0.075, 0.03], -0.26, -0.2, 0.014)), slate, foot, { rigid: true });
    m.add(cone(sk.p(foot, 0, 0.012, 0.215), sk.p(foot, 0, 0.03, 0.275), 0.03, 0.006), tuskSteel, foot, { rigid: true });
    m.add(cone(sk.p(foot, 0, 0.03, -0.1), sk.p(foot, 0, 0.1, -0.185), 0.028, 0.004), tuskSteel, foot, { rigid: true });

    // Hip hoses from the spine reactor
    hosePath(m, [[s * 0.11, 1.00, -0.15], [s * 0.2, 0.9, -0.15], mix(T, K, 0.3)], B.hips, { r: 0.014, mat: rubber });
  }
  // Left arm power hose (the right is fed by the ammo belt)
  hosePath(m, [[0.19, 1.38, -0.22], [0.33, 1.5, -0.15], sk.on(B.upperArmL, B.foreArmL, 0.68, 0.1, 0, -0.03)], B.chest, { r: 0.016, mat: rubber });

  // ---- 4. War-pauldrons: canted wings fixed to the chest, so a raised arm turns under them ------------------------
  /** One wing: the top of a flat dome, tilted so its outer edge lifts, with a crimson rim proud of its outer edge. */
  const wing = (fr: Frame, r: V3, s: Side, inner: number, mat: Mat, rimMat: Mat = crimson): void => {
    const dome = shell(ellipsoid([0, 0, 0], r), 0.024);
    const half = (r[0] + inner) / 2;
    const cap = rbox([s * (half - inner), r[1] * 0.5 + 0.06, 0], [half, r[1] * 0.5 + 0.04, r[2] + 0.02], 0.012);
    m.add(at(fr, inter(dome, cap, 0.006)), mat, B.chest, { rigid: true });
    // The rim: the same shell a little fatter, kept only along the lower edge.
    const band = rbox([s * (half - inner), r[1] * 0.14 + 0.02, 0], [half + 0.01, 0.01, r[2] + 0.03], 0.003);
    m.add(at(fr, inter(offset(dome, 0.004), band, 0.002)), rimMat, B.chest, { rigid: true });
  };
  {
    // RIGHT: two tiers and a horn. This is the side an enemy sees first, over the cannon.
    const sh = sk.pos[B.upperArmR]!;
    wing(frameE(add(sh, [-0.045, 0.04, -0.02]), 0, 0, -0.46), [0.27, 0.075, 0.178], -1, 0.11, obsidian);
    wing(frameE(add(sh, [0.02, 0.1, -0.03]), 0, 0, -0.74), [0.2, 0.06, 0.14], -1, 0.06, gunmetal);
    // Yoke block under the wings, tying them to the collar.
    m.add(at(frameE(add(sh, [0.07, 0.07, -0.05]), 0, 0, -0.4), rbox([0, 0, 0], [0.07, 0.04, 0.1], 0.02)), iron, B.chest, { rigid: true });
    // The shoulder horn: one heavy swept tusk off the upper wing, and a lesser spike behind it.
    const horn = spline([add(sh, [-0.075, 0.2, -0.02]), add(sh, [-0.16, 0.27, -0.035]), add(sh, [-0.215, 0.37, -0.06]), add(sh, [-0.2, 0.455, -0.09])], 14);
    m.add(tube(horn, t => 0.04 * (1 - t * 0.82)), iron, B.chest, { rigid: true });
    m.add(torus(add(sh, [-0.09, 0.212, -0.022]), norm([-0.78, 0.6, -0.12]), 0.041, 0.009), crimson, B.chest, { rigid: true });
    m.add(cone(add(sh, [-0.214, 0.385, -0.066]), add(sh, [-0.196, 0.476, -0.098]), 0.016, 0.0025), tuskSteel, B.chest, { rigid: true });
    m.add(cone(add(sh, [-0.06, 0.2, -0.11]), add(sh, [-0.13, 0.31, -0.16]), 0.026, 0.004), tuskSteel, B.chest, { rigid: true });
  }
  {
    // LEFT: one low wing, nearly flat: the howitzer's gun deck, with its turret ring.
    const sh = sk.pos[B.upperArmL]!;
    wing(frameE(add(sh, [0.04, 0.045, -0.02]), 0, 0, 0.2), [0.25, 0.07, 0.178], 1, 0.11, obsidian);
    m.add(at(frameE(add(sh, [-0.07, 0.07, -0.05]), 0, 0, 0.3), rbox([0, 0, 0], [0.07, 0.04, 0.1], 0.02)), iron, B.chest, { rigid: true });
    const deck = TIAMAT_MOUNTS.howitzerDeck;
    m.add(cyl(add(deck, [0, -0.075, 0]), add(deck, [0, -0.012, 0]), 0.09, 0.012), iron, B.chest, { rigid: true });
    m.add(cyl(add(deck, [0, -0.02, 0]), deck, 0.076, 0.004), steel, B.chest, { rigid: true });
    m.add(torus(add(deck, [0, -0.032, 0]), [0, 1, 0], 0.093, 0.007), crimson, B.chest, { rigid: true });
    // Two short spikes on the deck's outer edge keep the pair of shoulders in the same family. They stay under the
    // howitzer's breech as it traverses.
    m.add(cone(add(sh, [0.235, 0.07, 0.085]), add(sh, [0.31, 0.135, 0.105]), 0.022, 0.004), tuskSteel, B.chest, { rigid: true });
    m.add(cone(add(sh, [0.235, 0.07, -0.115]), add(sh, [0.3, 0.125, -0.145]), 0.02, 0.004), tuskSteel, B.chest, { rigid: true });
  }

  // ---- 5. High dorsal collar and its fan of crest blades ----------------------------------------------------------
  {
    // A flaring wall behind the head, open at the front, its top edge raked from the shoulders up to the nape.
    const c0: V3 = [0, 1.47, -0.035], c1: V3 = [0, 1.86, -0.1];
    const wall = cut(frustum(c0, c1, 0.215, 0.262, 0.004), frustum(add(c0, [0, -0.02, 0]), add(c1, [0, 0.02, 0]), 0.19, 0.238, 0.002));
    // Everything above this raked plane goes: it passes through the nape (y 1.83) and drops forward to the shoulders.
    const n: V3 = [0, Math.cos(0.61), Math.sin(0.61)];
    const rake = at(frameE(add([0, 1.6, -0.03], scale(n, 0.3)), 0.61, 0, 0), rbox([0, 0, 0], [0.5, 0.3, 0.7], 0.002));
    const open = rbox([0, 1.7, 0.27], [0.5, 0.4, 0.3], 0.002);
    const collar = cut(cut(wall, rake, 0.006), open, 0.006);
    m.add(collar, obsidian, B.chest, { rigid: true });
    // Crimson rim along the raked edge.
    const rimBand = at(frameE(add([0, 1.6, -0.03], scale(n, -0.008)), 0.61, 0, 0), rbox([0, 0, 0], [0.5, 0.008, 0.7], 0.002));
    m.add(inter(cut(offset(wall, 0.004), open), rimBand, 0.002), crimson, B.chest, { rigid: true });
    // Buttress ribs down the back of the wall.
    for (const x of [-0.11, 0, 0.11]) {
      m.add(cone([x, 1.5, -0.245 - (x === 0 ? 0.012 : 0)], [x * 1.12, 1.76, -0.335 + Math.abs(x) * 0.22], 0.026, 0.014), iron, B.chest, { rigid: true });
    }
    // Crest blades off the rim: tallest at the nape, shorter round to the shoulders. Each stands a little out from the wall.
    const R = 0.252;
    for (const [deg, rise] of [[0, 0.165], [-36, 0.135], [36, 0.135], [-70, 0.095], [70, 0.095]] as const) {
      const a = (deg * Math.PI) / 180;
      const radial: V3 = [Math.sin(a), 0, -Math.cos(a)];
      const z = -0.1 - R * Math.cos(a);
      const yRim = 1.6 + (-0.03 - z) * Math.tan(0.61);
      const base: V3 = [radial[0] * R, yRim - 0.07, z];
      const tip = add(base, add(scale(radial, 0.05 + rise * 0.25), [0, rise + 0.07, 0]));
      m.add(blade(base, tip, 0.048, 0.005, radial, 0.026), iron, B.chest, { rigid: true });
      const spine = blade(add(base, scale(radial, 0.012)), mix(base, tip, 0.72), 0.014, 0.004, radial, 0.012);
      m.add(spine, crimson, B.chest, { rigid: true });
    }
  }

  // ---- 6. Furnace pack: finned core, twin swept-back stacks, and the 30 mm ammo drum on the right rear ------------
  m.add(at(frameE([0.03, 1.31, -0.262], 0.08, 0, 0), taperBox([0.165, 0.2, 0.085], 0.12, 0, 0.03)), gunmetal, B.chest, { rigid: true });
  m.add(rbox([0.03, 1.31, -0.33], [0.125, 0.165, 0.022], 0.01), iron, B.chest, { rigid: true });
  for (let i = -2; i <= 2; i++) {
    m.add(rbox([0.03 + i * 0.05, 1.31, -0.356], [0.011, 0.15, 0.02], 0.005), obsidian, B.chest, { rigid: true });
  }
  for (const i of [-1.5, -0.5, 0.5, 1.5]) {
    m.add(rbox([0.03 + i * 0.05, 1.31, -0.35], [0.006, 0.118, 0.005], 0.002), Math.abs(i) < 1 ? ventHot : ventAmber, B.chest, { rigid: true });
  }
  for (const s of BOTH) {
    // Stacks raked hard to the rear: from the side they sweep back like spines, where a Juggernaut's stand straight up.
    const base: V3 = [0.03 + s * 0.09, 1.46, -0.3];
    const tip: V3 = [0.03 + s * 0.175, 1.72, -0.5];
    const d = norm(sub(tip, base));
    m.add(cyl(base, tip, 0.038, 0.005), darkSteel, B.chest, { rigid: true });
    m.add(cyl(mix(base, tip, 0.16), mix(base, tip, 0.6), 0.047, 0.006), slate, B.chest, { rigid: true });
    m.add(cyl(mix(base, tip, 0.34), mix(base, tip, 0.42), 0.0485, 0.004), crimson, B.chest, { rigid: true });
    m.add(
      cut(
        frustum(mix(base, tip, 0.86), add(tip, scale(d, 0.05)), 0.042, 0.058, 0.004),
        cyl(add(tip, scale(d, -0.02)), add(tip, scale(d, 0.1)), 0.036, 0.002),
      ),
      rust,
      B.chest,
      { rigid: true },
    );
    m.add(cyl(add(tip, scale(d, -0.03)), add(tip, scale(d, -0.012)), 0.034), ventAmber, B.chest, { rigid: true });
  }
  {
    // The drum lies across the right rear of the pack, its round face outward. The belt leaves from a swivel knuckle low on
    // that face (`TIAMAT_MOUNTS.drumPort`) and hangs to the cannon's breech.
    const y = 1.165, z = -0.3;
    const X0 = -0.31, X1 = -0.05;
    m.add(cyl([X0, y, z], [X1, y, z], 0.118, 0.014), gunmetal, B.chest, { rigid: true });
    for (const x of [X0 + 0.012, X1 - 0.012]) m.add(cyl([x - 0.014, y, z], [x + 0.014, y, z], 0.128, 0.006), iron, B.chest, { rigid: true });
    m.add(cyl([-0.262, y, z], [-0.236, y, z], 0.1215, 0.003), crimson, B.chest, { rigid: true });
    for (const x of [-0.215, -0.1]) m.add(cyl([x - 0.009, y, z], [x + 0.009, y, z], 0.123, 0.004), obsidian, B.chest, { rigid: true });
    // Outboard face: hub, three spokes, a ring of bolts.
    m.add(cyl([X0 - 0.022, y, z], [X0 + 0.01, y, z], 0.044, 0.006), steel, B.chest, { rigid: true });
    m.add(cyl([X0 - 0.03, y, z], [X0 - 0.018, y, z], 0.02, 0.003), brass, B.chest, { rigid: true });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      m.add(at(frameE([X0 - 0.008, y, z], a, 0, 0), rbox([0, 0.072, 0], [0.008, 0.04, 0.015], 0.005)), iron, B.chest, { rigid: true });
    }
    // Saddle bracket to the pack and a strap over the drum.
    m.add(rbox([-0.115, y + 0.06, -0.235], [0.085, 0.085, 0.045], 0.016), iron, B.chest, { rigid: true });
    m.add(cut(cyl([-0.172, y, z], [-0.142, y, z], 0.131, 0.004), cyl([-0.18, y, z], [-0.134, y, z], 0.117, 0.002)), darkSteel, B.chest, { rigid: true });
    // Feed throat on the drum's outboard end: a hooded box whose mouth faces down and forward, with a guide roller on
    // each lip. The belt goes in at `TIAMAT_MOUNTS.drumPort`, the middle of that mouth, lying across the slot.
    const port = TIAMAT_MOUNTS.drumPort;
    const tilt = 0.6;
    const throat = frameE(add(port, [0, 0.052 * Math.cos(tilt), -0.052 * Math.sin(tilt)]), tilt, 0, 0);
    m.add(
      cut(at(throat, taperBox([0.064, 0.06, 0.046], 0.1, 0.12, 0.012)), at(throat, rbox([0, -0.05, 0], [0.056, 0.03, 0.026], 0.004))),
      slate,
      B.chest,
      { rigid: true },
    );
    m.add(at(throat, rbox([0, -0.012, 0], [0.057, 0.008, 0.027], 0.003)), darkSteel, B.chest, { rigid: true });
    for (const z of [-0.044, 0.044]) {
      m.add(at(throat, cyl([-0.066, -0.056, z], [0.066, -0.056, z], 0.014, 0.003)), steel, B.chest, { rigid: true });
    }
    m.add(at(throat, rbox([0, 0.03, 0.047], [0.05, 0.008, 0.004], 0.002)), crimson, B.chest, { rigid: true });
    m.add(rbox([X0 - 0.03, y - 0.02, z + 0.03], [0.04, 0.05, 0.04], 0.012), iron, B.chest, { rigid: true });
  }

  // ---- 7. Thick iron gorget + small, realistic, terrifying horned TIAMAT helmet -----------------------------------
  m.add(
    cut(
      frustum(sk.p(B.neck, 0, -0.045, -0.02), sk.p(B.neck, 0, 0.14, 0.012), 0.2, 0.134, 0.012),
      cyl(sk.p(B.neck, 0, -0.2, 0), sk.p(B.neck, 0, 0.3, 0), 0.095, 0.003),
    ),
    iron,
    B.chest,
    { rigid: true },
  );
  hood(m, sk, rubber, { size: 0.88 });

  // Small, intimidating human-sized hexagonal gunmetal cranium (~0.092 half-width)
  const helmBase = ellipsoid(P(0, 0.090, 0.006), [0.094, 0.104, 0.104]);
  const helmFace = rbox(P(0, 0.083, 0.022), [0.086, 0.094, 0.094], 0.026);
  // Deep horizontal visor slit recess carved across the eyes
  const visorCut = rbox(P(0, 0.090, 0.118), [0.068, 0.018, 0.048], 0.004);
  m.add(cut(helmBase, visorCut), gunmetal, B.head, { rigid: true });
  m.add(cut(helmFace, visorCut), gunmetal, B.head, { rigid: true });

  // Layered slate forehead crown plate + 3 crisp vertical crimson Council forehead war-stripes (portrait lines 469-473)
  m.add(rbox(P(0, 0.153, 0.056), [0.068, 0.036, 0.054], 0.012), slate, B.head, { rigid: true });
  m.add(rbox(P(0, 0.160, 0.098), [0.010, 0.034, 0.018], 0.003), crimson, B.head, { rigid: true });
  for (const s of BOTH) {
    m.add(rbox(P(s * 0.028, 0.156, 0.094), [0.0085, 0.028, 0.016], 0.003), crimson, B.head, { rigid: true });
  }

  // Heavy scowling V-brow armor overhanging the eyes
  for (const s of BOTH) {
    m.add(
      at(frameE(P(s * 0.036, 0.113, 0.102), 0.16, -s * 0.14, -s * 0.24), rbox([0, 0, 0], [0.040, 0.011, 0.022], 0.004)),
      slate,
      B.head,
      { rigid: true },
    );
    // Fierce glowing crimson-amber ocular lenses recessed inside the dark visor slit
    m.add(
      at(frameE(P(s * 0.034, 0.090, 0.096), 0, -s * 0.12, -s * 0.16), rbox([0, 0, 0], [0.020, 0.0072, 0.010], 0.002)),
      eyeGlow,
      B.head,
      { rigid: true },
    );
    // Tiny temple sub-optic dots
    m.add(sphere(P(s * 0.072, 0.094, 0.078), 0.006), eyeGlow, B.head, { rigid: true });
    // Armored cheekbone plates
    m.add(
      at(frameE(P(s * 0.068, 0.050, 0.068), 0, s * 0.25, -s * 0.1), rbox([0, 0, 0], [0.024, 0.034, 0.038], 0.009)),
      slate,
      B.head,
      { rigid: true },
    );
  }

  // Armored lower jaw / vocoder respirator grille with subtle dark-ember furnace + 4 sharp upward-jutting titanium tusks
  m.add(rbox(P(0, 0.026, 0.076), [0.058, 0.036, 0.044], 0.011), iron, B.head, { rigid: true });
  m.add(rbox(P(0, 0.030, 0.106), [0.038, 0.013, 0.012], 0.003), ventAmber, B.head, { rigid: true });
  for (let i = -2; i <= 2; i++) {
    m.add(rbox(P(i * 0.014, 0.030, 0.116), [0.0042, 0.022, 0.009], 0.0012), darkSteel, B.head, { rigid: true });
  }
  for (const s of BOTH) {
    // Inner larger upward-jutting titanium tusks
    m.add(cone(P(s * 0.036, 0.004, 0.112), P(s * 0.046, 0.064, 0.124), 0.0125, 0.0025), tuskSteel, B.head, { rigid: true });
    // Outer secondary fangs
    m.add(cone(P(s * 0.056, 0.014, 0.098), P(s * 0.068, 0.060, 0.108), 0.0095, 0.002), tuskSteel, B.head, { rigid: true });
  }

  // Twin heavy, wide-swept armored biomechanical ogre horns (thicker bases, realistic aggressive sweep — not spindly antennae!)
  for (const s of BOTH) {
    const base = P(s * 0.078, 0.150, 0.020);
    m.add(cyl(P(s * 0.064, 0.142, 0.016), P(s * 0.100, 0.165, 0.026), 0.032, 0.006), iron, B.head, { rigid: true });
    m.add(torus(P(s * 0.098, 0.163, 0.026), norm([s * 0.80, 0.56, 0.22]), 0.030, 0.0055), collarGlow, B.head, { rigid: true });

    const hornPts = spline([
      base,
      P(s * 0.155, 0.192, 0.040),
      P(s * 0.215, 0.252, 0.062),
      P(s * 0.192, 0.312, 0.084),
    ], 14);
    m.add(tube(hornPts, t => 0.029 * (1 - t * 0.72)), hornMat, B.head, { rigid: true });
    // Armored ridge collar midway along each horn
    m.add(torus(P(s * 0.155, 0.192, 0.040), norm([s * 0.72, 0.64, 0.25]), 0.024, 0.0045), darkSteel, B.head, { rigid: true });
    // Sharpened bone-steel horn tip
    m.add(cone(P(s * 0.204, 0.282, 0.072), P(s * 0.186, 0.332, 0.092), 0.012, 0.0025), hornTip, B.head, { rigid: true });
  }

  return sockets;
}
