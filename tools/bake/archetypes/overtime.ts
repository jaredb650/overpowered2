/**
 * Endless Humans: Overtime — custom SDF character archetypes:
 *   - ot_officer:       Morale Officer (pressed khaki service tunic, Sam Browne belt, peaked cap)
 *   - ot_item9:         Item 9 Cyborg (asymmetric cranial titanium/human face, contoured carapace, hydraulic limbs, integrated arm cannon & shield emitter)
 *   - ot_linked:        Linked Pair (high-contrast bone-white & obsidian twin armor, dual-bar cyan visor, twin stub antennae, neural collar & spine ridge)
 *   - ot_rook:          Warrant Officer Rook (olive-grey flight coveralls, rescue-orange 4-point ejection harness, O2 pack & hose, gold-visor aviator helmet)
 *   - ot_provost_coat:  The Provost Marshal — Phase 1 (flowing double-breasted slate-grey greatcoat, white MP helmet, black Sam Browne)
 *   - ot_provost_tunic: The Provost Marshal — Phase 2 coat off (tailored dark charcoal duty tunic, crisp white Sam Browne belt & cross-strap, white MP helmet)
 *   - ot_mp:            MP Shield Detail (heavy contoured dark charcoal ballistic armor, white MP cross-strap & brassard; wears mpHelmet & curved mpShield)
 *
 * All minimum solid thicknesses stay >= 12-16 mm so Surface Nets at 5.2 mm voxels never punches holes.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { DETAIL_METAL, DETAIL_RUBBER, DETAIL_SKIN, Model, type Mat } from '../model';
import {
  add, at, blend, capsule, clamp, cone, cut, cyl, ellipsoid, fbm, frameE, frameY, frustum, hexBolt, inter, mix,
  norm, rbox, scale, sphere, spline, sub, torus, tube, type Shape, type V3,
} from '../sdf';
import { buildBody, hand, humanHead, torso } from '../parts/body';
import {
  antenna, belt, boot, bracer, conformBand, cuirass, drape, elbowPad, feet, groove, handsAndHead, headP, helmet,
  hood, hosePath, kneePad, lineH, lineV, padOn, pauldron, pouch, respirator, rivets, shinGuard, stencil, suit,
  thighPlate,
} from '../parts/gear';
import { cloth, darkSteel, glow, hazard, hexc, leather, paintedMetal, rubber, skin, steel } from '../parts/materials';
import { standardSockets } from '../parts/sockets';
import { B, type Side, type Sk } from '../parts/skeleton';
import { clothedBody } from './soldiers';

const BOTH: readonly Side[] = [1, -1];

/** Clean satin-painted composite or ceramic armor without heavy rust/scrap chips. */
function cleanArmor(color: number, rough = 0.34, metal = 0.22): Mat {
  return {
    albedo: hexc(color), rough, metal, detail: DETAIL_METAL, wear: 0.22,
    paint: (x, y, z, o) => {
      const n = fbm(x * 8, y * 8, z * 8, 2);
      const f = 0.94 + n * 0.14;
      o.r *= f; o.g *= f; o.b *= f;
      o.rough = clamp(o.rough + n * 0.08);
    },
  };
}

/** Polished dress leather (jackboots, Sam Browne belts, officer cap peak). */
function polishedLeather(color: number, rough = 0.28): Mat {
  return {
    albedo: hexc(color), rough, metal: 0.08, detail: DETAIL_RUBBER, wear: 0.18,
    paint: (x, y, z, o) => {
      const n = fbm(x * 14, y * 14, z * 14, 2);
      const f = 0.92 + n * 0.16;
      o.r *= f; o.g *= f; o.b *= f;
      o.rough = clamp(o.rough + n * 0.08);
    },
  };
}

/** Brushed metallic alloy (brass, silver, titanium, copper). */
function brushedMetal(color: number, rough = 0.32, metal = 0.92): Mat {
  return {
    albedo: hexc(color), rough, metal, detail: DETAIL_METAL, wear: 0.25,
    paint: (x, y, z, o) => {
      const grain = fbm(x * 26, y * 10, z * 26, 2);
      const f = 0.91 + grain * 0.18;
      o.r *= f; o.g *= f; o.b *= f;
      o.rough = clamp(o.rough + grain * 0.1);
    },
  };
}

/** Smoked polycarbonate ballistic visor: glossy dark mirror finish. */
const smokedVisor: Mat = { albedo: [0.025, 0.032, 0.044], rough: 0.07, metal: 0.65, detail: DETAIL_METAL };

/** Crisp warm human skin without zombie bruises. */
function healthySkin(base: V3 = [0.64, 0.49, 0.40]): Mat {
  return {
    albedo: base, rough: 0.56, detail: DETAIL_SKIN,
    paint: (x, y, z, o) => {
      const n = fbm(x * 10, y * 10, z * 10, 3);
      const f = 0.94 + n * 0.14;
      o.r *= f; o.g *= f; o.b *= f;
    },
  };
}

/**
 * AABB-safe raymarch onto `base`'s zero set. Unlike `surfaceHit()`, caps each step so `Field.dist()`
 * returning `1` outside its bounding box can never teleport past the torso onto the back side, then
 * refines the crossing with 8 binary-search steps.
 */
function rayHit(base: Shape, from: V3, dir: V3, maxDist = 0.36, fallback?: V3): V3 {
  const d = norm(dir);
  let t = 0;
  let tPrev = 0;
  for (let i = 0; i < 160 && t <= maxDist; i++) {
    const p = add(from, scale(d, t));
    const v = base.f(p[0], p[1], p[2]);
    if (v <= 0.0005) {
      if (i === 0) return p;
      let lo = tPrev;
      let hi = t;
      for (let b = 0; b < 8; b++) {
        const mid = (lo + hi) * 0.5;
        const mp = add(from, scale(d, mid));
        if (base.f(mp[0], mp[1], mp[2]) <= 0) hi = mid;
        else lo = mid;
      }
      return add(from, scale(d, (lo + hi) * 0.5));
    }
    tPrev = t;
    t += clamp(v * 0.65, 0.002, 0.016);
  }
  return fallback ?? add(from, scale(d, Math.min(maxDist * 0.55, 0.22)));
}

const hitFront = (base: Shape, x: number, y: number, dz = 0): V3 => {
  const p = rayHit(base, [x, y, 0.30], [0, 0, -1], 0.30, [x, y, 0.125]);
  return [p[0], p[1], p[2] + dz];
};
const hitBack = (base: Shape, x: number, y: number, dz = 0): V3 => {
  const p = rayHit(base, [x, y, -0.30], [0, 0, 1], 0.30, [x, y, -0.125]);
  return [p[0], p[1], p[2] - dz];
};
const hitTop = (base: Shape, x: number, z = 0, dy = 0): V3 => {
  const p = rayHit(base, [x, 1.76, z], [0, -1, 0], 0.34, [x, 1.56, z]);
  return [p[0], p[1] + dy, p[2]];
};
const hitSide = (base: Shape, side: Side, startX: number, y: number, z: number): V3 =>
  rayHit(base, [side * startX, y, z], [-side, 0, 0], 0.18, [side * (startX - 0.03), y, z]);

/**
 * Shard-free flat conforming strap/lapel/epaulet projected onto `base` via `padOn`.
 * Replaces `strap()` (which twists into spiky vertical ribbons whenever a spline nears `up`).
 */
function ribbonOn(
  m: Model, base: Shape, pts: readonly V3[], halfWidth: number, thick: number, mat: Mat, bone: number, bevel = 0.003,
): void {
  if (pts.length < 2) return;
  const segs: Shape[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segs.push(capsule(pts[i]!, pts[i + 1]!, halfWidth));
  }
  const mask = segs.length === 1 ? segs[0]! : blend(Math.max(0.003, halfWidth * 0.25), ...segs);
  m.add(padOn(base, thick, mask, bevel), mat, bone, { k: 0.0015 });
}

/** Pressed, tailored military hip-length tunic skirt shell (clean hem, zero tutu ruffles). */
function tailoredSkirt(
  m: Model, mat: Mat, o: { topY?: number; bottomY?: number; rxTop: number; rzTop: number; rxBot: number; rzBot: number; wall?: number },
): void {
  const topY = o.topY ?? 1.035;
  const botY = o.bottomY ?? 0.795;
  const wall = o.wall ?? 0.022;
  const h = topY - botY;
  const round = 0.007;
  const lo: V3 = [-(o.rxBot + 0.02), botY - 0.02, -(o.rzBot + 0.02)];
  const hi: V3 = [o.rxBot + 0.02, topY + 0.02, o.rzBot + 0.02];
  const shell: Shape = {
    f: (x, y, z) => {
      const t = clamp((topY - y) / h, 0, 1);
      const rx = o.rxTop + (o.rxBot - o.rxTop) * t;
      const rz = o.rzTop + (o.rzBot - o.rzTop) * t;
      // Subtle tailored vertical crease modulation (2 mm max, pressed look).
      const crease = Math.cos(Math.atan2(x, z) * 4) * 0.002 * t;
      const nx = x / rx;
      const nz = z / rz;
      const rNorm = Math.sqrt(nx * nx + nz * nz);
      const rScale = Math.min(rx, rz);
      const dOut = (rNorm - 1) * rScale + crease;
      const dIn = -((rNorm - 1) * rScale + wall + crease);
      const dRad = Math.max(dOut, dIn);
      const dY = Math.max(y - topY, botY - y);
      const ox = Math.max(dRad + round, 0);
      const oy = Math.max(dY + round, 0);
      return Math.min(Math.max(dRad + round, dY + round), 0) + Math.sqrt(ox * ox + oy * oy) - round;
    },
    lo,
    hi,
  };
  // Crisp narrow front overlap split & subtle rear center vent notch.
  const frontSplit = rbox([0, botY + 0.04, o.rzBot], [0.005, 0.055, 0.04], 0.002);
  const backVent = rbox([0, botY + 0.04, -o.rzBot], [0.007, 0.065, 0.04], 0.002);
  m.add(cut(cut(shell, frontSplit, 0.002), backVent, 0.002), mat, B.hips, { k: 0.005 });
  // Vertical pressed front seam line above the split.
  m.cut(rbox([0, (topY + botY) * 0.5, o.rzBot], [0.0025, h * 0.48, 0.025], 0.001), { k: 0.001 });
}

/** Trace a silky-smooth conforming diagonal Sam Browne strap over both front and back of `base`. */
function diagonalStrap(
  m: Model, base: Shape, mat: Mat, fromRightShoulder = true, width = 0.034, thick = 0.010, bone = B.chest, shX = 0.118,
): void {
  const sTop = fromRightShoulder ? -1 : 1;
  const sBot = -sTop;
  const pts: V3[] = [];
  // Front waist -> front right/left shoulder
  for (let i = 6; i >= 0; i--) {
    const t = i / 6;
    const x = sTop * shX + (sBot * 0.138 - sTop * shX) * t;
    const y = 1.50 - t * 0.48;
    pts.push(hitFront(base, x, y, 0));
  }
  // Over the shoulder crest (3 tight points so padOn bridges continuously)
  pts.push(hitTop(base, sTop * shX, 0.036, 0));
  pts.push(hitTop(base, sTop * shX, 0.0, 0));
  pts.push(hitTop(base, sTop * shX, -0.036, 0));
  // Back shoulder -> back opposite waist
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const x = sTop * shX + (sBot * 0.138 - sTop * shX) * t;
    const y = 1.50 - t * 0.48;
    pts.push(hitBack(base, x, y, 0));
  }
  ribbonOn(m, base, pts, width * 0.5, thick, mat, bone, 0.0025);
}

/** Crisp sculpted white MP brassard around the upper left arm (`side = 1`). */
function mpBrassard(m: Model, base: Shape, sk: Sk, whiteMat: Mat, bandMat: Mat): void {
  const { upper, fore } = sk.armBones(1);
  const c = sk.on(upper, fore, 0.36);
  const bandMask = cyl(sk.on(upper, fore, 0.24), sk.on(upper, fore, 0.48), 0.14, 0.004);
  const cuff = padOn(base, 0.0085, bandMask, 0.003);
  m.add(cuff, whiteMat, upper, { k: 0.002 });
  // Bold dark center stripe & emblem bars wrapping outer sleeve.
  const midMask = cyl(sk.on(upper, fore, 0.33), sk.on(upper, fore, 0.39), 0.16, 0.002);
  m.paint(inter(midMask, rbox(add(c, [0.06, 0, 0]), [0.09, 0.022, 0.048], 0.002)), bandMat, 0.0015);
  // Subtle top/bottom dark piping edges.
  m.paint(cyl(sk.on(upper, fore, 0.245), sk.on(upper, fore, 0.262), 0.15, 0.001), bandMat, 0.001);
  m.paint(cyl(sk.on(upper, fore, 0.458), sk.on(upper, fore, 0.475), 0.15, 0.001), bandMat, 0.001);
}

/** Shared white ceramic MP commander helmet + smoked drop visor + clean respirator (for Provost Marshal). */
function provostCommanderHead(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const ceramicWhite = cleanArmor(0xeaf0f5, 0.22, 0.14);
  const bandDark = cleanArmor(0x1b2028, 0.38, 0.18);
  const silver = brushedMetal(0xcfd6de, 0.22, 0.95);
  const iceAccent = glow([def.accent[0], def.accent[1], def.accent[2]], 0.9);
  const balaclava = cloth(0x161a21, 0.08);

  // Dark matte balaclava enclosing skull/neck smoothly (no spiky collar).
  hood(m, sk, balaclava, { size: 1.02, folds: 0.35 });

  // Clean sculpted dark tactical respirator over nose/chin.
  const maskBody = blend(
    0.014,
    ellipsoid(P(0, 0.026, 0.082), [0.062, 0.042, 0.042]),
    frustum(P(0, 0.024, 0.098), P(0, 0.014, 0.128), 0.032, 0.023, 0.006),
  );
  m.add(maskBody, rubber, B.head, { rigid: true });
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.044, 0.018, 0.090), P(s * 0.068, 0.012, 0.104), 0.019, 0.005), darkSteel, B.head, { rigid: true });
  }
  m.add(cyl(P(0, 0.014, 0.125), P(0, 0.014, 0.132), 0.017, 0.003), darkSteel, B.head, { rigid: true });

  // Iconic bright-white domed MP ballistic helmet shell.
  const dome = ellipsoid(P(0, 0.118, -0.008), [0.114, 0.112, 0.128]);
  let shell = cut(dome, rbox(P(0, 0.048, -0.01), [0.24, 0.056, 0.30], 0.004), 0.008);
  shell = cut(shell, rbox(P(0, 0.072, 0.125), [0.085, 0.042, 0.07], 0.012), 0.008);
  m.add(shell, ceramicWhite, B.head, { rigid: true });

  // Rear ballistic neck guard flare.
  const neckGuard = cut(
    ellipsoid(P(0, 0.052, -0.056), [0.116, 0.068, 0.094]),
    ellipsoid(P(0, 0.052, -0.012), [0.092, 0.095, 0.098]),
  );
  m.add(cut(neckGuard, rbox(P(0, 0.052, 0.14), [0.24, 0.20, 0.16], 0.004)), ceramicWhite, B.head, { rigid: true });

  // Crisp dark charcoal wrap-around MP helmet band.
  m.paint(rbox(P(0, 0.136, -0.008), [0.18, 0.014, 0.18], 0.002), bandDark, 0.002);
  // Subtle dark central dorsal crown stripe (rear half).
  m.paint(rbox(P(0, 0.21, -0.03), [0.014, 0.08, 0.14], 0.002), bandDark, 0.002);

  // Embossed silver MP shield crest badge centered on front forehead.
  const crest = blend(
    0.004,
    rbox(P(0, 0.168, 0.104), [0.022, 0.024, 0.012], 0.005),
    cone(P(0, 0.148, 0.108), P(0, 0.134, 0.112), 0.018, 0.005),
  );
  m.add(crest, silver, B.head, { rigid: true });

  // Curved glossy smoked-black drop visor + white/steel brow hinge bar.
  const visorOuter = ellipsoid(P(0, 0.084, 0.036), [0.108, 0.064, 0.106]);
  const visorTrim = inter(visorOuter, rbox(P(0, 0.086, 0.098), [0.115, 0.044, 0.072], 0.012));
  m.add(visorTrim, smokedVisor, B.head, { rigid: true });
  // Thin razor ice-blue status glint across upper visor edge.
  m.paint(rbox(P(0, 0.116, 0.128), [0.056, 0.0045, 0.04], 0.001), iceAccent, 0.001);
  // Visor brow hinge bar & side pivot discs.
  m.add(capsule(P(-0.105, 0.124, 0.035), P(0.105, 0.124, 0.035), 0.011), bandDark, B.head, { rigid: true });
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.102, 0.098, 0.004), P(s * 0.126, 0.098, 0.004), 0.032, 0.007), bandDark, B.head, { rigid: true });
    m.add(cyl(P(s * 0.122, 0.098, 0.004), P(s * 0.131, 0.098, 0.004), 0.014, 0.004), silver, B.head, { rigid: true });
  }
}

// ============================================================================
// 1. MORALE OFFICER (`ot_officer`)
// ============================================================================
export function otOfficer(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  // Match the pilot in campaign/outpost/commanderModel on the humanoid rig used for his landing.
  const commander = def.id === 'outpost_commander';
  const P = headP(sk);
  const tunic = cloth(commander ? 0x2f3a36 : 0xb0a17c, 0.08);
  const trousers = cloth(commander ? 0x1d2329 : 0x7c7257, 0.12);
  const shirtCream = cloth(0xeae3d2, 0.03);
  const tieDark = cloth(0x3a201b, 0.04);
  const brownLeather = polishedLeather(commander ? 0x16181c : 0x2d1b11, 0.28);
  const darkCapBand = cloth(commander ? 0x121722 : 0x2a1f16, 0.06);
  const peakGloss = polishedLeather(commander ? 0x0d1016 : 0x160e09, 0.12);
  const brass = brushedMetal(0xd4a946, 0.24, 0.94);
  const radioOlive = cleanArmor(0x474a3c, 0.44, 0.22);
  const officerSkin = healthySkin([0.65, 0.50, 0.40]);
  const stubbleMat: Mat = {
    albedo: [0.48, 0.37, 0.30], rough: 0.65, detail: DETAIL_SKIN,
    paint: (x, y, z, o) => {
      const f = 0.88 + fbm(x * 70, y * 70, z * 70, 2) * 0.22;
      o.r *= f; o.g *= f; o.b *= f;
    },
  };

  // Base anatomical body + tailored trousers + polished tall brown leather jackboots.
  buildBody(m, sk, { mass: 0.94, skin: officerSkin, hands: commander ? 'open' : 'grip', handsL: 'open', feet: 'none', head: false });
  const body = m.snapshot();
  // Trousers & base sleeve layer
  suit(m, body, trousers, { exclude: [...handsAndHead(sk), ...feet(sk)], folds: 0.55, off: 0.009 });
  // Tall polished brown officer boots (riding-boot height).
  for (const s of BOTH) {
    const { hand: hBone } = sk.armBones(s);
    m.add(padOn(body, 0.0035, sphere(sk.p(hBone, s * 0.02, 0, 0), 0.165)), brownLeather, -1);
    boot(m, sk, s, brownLeather, { height: 0.36 });
    // Subtle dark brown outer trouser seam piping.
    const { thigh, shin } = sk.legBones(s);
    m.paint(capsule(sk.on(thigh, shin, 0.08, s * 0.075, 0, 0), sk.on(thigh, shin, 0.88, s * 0.062, 0, 0), 0.011), darkCapBand, 0.0015);
  }

  // Pressed service tunic (torso + sleeves down to hip line).
  const lowerCut = rbox([0, 0.46, 0], [0.8, 0.50, 0.6], 0.01);
  suit(m, body, tunic, { exclude: [...handsAndHead(sk), lowerCut], folds: 0.42, off: 0.016, seed: 2 });

  // Pressed tailored hip-length service tunic skirt (clean flat military hem, zero ruffles).
  tailoredSkirt(m, tunic, { topY: 1.035, bottomY: 0.80, rxTop: 0.168, rzTop: 0.132, rxBot: 0.200, rzBot: 0.150, wall: 0.022 });
  // Subtle rounded tunic collar wrapping neck.
  m.add(
    cut(
      frustum(sk.p(B.neck, 0, -0.04, -0.004), sk.p(B.neck, 0, 0.048, -0.004), 0.106, 0.078, 0.008),
      cyl(sk.p(B.neck, 0, -0.12, 0), sk.p(B.neck, 0, 0.14, 0), 0.060, 0.003),
    ),
    tunic, B.chest, { rigid: true },
  );
  // Open front V at throat showing crisp cream shirt + burgundy-brown tie.
  const tunicLayer = m.snapshot();
  const vMask = cone([0, 1.33, 0.15], [0, 1.56, 0.12], 0.010, 0.074);
  m.paint(vMask, shirtCream, 0.002);
  const tieTop = hitFront(tunicLayer, 0, 1.505);
  const tieMid = hitFront(tunicLayer, 0, 1.425);
  const tieBot = hitFront(tunicLayer, 0, 1.345);
  m.add(sphere(add(tieTop, [0, -0.004, 0.007]), 0.015), tieDark, B.chest, { rigid: true });
  ribbonOn(m, tunicLayer, [add(tieTop, [0, -0.008, 0]), tieMid, tieBot], 0.013, 0.009, tieDark, B.chest, 0.002);
  // Smooth sculpted angled tunic notched lapels framing the V-front (zero shards!).
  for (const s of BOTH) {
    const lTop = hitFront(tunicLayer, s * 0.056, 1.515);
    const lMid = hitFront(tunicLayer, s * 0.064, 1.430);
    const lBot = hitFront(tunicLayer, s * 0.018, 1.340);
    ribbonOn(m, tunicLayer, [lTop, lMid, lBot], 0.020, 0.010, tunic, B.chest, 0.0025);
    // Gold collar insignia pins.
    m.add(sphere(add(lTop, [s * 0.008, -0.022, 0.013]), 0.0075), brass, B.chest, { rigid: true });
  }

  // Center front placket + 4 brass tunic buttons on the FRONT chest.
  groove(m, tunicLayer, lineV(0, 1.03, 1.33, 0.14, 0.0025, 0.14));
  for (let i = 0; i < 4; i++) {
    const by = 1.08 + i * 0.072;
    const bh = hitFront(tunicLayer, 0, by);
    m.add(cyl(add(bh, [0, 0, -0.002]), add(bh, [0, 0, 0.011]), 0.0095, 0.003), brass, B.chest, { rigid: true });
  }

  // Breast flap pockets, hip bellows pockets, medal ribbon rack, gold shoulder epaulets, cuff bands.
  for (const s of BOTH) {
    const pc = hitFront(tunicLayer, s * 0.088, 1.305);
    m.add(rbox(add(pc, [0, 0, 0.006]), [0.042, 0.044, 0.011], 0.005), tunic, B.chest, { rigid: true });
    m.add(rbox(add(pc, [0, 0.030, 0.009]), [0.044, 0.014, 0.010], 0.004), tunic, B.chest, { rigid: true });
    m.add(sphere(add(pc, [0, 0.024, 0.017]), 0.0065), brass, B.chest, { rigid: true });

    // Lower hip tunic flap pockets below belt.
    const hc = hitFront(tunicLayer, s * 0.098, 0.895);
    m.add(rbox(add(hc, [0, 0, 0.006]), [0.048, 0.048, 0.012], 0.005), tunic, B.hips, { rigid: true });
    m.add(rbox(add(hc, [0, 0.033, 0.009]), [0.050, 0.013, 0.010], 0.004), tunic, B.hips, { rigid: true });
    m.add(sphere(add(hc, [0, 0.027, 0.017]), 0.006), brass, B.hips, { rigid: true });

    // Smooth conforming shoulder epaulet boards (dark-brown board + gold trim + rank pips).
    const eIn = hitTop(tunicLayer, s * 0.088, 0.0);
    const eMid = hitTop(tunicLayer, s * 0.140, 0.0);
    const eOut = hitTop(tunicLayer, s * 0.190, 0.0);
    ribbonOn(m, tunicLayer, [eIn, eMid, eOut], 0.022, 0.010, darkCapBand, B.chest, 0.0025);
    m.add(sphere(add(mix(eIn, eOut, 0.28), [0, 0.014, 0]), 0.0075), brass, B.chest, { rigid: true });
    m.add(sphere(add(mix(eIn, eOut, 0.65), [0, 0.014, 0]), 0.0075), brass, B.chest, { rigid: true });

    // Subtle dark cuff & gold officer braid ring on forearms.
    const { fore, hand: hBone } = sk.armBones(s);
    m.paint(cyl(sk.on(fore, hBone, 0.72), sk.on(fore, hBone, 0.88), 0.09, 0.001), darkCapBand, 0.0015);
    m.paint(cyl(sk.on(fore, hBone, 0.70), sk.on(fore, hBone, 0.73), 0.09, 0.001), brass, 0.001);
  }
  // Medal ribbon rack above left breast pocket (+X side, ON THE FRONT!).
  const rib = hitFront(tunicLayer, 0.088, 1.378);
  m.add(rbox(add(rib, [0, 0, 0.006]), [0.038, 0.013, 0.007], 0.002), cloth(0x8e2422, 0.02), B.chest, { rigid: true });
  m.paint(rbox(add(rib, [-0.013, 0, 0.010]), [0.011, 0.015, 0.012], 0.001), brass, 0.001);
  m.paint(rbox(add(rib, [0.014, 0, 0.010]), [0.011, 0.015, 0.012], 0.001), cloth(0x1f3d6e, 0.02), 0.001);

  // Sam Browne waist belt + brass buckle + shard-free diagonal cross-strap + hip holster & pouch.
  belt(m, sk, tunicLayer, 1.015, brownLeather, brass, { width: 0.032, off: 0.018 });
  diagonalStrap(m, tunicLayer, brownLeather, true, 0.032, 0.010, B.chest, 0.116);
  pouch(m, hitSide(tunicLayer, 1, 0.21, 0.96, 0.02), brownLeather, { bone: B.hips, size: [0.028, 0.048, 0.038] });
  m.add(
    at(frameE(hitSide(tunicLayer, -1, 0.21, 0.91, 0.02), 0.06, 0, -0.06), rbox([-0.018, 0, 0], [0.022, 0.072, 0.036], 0.010)),
    brownLeather, B.hips, { rigid: true },
  );

  if (!commander) {
    // Compact rounded field radio satchel on upper back + short whip antenna + handset cord.
    m.add(rbox([0, 1.30, -0.162], [0.088, 0.108, 0.042], 0.016), radioOlive, B.chest, { rigid: true });
    m.add(rbox([0, 1.32, -0.202], [0.056, 0.066, 0.008], 0.004), darkSteel, B.chest, { rigid: true });
    m.add(cyl([-0.046, 1.40, -0.162], [-0.046, 1.425, -0.162], 0.014, 0.003), brass, B.chest, { rigid: true });
    antenna(m, [0.064, 1.40, -0.166], [0.085, 1.76, -0.22], B.chest, darkSteel, brass);
    hosePath(m, [[-0.06, 1.39, -0.16], [-0.11, 1.50, -0.09], [-0.095, 1.56, 0.01], [-0.075, 1.52, 0.085]], B.chest, { r: 0.0085 });
  }

  // Head: stern human face + dark smoked tactical aviator shades + headset boom mic + iconic peaked officer cap.
  humanHead(m, sk, officerSkin, { gaunt: 0, eyeMat: darkSteel });
  // Subtle lower-jaw stubble.
  m.paint(ellipsoid(P(0, 0.008, 0.065), [0.066, 0.038, 0.058]), stubbleMat, 0.012);
  // Sculpted officer mustache + mouth crease & lower lip ridge.
  const hair = cloth(commander ? 0x77756f : 0x281f18, 0.05);
  m.add(
    blend(
      0.006,
      capsule(P(0, 0.044, 0.101), P(0.027, 0.037, 0.092), 0.0095),
      capsule(P(0, 0.044, 0.101), P(-0.027, 0.037, 0.092), 0.0095),
    ),
    hair, B.head, { rigid: true },
  );
  m.cut(capsule(P(-0.022, 0.021, 0.096), P(0.022, 0.021, 0.096), 0.0045), { k: 0.002 });
  m.paint(capsule(P(-0.022, 0.021, 0.098), P(0.022, 0.021, 0.098), 0.006), { albedo: [0.36, 0.24, 0.20], rough: 0.65, detail: DETAIL_SKIN }, 0.002);
  m.add(capsule(P(-0.016, 0.013, 0.094), P(0.016, 0.013, 0.094), 0.0065), officerSkin, B.head, { k: 0.006 });
  // Groomed hair peeking neatly at temples/nape beneath cap band.
  const hairCut = cut(
    ellipsoid(P(0, 0.096, -0.018), [0.086, 0.078, 0.096]),
    rbox(P(0, 0.06, 0.105), [0.20, 0.14, 0.09], 0.006),
  );
  m.add(hairCut, cloth(commander ? 0x77756f : 0x281f18, 0.05), B.head, { rigid: true });
  if (!commander) {
    // Sleek brass-rimmed smoked officer shades across eyes/brow.
    for (const s of BOTH) {
      m.add(ellipsoid(P(s * 0.036, 0.090, 0.102), [0.029, 0.017, 0.013]), smokedVisor, B.head, { rigid: true });
      m.add(torus(P(s * 0.036, 0.090, 0.103), [0, 0, 1], 0.025, 0.0045), brass, B.head, { rigid: true });
    }
    m.add(capsule(P(-0.016, 0.094, 0.110), P(0.016, 0.094, 0.110), 0.0055), brass, B.head, { rigid: true });
    // Subtle side ear-piece & boom mic on right cheek.
    m.add(cyl(P(-0.080, 0.072, -0.002), P(-0.098, 0.072, -0.002), 0.020, 0.005), darkSteel, B.head, { rigid: true });
    m.add(capsule(P(-0.092, 0.066, 0.008), P(-0.038, 0.026, 0.102), 0.0055), darkSteel, B.head, { rigid: true });
  }

  // Sculpted peaked officer service cap (dark band + flared tilted saucer crown + gold cord + glossy peak + gold badge).
  m.add(cyl(P(0, 0.128, -0.006), P(0, 0.168, -0.006), 0.098, 0.006), darkCapBand, B.head, { rigid: true });
  const crown = at(
    frameE(P(0, 0.194, -0.002), -0.14),
    blend(
      0.014,
      frustum([0, -0.032, 0], [0, 0.020, 0], 0.096, 0.128, 0.010),
      ellipsoid([0, 0.024, 0.006], [0.130, 0.034, 0.138]),
    ),
  );
  m.add(crown, commander ? cloth(0x1b2230, 0.08) : tunic, B.head, { rigid: true });
  // Gold crown welt piping line.
  m.paint(at(frameE(P(0, 0.214, 0.002), -0.14), rbox([0, 0, 0], [0.15, 0.006, 0.16], 0.001)), brass, 0.0015);
  // Glossy curved dark peak visor jutting cleanly forward over brow (thick solid 12 mm!).
  const peak = at(
    frameE(P(0, 0.125, 0.098), 0.28),
    cut(ellipsoid([0, 0, 0], [0.102, 0.013, 0.068]), rbox([0, 0, -0.068], [0.14, 0.04, 0.055], 0.004)),
  );
  m.add(peak, peakGloss, B.head, { rigid: true });
  // Braided gold chin-cord + brass side buttons.
  const cordPts = spline([
    P(-0.094, 0.136, 0.022), P(-0.068, 0.138, 0.080), P(0, 0.140, 0.104), P(0.068, 0.138, 0.080), P(0.094, 0.136, 0.022),
  ], 14);
  m.add(tube(cordPts, 0.007, { ribs: 85, ribDepth: 0.0015 }), brass, B.head, { rigid: true });
  for (const s of BOTH) m.add(sphere(P(s * 0.097, 0.137, 0.020), 0.0085), brass, B.head, { rigid: true });
  // Embossed gold oval cap badge centered on raised front crown.
  m.add(at(frameE(P(0, 0.178, 0.108), -0.22), ellipsoid([0, 0, 0], [0.020, 0.025, 0.011])), brass, B.head, { rigid: true });
  m.add(at(frameE(P(0, 0.178, 0.115), -0.22), ellipsoid([0, 0, 0], [0.010, 0.013, 0.006])), tieDark, B.head, { rigid: true });

  return standardSockets(sk);
}

// ============================================================================
// 2. ITEM 9 — HEAVY COMBAT CYBORG (`ot_item9`) — Sculpted heavy war-borg
// ============================================================================
export function otItem9(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);

  // Battle-hardened dark gunmetal-titanium with realistic metallic grain & edge scratches.
  const gunPlate: Mat = {
    albedo: hexc(0x323b47), rough: 0.34, metal: 0.80, detail: DETAIL_METAL, wear: 0.58,
    paint: (x, y, z, o) => {
      const n = fbm(x * 16, y * 16, z * 16, 3);
      const grain = fbm(x * 75, y * 14, z * 75, 2) * 0.10;
      const scratch = Math.max(0, fbm(x * 48 + 3, y * 48, z * 18, 2) - 0.61) * 0.58;
      const f = 0.85 + n * 0.28 + grain;
      o.r = o.r * f + scratch * 0.34;
      o.g = o.g * f + scratch * 0.36;
      o.b = o.b * f + scratch * 0.38;
      o.rough = clamp(o.rough + (0.5 - n) * 0.16 - scratch * 0.25, 0.16, 0.62);
    },
  };
  const obsidianPlate = paintedMetal(0x171c24, 0.40, 0.40);
  const oliveArmor = paintedMetal(0x414942, 0.44, 0.50);
  const darkIron = darkSteel;
  const chrome = brushedMetal(0xd2dbe4, 0.16, 0.98);
  const bronzeCoil = brushedMetal(0xc26930, 0.26, 0.92);
  const hazBand = hazard(0xe28218, 0x15181e, 0.030);
  // Striated dark synthetic myomer muscle fibers wrapping joints & waist.
  const synthMuscle: Mat = {
    albedo: [0.13, 0.062, 0.064], rough: 0.52, metal: 0.18, detail: DETAIL_RUBBER,
    paint: (x, y, z, o) => {
      const rib = Math.sin(y * 125 + x * 24) * 0.20 + fbm(x * 18, y * 18, z * 18, 2) * 0.20;
      const f = 0.86 + rib;
      o.r *= f; o.g *= f; o.b *= f;
    },
  };
  const scarSkin = skin([0.55, 0.45, 0.41]);
  const darkSocket: Mat = { albedo: [0.03, 0.025, 0.03], rough: 0.14, detail: DETAIL_SKIN };
  // Blazing predator crimson-red optics + high-voltage plasma-cyan chest furnace & weapon rails!
  const opticRed = glow(0xff2410, 1.95);
  const plasmaCyan = glow(0x28ecff, 1.50);
  const ventAmber = glow(0xff7418, 1.25);

  // --- 1. HULKING SCULPTED V-TAPERED TORSO & EXPOSED PLASMA-FURNACE CORE ---
  // Thick striated synthetic-muscle core pillar (strong athletic V-taper: narrow waist -> massive lats!).
  m.add(cone([0, 0.96, -0.008], [0, 1.53, -0.008], 0.114, 0.165), synthMuscle, B.spine, { k: 0.018 });

  // 3 stacked curved V-shaped armored abdominal lames (sculpted armored abs, NOT flat blocks!).
  for (let i = 0; i < 3; i++) {
    const yy = 1.055 + i * 0.060;
    const hw = 0.108 + i * 0.014;
    const lame = blend(
      0.010,
      at(frameE([0.044, yy, 0.062 + i * 0.008], 0.10, 0.24, -0.10), ellipsoid([0, 0, 0], [hw * 0.62, 0.027, 0.058])),
      at(frameE([-0.044, yy, 0.062 + i * 0.008], 0.10, -0.24, 0.10), ellipsoid([0, 0, 0], [hw * 0.62, 0.027, 0.058])),
    );
    m.add(lame, i === 1 ? obsidianPlate : gunPlate, B.spine, { rigid: true });
    m.add(ellipsoid([0, yy, -0.062], [hw * 0.96, 0.026, 0.058]), obsidianPlate, B.spine, { rigid: true });
  }

  // 4 THICK dual-stage hydraulic waist stabilizer pistons flanking the exposed striated obliques!
  for (const s of BOTH) {
    m.add(cyl([s * 0.158, 1.27, 0.046], [s * 0.122, 0.99, 0.036], 0.017, 0.003), darkIron, B.spine, { rigid: true });
    m.add(cyl([s * 0.142, 1.13, 0.041], [s * 0.122, 0.98, 0.036], 0.0115, 0.002), chrome, B.spine, { rigid: true });
    m.add(cyl([s * 0.152, 1.27, -0.054], [s * 0.118, 0.99, -0.046], 0.016, 0.003), bronzeCoil, B.spine, { rigid: true });
    m.add(cyl([s * 0.136, 1.13, -0.050], [s * 0.118, 0.98, -0.046], 0.0105, 0.002), chrome, B.spine, { rigid: true });
  }

  // SCULPTED BUFF ANATOMICAL PECTORAL CARAPACE (broad muscular superhero/Adam-Smasher contour — NOT a square box!).
  const corePocket = cyl([0, 1.360, 0.06], [0, 1.360, 0.30], 0.064, 0.006);
  const chestMass = cut(
    cut(
      blend(
        0.026,
        // Wide muscular tapered ribcage / lats core
        frustum([0, 1.21, -0.008], [0, 1.49, 0.004], 0.142, 0.215, 0.022),
        // Two massive sculpted forward-projecting pectoral muscle-armor mounds
        at(frameE([0.116, 1.395, 0.072], -0.10, 0.26, -0.10), ellipsoid([0, 0, 0], [0.132, 0.118, 0.108])),
        at(frameE([-0.116, 1.395, 0.072], -0.10, -0.26, 0.10), ellipsoid([0, 0, 0], [0.132, 0.118, 0.108])),
        // Strong sculpted trapezius / upper back wedge
        ellipsoid([0, 1.43, -0.045], [0.228, 0.122, 0.118]),
        // Broad sternum bridge
        ellipsoid([0, 1.36, 0.065], [0.135, 0.122, 0.108]),
      ),
      // Crisp lower ribcage chamfer trim (exposes armored V-abs cleanly!)
      rbox([0, 1.09, 0], [0.58, 0.15, 0.50], 0.018),
      0.014,
    ),
    corePocket,
    0.005,
  );
  m.add(chestMass, gunPlate, B.chest, { rigid: true });

  // Sculpted upper-pec olive-drab secondary armor plates + panel seam grooves + gleaming hex bolts!
  for (const s of BOTH) {
    m.add(
      cut(
        at(frameE([s * 0.142, 1.455, 0.098], -0.18, s * 0.30, -s * 0.14), ellipsoid([0, 0, 0], [0.080, 0.052, 0.056])),
        corePocket,
        0.004,
      ),
      oliveArmor, B.chest, { rigid: true },
    );
    // Clean bolted rib flanges framing the chest.
    for (const [bx, by, bz] of [[0.192, 1.445, 0.118], [0.168, 1.295, 0.126], [0.098, 1.475, 0.146], [0.092, 1.275, 0.142]] as const) {
      m.add(hexBolt([s * bx, by, bz], [s * 0.35, 0, 1], 0.008, 0.008), chrome, B.chest, { rigid: true });
    }
  }
  groove(m, chestMass, lineV(0, 1.22, 1.52, 0.17, 0.0032, 0.16));
  groove(m, chestMass, lineH(1.438, -0.22, 0.22, 0.15, 0.0028, 0.16));
  groove(m, chestMass, lineH(1.288, -0.19, 0.19, 0.15, 0.0028, 0.16));

  // Diagonal industrial hazard warning strip + crisp prototype '09' stencil on upper left pec.
  m.paint(rbox([0.142, 1.468, 0.165], [0.062, 0.016, 0.09], 0.001), hazBand, 0.0015);
  stencil(m, [0.140, 1.395, 0.22], 0.070, 0.026, 9);

  // BRIGHT UNOBSTRUCTED ARMORED PLASMA-FURNACE CHEST CORE + bronze ring + 4 angled blast-claws!
  m.add(torus([0, 1.360, 0.172], [0, 0, 1], 0.068, 0.015), darkIron, B.chest, { rigid: true });
  m.add(torus([0, 1.360, 0.179], [0, 0, 1], 0.053, 0.009), bronzeCoil, B.chest, { rigid: true });
  m.add(ellipsoid([0, 1.360, 0.172], [0.048, 0.048, 0.024]), plasmaCyan, B.chest, { rigid: true });
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI * 0.25 + i * Math.PI * 0.5;
    const cx = Math.cos(ang) * 0.056;
    const cy = 1.360 + Math.sin(ang) * 0.056;
    m.add(
      at(frameE([cx, cy, 0.184], 0, 0, ang), rbox([0, 0, 0], [0.022, 0.0095, 0.013], 0.003)),
      obsidianPlate, B.chest, { rigid: true },
    );
  }

  // HUNCHED REAR ARMORED TRAP-COWL (frames skull dramatically from behind/sides while leaving front neck pistons visible!).
  const trapCowl = cut(
    blend(
      0.022,
      frustum([0, 1.48, -0.028], [0, 1.655, -0.062], 0.220, 0.162, 0.018),
      ellipsoid([0, 1.56, -0.088], [0.198, 0.095, 0.082]),
    ),
    blend(
      0.015,
      cyl([0, 1.42, 0.020], [0, 1.84, 0.020], 0.106, 0.006),
      rbox([0, 1.62, 0.125], [0.22, 0.19, 0.15], 0.014),
    ),
    0.008,
  );
  m.add(trapCowl, gunPlate, B.chest, { rigid: true });
  // Low armored front clavicle rim (low enough so the gleaming chrome hydraulic neck pistons are clearly visible!).
  const lowCollar = cut(
    frustum(sk.p(B.neck, 0, -0.075, -0.004), sk.p(B.neck, 0, -0.010, 0.010), 0.168, 0.128, 0.012),
    cyl(sk.p(B.neck, 0, -0.14, 0.01), sk.p(B.neck, 0, 0.14, 0.01), 0.088, 0.004),
  );
  m.add(lowCollar, obsidianPlate, B.chest, { rigid: true });
  for (const s of BOTH) {
    // Sculpted beveled trap air-intake hoods flanking neck.
    m.add(
      at(frameE([s * 0.148, 1.555, 0.005], -0.14, s * 0.22, -s * 0.26), ellipsoid([0, 0, 0], [0.062, 0.052, 0.084])),
      gunPlate, B.chest, { rigid: true },
    );
    // Heavy ribbed bronze thermal pipes arching over traps into the dorsal turbines!
    const pipe = spline([
      [s * 0.104, 1.485, 0.118], [s * 0.138, 1.610, 0.025], [s * 0.142, 1.610, -0.095], [s * 0.116, 1.515, -0.185],
    ], 16);
    m.add(tube(pipe, 0.014, { ribs: 22, ribDepth: 0.0018 }), bronzeCoil, B.chest, { rigid: true });
  }

  // Heavy contoured armored pelvis girdle, beveled codpiece & flared outer hip tassets!
  const pelvis = blend(
    0.018,
    frustum([0, 0.87, 0.0], [0, 1.025, 0.0], 0.092, 0.166, 0.020),
    ellipsoid([0, 0.985, 0.0], [0.178, 0.058, 0.128]),
  );
  m.add(pelvis, obsidianPlate, B.hips, { rigid: true });
  m.add(at(frameE([0, 0.925, 0.118], 0.20), frustum([0, -0.068, 0], [0, 0.062, 0], 0.036, 0.064, 0.014)), gunPlate, B.hips, { rigid: true });
  m.add(rbox([0, 1.005, 0.130], [0.064, 0.026, 0.022], 0.007), bronzeCoil, B.hips, { rigid: true });
  for (const s of BOTH) {
    m.add(sphere(sk.pos[sk.legBones(s).thigh]!, 0.072), darkIron, B.hips, { rigid: true });
    // Sculpted flared outer hip tasset plate.
    m.add(
      at(frameE([s * 0.182, 0.945, 0.0], 0, 0, s * 0.26), ellipsoid([0, 0, 0], [0.028, 0.092, 0.098])),
      oliveArmor, B.hips, { rigid: true },
    );
    m.add(hexBolt([s * 0.202, 0.972, 0.048], [s, 0, 0.25], 0.0075, 0.007), chrome, B.hips, { rigid: true });
  }

  // --- 2. BRUTAL DORSAL REACTOR PACK, COPPER HEAT-SINKS & SHOULDER EXHAUST STACKS ---
  for (let i = 0; i < 6; i++) {
    const yy = 1.00 + i * 0.076;
    m.add(
      at(frameE([0, yy, -0.130 - (i > 2 ? 0.026 : 0)], -0.22), rbox([0, 0, 0], [0.034, 0.028, 0.038], 0.009)),
      i % 2 === 0 ? gunPlate : obsidianPlate,
      i < 2 ? B.spine : B.chest,
      { rigid: true },
    );
  }
  for (const s of BOTH) {
    const nac = at(
      frameE([s * 0.118, 1.38, -0.212], -0.06, -s * 0.14, s * 0.08),
      blend(0.018, rbox([0, 0, 0], [0.058, 0.168, 0.068], 0.022), ellipsoid([0, 0.02, 0], [0.064, 0.172, 0.072])),
    );
    m.add(nac, gunPlate, B.chest, { rigid: true });
    for (let f = 0; f < 6; f++) {
      const fy = 1.245 + f * 0.052;
      m.add(rbox([s * 0.148, fy, -0.258], [0.036, 0.011, 0.030], 0.003), bronzeCoil, B.chest, { rigid: true });
    }
    m.add(capsule([s * 0.060, 1.25, -0.232], [s * 0.060, 1.48, -0.232], 0.011), plasmaCyan, B.chest, { rigid: true });
    // Tall angled dorsal exhaust stack rising above shoulders with glowing hot amber throat!
    const stBase: V3 = [s * 0.140, 1.52, -0.210];
    const stTop: V3 = [s * 0.172, 1.745, -0.238];
    m.add(frustum(stBase, stTop, 0.040, 0.032, 0.006), obsidianPlate, B.chest, { rigid: true });
    m.add(cyl(mix(stBase, stTop, 0.72), stTop, 0.038, 0.005), darkIron, B.chest, { rigid: true });
    m.paint(cyl(mix(stBase, stTop, 0.24), mix(stBase, stTop, 0.44), 0.044, 0.001), hazBand, 0.0015);
    m.add(cyl(mix(stBase, stTop, 0.90), add(stTop, [s * 0.003, 0.008, -0.002]), 0.023, 0.002), ventAmber, B.chest, { rigid: true });
    hosePath(m, [
      [s * 0.125, 1.21, -0.218], [s * 0.185, 1.11, -0.165], [s * 0.175, 1.02, -0.075], [s * 0.135, 0.98, -0.03],
    ], B.spine, { r: 0.013 });
    hosePath(m, [
      [s * 0.068, 1.56, -0.155], [s * 0.064, 1.66, -0.135], P(s * 0.046, 0.095, -0.085),
    ], B.head, { r: 0.011 });
  }

  // --- 3. TERRIFYING SCULPTED ADAM-SMASHER / TERMINATOR SKULL-HEAD ---
  // Thick heavily augmented neck with clearly visible exposed gleaming chrome hydraulic pistons!
  m.add(cyl(sk.p(B.neck, 0, -0.04, -0.006), sk.p(B.head, 0, 0.02, -0.006), 0.056, 0.008), synthMuscle, B.neck);
  for (const s of BOTH) {
    m.add(cyl(sk.p(B.neck, s * 0.052, -0.05, 0.034), sk.p(B.head, s * 0.044, 0.022, 0.028), 0.014, 0.002), chrome, B.neck, { rigid: true });
    m.add(cyl(sk.p(B.neck, s * 0.024, -0.05, 0.048), sk.p(B.head, s * 0.020, 0.015, 0.044), 0.0095, 0.002), bronzeCoil, B.neck, { rigid: true });
    m.add(cyl(sk.p(B.neck, s * 0.046, -0.04, -0.034), sk.p(B.head, s * 0.040, 0.035, -0.030), 0.015, 0.002), darkIron, B.neck, { rigid: true });
  }

  // Hardened scarred human upper face underneath (only fierce glaring left eye, nose bridge & scarred cheek exposed!).
  humanHead(m, sk, scarSkin, { gaunt: 0.45, eyeMat: darkSocket });
  m.paint(ellipsoid(P(0.036, 0.088, 0.098), [0.028, 0.020, 0.024]), { albedo: [0.22, 0.15, 0.17], rough: 0.65, detail: DETAIL_SKIN }, 0.006);
  m.add(sphere(P(0.036, 0.088, 0.095), 0.0095), opticRed, B.head, { rigid: true });
  m.paint(capsule(P(0.016, 0.082, 0.102), P(0.056, 0.040, 0.084), 0.005), { albedo: [0.36, 0.13, 0.13], rough: 0.62, detail: DETAIL_SKIN }, 0.002);

  // SLEEK DOMED ARMORED CRANIAL SHELL (natural menacing skull curve — NOT a boxy Lego brick forehead!).
  const craniumFull = blend(
    0.018,
    ellipsoid(P(0, 0.114, -0.008), [0.102, 0.106, 0.118]),
    ellipsoid(P(-0.034, 0.068, 0.026), [0.072, 0.078, 0.084]),
  );
  const faceReveal = at(
    frameE(P(0.048, 0.068, 0.098), 0, -0.18, 0.12),
    rbox([0, 0, 0], [0.072, 0.056, 0.092], 0.010),
  );
  const cranialShell = cut(craniumFull, faceReveal, 0.004);
  m.add(cranialShell, gunPlate, B.head, { rigid: true });

  // AGGRESSIVE V-ANGLED PREDATOR BROW VISOR slanting fiercely down toward nose bridge!
  for (const s of BOTH) {
    m.add(
      at(frameE(P(s * 0.044, 0.116, 0.086), 0.14, s * 0.22, -s * 0.24), rbox([0, 0, 0], [0.056, 0.017, 0.044], 0.006)),
      obsidianPlate, B.head, { rigid: true },
    );
  }
  // Swept cranial armor fin + surgical chrome graft bolts down nose/cheek seam.
  m.add(at(frameE(P(0, 0.194, -0.026), -0.14), rbox([0, 0, 0], [0.018, 0.034, 0.096], 0.007)), obsidianPlate, B.head, { rigid: true });
  const seamPts: V3[] = [
    P(0.006, 0.112, 0.106), P(-0.002, 0.088, 0.110), P(-0.006, 0.060, 0.106),
    P(0.076, 0.098, 0.062), P(0.078, 0.064, 0.064), P(0.066, 0.036, 0.078),
  ];
  for (const bp of seamPts) m.add(sphere(bp, 0.0065), chrome, B.head, { rigid: true });

  // BLAZING CRIMSON-RED RIGHT-EYE TERMINATOR OPTIC (-X side) + secondary outer rangefinder!
  m.add(cyl(P(-0.040, 0.088, 0.074), P(-0.040, 0.088, 0.126), 0.028, 0.004), darkIron, B.head, { rigid: true });
  m.add(torus(P(-0.040, 0.088, 0.125), [0, 0, 1], 0.023, 0.005), bronzeCoil, B.head, { rigid: true });
  m.add(ellipsoid(P(-0.040, 0.088, 0.125), [0.019, 0.018, 0.010]), opticRed, B.head, { rigid: true });
  m.add(cyl(P(-0.072, 0.082, 0.068), P(-0.072, 0.082, 0.108), 0.012, 0.002), darkIron, B.head, { rigid: true });
  m.add(sphere(P(-0.072, 0.082, 0.109), 0.0075), opticRed, B.head, { rigid: true });
  // Sharp recessed forehead red telemetry bar cleanly curved on dome.
  m.add(rbox(P(-0.038, 0.155, 0.088), [0.028, 0.0055, 0.014], 0.0015), opticRed, B.head, { rigid: true });

  // TAPERED V-MANDIBLE STEEL BREATHER MASK + PROUD GLEAMING CHROME SKULL-GRILLE TEETH!
  const jawGuard = blend(
    0.012,
    at(frameE(P(0, 0.012, 0.066), 0.22), frustum([0, -0.040, 0], [0, 0.032, 0], 0.044, 0.074, 0.012)),
    at(frameE(P(0, -0.004, 0.084), 0.26), ellipsoid([0, 0, 0], [0.056, 0.034, 0.038])),
  );
  m.add(jawGuard, obsidianPlate, B.head, { rigid: true });
  // 5 proud gleaming vertical chrome respirator grille bars (clearly visible across jaw!).
  for (let i = -2; i <= 2; i++) {
    const gx = i * 0.0135;
    const gz = 0.122 - Math.abs(i) * 0.005;
    m.add(capsule(P(gx, -0.018, gz - 0.006), P(gx, 0.026, gz + 0.002), 0.0048), chrome, B.head, { rigid: true });
  }
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.066, 0.016, 0.062), P(s * 0.092, 0.046, 0.006), 0.014, 0.003), gunPlate, B.head, { rigid: true });
    m.add(
      at(frameE(P(s * 0.104, 0.092, -0.014), -0.22, -s * 0.15, 0), rbox([0, 0, 0], [0.024, 0.046, 0.054], 0.010)),
      obsidianPlate, B.head, { rigid: true },
    );
    m.add(cyl(P(s * 0.116, 0.092, -0.014), P(s * 0.128, 0.092, -0.014), 0.016, 0.003), bronzeCoil, B.head, { rigid: true });
    m.add(cone(P(s * 0.104, 0.126, -0.022), P(s * 0.134, 0.240, -0.088), 0.011, 0.004), darkIron, B.head, { rigid: true });
  }

  // --- 4. MASSIVE SCULPTED PAULDRONS, BUFF ARMS, CRUSHER FIST & HEAVY TWIN-BARREL CANNON ---
  for (const s of BOTH) {
    const { upper, fore } = sk.armBones(s);
    const sh = sk.pos[upper]!;
    const el = sk.pos[fore]!;
    m.add(sphere(sh, 0.078), darkIron, upper, { rigid: true });
    m.add(cyl(add(sh, [-s * 0.03, 0, 0]), add(sh, [s * 0.075, 0, 0]), 0.058, 0.007), bronzeCoil, upper, { rigid: true });

    // SWEPT DOMED-ANGULAR 2-TIER HEAVY PAULDRONS (Space Marine / Adam Smasher curved war-armor!).
    const pTop = at(
      frameE(add(sh, [s * 0.058, 0.048, 0]), 0, 0, -s * 0.36),
      cut(
        blend(
          0.020,
          ellipsoid([0, 0.006, 0], [0.116, 0.096, 0.122]),
          rbox([s * 0.016, 0.068, 0], [0.036, 0.032, 0.094], 0.012),
        ),
        ellipsoid([0, -0.048, 0], [0.092, 0.082, 0.096]),
        0.006,
      ),
    );
    m.add(pTop, gunPlate, upper, { rigid: true });
    const pLow = at(
      frameE(add(sh, [s * 0.086, -0.018, 0]), 0, 0, -s * 0.22),
      cut(ellipsoid([0, 0, 0], [0.088, 0.062, 0.106]), ellipsoid([-s * 0.026, 0, 0], [0.072, 0.066, 0.088])),
    );
    m.add(pLow, obsidianPlate, upper, { rigid: true });
    if (s === 1) {
      m.paint(rbox(add(sh, [0.145, 0.022, 0]), [0.08, 0.030, 0.19], 0.001), hazBand, 0.0015);
    } else {
      m.paint(rbox(add(sh, [-0.145, 0.022, 0]), [0.08, 0.028, 0.19], 0.001), oliveArmor, 0.0015);
    }
    for (const bz of [-0.072, 0, 0.072]) {
      m.add(hexBolt(add(sh, [s * 0.132, 0.068, bz]), [s, 0.5, 0], 0.0085, 0.008), chrome, upper, { rigid: true });
    }

    // Sculpted muscular armored bicep + twin exposed hydraulic lift pistons!
    m.add(cone(sh, el, 0.068, 0.054), synthMuscle, upper);
    const armAxis = norm(sub(el, sh));
    const uMid = mix(sh, el, 0.50);
    m.add(
      at(frameY(add(uMid, [s * 0.020, 0, 0.004]), scale(armAxis, -1)), ellipsoid([0, 0, 0], [0.074, 0.118, 0.072])),
      gunPlate, upper, { rigid: true },
    );
    m.add(cyl(add(mix(sh, el, 0.16), [-s * 0.046, 0, 0.026]), add(mix(sh, el, 0.84), [-s * 0.040, 0, 0.022]), 0.013, 0.002), chrome, upper, { rigid: true });
    m.add(cyl(add(mix(sh, el, 0.18), [-s * 0.044, 0, -0.028]), add(mix(sh, el, 0.84), [-s * 0.038, 0, -0.024]), 0.012, 0.002), bronzeCoil, upper, { rigid: true });
    m.add(cyl(add(el, [-0.056, 0, 0]), add(el, [0.056, 0, 0]), 0.046, 0.007), darkIron, fore, { rigid: true });
    m.add(cyl(add(el, [-0.062, 0, 0]), add(el, [0.062, 0, 0]), 0.022, 0.004), bronzeCoil, fore, { rigid: true });
    m.add(ellipsoid(add(el, [s * 0.012, 0.014, -0.046]), [0.042, 0.042, 0.032]), obsidianPlate, fore, { rigid: true });
  }

  // LEFT ARM (+X): SCULPTED HEAVY GAUNTLET + CRUSHER KNUCKLE FIST + HEXAGONAL PULSE-SHIELD BUCKLER!
  {
    const el = sk.pos[B.foreArmL]!;
    const wr = sk.pos[B.handL]!;
    const fAxis = norm(sub(wr, el));
    m.add(cone(el, wr, 0.052, 0.040), synthMuscle, B.foreArmL);
    m.add(
      at(frameY(mix(el, wr, 0.48), scale(fAxis, -1)), frustum([0, -0.118, 0], [0, 0.118, 0], 0.050, 0.068, 0.014)),
      gunPlate, B.foreArmL, { rigid: true },
    );
    const emC = add(mix(el, wr, 0.50), [0.062, 0, 0.010]);
    m.add(hexBolt(emC, [1, 0, 0.14], 0.092, 0.030), obsidianPlate, B.foreArmL, { rigid: true });
    m.add(hexBolt(add(emC, [0.010, 0, 0.001]), [1, 0, 0.14], 0.072, 0.022), oliveArmor, B.foreArmL, { rigid: true });
    m.add(torus(add(emC, [0.020, 0, 0.003]), [1, 0, 0.14], 0.052, 0.010), bronzeCoil, B.foreArmL, { rigid: true });
    m.add(cyl(add(emC, [0.012, 0, 0.002]), add(emC, [0.027, 0, 0.004]), 0.038, 0.003), plasmaCyan, B.foreArmL, { rigid: true });
    hand(m, sk, 1, 'grip', obsidianPlate);
    m.add(rbox(add(wr, [0.018, -0.055, 0.028]), [0.044, 0.048, 0.046], 0.016), gunPlate, B.handL, { rigid: true });
    for (let k = 0; k < 4; k++) {
      m.add(sphere(add(wr, [0.042, -0.088, -0.006 + k * 0.022]), 0.0105), chrome, B.handL, { rigid: true });
    }
  }

  // RIGHT ARM (-X): HEAVY INTEGRATED TWIN-BARREL 25mm PLASMA-AUTOCANNON!
  {
    const el = sk.pos[B.foreArmR]!;
    const wr = sk.pos[B.handR]!;
    const fAxis = norm(sub(wr, el));
    const breech = add(el, scale(fAxis, 0.015));
    const jacketEnd = add(wr, scale(fAxis, 0.090));
    const muzzleEnd = add(wr, scale(fAxis, 0.240));
    const recMid = mix(breech, jacketEnd, 0.5);

    // Tapered faceted-cylindrical gunmetal shroud swallowing the forearm.
    m.add(
      blend(
        0.014,
        frustum(breech, jacketEnd, 0.084, 0.068, 0.016),
        at(frameY(recMid, scale(fAxis, -1)), rbox([0, 0, 0.014], [0.070, 0.162, 0.072], 0.022)),
      ),
      gunPlate, B.foreArmR, { rigid: true },
    );
    m.add(
      at(frameY(add(mix(breech, jacketEnd, 0.34), [-0.068, 0, -0.022]), scale(fAxis, -1)), cyl([0, -0.054, 0], [0, 0.054, 0], 0.046, 0.008)),
      oliveArmor, B.foreArmR, { rigid: true },
    );
    m.paint(at(frameY(mix(breech, jacketEnd, 0.84), scale(fAxis, -1)), cyl([0, -0.018, 0], [0, 0.018, 0], 0.088, 0.002)), hazBand, 0.0015);

    // 3 proud scorched-bronze electromagnetic induction accelerator coils!
    for (const t of [0.28, 0.50, 0.72]) {
      const cp = mix(breech, jacketEnd, t);
      m.add(torus(cp, fAxis, 0.082 - t * 0.012, 0.0125), bronzeCoil, B.foreArmR, { rigid: true });
    }
    // Tightly clustered twin heavy barrels + solid chamfered muzzle brake!
    const loStart = add(jacketEnd, [0, 0, -0.012]);
    const loEnd = add(muzzleEnd, [0, 0, -0.012]);
    const hiStart = add(jacketEnd, [0, 0, 0.028]);
    const hiEnd = add(muzzleEnd, scale(fAxis, -0.018));
    m.add(cyl(loStart, loEnd, 0.032, 0.005), darkIron, B.foreArmR, { rigid: true });
    m.add(cyl(hiStart, add(hiEnd, [0, 0, 0.028]), 0.021, 0.004), darkIron, B.foreArmR, { rigid: true });
    m.add(
      cyl(add(muzzleEnd, scale(fAxis, -0.052)), add(muzzleEnd, scale(fAxis, -0.004)), 0.048, 0.008),
      obsidianPlate, B.foreArmR, { rigid: true },
    );
    for (const rx of [-0.072, 0.072]) {
      m.add(
        capsule(add(mix(breech, jacketEnd, 0.18), [rx, 0, 0.022]), add(mix(breech, jacketEnd, 0.90), [rx, 0, 0.018]), 0.010),
        plasmaCyan, B.foreArmR, { rigid: true },
      );
    }
    m.add(cyl(add(loEnd, scale(fAxis, -0.008)), add(loEnd, scale(fAxis, 0.008)), 0.024, 0.002), plasmaCyan, B.foreArmR, { rigid: true });
    hosePath(m, [
      add(mix(sk.pos[B.upperArmR]!, el, 0.62), [-0.052, 0, -0.048]),
      add(el, [-0.072, -0.012, -0.072]),
      add(mix(el, wr, 0.32), [-0.062, 0, -0.058]),
    ], B.foreArmR, { r: 0.013 });
    hosePath(m, [
      add(mix(sk.pos[B.upperArmR]!, el, 0.72), [-0.022, 0, -0.058]),
      add(el, [-0.036, -0.018, -0.082]),
      add(mix(el, wr, 0.24), [-0.032, 0, -0.064]),
    ], B.foreArmR, { r: 0.011 });
  }

  // --- 5. SCULPTED BUFF POWERED WAR-LEGS, KNEE HOUSINGS & RECOIL-SPUR BOOTS ---
  for (const s of BOTH) {
    const { thigh, shin, foot } = sk.legBones(s);
    const hip = sk.pos[thigh]!;
    const kn = sk.pos[shin]!;
    const an = sk.pos[foot]!;
    const x = an[0];

    // Powerful tapered muscular armored thighs (NOT boxy fence posts!).
    m.add(cone(hip, kn, 0.088, 0.064), synthMuscle, thigh);
    const tPlate = blend(
      0.018,
      frustum(add(mix(hip, kn, 0.08), [s * 0.014, 0, 0.014]), add(mix(hip, kn, 0.88), [s * 0.010, 0, 0.016]), 0.074, 0.098, 0.018),
      at(frameY(add(mix(hip, kn, 0.42), [s * 0.018, 0, 0.028]), sub(hip, kn)), ellipsoid([0, 0, 0], [0.088, 0.178, 0.084])),
      ellipsoid(add(mix(hip, kn, 0.38), [s * 0.062, 0, -0.004]), [0.044, 0.148, 0.066]),
    );
    m.add(tPlate, gunPlate, thigh, { rigid: true });
    // Sleek sculpted olive-drab front quad armor plate + gleaming chrome outer femoral piston!
    m.add(
      at(frameY(add(mix(hip, kn, 0.46), [s * 0.010, 0, 0.078]), sub(hip, kn)), ellipsoid([0, 0, 0], [0.048, 0.132, 0.032])),
      oliveArmor, thigh, { rigid: true },
    );
    m.add(cyl(add(hip, [s * 0.098, -0.04, 0.015]), add(kn, [s * 0.082, 0.05, 0.012]), 0.013, 0.002), chrome, thigh, { rigid: true });
    m.add(capsule(add(mix(hip, kn, 0.22), [s * 0.092, 0, -0.018]), add(mix(hip, kn, 0.74), [s * 0.082, 0, -0.016]), 0.0085), plasmaCyan, thigh, { rigid: true });

    // Chunky sculpted rotary knee guard + bronze caps + hex bolt!
    m.add(cyl(add(kn, [-0.072, 0, 0]), add(kn, [0.072, 0, 0]), 0.052, 0.007), darkIron, shin, { rigid: true });
    m.add(cyl(add(kn, [-0.078, 0, 0]), add(kn, [0.078, 0, 0]), 0.024, 0.004), bronzeCoil, shin, { rigid: true });
    m.add(
      at(frameE(add(kn, [0, 0.012, 0.066]), -0.18), ellipsoid([0, 0, 0], [0.064, 0.072, 0.048])),
      obsidianPlate, shin, { rigid: true },
    );
    m.add(hexBolt(add(kn, [0, 0.016, 0.110]), [0, 0, 1], 0.010, 0.008), chrome, shin, { rigid: true });

    // Wide sculpted forward-swept heavy armored greave + oversized twin chrome calf hydraulics!
    m.add(cone(kn, an, 0.058, 0.046), darkIron, shin);
    const greave = blend(
      0.016,
      frustum(add(mix(kn, an, 0.10), [0, 0, 0.028]), add(mix(kn, an, 0.88), [0, 0, 0.022]), 0.062, 0.080, 0.016),
      ellipsoid(add(mix(kn, an, 0.44), [0, 0, 0.048]), [0.058, 0.172, 0.048]),
    );
    m.add(greave, gunPlate, shin, { rigid: true });
    for (const dx of [-0.032, 0.032]) {
      m.add(cyl(add(mix(kn, an, 0.08), [dx, 0, -0.054]), add(mix(kn, an, 0.56), [dx * 0.88, 0, -0.068]), 0.018, 0.003), obsidianPlate, shin, { rigid: true });
      m.add(cyl(add(mix(kn, an, 0.44), [dx * 0.88, 0, -0.068]), add(an, [dx * 0.78, 0.02, -0.058]), 0.012, 0.002), chrome, shin, { rigid: true });
    }

    // Wide heavy stompy split-claw mechanical war-boot + bolted rear heel recoil-spur!
    m.add(cyl([x - 0.062, 0.072, 0], [x + 0.062, 0.072, 0], 0.044, 0.007), darkIron, foot, { rigid: true });
    m.add(rbox([x, 0.044, 0.026], [0.068, 0.040, 0.088], 0.014), gunPlate, foot, { rigid: true });
    m.add(at(frameE([x - 0.036, 0.032, 0.145], 0, -0.10, 0), rbox([0, 0, 0], [0.028, 0.030, 0.068], 0.010)), obsidianPlate, foot, { rigid: true });
    m.add(at(frameE([x + 0.036, 0.032, 0.145], 0, 0.10, 0), rbox([0, 0, 0], [0.028, 0.030, 0.068], 0.010)), obsidianPlate, foot, { rigid: true });
    m.add(rbox([x, 0.014, 0.052], [0.074, 0.015, 0.148], 0.005), rubber, foot, { rigid: true });
    m.add(rbox([x, 0.032, -0.086], [0.044, 0.030, 0.050], 0.010), obsidianPlate, foot, { rigid: true });
  }

  return standardSockets(sk);
}

// ============================================================================
// 3. LINKED PAIR (`ot_linked`) — Sterile bone-white & obsidian neural twins
// ============================================================================
export function otLinked(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);
  const obsidian = cloth(0x141820, 0.06);
  const boneWhite = cleanArmor(0xe0e6ec, 0.24, 0.14);
  const slateTrim = cleanArmor(0x1c222c, 0.34, 0.32);
  const cyan = glow(0x2af0ff, 1.25);

  const { body, sockets } = clothedBody(m, sk, {
    suit: obsidian,
    mass: 0.98,
    folds: 0.55,
    glove: polishedLeather(0x12161d, 0.34),
    bootMat: polishedLeather(0x11151c, 0.32),
  });
  const under = m.snapshot();

  // High-contrast ceramic bone-white contoured cuirass & backplate.
  const front = cuirass(m, body, sk, boneWhite, { off: 0.026, top: 1.48, bottom: 1.15, width: 0.175 });
  groove(m, front, lineV(0, 1.17, 1.47, 0.15, 0.0025, 0.14));
  groove(m, front, lineH(1.31, -0.15, 0.15, 0.15, 0.0025, 0.14));
  // Bold obsidian & glowing cyan twin sync chevrons painted across chest!
  for (const s of BOTH) {
    m.paint(at(frameE([s * 0.055, 1.375, 0.17], 0, 0, s * 0.42), rbox([0, 0, 0], [0.068, 0.015, 0.09], 0.002)), slateTrim, 0.0015);
    m.paint(at(frameE([s * 0.052, 1.375, 0.18], 0, 0, s * 0.42), rbox([0, 0, 0], [0.058, 0.006, 0.09], 0.001)), cyan, 0.001);
    m.paint(at(frameE([s * 0.052, 1.255, 0.18], 0, 0, s * 0.42), rbox([0, 0, 0], [0.048, 0.0055, 0.09], 0.001)), cyan, 0.001);
  }

  // 360-degree raised obsidian neural collar ring with recessed glowing cyan telemetry groove!
  const collar = cut(
    frustum(sk.p(B.neck, 0, -0.055, -0.006), sk.p(B.neck, 0, 0.048, -0.006), 0.158, 0.124, 0.012),
    cyl(sk.p(B.neck, 0, -0.15, 0), sk.p(B.neck, 0, 0.15, 0), 0.088, 0.003),
  );
  m.add(collar, slateTrim, B.chest, { rigid: true });
  m.add(torus(sk.p(B.neck, 0, 0.014, -0.006), [0, 1, 0], 0.132, 0.0095), cyan, B.chest, { rigid: true });

  // White contoured belt & sleek hip pouches.
  belt(m, sk, under, 1.02, slateTrim, boneWhite, { width: 0.028, off: 0.022 });
  for (const s of BOTH) {
    pouch(m, hitFront(under, s * 0.105, 1.07), slateTrim, { bone: B.spine, size: [0.036, 0.046, 0.024] });
    pouch(m, hitSide(under, s, 0.22, 0.96, 0.02), boneWhite, { bone: B.hips, size: [0.026, 0.046, 0.034] });
    // High-contrast ceramic white limb plates over obsidian undersuit.
    pauldron(m, sk, s, boneWhite, { size: 1.14, tiers: 1 });
    const sh = sk.pos[sk.armBones(s).upper]!;
    m.paint(rbox(add(sh, [s * 0.09, 0.022, 0]), [0.10, 0.012, 0.18], 0.001), slateTrim, 0.0015);
    m.paint(rbox(add(sh, [s * 0.09, 0.022, 0]), [0.10, 0.005, 0.18], 0.001), cyan, 0.001);
    elbowPad(m, body, sk, s, slateTrim);
    bracer(m, body, sk, s, boneWhite);
    {
      const { thigh, shin: shB } = sk.legBones(s);
      const T = sk.pos[thigh]!, K = sk.pos[shB]!;
      const tc = add(mix(T, K, 0.42), [s * 0.018, 0, 0.056]);
      m.add(padOn(body, 0.022, at(frameY(tc, sub(T, K)), ellipsoid([0, 0, 0], [0.088, 0.160, 0.082])), 0.005), boneWhite, thigh, { rigid: true });
    }
    kneePad(m, body, sk, s, boneWhite, 1.12);
    shinGuard(m, body, sk, s, boneWhite);
    // Cyan outer shin conduit bar.
    const { shin, foot } = sk.legBones(s);
    m.paint(capsule(sk.on(shin, foot, 0.18, s * 0.068, 0, 0.015), sk.on(shin, foot, 0.72, s * 0.058, 0, 0.012), 0.007), cyan, 0.001);
  }

  // 5-vertebra dorsal neural-spine relay ridge + twin glowing cyan shoulder-blade nodes!
  m.add(rbox([0, 1.33, -0.155], [0.048, 0.185, 0.036], 0.014), slateTrim, B.chest, { rigid: true });
  for (let i = 0; i < 5; i++) {
    const yy = 1.185 + i * 0.072;
    m.add(
      at(frameE([0, yy, -0.186], -0.22), rbox([0, 0, 0], [0.034, 0.020, 0.026], 0.007)),
      boneWhite, B.chest, { rigid: true },
    );
    m.add(rbox([0, yy, -0.208], [0.014, 0.007, 0.008], 0.002), cyan, B.chest, { rigid: true });
  }
  for (const s of BOTH) {
    m.add(
      at(frameE([s * 0.088, 1.385, -0.168], 0, s * 0.18, -s * 0.10), rbox([0, 0, 0], [0.026, 0.078, 0.026], 0.010)),
      boneWhite, B.chest, { rigid: true },
    );
    m.add(capsule([s * 0.088, 1.33, -0.194], [s * 0.088, 1.44, -0.194], 0.009), cyan, B.chest, { rigid: true });
    // Short paired dorsal stabilizer prongs.
    antenna(m, [s * 0.064, 1.49, -0.172], [s * 0.095, 1.66, -0.225], B.chest, slateTrim, cyan);
  }

  // Aerodynamic bone-white full-dome helmet + dual-bar cyan chevron visor + twin swept ear-pods & antennae!
  const helmDome = blend(
    0.025,
    ellipsoid(P(0, 0.112, -0.008), [0.108, 0.112, 0.126]),
    ellipsoid(P(0, 0.052, 0.044), [0.088, 0.092, 0.096]),
  );
  m.add(helmDome, boneWhite, B.head, { rigid: true });
  groove(m, helmDome, lineV(0, sk.pos[B.head]![1] + 0.13, sk.pos[B.head]![1] + 0.25, sk.pos[B.head]![2], 0.0024, 0.18));
  // Matte obsidian crown stripe & lower chin plate.
  m.paint(rbox(P(0, 0.21, -0.01), [0.018, 0.07, 0.15], 0.002), slateTrim, 0.002);
  m.add(
    inter(ellipsoid(P(0, 0.028, 0.066), [0.078, 0.044, 0.078]), rbox(P(0, 0.022, 0.092), [0.08, 0.042, 0.06], 0.008)),
    slateTrim, B.head, { rigid: true },
  );
  // Glossy black faceplate + DUAL-BAR glowing electric-cyan chevron visor!
  const facePlate = inter(
    ellipsoid(P(0, 0.092, 0.040), [0.104, 0.056, 0.104]),
    rbox(P(0, 0.092, 0.105), [0.105, 0.036, 0.064], 0.010),
  );
  m.add(facePlate, smokedVisor, B.head, { rigid: true });
  for (const s of BOTH) {
    // Two stacked V-angled glowing cyan visor bars (pushed slightly proud so they bake as crisp continuous neon strips).
    m.add(capsule(P(0, 0.100, 0.145), P(s * 0.070, 0.114, 0.113), 0.0082), cyan, B.head, { rigid: true });
    m.add(capsule(P(0, 0.078, 0.145), P(s * 0.064, 0.089, 0.114), 0.0076), cyan, B.head, { rigid: true });
    // Flared swept-back temporal ear-pods + PAIRED twin stub antennae (iconic silhouette!).
    m.add(
      at(frameE(P(s * 0.114, 0.096, -0.014), -0.18, -s * 0.15, 0), rbox([0, 0, 0], [0.024, 0.042, 0.056], 0.012)),
      slateTrim, B.head, { rigid: true },
    );
    m.add(cyl(P(s * 0.128, 0.096, -0.010), P(s * 0.140, 0.096, -0.010), 0.016, 0.004), cyan, B.head, { rigid: true });
    antenna(m, P(s * 0.116, 0.128, -0.026), P(s * 0.158, 0.345, -0.095), B.head, boneWhite, cyan);
  }

  return sockets;
}

// ============================================================================
// 4. WARRANT OFFICER ROOK (`ot_rook`) — Mech-pilot flight suit & ejection harness
// ============================================================================
export function otRook(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);
  const flightOlive = cloth(0x5e6759, 0.14);
  const padDark = cloth(0x2a2f2a, 0.18);
  const rescueOrange = cloth(0xe46b1a, 0.06);
  const helmOlive = cleanArmor(0x4b5347, 0.30, 0.18);
  const steelMat = brushedMetal(0xc6cdd4, 0.28, 0.92);
  const goldVisor: Mat = { albedo: hexc(0xe8961c), rough: 0.10, metal: 0.78, emissive: 0.22, detail: DETAIL_METAL };
  const patchWhite = cloth(0xe6eae8, 0.06);

  // Slim athletic pilot body in tailored army-olive-grey flight coveralls.
  const { body, sockets } = clothedBody(m, sk, {
    suit: flightOlive,
    mass: 0.86,
    folds: 0.85,
    glove: leather(0x1f2224),
    bootMat: polishedLeather(0x1a1715, 0.38),
  });
  const suitLayer = m.snapshot();

  // Center front flight-suit zipper groove.
  groove(m, suitLayer, lineV(0, 1.02, 1.48, 0.14, 0.0028, 0.14));

  // Low-profile U-shaped dark life-preserver / survival collar yoke around neck & upper chest (contoured, NOT a box!).
  const yokeArc = spline([
    hitFront(suitLayer, 0.104, 1.30, 0.008),
    hitFront(suitLayer, 0.106, 1.46, 0.010),
    [0.092, 1.545, -0.01],
    [0, 1.555, -0.095],
    [-0.092, 1.545, -0.01],
    hitFront(suitLayer, -0.106, 1.46, 0.010),
    hitFront(suitLayer, -0.104, 1.30, 0.008),
  ], 26);
  m.add(tube(yokeArc, 0.024, { ribs: 28, ribDepth: 0.002 }), padDark, B.chest, { k: 0.006 });

  // Snapshot after collar yoke so rescue-orange 4-point harness rides cleanly OVER both suit & yoke (zero shards!).
  const harnessBase = m.snapshot();
  for (const s of BOTH) {
    const hPts: V3[] = [
      hitFront(harnessBase, s * 0.092, 1.02),
      hitFront(harnessBase, s * 0.080, 1.18),
      hitFront(harnessBase, s * 0.068, 1.33),
      hitFront(harnessBase, s * 0.088, 1.47),
      hitTop(harnessBase, s * 0.100, 0.036),
      hitTop(harnessBase, s * 0.100, 0.0),
      hitTop(harnessBase, s * 0.100, -0.036),
      hitBack(harnessBase, s * 0.092, 1.47),
      hitBack(harnessBase, s * 0.088, 1.25),
      hitBack(harnessBase, s * 0.092, 1.02),
    ];
    ribbonOn(m, harnessBase, hPts, 0.019, 0.011, rescueOrange, B.chest, 0.0025);
    // Steel shoulder parachute D-ring.
    const dPos = hitFront(harnessBase, s * 0.092, 1.475);
    m.add(torus(add(dPos, [0, -0.006, 0.018]), [0, 0, 1], 0.017, 0.0055), steelMat, B.chest, { rigid: true });
  }
  // Horizontal chest sternum strap & circular brushed-steel 4-point quick-release buckle!
  const sternPts: V3[] = [-0.085, -0.042, 0, 0.042, 0.085].map(x => hitFront(harnessBase, x, 1.33));
  ribbonOn(m, harnessBase, sternPts, 0.017, 0.010, rescueOrange, B.chest, 0.0025);
  const chestMid = hitFront(harnessBase, 0, 1.33);
  m.add(cyl(add(chestMid, [0, 0, 0.004]), add(chestMid, [0, 0, 0.025]), 0.031, 0.006), steelMat, B.chest, { rigid: true });
  m.add(cyl(add(chestMid, [0, 0, 0.023]), add(chestMid, [0, 0, 0.031]), 0.015, 0.003), rescueOrange, B.chest, { rigid: true });

  // Rescue-orange waist harness belt + steel buckle + thigh ejection leg-loops + map pockets + flex pads!
  belt(m, sk, suitLayer, 1.015, rescueOrange, steelMat, { width: 0.032, off: 0.018 });
  for (const s of BOTH) {
    const { thigh, shin } = sk.legBones(s);
    const { upper, fore } = sk.armBones(s);
    // Rescue-orange thigh leg loop wrapping snugly around upper thigh.
    m.add(conformBand(sk.on(thigh, shin, 0.24), 0.088, 0.028), rescueOrange, thigh, { rigid: true });
    // Angled zippered thigh flight-checklist map pocket.
    const mapP = sk.on(thigh, shin, 0.50, s * 0.056, 0, 0.044);
    m.add(at(frameE(mapP, 0, s * 0.65, 0), rbox([0, 0, 0], [0.038, 0.068, 0.015], 0.006)), flightOlive, thigh, { rigid: true });
    m.paint(at(frameE(mapP, 0, s * 0.65, 0), rbox([0, 0.042, 0.012], [0.032, 0.006, 0.012], 0.001)), padDark, 0.001);
    // Reinforced dark Nomex knee & elbow flex pads.
    kneePad(m, body, sk, s, padDark, 0.96);
    elbowPad(m, body, sk, s, padDark);
    // Small survival side belt pouch.
    pouch(m, hitSide(suitLayer, s, 0.21, 0.97, 0.02), padDark, { bone: B.hips, size: [0.024, 0.042, 0.032] });
    // White/orange squadron patch on left shoulder sleeve, olive pen pocket on right.
    if (s === 1) {
      const sp = sk.on(upper, fore, 0.28, 0.052, 0, 0);
      m.paint(rbox(sp, [0.04, 0.026, 0.028], 0.003), patchWhite, 0.0015);
      m.paint(rbox(sp, [0.045, 0.009, 0.024], 0.001), rescueOrange, 0.001);
    } else {
      m.add(rbox(sk.on(upper, fore, 0.34, -0.058, 0, 0.005), [0.012, 0.048, 0.026], 0.005), padDark, upper, { rigid: true });
    }
  }

  // Compact oxygen-cylinder dorsal survival pack + ribbed black oxygen hose looping to helmet mask!
  m.add(rbox([0, 1.30, -0.145], [0.095, 0.125, 0.034], 0.014), padDark, B.chest, { rigid: true });
  for (const s of BOTH) {
    m.add(capsule([s * 0.048, 1.22, -0.175], [s * 0.048, 1.38, -0.175], 0.034), steelMat, B.chest, { rigid: true });
    m.paint(cyl([s * 0.048, 1.31, -0.175], [s * 0.048, 1.345, -0.175], 0.040, 0.001), rescueOrange, 0.0015);
    m.add(cyl([s * 0.048, 1.40, -0.175], [s * 0.048, 1.43, -0.175], 0.015, 0.003), darkSteel, B.chest, { rigid: true });
  }
  m.add(rbox([0, 1.425, -0.175], [0.058, 0.014, 0.016], 0.005), darkSteel, B.chest, { rigid: true });
  // Ribbed black braided O2 hose arching gracefully over right shoulder (-X) to pilot's oxygen mask.
  hosePath(m, [
    [-0.048, 1.435, -0.175],
    [-0.125, 1.545, -0.10],
    [-0.125, 1.605, 0.02],
    [-0.068, 1.595, 0.115],
    [0, 1.612, 0.142],
  ], B.chest, { r: 0.0115 });

  // Sleek rounded olive-grey aviator / mech-pilot helmet + wide amber-gold panoramic visor + O2 mask!
  hood(m, sk, padDark, { size: 1.0, folds: 0.3 });
  const dome = ellipsoid(P(0, 0.116, -0.006), [0.114, 0.112, 0.126]);
  let shell = cut(dome, rbox(P(0, 0.042, 0.01), [0.24, 0.054, 0.28], 0.006), 0.008);
  shell = cut(shell, rbox(P(0, 0.078, 0.118), [0.094, 0.048, 0.075], 0.014), 0.008);
  m.add(shell, helmOlive, B.head, { rigid: true });
  // Cheek & ear-cup acoustic blisters (classic fighter/mech-pilot silhouette!).
  for (const s of BOTH) {
    m.add(ellipsoid(P(s * 0.106, 0.088, -0.006), [0.032, 0.048, 0.050]), helmOlive, B.head, { rigid: true });
    m.add(cyl(P(s * 0.126, 0.088, -0.006), P(s * 0.138, 0.088, -0.006), 0.016, 0.004), darkSteel, B.head, { rigid: true });
  }
  // Central raised visor-housing forehead cover + rescue-orange twin racing stripe.
  m.add(rbox(P(0, 0.178, 0.012), [0.028, 0.046, 0.102], 0.012), padDark, B.head, { rigid: true });
  m.paint(rbox(P(0, 0.20, -0.01), [0.042, 0.06, 0.18], 0.002), rescueOrange, 0.002);
  m.paint(rbox(P(0, 0.21, -0.01), [0.014, 0.06, 0.18], 0.002), patchWhite, 0.0015);
  // Wide curved glowing amber-gold panoramic tinted visor!
  const visor = inter(
    ellipsoid(P(0, 0.092, 0.032), [0.110, 0.058, 0.110]),
    rbox(P(0, 0.094, 0.100), [0.112, 0.038, 0.074], 0.012),
  );
  m.add(visor, goldVisor, B.head, { rigid: true });
  m.add(capsule(P(-0.098, 0.128, 0.046), P(0.098, 0.128, 0.046), 0.010), darkSteel, B.head, { rigid: true });
  // Tapered dark rubber pilot oxygen mask with side bayonet clips.
  const o2Mask = blend(
    0.012,
    ellipsoid(P(0, 0.032, 0.078), [0.058, 0.040, 0.040]),
    frustum(P(0, 0.030, 0.096), P(0, 0.006, 0.136), 0.036, 0.021, 0.007),
  );
  m.add(o2Mask, rubber, B.head, { rigid: true });
  for (const s of BOTH) {
    m.add(capsule(P(s * 0.048, 0.034, 0.092), P(s * 0.096, 0.058, 0.032), 0.009), darkSteel, B.head, { rigid: true });
  }

  return sockets;
}

// ============================================================================
// 5. THE PROVOST MARSHAL — PHASE 1 GREATCOAT (`ot_provost_coat`)
// ============================================================================
export function otProvostCoat(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const greatcoat = cloth(0x4b5563, 0.10);
  const pantsDark = cloth(0x1d222b, 0.08);
  const shirtWhite = cloth(0xeef2f6, 0.03);
  const tieDark = cloth(0x171b22, 0.04);
  const blackLeather = polishedLeather(0x121418, 0.24);
  const whiteBrassard = cloth(0xedf2f7, 0.04);
  const silver = brushedMetal(0xd4dbe3, 0.22, 0.96);

  const { body, sockets } = clothedBody(m, sk, {
    suit: pantsDark,
    mass: 1.06,
    folds: 0.5,
    glove: blackLeather,
    bootMat: blackLeather,
  });
  // Tall glossy commander jackboots replacing ankle boot height.
  for (const s of BOTH) boot(m, sk, s, blackLeather, { height: 0.40 });

  // Flowing heavy slate-grey wool greatcoat over torso & sleeves (open below hips for pleated drape skirts).
  const kneeCut = rbox([0, 0.44, 0], [0.9, 0.56, 0.7], 0.01);
  suit(m, body, greatcoat, { exclude: [...handsAndHead(sk), kneeCut], folds: 0.65, off: 0.022, seed: 5 });

  // Real pleated knee-length greatcoat skirts with clean front walking split & rear tail vent (>= 21 mm thick, zero pinholes!).
  for (const [x, z, w, tx, tz] of [
    [0.098, 0.125, 0.102, 0.145, 0.185],
    [-0.098, 0.125, 0.102, -0.145, 0.185],
    [0.102, -0.132, 0.118, 0.148, -0.198],
    [-0.102, -0.132, 0.118, -0.148, -0.198],
    [0.182, -0.005, 0.112, 0.248, -0.005],
    [-0.182, -0.005, 0.112, -0.248, -0.005],
  ] as const) {
    drape(m, [x, 1.04, z], [tx, 0.44, tz], w, 0.021, greatcoat, B.hips, x * 13 + z * 9);
  }

  // Broad imposing upturned storm collar (open at front throat for crisp white shirt & tie!).
  const stormCollar = cut(
    cut(
      frustum(sk.p(B.neck, 0, -0.055, -0.010), sk.p(B.neck, 0, 0.068, -0.016), 0.132, 0.152, 0.012),
      cyl(sk.p(B.neck, 0, -0.14, 0), sk.p(B.neck, 0, 0.16, 0), 0.094, 0.004),
    ),
    rbox(sk.p(B.neck, 0, 0.02, 0.145), [0.068, 0.12, 0.095], 0.010),
    0.006,
  );
  m.add(stormCollar, greatcoat, B.chest, { rigid: true });

  const coatLayer = m.snapshot();
  // White dress shirt & dark tie V-front.
  m.paint(cone([0, 1.32, 0.16], [0, 1.56, 0.12], 0.010, 0.080), shirtWhite, 0.002);
  const tTop = hitFront(coatLayer, 0, 1.50);
  const tMid = hitFront(coatLayer, 0, 1.42);
  const tBot = hitFront(coatLayer, 0, 1.34);
  m.add(sphere(add(tTop, [0, -0.004, 0.007]), 0.015), tieDark, B.chest, { rigid: true });
  ribbonOn(m, coatLayer, [add(tTop, [0, -0.008, 0]), tMid, tBot], 0.014, 0.009, tieDark, B.chest, 0.002);

  // Wide smooth double-breasted peaked lapels (zero shards!).
  for (const s of BOTH) {
    const l1 = hitFront(coatLayer, s * 0.068, 1.515);
    const l2 = hitFront(coatLayer, s * 0.094, 1.425);
    const l3 = hitFront(coatLayer, s * 0.042, 1.325);
    ribbonOn(m, coatLayer, [l1, l2, l3], 0.027, 0.011, greatcoat, B.chest, 0.003);
    // Broad tailored shoulder epaulets with silver commander pips.
    const eIn = hitTop(coatLayer, s * 0.112, 0.0);
    const eMid = hitTop(coatLayer, s * 0.162, 0.0);
    const eOut = hitTop(coatLayer, s * 0.212, 0.0);
    ribbonOn(m, coatLayer, [eIn, eMid, eOut], 0.025, 0.011, pantsDark, B.chest, 0.0025);
    m.add(sphere(add(mix(eIn, eOut, 0.30), [0, 0.016, 0]), 0.008), silver, B.chest, { rigid: true });
    m.add(sphere(add(mix(eIn, eOut, 0.66), [0, 0.016, 0]), 0.008), silver, B.chest, { rigid: true });
    // Deep turned-back greatcoat cuffs with silver rank ring.
    const { fore, hand: hBone } = sk.armBones(s);
    const cuffMask = cyl(sk.on(fore, hBone, 0.64), sk.on(fore, hBone, 0.90), 0.11, 0.004);
    m.add(padOn(coatLayer, 0.008, cuffMask, 0.003), greatcoat, fore);
    m.paint(cyl(sk.on(fore, hBone, 0.65), sk.on(fore, hBone, 0.68), 0.12, 0.001), silver, 0.0015);
  }

  // Double row of 8 embossed silver metal buttons gleaming cleanly down the FRONT coat flap!
  groove(m, coatLayer, lineV(0.032, 1.03, 1.33, 0.16, 0.0028, 0.15));
  for (let i = 0; i < 4; i++) {
    const by = 1.08 + i * 0.074;
    for (const s of BOTH) {
      const bh = hitFront(coatLayer, s * 0.060, by);
      m.add(cyl(add(bh, [0, 0, -0.002]), add(bh, [0, 0, 0.013]), 0.011, 0.003), silver, B.chest, { rigid: true });
    }
  }

  // Deep black leather Sam Browne waist belt + silver buckle + shard-free diagonal cross-strap + hip pouches.
  belt(m, sk, coatLayer, 1.025, blackLeather, silver, { width: 0.036, off: 0.020 });
  diagonalStrap(m, coatLayer, blackLeather, true, 0.034, 0.011, B.chest, 0.128);
  for (const s of BOTH) {
    pouch(m, hitSide(coatLayer, s, 0.23, 0.97, 0.02), blackLeather, { bone: B.hips, size: [0.030, 0.052, 0.040] });
  }
  // Crisp back waist half-belt tab with 2 silver buttons (classic military greatcoat detail!).
  const bk = hitBack(coatLayer, 0, 1.03);
  m.add(rbox(add(bk, [0, 0, -0.012]), [0.095, 0.024, 0.010], 0.004), greatcoat, B.hips, { rigid: true });
  for (const s of BOTH) m.add(sphere(add(bk, [s * 0.072, 0, -0.020]), 0.009), silver, B.hips, { rigid: true });

  // Crisp bright-white MP left-sleeve brassard!
  mpBrassard(m, coatLayer, sk, whiteBrassard, pantsDark);

  // Iconic white domed MP commander helmet + smoked visor + respirator.
  provostCommanderHead(m, sk, def);

  return sockets;
}

// ============================================================================
// 6. THE PROVOST MARSHAL — PHASE 2 COAT OFF (`ot_provost_tunic`)
// ============================================================================
export function otProvostTunic(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const tunicDark = cloth(0x212733, 0.08);
  const pantsDark = cloth(0x181d26, 0.08);
  const shirtWhite = cloth(0xeef2f6, 0.03);
  const tieDark = cloth(0x101319, 0.04);
  const whiteLeather = polishedLeather(0xedf2f8, 0.30);
  const blackLeather = polishedLeather(0x111419, 0.22);
  const silver = brushedMetal(0xd4dbe3, 0.20, 0.96);

  const { body, sockets } = clothedBody(m, sk, {
    suit: pantsDark,
    mass: 1.04,
    folds: 0.48,
    glove: blackLeather,
    bootMat: blackLeather,
  });
  for (const s of BOTH) {
    boot(m, sk, s, blackLeather, { height: 0.40 });
    // Crisp white MP outer trouser braid stripes!
    const { thigh, shin } = sk.legBones(s);
    m.paint(capsule(sk.on(thigh, shin, 0.05, s * 0.084, 0, 0), sk.on(thigh, shin, 0.90, s * 0.068, 0, 0), 0.014), whiteLeather, 0.0015);
  }

  // Sleek tailored dark-charcoal MP duty tunic down to hip line.
  const hipCut = rbox([0, 0.47, 0], [0.85, 0.50, 0.65], 0.01);
  suit(m, body, tunicDark, { exclude: [...handsAndHead(sk), hipCut], folds: 0.40, off: 0.016, seed: 6 });
  // Pressed tailored MP duty tunic hip skirt (crisp flat hem, zero ruffles).
  tailoredSkirt(m, tunicDark, { topY: 1.035, bottomY: 0.80, rxTop: 0.180, rzTop: 0.136, rxBot: 0.214, rzBot: 0.154, wall: 0.022 });

  // Crisp stand-and-fall duty collar.
  m.add(
    cut(
      frustum(sk.p(B.neck, 0, -0.04, -0.006), sk.p(B.neck, 0, 0.048, -0.006), 0.112, 0.084, 0.008),
      cyl(sk.p(B.neck, 0, -0.12, 0), sk.p(B.neck, 0, 0.14, 0), 0.064, 0.003),
    ),
    tunicDark, B.chest, { rigid: true },
  );

  const tunicLayer = m.snapshot();
  // Crisp white dress shirt & dark tie V-front + smooth angled collar lapels.
  m.paint(cone([0, 1.33, 0.15], [0, 1.56, 0.12], 0.010, 0.076), shirtWhite, 0.002);
  const tTop = hitFront(tunicLayer, 0, 1.50);
  const tMid = hitFront(tunicLayer, 0, 1.42);
  const tBot = hitFront(tunicLayer, 0, 1.34);
  m.add(sphere(add(tTop, [0, -0.004, 0.007]), 0.015), tieDark, B.chest, { rigid: true });
  ribbonOn(m, tunicLayer, [add(tTop, [0, -0.008, 0]), tMid, tBot], 0.013, 0.009, tieDark, B.chest, 0.002);

  for (const s of BOTH) {
    const l1 = hitFront(tunicLayer, s * 0.060, 1.515);
    const l2 = hitFront(tunicLayer, s * 0.070, 1.430);
    const l3 = hitFront(tunicLayer, s * 0.018, 1.340);
    ribbonOn(m, tunicLayer, [l1, l2, l3], 0.020, 0.010, tunicDark, B.chest, 0.0025);
    // Breast flap pockets with silver buttons.
    const pc = hitFront(tunicLayer, s * 0.094, 1.305);
    m.add(rbox(add(pc, [0, 0, 0.006]), [0.045, 0.046, 0.011], 0.005), tunicDark, B.chest, { rigid: true });
    m.add(rbox(add(pc, [0, 0.032, 0.009]), [0.047, 0.014, 0.010], 0.004), tunicDark, B.chest, { rigid: true });
    m.add(sphere(add(pc, [0, 0.025, 0.017]), 0.007), silver, B.chest, { rigid: true });
    // Smooth white-piped shoulder epaulets with silver rank pips.
    const eIn = hitTop(tunicLayer, s * 0.096, 0.0);
    const eMid = hitTop(tunicLayer, s * 0.148, 0.0);
    const eOut = hitTop(tunicLayer, s * 0.200, 0.0);
    ribbonOn(m, tunicLayer, [eIn, eMid, eOut], 0.023, 0.011, whiteLeather, B.chest, 0.0025);
    m.add(sphere(add(mix(eIn, eOut, 0.30), [0, 0.016, 0]), 0.008), silver, B.chest, { rigid: true });
    m.add(sphere(add(mix(eIn, eOut, 0.66), [0, 0.016, 0]), 0.008), silver, B.chest, { rigid: true });
    // Crisp white cuff braid rings.
    const { fore, hand: hBone } = sk.armBones(s);
    m.paint(cyl(sk.on(fore, hBone, 0.72), sk.on(fore, hBone, 0.76), 0.10, 0.001), whiteLeather, 0.0015);
  }
  // 4 silver tunic buttons down center placket.
  for (let i = 0; i < 4; i++) {
    const bh = hitFront(tunicLayer, 0, 1.08 + i * 0.072);
    m.add(cyl(add(bh, [0, 0, -0.002]), add(bh, [0, 0, 0.012]), 0.010, 0.003), silver, B.chest, { rigid: true });
  }

  // Signature CRISP BRIGHT-WHITE leather Sam Browne belt & shard-free diagonal cross-strap + contrasting glossy black pouches!
  belt(m, sk, tunicLayer, 1.02, whiteLeather, silver, { width: 0.036, off: 0.020 });
  diagonalStrap(m, tunicLayer, whiteLeather, true, 0.035, 0.011, B.chest, 0.122);
  for (const s of BOTH) {
    pouch(m, hitFront(tunicLayer, s * 0.112, 1.04), blackLeather, { bone: B.spine, size: [0.034, 0.044, 0.024] });
    pouch(m, hitSide(tunicLayer, s, 0.225, 0.96, 0.02), blackLeather, { bone: B.hips, size: [0.030, 0.052, 0.040] });
  }

  // Crisp bright-white MP left-sleeve brassard!
  mpBrassard(m, tunicLayer, sk, whiteLeather, pantsDark);

  // Identical white domed MP commander helmet.
  provostCommanderHead(m, sk, def);

  return sockets;
}

// ============================================================================
// 7. MP SHIELD DETAIL (`ot_mp` + `mpHelmet` worn prop)
// ============================================================================
export function otMp(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const underSuit = cloth(0x191e26, 0.10);
  const armorPlate = cleanArmor(0x28303c, 0.38, 0.28);
  const webBlack = polishedLeather(0x13161c, 0.36);
  const whiteLeather = polishedLeather(0xeef3f8, 0.30);
  const silver = brushedMetal(0xcfd6de, 0.24, 0.94);

  const { body, sockets } = clothedBody(m, sk, {
    suit: underSuit,
    mass: 1.16,
    folds: 0.6,
    glove: webBlack,
    bootMat: webBlack,
    handsL: 'grip',
  });
  const under = m.snapshot();

  // Heavy contoured dark charcoal-slate ballistic cuirass (bailiffHeavy quality, ZERO boxy chest cube!).
  const front = cuirass(m, body, sk, armorPlate, { off: 0.028, top: 1.50, bottom: 1.11, width: 0.215 });
  for (let i = 0; i < 3; i++) groove(m, front, lineH(1.17 + i * 0.046, -0.17, 0.17, 0.12));
  // Subtle crisp white MP chest stencil bar painted flush on upper chest plate.
  m.paint(rbox([0, 1.41, 0.22], [0.11, 0.011, 0.08], 0.002), whiteLeather, 0.0015);
  stencil(m, [0.065, 1.355, 0.24], 0.075, 0.024, 7);

  // Protective armored neck gorget.
  m.add(
    cut(
      frustum(sk.p(B.neck, 0, -0.055, -0.01), sk.p(B.neck, 0, 0.052, -0.006), 0.156, 0.116, 0.010),
      cyl(sk.p(B.neck, 0, -0.18, 0), sk.p(B.neck, 0, 0.18, 0), 0.086, 0.003),
    ),
    armorPlate, B.chest, { rigid: true },
  );

  // Crisp bright-white MP diagonal duty cross-strap baked flush OVER the contoured cuirass!
  const armored = m.snapshot();
  diagonalStrap(m, armored, whiteLeather, true, 0.034, 0.010, B.chest, 0.132);

  // Tactical duty belt with silver buckle + hip pouches.
  belt(m, sk, under, 1.01, webBlack, silver, { width: 0.032, off: 0.026 });
  for (const s of BOTH) {
    pauldron(m, sk, s, armorPlate, { size: 1.22, tiers: 1 });
    // Crisp white painted MP shoulder identification band.
    const sh = sk.pos[sk.armBones(s).upper]!;
    m.paint(rbox(add(sh, [s * 0.10, 0.015, 0]), [0.11, 0.016, 0.20], 0.001), whiteLeather, 0.0015);
    kneePad(m, body, sk, s, armorPlate, 1.18);
    shinGuard(m, body, sk, s, armorPlate);
    thighPlate(m, body, sk, s, armorPlate);
    elbowPad(m, body, sk, s, armorPlate);
    bracer(m, body, sk, s, armorPlate);
    pouch(m, hitFront(under, s * 0.122, 1.06), webBlack, { bone: B.spine, size: [0.042, 0.050, 0.028] });
    pouch(m, hitSide(under, s, 0.235, 0.96, 0.02), webBlack, { bone: B.hips, size: [0.030, 0.050, 0.038] });
  }
  // Crisp white MP brassard on upper left arm + white outer trouser stripe.
  mpBrassard(m, under, sk, whiteLeather, webBlack);

  // Compact dark-slate rear ballistic plate spine pack.
  m.add(rbox([0, 1.33, -0.175], [0.115, 0.135, 0.036], 0.014), armorPlate, B.chest, { rigid: true });
  m.paint(rbox([0, 1.40, -0.205], [0.095, 0.014, 0.03], 0.001), whiteLeather, 0.0015);

  // Under-helmet dark charcoal balaclava + respirator (if mpHelmet is knocked off).
  hood(m, sk, underSuit, { size: 1.0, folds: 0.45 });
  respirator(m, sk, darkSteel, { filter: armorPlate });

  return sockets;
}

/** Iconic ceramic-white domed MP ballistic riot helmet (shoot-off prop mounted on `head`). */
export function mpHelmet(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const ceramicWhite = cleanArmor(0xeef3f8, 0.22, 0.14);
  const bandDark = cleanArmor(0x1b212a, 0.36, 0.22);
  const silver = brushedMetal(0xd0d7df, 0.22, 0.95);
  const accent = glow([def.accent[0], def.accent[1], def.accent[2]], 0.75);

  helmet(m, sk, { mat: ceramicWhite, size: 1.12, neckGuard: true, ears: true });
  // Bold dark-charcoal MP perimeter band & crown stripe.
  m.paint(rbox(P(0, 0.142, -0.006), [0.22, 0.015, 0.22], 0.002), bandDark, 0.002);
  m.paint(rbox(P(0, 0.215, -0.025), [0.018, 0.10, 0.18], 0.002), bandDark, 0.002);
  // Curved full smoked ballistic face visor (thick solid wrap-around).
  const visor = cut(
    ellipsoid(P(0, 0.078, 0.044), [0.105, 0.096, 0.102]),
    rbox(P(0, 0.082, -0.098), [0.22, 0.22, 0.14], 0.004),
  );
  m.add(visor, smokedVisor, B.head, { rigid: true });
  // Brow hinge bar & subtle ice-blue glint.
  m.add(capsule(P(-0.106, 0.132, 0.032), P(0.106, 0.132, 0.032), 0.012), bandDark, B.head, { rigid: true });
  m.paint(rbox(P(0, 0.122, 0.138), [0.056, 0.005, 0.04], 0.001), accent, 0.001);
  // Embossed silver MP shield badge centered on forehead.
  m.add(
    blend(0.003, rbox(P(0, 0.172, 0.108), [0.020, 0.022, 0.012], 0.004), cone(P(0, 0.154, 0.112), P(0, 0.142, 0.115), 0.016, 0.004)),
    silver, B.head, { rigid: true },
  );
  // Keep `rivets` import meaningful with subtle visor brow bolts.
  rivets(m, visor, [P(-0.068, 0.128, 0.08), P(0.068, 0.128, 0.08)], [0, 0, -1], silver, B.head, 0.0045);
}
