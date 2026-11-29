/**
 * TIAMAT — Council Annihilation Engine (`tools/bake/archetypes/tiamat.ts`).
 *
 * Sculpted with heroic, realistic Juggernaut-class proportions (scale 1.76, bulk 1.62, reach 1.14 -> ~3.26 m tall):
 * small intimidating human-sized horned ogre-robot helmet hunkered deep inside a thick iron gorget between towering
 * spiked war-pauldrons, hyper-muscular bio-chimera limbs wrapped in contoured Council armor plates, hydraulic struts,
 * hoses, recessed molten collar vents, and weathered gunmetal/crimson livery faithful to TIAMAT's portrait icon.
 *
 * Heavy active weapons (105 mm shoulder howitzer, 30 mm right-forearm vulcan, articulated left 3-talon siege claw)
 * mount live onto the skinned `chest`, `foreArmR`, and `handL` bones in `src/allies/tiamat/model.ts`.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import type { Mat, Model } from '../model';
import {
  add, at, cone, cut, cyl, ellipsoid, frameE, frameY, frustum, mix, norm, rbox, scale, sphere, spline, sub, torus, tube, type V3,
} from '../sdf';
import {
  belt, boot, bracer, cuirass, headP, hood, hosePath, kneePad, panelLine, pauldron, plate, rivets, shinGuard, thighPlate,
} from '../parts/gear';
import { bone, cloth, darkSteel, glow, leather, paintedMetal, rubber, rust, steel } from '../parts/materials';
import { B, type Side, type Sk } from '../parts/skeleton';
import { clothedBody } from './soldiers';

const BOTH: readonly Side[] = [1, -1];

export function tiamat(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);

  // Portrait-faithful Council warlord materials: weathered gunmetal steel, slate armor trim, crimson war-paint,
  // dark alien-olive bio-chimera musculature under-suit, forged titanium tusks/spikes, and molten furnace optics.
  const gunmetal = paintedMetal(0x343d44, 0.44, 1.0);
  const slate = paintedMetal(0x4b565e, 0.40, 0.92);
  const iron = paintedMetal(0x23292f, 0.50, 1.0);
  const crimson = paintedMetal(0xb82218, 0.42, 0.72);
  const bioSuit = cloth(0x212824, 0.52);
  const hornMat: Mat = { ...bone, albedo: [0.48, 0.42, 0.35], rough: 0.46, metal: 0.16, wear: 0.65 };
  const hornTip: Mat = { ...bone, albedo: [0.72, 0.65, 0.56], rough: 0.38, metal: 0.24 };
  const tuskSteel: Mat = { ...steel, albedo: [0.84, 0.88, 0.92], rough: 0.22, metal: 0.94 };
  const eyeGlow = glow([1.0, 0.28, 0.08], 1.0);
  const ventAmber = glow([1.0, 0.44, 0.12], 0.82);
  const ventHot = glow([1.0, 0.74, 0.34], 0.92);
  const collarGlow = glow([1.0, 0.30, 0.09], 0.85);

  // ---- 1. Muscular Bio-Chimera Body Foundation (Juggernaut-class athletic bulk) ---------------------------------
  const { body, sockets } = clothedBody(m, sk, {
    suit: bioSuit,
    mass: 1.54,
    folds: 0.42,
    hands: 'fist',
    bootMat: iron,
  });

  // ---- 2. Sculpted Council War-Cuirass, Molten Collar Vents & Layered Abs ---------------------------------------
  const front = cuirass(m, body, sk, gunmetal, { off: 0.046, top: 1.56, bottom: 1.13, width: 0.325 });

  // Upper slate pectoral cowling & subtle crimson Council sternum chevron
  plate(m, body, 0.054, 0.022, rbox([0, 1.44, 0.15], [0.235, 0.085, 0.125], 0.016), slate, B.chest);
  plate(m, body, 0.056, 0.016, cone([0, 1.17, 0.18], [0, 1.32, 0.19], 0.018, 0.068), crimson, B.chest);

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
  panelLine(m, [-0.26, 1.36, 0.26], [0.26, 1.36, 0.26], 0.003);
  rivets(
    m,
    front,
    [-0.25, -0.17, 0.17, 0.25].flatMap(x => [[x, 1.50, 0], [x, 1.38, 0], [x, 1.24, 0], [x, 1.16, 0]] as V3[]),
    [0, 0, -1],
    steel,
    B.chest,
    0.0095,
  );

  // Segmented overlapping abdominal armor lames + heavy tactical war-belt + armored groin fauld
  for (let i = 0; i < 3; i++) {
    plate(
      m,
      body,
      0.040,
      0.020,
      rbox([0, 1.09 - i * 0.056, 0.11], [0.202 - i * 0.012, 0.034, 0.16], 0.014),
      i === 1 ? slate : iron,
      i < 1 ? B.spine : B.hips,
    );
  }
  belt(m, sk, m.snapshot(), 0.94, leather(0x161414), steel, { width: 0.042, off: 0.040 });
  // Compact crimson Council groin fauld plate + armored hip tassets
  m.add(rbox([0, 0.85, 0.178], [0.062, 0.084, 0.024], 0.008), crimson, B.hips, { rigid: true });
  m.add(rbox([0, 0.915, 0.188], [0.072, 0.026, 0.026], 0.006), gunmetal, B.hips, { rigid: true });

  // ---- 3. Towering Spiked Pauldrons, Hyper-Muscular Armored Arms & Juggernaut-Class Pillar Legs -----------------
  for (const s of BOTH) {
    // Layered Council war-pauldrons (broad, muscular, menacing — framing the small head)
    pauldron(m, sk, s, gunmetal, { size: 1.94, tiers: 2, flare: 0.30 });
    const { upper, fore, hand } = sk.armBones(s);
    const sh = sk.pos[upper]!;
    const el = sk.pos[fore]!;
    const w = sk.pos[hand]!;
    const uDir = norm(sub(el, sh));
    const fDir = norm(sub(w, el));

    // Crimson pauldron war-stripe inlay + tall angled Juggernaut-style collar ram-flange
    m.add(at(frameE(add(sh, [s * 0.145, 0.02, 0.02]), 0, 0, -s * 0.35), rbox([0, 0, 0], [0.024, 0.11, 0.115], 0.008)), crimson, upper, { rigid: true });
    m.add(at(frameE(add(sh, [s * 0.02, 0.20, -0.01]), 0, 0, s * 0.28), rbox([0, 0, 0], [0.028, 0.165, 0.165], 0.016)), slate, upper, { rigid: true });

    // Sharp forged-steel upturned shoulder spikes (matching TIAMAT portrait silhouette)
    m.add(cone(add(sh, [s * 0.07, 0.20, 0.04]), add(sh, [s * 0.17, 0.36, 0.05]), 0.028, 0.004), tuskSteel, upper, { rigid: true });
    m.add(cone(add(sh, [s * 0.04, 0.22, -0.07]), add(sh, [s * 0.11, 0.34, -0.09]), 0.022, 0.003), steel, upper, { rigid: true });

    // MASSIVE sculpted upper-arm bicep/tricep armor sleeves & armored elbow joints (eliminates skinny arm gap!)
    const uMid = mix(sh, el, 0.56);
    m.add(at(frameY(uMid, uDir), ellipsoid([0, 0, 0], [0.105, 0.165, 0.108])), bioSuit, upper, { k: 0.02 });
    m.add(at(frameY(add(uMid, [s * 0.022, 0.01, 0.012]), uDir), rbox([0, 0, 0], [0.088, 0.125, 0.095], 0.028)), gunmetal, upper, { rigid: true });
    m.add(at(frameY(add(uMid, [s * 0.032, 0.01, 0.0]), uDir), rbox([0, 0, 0], [0.076, 0.078, 0.104], 0.020)), iron, upper, { rigid: true });
    // Armored elbow shell
    m.add(at(frameY(add(el, [s * 0.015, 0, -0.02]), fDir), ellipsoid([0, 0, 0], [0.082, 0.088, 0.085])), slate, fore, { rigid: true });

    // Juggernaut-girth muscular armored forearms + hydraulic actuator struts + massive assault gauntlets
    bracer(m, body, sk, s, gunmetal);
    m.add(at(frameY(sk.on(fore, hand, 0.54), fDir), rbox([0, 0, 0], [0.095, 0.175, 0.092], 0.026)), gunmetal, fore, { rigid: true });
    m.add(at(frameY(sk.on(fore, hand, 0.58, s * 0.018, 0, 0.012), fDir), rbox([0, 0, 0], [0.078, 0.115, 0.098], 0.018)), iron, fore, { rigid: true });
    m.add(cyl(sk.on(fore, hand, 0.10, s * 0.096, 0, 0), sk.on(fore, hand, 0.86, s * 0.096, 0, 0), 0.016, 0.003), steel, fore, { rigid: true });

    // Heavy plated Juggernaut-class assault gauntlets
    const fist = add(w, scale(fDir, 0.095));
    m.add(at(frameY(fist, fDir), rbox([0, 0, 0], [0.098, 0.104, 0.100], 0.028)), slate, hand, { rigid: true });
    for (let i = -1; i <= 1; i++) {
      m.add(at(frameY(add(fist, scale(fDir, 0.088)), fDir), rbox([i * 0.056, 0, 0], [0.022, 0.018, 0.085], 0.009)), tuskSteel, hand, { rigid: true });
    }

    // JUGGERNAUT-CLASS MUSCULAR PILLAR LEGS (thick sculpted thighs + crimson armor bands + heavy shin greaves + hydraulic shocks!)
    const { thigh, shin, foot } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
    const q = 1.24;
    const tc = mix(T, K, 0.50);
    const sc = mix(K, A, 0.46);
    // Muscular armored hip tasset bridging waist to thigh
    m.add(at(frameE(add(T, [s * 0.09, 0.04, 0.01]), 0, 0, -s * 0.22), rbox([0, 0, 0], [0.032, 0.115, 0.115], 0.014)), iron, thigh, { rigid: true });
    // Heavy contoured thigh pillar armor
    thighPlate(m, body, sk, s, gunmetal);
    m.add(at(frameY(tc, sub(T, K)), rbox([0, 0, 0], [0.105 * q, 0.20, 0.115 * q], 0.032)), gunmetal, thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.02 * q, 0, 0]), sub(T, K)), rbox([0, 0, 0], [0.092 * q, 0.135, 0.128 * q], 0.022)), iron, thigh, { rigid: true });
    // Outer thigh crimson Council war-stripe inlay
    m.add(at(frameY(add(tc, [s * 0.112 * q, 0.01, 0.01]), sub(T, K)), rbox([0, 0, 0], [0.022, 0.125, 0.082], 0.008)), crimson, thigh, { rigid: true });
    // Massive armored knee prow + heavy shin greaves + outer hydraulic shock absorber
    kneePad(m, body, sk, s, slate, 1.50);
    shinGuard(m, body, sk, s, gunmetal);
    m.add(at(frameY(sc, sub(K, A)), rbox([0, 0, 0], [0.092 * q, 0.185, 0.102 * q], 0.030)), gunmetal, shin, { rigid: true });
    m.add(at(frameY(add(sc, [0, 0.03, 0.012]), sub(K, A)), rbox([0, 0, 0], [0.076 * q, 0.105, 0.114 * q], 0.018)), slate, shin, { rigid: true });
    m.add(cyl(add(tc, [s * 0.10 * q, 0.12, -0.05]), add(sc, [s * 0.072 * q, 0.10, -0.06]), 0.016, 0.003), steel, shin, { rigid: true });
    // Heavy plated assault boots with armored toe prow
    boot(m, sk, s, iron, { plated: gunmetal, height: 0.36 });
    m.add(rbox(sk.p(foot, 0, -0.02, 0.04), [0.105, 0.048, 0.195], 0.028), gunmetal, foot, { rigid: true });

    // Armored rear hydraulic power hoses routing from spine reactor to arms & hips
    hosePath(m, [[s * 0.19, 1.38, -0.22], [s * 0.35, 1.50, -0.14], sk.on(upper, fore, 0.68, s * 0.10, 0, -0.03)], B.chest, { r: 0.016, mat: rubber });
    hosePath(m, [[s * 0.11, 1.00, -0.15], [s * 0.20, 0.88, -0.14], mix(T, K, 0.35)], B.hips, { r: 0.014, mat: rubber });
  }

  // ---- 4. Compact Rear Furnace Reactor Pack & Slanted Exhaust Chimneys ------------------------------------------
  m.add(rbox([0, 1.33, -0.245], [0.20, 0.20, 0.088], 0.028), gunmetal, B.chest, { rigid: true });
  m.add(rbox([0, 1.33, -0.295], [0.138, 0.138, 0.032], 0.014), iron, B.chest, { rigid: true });
  for (let i = 0; i < 3; i++) {
    m.add(rbox([0, 1.265 + i * 0.062, -0.322], [0.105, 0.014, 0.012], 0.003), i === 1 ? ventHot : ventAmber, B.chest, { rigid: true });
  }
  for (const s of BOTH) {
    m.add(cyl([s * 0.155, 1.34, -0.25], [s * 0.19, 1.80, -0.29], 0.038, 0.005), darkSteel, B.chest, { rigid: true });
    m.add(
      cut(
        cyl([s * 0.185, 1.76, -0.285], [s * 0.195, 1.84, -0.295], 0.046, 0.004),
        cyl([s * 0.185, 1.78, -0.285], [s * 0.195, 1.88, -0.295], 0.030, 0.002),
      ),
      rust,
      B.chest,
      { rigid: true },
    );
    m.add(cyl([s * 0.185, 1.76, -0.285], [s * 0.19, 1.785, -0.29], 0.028), ventAmber, B.chest, { rigid: true });
  }

  // ---- 5. Thick Iron Gorget + Small, Realistic, Terrifying Horned TIAMAT Helmet ---------------------------------
  // Heavy sloped gorget collar framing his small human-sized helmet deep between the shoulders (Juggernaut style!)
  m.add(
    cut(
      frustum(sk.p(B.neck, 0, -0.09, -0.01), sk.p(B.neck, 0, 0.14, 0.015), 0.255, 0.138, 0.015),
      cyl(sk.p(B.neck, 0, -0.2, 0), sk.p(B.neck, 0, 0.3, 0), 0.095, 0.003),
    ),
    iron,
    B.chest,
    { rigid: true },
  );
  hood(m, sk, rubber, { size: 0.88 });

  // Small, intimidating human-sized hexagonal gunmetal cranium (~0.092 half-width, exact Juggernaut head ratio!)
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
